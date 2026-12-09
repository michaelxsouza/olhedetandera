// A varredura: olha os 15 jogadores, compara com a última vez e avisa no celular
import { getStore } from "@netlify/blobs";
import { CARTEIRA } from "./carteira.mjs";
import { resolverIds, varrerCarteira } from "./fonte-qc.mjs";
import { detectarEventos } from "./detectar.mjs";
import { enviarPush } from "./push.mjs";

const loja = () => getStore("olho");
const MAX_EVENTOS = 400;

export async function rodarVigia({ origem = "agenda" } = {}) {
  const inicio = Date.now();
  const estado = (await loja().get("estado", { type: "json" })) || { jogadores: {} };
  estado.jogadores ||= {};

  try {
    // ids completos dos jogadores (descobre uma vez e guarda)
    estado.ids = await resolverIds(CARTEIRA, estado.ids || {});

    const { retratos, avisos, semId } = await varrerCarteira(CARTEIRA, estado.ids, estado.jogadores);
    const eventos = [];
    for (const j of CARTEIRA) {
      const antes = estado.jogadores[j.id];
      const agora = retratos[j.id];
      // primeira leitura: só guarda (não dispara 15 avisos de uma vez)
      if (antes && antes.versao === 2) eventos.push(...detectarEventos(j, antes, agora));
      agora.versao = 2;
      estado.jogadores[j.id] = agora;
    }

    estado.ferramentas = { depositos: "listar_depositos", saques: "listar_saques", fichas: "bonus_e_giros", sessao: "jogadores_online" };
    estado.avisos = [...avisos, ...(semId.length ? [`Sem id no Quantum Core: ${semId.join(", ")}`] : [])].slice(0, 20);
    estado.erro = null;
    estado.varridoEm = new Date().toISOString();
    estado.duracaoMs = Date.now() - inicio;
    estado.origem = origem;
    await loja().setJSON("estado", estado);

    if (eventos.length) {
      const lista = (await loja().get("eventos", { type: "json" })) || [];
      await loja().setJSON("eventos", [...eventos.reverse(), ...lista].slice(0, MAX_EVENTOS));
      try { await enviarPush(eventos); } catch (e) { console.error(e); }
    }
    return { ok: true, eventos: eventos.length, duracaoMs: estado.duracaoMs, semId: semId.length, avisos: avisos.length };
  } catch (e) {
    estado.erro = String(e.message || e);
    estado.varridoEm = new Date().toISOString();
    await loja().setJSON("estado", estado);
    return { ok: false, erro: estado.erro };
  }
}
