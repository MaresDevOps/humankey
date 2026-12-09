import { json } from "./db.js";
import { certificate, createMandate, registerUser, setKill, userLog, userState } from "./users.js";
import { decide, runAgent } from "./actions.js";
import { draftMandate } from "./agent.js";
import { analyzeMessage, createChallenge, getChallenge, respondChallenge } from "./verify.js";
import { MERCHANTS, storePages } from "./store.js";
import { callback, clientMetadata, disconnect, login, tangemSend, tangemStatus, tangemTxStatus } from "./tangem.js";

const KEYWORDS = new Set(["users", "mandates", "agent", "actions", "verify", "challenges", "store", "health", "certs"]);

export async function handler(event) {
  const method = event.requestContext?.http?.method || event.httpMethod;
  const path = event.rawPath || event.path || "/";
  const seg = path.split("/").filter(Boolean);
  if (method === "OPTIONS") return { statusCode: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type" }, body: "" };
  try {
    const raw = event.body ? (event.isBase64Encoded ? Buffer.from(event.body, "base64").toString() : event.body) : "{}";
    const body = JSON.parse(raw || "{}");
    const isId = (s, i) => i === 1 && KEYWORDS.has(seg[0]) && !["draft", "run", "analyze"].includes(s);
    const route = `${method} /${seg.map((s, i) => (isId(s, i) ? ":id" : s)).join("/")}`;
    if (route === "GET /oauth/client-metadata.json") return clientMetadata(event);
    if (route === "GET /tangem/login") return await login(event);
    if (route === "GET /tangem/callback") return await callback(event);
    if (route === "POST /tangem/send") return await tangemSend(event, body);
    if (method === "GET" && seg[0] === "tangem" && seg[1] === "tx" && seg[2]) return await tangemTxStatus(event, event.queryStringParameters?.user, seg[2]);
    switch (route) {
      case "GET /health": return json(200, { ok: true });
      case "POST /users": return await registerUser(body);
      case "GET /users/:id": return await userState(seg[1]);
      case "GET /users/:id/log": return await userLog(seg[1]);
      case "GET /users/:id/tangem": return await tangemStatus(event, seg[1]);
      case "POST /users/:id/tangem/disconnect": return await disconnect(seg[1]);
      case "POST /users/:id/kill": return await setKill(seg[1], body);
      case "POST /mandates/draft": return json(200, await draftMandate(String(body.text || "")));
      case "POST /mandates": return await createMandate(body);
      case "GET /certs/:id": return await certificate(seg[1]);
      case "POST /agent/run": return await runAgent(body);
      case "POST /actions/:id/decision": return await decide(seg[1], body);
      case "POST /verify/analyze": return await analyzeMessage(body);
      case "POST /challenges": return await createChallenge(body);
      case "GET /challenges/:id": return await getChallenge(seg[1]);
      case "POST /challenges/:id/respond": return await respondChallenge(seg[1], body);
      case "GET /store": { const ids = String(event.queryStringParameters?.merchants || "super-demo").split(","); return json(200, { merchants: Object.values(MERCHANTS), page: storePages(ids, false), attackPage: storePages(ids, true) }); }
      default: return json(404, { error: "Ruta no encontrada", route });
    }
  } catch (e) {
    console.error(e);
    return json(500, { error: "Error interno", detail: e.message });
  }
}
