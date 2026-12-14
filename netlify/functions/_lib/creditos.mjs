// Roda os créditos de R$ 320 das casas acompanhadas e guarda no Netlify Blobs ("creditos:<casa>")
import { getStore } from "@netlify/blobs";
import { chamar } from "./qc.mjs";
import { tokenDa } from "./casas.mjs";
import { lerCarteira } from "./carteira.mjs";
import { processarJogador, VALOR_CREDITO, DIAS_CICLO } from "./creditos-core.mjs";

export const CASAS_CREDITO = ["jogouganhou", "btogames", "premiaeganha"];
export { VALOR_CREDITO, DIAS_CICLO };

const loja = () => getStore({ name: "olho", consistency: "strong" });
const chave = (casa) => `creditos:${casa}`;

export async function lerCreditos(casa) {
  return (await loja().get(chave(casa), { type: "json" }).catch(() => null)) || { jogadores: {}, ponteiro: 0 };
}

// Visita os jogadores da carteira em rodízio, as 3 casas em paralelo, até o tempo acabar.
export async function rodarCreditos({ limiteMs = 16000 } = {}) {
  const t0 = Date.now();
  return Promise.all(CASAS_CREDITO.map(async (casa) => {
    const token = tokenDa(casa);
    if (!token) return { casa, erro: "sem token" };
    const q = (ferramenta, args) => chamar(ferramenta, { casa, ...args }, token);
    const est = await lerCreditos(casa);
    const carteira = await lerCarteira(casa);
    const n = carteira.length;
    const erros = [];
    let feitos = 0;
    while (n && feitos < n && Date.now() - t0 < limiteMs) {
      const j = carteira[(est.ponteiro || 0) % n];
      try {
        est.jogadores[j.uuid] = await processarJogador(q, j, est.jogadores[j.uuid] || {});
      } catch (e) {
        // erro (ex.: limite de chamadas do Quantum): não pula o jogador, tenta ele de novo na próxima rodada
        erros.push(`${j.nome.split(" ")[0]}: ${String(e.message || e).slice(0, 140)}`);
        break;
      }
      est.ponteiro = ((est.ponteiro || 0) + 1) % n;
      feitos++;
    }
    est.carteira = carteira.map((j) => j.uuid);
    est.rodadaEm = new Date().toISOString();
    est.erros = erros.slice(0, 5);
    await loja().setJSON(chave(casa), est);
    return { casa, feitos, erros: erros.length };
  }));
}
