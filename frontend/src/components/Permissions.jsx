import { useState } from "react";
import { api } from "../api.js";
import { useTap } from "./Tap.jsx";
import { CertCard, certId } from "./Cert.jsx";

const money = (n) => `$${Number(n || 0).toLocaleString("es-MX")}`;

export default function Permissions({ me, state, refresh }) {
  const tap = useTap();
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const [working, setWorking] = useState(false);
  const [open, setOpen] = useState("");
  if (!me || !state) return <p className="muted">Primero crea tu HumanKey en la pestaña Llaves.</p>;
  const killed = state.user.killed;

  async function toggle() {
    if (working) return;
    setWorking(true); setError(""); setDone(null);
    try {
      const scope = killed ? "REACTIVAR" : "APAGAR_TODO";
      const value = { owner: me.address, scope, issuedAt: Date.now(), nonce: crypto.randomUUID() };
      const { signature } = await tap({
        title: killed ? "Reactivar agentes" : "Apagar a TODOS tus agentes", cardId: me.cardId, kind: "Revoke", value, danger: !killed,
        lines: killed ? ["Los agentes podrán trabajar de nuevo con permisos nuevos"] : ["Se revocan todos los permisos firmados", "Se bloquean las acciones pendientes", "Ningún agente podrá mover dinero"],
      });
      setDone(await api.kill(me.address, value, signature));
    } catch (e) { setError(e.message); }
    setWorking(false); refresh();
  }

  return (
    <section>
      <h2>Permisos de tus agentes</h2>
      <button className={`kill ${killed ? "off" : ""}`} disabled={working} onClick={toggle}>
        <span>{killed ? "▶" : "⏻"}</span>{killed ? "Reactivar agentes" : "Apagar a todos mis agentes"}
      </button>
      <p className="muted center">{killed ? "Tus agentes están apagados." : "Un toque de tu HumanKey revoca todo al instante, sin contraseñas que te puedan robar."}</p>
      {done && <p className="center">{done.user.killed ? `Listo: ${done.revoked} ${done.revoked === 1 ? "permiso revocado" : "permisos revocados"}.` : "Agentes reactivados. Firma un permiso nuevo para usarlos."}</p>}
      {error && <p className="error center">{error}</p>}
      <ul className="list">
        {state.mandates.map((m) => (
          <li key={m.id}>
            <div className="step-head"><b>{m.summary || m.category}</b><span className={`pill ${m.revoked ? "rojo" : m.expiresAt < Date.now() ? "amarillo" : "ok"}`}>{m.revoked ? "revocado" : m.expiresAt < Date.now() ? "vencido" : "activo"}</span></div>
            <small className="muted">Gastado {money(m.spent)} de {money(m.maxTotal)} · por compra {money(m.maxPerTx)} · {m.merchantNames || m.merchants} · vence {new Date(m.expiresAt).toLocaleDateString("es-MX")}</small>
            <div className="mono muted sig">Firma: {m.signature.slice(0, 26)}…</div>
            <button className="ghost" onClick={() => setOpen(open === m.id ? "" : m.id)}>{open === m.id ? "Ocultar certificado" : "🎖️ Ver certificado NFT"}</button>
            {open === m.id && <CertCard id={certId(me.address, m.id)} />}
          </li>
        ))}
        {!state.mandates.length && <li className="muted">Aún no firmas permisos. Ve a la pestaña Agente.</li>}
      </ul>
    </section>
  );
}
