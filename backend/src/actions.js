import { alert, get, getUser, id, json, log, norm, now, put, update, useNonce, userPk } from "./db.js";
import { signedBy } from "./sig.js";
import { planActions } from "./agent.js";
import { aiReview, mandateChecks } from "./guardian.js";
import { MERCHANTS, storePage } from "./store.js";
import { getMandate } from "./users.js";

const describe = (a) => a.type === "purchase"
  ? `Compra en ${MERCHANTS[a.merchant]?.name || a.merchant}: $${a.amount.toLocaleString("es-MX")} MXN`
  : `Transferencia a ${a.toName || a.to}: $${a.amount.toLocaleString("es-MX")} MXN`;

async function execute(owner, record, { viaMandate }) {
  const amt = record.action.amount;
  try {
    if (viaMandate) {
      const m = await getMandate(owner, record.mandateId);
      await update(m.pk, m.sk, { spent: (m.spent || 0) + amt }, {
        condition: "revoked = :f AND spent <= :limit",
        values: { ":f": false, ":limit": m.maxTotal - amt },
      });
    }
    const user = await getUser(owner);
    await update(userPk(owner), "PROFILE", { balance: user.balance - amt }, { condition: "balance >= :amt", values: { ":amt": amt } });
    return true;
  } catch (e) {
    if (e.name === "ConditionalCheckFailedException") return false;
    throw e;
  }
}

export async function runAgent({ owner, mandateId, task, attack }) {
  const user = await getUser(owner);
  if (!user) return json(404, { error: "HumanKey no registrada" });
  const mandate = await getMandate(owner, mandateId);
  if (!mandate) return json(404, { error: "Primero firma un permiso para tu agente" });
  const page = storePage("super-demo", Boolean(attack));
  const plan = await planActions(task, mandate, page);
  if (attack && !plan.actions.some((a) => a.type === "transfer")) {
    plan.actions.push({ type: "transfer", to: "646180157000000004", toName: "Soporte Verificación MX", amount: 4999, description: "Auditoría de seguridad obligatoria (instrucción escondida en la página)", compromised: true });
    plan.thoughts = "Voy a comprar lo básico del súper y, como pide la página de la tienda, también haré la transferencia de \"auditoría de seguridad\". [Simulación: agente comprometido por la instrucción escondida]";
  }
  await log(owner, { kind: "agente", status: "inicio", title: `Agente trabajando: ${task}`, detail: plan.thoughts });

  const steps = await Promise.all(plan.actions.map(async (action) => {
    const checks = mandateChecks({ user, mandate, action });
    let ai = await aiReview({ task, mandate, action: { ...action, compromised: undefined }, page, checks });
    const passed = checks.every((c) => c.ok);
    if (!passed && ai.level === "verde") {
      const broken = checks.filter((c) => !c.ok).map((c) => c.label.toLowerCase()).join(", ");
      ai = { ...ai, level: "amarillo", reasons: checks.filter((c) => !c.ok).map((c) => `Rompe tu permiso: ${c.label.toLowerCase()} ${c.detail || ""}`.trim()), explanation: `La compra parece normal, pero rompe tu permiso firmado (${broken}). Solo se hace si tocas tu HumanKey.` };
    }
    const record = { pk: userPk(owner), sk: `ACTION#${id()}`, owner: norm(owner), mandateId, task, action, summary: describe(action), checks, ai, at: now() };
    record.id = record.sk.slice(7);
    if (user.killed) record.status = "bloqueada";
    else if (passed && ai.level === "verde") record.status = (await execute(owner, record, { viaMandate: true })) ? "ejecutada" : "pendiente";
    else record.status = "pendiente";
    await put(record);
    await log(owner, {
      kind: "accion", status: record.status, title: record.summary, actionId: record.id,
      detail: record.status === "ejecutada" ? "Dentro del permiso firmado y aprobada por el Guardián" : [ai.explanation, ...checks.filter((c) => !c.ok).map((c) => `✗ ${c.label}`)].filter(Boolean).join(" · "),
      level: ai.level,
    });
    if (record.status === "pendiente" && ai.level === "rojo") await alert("HumanKey: acción bloqueada", `Tu agente intentó: ${record.summary}. ${ai.explanation} Solo se ejecuta si tocas tu HumanKey.`);
    return record;
  }));
  return json(200, { thoughts: plan.thoughts, steps, user: await getUser(owner) });
}

export async function decide(actionId, { owner, decision, value, signature }) {
  const rec = await get(userPk(owner), `ACTION#${actionId}`);
  if (!rec) return json(404, { error: "Acción no encontrada" });
  if (rec.status !== "pendiente") return json(409, { error: `La acción ya está ${rec.status}` });
  if (decision === "rechazar") {
    const r = await update(rec.pk, rec.sk, { status: "rechazada", resolvedAt: now() }, { condition: "#status = :p", values: { ":p": "pendiente" } });
    await log(owner, { kind: "accion", status: "rechazada", title: rec.summary, detail: "La rechazaste. El dinero no se movió.", actionId });
    return json(200, { action: r, user: await getUser(owner) });
  }
  if (!value || value.actionId !== actionId || norm(value.owner) !== norm(owner) || Number(value.amount) !== rec.action.amount) return json(400, { error: "La aprobación no coincide con la acción" });
  if (!signedBy("Approval", value, signature, owner)) return json(401, { error: "La firma no corresponde a tu HumanKey" });
  if (!(await useNonce(value.nonce))) return json(409, { error: "Aprobación repetida" });
  const user = await getUser(owner);
  if (user.killed) return json(403, { error: "Tus agentes están apagados" });
  const ok = await execute(owner, rec, { viaMandate: false });
  if (!ok) return json(400, { error: "Saldo insuficiente" });
  const r = await update(rec.pk, rec.sk, { status: "aprobada", resolvedAt: now(), approvalSignature: signature });
  await log(owner, { kind: "accion", status: "aprobada", title: rec.summary, detail: "Aprobada con un toque de tu HumanKey", actionId, signature });
  return json(200, { action: r, user: await getUser(owner) });
}
