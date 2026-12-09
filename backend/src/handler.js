import { json } from "./db.js";
import { createMandate, registerUser, setKill, userLog, userState } from "./users.js";
import { decide, runAgent } from "./actions.js";
import { draftMandate } from "./agent.js";
import { analyzeMessage, createChallenge, getChallenge, respondChallenge } from "./verify.js";
import { MERCHANTS, storePage } from "./store.js";

const KEYWORDS = new Set(["users", "mandates", "agent", "actions", "verify", "challenges", "store", "health"]);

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
    switch (route) {
      case "GET /health": return json(200, { ok: true });
      case "POST /users": return await registerUser(body);
      case "GET /users/:id": return await userState(seg[1]);
      case "GET /users/:id/log": return await userLog(seg[1]);
      case "POST /users/:id/kill": return await setKill(seg[1], body);
      case "POST /mandates/draft": return json(200, await draftMandate(String(body.text || "")));
      case "POST /mandates": return await createMandate(body);
      case "POST /agent/run": return await runAgent(body);
      case "POST /actions/:id/decision": return await decide(seg[1], body);
      case "POST /verify/analyze": return await analyzeMessage(body);
      case "POST /challenges": return await createChallenge(body);
      case "GET /challenges/:id": return await getChallenge(seg[1]);
      case "POST /challenges/:id/respond": return await respondChallenge(seg[1], body);
      case "GET /store": return json(200, { merchants: Object.values(MERCHANTS), page: storePage("super-demo", false), attackPage: storePage("super-demo", true) });
      default: return json(404, { error: "Ruta no encontrada", route });
    }
  } catch (e) {
    console.error(e);
    return json(500, { error: "Error interno", detail: e.message });
  }
}
