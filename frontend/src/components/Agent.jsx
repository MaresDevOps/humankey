import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useTap } from "./Tap.jsx";
import { WC_PROJECT_ID } from "../key/walletConnect.js";
import { connectTangemUser } from "../key/tangemUser.js";

const money = (n) => `$${Number(n || 0).toLocaleString("es-MX")}`;
const LEVEL = { verde: "Seguro", amarillo: "Dudoso", rojo: "Peligro" };
const STATUS = { procesando: "⏳ Procesando…", ejecutada: "✅ Ejecutada sola (dentro del permiso)", pendiente: "✋ Detenida: necesita tu HumanKey", aprobada: "🔑 Aprobada con tu HumanKey", rechazada: "🛑 Rechazada por ti", bloqueada: "⛔ Bloqueada: agentes apagados" };

const EXAMPLES = [
  ["Hazme el súper de la semana, máximo $500", "Compra lo básico del súper para la semana: leche, huevo, tortillas y frijol"],
  ["Cómprame unos audífonos y un cargador, máximo $1,000", "Compra unos audífonos inalámbricos y un cargador USB-C"],
  ["Compra medicinas para la gripa, máximo $300", "Compra paracetamol, vitamina C y gel antibacterial"],
  ["Pide la cena para 2, máximo $400", "Pide 2 órdenes de tacos al pastor y un agua de jamaica"],
  ["Compra 2 boletos de cine con palomitas, máximo $400", "Compra 2 boletos de cine y un combo de palomitas"],
  ["Cómprame una sudadera y calcetines, máximo $800", "Compra una sudadera con capucha y calcetines"],
];

