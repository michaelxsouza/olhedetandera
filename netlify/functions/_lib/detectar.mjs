// Compara o retrato anterior com o novo e gera os eventos (o que mudou)
import { primeiroNome } from "./carteira.mjs";

export const brl = (v) =>
  v == null ? "" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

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
    ev.push({ ...base, tipo: "pendente", valor: p.valor, titulo: `⏳ ${nome} pediu saque de ${brl(p.valor)}`, texto: `Saque pendente · #${jogador.rank} ${jogador.nome}` });
  }
  for (const s of novos(antes.saques, agora.saques)) {
    ev.push({ ...base, tipo: "saque", valor: s.valor, titulo: `💸 ${nome} sacou ${brl(s.valor)}`, texto: `#${jogador.rank} ${jogador.nome}` });
  }
  for (const f of novos(antes.fichas, agora.fichas).filter((f) => f.dourada || antes.fichasConhecidas)) {
    ev.push({ ...base, tipo: "fichas", valor: f.valor, titulo: f.dourada ? `🟡 ${nome} usou as Fichas Douradas` : `🎁 ${nome} pegou ${f.nome}${f.valor ? " de " + brl(f.valor) : ""}`, texto: f.dourada ? `${f.qtd} giro(s)${f.valor ? " · ganhou " + brl(f.valor) : ""} · #${jogador.rank} ${jogador.nome}` : `Bônus · #${jogador.rank} ${jogador.nome}` });
  }
  return ev;
}
