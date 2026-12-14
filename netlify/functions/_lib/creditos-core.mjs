// Créditos de R$ 320: acompanha, por 7 dias, os jogadores da carteira que receberam o crédito manual
// (no extrato do Quantum aparece como "adjustment_credit").
// Sem dependências: recebe q(ferramenta, args) para poder rodar no Netlify ou em teste.

export const VALOR_CREDITO = 320;
export const DIAS_CICLO = 7;
const DIA = 864e5;
const MAX_PAGINAS = 12;          // páginas de 25 movimentos lidas por visita
const INVALIDO = /refused|failed|cancel|expired|refunded|recus|cancel|expir|estorn/i;

const diaBR = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const itens = (r) => r?.dados?.itens || r?.dados?.items || r?.dados?.rows || [];
const ms = (iso) => new Date(iso).getTime();
const r2 = (n) => Math.round(n * 100) / 100;

async function todasPaginas(q, args, max = 6) {
  const out = [];
  for (let pagina = 0; pagina < max; pagina++) {
    const r = await q("extrato_jogador", { ...args, pagina });
    out.push(...itens(r));
    if (!r?.dados?.hasMore) return { lista: out, completo: true };
  }
  return { lista: out, completo: false };
}

// reg = o que já sabemos do jogador (ou {}); devolve o registro atualizado
export async function processarJogador(q, jogador, reg = {}, agora = Date.now()) {
  reg = { ...reg, nome: jogador.nome, uuid: jogador.uuid };

  // 1) movimentos novos desde a última visita (do mais novo para o mais antigo)
  const desde = reg.cursorEm ? ms(reg.cursorEm) : agora - DIA;
  const novos = [];
  let alcancou = false;
  for (let pagina = 0; pagina < MAX_PAGINAS && !alcancou; pagina++) {
    const r = await q("extrato_jogador", {
      jogadorId: jogador.uuid, tipo: "movimentacoes", de: diaBR(desde), ate: diaBR(agora), pagina,
    });
    const lote = itens(r);
    for (const m of lote) {
      if (reg.cursorId && String(m.id) === String(reg.cursorId)) { alcancou = true; break; }
      if (ms(m.at) < desde) { alcancou = true; break; }
      novos.push(m);
    }
    if (!r?.dados?.hasMore) alcancou = true;
  }
  const leuTudo = alcancou;
  if (novos.length) { reg.cursorEm = novos[0].at; reg.cursorId = String(novos[0].id); }

  // 2) aplica do mais antigo para o mais novo
  let c = reg.ciclo || null;
  const cicloVinhaDeAntes = !!c;
  for (const m of novos.slice().reverse()) {
    const t = ms(m.at);
    if (m.title === "adjustment_credit" && Math.abs((m.amount || 0) - VALOR_CREDITO) < 0.01) {
      if (c && t < ms(c.fim)) {               // segundo crédito dentro do mesmo ciclo
        c.creditos += 1; c.creditado = r2(c.creditado + m.amount);
        c.saldoPos = r2(c.saldoPos + m.amount);
      } else {                                // começa um ciclo novo
        if (c) reg.anteriores = [c, ...(reg.anteriores || [])].slice(0, 5);
        c = {
          creditoEm: m.at, fim: new Date(t + DIAS_CICLO * DIA).toISOString(), creditoId: String(m.id),
          creditos: 1, creditado: m.amount, saldoPos: m.result ?? null,
          apostas: 0, apostado: 0, ganhos: 0, primeiraApostaEm: null, contagemCompleta: true,
        };
      }
      continue;
    }
    if (!c || t <= ms(c.creditoEm) || t >= ms(c.fim)) continue;
    if (m.title === "bet") { c.apostas += 1; c.apostado = r2(c.apostado - (m.amount || 0)); c.primeiraApostaEm ||= m.at; }
    else if (m.title === "win") c.ganhos = r2(c.ganhos + (m.amount || 0));
    else if (m.title === "refund" || m.title === "rollback") c.apostado = r2(c.apostado - (m.amount || 0));
  }
  // se ficou um buraco entre a última visita e o que foi lido agora, as apostas do buraco não foram somadas:
  // aí o resultado passa a vir pela conta do saldo (que não depende de ler aposta por aposta)
  if (c && cicloVinhaDeAntes && !leuTudo && agora < ms(c.fim)) c.contagemCompleta = false;
  reg.ciclo = c;
  reg.visitadoEm = new Date(agora).toISOString();
  if (!c) return reg;

  // 3) depósitos (7 dias antes x depois) e saques depois do crédito
  const ini = ms(c.creditoEm), fim = ms(c.fim), antesIni = ini - DIAS_CICLO * DIA;
  if (c.encerrado && c.atualizadoEm && ms(c.atualizadoEm) >= fim) return reg; // ciclo fechado: números congelados
  const ateDia = diaBR(Math.min(agora, fim));
  const dep = await todasPaginas(q, { jogadorId: jogador.uuid, tipo: "depositos", de: diaBR(antesIni), ate: ateDia });
  const pagos = dep.lista.filter((d) => String(d.status || "").toLowerCase() === "paid");
  const antes = pagos.filter((d) => ms(d.at) >= antesIni && ms(d.at) < ini);
  const depois = pagos.filter((d) => ms(d.at) >= ini && ms(d.at) < fim);
  c.depAntes = r2(antes.reduce((s, d) => s + (d.amount || 0), 0)); c.nDepAntes = antes.length;
  c.depDepois = r2(depois.reduce((s, d) => s + (d.amount || 0), 0)); c.nDepDepois = depois.length;
  c.primeiroDepDepoisEm = depois.length ? depois.map((d) => d.at).sort()[0] : null;

  const saq = await todasPaginas(q, { jogadorId: jogador.uuid, tipo: "saques", de: diaBR(ini), ate: ateDia });
  const validos = saq.lista.filter((s) => ms(s.at) >= ini && ms(s.at) < fim && !INVALIDO.test(String(s.status || "")));
  c.saques = r2(validos.reduce((s, x) => s + (x.amount || 0), 0)); c.nSaques = validos.length;
  c.saquesPagos = r2(validos.filter((s) => String(s.status).toLowerCase() === "paid").reduce((s, x) => s + (x.amount || 0), 0));
  c.saquesPendentes = r2(c.saques - c.saquesPagos);

  // 4) saldo atual e resultado no jogo (só enquanto o ciclo está aberto)
  if (agora < fim) {
    const f = await q("ficha_jogador", { jogadorId: jogador.uuid });
    const real = f?.dados?.saldo?.real;
    if (typeof real === "number") {
      c.saldoAtual = real; c.saldoEm = new Date(agora).toISOString();
      c.ultimoAcesso = f?.dados?.ultimoAcesso || null;
    }
  } else c.encerrado = true;

  // resultado do jogador no jogo depois do crédito (positivo = o jogador ganhou)
  c.resultadoApostas = r2(c.ganhos - c.apostado);
  c.resultadoSaldo = c.saldoPos != null && c.saldoAtual != null
    ? r2(c.saldoAtual - c.saldoPos - c.depDepois + c.saques) : null;
  c.resultadoJogo = c.contagemCompleta ? c.resultadoApostas : c.resultadoSaldo;
  c.atualizadoEm = new Date(agora).toISOString();
  return reg;
}
