// Conexão sob medida com as ferramentas do MCP do Quantum Core
//   jogadores_online  → quem está no site agora (sinal nos últimos 3 min)
//   listar_depositos  → depósitos pagos
//   listar_saques     → saques (pendentes e pagos)
//   bonus_e_giros     → giros/fichas concedidos e usados por jogador
//   buscar_jogadores  → descobrir o id completo de cada jogador (uma vez só)
import { chamar, SITE } from "./qc.mjs";
import { registros, valorDe, dataDe, statusDe, idDe, RE_FINAL_RUIM } from "./fontes.mjs";

// datas no fuso de Brasília, formato AAAA-MM-DD
const diaBR = (offsetDias = 0) =>
  new Date(Date.now() - offsetDias * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

const comCasa = (args) => ({ casa: SITE(), ...args });
const itens = (r) => (Array.isArray(r?.dados?.itens) ? r.dados.itens : registros(r));

// procura, em qualquer campo (inclusive aninhado), um texto que comece com o id curto
function textosDe(o, out = [], prof = 0) {
  if (o == null || prof > 4) return out;
  if (typeof o === "string") out.push(o);
  else if (typeof o === "object") for (const v of Object.values(o)) textosDe(v, out, prof + 1);
  return out;
}
const ID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function idCompletoNoRegistro(r, curto) {
  return textosDe(r).find((s) => ID_RE.test(s) && s.toLowerCase().startsWith(curto.toLowerCase())) || null;
}
const ehDoJogador = (r, j) => textosDe(r).some((s) => s.toLowerCase().startsWith(j.id.toLowerCase()));

async function paginar(ferramenta, args, maxPaginas = 5) {
  const todos = [];
  for (let pagina = 0; pagina < maxPaginas; pagina++) {
    const r = await chamar(ferramenta, comCasa({ ...args, pagina, limite: 100 }));
    const lote = itens(r);
    todos.push(...lote);
    if (lote.length < 100) break;
  }
  return todos;
}

// ---------- ids completos ----------
export async function resolverIds(carteira, idsConhecidos = {}) {
  const ids = { ...idsConhecidos };
  const faltam = () => carteira.filter((j) => !ids[j.id]);
  if (!faltam().length) return ids;
  // 1) varre os depósitos pagos desde a abertura (30/11)
  try {
    const deps = await paginar("listar_depositos", { situacao: "paid", de: "2026-11-30", ate: diaBR() }, 15);
    for (const r of deps) for (const j of faltam()) {
      const id = idCompletoNoRegistro(r, j.id);
      if (id) ids[j.id] = id;
    }
  } catch (e) { console.error("resolverIds depositos", e.message); }
  // 2) quem ainda faltar: busca pelo nome
  for (const j of faltam()) {
    try {
      const nome = j.nome.split(" ").slice(0, 2).join(" ");
      const r = await chamar("buscar_jogadores", comCasa({ busca: nome, limite: 50 }));
      for (const it of itens(r)) {
        const id = idCompletoNoRegistro(it, j.id);
        if (id) { ids[j.id] = id; break; }
      }
    } catch (e) { console.error("resolverIds busca", j.nome, e.message); }
  }
  return ids;
}

// ---------- uma varredura da carteira inteira ----------
export async function varrerCarteira(carteira, ids, anteriores = {}) {
  const avisos = [];
  const tentar = async (nome, fn) => { try { return await fn(); } catch (e) { avisos.push(`${nome}: ${e.message}`); return null; } };

  const [online, deps, saqs] = await Promise.all([
    tentar("jogadores_online", async () => itens(await chamar("jogadores_online", comCasa({ limite: 200 })))),
    tentar("listar_depositos", () => paginar("listar_depositos", { situacao: "paid", de: diaBR(2), ate: diaBR() })),
    tentar("listar_saques", () => paginar("listar_saques", { situacao: "todas", de: diaBR(2), ate: diaBR() })),
  ]);

  // giros/fichas: uma chamada por jogador, 5 de cada vez
  const giros = {};
  for (let i = 0; i < carteira.length; i += 5) {
    await Promise.all(carteira.slice(i, i + 5).map(async (j) => {
      const idc = ids[j.id];
      if (!idc) return;
      const r = await tentar(`bonus_e_giros ${j.nome.split(" ")[0]}`, () =>
        chamar("bonus_e_giros", comCasa({ jogador: idc, de: diaBR(2), ate: diaBR(), limite: 100 })));
      if (r != null) giros[j.id] = contarUsados(r);
    }));
  }

  const retratos = {};
  for (const j of carteira) {
    const ant = anteriores[j.id] || {};
    const reg = (online || []).find((r) => ehDoJogador(r, j));
    const vistoEm = reg ? (dataDe(reg, /ultim|last|sinal|entrou|desde|quando|data|_at$|At$/i) || new Date().toISOString()) : ant.vistoEm || null;

    const meusDeps = (deps || []).filter((r) => ehDoJogador(r, j)).map((r) => ({
      id: idDe(r, "dep"), valor: valorDe(r), data: dataDe(r),
    }));
    const pend = [], pagos = [];
    for (const r of (saqs || []).filter((r) => ehDoJogador(r, j))) {
      const st = statusDe(r);
      if (RE_FINAL_RUIM.test(st)) continue;
      const item = { id: idDe(r, "saq"), valor: valorDe(r), data: dataDe(r), status: st };
      if (/paid|pago/.test(st)) pagos.push(item); else pend.push(item);
    }

    // fichas: quando o total de giros usados sobe, registra um uso novo
    let fichas = ant.fichas || [];
    let fichasUsadas = ant.fichasUsadas ?? null;
    const g = giros[j.id];
    if (g != null) {
      if (fichasUsadas != null && g.usados > fichasUsadas) {
        fichas = [{ id: `fichas-${Date.now()}-${g.usados}`, nome: g.campanha || "Fichas douradas", valor: g.pagou || null, qtd: g.usados - fichasUsadas, data: new Date().toISOString() }, ...fichas].slice(0, 25);
      }
      fichasUsadas = g.usados;
    }

    retratos[j.id] = {
      online: online ? !!reg : !!ant.online,
      vistoEm,
      depositos: juntar(meusDeps, ant.depositos),
      saques: juntar(pagos, ant.saques),
      pendentes: saqs ? pend : ant.pendentes || [],
      fichas,
      fichasUsadas,
      avisos: [],
    };
  }
  return { retratos, avisos, semId: carteira.filter((j) => !ids[j.id]).map((j) => j.nome) };
}

// junta listas antigas e novas sem repetir (mais novo primeiro)
function juntar(novos = [], antigos = []) {
  const vistos = new Set();
  return [...novos, ...antigos]
    .filter((x) => (vistos.has(x.id) ? false : vistos.add(x.id)))
    .sort((a, b) => (b.data || "").localeCompare(a.data || ""))
    .slice(0, 25);
}

// soma todo campo numérico cujo nome fala em "usado/used"
function contarUsados(r) {
  let usados = 0, pagou = 0, campanha = null;
  const filtro = new RegExp(process.env.QC_FICHAS_FILTRO || ".", "i");
  const varrer = (o, prof = 0, nomeCtx = "") => {
    if (!o || typeof o !== "object" || prof > 6) return;
    const nome = String(o.campanha || o.nome || o.name || o.oferta || nomeCtx);
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === "number" && /usad|used|utiliz|consum/i.test(k) && filtro.test(nome)) {
        usados += v; if (!campanha && nome) campanha = nome;
      }
      if (typeof v === "number" && /pag(ou|o|aram)|ganh|won|premi/i.test(k) && filtro.test(nome)) pagou += v;
      if (typeof v === "object") varrer(v, prof + 1, nome);
    }
  };
  varrer(r);
  return { usados, pagou: pagou || null, campanha };
}

// chamada livre para diagnóstico
export const chamarLivre = (ferramenta, args = {}) => chamar(ferramenta, comCasa(args));
