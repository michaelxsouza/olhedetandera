// A varredura: olha a carteira, compara com a última vez e avisa no celular
import { getStore } from "@netlify/blobs";
import { lerCarteira, primeiroNome } from "./carteira.mjs";
import { varrerCarteira } from "./fonte-qc.mjs";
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

export async function rodarVigia({ origem = "agenda" } = {}) {
  const inicio = Date.now();
  const estado = (await loja().get("estado", { type: "json" })) || { jogadores: {} };
  estado.jogadores ||= {};
  estado.enviados ||= {};

  try {
    const carteira = await lerCarteira();
    const { retratos, avisos } = await varrerCarteira(carteira, estado.jogadores);
    const eventos = [];
    for (const j of carteira) {
      const antes = estado.jogadores[j.id];
      const agora = retratos[j.id];
      if (antes && antes.versao === VERSAO) eventos.push(...detectarEventos(j, antes, agora));
      agora.versao = VERSAO;
      estado.jogadores[j.id] = agora;
    }

    eventos.push(...lembretes(carteira, estado));
    const resumo = resumoDoDia(carteira, estado, porJogadorNoDia(await lerContatos().catch(() => [])));
    if (resumo) eventos.push(resumo);

    // limpa marcas de envio de outros dias
    const hoje = agoraBR().dia;
    for (const k of Object.keys(estado.enviados)) if (!k.startsWith(hoje)) delete estado.enviados[k];

    estado.ferramentas = { depositos: "listar_depositos", saques: "listar_saques", fichas: "bonus_e_giros + extrato", sessao: "jogadores_online" };
    estado.avisos = avisos.slice(0, 20);
    estado.erro = null;
    estado.varridoEm = new Date().toISOString();
    estado.duracaoMs = Date.now() - inicio;
    estado.origem = origem;
    await loja().setJSON("estado", estado);

    if (eventos.length) {
      const lista = (await loja().get("eventos", { type: "json" })) || [];
      await loja().setJSON("eventos", [...[...eventos].reverse(), ...lista].slice(0, MAX_EVENTOS));
      try { await enviarPush(eventos); } catch (e) { console.error(e); }
    }
    return { ok: true, eventos: eventos.length, duracaoMs: estado.duracaoMs, avisos };
  } catch (e) {
    estado.erro = String(e.message || e);
    estado.varridoEm = new Date().toISOString();
    await loja().setJSON("estado", estado);
    return { ok: false, erro: estado.erro };
  }
}

// 📲 Lembrete na hora de chamar ("Mandar às 13h"), se não estiver online nem tiver depositado hoje
function lembretes(carteira, estado) {
  const { dia, hora, minuto } = agoraBR();
  if (minuto > 10) return []; // janela dos primeiros 10 min da hora
  const ev = [];
  for (const j of carteira) {
    if (parseInt(j.mandar) !== hora) continue;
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
