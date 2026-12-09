// Descobre quais ferramentas do Quantum Core usar e transforma as respostas
// num "retrato" simples de cada jogador.
//
// Tudo é automático, mas pode ser fixado por variáveis no Netlify:
//   QC_TOOL_PERFIL, QC_TOOL_DEPOSITOS, QC_TOOL_SAQUES, QC_TOOL_FICHAS, QC_TOOL_SESSAO
//   QC_ARGS_EXTRA   → JSON com argumentos fixos para todas as chamadas, ex.: {"site":"jogouganhou"}
//   QC_FICHAS_FILTRO → regex do nome do bônus das fichas douradas (padrão: dourad|gold|ficha|chip)
//   ONLINE_MIN      → minutos sem atividade para considerar offline (padrão 10)

import { listarFerramentas, chamar, SITE } from "./qc.mjs";

const PADROES = {
  perfil:    /(player|jogador|user|customer|cliente).*(get|detail|info|find|search|busca|perfil|profile)|(get|find|search|busca).*(player|jogador|user|customer|cliente)/i,
  depositos: /deposit|deposito|depósito/i,
  saques:    /withdraw|saque|payout|cash.?out/i,
  fichas:    /bonus|b[oô]nus|free.?spin|freebet|ficha|chip|gold|dourad|rodada/i,
  sessao:    /session|sess[aã]o|online|login|activity|atividade|bets?\b|aposta/i,
};

const ENV_TOOL = {
  perfil: "QC_TOOL_PERFIL", depositos: "QC_TOOL_DEPOSITOS", saques: "QC_TOOL_SAQUES",
  fichas: "QC_TOOL_FICHAS", sessao: "QC_TOOL_SESSAO",
};

export async function escolherFerramentas() {
  const tools = await listarFerramentas();
  const usadas = new Set();
  const escolha = {};
  // ordem importa: específicas primeiro, perfil por último
  for (const tipo of ["depositos", "saques", "fichas", "sessao", "perfil"]) {
    const fixa = process.env[ENV_TOOL[tipo]];
    if (fixa) { escolha[tipo] = tools.find((t) => t.name === fixa) || { name: fixa, inputSchema: {} }; continue; }
    const candidatas = tools.filter((t) => !usadas.has(t.name) && PADROES[tipo].test(`${t.name} ${t.description || ""}`));
    // prefere ferramentas que aceitam id/busca de jogador
    candidatas.sort((a, b) => pontuar(b) - pontuar(a) || PADROES[tipo].test(b.name) - PADROES[tipo].test(a.name));
    if (candidatas[0]) { escolha[tipo] = candidatas[0]; usadas.add(candidatas[0].name); }
  }
  return escolha;
}

function pontuar(t) {
  const props = Object.keys(t.inputSchema?.properties || {});
  let p = 0;
  if (props.some((k) => /player|user|customer|jogador/i.test(k))) p += 3;
  if (props.some((k) => /^(search|query|q|termo|busca)$/i.test(k))) p += 2;
  if (props.some((k) => /site|brand|tenant|casa/i.test(k))) p += 1;
  return p;
}

const tresDiasAtras = () => new Date(Date.now() - 3 * 864e5);

