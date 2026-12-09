// A varredura: olha os 15 jogadores, compara com a última vez e avisa no celular
import { getStore } from "@netlify/blobs";
import { CARTEIRA } from "./carteira.mjs";
import { varrerCarteira } from "./fonte-qc.mjs";
import { detectarEventos } from "./detectar.mjs";
import { enviarPush } from "./push.mjs";

const loja = () => getStore({ name: "olho", consistency: "strong" });
const MAX_EVENTOS = 400;

export async function rodarVigia({ origem = "agenda" } = {}) {
  const inicio = Date.now();
  const estado = (await loja().get("estado", { type: "json" })) || { jogadores: {} };
  estado.jogadores ||= {};

  try {
    const { retratos, avisos } = await varrerCarteira(CARTEIRA, estado.jogadores);
    const eventos = [];
    for (const j of CARTEIRA) {
      const antes = estado.jogadores[j.id];
      const agora = retratos[j.id];
      // primeira leitura: só guarda (não dispara 15 avisos de uma vez)
      if (antes && antes.versao === 3) eventos.push(...detectarEventos(j, antes, agora));
      agora.versao = 3;
      estado.jogadores[j.id] = agora;
    }

    estado.ferramentas = { depositos: "listar_depositos", saques: "listar_saques", fichas: "extrato_jogador (bônus)", sessao: "jogadores_online" };
    estado.avisos = avisos.slice(0, 20);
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
    return { ok: true, eventos: eventos.length, duracaoMs: estado.duracaoMs, avisos };
  } catch (e) {
    estado.erro = String(e.message || e);
    estado.varridoEm = new Date().toISOString();
    await loja().setJSON("estado", estado);
    return { ok: false, erro: estado.erro };
  }
}
