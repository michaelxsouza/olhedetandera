
// ================= Créditos de R$ 320 (acompanhamento de 7 dias) =================
let creditosDados = null, crFiltro = "todas";
async function carregarCreditos() {
  if (!creditosDados) $("#creditos").innerHTML = `<div class="skel-wrap skel-grade"><i class="skel skel-kpi"></i><i class="skel skel-kpi"></i><i class="skel skel-kpi"></i><i class="skel skel-kpi"></i></div>`;
  try { creditosDados = await api("creditos"); renderCreditos(); }
  catch (e) { $("#creditos").innerHTML = `<div class="vazio">${esc(e.message)}</div>`; }
  clearTimeout(carregarCreditos.t);
  carregarCreditos.t = setTimeout(() => { if (abaAtual === "creditos" && !document.hidden) carregarCreditos(); }, 60e3);
}
const dataHora = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const sinal = (v) => (v > 0.004 ? "pos" : v < -0.004 ? "neg" : "");
const vezes = (n) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "×";

function renderCreditos() {
  const d = creditosDados, agora = Date.now();
  const casas = d.casas.filter((c) => crFiltro === "todas" || c.slug === crFiltro);
  $("#cr-filtros").innerHTML = [["todas", "Todas as casas"], ...d.casas.map((c) => [c.slug, c.nome])]
    .map(([k, t]) => `<button class="${crFiltro === k ? "ativo" : ""}" data-crf="${k}">${esc(t)}</button>`).join("");
  $$("[data-crf]").forEach((b) => (b.onclick = () => { crFiltro = b.dataset.crf; renderCreditos(); }));

  const todos = casas.flatMap((c) => c.jogadores.map((j) => ({ ...j, casa: c })));
  const cred = todos.filter((j) => j.ciclo);
  const sem = todos.filter((j) => !j.ciclo);
  const soma = (f) => cred.reduce((s, j) => s + (f(j.ciclo) || 0), 0);
  const creditado = soma((c) => c.creditado);
  const depDepois = soma((c) => c.depDepois), depAntes = soma((c) => c.depAntes);
  const saques = soma((c) => c.saques);
  const usaram = cred.filter((j) => j.ciclo.apostas > 0 || (!j.ciclo.contagemCompleta && Math.abs(j.ciclo.resultadoSaldo || 0) > 0.004));
  const depositaram = cred.filter((j) => j.ciclo.nDepDepois > 0);
  const comRes = cred.filter((j) => j.ciclo.resultadoJogo != null);
  const ganharam = comRes.filter((j) => j.ciclo.resultadoJogo > 0.004);
  const perderam = comRes.filter((j) => j.ciclo.resultadoJogo < -0.004);
  const resJog = comRes.reduce((s, j) => s + j.ciclo.resultadoJogo, 0);
  const retorno = creditado ? depDepois / creditado : 0;
  // ritmo: depósitos por dia de cada jogador depois do crédito x média por dia dos 7 dias antes (média do grupo)
  const diasDe = (c) => Math.max(1 / 24, Math.min(d.dias, (Math.min(agora, new Date(c.fim)) - new Date(c.creditoEm)) / 864e5));
  const ritmoDepois = cred.length ? cred.reduce((s, j) => s + (j.ciclo.depDepois || 0) / diasDe(j.ciclo), 0) / cred.length : 0;
  const ritmoAntes = cred.length ? depAntes / d.dias / cred.length : 0;
  const rodada = casas.map((c) => c.rodadaEm).filter(Boolean).sort()[0];
  const abertos = cred.filter((j) => !j.ciclo.encerrado && new Date(j.ciclo.fim) > agora).length;

  const kpi = (titulo, valor, sub = "", cls = "") => `<div class="cr-kpi ${cls}"><span>${titulo}</span><b>${valor}</b>${sub ? `<em>${sub}</em>` : ""}</div>`;

  $("#creditos").innerHTML = `
    <section class="cr-cab">
      <div>
        <small>${rodada ? `Atualizado às ${hora(rodada)} · atualiza sozinho a cada 3 minutos` : "Primeira leitura em andamento"}</small>
        <h2>Crédito de ${brl2(d.valor)} · acompanhamento de ${d.dias} dias</h2>
        <p>Jogadores da carteira do Olho que receberam o crédito: o que fizeram depois dele.</p>
      </div>
      <span class="pill ${abertos ? "ok" : "sem"}">${abertos ? "<i></i>" : ""}${abertos} em acompanhamento</span>
    </section>

    <div class="cr-grade">
      ${kpi("Creditados", `${cred.length} de ${todos.length}`, `${brl2(creditado)} creditados`)}
      ${kpi("Usaram o crédito", `${usaram.length} de ${cred.length}`, "apostaram depois de receber")}
      ${kpi("Depositaram depois", `${depositaram.length} de ${cred.length}`, `${brl2(depDepois)} em depósitos`, depositaram.length ? "verde" : "")}
      ${kpi("Retorno", creditado ? vezes(retorno) : "—", "depósitos depois ÷ crédito", retorno >= 1 ? "verde" : "")}
      ${kpi("Ritmo de depósito", `${brl(ritmoDepois)}/dia`, `por jogador · antes: ${brl(ritmoAntes)}/dia ${delta(ritmoDepois, ritmoAntes)}`)}
      ${kpi("Ganharam no jogo", `${ganharam.length}`, `${perderam.length} perderam · ${cred.length - ganharam.length - perderam.length} empatados ou sem jogar`)}
      ${kpi("Resultado dos jogadores", brl2(resJog), resJog > 0 ? "jogadores na frente (casa perdendo)" : resJog < 0 ? "jogadores atrás (casa ganhando)" : "sem resultado ainda", resJog > 0.004 ? "neg" : resJog < -0.004 ? "verde" : "")}
      ${kpi("Saques depois", brl2(saques), `${cred.reduce((s, j) => s + (j.ciclo.nSaques || 0), 0)} pedidos válidos`)}
    </div>

    <div class="tab-cab"><h3>Jogadores creditados</h3><small>${cred.length} jogadores · ordenados pelo resultado no jogo</small></div>
    ${cred.length ? `<div class="cr-tabela">
      <div class="cr-linha cr-titulos"><span>Jogador</span><span>Crédito</span><span>Usou?</span><span>Resultado no jogo</span><span>Depósitos depois</span><span>Saques</span><span>Saldo agora</span></div>
      ${cred.sort((a, b) => (b.ciclo.resultadoJogo ?? 0) - (a.ciclo.resultadoJogo ?? 0)).map((j) => linhaCredito(j, d, agora)).join("")}
    </div>` : `<div class="vazio">Nenhum jogador da carteira com crédito de ${brl2(d.valor)} nos últimos ${d.dias} dias${rodada ? "" : " — a primeira leitura ainda está rodando, volte em alguns minutos"}.</div>`}

    ${sem.length ? `<details class="cr-sem"><summary>${sem.length} da carteira sem crédito de ${brl2(d.valor)} no período</summary>
      <p>${sem.map((j) => `<span>${esc(j.nome)} <i>${esc(j.casa.nome)}</i></span>`).join("")}</p></details>` : ""}

    <h4 class="secao">Regra da análise</h4>
    ${regraCreditos(d, { cred, todos, creditado, depDepois, retorno, usaram, depositaram, ganharam, perderam, resJog, saques })}
    ${casas.some((c) => c.erros?.length) ? `<p class="fin-nota">Avisos da última leitura: ${casas.flatMap((c) => c.erros.map((e) => `${esc(c.nome)} — ${esc(e)}`)).join(" · ")}</p>` : ""}`;
}

