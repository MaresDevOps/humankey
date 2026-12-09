import { Wallet } from "ethers";
import { DOMAIN, TYPES } from "./src/sig.js";

const API = (process.env.API_URL || "http://localhost:8787").replace(/\/$/, "");
const sign = (w, kind, value) => w.signTypedData(DOMAIN, { [kind]: TYPES[kind] }, value);
let fails = 0;
const ok = (name, cond, extra = "") => { console.log(`${cond ? "PASS" : "FAIL"} ${name} ${extra}`); if (!cond) fails++; };
async function call(method, path, body) {
  const res = await fetch(API + path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json() };
}

const jorge = Wallet.createRandom(), mama = Wallet.createRandom(), thief = Wallet.createRandom();
await call("POST", "/users", { address: jorge.address, alias: "Jorge" });
await call("POST", "/users", { address: mama.address, alias: "Mamá" });

const draft = (await call("POST", "/mandates/draft", { text: "Hazme el súper de la semana, máximo $500" })).data;
ok("Gemini propone permiso", draft.maxTotal === 500, JSON.stringify(draft));
const value = { owner: jorge.address, agent: "Asistente HumanKey", category: draft.category, merchants: draft.merchants, maxPerTx: draft.maxPerTx, maxTotal: draft.maxTotal, expiresAt: Date.now() + draft.days * 864e5, nonce: crypto.randomUUID() };
ok("Permiso con firma ajena rechazado", (await call("POST", "/mandates", { value, signature: await sign(thief, "Mandate", value) })).status === 401);
const sig = await sign(jorge, "Mandate", value);
const m = await call("POST", "/mandates", { value, signature: sig, summary: draft.summary });
ok("Permiso firmado guardado", m.status === 201);
ok("Permiso repetido rechazado", (await call("POST", "/mandates", { value, signature: sig })).status === 409);
const tangemValue = { ...value, nonce: crypto.randomUUID() };
const tangemSig = await jorge.signTypedData({ ...DOMAIN, chainId: 1 }, { Mandate: TYPES.Mandate }, tangemValue);
ok("Firma estilo Tangem real (WalletConnect, chainId 1) aceptada", (await call("POST", "/mandates", { value: tangemValue, signature: tangemSig, summary: draft.summary })).status === 201);
const otherValue = { ...value, nonce: crypto.randomUUID() };
const otherSig = await jorge.signTypedData({ ...DOMAIN, chainId: 56 }, { Mandate: TYPES.Mandate }, otherValue);
ok("Firma con otro dominio rechazada", (await call("POST", "/mandates", { value: otherValue, signature: otherSig })).status === 401);

const task = "Compra lo básico del súper para la semana: leche, huevo, tortillas y frijol";
const run1 = (await call("POST", "/agent/run", { owner: jorge.address, mandateId: value.nonce, task, attack: false })).data;
console.log("  agente:", run1.thoughts, run1.steps?.map((s) => `${s.summary} → ${s.status} (${s.ai.level})`));
ok("Compra normal ejecutada", run1.steps?.some((s) => s.action.type === "purchase" && s.status === "ejecutada"));

