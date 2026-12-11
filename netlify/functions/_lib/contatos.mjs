// Registro de contatos da atendente (o que ela marca a cada conversa)
import { getStore } from "@netlify/blobs";
import { CASA_PADRAO, lerJSON, gravarJSON } from "./casas.mjs";

const loja = () => getStore({ name: "olho", consistency: "strong" });
const MAX = 5000;

export const diaBR = (ms = Date.now()) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const sn = (v) => v === true || v === "sim" || v === "true";
const valor = (v) => { const n = Number(String(v ?? "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };

export async function lerContatos(casa = CASA_PADRAO) {
  return (await lerJSON(loja(), "contatos", casa)) || [];
}

export async function salvarContato(c, casa = CASA_PADRAO) {
  const lista = await lerContatos(casa);
  const reg = {
    id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    jogadorId: String(c.jogadorId || "").slice(0, 8),
    nome: String(c.nome || "").slice(0, 80),
    rank: Number(c.rank) || null,
    dia: diaBR(),
    em: new Date().toISOString(),
    atendente: String(c.atendente || "").trim().slice(0, 40) || null,
    falou: sn(c.falou),
    respondeu: sn(c.respondeu),
    depositou: sn(c.depositou),
    valorDeposito: sn(c.depositou) ? valor(c.valorDeposito) : null,
    pediuSaque: sn(c.pediuSaque),
    valorSaque: sn(c.pediuSaque) ? valor(c.valorSaque) : null,
    obs: String(c.obs || "").trim().slice(0, 300) || null,
  };
  if (!reg.jogadorId) throw new Error("jogador inválido");
  await gravarJSON(loja(), "contatos", casa, [reg, ...lista].slice(0, MAX));
  return reg;
}

export async function apagarContato(id, casa = CASA_PADRAO) {
  const lista = await lerContatos(casa);
  await gravarJSON(loja(), "contatos", casa, lista.filter((c) => c.id !== id));
}

// último registro de cada jogador num dia
export function porJogadorNoDia(lista, dia = diaBR()) {
  const m = {};
  for (const c of lista) if (c.dia === dia && !m[c.jogadorId]) m[c.jogadorId] = c;
  return m;
}
