// A varredura: olha a carteira, compara com a última vez e avisa no celular
import { getStore } from "@netlify/blobs";
import { lerCarteira, salvarCarteira, primeiroNome } from "./carteira.mjs";
import { varrerCarteira, gerarTop20, ctxDa, atualizarRisco } from "./fonte-qc.mjs";
import { CASAS, CASA_PADRAO, casaDe, lerJSON, gravarJSON, semAcesso } from "./casas.mjs";
import { detectarEventos, ultimoDeposito, brl } from "./detectar.mjs";
import { enviarPush } from "./push.mjs";
import { lerContatos, porJogadorNoDia } from "./contatos.mjs";

const loja = () => getStore({ name: "olho", consistency: "strong" });
const MAX_EVENTOS = 400;
const VERSAO = 3;

// hora/data no fuso de Brasília
export function agoraBR(ms = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour), minuto: Number(p.minute) };
}
const ehHojeBR = (iso) => iso && agoraBR(new Date(iso).getTime()).dia === agoraBR().dia;
const haDias = (iso) => {
  const h = (Date.now() - new Date(iso)) / 3600e3;
  return h < 24 ? `há ${Math.max(1, Math.round(h))}h` : `há ${Math.round(h / 24)} dia(s)`;
};

const ORCAMENTO_MS = 20000;            // o Netlify corta a função agendada em 30s
const RECHECAR_SEM_ACESSO_MS = 30 * 60e3;

// Uma passada do vigia. Sem "casas", percorre todas em rodízio dentro do tempo disponível.
export async function rodarVigia({ origem = "agenda", casas = null } = {}) {
  const inicio = Date.now();
  const ctrl = (await loja().get("vigia-ctrl", { type: "json" }).catch(() => null)) || { ponteiro: 0 };
  let ordem;
  if (casas) ordem = casas;
  else {
    // Jogou Ganhou sempre primeiro; as outras em rodízio
    const outras = CASAS.map((c) => c.slug).filter((s) => s !== CASA_PADRAO);
    const p = ctrl.ponteiro % outras.length;
    ordem = [CASA_PADRAO, ...outras.slice(p), ...outras.slice(0, p)];
  }
  const resultados = {};
  let feitas = 0;
  for (const casa of ordem) {
    if (!casas && Date.now() - inicio > ORCAMENTO_MS) break;
    resultados[casa] = await vigiarCasa(casa, origem);
    if (casa !== CASA_PADRAO) feitas++;
  }
  if (!casas) { ctrl.ponteiro = (ctrl.ponteiro + Math.max(1, feitas)) % 1e6; await loja().setJSON("vigia-ctrl", ctrl); }
  return { ok: true, duracaoMs: Date.now() - inicio, casas: resultados };
}

async function vigiarCasa(casa, origem) {
  const inicio = Date.now();
  const info = casaDe(casa);
  const estado = (await lerJSON(loja(), "estado", casa)) || { jogadores: {} };
  estado.jogadores ||= {};
  estado.enviados ||= {};

  // casa sem acesso: tenta de novo só de tempos em tempos
  if (estado.semAcesso && Date.now() - new Date(estado.varridoEm || 0) < RECHECAR_SEM_ACESSO_MS) return { ok: false, semAcesso: true };

  const ctx = ctxDa(casa);
  try {
    if (!ctx.token) throw new Error("Falta o token do Quantum Core desta casa no Netlify");
    let carteira = await lerCarteira(casa);
    if (!carteira.length) {
      carteira = await salvarCarteira(await gerarTop20(ctx), casa); // primeira vez: top 20 automático
    }
    const { retratos, avisos } = await varrerCarteira(carteira, estado.jogadores, ctx);
    if (avisos.some(semAcesso)) throw new Error(avisos.find(semAcesso));
    avisos.push(...(await atualizarRisco(carteira, retratos, estado.jogadores, ctx, estado)));

    const eventos = [];
    for (const j of carteira) {
      const antes = estado.jogadores[j.id];
      const agora = retratos[j.id];
      if (antes && antes.versao === VERSAO) eventos.push(...detectarEventos(j, antes, agora, info.nome));
      agora.versao = VERSAO;
      estado.jogadores[j.id] = agora;
    }
    // tira quem saiu da carteira
    const ids = new Set(carteira.map((j) => j.id));
    for (const k of Object.keys(estado.jogadores)) if (!ids.has(k)) delete estado.jogadores[k];

    // muitos saques parados de uma vez: um aviso só
    const parados = eventos.filter((e) => e.tipo === "parado");
    if (parados.length > 3) {
      const total = parados.reduce((s, e) => s + (e.valor || 0), 0);
      for (const e of parados) eventos.splice(eventos.indexOf(e), 1);
      eventos.push({ tipo: "parado", em: new Date().toISOString(), valor: total,
        titulo: `⏰ ${parados.length} saques parados há mais de ${process.env.SAQUE_PARADO_H || 2}h`,
        texto: `${brl(total)} esperando decisão na carteira` });
    }
    eventos.push(...lembretes(carteira, estado));
    const resumo = resumoDoDia(carteira, estado, porJogadorNoDia(await lerContatos(casa).catch(() => [])));
    if (resumo) eventos.push(resumo);
    for (const ev of eventos) { ev.casa = casa; ev.casaNome = info.nome; }

    const hoje = agoraBR().dia;
    for (const k of Object.keys(estado.enviados)) if (!k.startsWith(hoje)) delete estado.enviados[k];

    estado.ferramentas = { depositos: "listar_depositos", saques: "listar_saques", fichas: "bonus_e_giros + extrato", sessao: "jogadores_online" };
    estado.avisos = avisos.slice(0, 20);
    estado.erro = null;
    estado.semAcesso = false;
    estado.varridoEm = new Date().toISOString();
    estado.duracaoMs = Date.now() - inicio;
    estado.origem = origem;
    await gravarJSON(loja(), "estado", casa, estado);

    if (eventos.length) {
      const lista = (await lerJSON(loja(), "eventos", casa)) || [];
      await gravarJSON(loja(), "eventos", casa, [...[...eventos].reverse(), ...lista].slice(0, MAX_EVENTOS));
      try { await enviarPush(eventos); } catch (err) { console.error(err); }
    }
    return { ok: true, eventos: eventos.length, duracaoMs: estado.duracaoMs };
  } catch (err) {
    estado.erro = String(err.message || err);
    estado.semAcesso = semAcesso(estado.erro);
    estado.varridoEm = new Date().toISOString();
    await gravarJSON(loja(), "estado", casa, estado);
    return { ok: false, erro: estado.erro, semAcesso: estado.semAcesso };
  }
}

