import { createHash } from "node:crypto";
import { askGeminiJSON } from "./gemini.js";
import { alert, get, getUser, id, json, log, norm, now, put, update, userPk } from "./db.js";
import { signedBy } from "./sig.js";

const TTL = 5 * 60 * 1000;
export const STATEMENT = "Confirmo que soy yo quien está pidiendo esto";

export async function analyzeMessage({ claimedName, text, audioBase64, mimeType }) {
  const parts = [{ text: `Eres el detector de estafas de HumanKey. Alguien recibió este ${audioBase64 ? "audio" : "mensaje"} de una persona que dice ser "${claimedName || "un familiar"}".
${audioBase64 ? "Transcribe el audio." : `Mensaje: """${text || ""}"""`}
Evalúa señales de estafa (urgencia, pedir dinero, pedir secreto, número o canal nuevo, historia de emergencia, presión emocional) y si la voz podría ser sintética o clonada.
No puedes asegurar si una voz es real; por eso siempre recomienda verificar con la HumanKey de esa persona.
Responde SOLO JSON: {"transcript": "texto", "level": "verde"|"amarillo"|"rojo", "signals": ["señales cortas"], "explanation": "1-2 frases en español sencillo", "advice": "qué hacer"}` }];
  if (audioBase64) parts.push({ inline_data: { mime_type: mimeType || "audio/wav", data: audioBase64 } });
  const hash = createHash("sha256").update(`${claimedName}|${audioBase64 || text || ""}`).digest("hex");
  const cached = await get(`ANALYSIS#${hash}`, "META").catch(() => null);
  if (cached?.result) return json(200, cached.result);
  const failed = { transcript: text || "", level: "amarillo", signals: ["No se pudo analizar"], explanation: "No pude analizar el mensaje. Intenta de nuevo.", advice: "Verifica con su HumanKey antes de mandar dinero.", failed: true };
  let r = await askGeminiJSON(parts, failed, { budget: 13000 });
  if (r.failed) r = await askGeminiJSON(parts, failed, { budget: 13000 });
  const result = { ...r, level: ["verde", "amarillo", "rojo"].includes(r.level) ? r.level : "amarillo" };
  if (!r.failed) await put({ pk: `ANALYSIS#${hash}`, sk: "META", result, at: now() }).catch(() => null);
  return json(200, result);
}

export async function createChallenge({ requester, target, claimedName, context }) {
  const [from, to] = await Promise.all([getUser(requester), getUser(target)]);
  if (!from || !to) return json(404, { error: "HumanKey no registrada" });
  const cid = id();
  const ch = { pk: `CHALLENGE#${cid}`, sk: "META", id: cid, requester: norm(requester), requesterAlias: from.alias, target: norm(target), targetAlias: to.alias, claimedName: claimedName || to.alias, context: String(context || "").slice(0, 500), nonce: id(), statement: STATEMENT, status: "pendiente", createdAt: now(), expiresAt: now() + TTL };
  await put(ch);
  await Promise.all([
    put({ pk: userPk(target), sk: `CHALLENGE#${cid}`, role: "target", id: cid, requesterAlias: from.alias, context: ch.context, createdAt: ch.createdAt }),
    put({ pk: userPk(requester), sk: `CHALLENGE#${cid}`, role: "requester", id: cid, createdAt: ch.createdAt }),
  ]);
  await alert(`HumanKey: ${from.alias} quiere confirmar que eres tú`, `Alguien que dice ser tú le pidió algo a ${from.alias}. Si fuiste tú, toca tu HumanKey en la app. Si no, ignóralo: es fraude.`);
  await log(requester, { kind: "verificacion", status: "enviado", title: `Reto enviado a la HumanKey de ${to.alias}`, detail: ch.context });
  return json(201, publicChallenge(ch));
}

function publicChallenge(ch) {
  const expired = ch.status === "pendiente" && now() > ch.expiresAt;
  return { id: ch.id, requesterAlias: ch.requesterAlias, targetAlias: ch.targetAlias, target: ch.target, claimedName: ch.claimedName, context: ch.context, nonce: ch.nonce, statement: ch.statement, status: expired ? "expirado" : ch.status, createdAt: ch.createdAt, expiresAt: ch.expiresAt, respondedAt: ch.respondedAt };
}

export async function getChallenge(cid) {
  const ch = await get(`CHALLENGE#${cid}`, "META");
  return ch ? json(200, publicChallenge(ch)) : json(404, { error: "Reto no encontrado" });
}

export async function respondChallenge(cid, { decision, value, signature }) {
  const ch = await get(`CHALLENGE#${cid}`, "META");
  if (!ch) return json(404, { error: "Reto no encontrado" });
  if (ch.status !== "pendiente" || now() > ch.expiresAt) return json(409, { error: "Este reto ya no está activo" });
  let status;
  if (decision === "negar") status = "negado";
  else {
    if (!value || value.challengeId !== cid || value.nonce !== ch.nonce || value.statement !== ch.statement || norm(value.signer) !== ch.target) return json(400, { error: "La respuesta no coincide con el reto" });
    if (!signedBy("Presence", value, signature, ch.target)) return json(401, { error: "Firma inválida: no es la HumanKey de esa persona" });
    status = "verificado";
  }
  const updated = await update(ch.pk, ch.sk, { status, respondedAt: now(), ...(signature ? { signature } : {}) }, { condition: "#status = :p", values: { ":p": "pendiente" } });
  await Promise.all([ch.target, ch.requester].map((u) => update(userPk(u), `CHALLENGE#${cid}`, { status }).catch(() => null)));
  await log(ch.requester, {
    kind: "verificacion", status,
    title: status === "verificado" ? `${ch.targetAlias} confirmó con su HumanKey que es real` : `${ch.targetAlias} dice que NO fue quien lo pidió: es fraude`,
    detail: ch.context, signature,
  });
  return json(200, publicChallenge(updated));
}
