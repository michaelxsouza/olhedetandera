// A varredura: olha os 15 jogadores, compara com a última vez e avisa no celular
import { getStore } from "@netlify/blobs";
import { CARTEIRA } from "./carteira.mjs";
import { escolherFerramentas, retratoJogador } from "./fontes.mjs";
import { detectarEventos } from "./detectar.mjs";
import { enviarPush } from "./push.mjs";

const loja = () => getStore("olho");
const MAX_EVENTOS = 400;

export async function rodarVigia({ origem = "agenda" } = {}) {
  const inicio = Date.now();
  const estado = (await loja().get("estado", { type: "json" })) || { jogadores: {} };
  let ferramentas;
  try {
    ferramentas = await escolherFerramentas();
  } catch (e) {
    estado.erro = String(e.message || e);
    estado.varridoEm = new Date().toISOString();
    await loja().setJSON("estado", estado);
    return { ok: false, erro: estado.erro };
  }

  const todosEventos = [];
  const avisos = [];
  // 5 por vez para não sobrecarregar o Quantum Core
  for (let i = 0; i < CARTEIRA.length; i += 5) {
    const lote = CARTEIRA.slice(i, i + 5);
    const retratos = await Promise.all(lote.map((j) => retratoJogador(j, ferramentas).catch((e) => ({ erro: String(e.message || e) }))));
    lote.forEach((j, k) => {
      const novo = retratos[k];
      if (novo.erro) { avisos.push(`${j.nome}: ${novo.erro}`); return; }
      const { _brutos, ...limpo } = novo;
      const antes = estado.jogadores[j.id];
      // primeira leitura: só guarda (não dispara 15 avisos de uma vez)
      if (antes) todosEventos.push(...detectarEventos(j, antes, limpo));
      if (limpo.online) limpo.vistoOnlineEm = new Date().toISOString();
      else if (antes?.vistoOnlineEm) limpo.vistoOnlineEm = antes.vistoOnlineEm;
      estado.jogadores[j.id] = limpo;
      avisos.push(...limpo.avisos.map((a) => `${j.nome.split(" ")[0]}: ${a}`));
    });
  }

  estado.ferramentas = Object.fromEntries(Object.entries(ferramentas).map(([k, t]) => [k, t.name]));
  estado.avisos = [...new Set(avisos)].slice(0, 20);
  estado.erro = null;
  estado.varridoEm = new Date().toISOString();
  estado.duracaoMs = Date.now() - inicio;
  estado.origem = origem;
  await loja().setJSON("estado", estado);

  if (todosEventos.length) {
    const eventos = (await loja().get("eventos", { type: "json" })) || [];
    await loja().setJSON("eventos", [...todosEventos.reverse(), ...eventos].slice(0, MAX_EVENTOS));
    try { await enviarPush(todosEventos); } catch (e) { console.error(e); }
  }
  return { ok: true, eventos: todosEventos.length, duracaoMs: estado.duracaoMs };
}
