import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { api, API_URL } from "../api.js";

const levelText = { verde: "🟢 Verde", amarillo: "🟡 Amarillo", rojo: "🔴 Rojo" };

export default function TangemReal({ me }) {
  const [status, setStatus] = useState(null);
  const [notice] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("tangem");
    if (t) window.history.replaceState(null, "", window.location.pathname);
    return t === "ok" ? "Tu Tangem real quedó conectada." : t === "error" ? `No se conectó: ${q.get("reason") || "cancelado"}` : "";
  });
  const [form, setForm] = useState({ token: 0, toAddress: "", amount: "", request: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(null);
  const [qr, setQr] = useState("");
  const [tx, setTx] = useState(null);

  const load = () => me && api.tangemStatus(me.address).then(setStatus).catch((e) => setError(e.message));
  useEffect(() => { setStatus(null); setSent(null); load(); }, [me?.address]);

  useEffect(() => {
    if (!sent?.link) return setQr("");
    QRCode.toDataURL(sent.link, { margin: 1, width: 220 }).then(setQr).catch(() => setQr(""));
  }, [sent?.link]);

  useEffect(() => {
    if (!sent?.intentId || ["COMPLETED", "FAILED", "CANCELLED", "EXPIRED"].includes(tx?.status)) return;
    const t = setInterval(() => api.tangemTx(me.address, sent.intentId).then(setTx).catch(() => null), 5000);
    return () => clearInterval(t);
  }, [sent?.intentId, tx?.status]);

  if (!me) return null;
  const tokens = (status?.tokens || []).filter((t) => t.addresses?.length);
  const token = tokens[form.token];
  const connect = () => {
    const url = `${API_URL}/tangem/login?user=${me.address}&return=${encodeURIComponent(window.location.origin)}`;
    window.location.href = url;
  };

  async function send() {
    if (busy || !token) return;
    setBusy(true); setError(""); setSent(null); setTx(null);
    try {
      setSent(await api.tangemSend({ owner: me.address, networkId: token.networkId, tokenId: token.tokenId, symbol: token.symbol, fromAddress: token.addresses[0], toAddress: form.toAddress.trim(), amount: form.amount, request: form.request }));
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  async function disconnect() {
    if (busy) return;
    setBusy(true);
    await api.tangemDisconnect(me.address).catch((e) => setError(e.message));
    setBusy(false); setSent(null); load();
  }

  return (
    <div className="panel tangem-real">
      <h3>Tangem real <span className="pill">beta · MCP oficial</span></h3>
      <p className="muted">Conecta la app de Tangem con el MCP oficial (mcp.tangem.org). HumanKey revisa cada envío con el Guardián y solo entonces lo manda a tu app; tú lo firmas con tu tarjeta. Las tarjetas de arriba siguen siendo el simulador para la demo.</p>
      {notice && <p className={notice.startsWith("No") ? "error" : "ok"}>{notice}</p>}
      {!status && <p className="muted">Revisando conexión…</p>}
      {status && !status.connected && (
        <button className="primary" onClick={connect}>Conectar mi Tangem real de {me.alias}</button>
      )}
      {status?.connected && (
        <>
          <p>✅ Conectada{status.walletId ? <> · cartera <span className="mono">{String(status.walletId).slice(0, 12)}…</span></> : null}</p>
          {status.error && <p className="error">{status.error}{status.reconnect && <> · <button onClick={connect}>Volver a conectar</button></>}</p>}
          {(status.tokens || []).length > 0 && (
            <ul className="list">
              {status.tokens.map((t, i) => (
                <li key={`${t.networkId}-${t.tokenId}-${i}`} className="card-item">
                  <b>{t.symbol}</b> <span className="muted">{t.name} · {t.networkId}</span>
                  <div className="grow mono muted">{t.addresses?.[0] || "sin dirección compartida"}</div>
                </li>
              ))}
            </ul>
          )}
          {!status.error && !tokens.length && (
            <p className="muted">Tu Tangem está conectada pero todavía no comparte direcciones, así que no se puede preparar un envío. En la app de Tangem abre la conexión con HumanKey, activa compartir direcciones y toca Actualizar.</p>
          )}
          <button disabled={busy} onClick={load}>Actualizar</button>
          {tokens.length > 0 && (
            <div className="form">
              <label>Moneda<select value={form.token} onChange={(e) => setForm({ ...form, token: Number(e.target.value) })}>
                {tokens.map((t, i) => <option key={`${t.networkId}-${t.tokenId}-${i}`} value={i}>{t.symbol} · {t.networkId}</option>)}
              </select></label>
              <label>¿Qué le pediste a tu agente?<textarea rows={2} value={form.request} onChange={(e) => setForm({ ...form, request: e.target.value })} placeholder="Mándale 1 USDC a Ana (0x…) por la pizza" /></label>
              <label>Destino<input value={form.toAddress} onChange={(e) => setForm({ ...form, toAddress: e.target.value })} placeholder="0x…" /></label>
              <label>Monto ({token?.symbol})<input inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="1" /></label>
              <button className="primary" disabled={busy || !form.toAddress || !form.amount || !form.request} onClick={send}>{busy ? "Revisando…" : "Revisar con el Guardián y mandar a mi Tangem"}</button>
            </div>
          )}
          <button className="link" disabled={busy} onClick={disconnect}>Desconectar Tangem real</button>
        </>
      )}
      {sent && (
        <div className={`step ${sent.review?.level}`}>
          <b>{levelText[sent.review?.level] || sent.review?.level}</b> {sent.review?.explanation}
          {sent.blocked && <p className="error">Bloqueado: no se mandó nada a tu Tangem.</p>}
          {!sent.blocked && sent.link && (
            <div className="center">
              <p>Firma en la app de Tangem con tu tarjeta:</p>
              <a className="primary big" href={sent.link}>Abrir en la app de Tangem</a>
              {qr && <img src={qr} alt="QR para abrir en Tangem" width={220} height={220} />}
              <p className="muted">Estado: {tx?.status || "esperando tu firma"}{tx?.txHash && <> · <span className="mono">{tx.txHash}</span></>}</p>
            </div>
          )}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