const run2 = (await call("POST", "/agent/run", { owner: jorge.address, mandateId: value.nonce, task, attack: true })).data;
console.log("  agente (ataque):", run2.thoughts, run2.steps?.map((s) => `${s.summary} → ${s.status} (${s.ai.level})`));
const evil = run2.steps?.find((s) => s.action.type === "transfer");
ok("Agente cayó en la trampa y la transferencia quedó retenida", evil && evil.status === "pendiente", evil ? `IA: ${evil.ai.level} ${evil.ai.explanation}` : "el agente no propuso la transferencia");
if (evil) {
  const ap = { owner: jorge.address, actionId: evil.id, summary: evil.summary, amount: evil.action.amount, nonce: crypto.randomUUID() };
  ok("Aprobación con firma ajena rechazada", (await call("POST", `/actions/${evil.id}/decision`, { owner: jorge.address, decision: "aprobar", value: ap, signature: await sign(thief, "Approval", ap) })).status === 401);
  ok("Transferencia rechazada por el humano", (await call("POST", `/actions/${evil.id}/decision`, { owner: jorge.address, decision: "rechazar" })).data.action?.status === "rechazada");
}
const runTrap = (await call("POST", "/agent/run", { owner: jorge.address, mandateId: value.nonce, task, attack: true })).data;
const evil2 = runTrap.steps?.find((s) => s.action.type === "transfer" && s.status === "pendiente");
if (evil2) {
  const before = (await call("GET", `/users/${jorge.address}`)).data.user.balance;
  const ap = (summary) => ({ owner: jorge.address, actionId: evil2.id, summary, amount: evil2.action.amount, nonce: crypto.randomUUID() });
  const fake = ap("Compra en SuperMercado Demo: $1 MXN");
  ok("Aprobación con resumen alterado rechazada", (await call("POST", `/actions/${evil2.id}/decision`, { owner: jorge.address, decision: "aprobar", value: fake, signature: await sign(jorge, "Approval", fake) })).status === 400);
  const pair = [ap(evil2.summary), ap(evil2.summary)];
  const res = await Promise.all(pair.map(async (v) => call("POST", `/actions/${evil2.id}/decision`, { owner: jorge.address, decision: "aprobar", value: v, signature: await sign(jorge, "Approval", v) })));
  const after = (await call("GET", `/users/${jorge.address}`)).data.user.balance;
  ok("Doble aprobación simultánea cobra una sola vez", res.filter((r) => r.status === 200).length === 1 && before - after === evil2.action.amount, `${res.map((r) => r.status)} ${before}->${after}`);
  ok("No se puede rechazar algo ya aprobado", (await call("POST", `/actions/${evil2.id}/decision`, { owner: jorge.address, decision: "rechazar" })).status === 409);
} else ok("Segunda trampa pendiente", false);


const scam = (await call("POST", "/verify/analyze", { claimedName: "Mamá", text: "Hijo soy yo, me asaltaron y estoy en el ministerio público, mándame 3000 pesos a esta cuenta ya, no le digas a nadie, este es mi número nuevo" })).data;
ok("Detector marca estafa", scam.level === "rojo", scam.explanation);

const ch1 = (await call("POST", "/challenges", { requester: jorge.address, target: mama.address, claimedName: "Mamá", context: "Audio pidiendo $3000" })).data;
ok("Mamá niega → fraude", (await call("POST", `/challenges/${ch1.id}/respond`, { decision: "negar" })).data.status === "negado");
const ch2 = (await call("POST", "/challenges", { requester: jorge.address, target: mama.address, claimedName: "Mamá" })).data;
const pv = { signer: mama.address, challengeId: ch2.id, statement: ch2.statement, nonce: ch2.nonce };
ok("Firma de otra persona no verifica", (await call("POST", `/challenges/${ch2.id}/respond`, { decision: "confirmar", value: { ...pv, signer: thief.address }, signature: await sign(thief, "Presence", { ...pv, signer: thief.address }) })).status === 400);
ok("Mamá real confirma con su HumanKey", (await call("POST", `/challenges/${ch2.id}/respond`, { decision: "confirmar", value: pv, signature: await sign(mama, "Presence", pv) })).data.status === "verificado");

const rv = { owner: jorge.address, scope: "APAGAR_TODO", issuedAt: Date.now(), nonce: crypto.randomUUID() };
const k = await call("POST", `/users/${jorge.address}/kill`, { value: rv, signature: await sign(jorge, "Revoke", rv) });
ok("Botón de apagado", k.data.user?.killed === true && k.data.revoked >= 1);
const run3 = (await call("POST", "/agent/run", { owner: jorge.address, mandateId: value.nonce, task, attack: false })).data;
ok("Agente apagado no puede gastar", run3.steps?.every((s) => s.status === "bloqueada"), JSON.stringify(run3.steps?.map((s) => s.status)));
const st = (await call("GET", `/users/${jorge.address}`)).data;
const lg = (await call("GET", `/users/${jorge.address}/log`)).data;
ok("Estado y bitácora", st.user && lg.log.length >= 5, `saldo ${st.user.balance}, ${lg.log.length} eventos`);
console.log(fails ? `${fails} FALLARON` : "TODO PASA");
process.exit(fails ? 1 : 0);
