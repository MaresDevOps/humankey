import { createContext, useContext, useRef, useState } from "react";
import { humanKey } from "../key/humanKey.js";
import { WC_PROJECT_ID } from "../key/walletConnect.js";
import { connectTangemUser } from "../key/tangemUser.js";

const TapContext = createContext(null);
export const useTap = () => useContext(TapContext);

export function TapProvider({ children }) {
  const [req, setReq] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resolver = useRef(null);
  const [armed, setArmed] = useState(false);

  function requestTap({ title, lines = [], kind, value, cardId, danger }) {
    if (resolver.current) return Promise.reject(new Error("Ya hay una firma en curso"));
    setError(""); setBusy(false);
    setReq({ title, lines, kind, value, cardId, danger });
    setArmed(false);
    setTimeout(() => setArmed(true), 600);
    return new Promise((resolve, reject) => { resolver.current = { resolve, reject }; });
  }

  async function tap(card) {
    if (busy || !armed) return;
    setBusy(true); setError("");
    try {
      const signature = await humanKey.signTyped(card.cardId, req.kind, req.value);
      resolver.current.resolve({ signature, card });
      resolver.current = null;
      setReq(null);
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  async function useRealTangem() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const owner = String(req.value.owner || req.value.signer || "").toLowerCase();
      const card = await connectTangemUser();
      if (card.address.toLowerCase() === owner) {
        const signature = await humanKey.signTyped(card.cardId, req.kind, req.value);
        resolver.current.resolve({ signature, card });
        resolver.current = null;
        setReq(null);
      } else {
        resolver.current?.reject(new Error("Tu Tangem real quedó conectada y ahora es tu usuario. Vuelve a crear el permiso: esta vez lo firma tu Tangem."));
        resolver.current = null;
        setReq(null);
      }
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  function cancel() {
    resolver.current?.reject(new Error("Cancelaste: no se firmó nada"));
    resolver.current = null;
    setReq(null);
  }

  const cards = humanKey.list();
  const ordered = req ? [...cards.filter((c) => c.cardId === req.cardId), ...cards.filter((c) => c.cardId !== req.cardId)] : [];
  return (
    <TapContext.Provider value={requestTap}>
      {children}
      {req && (
        <div className="overlay">
          <div className={`sheet ${req.danger ? "danger" : ""}`}>
            <h2>{req.title}</h2>
            <ul className="sign-lines">{req.lines.map((l) => <li key={l}>{l}</li>)}</ul>
            <div className={`nfc ${busy ? "active" : ""}`}><div className="phone">📱</div><div className="waves" /></div>
            <p className="muted center">{busy ? "Firmando… Si elegiste tu Tangem real, abre la app de Tangem, revisa y toca tu tarjeta." : "Toca una llave: las de simulador firman aquí; tu Tangem real firma en la app de Tangem."}</p>
            <div className="tap-cards">
              {ordered.map((c) => (
                <button key={c.cardId} disabled={busy || !armed} className={`tangem-card ${c.cardId === req.cardId ? "" : "other"}`} onClick={() => tap(c)}>
                  <span>{c.type === "tangem" ? "TANGEM REAL · APP" : "SIMULADOR · HUMANKEY"}</span><b>{c.alias}</b><small>{c.cardId}</small>
                </button>
              ))}
            </div>
            {WC_PROJECT_ID && !ordered.some((c) => c.type === "tangem" && c.cardId === req.cardId) && (
              <button className="primary big" disabled={busy} onClick={useRealTangem}>🔐 Firmar con mi Tangem real</button>
            )}
            {error && <p className="error center">{error}</p>}
            <button className="ghost big" disabled={busy || !armed} onClick={cancel}>No firmar</button>
          </div>
        </div>
      )}
    </TapContext.Provider>
  );
}