function linhaCredito(j, d, agora) {
  const c = j.ciclo;
  const fim = new Date(c.fim), ini = new Date(c.creditoEm);
  const dia = Math.min(d.dias, Math.floor((Math.min(agora, fim) - ini) / 864e5) + 1);
  const aberto = !c.encerrado && fim > agora;
  const res = c.resultadoJogo;
  const resTxt = res == null ? "—" : res > 0.004 ? `Ganhou ${brl2(res)}` : res < -0.004 ? `Perdeu ${brl2(-res)}` : "R$ 0,00";
  const comp = c.nDepAntes || c.depAntes ? `antes: ${brl(c.depAntes)} (${c.nDepAntes})` : "antes: nada";
  const usou = c.apostas > 0
    ? `<b class="pos">Sim</b><small>${c.apostas} apostas · ${brl(c.apostado)}</small><small>1ª às ${hora(c.primeiraApostaEm)}</small>`
    : `<b>Não</b><small>${c.ultimoAcesso ? `último acesso ${dataHora(c.ultimoAcesso)}` : "sem apostas depois"}</small>`;
  return `<div class="cr-linha" style="--c:${j.casa.cor}">
    <span class="cr-nome"><b>${esc(j.nome)}</b><small><i class="tc-dot on" style="background:${j.casa.cor}"></i>${esc(j.casa.nome)}${c.creditos > 1 ? ` · ${c.creditos} créditos` : ""}</small></span>
    <span data-r="Crédito"><b>${dataHora(c.creditoEm)}</b><small class="${aberto ? "" : "fim"}">${aberto ? `dia ${dia} de ${d.dias}` : "encerrado"}</small></span>
    <span data-r="Usou?">${usou}</span>
    <span data-r="Resultado no jogo"><b class="${sinal(res) === "pos" ? "neg" : sinal(res) === "neg" ? "pos" : ""}">${resTxt}</b><small>${c.contagemCompleta ? "pelas apostas" : "pelo saldo"}</small></span>
    <span data-r="Depósitos depois"><b class="${c.depDepois ? "pos" : ""}">${brl2(c.depDepois || 0)}</b><small>${c.nDepDepois || 0} dep. · ${comp}</small></span>
    <span data-r="Saques"><b>${brl2(c.saques || 0)}</b><small>${c.saquesPendentes ? `${brl(c.saquesPendentes)} pendente` : `${c.nSaques || 0} pedidos`}</small></span>
    <span data-r="Saldo agora"><b>${c.saldoAtual != null ? brl2(c.saldoAtual) : "—"}</b><small>${c.saldoEm ? `às ${hora(c.saldoEm)}` : ""}</small></span>
  </div>`;
}

