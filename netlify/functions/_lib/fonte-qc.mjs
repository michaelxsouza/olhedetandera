// Conexão sob medida com o MCP do Quantum Core (Jogou Ganhou)
// Por varredura (a cada minuto) faz ~6 chamadas, para não bater no limite (erro 429):
//   jogadores_online  → quem está no site agora (sinal nos últimos 3 min)
//   listar_depositos  → depósitos pagos de ontem e hoje
//   listar_saques     → saques de ontem e hoje (pendentes e pagos)
//   extrato_jogador (tipo bonus) → bônus/fichas; 3 jogadores por minuto (os 15 a cada 5 min)
import { chamar, SITE } from "./qc.mjs";

const diaBR = (offsetDias = 0) =>
  new Date(Date.now() - offsetDias * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const comCasa = (args) => ({ casa: SITE(), ...args });
const itens = (r) => r?.dados?.itens || r?.dados?.rows || [];
const espera = (ms) => new Promise((s) => setTimeout(s, ms));

async function paginar(ferramenta, args, maxPaginas = 4) {
  const todos = [];
  for (let pagina = 0; pagina < maxPaginas; pagina++) {
    const r = await chamar(ferramenta, comCasa({ ...args, pagina, limite: 100 }));
    const lote = itens(r);
    todos.push(...lote);
    if (lote.length < 100) break;
    await espera(300);
  }
  return todos;
}

const RUIM = /refused|failed|cancel|expired|refunded/i;
const POR_MINUTO_BONUS = 3;

export async function varrerCarteira(carteira, anteriores = {}) {
  const avisos = [];
  const tentar = async (nome, fn) => {
    try { return await fn(); } catch (e) { avisos.push(`${nome}: ${String(e.message || e).slice(0, 160)}`); return null; }
  };

  const online = await tentar("jogadores_online", async () => itens(await chamar("jogadores_online", comCasa({ limite: 200 }))));
  const deps = await tentar("listar_depositos", () => paginar("listar_depositos", { situacao: "paid", de: diaBR(1), ate: diaBR() }));
  const saqs = await tentar("listar_saques", () => paginar("listar_saques", { situacao: "todas", de: diaBR(1), ate: diaBR() }));

  // bônus: alguns jogadores por minuto, em rodízio
  const minuto = Math.floor(Date.now() / 60e3);
  const inicio = (minuto * POR_MINUTO_BONUS) % carteira.length;
  const daVez = Array.from({ length: POR_MINUTO_BONUS }, (_, k) => carteira[(inicio + k) % carteira.length]);
  const bonus = {};
  for (const j of daVez) {
    const r = await tentar(`bônus de ${j.nome.split(" ")[0]}`, () => chamar("extrato_jogador", comCasa({ jogadorId: j.uuid, tipo: "bonus" })));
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
      const item = { id: String(r.id), valor: r.valor ?? r.valorPago, data: r.pagoEm || r.criadoEm || r.pedidoEm, status: st };
      if (st === "paid") pagos.push(item); else pend.push(item);
    }

    let fichas = ant.fichas || [];
    if (bonus[j.id]) {
      fichas = juntar(bonus[j.id].map((b) => ({
        id: String(b.id), nome: nomeBonus(b.title), valor: b.amount ?? null, data: b.at || null,
      })), []);
    }

    retratos[j.id] = {
      online: online ? !!reg : !!ant.online,
      vistoEm: reg ? reg.ultimoSinalEm || reg.entrouEm : ant.vistoEm || null,
      jogoAtual: reg?.jogoAtual || null,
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

const NOMES = { tournament: "prêmio de torneio", cashback: "cashback", deposit: "bônus de depósito", welcome: "bônus de boas-vindas" };
const nomeBonus = (t) => NOMES[String(t || "").toLowerCase()] || t || "bônus";

function juntar(novos = [], antigos = []) {
  const vistos = new Set();
  return [...novos, ...antigos]
    .filter((x) => (vistos.has(x.id) ? false : vistos.add(x.id)))
    .sort((a, b) => (b.data || "").localeCompare(a.data || ""))
    .slice(0, 25);
}

export const chamarLivre = (ferramenta, args = {}) => chamar(ferramenta, comCasa(args));
