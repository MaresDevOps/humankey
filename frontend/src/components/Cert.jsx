import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { verifyTypedData } from "ethers";
import { api } from "../api.js";
import { DOMAIN, TYPES } from "../key/humanKey.js";

const money = (n) => `$${Number(n || 0).toLocaleString("es-MX")}`;
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const certId = (owner, mandateId) => `${owner}_${mandateId}`;
export const certUrl = (id) => `${window.location.origin}/?cert=${encodeURIComponent(id)}`;

function localCheck(c) {
  try {
    return verifyTypedData({ ...DOMAIN, chainId: c.chainId || DOMAIN.chainId }, { Mandate: TYPES.Mandate }, c.signedValue, c.signature).toLowerCase() === c.owner.toLowerCase();
  } catch { return false; }
}

function status(c) {
  if (!c.valid) return ["rojo", "Firma inválida"];
  if (c.revoked) return ["rojo", "Revocado"];
  if (c.expiresAt < Date.now()) return ["amarillo", "Vencido"];
  return ["ok", "Válido"];
}

export function CertCard({ id }) {
  const [c, setC] = useState(null);
  const [qr, setQr] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    api.cert(id).then(setC).catch((e) => setError(e.message));
    QRCode.toDataURL(certUrl(id), { margin: 1, width: 220 }).then(setQr);
  }, [id]);
  if (error) return <p className="error">{error}</p>;
  if (!c) return <p className="muted">Cargando certificado…</p>;
  const [tone, label] = status(c);
  const browserOk = localCheck(c);
  const tangem = c.chainId === 1 || c.chainId === 137;

  async function share() {
    const url = certUrl(id);
    if (navigator.share) { try { await navigator.share({ title: `Certificado HumanKey #${c.tokenId}`, url }); return; } catch {} }
    await navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="cert">
      <div className={`cert-art ${tangem ? "tangem" : ""}`}>
        <div className="cert-top"><b>Human<span>Key</span></b><span className={`pill ${tone}`}>{label}</span></div>
        <div className="cert-seal">🔏</div>
        <div className="cert-token">CREDENCIAL #{c.tokenId}</div>
        <div className="cert-title">{c.summary}</div>
        <div className="cert-grid">
          <div><span>Titular</span><b>{c.alias}</b></div>
          <div><span>Firmó</span><b>{c.signer}</b></div>
          <div><span>Máximo total</span><b>{money(c.maxTotal)}</b></div>
          <div><span>Por compra</span><b>{money(c.maxPerTx)}</b></div>
          <div><span>Gastado</span><b>{money(c.spent)}</b></div>
          <div><span>Vence</span><b>{new Date(c.expiresAt).toLocaleDateString("es-MX")}</b></div>
        </div>
        <div className="cert-shops">{c.merchantNames}</div>
        <div className="cert-foot">
          {qr && <img src={qr} alt="QR para verificar" />}
          <div className="mono">
            <div>Cartera {short(c.owner)}</div>
            <div>Firma {c.signature.slice(0, 18)}…</div>
            <div>EIP-712 · chainId {c.chainId || "?"}</div>
            <div>Sin gas · intransferible</div>
          </div>
        </div>
      </div>
      <ul className="cert-checks">
        <li>{c.valid ? "✅" : "❌"} AWS verificó que la firma es de {short(c.owner)}</li>
        <li>{browserOk ? "✅" : "❌"} Tu navegador volvió a verificar la firma por su cuenta</li>
        <li>{c.revoked ? "❌ El titular revocó este permiso" : "✅ No ha sido revocado"}</li>
      </ul>
      <button className="primary" onClick={share}>{copied ? "Enlace copiado" : "Compartir certificado"}</button>
    </div>
  );
}

export default function CertPage({ id }) {
  return (
    <div className="app">
      <header className="header"><div className="brand">Human<span>Key</span></div></header>
      <div className="tagline">Verificador público de credenciales firmadas</div>
      <main className="main">
        <h2>Certificado de autorización humana</h2>
        <p className="muted">Esta credencial prueba que una persona firmó con su llave los límites que puede usar su agente de IA. Es como un NFT, pero sin gas y atada a la firma, así que no se puede transferir ni falsificar.</p>
        <CertCard id={id} />
        <p className="center"><a href="/">Abrir HumanKey</a></p>
      </main>
    </div>
  );
}
