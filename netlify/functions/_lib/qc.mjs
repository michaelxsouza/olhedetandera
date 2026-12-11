// Cliente do MCP do Quantum Core (painel.quantum-core.solutions)
// Tokens ficam só no servidor: QC_MCP_TOKEN (padrão) e QC_TOKEN_<CASA> (um por casa, opcional).

const URL_MCP = () => process.env.QC_MCP_URL || "https://api.quantum-core.solutions/api/v1/mcp";
export const SITE = () => process.env.QC_SITE || process.env.QC_CASA || "jogouganhou";

const PROTO = "2025-06-18";
let seq = 1;
const sessoes = new Map(); // token → { sessao, iniciado }
let cacheFerramentas = null;
const tokenPadrao = () => process.env.QC_MCP_TOKEN || "";

function cabecalhos(token, sessao) {
  const h = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${token}`,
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
  const dados = t.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).filter(Boolean);
  for (const d of dados.reverse()) {
    let j;
    try { j = JSON.parse(d); } catch { continue; }
    if (j.error) throw new Error(`Quantum Core: ${j.error.message || JSON.stringify(j.error)}`);
    if (j.result !== undefined) return j.result;
  }
  throw new Error("Resposta do Quantum Core não reconhecida: " + t.slice(0, 200));
}

function sessaoDo(token) {
  if (!sessoes.has(token)) sessoes.set(token, { sessao: null, iniciado: false });
  return sessoes.get(token);
}

async function rpc(token, method, params, { notificacao = false } = {}) {
  const s = sessaoDo(token);
  const corpo = { jsonrpc: "2.0", method, ...(params ? { params } : {}) };
  if (!notificacao) corpo.id = seq++;
  const r = await fetch(URL_MCP(), { method: "POST", headers: cabecalhos(token, s.sessao), body: JSON.stringify(corpo) });
  const sid = r.headers.get("mcp-session-id");
  if (sid) s.sessao = sid;
  if (notificacao) return null;
  const txt = await r.text();
  if (!r.ok) {
    if (r.status === 404 || r.status === 400) { s.iniciado = false; s.sessao = null; }
    throw new Error(`Quantum Core HTTP ${r.status}: ${txt.slice(0, 300)}`);
  }
  return lerResposta(txt);
}

async function iniciar(token) {
  const s = sessaoDo(token);
  if (s.iniciado) return;
  if (!token) throw new Error("Falta o token do Quantum Core desta casa no Netlify");
  await rpc(token, "initialize", { protocolVersion: PROTO, capabilities: {}, clientInfo: { name: "olho-de-tandera", version: "2.0.0" } });
  try { await rpc(token, "notifications/initialized", null, { notificacao: true }); } catch {}
  s.iniciado = true;
}

export async function listarFerramentas(token = tokenPadrao()) {
  if (cacheFerramentas) return cacheFerramentas;
  await iniciar(token);
  const r = await rpc(token, "tools/list", {});
  cacheFerramentas = r.tools || [];
  return cacheFerramentas;
}

export async function chamar(nome, args, token = tokenPadrao()) {
  await iniciar(token);
  const r = await rpc(token, "tools/call", { name: nome, arguments: args });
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
