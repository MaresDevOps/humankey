import { useState } from "react";
import { api } from "../api.js";
import { humanKey } from "../key/humanKey.js";
import TangemReal from "./TangemReal.jsx";
import { WC_PROJECT_ID } from "../key/walletConnect.js";
import { connectTangemUser } from "../key/tangemUser.js";

export default function Keys({ me, onChange }) {
  const [alias, setAlias] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cards = humanKey.list();

  async function create(name) {
    const c = humanKey.create(name);
    await api.register(c.address, name);
    return c;
  }

  async function run(fn) {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy(false); onChange();
  }

  return (
    <section>
      <h2>Llaves HumanKey</h2>
      {WC_PROJECT_ID && (
        <div className="panel tangem-hero">
          <h3>🔐 Entrar con mi Tangem real</h3>
          <p className="muted">Tu Tangem es tu usuario y tu firma electrónica: firma permisos, aprobaciones y el botón de apagado. Abre la app de Tangem, aprueba la conexión y toca tu tarjeta para cada firma.</p>
          <button className="primary big" disabled={busy} onClick={() => run(async () => { const c = await connectTangemUser(alias.trim() || "Mi Tangem"); setAlias(""); onChange(c.cardId); })}>Entrar con mi Tangem real</button>
        </div>
      )}
      <p className="muted">Cada persona tiene su tarjeta Tangem. La llave privada vive en el chip y nunca sale. (Aquí usamos un simulador que firma igual.)</p>
      {!cards.length && (
        <>
          <label>Tu nombre</label>
          <div className="row">
            <input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="Ej. Jorge" />
            <button className="primary" disabled={!alias.trim() || busy} onClick={() => run(async () => { const c = await create(alias.trim()); setAlias(""); onChange(c.cardId); })}>Crear mi usuario</button>
          </div>
          <button className="ghost big" disabled={busy} onClick={() => run(async () => { const j = await create("Jorge"); onChange(j.cardId); })}>
            O usar el demo: usuario Jorge
          </button>
        </>
      )}
      <ul className="list">
        {cards.map((c) => (
          <li key={c.cardId} className="card-item">
            <div className="tangem-card mini"><span>{c.type === "tangem" ? "REAL" : "SIM"}</span><b>{c.alias}</b></div>
            <div className="grow"><b>{c.alias}</b> {c.cardId === me?.cardId && <span className="pill">este teléfono</span>}<div className="mono muted">{c.address}</div></div>
            {c.cardId !== me?.cardId && <button onClick={() => onChange(c.cardId)}>Usar</button>}
            {c.cardId !== me?.cardId && <button className="ghost" onClick={() => { humanKey.remove(c.cardId); onChange(me?.cardId); }}>Quitar</button>}
          </li>
        ))}
      </ul>
      {cards.length > 0 && (
        <>
          <label>Agregar otra persona (familiar, socio...)</label>
          <div className="row">
            <input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="Nombre (ej. Ana)" />
            <button disabled={!alias.trim() || busy} onClick={() => run(async () => { const c = await create(alias.trim()); setAlias(""); onChange(c.cardId); })}>Crear usuario</button>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
      <TangemReal me={me} />
    </section>
  );
}
