// IA da captura: provedor configurável em atlas.config.json → "ia". Sem chave, a captura por IA fica desligada.
//   gemini    → tokenEnv GEMINI_API_KEY
//   anthropic → SDK oficial; tokenEnv ANTHROPIC_API_KEY (ou ant auth login)
//   openai    → qualquer endpoint compatível (OpenAI, OpenRouter, Ollama): baseUrl + tokenEnv
//   visant    → a API da Visant com o token da conta (Entrar com Visant, escopo generate): gasta créditos da conta.
//               Na nuvem (ATLAS_MODO=nuvem) é o único: o config da conta e as chaves do servidor não entram.
// O schema é JSON Schema comum; cada provedor recebe no formato que aceita.
import { anotar } from "./uso.mjs";
import { config, ws, NUVEM } from "./lugar.mjs";

const PADRAO = { gemini: "gemini-2.5-flash", anthropic: "claude-opus-5-5", openai: "gpt-4.1-mini" };

const iaDaVez = () => (NUVEM ? { provedor: "visant" } : config().ia);

export function iaPronta() {
  const { provedor, tokenEnv } = iaDaVez();
  if (!provedor) return false;
  if (provedor === "visant") return typeof ws().tokenVisant === "function";
  if (provedor === "anthropic") return true; // o SDK resolve a credencial (chave ou ant auth login)
  return !tokenEnv || !!process.env[tokenEnv];
}

/** Gemini usa o subconjunto OpenAPI com tipos em maiúscula. */
const paraGemini = (s) => !s || typeof s !== "object" ? s : Array.isArray(s) ? s.map(paraGemini)
  : Object.fromEntries(Object.entries(s).filter(([k]) => k !== "additionalProperties").map(([k, v]) => [k, k === "type" ? String(v).toUpperCase() : paraGemini(v)]));

/** Pede uma resposta JSON que obedece ao schema. */
export async function gerarJson(prompt, schema) {
  const ia = iaDaVez(), chave = ia.tokenEnv ? process.env[ia.tokenEnv] : undefined, modelo = ia.modelo || PADRAO[ia.provedor];
  if (ia.provedor === "visant") return gerarVisant(prompt, schema, ia.modelo);
  if (!iaPronta()) throw new Error(ia.provedor ? `Falta ${ia.tokenEnv} no .env` : "Nenhum provedor de IA em atlas.config.json (ia.provedor)");

  if (ia.provedor === "gemini") {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": chave },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: paraGemini(schema) } }),
    });
    if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const d = await r.json(); anotar({ provedor: "gemini", modelo, tokensIn: d.usageMetadata?.promptTokenCount, tokensOut: d.usageMetadata?.candidatesTokenCount });
    return JSON.parse(d.candidates?.[0]?.content?.parts?.[0]?.text || "{}");
  }

  if (ia.provedor === "anthropic") {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic(chave ? { apiKey: chave } : {});
    const res = await client.messages.create({
      model: modelo, max_tokens: 16000,
      messages: [{ role: "user", content: prompt }],
      output_config: { format: { type: "json_schema", schema } },
    });
    anotar({ provedor: "anthropic", modelo, tokensIn: res.usage?.input_tokens, tokensOut: res.usage?.output_tokens });
    if (res.stop_reason === "refusal") throw new Error("A IA recusou o pedido");
    return JSON.parse(res.content.find((b) => b.type === "text")?.text || "{}");
  }

  if (ia.provedor === "openai") {
    const r = await fetch(`${(ia.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "")}/chat/completions`, {
      method: "POST", headers: { "content-type": "application/json", ...(chave && { authorization: `Bearer ${chave}` }) },
      body: JSON.stringify({ model: modelo, temperature: 0.2, messages: [{ role: "user", content: prompt }], response_format: { type: "json_schema", json_schema: { name: "saida", strict: true, schema } } }),
    });
    if (!r.ok) throw new Error(`IA ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const d = await r.json(); anotar({ provedor: "openai", modelo, tokensIn: d.usage?.prompt_tokens, tokensOut: d.usage?.completion_tokens });
    return JSON.parse(d.choices?.[0]?.message?.content || "{}");
  }
  throw new Error(`Provedor de IA desconhecido: ${ia.provedor}`);
}

/**
 * Provedor visant: POST ${VISANT_API}/api/ai/json { prompt, schema, model?, temperature } com o token da conta.
 * 200 → { json, usage: { inputTokens, outputTokens, credits, model } }. 402 → { error: "insufficient_credits", required, available, plansUrl }.
 * O modelo padrão fica com a plataforma; `model` só vai se o config pedir.
 */
async function gerarVisant(prompt, schema, model) {
  const tokenVisant = ws().tokenVisant;
  if (typeof tokenVisant !== "function") throw Object.assign(new Error("A IA da Visant precisa da sua conta da Visant: entre com ela."), { status: 401, codigo: "semSessao" });
  const api = (process.env.VISANT_API || "https://api.visantlabs.com").replace(/\/$/, "");
  const r = await fetch(`${api}/api/ai/json`, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${await tokenVisant()}` },
    body: JSON.stringify({ prompt, schema, temperature: 0.2, ...(model && { model }) }),
  });
  if (r.status === 402) {
    const d = await r.json().catch(() => ({}));
    throw Object.assign(new Error("Sem créditos na sua conta da Visant. A IA usa os créditos de quem captura, mesmo no workspace de outra pessoa; o mapa segue funcionando."), { status: 402, codigo: "semCreditos", planos: d.plansUrl || null });
  }
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error("A conta da Visant não autorizou a IA. Entre de novo."), { status: 401, codigo: "semSessao" });
  if (!r.ok) throw Object.assign(new Error(`IA da Visant ${r.status}`), { status: 502 });
  const d = await r.json();
  anotar({ provedor: "visant", modelo: d.usage?.model, creditos: d.usage?.credits, tokensIn: d.usage?.inputTokens, tokensOut: d.usage?.outputTokens });
  return d.json ?? {};
}
