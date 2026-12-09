// Compara o retrato anterior com o novo e gera os eventos (o que mudou)
import { primeiroNome } from "./carteira.mjs";

export const brl = (v) =>
  v == null ? "" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const LIMITE_SAQUE = () => Number(process.env.LIMITE_SAQUE || 5000);
const LIMITE_SALDO = () => Number(process.env.SALDO_MINIMO_AVISO || 20);
export const precisaAprovacao = (p) => (p.valor ?? 0) >= LIMITE_SAQUE() || !!p.motivo;
export const ultimoDeposito = (j, v) => v?.depositos?.[0]?.data || j.base?.ultimoDeposito || null;
export const dataCurta = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function detectarEventos(jogador, antes, agora) {
  const ev = [];
  if (!antes || !agora) return ev;
  const nome = primeiroNome(jogador.nome);
  const base = { jogadorId: jogador.id, rank: jogador.rank, nome: jogador.nome, em: new Date().toISOString() };
  const novos = (a = [], b = []) => { const ids = new Set(a.map((x) => x.id)); return b.filter((x) => !ids.has(x.id)); };

  if (!antes.online && agora.online) {
    ev.push({ ...base, tipo: "online", titulo: `🟢 ${nome} está online`, texto: `#${jogador.rank} ${jogador.nome} entrou na Jogou Ganhou` });
  }
  // mesa das Fichas Douradas (padrão: Crystal Roulette)
  const mesa = new RegExp(process.env.MESA_ALVO || "crystal roulette", "i");
  if (mesa.test(agora.jogoAtual || "") && !mesa.test(antes.jogoAtual || "")) {
    ev.push({ ...base, tipo: "mesa", titulo: `🎰 ${nome} entrou na ${agora.jogoAtual}`, texto: `Mesa das Fichas Douradas · #${jogador.rank} ${jogador.nome}` });
  }
  for (const d of novos(antes.depositos, agora.depositos)) {
    ev.push({ ...base, tipo: "deposito", valor: d.valor, titulo: `💰 ${nome} depositou ${brl(d.valor)}`, texto: `#${jogador.rank} ${jogador.nome}` });
  }
  for (const p of novos(antes.pendentes, agora.pendentes)) {
    if (precisaAprovacao(p)) {
      ev.push({ ...base, tipo: "aprovacao", valor: p.valor, titulo: `🚨 ${nome} pediu saque de ${brl(p.valor)}`, texto: `Precisa de aprovação${p.motivo ? " · " + p.motivo : ""} · #${jogador.rank} ${jogador.nome}` });
    } else {
      ev.push({ ...base, tipo: "pendente", valor: p.valor, titulo: `⏳ ${nome} pediu saque de ${brl(p.valor)}`, texto: `Saque pendente · #${jogador.rank} ${jogador.nome}` });
    }
  }
  // perdeu o saldo todo enquanto jogava
  if (antes.online && agora.online && (antes.saldo ?? 0) >= LIMITE_SALDO() && agora.saldo != null && agora.saldo < 1) {
    ev.push({ ...base, tipo: "saldo", valor: antes.saldo, titulo: `🪫 ${nome} zerou o saldo`, texto: `Tinha ${brl(antes.saldo)} · hora de oferecer bônus ou recarga · #${jogador.rank}` });
  }
  // completou 72h sem depositar
  const ult = ultimoDeposito(jogador, agora);
  agora.reativarDe = ult && Date.now() - new Date(ult) > 72 * 3600e3 ? ult : null;
  if (antes.reativarDe !== undefined && agora.reativarDe && agora.reativarDe !== antes.reativarDe) {
    ev.push({ ...base, tipo: "reativar", titulo: `🔁 ${nome} está há 72h sem depositar`, texto: `Último depósito ${dataCurta(ult)} · chamar às ${jogador.mandar} · #${jogador.rank}` });
  }
  for (const s of novos(antes.saques, agora.saques)) {
    ev.push({ ...base, tipo: "saque", valor: s.valor, titulo: `💸 ${nome} sacou ${brl(s.valor)}`, texto: `#${jogador.rank} ${jogador.nome}` });
  }
  for (const f of novos(antes.fichas, agora.fichas).filter((f) => f.dourada || antes.fichasConhecidas)) {
    ev.push({ ...base, tipo: "fichas", valor: f.valor, titulo: f.dourada ? `🟡 ${nome} usou as Fichas Douradas${f.valor ? " e ganhou " + brl(f.valor) : ""}` : `🎁 ${nome} pegou ${f.nome}${f.valor ? " de " + brl(f.valor) : ""}`, texto: f.dourada ? `${f.qtd ? f.qtd + " giro(s) · " : ""}${f.valor ? "ganhou " + brl(f.valor) : "giros grátis"} · #${jogador.rank} ${jogador.nome}` : `Bônus · #${jogador.rank} ${jogador.nome}` });
  }
  return ev;
}
