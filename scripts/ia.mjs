// IA da captura: provedor configurável em atlas.config.json → "ia". Sem chave, a captura por IA fica desligada.
//   gemini    → tokenEnv GEMINI_API_KEY
//   anthropic → SDK oficial; tokenEnv ANTHROPIC_API_KEY (ou ant auth login)
//   openai    → qualquer endpoint compatível (OpenAI, OpenRouter, Ollama): baseUrl + tokenEnv
// O schema é JSON Schema comum; cada provedor recebe no formato que aceita.
import { config } from "./lugar.mjs";

const PADRAO = { gemini: "gemini-2.5-flash", anthropic: "claude-opus-5-5", openai: "gpt-4.1-mini" };

export function iaPronta() {
  const { provedor, tokenEnv } = config().ia;
  if (!provedor) return false;
  if (provedor === "anthropic") return true; // o SDK resolve a credencial (chave ou ant auth login)
  return !tokenEnv || !!process.env[tokenEnv];
}

/** Gemini usa o subconjunto OpenAPI com tipos em maiúscula. */
const paraGemini = (s) => !s || typeof s !== "object" ? s : Array.isArray(s) ? s.map(paraGemini)
  : Object.fromEntries(Object.entries(s).filter(([k]) => k !== "additionalProperties").map(([k, v]) => [k, k === "type" ? String(v).toUpperCase() : paraGemini(v)]));

/** Pede uma resposta JSON que obedece ao schema. */
export async function gerarJson(prompt, schema) {
  const ia = config().ia, chave = ia.tokenEnv ? process.env[ia.tokenEnv] : undefined, modelo = ia.modelo || PADRAO[ia.provedor];
  if (!iaPronta()) throw new Error(ia.provedor ? `Falta ${ia.tokenEnv} no .env` : "Nenhum provedor de IA em atlas.config.json (ia.provedor)");

  if (ia.provedor === "gemini") {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": chave },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: paraGemini(schema) } }),
    });
    if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return JSON.parse((await r.json()).candidates?.[0]?.content?.parts?.[0]?.text || "{}");
  }

  if (ia.provedor === "anthropic") {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic(chave ? { apiKey: chave } : {});
    const res = await client.messages.create({
      model: modelo, max_tokens: 16000,
      messages: [{ role: "user", content: prompt }],
      output_config: { format: { type: "json_schema", schema } },
    });
    if (res.stop_reason === "refusal") throw new Error("A IA recusou o pedido");
    return JSON.parse(res.content.find((b) => b.type === "text")?.text || "{}");
  }

  if (ia.provedor === "openai") {
    const r = await fetch(`${(ia.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "")}/chat/completions`, {
      method: "POST", headers: { "content-type": "application/json", ...(chave && { authorization: `Bearer ${chave}` }) },
      body: JSON.stringify({ model: modelo, temperature: 0.2, messages: [{ role: "user", content: prompt }], response_format: { type: "json_schema", json_schema: { name: "saida", strict: true, schema } } }),
    });
    if (!r.ok) throw new Error(`IA ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return JSON.parse((await r.json()).choices?.[0]?.message?.content || "{}");
  }
  throw new Error(`Provedor de IA desconhecido: ${ia.provedor}`);
}