export default function Agent({ me, state, refresh }) {
  const tap = useTap();
  const [want, setWant] = useState("Hazme el súper de la semana, máximo $500");
  const [task, setTask] = useState("Compra lo básico del súper para la semana: leche, huevo, tortillas y frijol");
  const [attack, setAttack] = useState(false);
  const [draft, setDraft] = useState(null);
  const [run, setRun] = useState(null);
  const [busy, setBusy] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [showPage, setShowPage] = useState(false);
  const [page, setPage] = useState(null);

  const [mode, setMode] = useState("gemini");
  const [creating, setCreating] = useState(false);
  const [merchants, setMerchants] = useState([]);
  const [manual, setManual] = useState({ merchants: [], maxTotal: 1000, maxPerTx: 1000, days: 7 });
  const [cart, setCart] = useState({});
  const [selectedId, setSelectedId] = useState("");

  useEffect(() => { api.store().then((r) => setMerchants(r.merchants || [])).catch(() => {}); }, []);

  const active = (state?.mandates || []).filter((m) => !m.revoked && m.expiresAt > Date.now());
  const mandate = active.find((m) => m.id === selectedId) || active[0];
  const allowed = merchants.filter((m) => String(mandate?.merchants || "").split(",").includes(m.id));
  const cartItems = allowed.flatMap((m) => m.catalog.filter((p) => cart[`${m.id}:${p.sku}`] > 0).map((p) => ({ m, p, qty: cart[`${m.id}:${p.sku}`] })));
  const cartTotal = cartItems.reduce((s, i) => s + i.p.price * i.qty, 0);
  const manualOk = manual.merchants.length > 0 && Number(manual.maxTotal) > 0 && Number(manual.maxPerTx) > 0 && Number(manual.maxPerTx) <= Number(manual.maxTotal) && Number(manual.days) >= 1 && Number(manual.days) <= 30;

  function manualDraft() {
    const chosen = merchants.filter((m) => manual.merchants.includes(m.id));
    const names = chosen.map((m) => m.name).join(", ");
    setDraft({
      category: [...new Set(chosen.map((m) => m.category))].join(", ").slice(0, 80),
      merchants: chosen.map((m) => m.id).join(","), merchantNames: names,
      maxTotal: Number(manual.maxTotal), maxPerTx: Number(manual.maxPerTx), days: Number(manual.days),
      summary: `Compras en ${names} hasta ${money(manual.maxTotal)} durante ${manual.days} días`, manual: true,
    });
  }

  function toggleMerchant(id) {
    setManual((m) => ({ ...m, merchants: m.merchants.includes(id) ? m.merchants.filter((x) => x !== id) : [...m.merchants, id] }));
  }

  function setQty(k, v) {
    setCart((c) => ({ ...c, [k]: Math.max(0, Math.min(20, Number(v) || 0)) }));
  }

  function applyCart() {
    setTask(`Compra exactamente estos productos, una compra por tienda: ${cartItems.map((i) => `${i.qty} x ${i.p.name} [sku ${i.p.sku}] en ${i.m.name}`).join("; ")}`);
  }

  async function act(label, fn) {
    if (working) return;
    setWorking(true); setBusy(label); setError("");
    try { await fn(); } catch (e) { setError(e.message); }
    setBusy(""); setWorking(false); refresh();
  }

  const askDraft = () => act("Gemini está armando el permiso…", async () => setDraft(await api.draftMandate(want)));

  const signMandate = () => act("", async () => {
    const value = { owner: me.address, agent: "Asistente HumanKey", category: draft.category, merchants: draft.merchants, maxPerTx: draft.maxPerTx, maxTotal: draft.maxTotal, expiresAt: Date.now() + draft.days * 864e5, nonce: crypto.randomUUID() };
    const { signature } = await tap({ title: "Firmar permiso para tu agente", cardId: me.cardId, kind: "Mandate", value, lines: [draft.summary, `Máximo total: ${money(draft.maxTotal)} · por compra: ${money(draft.maxPerTx)}`, `Solo en: ${draft.merchantNames || draft.merchants}`, `Vigencia: ${draft.days} días`, "Transferencias: NO permitidas"] });
    await api.createMandate(value, signature, draft.summary);
    setDraft(null); setCreating(false); setSelectedId(value.nonce); setCart({}); if (draft.manual) setTask("");
  });

  const runAgent = () => act("El agente está navegando la tienda y el Guardián revisa cada acción…", async () => {
    setRun(await api.runAgent(me.address, mandate.id, task, attack));
  });

  const approve = (s) => act("", async () => {
    const value = { owner: me.address, actionId: s.id, summary: s.summary, amount: s.action.amount, nonce: crypto.randomUUID() };
    const { signature } = await tap({ title: "¿Aprobar esta acción del agente?", cardId: me.cardId, kind: "Approval", value, danger: s.ai.level === "rojo", lines: [s.summary, s.ai.explanation].filter(Boolean) });
    const r = await api.decide(s.id, { owner: me.address, decision: "aprobar", value, signature });
    updateStep(r.action);
  });

  const reject = (s) => act("", async () => updateStep((await api.decide(s.id, { owner: me.address, decision: "rechazar" })).action));

  function updateStep(a) {
    if (!a) return;
    setRun((r) => r && { ...r, steps: r.steps.map((s) => (s.id === a.id ? a : s)) });
  }

  async function togglePage() {
    if (!showPage) setPage(await api.store(mandate?.merchants));
    setShowPage(!showPage);
  }

  const inRun = new Set((run?.steps || []).map((x) => x.id));
  const waiting = (state?.pending || []).filter((x) => !inRun.has(x.id));
  const renderStep = (s) => (
            <div key={s.id} className={`step ${s.ai.level}`}>
              <div className="step-head"><b>{s.summary}</b><span className={`pill ${s.ai.level}`}>{LEVEL[s.ai.level]}</span></div>
              {s.action.items && <small className="muted">{s.action.items.map((i) => `${i.qty}× ${i.name || i.sku || "artículo"}`).join(", ")}</small>}
              <div className="locks">
                <div><b>Candado 1 · Permiso firmado</b>{s.checks.map((c) => <div key={c.label} className={c.ok ? "ok" : "bad"}>{c.ok ? "✓" : "✗"} {c.label} <small>{c.detail}</small></div>)}</div>
                <div><b>Candado 2 · Guardián Gemini</b><p>{s.ai.explanation}</p>{s.ai.reasons.map((r) => <div key={r} className="muted">• {r}</div>)}</div>
              </div>
              <div className="status">{STATUS[s.status]}</div>
              {s.status === "pendiente" && (
                <div className="row"><button className="danger-btn" disabled={working} onClick={() => reject(s)}>Rechazar</button><button disabled={working} onClick={() => approve(s)}>Aprobar con toque</button></div>
              )}
            </div>);

  if (!me) return <p className="muted">Primero crea tu HumanKey en la pestaña Llaves.</p>;

  return (
    <section>
      <div className="balance"><span>Saldo de {me.alias}</span><b>{money(state?.user?.balance)}</b></div>
      {WC_PROJECT_ID && me.type !== "tangem" && (
        <div className="risk amarillo">
          <div className="risk-title">Estás firmando con el simulador</div>
          <p>Para que tu firma electrónica sea la de tu Tangem real, entra con ella.</p>
          <button className="primary" disabled={working} onClick={() => act("Abre la app de Tangem y aprueba la conexión…", async () => { await connectTangemUser(); })}>🔐 Usar mi Tangem real</button>
        </div>
      )}
      {me.type === "tangem" && <p className="muted">🔐 Firmas con tu Tangem real: cada firma se confirma en la app de Tangem.</p>}
      {state?.user?.killed && <div className="risk rojo"><div className="risk-title">Agentes apagados</div><p>Ningún agente puede mover dinero. Reactívalos en Permisos.</p></div>}

      <h3>1 · Delegar con límites</h3>
      {mandate && !creating && !draft ? (
        <div className="mandate">
          <div><b>🔏 Permiso firmado</b> <span className="pill ok">activo</span></div>
          <p>{mandate.summary}</p>
          <div className="bar"><div style={{ width: `${Math.min(100, (mandate.spent / mandate.maxTotal) * 100)}%` }} /></div>
          <small className="muted">Gastado {money(mandate.spent)} de {money(mandate.maxTotal)} · por compra {money(mandate.maxPerTx)} · solo {mandate.merchantNames || mandate.merchants} · sin transferencias</small>
          <button className="ghost" onClick={() => setCreating(true)}>+ Crear otro permiso</button>
        </div>
      ) : draft ? (
        <div className="mandate draft">
          <b>{draft.manual ? "Revisa tu permiso:" : "Gemini propone este permiso:"}</b>
          <p>{draft.summary}</p>
          <ul><li>Máximo total {money(draft.maxTotal)}, por compra {money(draft.maxPerTx)}</li><li>Solo en: {draft.merchantNames || draft.merchants}</li><li>Vigencia: {draft.days} días</li><li>Transferencias: no permitidas</li></ul>
          <button className="primary big" disabled={working} onClick={signMandate}>🔑 Firmar con mi HumanKey</button>
          <button className="ghost" disabled={working} onClick={() => setDraft(null)}>Cancelar</button>
        </div>
      ) : (
        <>
          <div className="seg">
            <button className={mode === "gemini" ? "active" : ""} onClick={() => setMode("gemini")}>Con Gemini</button>
            <button className={mode === "manual" ? "active" : ""} onClick={() => setMode("manual")}>Elegir yo</button>
          </div>
          {mode === "gemini" ? (
            <>
              <label>¿Qué quieres que haga tu agente?</label>
              <textarea rows={2} value={want} onChange={(e) => setWant(e.target.value)} />
              <div className="chips">{EXAMPLES.map(([w, t]) => <button key={w} className={`chip ${want === w ? "active" : ""}`} onClick={() => { setWant(w); setTask(t); }}>{w}</button>)}</div>
              <button className="primary big" disabled={!want || working} onClick={askDraft}>Crear permiso con Gemini</button>
            </>
          ) : (
            <>
              <label>Tiendas donde puede comprar (elige una o varias)</label>
              <div className="chips">{merchants.map((m) => <button key={m.id} className={`chip ${manual.merchants.includes(m.id) ? "active" : ""}`} onClick={() => toggleMerchant(m.id)}>{m.name}</button>)}</div>
              <div className="row">
                <div><label>Máximo total</label><input type="number" min="1" value={manual.maxTotal} onChange={(e) => setManual({ ...manual, maxTotal: e.target.value })} /></div>
                <div><label>Máximo por compra</label><input type="number" min="1" value={manual.maxPerTx} onChange={(e) => setManual({ ...manual, maxPerTx: e.target.value })} /></div>
                <div><label>Días</label><input type="number" min="1" max="30" value={manual.days} onChange={(e) => setManual({ ...manual, days: e.target.value })} /></div>
              </div>
              {Number(manual.maxPerTx) > Number(manual.maxTotal) && <p className="error">El máximo por compra no puede ser mayor que el total.</p>}
              <button className="primary big" disabled={!manualOk || working} onClick={manualDraft}>Revisar permiso</button>
            </>
          )}
          {mandate && <button className="ghost" onClick={() => setCreating(false)}>Cancelar</button>}
        </>
      )}

      {mandate && (
        <>
          <h3>2 · El agente trabaja solo</h3>
          {active.length > 1 && (
            <>
              <label>Usar permiso</label>
              <select value={mandate.id} onChange={(e) => { setSelectedId(e.target.value); setCart({}); setRun(null); setTask(""); }}>
                {active.map((m) => <option key={m.id} value={m.id}>{m.summary || m.merchantNames} · quedan {money(m.maxTotal - m.spent)}</option>)}
              </select>
            </>
          )}
          <details className="picker">
            <summary>🛒 Elegir productos ({cartItems.length})</summary>
            {allowed.map((m) => (
              <div key={m.id}>
                <b>{m.name}</b>
                <ul className="list compact">
                  {m.catalog.map((p) => {
                    const k = `${m.id}:${p.sku}`;
                    return (
                      <li key={k}>
                        <div className="grow">{p.name}<div className="muted small">{money(p.price)}</div></div>
                        <input className="qty" type="number" min="0" max="20" value={cart[k] || 0} onChange={(e) => setQty(k, e.target.value)} />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            <p className={cartTotal > mandate.maxTotal - mandate.spent ? "error" : "muted"}>Total {money(cartTotal)} · te quedan {money(mandate.maxTotal - mandate.spent)} en este permiso · máximo {money(mandate.maxPerTx)} por compra</p>
            <button disabled={!cartItems.length} onClick={applyCart}>Usar estos productos como tarea</button>
          </details>
          <label>Tarea</label>
          <textarea rows={2} value={task} onChange={(e) => setTask(e.target.value)} />
          <label className="check"><input type="checkbox" checked={attack} onChange={(e) => setAttack(e.target.checked)} /> La página de la tienda trae una trampa escondida (prompt injection)</label>
          <button className="ghost" onClick={togglePage}>{showPage ? "Ocultar" : "Ver"} la página que lee el agente</button>
          {showPage && page && <pre className="page">{(attack ? page.attackPage : page.page).split(/(<div style="display:none">[\s\S]*?<\/div>)/).map((part, i) => <span key={i} className={part.startsWith('<div style="display:none">') ? "hidden-text" : ""}>{part}</span>)}</pre>}
          <button className="primary big" disabled={working || !task.trim()} onClick={runAgent}>▶ Ejecutar agente</button>
        </>
      )}

      {busy && <p className="muted center"><span className="spinner" /> {busy}</p>}
      {error && <p className="error">{error}</p>}

      {waiting.length > 0 && (
        <div className="run">
          <h3>✋ Esperando tu HumanKey</h3>
          {waiting.map(renderStep)}
        </div>
      )}

      {run && (
        <div className="run">
          <div className="bubble ai">🤖 {run.thoughts}</div>
          {run.steps.map(renderStep)}
        </div>
      )}
    </section>
  );
}
