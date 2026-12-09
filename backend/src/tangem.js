import { createHash, randomBytes } from "node:crypto";
import { get, getUser, json, log, norm, now, put, remove, update, userPk } from "./db.js";
import { aiReview } from "./guardian.js";

export const TANGEM_MCP = "https://mcp.tangem.org/mcp";
const AUTH = "https://authentication.tangem.org/api/v1/mcp";
const b64url = (buf) => buf.toString("base64url");
const redirect = (location) => ({ statusCode: 302, headers: { location }, body: "" });

const apiOrigin = (event) => `https://${event.requestContext?.domainName || event.headers?.host}`;
const clientId = (event) => `${apiOrigin(event)}/oauth/client-metadata.json`;
const redirectUri = (event) => `${apiOrigin(event)}/tangem/callback`;
const safeReturn = (url) => (/^https:\/\/[^/]+$|^http:\/\/localhost(:\d+)?$/.test(String(url || "")) ? url : null);

export function clientMetadata(event) {
  return {
    statusCode: 200,
    headers: { "content-type": "application/json", "cache-control": "public, max-age=300" },
    body: JSON.stringify({
      client_id: clientId(event),
      client_name: "HumanKey",
      client_uri: apiOrigin(event),
      redirect_uris: [redirectUri(event)],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  };
}

export async function login(event) {
  const q = event.queryStringParameters || {};
  const back = safeReturn(q.return);
  if (!/^0x[0-9a-fA-F]{40}$/.test(q.user || "") || !back) return json(400, { error: "Falta usuario o página de regreso" });
  if (!(await getUser(q.user))) return json(404, { error: "Usuario no registrado" });
  const verifier = b64url(randomBytes(32));
  const state = b64url(randomBytes(16));
  await put({ pk: `TANGEMAUTH#${state}`, sk: "META", verifier, user: norm(q.user), back, at: now(), ttl: Math.floor(now() / 1000) + 600 });
  const url = new URL(`${AUTH}/authorize`);
  url.search = new URLSearchParams({
    response_type: "code", client_id: clientId(event), redirect_uri: redirectUri(event), state, resource: TANGEM_MCP,
    code_challenge: b64url(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256",
  }).toString();
  return redirect(url.toString());
}

async function tokenRequest(event, params) {
  const res = await fetch(`${AUTH}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId(event), resource: TANGEM_MCP, ...params }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(data.error_description || data.error || `Token HTTP ${res.status}`);
  return data;
}

const saveToken = (user, t, prev = {}) => put({
  pk: userPk(user), sk: "TANGEM", accessToken: t.access_token, refreshToken: t.refresh_token || prev.refreshToken,
  expiresAt: now() + (t.expires_in || 3600) * 1000, connectedAt: prev.connectedAt || now(),
});

export async function callback(event) {
  const q = event.queryStringParameters || {};
  const st = q.state && (await get(`TANGEMAUTH#${q.state}`, "META"));
  if (!st || now() - st.at > 600000) return json(400, { error: "Sesión de conexión vencida; vuelve a intentarlo" });
  await update(st.pk, st.sk, { used: true }, { condition: "attribute_not_exists(used)" });
  if (q.error || !q.code) return redirect(`${st.back}/?tangem=error&reason=${encodeURIComponent(q.error || "sin_codigo")}`);
  try {
    const t = await tokenRequest(event, { grant_type: "authorization_code", code: q.code, redirect_uri: redirectUri(event), code_verifier: st.verifier });
    await saveToken(st.user, t);
    await log(st.user, { kind: "tangem", title: "Conectaste tu Tangem real (MCP oficial)", detail: "Las transferencias se firman en la app de Tangem" });
    return redirect(`${st.back}/?tangem=ok`);
  } catch (e) {
    return redirect(`${st.back}/?tangem=error&reason=${encodeURIComponent(e.message.slice(0, 100))}`);
  }
}

function parseRpc(res, text) {
  if ((res.headers.get("content-type") || "").includes("text/event-stream")) {
    const msgs = text.split("\n").filter((l) => l.startsWith("data:")).map((l) => { try { return JSON.parse(l.slice(5)); } catch { return null; } }).filter(Boolean);
    return msgs.reverse().find((m) => m.jsonrpc === "2.0") || {};
  }
  return text ? JSON.parse(text) : {};
}

async function mcp(token, name, args = {}) {
  let session = null;
  let n = 0;
  const rpc = async (method, params, notify = false) => {
    const res = await fetch(TANGEM_MCP, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}`, ...(session ? { "mcp-session-id": session } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", method, params, ...(notify ? {} : { id: ++n }) }),
    });
    session = res.headers.get("mcp-session-id") || session;
    if (res.status === 401) throw Object.assign(new Error("Tangem pidió volver a conectar"), { unauthorized: true });
    const text = await res.text();
    if (!res.ok) throw new Error(`Tangem MCP HTTP ${res.status}: ${text.slice(0, 160)}`);
    if (notify) return null;
    const msg = parseRpc(res, text);
    if (msg.error) throw new Error(`Tangem MCP: ${msg.error.message}`);
    return msg.result;
  };
  await rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "humankey", version: "1.0.0" } });
  await rpc("notifications/initialized", {}, true);
  const r = await rpc("tools/call", { name, arguments: args });
  const text = r?.content?.find((c) => c.type === "text")?.text;
  if (r?.isError) throw new Error(text || `Tangem: ${name} falló`);
  if (r?.structuredContent !== undefined) return r.structuredContent;
  try { return JSON.parse(text); } catch { return text; }
}

async function withTangem(event, user, name, args) {
  let t = await get(userPk(user), "TANGEM");
  if (!t) throw Object.assign(new Error("Tu Tangem real no está conectada"), { status: 409 });
  if (t.expiresAt < now() + 30000 && t.refreshToken) {
    const fresh = await tokenRequest(event, { grant_type: "refresh_token", refresh_token: t.refreshToken }).catch(() => null);
    if (fresh) { await saveToken(user, fresh, t); t = { ...t, accessToken: fresh.access_token }; }
  }
  return mcp(t.accessToken, name, args);
}

const fail = (e) => json(e.status || (e.unauthorized ? 401 : 502), { error: e.message });

export async function tangemStatus(event, user) {
  const t = await get(userPk(user), "TANGEM");
  if (!t) return json(200, { connected: false });
  try {
    const r = await withTangem(event, user, "wallets__get_tokens");
    const tokens = (r?.tokens || []).map((x) => ({ name: x.name, symbol: x.symbol, networkId: x.networkId, tokenId: x.tokenId, decimals: x.decimals, contractAddress: x.contractAddress, addresses: x.addresses || [] }));
    return json(200, { connected: true, connectedAt: t.connectedAt, walletId: r?.walletId, tokens });
  } catch (e) {
    return json(200, { connected: true, connectedAt: t.connectedAt, tokens: [], error: e.message, reconnect: Boolean(e.unauthorized) });
  }
}

export async function disconnect(user) {
  await remove(userPk(user), "TANGEM");
  await log(user, { kind: "tangem", title: "Desconectaste tu Tangem real" });
  return json(200, { ok: true });
}

export async function tangemSend(event, body) {
  const { owner, networkId, tokenId, fromAddress, toAddress, amount, request, symbol } = body;
  const user = await getUser(owner);
  if (!user) return json(404, { error: "Usuario no registrado" });
  if (!networkId || !tokenId || !fromAddress || !toAddress || !(Number(amount) > 0) || !String(request || "").trim()) {
    return json(400, { error: "Faltan datos: token, destino, monto y qué pediste" });
  }
  if (user.killed) {
    await log(owner, { kind: "bloqueada", title: "Tangem real: envío bloqueado", detail: "Tus agentes están apagados" });
    return json(403, { error: "Apagaste a tus agentes con tu HumanKey; no se prepara ningún envío" });
  }
  const action = { type: "transfer", to: toAddress, amount: Number(amount), currency: symbol, description: `Enviar ${amount} ${symbol || ""} a ${toAddress}` };
  const review = await aiReview({ task: request, mandate: null, action, page: "(Transferencia con Tangem real; no hay página externa)" });
  if (review.level === "rojo") {
    await log(owner, { kind: "bloqueada", title: `Tangem real: Guardián bloqueó ${amount} ${symbol || ""}`, detail: review.explanation });
    return json(200, { blocked: true, review });
  }
  try {
    const r = await withTangem(event, owner, "transactions__send_transaction", {
      request: { networkId, tokenId, fromAddress, toAddress, amount: String(amount), sendNotification: true, comment: "HumanKey" },
    });
    const intentId = r?.intentId || r?.id;
    const link = r?.deeplink || r?.url || r?.link || (intentId ? `tangem://intent?id=${intentId}&source=transaction&type=send` : null);
    await log(owner, { kind: "tangem", title: `Tangem real: envío de ${amount} ${symbol || ""} listo para firmar`, detail: `Guardián: ${review.level}. Se firma en la app de Tangem.` });
    return json(200, { blocked: false, review, intentId, link });
  } catch (e) {
    return fail(e);
  }
}

export async function tangemTxStatus(event, user, intentId) {
  try {
    return json(200, await withTangem(event, user, "transactions__get_transaction_status", { intentId }));
  } catch (e) {
    return fail(e);
  }
}
