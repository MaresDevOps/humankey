export const API_URL = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

async function request(method, path, body) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Error ${res.status}`), { status: res.status, data });
  return data;
}

export const api = {
  register: (address, alias) => request("POST", "/users", { address, alias }),
  state: (address) => request("GET", `/users/${address}`),
  log: (address) => request("GET", `/users/${address}/log`),
  kill: (address, value, signature) => request("POST", `/users/${address}/kill`, { value, signature }),
  draftMandate: (text) => request("POST", "/mandates/draft", { text }),
  createMandate: (value, signature, summary) => request("POST", "/mandates", { value, signature, summary }),
  runAgent: (owner, mandateId, task, attack) => request("POST", "/agent/run", { owner, mandateId, task, attack }),
  decide: (actionId, body) => request("POST", `/actions/${actionId}/decision`, body),
  analyze: (body) => request("POST", "/verify/analyze", body),
  challenge: (requester, target, claimedName, context) => request("POST", "/challenges", { requester, target, claimedName, context }),
  getChallenge: (id) => request("GET", `/challenges/${id}`),
  respond: (id, body) => request("POST", `/challenges/${id}/respond`, body),
  store: (merchants) => request("GET", `/store${merchants ? `?merchants=${encodeURIComponent(merchants)}` : ""}`),
  cert: (id) => request("GET", `/certs/${encodeURIComponent(id)}`),
  tangemStatus: (address) => request("GET", `/users/${address}/tangem`),
  tangemDisconnect: (address) => request("POST", `/users/${address}/tangem/disconnect`, {}),
  tangemSend: (body) => request("POST", "/tangem/send", body),
  tangemTx: (address, intentId) => request("GET", `/tangem/tx/${intentId}?user=${address}`),
};
