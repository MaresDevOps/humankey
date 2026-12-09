const MODELS = [process.env.GEMINI_MODEL || "gemini-3.5-flash",
  "gemini-3-flash-preview", "gemini-flash-latest",  "gemini-flash-lite-latest"];
const RETRYABLE = new Set([429, 500, 503, 504]);

async function callModel(model, prompt, json, ms) {
  const parts = typeof prompt === "string" ? [{ text: prompt }] : prompt;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    signal: AbortSignal.timeout(ms),
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: { temperature: 0.3, ...(json ? { responseMimeType: "application/json" } : {}) },
    }),
  });
  if (!res.ok) throw Object.assign(new Error(`Gemini ${model} ${res.status}: ${(await res.text()).slice(0, 200)}`), { status: res.status });
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") ?? "";
}

export async function askGemini(prompt, { json = false, budget = 14000 } = {}) {
  let lastError = new Error("Gemini no respondió a tiempo");
  const deadline = Date.now() + budget;
  for (const model of [...new Set(MODELS)]) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = deadline - Date.now();
      if (left < 1500) throw lastError;
      try {
        return await callModel(model, prompt, json, Math.min(9000, left));
      } catch (e) {
        lastError = e;
        if (!RETRYABLE.has(e.status)) break;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export async function askGeminiJSON(prompt, fallback, opts = {}) {
  try {
    const text = await askGemini(prompt, { json: true, ...opts });
    return JSON.parse(text.replace(/^```(json)?|```$/g, "").trim());
  } catch (e) {
    console.error("Gemini", e.message);
    if (fallback !== undefined) return fallback;
    throw e;
  }
}
