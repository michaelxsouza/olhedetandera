import { getStore } from "@netlify/blobs";
import { CARTEIRA } from "./_lib/carteira.mjs";
import { salvarInscricao, enviarPush, lerInscricoes } from "./_lib/push.mjs";
import { rodarVigia } from "./_lib/vigia-core.mjs";
import { listarFerramentas } from "./_lib/qc.mjs";
import { chamarLivre } from "./_lib/fonte-qc.mjs";

const loja = () => getStore({ name: "olho", consistency: "strong" });
const json = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

function autorizado(req) {
  const senha = process.env.SENHA_PAINEL;
  if (!senha) return false; // sem SENHA_PAINEL no Netlify o painel fica fechado
  return req.headers.get("x-senha") === senha;
}

export default async (req) => {
  const url = new URL(req.url);
  const rota = url.pathname.replace(/^\/api\/?/, "");

  if (rota === "config") {
    return json({ vapid: process.env.VAPID_PUBLIC || null, temSenha: !!process.env.SENHA_PAINEL });
  }
  if (!autorizado(req)) return json({ erro: "Senha incorreta" }, 401);

  try {
    if (rota === "estado" && req.method === "GET") {
      const estado = (await loja().get("estado", { type: "json" })) || { jogadores: {} };
      const eventos = (await loja().get("eventos", { type: "json" })) || [];
      const inscricoes = (await lerInscricoes()).length;
      return json({
        carteira: CARTEIRA.map((j) => ({ ...j, ao_vivo: estado.jogadores?.[j.id] || null })),
        eventos: eventos.slice(0, 200),
        varridoEm: estado.varridoEm || null,
        erro: estado.erro || null,
        avisos: estado.avisos || [],
        ferramentas: estado.ferramentas || {},
        inscricoes,
      });
    }

    if (rota === "inscrever" && req.method === "POST") {
      const { sub, prefs } = await req.json();
      if (!sub?.endpoint) return json({ erro: "inscrição inválida" }, 400);
      const total = await salvarInscricao(sub, prefs || {});
      return json({ ok: true, total });
    }

    if (rota === "teste" && req.method === "POST") {
      const n = await enviarPush([{ tipo: "teste", titulo: "👁️ Olho de Tandera", texto: "Notificações funcionando! Vigiando os 15 da carteira." }]);
      return json({ ok: true, enviados: n });
    }

    if (rota === "atualizar" && req.method === "POST") {
      return json(await rodarVigia({ origem: "manual" }));
    }

    // Diagnóstico: ferramentas do Quantum Core, ids e o retrato atual
    if (rota === "diag") {
      const tools = await listarFerramentas();
      const estado = (await loja().get("estado", { type: "json" })) || {};
      return json({
        ferramentas: tools.map((t) => ({ nome: t.name, descricao: t.description, argumentos: t.inputSchema?.properties, obrigatorios: t.inputSchema?.required })),
        ids: estado.ids || {},
        avisos: estado.avisos || [],
      });
    }

    // Chamada livre a uma ferramenta de leitura do Quantum Core (só com senha)
    if (rota === "qc" && req.method === "POST") {
      const { ferramenta, args } = await req.json();
      if (!/^[a-z_]+$/.test(ferramenta || "")) return json({ erro: "ferramenta inválida" }, 400);
      return json(await chamarLivre(ferramenta, args || {}));
    }

    return json({ erro: "rota não encontrada" }, 404);
  } catch (e) {
    return json({ erro: String(e.message || e) }, 500);
  }
};

export const config = { path: "/api/*" };
