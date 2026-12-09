import { useState } from "react";
import { api } from "../api.js";
import { humanKey } from "../key/humanKey.js";
import TangemReal from "./TangemReal.jsx";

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
        <button className="primary big" disabled={busy} onClick={() => run(async () => { const j = await create("Jorge"); await create("Mamá"); onChange(j.cardId); })}>
          Crear demo: tarjeta de Jorge y de Mamá
        </button>
      )}
      <ul className="list">
        {cards.map((c) => (
          <li key={c.cardId} className="card-item">
            <div className="tangem-card mini"><span>TANGEM</span><b>{c.alias}</b></div>
            <div className="grow"><b>{c.alias}</b> {c.cardId === me?.cardId && <span className="pill">este teléfono</span>}<div className="mono muted">{c.address}</div></div>
            {c.cardId !== me?.cardId && <button onClick={() => onChange(c.cardId)}>Usar</button>}
          </li>
        ))}
      </ul>
      <div className="row">
        <input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="Nombre (ej. Ana)" />
        <button disabled={!alias || busy} onClick={() => run(async () => { await create(alias); setAlias(""); })}>Crear tarjeta</button>
      </div>
      {error && <p className="error">{error}</p>}
      <TangemReal me={me} />
    </section>
  );
}
