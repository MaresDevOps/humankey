import { useEffect, useState } from "react";
import { api } from "../api.js";

const ICON = { firmado: "🔏", ejecutada: "✅", pendiente: "✋", aprobada: "🔑", rechazada: "🛑", bloqueada: "⛔", apagado: "⏻", reactivado: "▶", inicio: "🤖", enviado: "📨", verificado: "✅", negado: "🚨" };

export default function Log({ me }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    if (!me) return;
    let alive = true;
    const load = () => api.log(me.address).then((r) => alive && setItems(r.log)).catch(() => {});
    load();
    const t = setInterval(load, 4000);
    return () => { alive = false; clearInterval(t); };
  }, [me?.address]);
  if (!me) return <p className="muted">Primero crea tu HumanKey en la pestaña Llaves.</p>;
  return (
    <section>
      <h2>Bitácora</h2>
      <p className="muted">Todo lo que hicieron tus agentes y lo que tú firmaste, guardado en AWS.</p>
      <ul className="list compact">
        {items?.map((l) => (
          <li key={l.sk}>
            <span className="log-icon">{ICON[l.status] || "•"}</span>
            <div className="grow"><b>{l.title}</b>{l.detail && <div className="muted small">{l.detail}</div>}<div className="muted small">{new Date(l.at).toLocaleTimeString("es-MX")}{l.signature ? " · firmado con HumanKey" : ""}</div></div>
          </li>
        ))}
        {items && !items.length && <li className="muted">Sin eventos todavía.</li>}
      </ul>
    </section>
  );
}