function montarArgs(tool, jogador, usarNome = false) {
  const schema = tool.inputSchema || {};
  const props = schema.properties || {};
  const args = {};
  let extra = {};
  try { extra = JSON.parse(process.env.QC_ARGS_EXTRA || "{}"); } catch {}
  for (const [k, def] of Object.entries(props)) {
    const fmtData = (d) => (def.format === "date" ? d.toISOString().slice(0, 10) : d.toISOString());
    if (/^(site|brand|tenant|casa|operator|platform|site_?(id|slug|name)|brand_?(id|slug))$/i.test(k)) args[k] = SITE();
    else if (/(player|user|customer|jogador|cliente).?id$|^id$/i.test(k)) args[k] = jogador.id;
    else if (/^(search|query|q|termo|busca|filter|name|nome|player|jogador|user)$/i.test(k)) args[k] = usarNome ? jogador.nome : jogador.id;
    else if (/limit|per.?page|page.?size|^size$/i.test(k)) args[k] = def.type === "string" ? "30" : 30;
    else if (/^page$/i.test(k)) args[k] = def.type === "string" ? "1" : 1;
    else if (/start|from|inicio|since|desde/i.test(k)) args[k] = fmtData(tresDiasAtras());
    else if (/end$|^to$|date.?to|fim|until|ate$|até$/i.test(k)) args[k] = fmtData(new Date(Date.now() + 864e5));
  }
  const faltando = (schema.required || []).filter((k) => args[k] === undefined && extra[k] === undefined);
  return { args: { ...args, ...extra }, faltando };
}

// ---------- normalização ----------

export function registros(obj, prof = 0) {
  if (prof > 5 || obj == null) return [];
  if (Array.isArray(obj)) {
    if (obj.length && obj.every((x) => x && typeof x === "object" && !Array.isArray(x))) return obj;
    return obj.flatMap((x) => registros(x, prof + 1));
  }
  if (typeof obj === "object") {
    let melhor = [];
    for (const v of Object.values(obj)) {
      const r = registros(v, prof + 1);
      if (r.length > melhor.length) melhor = r;
    }
    return melhor;
  }
  return [];
}

const achar = (r, re) => Object.keys(r).find((k) => re.test(k) && r[k] != null && r[k] !== "");

export function valorDe(r) {
  const k = achar(r, /amount|valor|value|total|quantia/i);
  if (!k) return null;
  let v = typeof r[k] === "string" ? Number(r[k].replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")) : Number(r[k]);
  if (/cent/i.test(k)) v = v / 100;
  return Number.isFinite(v) ? v : null;
}

export function dataDe(r, re = /created|date|data|time|_at$|At$|when|quando/) {
  const k = achar(r, re);
  if (!k) return null;
  const v = r[k];
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v);
  return isNaN(d) ? null : d.toISOString();
}

export const statusDe = (r) => String(r[achar(r, /^(status|state|situacao|situação|estado)$/i)] ?? "").toLowerCase();
const RE_PENDENTE = /pend|wait|aguard|analis|review|process|request|solicit|hold|criado|created|open/;
export const RE_FINAL_RUIM = /reject|recus|cancel|fail|falh|expir|negad|denied|refus|refund|estorn/;
const RE_OK = /approv|aprov|paid|pago|complet|success|sucesso|conclu|confirm|done|finaliz/;

function doJogador(r, jogador) {
  // se o registro diz de qual jogador é, confere
  const k = achar(r, /(player|user|customer|jogador|cliente).?(id|uuid)$/i);
  if (!k) return true;
  return String(r[k]).toLowerCase().startsWith(jogador.id.toLowerCase());
}

export function idDe(r, tipo) {
  const k = achar(r, /^(id|uuid|transaction_?id|tx_?id|reference|referencia)$/i);
  return k ? String(r[k]) : `${tipo}:${dataDe(r)}:${valorDe(r)}`;
}

function normalizarTransacoes(dados, jogador, tipo) {
  const lista = registros(dados).filter((r) => doJogador(r, jogador));
  const ok = [], pendentes = [];
  for (const r of lista) {
    const st = statusDe(r);
    const item = { id: idDe(r, tipo), valor: valorDe(r), data: dataDe(r), status: st || null };
    if (RE_FINAL_RUIM.test(st)) continue;
    if (st && RE_PENDENTE.test(st) && !RE_OK.test(st)) pendentes.push(item);
    else ok.push(item);
  }
  const porData = (a, b) => (b.data || "").localeCompare(a.data || "");
  return { ok: ok.sort(porData).slice(0, 25), pendentes: pendentes.sort(porData).slice(0, 25) };
}

