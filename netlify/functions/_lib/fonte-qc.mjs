// Conexão sob medida com o MCP do Quantum Core (Jogou Ganhou)
// Por varredura (a cada minuto) faz ~6 chamadas, para não bater no limite (erro 429):
//   jogadores_online  → quem está no site agora (sinal nos últimos 3 min)
//   listar_depositos  → depósitos pagos de ontem e hoje
//   listar_saques     → saques de ontem e hoje (pendentes e pagos)
//   extrato_jogador (tipo bonus) → bônus/fichas; 3 jogadores por minuto (os 15 a cada 5 min)
import { chamar } from "./qc.mjs";
import { CASA_PADRAO, tokenDa } from "./casas.mjs";

const diaBR = (offsetDias = 0) =>
  new Date(Date.now() - offsetDias * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
// contexto da casa: { casa: "jogouganhou", token: "..." }
export const ctxDa = (casa = CASA_PADRAO) => ({ casa, token: tokenDa(casa) });
const q = (ctx, ferramenta, args) => chamar(ferramenta, { casa: ctx.casa, ...args }, ctx.token);
const itens = (r) => r?.dados?.itens || r?.dados?.rows || [];
const espera = (ms) => new Promise((s) => setTimeout(s, ms));

async function paginar(ctx, ferramenta, args, maxPaginas = 4) {
  const todos = [];
  for (let pagina = 0; pagina < maxPaginas; pagina++) {
    const r = await q(ctx, ferramenta, { ...args, pagina, limite: 100 });
    const lote = itens(r);
    todos.push(...lote);
    if (lote.length < 100) break;
    await espera(300);
  }
  return todos;
}

const RUIM = /refused|failed|cancel|expired|refunded/i;
const POR_MINUTO_BONUS = 3;

export async function varrerCarteira(carteira, anteriores = {}, ctx = ctxDa()) {
  const avisos = [];
  const tentar = async (nome, fn) => {
    try { return await fn(); } catch (e) { avisos.push(`${nome}: ${String(e.message || e).slice(0, 160)}`); return null; }
  };

  const online = await tentar("jogadores_online", async () => itens(await q(ctx, "jogadores_online", { limite: 200 })));
  const deps = await tentar("listar_depositos", () => paginar(ctx, "listar_depositos", { situacao: "paid", de: diaBR(1), ate: diaBR() }));
  const saqs = await tentar("listar_saques", () => paginar(ctx, "listar_saques", { situacao: "todas", de: diaBR(1), ate: diaBR() }));

  // Fichas Douradas: campanha de giros grátis (System360), uma chamada para a casa toda
  const campanha = process.env.QC_CAMPANHA_FICHAS || "Fichas Dourad";
  const giros = await tentar("bonus_e_giros", async () =>
    (await q(ctx, "bonus_e_giros", { campanha, de: diaBR(14), ate: diaBR(), limite: 100 }))?.dados?.giros || null);

  // bônus: alguns jogadores por minuto, em rodízio
  const minuto = Math.floor(Date.now() / 60e3);
  const inicio = (minuto * POR_MINUTO_BONUS) % Math.max(1, carteira.length);
  const daVez = carteira.length ? [...new Set(Array.from({ length: Math.min(POR_MINUTO_BONUS, carteira.length) }, (_, k) => carteira[(inicio + k) % carteira.length]))] : [];
  const bonus = {};
  for (const j of daVez) {
    const r = await tentar(`bônus de ${j.nome.split(" ")[0]}`, () => q(ctx, "extrato_jogador", { jogadorId: j.uuid, tipo: "bonus" }));
    if (r) bonus[j.id] = itens(r);
  }

  const retratos = {};
  for (const j of carteira) {
    const ant = anteriores[j.id] || {};
    const reg = online?.find((r) => r.jogadorId === j.uuid);

    const meusDeps = (deps || []).filter((r) => r.jogadorId === j.uuid).map((r) => ({
      id: r.id, valor: r.valorPago ?? r.valor, data: r.pagoEm || r.criadoEm,
    }));

    const pend = [], pagos = [];
    for (const r of (saqs || []).filter((r) => (r.jogadorId || r.jogador?.id) === j.uuid)) {
      const st = String(r.situacao || r.status || "").toLowerCase();
      if (RUIM.test(st)) continue;
      const item = { id: String(r.id), valor: r.valor ?? r.valorPago, data: r.pagoEm || r.pedidoEm || r.criadoEm, status: st, motivo: r.motivoDaRetencao || null };
      if (st === "paid") pagos.push(item); else pend.push(item);
    }

    let fichas = ant.fichas || [];
    if (bonus[j.id]) {
      fichas = juntar(bonus[j.id].map((b) => ({
        id: String(b.id), nome: nomeBonus(b.title), valor: b.amount ?? null, data: b.at || null,
        ...(/free_?(rounds|spins?)/i.test(b.title || "") ? { dourada: true, qtd: null } : {}),
      })), (ant.fichas || []).filter((f) => f.dourada));
    }

    // giros das Fichas Douradas usados por este jogador
    let girosUsados = ant.girosUsados ?? null;
    let fichasEvento = null;
    if (giros) {
      const linha = (giros.porJogador || []).find((r) => textos(r).includes(j.uuid));
      const usados = linha ? somar(linha, /usad|jogad|rodada|used|played/i) : 0;
      if (girosUsados != null && usados > girosUsados) {
        fichasEvento = { id: `fd-${Date.now()}`, nome: "as Fichas Douradas", qtd: usados - girosUsados,
          valor: linha ? somar(linha, /ganh|premi|won|pag/i) || null : null, data: new Date().toISOString(), dourada: true };
      }
      girosUsados = usados;
    }
    if (fichasEvento) fichas = [fichasEvento, ...fichas].slice(0, 25);

    retratos[j.id] = {
      girosUsados,
      online: online ? !!reg : !!ant.online,
      vistoEm: reg ? reg.ultimoSinalEm || reg.entrouEm : ant.vistoEm || null,
      jogoAtual: reg?.jogoAtual || null,
      jogoAbertoEm: reg?.jogoAbertoEm || null,
      saldo: reg?.saldo ?? ant.saldo ?? null,
      depositos: deps ? juntar(meusDeps, ant.depositos) : ant.depositos || [],
      saques: saqs ? juntar(pagos, ant.saques) : ant.saques || [],
      pendentes: saqs ? pend : ant.pendentes || [],
      fichas,
      fichasConhecidas: !!bonus[j.id] || !!ant.fichasConhecidas,
    };
  }
  return { retratos, avisos };
}

const NOMES = { free_rounds_win: "ganho nas Fichas Douradas", free_rounds: "Fichas Douradas", campaign: "bônus de campanha", tournament: "prêmio de torneio", reward: "recompensa", mission: "missão", daily: "bônus diário", cashback: "cashback", deposit: "bônus de depósito", welcome: "bônus de boas-vindas" };
const nomeBonus = (t) => NOMES[String(t || "").toLowerCase()] || t || "bônus";

function juntar(novos = [], antigos = []) {
  const vistos = new Set();
  return [...novos, ...antigos]
    .filter((x) => (vistos.has(x.id) ? false : vistos.add(x.id)))
    .sort((a, b) => (b.data || "").localeCompare(a.data || ""))
    .slice(0, 25);
}

function textos(o, out = [], p = 0) {
  if (o == null || p > 4) return out;
  if (typeof o === "string") out.push(o); else if (typeof o === "object") for (const v of Object.values(o)) textos(v, out, p + 1);
  return out;
}
function somar(o, re, p = 0) {
  let s = 0;
  if (!o || typeof o !== "object" || p > 3) return 0;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === "number" && re.test(k)) s += v;
    else if (typeof v === "object") s += somar(v, re, p + 1);
  }
  return s;
}

export const chamarLivre = (ferramenta, args = {}, ctx = ctxDa()) => q(ctx, ferramenta, args);

// Top 20 da casa: os jogadores mais valiosos pelo total depositado
export async function gerarTop20(ctx, limite = 20) {
  const r = await q(ctx, "classificacao_jogadores", { limite, pagina: 0 });
  return itens(r).slice(0, limite).map((i) => ({
    uuid: i.id, id: String(i.id).slice(0, 8), nome: i.nome || i.jogador || "Jogador",
    periodo: "tarde", mandar: "14h", lembrar: false,
    base: { depositado: i.totalDepositado || 0, depositos: i.depositos || 0, ultimoDeposito: null },
    estagio: i.estagio || null, faixa: i.faixaDeValor || null,
  }));
}

// Financeiro do período (fechamento + visão geral com gráfico e saques pendentes)
export async function financeiro(ctx, de, ate) {
  const [fech, visao] = await Promise.all([
    q(ctx, "fechamento_periodo", { de, ate }),
    q(ctx, "visao_geral", { de, ate }).catch(() => null),
  ]);
  return { fechamento: fech?.dados || null, visao: visao?.dados || null };
}
