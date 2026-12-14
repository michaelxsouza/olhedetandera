import { getStore } from "@netlify/blobs";
import { lerCarteira, salvarCarteira } from "./_lib/carteira.mjs";
import { lerContatos, salvarContato, apagarContato, porJogadorNoDia, diaBR } from "./_lib/contatos.mjs";
import { salvarInscricao, enviarPush, lerInscricoes } from "./_lib/push.mjs";
import { rodarVigia } from "./_lib/vigia-core.mjs";
import { listarFerramentas } from "./_lib/qc.mjs";
import { chamarLivre, ctxDa, gerarTop20, financeiro } from "./_lib/fonte-qc.mjs";
import { CASAS, CASA_PADRAO, casaDe, tokenDa, lerJSON, semAcesso } from "./_lib/casas.mjs";
import { CASAS_CREDITO, lerCreditos, VALOR_CREDITO, DIAS_CICLO } from "./_lib/creditos.mjs";

const loja = () => getStore({ name: "olho", consistency: "strong" });
const json = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

function autorizado(req) {
  const senha = process.env.SENHA_PAINEL;
  if (!senha) return false; // sem SENHA_PAINEL no Netlify o painel fica fechado
  return req.headers.get("x-senha") === senha;
}

const ant = (x) => { const a = x?.anterior; const v = a && typeof a === "object" ? a.valor : a; return typeof v === "number" ? v : null; };
const ehHojeBR = (iso) => iso && diaBR(new Date(iso).getTime()) === diaBR();

// financeiro com cache curto (não martela o Quantum Core)
async function financeiroCache(casa, de, ate, idadeMax = 60e3) {
  const k = `fin:${casa}:${de}:${ate}`;
  const c = await loja().get(k, { type: "json" }).catch(() => null);
  if (c && Date.now() - c.em < idadeMax) return c.dados;
  const dados = await financeiro(ctxDa(casa), de, ate);
  await loja().setJSON(k, { em: Date.now(), dados });
  return dados;
}