function normalizarFichas(dados, jogador) {
  const filtro = new RegExp(process.env.QC_FICHAS_FILTRO || "dourad|gold|ficha|chip", "i");
  let lista = registros(dados).filter((r) => doJogador(r, jogador));
  const nomeDe = (r) => String(r[achar(r, /^(name|nome|title|titulo|bonus_?name|campaign|campanha|type|tipo)$/i)] ?? "");
  const douradas = lista.filter((r) => filtro.test(nomeDe(r)) || filtro.test(JSON.stringify(r)));
  if (douradas.length) lista = douradas;
  const usadas = lista.filter((r) => {
    const st = statusDe(r);
    return /used|usad|consum|finish|complet|activ|ativ|claim|resgat|wager|played|jogad/.test(st) ||
      achar(r, /(used|claimed|activated|played|consumed)_?at$/i);
  });
  return usadas.map((r) => ({
    id: idDe(r, "ficha"), nome: nomeDe(r) || "Fichas douradas", valor: valorDe(r),
    data: dataDe(r, /(used|claimed|activated|played|consumed)_?at|updated|created|date|data/i),
  })).slice(0, 25);
}

function sinaisOnline(dados) {
  const datas = [];
  let flag = null;
  const varrer = (o, prof = 0) => {
    if (!o || typeof o !== "object" || prof > 5) return;
    for (const [k, v] of Object.entries(o)) {
      if (/^(is_?)?online$|logged_?in|connected/i.test(k) && typeof v === "boolean") flag = flag || v;
      if (/last.?(login|seen|activity|access|bet|play)|ultim[oa].?(acesso|login|atividade|aposta)|session.?(start|update)/i.test(k)) {
        const d = new Date(typeof v === "number" && v < 1e12 ? v * 1000 : v);
        if (!isNaN(d)) datas.push(d);
      }
      if (typeof v === "object") varrer(v, prof + 1);
    }
  };
  varrer(dados);
  return { flag, datas };
}

// ---------- retrato de um jogador ----------

export async function retratoJogador(jogador, ferramentas) {
  const avisos = [];
  const brutos = {};

  async function buscar(tipo) {
    const tool = ferramentas[tipo];
    if (!tool) return null;
    const { args, faltando } = montarArgs(tool, jogador);
    if (faltando.length) { avisos.push(`${tipo}: faltam argumentos ${faltando.join(", ")}`); return null; }
    try {
      let d = await chamar(tool.name, args);
      // se buscou por id curto e não veio nada, tenta pelo nome
      if (!registros(d).length && Object.keys(args).some((k) => /^(search|query|q|termo|busca|filter|name|nome)$/i.test(k))) {
        const porNome = montarArgs(tool, jogador, true).args;
        d = await chamar(tool.name, porNome);
      }
      brutos[tipo] = d;
      return d;
    } catch (e) { avisos.push(String(e.message || e)); return null; }
  }

  const [perfil, dep, saq, fic, ses] = await Promise.all(
    ["perfil", "depositos", "saques", "fichas", "sessao"].map(buscar)
  );

  const D = normalizarTransacoes(dep, jogador, "dep");
  const S = normalizarTransacoes(saq, jogador, "saq");
  const fichas = normalizarFichas(fic, jogador);

  const { flag, datas } = sinaisOnline({ perfil, ses });
  // atividade recente (apostas/sessões) também conta como "visto"
  for (const r of registros(ses).filter((r) => doJogador(r, jogador))) {
    const d = dataDe(r); if (d) datas.push(new Date(d));
  }
  const vistoEm = datas.length ? new Date(Math.max(...datas)).toISOString() : null;
  const limite = Number(process.env.ONLINE_MIN || 10) * 60e3;
  const online = flag === true || (vistoEm ? Date.now() - new Date(vistoEm) < limite : false);

  return {
    ok: avisos.length === 0,
    online,
    vistoEm,
    depositos: D.ok,
    saques: S.ok,
    pendentes: S.pendentes,
    fichas,
    avisos,
    _brutos: brutos,
  };
}
