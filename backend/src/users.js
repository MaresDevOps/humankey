import { merchantNames } from "./store.js";
import { alert, get, getUser, json, log, norm, now, put, query, update, useNonce, userPk } from "./db.js";
import { createHash } from "node:crypto";
import { signedBy, signedChain } from "./sig.js";

export const STARTING_BALANCE = 10000;
const FRESH_MS = 2 * 60 * 1000;

export async function registerUser({ address, alias }) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address || "")) return json(400, { error: "Dirección inválida" });
  const existing = await getUser(address);
  if (existing) return json(200, existing);
  const user = { pk: userPk(address), sk: "PROFILE", address: norm(address), alias: String(alias || "Sin nombre").slice(0, 40), balance: STARTING_BALANCE, killed: false, createdAt: now() };
  await put(user);
  return json(201, user);
}

export async function userState(address) {
  const user = await getUser(address);
  if (!user) return json(404, { error: "HumanKey no registrada" });
  const [mandates, actions, challenges] = await Promise.all([
    query(userPk(address), "MANDATE#"),
    query(userPk(address), "ACTION#"),
    query(userPk(address), "CHALLENGE#"),
  ]);
  return json(200, {
    user,
    mandates: mandates.sort((a, b) => b.createdAt - a.createdAt).map((m) => ({ ...m, merchantNames: merchantNames(m.merchants) })),
    pending: actions.filter((a) => a.status === "pendiente").sort((a, b) => b.at - a.at),
    incomingChallenges: challenges.filter((c) => c.role === "target").sort((a, b) => b.createdAt - a.createdAt),
  });
}

export async function userLog(address) {
  return json(200, { log: await query(userPk(address), "LOG#", { newestFirst: true, limit: 100 }) });
}

export async function createMandate({ value, signature, summary }) {
  if (!value || !signature) return json(400, { error: "Falta el permiso firmado" });
  const user = await getUser(value.owner);
  if (!user) return json(404, { error: "HumanKey no registrada" });
  if (!signedBy("Mandate", value, signature, value.owner)) return json(401, { error: "La firma no corresponde a tu HumanKey" });
  if (Number(value.expiresAt) <= now()) return json(400, { error: "El permiso ya venció" });
  if (!(await useNonce(value.nonce))) return json(409, { error: "Este permiso ya se había usado" });
  const mandate = {
    pk: userPk(value.owner), sk: `MANDATE#${value.nonce}`, id: value.nonce,
    owner: norm(value.owner), agent: value.agent, category: value.category, merchants: value.merchants,
    maxPerTx: Number(value.maxPerTx), maxTotal: Number(value.maxTotal), expiresAt: Number(value.expiresAt),
    spent: 0, revoked: false, summary: String(summary || "").slice(0, 200), signature, signedValue: value, createdAt: now(),
  };
  await put(mandate);
  await log(value.owner, { kind: "permiso", status: "firmado", title: `Permiso firmado: ${mandate.summary || mandate.category}`, detail: `Hasta $${mandate.maxTotal} MXN · ${mandate.merchants}`, signature });
  return json(201, mandate);
}

export async function setKill(address, { value, signature }) {
  if (!value || norm(value.owner) !== norm(address)) return json(400, { error: "Solicitud inválida" });
  if (!signedBy("Revoke", value, signature, address)) return json(401, { error: "La firma no corresponde a tu HumanKey" });
  if (Math.abs(now() - Number(value.issuedAt)) > FRESH_MS) return json(400, { error: "La solicitud expiró, vuelve a tocar tu HumanKey" });
  if (!(await useNonce(value.nonce))) return json(409, { error: "Solicitud repetida" });
  const kill = value.scope === "APAGAR_TODO";
  if (!kill && value.scope !== "REACTIVAR") return json(400, { error: "Alcance desconocido" });
  const user = await update(userPk(address), "PROFILE", { killed: kill });
  let revoked = 0;
  if (kill) {
    const mandates = await query(userPk(address), "MANDATE#");
    await Promise.all(mandates.filter((m) => !m.revoked).map((m) => { revoked++; return update(m.pk, m.sk, { revoked: true }); }));
    const pending = (await query(userPk(address), "ACTION#")).filter((a) => a.status === "pendiente");
    await Promise.all(pending.map((a) => update(a.pk, a.sk, { status: "bloqueada", resolvedAt: now() })));
    await alert("HumanKey: agentes apagados", `${user.alias} apagó a todos sus agentes con su HumanKey. Permisos revocados: ${revoked}.`);
  }
  await log(address, { kind: "apagado", status: kill ? "apagado" : "reactivado", title: kill ? "Botón de apagado: todos los agentes sin permisos" : "Agentes reactivados", detail: kill ? `${revoked} ${revoked === 1 ? "permiso revocado" : "permisos revocados"}` : "Se necesitan permisos nuevos", signature });
  return json(200, { user, revoked });
}

export async function getMandate(owner, mandateId) {
  return get(userPk(owner), `MANDATE#${mandateId}`);
}

export async function certificate(id) {
  const [owner, mandateId] = String(id || "").split("_");
  if (!/^0x[0-9a-fA-F]{40}$/.test(owner || "") || !mandateId) return json(400, { error: "Certificado inválido" });
  const [user, m] = await Promise.all([getUser(owner), getMandate(owner, mandateId)]);
  if (!user || !m) return json(404, { error: "Este certificado no existe" });
  const chainId = signedChain("Mandate", m.signedValue, m.signature, owner);
  const tokenId = createHash("sha256").update(m.signature).digest("hex").slice(0, 12).toUpperCase();
  return json(200, {
    id, tokenId, valid: chainId > 0, chainId, signer: chainId === 80002 ? "Simulador HumanKey" : chainId ? "Tangem real (WalletConnect)" : "Desconocido",
    owner: m.owner, alias: user.alias, summary: m.summary || m.category, category: m.category, merchants: m.merchants, merchantNames: merchantNames(m.merchants),
    maxTotal: m.maxTotal, maxPerTx: m.maxPerTx, spent: m.spent, expiresAt: m.expiresAt, revoked: m.revoked, createdAt: m.createdAt,
    signature: m.signature, signedValue: m.signedValue,
  });
}