export default async (req) => {
  const url = new URL(req.url);
  const rota = url.pathname.replace(/^\/api\/?/, "");
  const casa = casaDe(url.searchParams.get("casa") || CASA_PADRAO).slug;

  if (rota === "config") {
    return json({ vapid: process.env.VAPID_PUBLIC || null, temSenha: !!process.env.SENHA_PAINEL });
  }
  if (!autorizado(req)) return json({ erro: "Senha incorreta" }, 401);

  try {
    // ---------- todas as casas (tela inicial) ----------
    if (rota === "casas" && req.method === "GET") {
      const comFin = url.searchParams.get("fin") === "1";
      const hoje = diaBR();
      const lista = await Promise.all(CASAS.map(async (c) => {
        const estado = (await lerJSON(loja(), "estado", c.slug)) || {};
        const carteira = await lerCarteira(c.slug);
        const vivos = Object.values(estado.jogadores || {});
        const base = {
          ...c, temToken: !!tokenDa(c.slug),
          semAcesso: !!estado.semAcesso || !tokenDa(c.slug), erro: estado.erro || null, varridoEm: estado.varridoEm || null,
          carteira: carteira.length,
          online: vivos.filter((v) => v.online).length,
          naMesa: vivos.filter((v) => v.online && /crystal roulette/i.test(v.jogoAtual || "")).length,
          pendentes: vivos.reduce((s, v) => s + (v.pendentes || []).length, 0),
          parados: vivos.reduce((s, v) => s + (v.parados || []).length, 0),
          aprovar: vivos.reduce((s, v) => s + (v.pendentes || []).filter((p) => (p.valor || 0) >= 5000 || p.motivo).length, 0),
          depositadoCarteiraHoje: vivos.reduce((s, v) => s + (v.depositos || []).filter((d) => ehHojeBR(d.data)).reduce((a, d) => a + (d.valor || 0), 0), 0),
        };
        if (comFin && !base.semAcesso) {
          try {
            const f = (await financeiroCache(c.slug, hoje, hoje, 60e3)).fechamento;
            base.hoje = f ? {
              depositos: f.depositos?.valor ?? 0, saques: f.saques?.valor ?? 0, ggr: f.ggr?.total?.valor ?? 0,
              liquido: f.liquidoDeCaixa?.valor ?? 0, cadastros: f.cadastros?.valor ?? 0, resultado: f.resultadoLiquido?.valor ?? 0,
              medidoAte: f.medidoAte || null,
              // mesmo período de ontem, até o mesmo horário (vem pronto do Quantum)
              ggrAnt: ant(f.ggr?.total), resultadoAnt: ant(f.resultadoLiquido), depositosAnt: ant(f.depositos),
            } : null;
          } catch (e) { base.finErro = String(e.message || e); if (semAcesso(base.finErro)) base.semAcesso = true; }
        }
        return base;
      }));
      return json({ casas: lista, hoje, padrao: CASA_PADRAO });
    }

    // ---------- créditos de R$ 320 (acompanhamento de 7 dias) ----------
    if (rota === "creditos" && req.method === "GET") {
      const casas = await Promise.all(CASAS_CREDITO.map(async (slug) => {
        const c = casaDe(slug), est = await lerCreditos(slug), carteira = await lerCarteira(slug);
        const jogadores = carteira.map((j) => {
          const r = est.jogadores?.[j.uuid] || {};
          return { uuid: j.uuid, nome: j.nome, visitadoEm: r.visitadoEm || null, ciclo: r.ciclo || null, anteriores: (r.anteriores || []).length };
        });
        return { slug, nome: c.nome, cor: c.cor, logo: c.logo, carteira: carteira.length, rodadaEm: est.rodadaEm || null, erros: est.erros || [], jogadores };
      }));
      return json({ valor: VALOR_CREDITO, dias: DIAS_CICLO, agora: new Date().toISOString(), casas });
    }

    // ---------- financeiro de uma casa ----------
    if (rota === "financeiro" && req.method === "GET") {
      const de = url.searchParams.get("de") || diaBR(), ate = url.searchParams.get("ate") || de;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(de) || !/^\d{4}-\d{2}-\d{2}$/.test(ate)) return json({ erro: "datas inválidas" }, 400);
      return json({ casa, de, ate, ...(await financeiroCache(casa, de, ate)) });
    }

    if (rota === "estado" && req.method === "GET") {
      const estado = (await lerJSON(loja(), "estado", casa)) || { jogadores: {} };
      const eventos = (await lerJSON(loja(), "eventos", casa)) || [];
      const inscricoes = (await lerInscricoes()).length;
      return json({
        casa: casaDe(casa),
        carteira: (await lerCarteira(casa)).map((j) => ({ ...j, ao_vivo: estado.jogadores?.[j.id] || null })),
        eventos: eventos.slice(0, 200),
        varridoEm: estado.varridoEm || null,
        erro: estado.erro || null,
        semAcesso: !!estado.semAcesso || !tokenDa(casa),
        avisos: estado.avisos || [],
        ferramentas: estado.ferramentas || {},
        inscricoes,
        contatosHoje: porJogadorNoDia(await lerContatos(casa)),
        hoje: diaBR(),
      });
    }

    if (rota === "inscrever" && req.method === "POST") {
      const { sub, prefs } = await req.json();
      if (!sub?.endpoint) return json({ erro: "inscrição inválida" }, 400);
      const total = await salvarInscricao(sub, prefs || {});
      return json({ ok: true, total });
    }

    if (rota === "teste" && req.method === "POST") {
      const n = await enviarPush([{ tipo: "teste", titulo: "👁️ Olho de Tandera", texto: "Notificações funcionando! Vigiando as carteiras das suas casas." }]);
      return json({ ok: true, enviados: n });
    }

    if (rota === "atualizar" && req.method === "POST") {
      const r = await rodarVigia({ origem: "manual", casas: [casa] });
      const rc = r.casas[casa] || {};
      return json({ ok: !!rc.ok, eventos: rc.eventos || 0, erro: rc.erro || null, duracaoMs: r.duracaoMs });
    }

    // Diagnóstico
    if (rota === "diag") {
      const tools = await listarFerramentas(tokenDa(casa));
      const estado = (await lerJSON(loja(), "estado", casa)) || {};
      return json({
        casa,
        ferramentas: tools.map((t) => ({ nome: t.name, descricao: t.description, argumentos: t.inputSchema?.properties, obrigatorios: t.inputSchema?.required })),
        avisos: estado.avisos || [],
      });
    }

    // Contatos da atendente
    if (rota === "contatos" && req.method === "GET") {
      const de = url.searchParams.get("de") || diaBR(), ate = url.searchParams.get("ate") || de;
      return json((await lerContatos(casa)).filter((x) => x.dia >= de && x.dia <= ate));
    }
    if (rota === "contatos" && req.method === "POST") return json({ ok: true, contato: await salvarContato(await req.json(), casa) });
    if (rota === "contatos" && req.method === "DELETE") { await apagarContato(url.searchParams.get("id"), casa); return json({ ok: true }); }

    // Carteira editável
    if (rota === "carteira" && req.method === "GET") return json(await lerCarteira(casa));
    if (rota === "carteira" && req.method === "PUT") {
      const lista = await req.json();
      if (!Array.isArray(lista) || !lista.length || lista.length > 50) return json({ erro: "lista inválida" }, 400);
      return json({ ok: true, carteira: await salvarCarteira(lista, casa) });
    }
    // Top 20 automático (não salva: o painel mostra e a pessoa decide)
    if (rota === "top20" && req.method === "GET") {
      return json(await gerarTop20(ctxDa(casa), Math.min(50, Number(url.searchParams.get("n")) || 20)));
    }
    // Busca um jogador pelo id completo (para adicionar na carteira)
    if (rota === "jogador" && req.method === "GET") {
      const id = (url.searchParams.get("id") || "").trim().toLowerCase();
      if (!/^[0-9a-f-]{36}$/.test(id)) return json({ erro: "Cole o id completo do jogador (36 caracteres, do painel Quantum)" }, 400);
      const p = (await chamarLivre("perfil_jogador", { jogadorId: id }, ctxDa(casa)))?.dados;
      if (!p?.id) return json({ erro: `Jogador não encontrado na ${casaDe(casa).nome}` }, 404);
      return json({
        uuid: p.id, nome: p.name, lembrar: true,
        base: {
          depositado: p.deposits?.total || 0, depositos: p.deposits?.count || 0,
          sacado: p.withdrawals?.total || 0, saques: p.withdrawals?.count || 0,
          ultimoDeposito: p.deposits?.lastAt || null,
        },
      });
    }

    // Chamada livre a uma ferramenta de leitura do Quantum Core (só com senha)
    if (rota === "qc" && req.method === "POST") {
      const { ferramenta, args } = await req.json();
      if (!/^[a-z_]+$/.test(ferramenta || "")) return json({ erro: "ferramenta inválida" }, 400);
      return json(await chamarLivre(ferramenta, args || {}, ctxDa(casa)));
    }

    return json({ erro: "rota não encontrada" }, 404);
  } catch (e) {
    return json({ erro: String(e.message || e), semAcesso: semAcesso(e.message) }, semAcesso(e.message) ? 403 : 500);
  }
};

export const config = { path: "/api/*" };
