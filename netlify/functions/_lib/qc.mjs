// Cliente do MCP do Quantum Core (painel.quantum-core.solutions)
// Token fica só no servidor (variável QC_MCP_TOKEN no Netlify).

const URL_MCP = () => process.env.QC_MCP_URL || "https://api.quantum-core.solutions/api/v1/mcp";
export const SITE = () => process.env.QC_SITE || process.env.QC_CASA || "jogouganhou";

const PROTO = "2025-06-18";
let sessao = null;
let iniciado = false;
let seq = 1;
let cacheFerramentas = null;

function cabecalhos() {
  const h = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${process.env.QC_MCP_TOKEN || ""}`,
    "mcp-protocol-version": PROTO,
  };
  if (sessao) h["Mcp-Session-Id"] = sessao;
  return h;
}

function lerResposta(txt) {
  const t = txt.trim();
  const tentar = (s) => {
    const j = JSON.parse(s);
    if (j.error) throw new Error(`Quantum Core: ${j.error.message || JSON.stringify(j.error)}`);
    return j;
  };
  if (t.startsWith("{")) return tentar(t).result;
  // Resposta em SSE (event-stream): pega o último "data:" com result
  const dados = t.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).filter(Boolean);
  for (const d of dados.reverse()) {
    let j;
    try { j = JSON.parse(d); } catch { continue; }
    if (j.error) throw new Error(`Quantum Core: ${j.error.message || JSON.stringify(j.error)}`);
    if (j.result !== undefined) return j.result;
  }
  throw new Error("Resposta do Quantum Core não reconhecida: " + t.slice(0, 200));
}

async function rpc(method, params, { notificacao = false } = {}) {
  const corpo = { jsonrpc: "2.0", method, ...(params ? { params } : {}) };
  if (!notificacao) corpo.id = seq++;
  const r = await fetch(URL_MCP(), { method: "POST", headers: cabecalhos(), body: JSON.stringify(corpo) });
  const sid = r.headers.get("mcp-session-id");
  if (sid) sessao = sid;
  if (notificacao) return null;
  const txt = await r.text();
  if (!r.ok) throw new Error(`Quantum Core HTTP ${r.status}: ${txt.slice(0, 300)}`);
  return lerResposta(txt);
}

async function iniciar() {
  if (iniciado) return;
  if (!process.env.QC_MCP_TOKEN) throw new Error("Falta a variável QC_MCP_TOKEN no Netlify");
  await rpc("initialize", {
    protocolVersion: PROTO,
    capabilities: {},
    clientInfo: { name: "olho-de-tandera", version: "1.0.0" },
  });
  try { await rpc("notifications/initialized", null, { notificacao: true }); } catch {}
  iniciado = true;
}

export async function listarFerramentas() {
  if (cacheFerramentas) return cacheFerramentas;
  await iniciar();
  const r = await rpc("tools/list", {});
  cacheFerramentas = r.tools || [];
  return cacheFerramentas;
}

export async function chamar(nome, args) {
  await iniciar();
  const r = await rpc("tools/call", { name: nome, arguments: args });
  if (r.isError) {
    const msg = (r.content || []).map((c) => c.text).join(" ");
    throw new Error(`${nome}: ${msg || "erro"}`);
  }
  if (r.structuredContent) return r.structuredContent;
  const textos = (r.content || []).filter((c) => c.type === "text").map((c) => c.text);
  if (textos.length === 1) {
    try { return JSON.parse(textos[0]); } catch { return textos[0]; }
  }
  return textos.map((t) => { try { return JSON.parse(t); } catch { return t; } });
}