// 📲 Lembrete na hora de chamar ("Mandar às 13h"), se não estiver online nem tiver depositado hoje
function lembretes(carteira, estado) {
  const { dia, hora, minuto } = agoraBR();
  if (minuto > 10) return []; // janela dos primeiros 10 min da hora
  const ev = [];
  for (const j of carteira) {
    if (j.lembrar === false || parseInt(j.mandar) !== hora) continue;
    const chave = `${dia}:lembrete:${j.id}`;
    if (estado.enviados[chave]) continue;
    estado.enviados[chave] = true;
    const v = estado.jogadores[j.id] || {};
    const depositouHoje = (v.depositos || []).some((d) => ehHojeBR(d.data));
    if (v.online || depositouHoje) continue;
    const ult = ultimoDeposito(j, v);
    const saud = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
    ev.push({
      jogadorId: j.id, rank: j.rank, nome: j.nome, em: new Date().toISOString(), tipo: "lembrete",
      titulo: `📲 ${hora}h: hora de chamar ${primeiroNome(j.nome)}`,
      texto: `Offline${ult ? ` · último depósito ${haDias(ult)}` : ""} · mandar "${saud}" · #${j.rank}`,
    });
  }
  return ev;
}

// 📊 Resumo do dia às 23h
function resumoDoDia(carteira, estado, contatos = {}) {
  const { dia, hora } = agoraBR();
  const horaResumo = Number(process.env.HORA_RESUMO || 23);
  const chave = `${dia}:resumo`;
  if (hora !== horaResumo || estado.enviados[chave]) return null;
  estado.enviados[chave] = true;

  let depositado = 0, sacado = 0;
  const depositaram = [], jogaram = [], sumidos = [];
  for (const j of carteira) {
    const v = estado.jogadores[j.id] || {};
    const dep = (v.depositos || []).filter((d) => ehHojeBR(d.data)).reduce((s, d) => s + (d.valor || 0), 0);
    sacado += (v.saques || []).filter((s) => ehHojeBR(s.data)).reduce((s, x) => s + (x.valor || 0), 0);
    depositado += dep;
    if (dep) depositaram.push(primeiroNome(j.nome));
    if (ehHojeBR(v.vistoEm)) jogaram.push(primeiroNome(j.nome));
    if (v.reativarDe) sumidos.push(primeiroNome(j.nome));
  }
  const regs = carteira.map((j) => contatos[j.id]).filter(Boolean);
  const falaram = regs.filter((r) => r.falou).length, responderam = regs.filter((r) => r.respondeu).length;
  return {
    tipo: "resumo", em: new Date().toISOString(),
    titulo: `📊 Resumo: carteira depositou ${brl(depositado)} hoje`,
    texto: `Sacou ${brl(sacado)} · ${depositaram.length} depositaram · ${jogaram.length} entraram · contatos: ${falaram}/${carteira.length}, ${responderam} responderam${sumidos.length ? ` · +72h sem depósito: ${sumidos.join(", ")}` : ""}`,
    detalhe: { depositado, sacado, depositaram, jogaram, sumidos, falaram, responderam },
  };
}