function regraCreditos(d, r) {
  const linhas = [
    ["Ciclo", `Começa no minuto em que o crédito de ${brl2(d.valor)} entra na conta e dura ${d.dias} dias. Exemplo: crédito em 14/12 13:08 → acompanhamento até 21/12 13:08. Um segundo crédito dentro do mesmo ciclo soma no ciclo, não abre outro.`],
    ["Grupo", `Jogadores da carteira do Olho na Jogou Ganhou, BT Games e Premia e Ganha. Quem está na carteira e não recebeu o crédito aparece no fim da lista, sem entrar nas contas.`],
    ["Creditados", `Quantos do grupo receberam o crédito (no extrato do Quantum: "ajuste de crédito" de exatamente ${brl2(d.valor)}) e quanto isso somou. A tela mostra <b>${r.cred.length} de ${r.todos.length} · ${brl2(r.creditado)}</b>.`],
    ["Usaram o crédito", `Creditados que fizeram pelo menos uma aposta depois de receber. A tela mostra <b>${r.usaram.length}</b>.`],
    ["Depósitos depois", `Soma dos depósitos confirmados do grupo dentro do ciclo. A tela mostra <b>${brl2(r.depDepois)}</b>. Depositaram: <b>${r.depositaram.length} de ${r.cred.length}</b>.`],
    ["Retorno", `Depósitos depois ÷ valor creditado. Conferi a conta: ${brl2(r.depDepois)} ÷ ${brl2(r.creditado)} = <b>${r.creditado ? vezes(r.retorno) : "—"}</b>.`],
    ["Ritmo de depósito", `Depósitos por dia de cada jogador depois do crédito, comparado com a média por dia dos ${d.dias} dias antes do crédito. Serve para comparar de forma justa enquanto o ciclo ainda não fechou.`],
    ["Resultado no jogo", `Quanto o jogador ganhou ou perdeu jogando depois do crédito: prêmios − valor apostado. Positivo = o jogador ganhou (a casa perdeu). Quando o Olho não consegue ler todas as apostas, usa a conta do saldo: saldo agora − saldo logo após o crédito − depósitos depois + saques depois. Nos testes as duas contas deram o mesmo valor. Soma do grupo: <b>${brl2(r.resJog)}</b> (${r.ganharam.length} ganharam, ${r.perderam.length} perderam).`],
    ["Saques", `Saques pedidos depois do crédito, pagos ou pendentes. Recusados, cancelados e expirados não entram. A tela mostra <b>${brl2(r.saques)}</b>.`],
    ["Eventos que contam", `Crédito de ${brl2(d.valor)}, apostas e prêmios do cassino, depósito confirmado e saque pedido.`],
  ];
  return `<details class="regra" open>
    <summary><span>Regra</span> análise do ciclo de ${d.dias} dias</summary>
    <dl>${linhas.map(([k, t]) => `<div><dt>${k}</dt><dd>${t}</dd></div>`).join("")}</dl>
    <p class="rg-fonte">Fonte: extrato de cada jogador no Quantum Core, lido em rodízio a cada 3 minutos. Ao fim dos ${d.dias} dias os números do jogador ficam congelados.</p>
  </details>`;
}
