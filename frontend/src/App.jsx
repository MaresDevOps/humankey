import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";
import { humanKey } from "./key/humanKey.js";
import { TapProvider } from "./components/Tap.jsx";
import Agent from "./components/Agent.jsx";
import Permissions from "./components/Permissions.jsx";
import Verify from "./components/Verify.jsx";
import Log from "./components/Log.jsx";
import Keys from "./components/Keys.jsx";
import WcSheet from "./components/WcSheet.jsx";
import CertPage from "./components/Cert.jsx";

const TABS = [
  { id: "agent", label: "Agente", icon: "🤖" },
  { id: "perms", label: "Permisos", icon: "🔏" },
  { id: "verify", label: "¿Eres tú?", icon: "🎙️" },
  { id: "log", label: "Bitácora", icon: "📜" },
  { id: "keys", label: "Llaves", icon: "🔑" },
];
const ME_KEY = "humankey.me";

const CERT = new URLSearchParams(window.location.search).get("cert");

export default function App() {
  return CERT ? <CertPage id={CERT} /> : <Main />;
}

function Main() {
  const [cards, setCards] = useState(humanKey.list());
  const [meId, setMeId] = useState(localStorage.getItem(ME_KEY) || "");
  const [state, setState] = useState(null);
  const [tab, setTab] = useState(cards.length && !window.location.search.includes("tangem=") ? "agent" : "keys");
  const me = cards.find((c) => c.cardId === meId) || cards[0];

  const refresh = useCallback(async () => {
    if (!me) return setState(null);
    try { setState(await api.state(me.address)); } catch { setState(null); }
  }, [me?.address]);

  useEffect(() => { refresh(); const t = setInterval(refresh, 4000); return () => clearInterval(t); }, [refresh]);
  useEffect(() => {
    const onMe = (e) => { setCards(humanKey.list()); setMeId(e.detail); setState(null); };
    window.addEventListener("humankey:me", onMe);
    return () => window.removeEventListener("humankey:me", onMe);
  }, []);

  function onKeysChange(newMe) {
    setCards(humanKey.list());
    if (newMe) { localStorage.setItem(ME_KEY, newMe); setMeId(newMe); }
  }
  function switchPhone(id) { localStorage.setItem(ME_KEY, id); setMeId(id); setState(null); }

  const incoming = (state?.incomingChallenges || []).filter((c) => (!c.status || c.status === "pendiente") && Date.now() - c.createdAt < 5 * 60 * 1000).length;
  return (
    <TapProvider>
      <div className="app">
        <header className="header">
          <div className="brand">Human<span>Key</span></div>
          {cards.length > 0 && (
            <label className="phone-of">Teléfono de
              <select value={me?.cardId} onChange={(e) => switchPhone(e.target.value)}>
                {cards.map((c) => <option key={c.cardId} value={c.cardId}>{c.alias}</option>)}
              </select>
            </label>
          )}
        </header>
        <div className="tagline">Tu IA propone. Tu llave humana decide.</div>
        <main className="main">
          {tab === "agent" && <Agent me={me} state={state} refresh={refresh} />}
          {tab === "perms" && <Permissions me={me} state={state} refresh={refresh} />}
          {tab === "verify" && <Verify key={me?.cardId} me={me} state={state} refresh={refresh} />}
          {tab === "log" && <Log me={me} />}
          {tab === "keys" && <Keys me={me} onChange={onKeysChange} />}
        </main>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)}>
              <span>{t.icon}</span>{t.label}{t.id === "verify" && incoming > 0 && <i className="badge">{incoming}</i>}
            </button>
          ))}
        </nav>
      </div>
      <WcSheet />
    </TapProvider>
  );
}
