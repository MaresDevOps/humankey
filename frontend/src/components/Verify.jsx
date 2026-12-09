import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { humanKey } from "../key/humanKey.js";
import { useTap } from "./Tap.jsx";

const SAMPLE = "Hijo, soy yo, tu mamá. Me asaltaron y estoy en el ministerio público. Necesito que me deposites 3,000 pesos ahorita a esta cuenta para salir. Este es mi número nuevo, no le digas a nadie, por favor apúrate.";
const LABEL = { verde: "Parece normal", amarillo: "Ten cuidado", rojo: "Probable estafa" };

function toBase64(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(file); });
}

function Incoming({ me, state, refresh }) {
  const tap = useTap();
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const pending = (state?.incomingChallenges || []).filter((c) => Date.now() - c.createdAt < 5 * 60 * 1000);
  const [statuses, setStatuses] = useState({});
  useEffect(() => {
    pending.forEach((c) => { if (!statuses[c.id]) api.getChallenge(c.id).then((r) => setStatuses((s) => ({ ...s, [c.id]: r }))); });
  }, [pending.map((c) => c.id).join()]);
  const open = pending.filter((c) => statuses[c.id]?.status === "pendiente");
  if (!open.length) return null;

  async function respond(c, decision) {
    if (working) return;
    setWorking(true); setError("");
    try {
      const ch = statuses[c.id];
      let body = { decision };
      if (decision === "confirmar") {
        const value = { signer: me.address, challengeId: ch.id, statement: ch.statement, nonce: ch.nonce };
        const { signature } = await tap({ title: "Confirmar que eres tú", cardId: me.cardId, kind: "Presence", value, lines: [`${ch.requesterAlias} quiere saber si de verdad le pediste esto:`, ch.context || "—"] });
        body = { decision, value, signature };
      }
      const r = await api.respond(c.id, body);
      setStatuses((s) => ({ ...s, [c.id]: r }));
    } catch (e) { setError(e.message); }
    setWorking(false); refresh();
  }

  return (
    <div className="incoming">
      {open.map((c) => (
        <div key={c.id} className="risk amarillo">
          <div className="risk-title">📨 {c.requesterAlias} quiere confirmar que eres tú</div>
          <p>Le llegó un mensaje a tu nombre: “{c.context || "sin detalle"}”. ¿Fuiste tú?</p>
          <div className="row"><button className="danger-btn" disabled={working} onClick={() => respond(c, "negar")}>No fui yo</button><button className="primary" disabled={working} onClick={() => respond(c, "confirmar")}>Sí, toco mi HumanKey</button></div>
        </div>
      ))}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export default function Verify({ me, state, refresh }) {
  const contacts = humanKey.list().filter((c) => c.cardId !== me?.cardId);
  const [contactId, setContactId] = useState("");
  const [text, setText] = useState("");
  const [audio, setAudio] = useState(null);
  const saveKey = `humankey.verify.${me?.address}`;
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem(saveKey)) || {}; } catch { return {}; } })();
  const [result, setResult] = useState(saved.result || null);
  const [challenge, setChallenge] = useState(saved.challenge || null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const timer = useRef(null);
  const contact = contacts.find((c) => c.cardId === contactId) || contacts[0];

  useEffect(() => { sessionStorage.setItem(saveKey, JSON.stringify({ result, challenge })); }, [saveKey, result, challenge]);
  useEffect(() => {
    if (challenge?.status === "pendiente") poll(challenge.id);
    return () => clearInterval(timer.current);
  }, []);

  function poll(cid) {
    clearInterval(timer.current);
    const tick = async () => {
      const r = await api.getChallenge(cid).catch(() => null);
      if (r) setChallenge(r);
      if (r && r.status !== "pendiente") clearInterval(timer.current);
    };
    tick();
    timer.current = setInterval(tick, 2000);
  }

  async function useSampleAudio() {
    setError("");
    try {
      const blob = await (await fetch("/voz-clonada-mama.wav")).blob();
      setAudio({ name: "voz-clonada-mama.wav", file: new File([blob], "voz-clonada-mama.wav", { type: "audio/wav" }), url: URL.createObjectURL(blob) });
      setText("");
    } catch { setError("No encontré el audio de ejemplo"); }
  }

  async function analyze() {
    setBusy("Gemini está escuchando y buscando señales de estafa…"); setError(""); setResult(null); setChallenge(null);
    try {
      const body = { claimedName: contact?.alias };
      if (audio) Object.assign(body, { audioBase64: await toBase64(audio.file), mimeType: audio.file.type || "audio/wav" });
      else body.text = text;
      setResult(await api.analyze(body));
    } catch (e) { setError(e.message); }
    setBusy("");
  }

  async function sendChallenge() {
    if (busy) return;
    setBusy("Enviando reto…"); setError("");
    try {
      const ch = await api.challenge(me.address, contact.address, contact.alias, (result?.transcript || text).slice(0, 200));
      setChallenge(ch);
      poll(ch.id);
    } catch (e) { setError(e.message); }
    setBusy(""); refresh();
  }

  if (!me) return <p className="muted">Primero crea tu HumanKey en la pestaña Llaves.</p>;

  return (
    <section>
      <Incoming me={me} state={state} refresh={refresh} />
      <h2>¿Eres tú de verdad?</h2>
      <p className="muted">Te llegó un audio o mensaje pidiendo dinero. Una voz se puede clonar con IA; su HumanKey no.</p>
      <label>¿Quién dice ser?</label>
      <select value={contact?.cardId || ""} onChange={(e) => setContactId(e.target.value)}>
        {contacts.map((c) => <option key={c.cardId} value={c.cardId}>{c.alias}</option>)}
      </select>
      {!contacts.length && <p className="muted">Crea en Llaves el usuario de la persona que dice ser (un familiar o socio).</p>}
      <label>Audio</label>
      <div className="row">
        <button onClick={useSampleAudio}>🎙️ Usar audio de ejemplo (voz generada con IA)</button>
        <label className="file-btn">Subir audio<input type="file" accept="audio/*" onChange={(e) => { const f = e.target.files[0]; if (f) { setAudio({ name: f.name, file: f, url: URL.createObjectURL(f) }); setText(""); } }} /></label>
      </div>
      {audio && <div className="audio"><audio controls src={audio.url} /><button className="ghost" onClick={() => setAudio(null)}>Quitar</button></div>}
      {!audio && (
        <>
          <label>o pega el mensaje</label>
          <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Pega aquí el mensaje de WhatsApp…" />
          <button className="ghost" onClick={() => setText(SAMPLE)}>Usar mensaje de ejemplo</button>
        </>
      )}
      <button className="primary big" disabled={!contact || (!audio && !text) || !!busy} onClick={analyze}>Analizar con Gemini</button>
      {busy && <p className="muted center"><span className="spinner" /> {busy}</p>}
      {error && <p className="error">{error}</p>}

      {result && (
        <div className={`risk ${result.level}`}>
          <div className="risk-title">{LABEL[result.level]}</div>
          {result.transcript && <p className="muted">“{result.transcript}”</p>}
          <p>{result.explanation}</p>
          <ul>{(result.signals || []).map((s) => <li key={s}>{s}</li>)}</ul>
          <p><b>{result.advice}</b></p>
          {(!challenge || challenge.status !== "pendiente") && <button className="primary big" disabled={!!busy} onClick={sendChallenge}>🔑 Pedir a {contact.alias} que toque su HumanKey</button>}
        </div>
      )}

      {challenge && (
        <div className={`verdict ${challenge.status}`}>
          {challenge.status === "pendiente" && <><span className="spinner" /> Esperando a que {challenge.targetAlias} toque su HumanKey… <div className="muted small">Cambia al teléfono de {challenge.targetAlias} arriba para responder</div></>}
          {challenge.status === "verificado" && <>✅ Es {challenge.targetAlias} de verdad: firmó con su HumanKey.</>}
          {challenge.status === "negado" && <>🚨 {challenge.targetAlias} dice que NO fue. Es una estafa: no mandes dinero.</>}
          {challenge.status === "expirado" && <>🚨 Nadie firmó con la HumanKey de {challenge.targetAlias}. Trátalo como estafa.</>}
        </div>
      )}
    </section>
  );
}
