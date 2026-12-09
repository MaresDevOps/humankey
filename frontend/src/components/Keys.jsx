import { useState } from "react";
import { api } from "../api.js";
import { humanKey } from "../key/humanKey.js";
import TangemReal from "./TangemReal.jsx";
import { WC_PROJECT_ID, connectTangem } from "../key/walletConnect.js";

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
      <p className="muted">Cada persona tiene su tarjeta Tangem. La llave privada vive en el chip y nunca sale. (Aquí usamos un simulador que firma igual.)</p>
      {!cards.length && (
        <>
          <label>Tu nombre</label>
          <div className="row">
            <input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="Ej. Jorge" />
            <button className="primary" disabled={!alias.trim() || busy} onClick={() => run(async () => { const c = await create(alias.trim()); setAlias(""); onChange(c.cardId); })}>Crear mi usuario</button>
          </div>
          <button className="ghost big" disabled={busy} onClick={() => run(async () => { const j = await create("Jorge"); await create("Mamá"); onChange(j.cardId); })}>
            O crear demo: tarjeta de Jorge y de Mamá
          </button>
        </>
      )}
      <ul className="list">
        {cards.map((c) => (
          <li key={c.cardId} className="card-item">
            <div className="tangem-card mini"><span>{c.type === "tangem" ? "REAL" : "SIM"}</span><b>{c.alias}</b></div>
            <div className="grow"><b>{c.alias}</b> {c.cardId === me?.cardId && <span className="pill">este teléfono</span>}<div className="mono muted">{c.address}</div></div>
            {c.cardId !== me?.cardId && <button onClick={() => onChange(c.cardId)}>Usar</button>}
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
      <div className="panel">
        <h3>Firmar con mi Tangem real <span className="pill">WalletConnect</span></h3>
        <p className="muted">Conecta la app de Tangem. Tu tarjeta aparece como una llave más y firma permisos, aprobaciones y el botón de apagado: tú confirmas en la app y tocas la tarjeta.</p>
        {WC_PROJECT_ID ? (
          <button className="primary" disabled={busy} onClick={() => run(async () => {
            const address = await connectTangem();
            const name = alias || "Jorge (Tangem real)";
            const c = humanKey.addTangem(name, address);
            await api.register(c.address, name);
            setAlias("");
            onChange(c.cardId);
          })}>Conectar mi Tangem por WalletConnect</button>
        ) : <p className="muted">Falta configurar el Project ID de WalletConnect.</p>}
      </div>
      <TangemReal me={me} />
    </section>
  );
}
