import http from "node:http";
import { handler } from "./src/handler.js";

const PORT = Number(process.env.PORT || 8787);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET,POST,OPTIONS" };

http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const url = new URL(req.url, "http://localhost");
  const out = await handler({
    rawPath: url.pathname.replace(/^\/api/, "") || "/",
    requestContext: { http: { method: req.method } },
    body: chunks.length ? Buffer.concat(chunks).toString() : undefined,
  });
  res.writeHead(out.statusCode, { ...cors, ...out.headers });
  res.end(out.body);
}).listen(PORT, () => console.log(`API local en http://localhost:${PORT}`));
