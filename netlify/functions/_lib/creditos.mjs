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

// Chamada ao Quantum com folga entre chamadas e nova tentativa quando bate no limite (HTTP 429).
// O token é o mesmo do vigia, então o coletor anda devagar para não atrapalhar.
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let ultimaChamada = 0;
function chamadaCalma(casa, token, prazo) {
  return async (ferramenta, args) => {
    for (let tentativa = 0; ; tentativa++) {
      const folga = 700 - (Date.now() - ultimaChamada);
      if (folga > 0) await espera(folga);
      ultimaChamada = Date.now();
      try { return await chamar(ferramenta, { casa, ...args }, token); }
      catch (e) {
        const limite = /429|Muitas chamadas/i.test(String(e.message));
        if (!limite || tentativa >= 2 || Date.now() + 8000 > prazo) throw e;
        await espera(6000 + tentativa * 4000); // o Quantum pede para aguardar
      }
    }
  };
}

// Visita os jogadores da carteira em rodízio, uma casa por vez (a que foi lida há mais tempo primeiro),
// até o tempo acabar. Se der erro, o jogador não é pulado: é tentado de novo na próxima rodada.
export async function rodarCreditos({ limiteMs = 18000 } = {}) {
  const t0 = Date.now(), prazo = t0 + limiteMs;
  const estados = await Promise.all(CASAS_CREDITO.map(async (casa) => ({ casa, est: await lerCreditos(casa) })));
  estados.sort((a, b) => String(a.est.rodadaEm || "").localeCompare(String(b.est.rodadaEm || "")));
  const resumo = [];
  for (const { casa, est } of estados) {
    if (Date.now() > prazo - 4000) break;
    const token = tokenDa(casa);
    if (!token) { resumo.push({ casa, erro: "sem token" }); continue; }
    const q = chamadaCalma(casa, token, prazo);
    const carteira = await lerCarteira(casa);
    const n = carteira.length;
    const erros = [];
    let feitos = 0;
    while (n && feitos < n && Date.now() < prazo - 4000) {
      const j = carteira[(est.ponteiro || 0) % n];
      try {
        est.jogadores[j.uuid] = await processarJogador(q, j, est.jogadores[j.uuid] || {});
      } catch (e) {
        const msg = /429|Muitas chamadas/i.test(String(e.message))
          ? "o Quantum pediu para aguardar (limite de chamadas); continua na próxima rodada"
          : String(e.message || e).slice(0, 140);
        erros.push(`${j.nome.split(" ")[0]}: ${msg}`);
        break;
      }
      est.ponteiro = ((est.ponteiro || 0) + 1) % n;
      feitos++;
      est.rodadaEm = new Date().toISOString();
      await loja().setJSON(chave(casa), est); // salva a cada jogador: se a função for cortada, nada se perde
    }
    est.carteira = carteira.map((j) => j.uuid);
    est.rodadaEm = new Date().toISOString();
    est.erros = erros.slice(0, 5);
    await loja().setJSON(chave(casa), est);
    resumo.push({ casa, feitos, erros: erros.length });
  }
  return resumo;
}
