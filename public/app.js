// Olho de Tandera — painel
import { I, pintarIcones } from "./icones.js";
pintarIcones();
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const brl = (v) => v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 });
const hora = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const diaHora = (iso) => {
  const d = new Date(iso), hoje = new Date();
  const ontem = new Date(Date.now() - 864e5);
  if (d.toDateString() === hoje.toDateString()) return `hoje ${hora(iso)}`;
  if (d.toDateString() === ontem.toDateString()) return `ontem ${hora(iso)}`;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + hora(iso);
};
const ha = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60e3);
  if (m < 1) return "agora"; if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60); if (h < 24) return `há ${h}h`;
  return `há ${Math.round(h / 24)}d`;
};
const LIMITE_SAQUE = 5000;
const precisaAprovacao = (p) => (p.valor ?? 0) >= LIMITE_SAQUE || !!p.motivo;
const ehHoje = (iso) => iso && new Date(iso).toDateString() === new Date().toDateString();
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

let senha = localStorage.getItem("tandera-senha") || "";
let dados = null;
let busca = "";            // texto da busca da Carteira (já normalizado)
let mudados = new Set();   // jogadores que mudaram na última atualização
let filtro = "todos";
let vapid = null;
let vistosLinha = Number(localStorage.getItem("tandera-vistos") || 0);

// casa escolhida (cada casa tem carteira, eventos, contatos e financeiro próprios)
let casaAtual = localStorage.getItem("tandera-casa") || "jogouganhou";
let casasInfo = [];
const SEM_CASA = /^(casas|config|inscrever|teste)/;
async function api(rota, opts = {}) {
  const caminho = SEM_CASA.test(rota) ? rota : `${rota}${rota.includes("?") ? "&" : "?"}casa=${casaAtual}`;
  const r = await fetch(`/api/${caminho}`, { ...opts, headers: { "Content-Type": "application/json", "x-senha": senha, ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { sair(); throw new Error("Senha incorreta"); }
  if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
  return j;
}

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500);
}

// ---------- login ----------
function mostrarLogin(erro = "") {
  $("#app").hidden = true; $("#login").hidden = false; $("#login").classList.remove("saindo"); $("#login-erro").textContent = erro;
  window.dispatchEvent(new Event("tandera:login-aberto"));
  setTimeout(() => $("#senha").focus(), 50);
}
function sair() { localStorage.removeItem("tandera-senha"); senha = ""; mostrarLogin(); }
const olho = (estado) => window.dispatchEvent(new CustomEvent("tandera:olho", { detail: estado }));
$("#form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  senha = $("#senha").value.trim();
  $("#btn-entrar").disabled = true; olho("carregando");
  try {
    await api("estado");
    localStorage.setItem("tandera-senha", senha);
    olho("ok");
    await new Promise((r) => setTimeout(r, 650));
    iniciarApp();
  } catch (err) { olho("erro"); mostrarLogin(err.message); }
  $("#btn-entrar").disabled = false;
});
$("#btn-sair").onclick = sair;

// ---------- montagem ----------
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// o que conta como "mudou": entrou/saiu, mesa, depósito, saque, pendente, fichas
const assinatura = (j) => { const x = jogadorVivo(j); return [x.online, x.naMesa, x.depHoje, x.pend.length, x.ultDep?.data, x.ultSaq?.data, x.fichas[0]?.data].join("|"); };

function jogadorVivo(j) {
  const v = j.ao_vivo;
  const ultDep = v?.depositos?.[0] || (j.base.ultimoDeposito ? { data: j.base.ultimoDeposito, valor: null } : null);
  const ultSaq = v?.saques?.[0] || null;
  const pend = v?.pendentes || [];
  const fichasHoje = (v?.fichas || []).filter((f) => ehHoje(f.data));
  const reativar = ultDep?.data ? Date.now() - new Date(ultDep.data) > 72 * 3600e3 : false;
  const depHoje = (v?.depositos || []).filter((d) => ehHoje(d.data)).reduce((s, d) => s + (d.valor || 0), 0);
  const naMesa = !!v?.online && /crystal roulette/i.test(v?.jogoAtual || "");
  return { v, naMesa, online: !!v?.online, ultDep, ultSaq, pend, fichas: v?.fichas || [], fichasHoje, reativar, depHoje };
}

const PERIODOS = [
  ["manha", "Manhã", "6h às 11h59"],
  ["tarde", "Tarde", "12h às 17h59"],
  ["noite", "Noite", "18h às 5h59"],
];

function renderCarteira() {
  const lista = dados.carteira.map((j) => ({ j, x: jogadorVivo(j) }));
  // resumo
  $("#k-online").textContent = lista.filter((o) => o.x.online).length;
  $("#k-dep").textContent = curtoBRL(lista.reduce((s, o) => s + o.x.depHoje, 0));
  $("#k-pend").textContent = lista.reduce((s, o) => s + o.x.pend.length, 0);
  $("#k-mesa").textContent = lista.filter((o) => o.x.naMesa).length;
  renderAprovacoes(lista);

  const passaFiltro = (o) => filtro === "todos" || (filtro === "online" && o.x.online) || (filtro === "mesa" && o.x.naMesa) ||
    (filtro === "pendente" && o.x.pend.length) || (filtro === "reativar" && o.x.reativar) ||
    (filtro === "semcontato" && !dados.contatosHoje?.[o.j.id]);
  const passa = (o) => passaFiltro(o) && (!busca || norm(o.j.nome).includes(busca) || String(o.j.uuid || o.j.id).toLowerCase().includes(busca));

  const emLista = vistaLista();
  $("#lista").classList.toggle("modo-lista", emLista);
  let html = "";
  for (const [p, titulo, faixa] of PERIODOS) {
    const doPeriodo = lista.filter((o) => o.j.periodo === p && passa(o))
      .sort((a, b) => (emLista && ordem.campo ? compararOrdem(a, b) : 0) || (b.x.naMesa - a.x.naMesa) || (b.x.online - a.x.online) || (b.x.pend.length - a.x.pend.length) || parseInt(a.j.mandar) - parseInt(b.j.mandar));
    if (!doPeriodo.length) continue;
    html += `<div class="grupo ${p}"><h2>${I[p]}${titulo}</h2><small>${faixa} · ${doPeriodo.length}</small></div>`;
    html += emLista ? `<div class="tab-jog">${titulosLista()}${doPeriodo.map(linhaJog).join("")}</div>` : doPeriodo.map(card).join("");
  }
  $("#lista").innerHTML = html || (dados.semAcesso && !dados.carteira.length
    ? `<div class="vazio">${I.chave}<br><b>Sem acesso a esta casa ainda.</b><br>Assim que o token for cadastrado, o vigia monta sozinho o top 20 da ${esc(casaInfo().nome)}.</div>`
    : `<div class="vazio"><img src="/icon.svg" alt="">${busca ? `Nenhum jogador encontrado para “${esc($("#busca").value.trim())}”.` : "Ninguém neste filtro agora."}</div>`);
}

// 🚨 faixa fixa com saques que precisam de aprovação (some ao tocar em "Ok, vi")
let aprovAberta = false;
function renderAprovacoes(lista) {
  const vistos = new Set(JSON.parse(localStorage.getItem("tandera-aprov-vistos") || "[]"));
  const itens = lista.flatMap(({ j, x }) => x.pend.filter(precisaAprovacao).map((p) => ({ j, p }))).filter(({ p }) => !vistos.has(p.id));
  const el = $("#aprovacoes");
  el.hidden = !itens.length;
  if (!itens.length) return;
  const total = itens.reduce((s, { p }) => s + (p.valor || 0), 0);
  const visiveis = aprovAberta ? itens : [];
  el.innerHTML = `
    <button class="aprov-resumo" data-abrir-aprov>
      <span class="aprov-ic">${I.aprovacao}</span>
      <span class="aprov-txt"><b>${itens.length} saque${itens.length > 1 ? "s" : ""} aguardando aprovação</b><small>${esc(casaInfo().nome)} · ${brl(total)} no total</small></span>
      <span class="aprov-ver">${aprovAberta ? "Ocultar" : "Ver"}${I.abaixo}</span>
    </button>
    ${visiveis.map(({ j, p }) => `<div class="aprov-item">
      <div><b>${esc(j.nome.split(" ")[0])} · ${brl(p.valor)}</b>
      <small>${p.motivo ? esc(p.motivo) : "Acima do limite da casa"}${p.data ? " · " + ha(p.data) : ""} · #${j.rank}</small></div>
      <button data-visto="${esc(p.id)}">Ok, vi</button></div>`).join("")}`;
  el.classList.toggle("aberta", aprovAberta);
  el.querySelector("[data-abrir-aprov]").onclick = () => { aprovAberta = !aprovAberta; renderAprovacoes(lista); };
  el.querySelectorAll("[data-visto]").forEach((b) => (b.onclick = () => {
    vistos.add(b.dataset.visto);
    localStorage.setItem("tandera-aprov-vistos", JSON.stringify([...vistos].slice(-200)));
    renderAprovacoes(lista);
  }));
}

// 💬 WhatsApp com mensagem pronta
const MSG_PADRAO = "{saudacao}, {nome}! Tudo bem? 😊 Aqui é da {casa}. Passando pra saber como você está e lembrar que estou por aqui pra qualquer coisa!";
function linkWhats(j) {
  const h = new Date().getHours();
  const saudacao = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  const msg = (localStorage.getItem("tandera-msg") || MSG_PADRAO)
    .replaceAll("{saudacao}", saudacao).replaceAll("{nome}", j.nome.split(" ")[0])
    .replaceAll("{casa}", casaInfo().nome).replaceAll("Jogou Ganhou", casaInfo().nome);
  let tel = String(j.telefone || "").replace(/\D/g, "");
  if (tel && tel.length <= 11) tel = "55" + tel;
  return `https://wa.me/${tel}?text=${encodeURIComponent(msg)}`;
}

const iniciais = (n) => n.split(" ").filter(Boolean).filter((_, i, a) => i === 0 || i === a.length - 1).map((p) => p[0]).join("").toUpperCase();
const curtoBRL = (v) => v >= 1000 ? `R$ ${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : brl(v);

// mostra só os números que existem (sem caixas com "—")
function statsHTML(x, v) {
  const cel = [];
  if (x.ultDep?.valor != null || x.ultDep?.data) cel.push(x.ultDep?.valor != null
    ? `<div><span>${I.deposito}Depósito</span><b>${brl(x.ultDep.valor)}</b><em>${x.ultDep.data ? diaHora(x.ultDep.data) : "&nbsp;"}</em></div>`
    : `<div><span>${I.deposito}Depósito</span><b>${diaHora(x.ultDep.data)}</b><em>último registrado</em></div>`);
  if (x.ultSaq) cel.push(`<div><span>${I.saque}Saque</span><b>${brl(x.ultSaq.valor)}</b><em>${x.ultSaq.data ? diaHora(x.ultSaq.data) : "&nbsp;"}</em></div>`);
  if (x.online && v?.saldo != null) cel.push(`<div><span>${I.carteiraDin}Saldo</span><b>${brl(v.saldo)}</b><em>agora</em></div>`);
  return cel.length ? `<div class="stats">${cel.join("")}</div>` : "";
}

function card({ j, x }) {
  const v = x.v;
  let estado, classeEstado = "off";
  if (x.online) { classeEstado = x.naMesa ? "mesa" : "on"; estado = v?.jogoAtual ? esc(v.jogoAtual) : "Online agora"; }
  else if (v?.vistoEm) estado = `Visto ${ha(v.vistoEm)}`;
  else estado = v ? "Offline" : "Aguardando leitura";

  const alertas = [];
  for (const p of x.pend) {
    const parado = p.data && (Date.now() - new Date(p.data)) / 3600e3 >= 2;
    const quando = p.data ? ` · ${parado ? `<b class="parado">${I.parado}parado ${ha(p.data).replace("há ", "há ")}</b>` : ha(p.data)}` : "";
    alertas.push(precisaAprovacao(p)
      ? `<div class="alerta-card aprov">${I.aprovacao}<span><b>Saque ${brl(p.valor)}</b> · precisa de aprovação${quando}</span></div>`
      : `<div class="alerta-card pend ${parado ? "parado" : ""}">${parado ? I.parado : I.pendente}<span><b>Saque pendente ${brl(p.valor)}</b>${quando}</span></div>`);
  }
  // 🛡️ risco (alertas abertos no Quantum Core + sinais como caça-bônus)
  const rk = v?.risco, sinais = v?.sinais || [];
  let riscoTag = "";
  if ((rk && (rk.alto || rk.medio)) || sinais.length) {
    const nivel = rk?.alto || sinais.length ? "alto" : "medio";
    const partes = [];
    if (rk?.alto) partes.push(`${rk.alto} alto${rk.alto > 1 ? "s" : ""}`);
    if (rk?.medio) partes.push(`${rk.medio} médio${rk.medio > 1 ? "s" : ""}`);
    const listaRisco = `<ul>${(rk?.titulos || []).map((t) => `<li>${esc(t)}</li>`).join("") || "<li>Sinal marcado na classificação do Quantum Core</li>"}</ul>`;
    // alerta de fundo (todo mundo tem): etiqueta discreta que abre a lista
    if (!sinais.length && !riscoRecente(j.id)) riscoTag = `<details class="tag-risco ${nivel}"><summary class="tag ${nivel === "alto" ? "reat" : ""}">${I.risco}Risco · ${partes.join(", ")}${I.abaixo}</summary>${listaRisco}</details>`;
    else alertas.push(`<details class="risco-card ${nivel}">
      <summary>${I.risco}<span><b>${sinais.length ? esc(sinais.join(" · ")) : "Alertas de risco"}</b>${partes.length ? ` · ${partes.join(", ")}` : ""}</span>${I.abaixo}</summary>
      <ul>${(rk?.titulos || []).map((t) => `<li>${esc(t)}</li>`).join("") || "<li>Sinal marcado na classificação do Quantum Core</li>"}</ul>
      <small>Confira no painel do Quantum Core antes de oferecer bônus.</small>
    </details>`);
  }
  if (x.naMesa) alertas.push(`<div class="alerta-card mesa">${I.mesa}<span><b>Na Crystal</b> · ${esc(v.jogoAtual)}</span></div>`);

  const tags = [`<span class="tag">${I.lembrete}Chamar às ${j.mandar}</span>`];
  if (x.fichas[0]) tags.push(`<span class="tag ouro">${I.fichas}${esc(x.fichas[0].nome)}${x.fichas[0].valor ? " " + brl(x.fichas[0].valor) : ""}${x.fichas[0].data ? " · " + diaHora(x.fichas[0].data) : ""}</span>`);
  if (x.reativar) tags.push(`<span class="tag reat">${I.reativar}+72h sem depósito</span>`);
  if (v?.estagio && v.estagio !== "ativo" && v.estagio !== "novo") tags.push(`<span class="tag reat">${I.lembrete}${esc(v.estagio)}</span>`);
  if (j.nota) tags.push(`<span class="tag nota">${I.info}${esc(j.nota)}</span>`);
  if (riscoTag) tags.push(riscoTag);

  return `<article class="card ${x.online ? "online" : ""} ${x.naMesa ? "mesa" : ""} ${x.pend.length ? "pend" : ""} ${mudados.has(j.id) ? "mudou" : ""}" data-id="${esc(j.id)}">
    <div class="cab">
      <div class="avatar ${classeEstado}"><span>${iniciais(j.nome)}</span><i>${j.rank}</i></div>
      <div class="nome"><b>${esc(j.nome)}</b><small class="${classeEstado}"><i class="ponto"></i>${estado}</small></div>
      <div class="total"><b>${curtoBRL(j.base.depositado)}</b><small>depositado</small></div>
    </div>
    ${alertas.join("")}
    ${statsHTML(x, v)}
    <div class="tags">${tags.join("")}</div>
    ${chipContato(dados.contatosHoje?.[j.id])}
    <div class="acoes">
      <a class="btn btn-zap" href="${linkWhats(j)}" target="_blank" rel="noopener">${I.whats}WhatsApp</a>
      <button class="btn" data-reg="${j.id}">${I.registrar}Registrar contato</button>
    </div>
  </article>`;
}

// ---------- Carteira em lista (computador) ----------
const vistaLista = () => localStorage.getItem("tandera-vista") === "lista" && matchMedia("(min-width: 1024px)").matches;
function linhaJog({ j, x }) {
  const v = x.v;
  let estado, cls = "off";
  if (x.online) { cls = x.naMesa ? "mesa" : "on"; estado = v?.jogoAtual ? esc(v.jogoAtual) : "Online agora"; }
  else if (v?.vistoEm) estado = `Visto ${ha(v.vistoEm)}`;
  else estado = v ? "Offline" : "Aguardando leitura";

  const al = [];
  for (const p of x.pend) {
    const aprov = precisaAprovacao(p);
    const parado = p.data && (Date.now() - new Date(p.data)) / 3600e3 >= 2;
    const t = `${aprov ? "Saque precisa de aprovação" : "Saque pendente"}${p.data ? " · " + ha(p.data) : ""}`;
    al.push(`<em class="${aprov || parado ? "red" : "amb"}" title="${t}">${aprov ? I.aprovacao : parado ? I.parado : I.pendente}${brl(p.valor)}</em>`);
  }
  const rk = v?.risco, sinais = v?.sinais || [];
  if ((rk && (rk.alto || rk.medio)) || sinais.length)
    al.push(`<em class="${rk?.alto || sinais.length ? "red" : "amb"}" title="${esc([...sinais, ...(rk?.titulos || [])].join(" · ") || "Alertas de risco")}">${I.risco}Risco</em>`);
  if (x.naMesa) al.push(`<em class="ouro">${I.mesa}Crystal</em>`);
  if (x.fichas[0]) al.push(`<em class="ouro" title="${esc(x.fichas[0].nome)}">${I.fichas}Fichas</em>`);
  if (x.reativar) al.push(`<em class="red" title="Mais de 72h sem depositar">${I.reativar}+72h</em>`);
  if (j.nota) al.push(`<em title="${esc(j.nota)}">${I.info}Nota</em>`);

  const c = dados.contatosHoje?.[j.id];
  const contato = c
    ? `<span class="tj-cont ${c.respondeu ? "ok" : c.falou ? "meio" : "nao"}" title="${esc(c.obs || "")}">${c.respondeu ? "Respondeu" : c.falou ? "Sem resposta" : "Não falou"}${c.depositou ? " · depositou" : ""}<small>${hora(c.em)}${c.atendente ? " · " + esc(c.atendente) : ""}</small></span>`
    : `<span class="tj-cont sem">Sem contato hoje</span>`;
  const dep = x.ultDep
    ? (x.ultDep.valor != null ? `<b>${brl(x.ultDep.valor)}</b><small>${x.ultDep.data ? diaHora(x.ultDep.data) : ""}</small>` : `<b>${diaHora(x.ultDep.data)}</b><small>sem valor</small>`)
    : `<b>—</b>`;

  return `<div class="tj-linha tj-jog ${cls} ${mudados.has(j.id) ? "mudou" : ""}" data-id="${esc(j.id)}">
    <span class="tj-nome"><span class="avatar mini ${cls}"><span>${iniciais(j.nome)}</span><i>${j.rank}</i></span><span><b>${esc(j.nome)}</b><small class="${cls}"><i class="ponto"></i>${estado}</small></span></span>
    <span class="tj-al">${al.join("") || `<small class="tj-vazio">—</small>`}</span>
    <span class="tj-num">${dep}</span>
    <span class="tj-num"><b>${curtoBRL(j.base.depositado)}</b>${x.online && v?.saldo != null ? `<small>saldo ${brl(v.saldo)}</small>` : ""}</span>
    <span class="tj-chamar">${esc(j.mandar)}</span>
    ${contato}
    <span class="tj-acoes"><a class="btn btn-zap btn-ic" href="${linkWhats(j)}" target="_blank" rel="noopener" title="WhatsApp" aria-label="WhatsApp">${I.whats}</a><button class="btn btn-ic" data-reg="${j.id}" title="Registrar contato" aria-label="Registrar contato">${I.registrar}</button></span>
  </div>`;
}
// ordenação da lista: clique no título (Último depósito, Total, Chamar)
let ordem = JSON.parse(localStorage.getItem("tandera-ordem") || "{}");
const CHAVE_ORDEM = {
  dep: (o) => (o.x.ultDep?.data ? new Date(o.x.ultDep.data).getTime() : 0),
  total: (o) => o.j.base?.depositado || 0,
  chamar: (o) => parseInt(o.j.mandar) || 0,
};
const compararOrdem = (a, b) => { const k = CHAVE_ORDEM[ordem.campo]; return k ? (k(a) - k(b)) * (ordem.dir === "asc" ? 1 : -1) : 0; };
function titulosLista() {
  const col = (campo, txt) => `<button type="button" class="tj-ord ${ordem.campo === campo ? "ativo " + ordem.dir : ""}" data-ordem="${campo}" title="Ordenar por ${txt.toLowerCase()}">${txt}${I.abaixo}</button>`;
  return `<div class="tj-linha tj-titulos"><span>Jogador</span><span>Alertas</span>${col("dep", "Último depósito")}${col("total", "Total")}${col("chamar", "Chamar")}<span>Contato hoje</span><span></span></div>`;
}
$("#lista").addEventListener("click", (e) => {
  const b = e.target.closest("[data-ordem]"); if (!b) return;
  const campo = b.dataset.ordem;
  // 1º clique: maior primeiro (no "Chamar", mais cedo primeiro) · 2º: inverte · 3º: volta ao padrão
  const primeiro = campo === "chamar" ? "asc" : "desc";
  if (ordem.campo !== campo) ordem = { campo, dir: primeiro };
  else if (ordem.dir === primeiro) ordem = { campo, dir: primeiro === "asc" ? "desc" : "asc" };
  else ordem = {};
  localStorage.setItem("tandera-ordem", JSON.stringify(ordem));
  renderCarteira();
});

const ICONE = { parado: "⏰", risco: "🛡️", aprovacao: "🚨", saldo: "🪫", reativar: "🔁", lembrete: "📲", resumo: "📊", mesa: "🎰", online: "🟢", deposito: "💰", pendente: "⏳", saque: "💸", fichas: "🟡" };
// avisos que pedem ação (contam no balão do Ao vivo); o resto é informativo
const IMPORTANTES = new Set(["aprovacao", "parado", "risco", "saldo"]);
const riscoRecente = (id) => (dados?.eventos || []).some((e) => e.tipo === "risco" && e.jogadorId === id && Date.now() - new Date(e.em) < 24 * 3600e3);
let filtroLinha = localStorage.getItem("tandera-filtro-linha") || "todos";
function renderLinha() {
  const todos = dados.eventos || [];
  const qtdImp = todos.filter((e) => IMPORTANTES.has(e.tipo)).length;
  const ev = filtroLinha === "importantes" ? todos.filter((e) => IMPORTANTES.has(e.tipo)) : todos;
  const chips = `<div class="filtros filtros-linha"><button data-fl="todos" class="${filtroLinha === "todos" ? "ativo" : ""}">Todos <em>${todos.length}</em></button><button data-fl="importantes" class="${filtroLinha === "importantes" ? "ativo" : ""}">${I.aprovacao}Pedem ação <em>${qtdImp}</em></button></div>`;
  if (todos.length && !ev.length) { $("#linha").innerHTML = chips + `<div class="vazio">Nenhum aviso que pede ação. Tudo tranquilo por aqui.</div>`; return; }
  if (!ev.length) {
    $("#linha").innerHTML = `<div class="vazio"><img src="/icon.svg" alt="">Nada ainda. Assim que alguém da carteira da ${esc(casaInfo().nome)} entrar, depositar, sacar ou usar fichas, aparece aqui.</div>`;
    return;
  }
  let html = chips, diaAtual = "";
  for (const e of ev) {
    const d = new Date(e.em).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" });
    if (d !== diaAtual) { html += `<div class="dia">${d}</div>`; diaAtual = d; }
    html += `<div class="ev ${e.tipo} ${IMPORTANTES.has(e.tipo) ? "importante" : ""}"><div class="ic-ev">${I[e.tipo] || I.aovivo}</div>
      <div><b>${esc(e.titulo.replace(/^\S+\s/, ""))}</b><small>${esc(e.texto)}</small></div><div class="qd">${hora(e.em)}</div></div>`;
  }
  $("#linha").innerHTML = html;
}

function renderStatus() {
  const s = $("#status-vigia");
  const banner = $("#banner");
  banner.hidden = true; banner.className = "banner";
  const cb = $("#casa-btn");
  if (dados.semAcesso) {
    cb.style.setProperty("--cor", "var(--fraco2)"); s.textContent = "sem acesso";
    banner.hidden = false; banner.classList.add("erro");
    banner.innerHTML = `<b>Sem acesso à ${esc(dados.casa?.nome || "casa")} no Quantum Core.</b> Cadastre o token desta casa no Netlify como <code>QC_TOKEN_${casaAtual.toUpperCase()}</code> e publique de novo.`;
  } else if (dados.erro) {
    cb.style.setProperty("--cor", "var(--vermelho2)"); s.textContent = "erro";
    banner.hidden = false; banner.classList.add("erro"); banner.textContent = dados.erro;
  } else if (!dados.varridoEm) {
    cb.style.setProperty("--cor", "var(--ambar)"); s.textContent = "aguardando";
    banner.hidden = false; banner.textContent = "Aguardando a primeira leitura desta casa. O vigia passa por ela em até 2 minutos.";
  } else {
    const atraso = (Date.now() - new Date(dados.varridoEm)) / 60e3;
    cb.style.setProperty("--cor", atraso < 4 ? "var(--verde)" : "var(--ambar)");
    s.textContent = ha(dados.varridoEm);
  }
  const f = dados.ferramentas || {};
  $("#vigia-info").innerHTML = dados.varridoEm
    ? `Última varredura: ${diaHora(dados.varridoEm)}.<br>Fontes: depósitos <b>${f.depositos || "—"}</b>, saques <b>${f.saques || "—"}</b>, fichas <b>${f.fichas || "—"}</b>, online <b>${f.sessao || f.perfil || "—"}</b>.<br>${dados.inscricoes} aparelho(s) recebendo avisos.`
    : "Ainda não varreu.";
  $("#avisos").innerHTML = (dados.avisos || []).map((a) => `<li>${esc(a)}</li>`).join("");

  // badge da linha do tempo
  const novos = (dados.eventos || []).filter((e) => IMPORTANTES.has(e.tipo) && new Date(e.em).getTime() > vistosLinha).length;
  const b = $("#badge-linha"); b.hidden = !novos; b.textContent = novos;
}

async function carregar() {
  try {
    // guarda um "retrato" de cada jogador para destacar quem mudou
    const antes = dados?.carteira ? new Map(dados.carteira.map((j) => [j.id, assinatura(j)])) : null;
    dados = await api("estado");
    mudados = new Set(antes ? dados.carteira.filter((j) => antes.has(j.id) && antes.get(j.id) !== assinatura(j)).map((j) => j.id) : []);
    const cb = $("#casa-btn"); cb.classList.remove("pulsou"); void cb.offsetWidth; cb.classList.add("pulsou");
    renderStatus(); renderCarteira();
    mudados = new Set(); // destaque só nesta atualização
    if (!$("#aba-linha").hidden) marcarLinhaVista();
    renderLinha();
  } catch (e) { if (senha) toast(e.message); }
}

function marcarLinhaVista() {
  vistosLinha = Date.now(); localStorage.setItem("tandera-vistos", vistosLinha);
  $("#badge-linha").hidden = true;
}

// ---------- abas e filtros ----------
const TITULOS = { casas: "Minhas casas", carteira: "Carteira", linha: "Ao vivo", financeiro: "Financeiro", creditos: "Créditos R$ 320", contatos: "Contatos", ajustes: "Ajustes" };
function abrirAba(nome) {
  $("#titulo-aba").textContent = TITULOS[nome] || "Tandera";
  $("#app").classList.toggle("em-casas", nome === "casas");
  scrollTo({ top: 0 });
  $$(".abas button").forEach((b) => b.classList.toggle("ativa", b.dataset.aba === nome));
  $$(".aba").forEach((a) => (a.hidden = a.id !== `aba-${nome}`));
  if (nome === "linha") marcarLinhaVista();
  if (nome === "ajustes") abrirEditor();
  if (nome === "contatos") carregarContatos();
  if (nome === "casas") carregarCasas();
  if (nome === "financeiro") carregarFinanceiro();
  abaAtual = nome;
  if (nome === "creditos") carregarCreditos();
}
$$(".abas button").forEach((b) => (b.onclick = () => abrirAba(b.dataset.aba)));
$$(".filtros button").forEach((b) => (b.onclick = () => {
  filtro = b.dataset.f;
  $$(".filtros button").forEach((x) => x.classList.toggle("ativo", x === b));
  renderCarteira();
}));

// ---------- push ----------
const prefs = () => ({
  ...Object.fromEntries($$("[data-pref]").map((i) => [i.dataset.pref, i.checked])),
  ...($$("[data-pref-casa]").length ? { casas: $$("[data-pref-casa]").filter((i) => i.checked).map((i) => i.dataset.prefCasa) } : {}),
});
const salvas = JSON.parse(localStorage.getItem("tandera-prefs") || "{}");
$$("[data-pref]").forEach((i) => {
  if (salvas[i.dataset.pref] === false) i.checked = false;
  i.onchange = async () => {
    localStorage.setItem("tandera-prefs", JSON.stringify(prefs()));
    const reg = await navigator.serviceWorker?.ready;
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await api("inscrever", { method: "POST", body: JSON.stringify({ sub, prefs: prefs() }) }); toast("Preferências salvas"); }
  };
});

function b64ParaUint8(b64) {
  const p = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function statusPush() {
  const el = $("#push-status");
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    el.textContent = /iPhone|iPad/.test(navigator.userAgent) ? "No iPhone, adicione à Tela de Início primeiro (veja abaixo)." : "Este navegador não suporta notificações.";
    return false;
  }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  const on = !!sub && Notification.permission === "granted";
  el.textContent = on ? "Ativado neste aparelho." : Notification.permission === "denied" ? "Bloqueado nas configurações do navegador." : "Ainda não ativado neste aparelho.";
  $("#btn-sino").classList.toggle("on", on);
  return on;
}

async function ativarPush() {
  try {
    if (!vapid) return toast("Falta configurar as chaves VAPID no Netlify");
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return toast("Permissão negada");
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ParaUint8(vapid) });
    await api("inscrever", { method: "POST", body: JSON.stringify({ sub, prefs: prefs() }) });
    toast("Notificações ativadas");
    statusPush();
  } catch (e) { toast("Erro: " + e.message); }
}
$("#btn-ativar").onclick = ativarPush;
$("#btn-sino").onclick = async () => { (await statusPush()) ? abrirAba("ajustes") : ativarPush(); };
$("#btn-teste").onclick = async () => {
  try { const r = await api("teste", { method: "POST" }); toast(r.enviados ? "Teste enviado" : "Nenhum aparelho ativado ainda"); }
  catch (e) { toast(e.message); }
};
$("#btn-varrer").onclick = async () => {
  $("#olho").classList.add("varrendo"); toast("Olhando a carteira…");
  try { const r = await api("atualizar", { method: "POST" }); toast(r.ok ? `Pronto · ${r.eventos} novidade(s)` : r.erro); await carregar(); }
  catch (e) { toast(e.message); }
  setTimeout(() => $("#olho").classList.remove("varrendo"), 1200);
};
$("#link-diag").onclick = async (e) => {
  e.preventDefault();
  toast("Consultando o Quantum Core…");
  try {
    const d = await api("diag?jogador=1");
    const w = window.open("", "_blank");
    w.document.write(`<pre style="white-space:pre-wrap;font:12px monospace">${esc(JSON.stringify(d, null, 2))}</pre>`);
  } catch (err) { toast(err.message); }
};

// ---------- início ----------
async function iniciarApp() {
  $("#login").hidden = true; $("#app").hidden = false;
  aplicarCasa();
  carregarListaCasas();
  await carregar();
  statusPush();
  const aba = new URLSearchParams(location.search).get("aba");
  if (aba) abrirAba(aba);
  clearInterval(iniciarApp.t);
  iniciarApp.t = setInterval(carregar, 20000);
}

(async function () {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
  try { const c = await fetch("/api/config").then((r) => r.json()); vapid = c.vapid; } catch {}
  if (senha) { try { await api("estado"); return iniciarApp(); } catch {} }
  mostrarLogin();
})();
document.addEventListener("visibilitychange", () => { if (!document.hidden && senha) carregar(); });

// ---------- mensagem do WhatsApp ----------
$("#msg-whats").value = localStorage.getItem("tandera-msg") || MSG_PADRAO;
$("#btn-msg").onclick = () => { localStorage.setItem("tandera-msg", $("#msg-whats").value.trim() || MSG_PADRAO); toast("Mensagem salva"); renderCarteira(); };

// ---------- editor da carteira ----------
let rascunho = [];
async function abrirEditor() {
  try { rascunho = await api("carteira"); renderEditor(); } catch (e) { toast(e.message); }
}
function renderEditor() {
  $("#cart-qtd").textContent = rascunho.length;
  $("#editor").innerHTML = rascunho.map((j, i) => `<div class="ed-linha" data-i="${i}">
    <div class="ed-nome"><b>${i + 1}. ${esc(j.nome)}</b><small>${j.uuid.slice(0, 8)}</small></div>
    <select data-k="periodo">${[["manha", "Manhã"], ["tarde", "Tarde"], ["noite", "Noite"]].map(([v, t]) => `<option value="${v}" ${j.periodo === v ? "selected" : ""}>${t}</option>`).join("")}</select>
    <select data-k="mandar">${Array.from({ length: 24 }, (_, h) => `${h}h`).map((h) => `<option ${j.mandar === h ? "selected" : ""}>${h}</option>`).join("")}</select>
    <input data-k="telefone" inputmode="tel" placeholder="Telefone (DDD)" value="${esc(j.telefone || "")}">
    <input data-k="nota" placeholder="Observação" value="${esc(j.nota || "")}">
    <button data-rm="${i}" title="Tirar da carteira">${I.lixo}</button>
  </div>`).join("");
  $$("#editor [data-k]").forEach((el) => (el.oninput = () => { const j = rascunho[+el.closest(".ed-linha").dataset.i]; j[el.dataset.k] = el.value; if (el.dataset.k === "mandar") j.lembrar = true; }));
  $$("#editor [data-rm]").forEach((b) => (b.onclick = () => { rascunho.splice(+b.dataset.rm, 1); renderEditor(); }));
}
$("#btn-add").onclick = async () => {
  const id = $("#novo-id").value.trim();
  if (rascunho.some((j) => j.uuid === id.toLowerCase())) return toast("Esse jogador já está na carteira");
  try {
    const p = await api(`jogador?id=${encodeURIComponent(id)}`);
    rascunho.push({ ...p, periodo: "tarde", mandar: "14h" });
    $("#novo-id").value = ""; renderEditor(); toast(`${p.nome} adicionado. Toque em Salvar carteira.`);
  } catch (e) { toast(e.message); }
};
$("#btn-salvar-cart").onclick = async () => {
  try { await api("carteira", { method: "PUT", body: JSON.stringify(rascunho) }); toast("Carteira salva"); await carregar(); abrirEditor(); }
  catch (e) { toast(e.message); }
};

// tocar nos números do topo aplica o filtro (ex.: "saques pendentes" mostra só quem tem saque pendente)
// filtro do Ao vivo
$("#linha").addEventListener("click", (e) => {
  const b = e.target.closest("[data-fl]"); if (!b) return;
  filtroLinha = b.dataset.fl; localStorage.setItem("tandera-filtro-linha", filtroLinha); renderLinha();
});

// busca na Carteira
$("#busca").addEventListener("input", (e) => { busca = norm(e.target.value.trim()); if (dados) renderCarteira(); });
$("#busca").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.target.value = ""; busca = ""; if (dados) renderCarteira(); } });

// Ajustes: lembra quais seções ficam abertas
const blocosAbertos = JSON.parse(localStorage.getItem("tandera-blocos") || "null");
$$("details.bloco").forEach((d) => {
  if (blocosAbertos) d.open = blocosAbertos.includes(d.dataset.bloco);
  d.addEventListener("toggle", () => localStorage.setItem("tandera-blocos", JSON.stringify($$("details.bloco").filter((x) => x.open).map((x) => x.dataset.bloco))));
});

// Cards x Lista (só no computador)
function marcarVista() {
  const v = localStorage.getItem("tandera-vista") || "cards";
  $$(".vista button").forEach((b) => b.classList.toggle("ativo", b.dataset.vista === v));
}
$$(".vista button").forEach((b) => (b.onclick = () => { localStorage.setItem("tandera-vista", b.dataset.vista); marcarVista(); if (dados) renderCarteira(); }));
marcarVista();
matchMedia("(min-width: 1024px)").addEventListener("change", () => { if (dados) renderCarteira(); });

$$(".kpi[data-ir]").forEach((k) => (k.onclick = () => {
  abrirAba("carteira");
  const b = document.querySelector(`.filtros [data-f="${k.dataset.ir}"]`);
  if (b) b.click();
  $("#lista").scrollIntoView({ behavior: "smooth", block: "start" });
}));

// ================= Contatos da atendente =================
function chipContato(c) {
  if (!c) return `<div class="contato-hoje sem">${I.semcontato}Sem contato registrado hoje</div>`;
  const partes = [c.falou ? "Falou" : "Não falou", c.respondeu ? "respondeu" : "sem resposta"];
  if (c.depositou) partes.push(`depositou ${c.valorDeposito ? brl(c.valorDeposito) : ""}`.trim());
  if (c.pediuSaque) partes.push(`pediu saque ${c.valorSaque ? brl(c.valorSaque) : ""}`.trim());
  return `<div class="contato-hoje ${c.respondeu ? "ok" : c.falou ? "meio" : "nao"}">${I.contatos}${partes.join(" · ")}${c.obs ? ` · “${esc(c.obs)}”` : ""}<em>${hora(c.em)}${c.atendente ? " · " + esc(c.atendente) : ""}</em></div>`;
}

const respostas = {};
let jogadorContato = null;
function marcar(campo, v) {
  respostas[campo] = v;
  $$(`.sn[data-campo="${campo}"] button`).forEach((b) => b.classList.toggle("on", b.dataset.v === v));
  $$(`[data-mostrar="${campo}"]`).forEach((el) => (el.hidden = v !== "sim"));
}
$$(".sn button").forEach((b) => (b.onclick = () => marcar(b.closest(".sn").dataset.campo, b.dataset.v)));
$$("#mc-chips button").forEach((b) => (b.onclick = () => {
  const o = $("#mc-obs"); o.value = o.value ? `${o.value}, ${b.textContent}` : b.textContent;
}));
$$("[data-fechar]").forEach((b) => (b.onclick = () => ($("#modal-contato").hidden = true)));
$("#modal-contato").addEventListener("click", (e) => { if (e.target.id === "modal-contato") e.target.hidden = true; });

function abrirContato(id) {
  const j = dados.carteira.find((x) => x.id === id);
  if (!j) return;
  jogadorContato = j;
  const x = jogadorVivo(j);
  $("#mc-nome").textContent = `#${j.rank} ${j.nome}`;
  // pré-preenche com o que o Quantum Core já viu hoje
  const depHoje = (x.v?.depositos || []).filter((d) => ehHoje(d.data)).reduce((s, d) => s + (d.valor || 0), 0);
  const saqHoje = [...(x.v?.pendentes || []), ...(x.v?.saques || [])].filter((s) => ehHoje(s.data)).reduce((s, d) => s + (d.valor || 0), 0);
  marcar("falou", "sim"); marcar("respondeu", null);
  marcar("depositou", depHoje ? "sim" : "nao"); marcar("pediuSaque", saqHoje ? "sim" : "nao");
  $("#mc-vdep").value = depHoje ? String(depHoje).replace(".", ",") : "";
  $("#mc-vsaq").value = saqHoje ? String(saqHoje).replace(".", ",") : "";
  $("#mc-auto").textContent = depHoje || saqHoje
    ? `Preenchido pelo Quantum Core: ${depHoje ? "depositou " + brl(depHoje) + " hoje" : ""}${depHoje && saqHoje ? " · " : ""}${saqHoje ? "pediu saque de " + brl(saqHoje) + " hoje" : ""}` : "";
  $("#mc-obs").value = "";
  $("#mc-atendente").value = localStorage.getItem("tandera-atendente") || "";
  $("#modal-contato").hidden = false;
}
$("#lista").addEventListener("click", (e) => { const b = e.target.closest("[data-reg]"); if (b) abrirContato(b.dataset.reg); });

$("#form-contato").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!respostas.respondeu) return toast("Marque se respondeu (sim ou não)");
  const atendente = $("#mc-atendente").value.trim();
  if (atendente) localStorage.setItem("tandera-atendente", atendente);
  const j = jogadorContato;
  try {
    await api("contatos", { method: "POST", body: JSON.stringify({
      jogadorId: j.id, nome: j.nome, rank: j.rank, atendente, ...respostas,
      valorDeposito: $("#mc-vdep").value, valorSaque: $("#mc-vsaq").value, obs: $("#mc-obs").value,
    }) });
    $("#modal-contato").hidden = true;
    toast(`Contato com ${j.nome.split(" ")[0]} salvo`);
    await carregar();
  } catch (err) { toast(err.message); }
});

// ---------- aba Contatos ----------
const hojeISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
$("#cont-de").value = $("#cont-ate").value = hojeISO();
$("#cont-de").onchange = $("#cont-ate").onchange = () => carregarContatos();
let contatosLista = [];
async function carregarContatos() {
  try {
    contatosLista = await api(`contatos?de=${$("#cont-de").value}&ate=${$("#cont-ate").value}`);
    renderContatos();
  } catch (e) { toast(e.message); }
}
function renderContatos() {
  const l = contatosLista;
  const jog = new Set(l.map((c) => c.jogadorId));
  const soma = (f) => l.reduce((s, c) => s + (Number(c[f]) || 0), 0);
  $("#cont-resumo").innerHTML = `
    <div class="kpi">${I.contatos}<b>${jog.size}/${dados.carteira.length}</b><span>Contatados</span></div>
    <div class="kpi verde">${I.msg}<b>${l.filter((c) => c.respondeu).length}</b><span>Responderam</span></div>
    <div class="kpi">${I.deposito}<b>${brl(soma("valorDeposito"))}</b><span>Depósitos marcados</span></div>
    <div class="kpi alerta">${I.saque}<b>${brl(soma("valorSaque"))}</b><span>Saques marcados</span></div>`;
  renderDesempenho(l);
  if (!l.length) { $("#cont-lista").innerHTML = `<div class="vazio">Nenhum contato registrado nesse período.</div>`; return; }
  let html = "", dia = "";
  for (const c of l) {
    if (c.dia !== dia) { dia = c.dia; html += `<div class="dia">${new Date(dia + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" })}</div>`; }
    html += `<div class="cont-item">
      <div class="cont-cab"><b>#${c.rank ?? "–"} ${esc(c.nome)}</b><span>${hora(c.em)}${c.atendente ? " · " + esc(c.atendente) : ""}</span></div>
      <div class="cont-tags">
        <span class="t ${c.falou ? "s" : "n"}">Falou: ${c.falou ? "sim" : "não"}</span>
        <span class="t ${c.respondeu ? "s" : "n"}">Respondeu: ${c.respondeu ? "sim" : "não"}</span>
        <span class="t ${c.depositou ? "s" : "n"}">Depositou: ${c.depositou ? (c.valorDeposito ? brl(c.valorDeposito) : "sim") : "não"}</span>
        <span class="t ${c.pediuSaque ? "a" : "n"}">Saque: ${c.pediuSaque ? (c.valorSaque ? brl(c.valorSaque) : "sim") : "não"}</span>
      </div>
      ${c.obs ? `<p class="cont-obs">“${esc(c.obs)}”</p>` : ""}
      <button class="cont-apagar" data-apagar="${c.id}">Apagar</button>
    </div>`;
  }
  $("#cont-lista").innerHTML = html;
  $$("[data-apagar]").forEach((b) => (b.onclick = async () => {
    if (b.dataset.conf !== "1") { b.dataset.conf = "1"; b.textContent = "Toque de novo para apagar"; return; }
    try { await api(`contatos?id=${b.dataset.apagar}`, { method: "DELETE" }); toast("Registro apagado"); carregarContatos(); carregar(); } catch (e) { toast(e.message); }
  }));
}
$("#cont-csv").onclick = () => {
  const sn = (v) => (v ? "sim" : "não");
  const linhas = [["Data", "Hora", "Rank", "Jogador", "Atendente", "Falou", "Respondeu", "Depositou", "Valor depósito", "Pediu saque", "Valor saque", "Observação"],
    ...contatosLista.map((c) => [c.dia, hora(c.em), c.rank ?? "", c.nome, c.atendente || "", sn(c.falou), sn(c.respondeu), sn(c.depositou),
      c.valorDeposito ? String(c.valorDeposito).replace(".", ",") : "", sn(c.pediuSaque), c.valorSaque ? String(c.valorSaque).replace(".", ",") : "", c.obs || ""])];
  const csv = "\ufeff" + linhas.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `contatos-${casaAtual}-${$("#cont-de").value}_a_${$("#cont-ate").value}.csv`;
  a.click();
};

// ================= Várias casas =================
let abaAtual = "carteira";
const casaInfo = (slug = casaAtual) => casasInfo.find((c) => c.slug === slug) || { slug, nome: dados?.casa?.nome || slug, cor: dados?.casa?.cor || "#e5252a" };
const logoHTML = (c, cls = "") => c.logo
  ? `<img src="${c.logo}" alt="${esc(c.nome)}" class="logo-casa ${cls}">`
  : `<b class="logo-texto ${cls}" style="color:${c.cor}">${esc(c.nome)}</b>`;

function aplicarCasa() {
  const c = casaInfo();
  $("#casa-nome").textContent = c.nome;
  $("#cart-casa").textContent = c.nome;
  document.documentElement.style.setProperty("--casa", c.cor || "#e5252a");
  localStorage.setItem("tandera-casa", casaAtual);
}

async function carregarListaCasas() {
  try { casasInfo = (await api("casas")).casas; aplicarCasa(); renderPrefsCasas(); } catch {}
}

async function trocarCasa(slug, destino = "carteira") {
  if (slug === casaAtual) { $("#modal-casas").hidden = true; if (abaAtual === "casas") abrirAba(destino); return; }
  casaAtual = slug; dados = null;
  aplicarCasa();
  $("#modal-casas").hidden = true;
  $("#lista").innerHTML = `<div class="skel-wrap skel-cards"><i class="skel skel-card"></i><i class="skel skel-card"></i><i class="skel skel-card"></i></div>`;
  await carregar();
  if (abaAtual === "casas") abrirAba(destino);
  else if (abaAtual === "financeiro") carregarFinanceiro();
  else if (abaAtual === "contatos") carregarContatos();
  else if (abaAtual === "ajustes") abrirEditor();
  toast(`Mostrando ${casaInfo().nome}`);
}

// seletor de casa (folha)
$("#casa-btn").onclick = async () => {
  if (!casasInfo.length) await carregarListaCasas();
  $("#lista-casas").innerHTML = casasInfo.map((c) => `
    <button class="item-casa ${c.slug === casaAtual ? "atual" : ""}" data-trocar="${c.slug}" style="--c:${c.cor}">
      <span class="item-casa-logo">${logoHTML(c)}</span>
      <span class="item-casa-txt"><b>${esc(c.nome)}</b><small>${esc(c.dominio)}</small></span>
      <span class="pill ${c.semAcesso ? "sem" : "ok"}">${c.semAcesso ? "sem acesso" : "vigiando"}</span>
    </button>`).join("");
  $$("[data-trocar]").forEach((b) => (b.onclick = () => trocarCasa(b.dataset.trocar)));
  $("#modal-casas").hidden = false;
};
$("[data-fechar-casas]").onclick = () => ($("#modal-casas").hidden = true);
$("#modal-casas").addEventListener("click", (e) => { if (e.target.id === "modal-casas") e.target.hidden = true; });
$("#btn-ajustes").onclick = () => abrirAba("ajustes");

// ---------- tela "Minhas casas" ----------
async function carregarCasas() {
  try {
    const r = await api("casas?fin=1");
    casasInfo = r.casas; aplicarCasa(); renderCasas(); renderPrefsCasas();
  } catch (e) { toast(e.message); }
  // enquanto a tela de casas estiver aberta, atualiza sozinha a cada minuto
  clearTimeout(carregarCasas.t);
  carregarCasas.t = setTimeout(() => { if (abaAtual === "casas" && !document.hidden) carregarCasas(); else carregarCasas.t = null; }, 60e3);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && abaAtual === "casas") carregarCasas(); });
function renderCasas() {
  const ativas = casasInfo.filter((c) => !c.semAcesso);
  const soma = (k) => ativas.reduce((s, c) => s + (c.hoje?.[k] || 0), 0);
  const somaC = (k) => ativas.reduce((s, c) => s + (c[k] || 0), 0);
  const dep = soma("depositos"), res = soma("resultado");
  // ontem até o mesmo horário: só soma as casas que trouxeram o valor de ontem
  const somaAnt = (k, kAnt) => { const cs = ativas.filter((c) => c.hoje?.[kAnt] != null); return cs.length ? [cs.reduce((s, c) => s + c.hoje[k], 0), cs.reduce((s, c) => s + c.hoje[kAnt], 0)] : [null, null]; };
  const [resH, resA] = somaAnt("resultado", "resultadoAnt"), [ggrH, ggrA] = somaAnt("ggr", "ggrAnt"), [depH, depA] = somaAnt("depositos", "depositosAnt");
  const hojeTxt = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
  const hojeCap = hojeTxt.charAt(0).toUpperCase() + hojeTxt.slice(1);
  const aprovar = somaC("aprovar");
  const medicoes = ativas.map((c) => c.hoje?.medidoAte).filter(Boolean).sort();
  const medidoTxt = medicoes.length ? `atualizado às ${hora(medicoes[0])}` : "";

  $("#total-casas").innerHTML = `
    <section class="painel-hoje">
      <div class="ph-cab">
        <div><small>${hojeCap}${medidoTxt ? ` · ${medidoTxt}` : ""}</small><h2>Resumo de hoje</h2></div>
        <span class="pill ${ativas.length === casasInfo.length ? "ok" : "sem"}">${ativas.length === casasInfo.length ? "<i></i>" : ""}${ativas.length} de ${casasInfo.length} casas conectadas</span>
      </div>
      <div class="ph-grid">
        <div class="ph-item ph-destaque ${res >= 0 ? "pos" : "neg"}">
          <span>Resultado líquido ${delta(resH, resA)}</span><b>${brl(res)}</b><em>Lucro bruto (GGR) ${brl(soma("ggr"))} ${delta(ggrH, ggrA)}</em>
        </div>
        <div class="ph-item"><span>${I.deposito}Depósitos ${delta(depH, depA)}</span><b>${brl(dep)}</b><em>${ativas.filter((c) => c.hoje?.depositos).length} casas com depósito</em></div>
        <div class="ph-item"><span>${I.saque}Saques pagos</span><b>${brl(soma("saques"))}</b><em>${somaC("pendentes")} pendentes na carteira</em></div>
        <div class="ph-item"><span>${I.online}Carteira online</span><b>${somaC("online")}</b><em>${somaC("naMesa")} na Crystal · ${somaC("carteira")} acompanhados</em></div>
      </div>
      ${aprovar ? `<div class="ph-alerta">${I.aprovacao}<span><b>${aprovar} saque${aprovar > 1 ? "s" : ""}</b> da carteira aguardando aprovação</span></div>` : ""}
    </section>`;

  const ordem = [...casasInfo].sort((a, b) => (a.semAcesso - b.semAcesso) || ((b.hoje?.depositos || 0) - (a.hoje?.depositos || 0)));
  const maxDep = Math.max(1, ...ordem.map((c) => c.hoje?.depositos || 0));
  const cel = (v, cls = "") => `<b class="${cls}">${v == null ? "—" : brl(v)}</b>`;
  $("#grade-casas").innerHTML = `
    <div class="tab-cab"><h3>Casas</h3><small>ordenadas pelos depósitos de hoje · toque para abrir</small></div>
    <div class="tabela-casas">
      <div class="tc-linha tc-titulos">
        <span>Casa</span><span>Depósitos</span><span>Saques</span><span title="Lucro bruto (GGR) do Quantum: cassino + esportes, com apostas de bônus">Lucro bruto (GGR)</span><span title="Resultado líquido: GGR − bônus − afiliados − taxa de 16% dos provedores">Resultado líquido</span><span>Carteira</span><span></span>
      </div>
      ${ordem.map((c) => {
        const h = c.hoje || {};
        const part = dep ? Math.round(((h.depositos || 0) / dep) * 100) : 0;
        return `<button class="tc-linha tc-casa ${c.semAcesso ? "sem" : ""} ${c.slug === casaAtual ? "atual" : ""}" data-casa="${c.slug}" style="--c:${c.cor}">
          <span class="tc-nome">
            <span class="tc-logo">${logoHTML(c)}</span>
            <span class="tc-dom" title="${esc(c.dominio)}"><i class="tc-dot ${c.semAcesso ? "" : "on"}"></i>${esc(c.logo ? c.nome : c.dominio)}</span>
          </span>
          <span class="tc-dep" data-r="Depósitos">${cel(h.depositos)}<i class="tc-barra" title="${part}% dos depósitos de hoje"><i style="width:${((h.depositos || 0) / maxDep) * 100}%"></i></i></span>
          <span data-r="Saques">${cel(h.saques)}</span>
          <span data-r="Lucro bruto (GGR)">${cel(h.ggr, (h.ggr || 0) < 0 ? "neg" : "")}${delta(h.ggr, h.ggrAnt)}</span>
          <span data-r="Resultado líquido">${cel(h.resultado, (h.resultado || 0) >= 0 ? "pos" : "neg")}${delta(h.resultado, h.resultadoAnt)}</span>
          <span class="tc-cart" data-r="Carteira">
            <em class="${c.online ? "on" : ""}">${I.online}${c.online}</em>
            ${c.pendentes ? `<em class="amb">${I.pendente}${c.pendentes}</em>` : ""}
            ${c.aprovar ? `<em class="red">${I.aprovacao}${c.aprovar}</em>` : ""}
            ${c.parados ? `<em class="red">${I.parado}${c.parados}</em>` : ""}
            ${c.naMesa ? `<em class="ouro">${I.mesa}${c.naMesa}</em>` : ""}
          </span>
          <span class="tc-ir">${I.seta}</span>
        </button>`;
      }).join("")}
    </div>
    <p class="fin-nota tc-nota">Valores do Quantum Core${medidoTxt ? `, ${medidoTxt}` : ""}. O <b>lucro bruto (GGR)</b> é o mesmo número da Visão geral do Quantum e muda a cada aposta; compare no mesmo horário. As setas comparam com ontem até o mesmo horário. O <b>resultado líquido</b> já desconta bônus, afiliados e a taxa de 16% dos provedores.</p>
    <p class="tc-legenda"><span>${I.online} online</span><span>${I.pendente} saques pendentes</span><span>${I.aprovacao} precisam de aprovação</span><span>${I.parado} parados +2h</span><span>${I.mesa} na Crystal</span></p>`;
  $$("[data-casa]").forEach((b) => (b.onclick = async () => {
    // tocar na casa abre tudo dela: financeiro de hoje + resumo da carteira
    periodo = "hoje";
    $$("#periodos button").forEach((x) => x.classList.toggle("ativo", x.dataset.p === "hoje"));
    $("#fin-datas").hidden = true;
    await trocarCasa(b.dataset.casa, "financeiro");
  }));
}

// ---------- avisos por casa (Ajustes) ----------
function renderPrefsCasas() {
  const el = $("#prefs-casas");
  if (!el || !casasInfo.length) return;
  const salvas = JSON.parse(localStorage.getItem("tandera-prefs") || "{}").casas;
  el.innerHTML = casasInfo.map((c) => `
    <label class="item-lista"><span class="mini-logo" style="--c:${c.cor}">${logoHTML(c, "mini")}</span>
      <div class="txt">${esc(c.nome)}${c.semAcesso ? "<small>sem acesso no momento</small>" : ""}</div>
      <input type="checkbox" class="switch" data-pref-casa="${c.slug}" ${!salvas || salvas.includes(c.slug) ? "checked" : ""}></label>`).join("");
  $$("[data-pref-casa]").forEach((i) => (i.onchange = async () => {
    localStorage.setItem("tandera-prefs", JSON.stringify(prefs()));
    const reg = await navigator.serviceWorker?.ready;
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await api("inscrever", { method: "POST", body: JSON.stringify({ sub, prefs: prefs() }) }); toast("Preferências salvas"); }
  }));
}

// ---------- top 20 automático ----------
$("#btn-top20").onclick = async () => {
  toast("Buscando os maiores depositantes…");
  try {
    const lista = await api("top20");
    const atuais = new Map(rascunho.map((j) => [j.uuid, j]));
    rascunho = lista.map((j) => ({ ...j, ...(atuais.get(j.uuid) || {}) }));
    renderEditor(); toast(`Top ${rascunho.length} carregado. Toque em Salvar carteira.`);
  } catch (e) { toast(e.message); }
};

// ================= Financeiro =================
let periodo = "hoje";
const isoBR = (ms = Date.now()) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
function intervalo(p) {
  const hoje = isoBR(), dia = 864e5;
  if (p === "ontem") { const o = isoBR(Date.now() - dia); return [o, o]; }
  if (p === "7d") return [isoBR(Date.now() - 6 * dia), hoje];
  if (p === "30d") return [isoBR(Date.now() - 29 * dia), hoje];
  if (p === "mes") return [hoje.slice(0, 8) + "01", hoje];
  if (p === "custom") return [$("#fin-de").value || hoje, $("#fin-ate").value || hoje];
  return [hoje, hoje];
}
$$("#periodos button").forEach((b) => (b.onclick = () => {
  periodo = b.dataset.p;
  $$("#periodos button").forEach((x) => x.classList.toggle("ativo", x === b));
  $("#fin-datas").hidden = periodo !== "custom";
  if (periodo === "custom" && !$("#fin-de").value) { $("#fin-de").value = isoBR(Date.now() - 6 * 864e5); $("#fin-ate").value = isoBR(); }
  carregarFinanceiro();
}));
$("#fin-de").onchange = $("#fin-ate").onchange = () => carregarFinanceiro();

async function carregarFinanceiro() {
  const [de, ate] = intervalo(periodo);
  $("#fin").innerHTML = `<div class="skel-wrap skel-grade"><i class="skel skel-kpi"></i><i class="skel skel-kpi"></i><i class="skel skel-kpi"></i><i class="skel skel-kpi"></i><i class="skel skel-kpi"></i><i class="skel skel-kpi"></i></div>`;
  try { renderFin(await api(`financeiro?de=${de}&ate=${ate}`), de, ate); }
  catch (e) { $("#fin").innerHTML = `<div class="vazio">${esc(e.message)}</div>`; }
}

// faixa com a carteira da casa no topo do Financeiro (online, saques, aprovação...)
function resumoCarteiraFin() {
  const c = casaInfo();
  if (c.carteira == null) return "";
  const itens = [
    `<em class="${c.online ? "on" : ""}">${I.online}${c.online} online</em>`,
    c.naMesa ? `<em class="ouro">${I.mesa}${c.naMesa} na Crystal</em>` : "",
    c.pendentes ? `<em class="amb">${I.pendente}${c.pendentes} saque${c.pendentes > 1 ? "s" : ""} pendente${c.pendentes > 1 ? "s" : ""}</em>` : "",
    c.aprovar ? `<em class="red">${I.aprovacao}${c.aprovar} para aprovar</em>` : "",
    c.parados ? `<em class="red">${I.parado}${c.parados} parado${c.parados > 1 ? "s" : ""} +2h</em>` : "",
    c.depositadoCarteiraHoje ? `<em>${I.deposito}${brl(c.depositadoCarteiraHoje)} da carteira hoje</em>` : "",
  ].filter(Boolean).join("");
  return `<div class="fin-carteira tc-cart"><span class="fc-tit">Carteira · ${c.carteira} acompanhados</span>${itens}<button class="fc-ir" data-ir-carteira>Ver carteira ${I.seta}</button></div>`;
}
document.addEventListener("click", (e) => { if (e.target.closest("[data-ir-carteira]")) abrirAba("carteira"); });

// ---------- Regra: como cada número da casa é calculado (com a conta conferida) ----------
const brl2 = (v) => v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const confere = (a, b) => Math.abs((a ?? 0) - (b ?? 0)) < 0.02
  ? `<span class="rg-ok">${I.ok || "✓"} confere</span>`
  : `<span class="rg-dif">diferença de ${brl2(Math.abs(a - b))}</span>`;
function regraFin(f, de, ate) {
  if (!f || !f.ggr) return "";
  const v = (x) => (x && typeof x === "object" ? x.valor : x) ?? 0;
  const dia = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  const ate_h = ate < isoBR() ? "23:59" : f.medidoAte ? hora(f.medidoAte) : "agora";
  const periodo = `${dia(de)} 00:00 → ${dia(ate)} ${ate_h}, horário de Brasília.`;
  const comp = f.comparadoCom?.to
    ? `As setas comparam com o mesmo período anterior até ${new Date(f.comparadoCom.to).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })} ${hora(f.comparadoCom.to)}, para comparar dias no mesmo ponto.`
    : "";
  const dep = v(f.depositos), saq = v(f.saques), caixa = v(f.liquidoDeCaixa);
  const ggr = v(f.ggr.total), cas = v(f.ggr.cassino), esp = v(f.ggr.esportes);
  const bon = v(f.custoDeBonus), ngr = v(f.ngr), afi = v(f.afiliados), res = v(f.resultadoLiquido);
  const m = String(f.resultadoLiquido?.conta || "").match(/R\$\s*([\d.]+,\d{2})\)/);
  const taxa = m ? Number(m[1].replace(/\./g, "").replace(",", ".")) : +(ngr - afi - res).toFixed(2);
  const linhas = [
    ["Período", periodo + (comp ? " " + comp : "")],
    ["Depósitos", `Soma dos depósitos confirmados no período. A tela mostra <b>${brl2(dep)}</b> em ${qtd(f.depositos?.quantidade)} depósitos${f.depositos?.primeiroDeposito ? ` (${qtd(f.depositos.primeiroDeposito.quantidade)} primeiros depósitos · ${brl2(f.depositos.primeiroDeposito.valor)}; ${qtd(f.depositos.redeposito?.quantidade)} redepósitos · ${brl2(f.depositos.redeposito?.valor)})` : ""}.`],
    ["Saques", `Soma dos saques pagos no período. Pedidos ainda pendentes não entram. A tela mostra <b>${brl2(saq)}</b> em ${qtd(f.saques?.quantidade)} saques.`],
    ["Líquido de caixa", `Depósitos − saques: o dinheiro que entrou ou saiu do caixa. Conferi a conta: ${brl2(dep)} − ${brl2(saq)} = <b>${brl2(dep - saq)}</b> ${confere(dep - saq, caixa)}.`],
    ["Lucro bruto (GGR)", `Total apostado − prêmios pagos e reembolsos, em cassino + esportes, contando apostas feitas com bônus. É o mesmo número da Visão geral do Quantum. A tela mostra <b>${brl2(ggr)}</b> (cassino ${brl2(cas)} · esportes ${brl2(esp)}). Muda a cada aposta.`],
    ["Custo de bônus", `Bônus concedido aos jogadores no período, descontado do lucro bruto. A tela mostra <b>${brl2(bon)}</b>${f.bonus ? ` (concedido ${brl2(f.bonus.concedido)} · convertido ${brl2(f.bonus.convertido)} · expirado ${brl2(f.bonus.expirado)})` : ""}.`],
    ["NGR", `Lucro bruto − custo de bônus. Conferi a conta: ${brl2(ggr)} − ${brl2(bon)} = <b>${brl2(ggr - bon)}</b> ${confere(ggr - bon, ngr)}.`],
    ["Afiliados", `Comissões de afiliados e do Indique e Ganhe no período. A tela mostra <b>${brl2(afi)}</b>.`],
    ["Taxa dos provedores", `16% do lucro bruto <b>positivo de cada provedor</b>. Provedor que deu prejuízo não abate a taxa dos outros, por isso ela pode passar de 16% do total. No período: <b>${brl2(taxa)}</b>.`],
    ["Resultado líquido", `NGR − afiliados − taxa dos provedores: o que a casa ganhou no jogo depois de pagar tudo. Não é dinheiro em caixa. Conferi a conta: ${brl2(ngr)} − ${brl2(afi)} − ${brl2(taxa)} = <b>${brl2(ngr - afi - taxa)}</b> ${confere(ngr - afi - taxa, res)}.`],
    ["Cadastros", `Contas criadas no período. A tela mostra <b>${qtd(v(f.cadastros))}</b>.`],
    ["Jogadores ativos", `Jogadores com atividade no período. A tela mostra <b>${qtd(v(f.jogadoresAtivos))}</b>.`],
    ["Conversão em FTD", `Parte dos cadastros do período que já fez o primeiro depósito. A tela mostra <b>${f.conversaoEmFtd?.valor != null ? (f.conversaoEmFtd.valor * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—"}</b>.`],
  ];
  return `<details class="regra" open>
    <summary><span>Regra</span> como cada número é calculado</summary>
    <dl>${linhas.map(([k, t]) => `<div><dt>${k}</dt><dd>${t}</dd></div>`).join("")}</dl>
    <p class="rg-fonte">Fonte: Quantum Core (fechamento do período). O Olho não recalcula os valores, só confere as contas.</p>
  </details>`;
}

const antDe = (x) => (x == null ? null : typeof x.anterior === "object" && x.anterior ? x.anterior.valor : x.anterior);
function delta(v, ant, inverso = false) {
  if (ant == null || !isFinite(ant) || ant === 0 || v == null) return "";
  const p = ((v - ant) / Math.abs(ant)) * 100;
  const bom = inverso ? p < 0 : p > 0;
  return `<em class="delta ${bom ? "pos" : "neg"}">${p > 0 ? I.subir : I.descer}${Math.abs(p).toLocaleString("pt-BR", { maximumFractionDigits: p > 99 || p < -99 ? 0 : 1 })}%</em>`;
}
const qtd = (n) => (n == null ? "" : `${Number(n).toLocaleString("pt-BR")}`);

function renderFin(r, de, ate) {
  const f = r.fechamento || {}, v = r.visao || {};
  const card = (ic, titulo, x, { classe = "", inverso = false, sub = "" } = {}) => `
    <div class="fin-card ${classe}">
      <span>${I[ic]}${titulo}</span>
      <b>${x?.valor != null ? brl(x.valor) : "—"}</b>
      <small>${sub}${delta(x?.valor, antDe(x), inverso)}</small>
    </div>`;
  const periodoTxt = de === ate ? new Date(de + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })
    : `${new Date(de + "T12:00:00").toLocaleDateString("pt-BR")} a ${new Date(ate + "T12:00:00").toLocaleDateString("pt-BR")}`;
  const linhas = [
    ["Primeiro depósito (FTD)", f.depositos?.primeiroDeposito ? `${brl(f.depositos.primeiroDeposito.valor)} <small>${qtd(f.depositos.primeiroDeposito.quantidade)} jogadores</small>` : "—"],
    ["Redepósitos", f.depositos?.redeposito ? `${brl(f.depositos.redeposito.valor)} <small>${qtd(f.depositos.redeposito.quantidade)}</small>` : "—"],
    ["Custo de bônus", f.custoDeBonus ? brl(f.custoDeBonus.valor) : "—"],
    ["Bônus concedido / convertido", f.bonus ? `${brl(f.bonus.concedido)} / ${brl(f.bonus.convertido)}` : "—"],
    ["Afiliados", f.afiliados ? brl(f.afiliados.valor) : "—"],
    ["Cadastros", f.cadastros ? qtd(f.cadastros.valor) + delta(f.cadastros.valor, antDe(f.cadastros)) : "—"],
    ["Jogadores ativos", f.jogadoresAtivos ? qtd(f.jogadoresAtivos.valor) + delta(f.jogadoresAtivos.valor, antDe(f.jogadoresAtivos)) : "—"],
    ["Conversão em FTD", f.conversaoEmFtd?.valor != null ? (f.conversaoEmFtd.valor * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—"],
  ];
  const trendTodo = (v.trend || []).filter((t) => t.date >= de && t.date <= ate);
  const inicio = trendTodo.findIndex((t) => (t.deposits || 0) || (t.withdrawals || 0));
  const trend = inicio < 0 ? [] : trendTodo.slice(inicio);
  const cortado = inicio > 0 ? `<p class="fin-nota">Histórico disponível a partir de ${new Date(trend[0].date + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}.</p>` : "";
  const grafico = trend.length > 1 ? `
    <h4 class="secao">Depósitos, saques e líquido por dia</h4>
    <div class="cartao grafico" id="grafico-fin">${graficoFin(trend)}
      <div class="legenda"><span><i class="d"></i>Depósitos</span><span><i class="s"></i>Saques</span><span><i class="l"></i>Líquido (depósitos − saques)</span></div>
    </div>${cortado}` : "";
  const pend = v.pendingWithdrawals || [];
  const jogos = v.topGames || [];
  $("#fin").innerHTML = `
    <p class="fin-periodo">${esc(casaInfo().nome)} · ${periodoTxt}${f.medidoAte ? ` · atualizado ${hora(f.medidoAte)}` : ""}${f.comparadoCom?.to ? ` · comparado com ${new Date(f.comparadoCom.to).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })} até ${hora(f.comparadoCom.to)}` : ""}</p>
    ${resumoCarteiraFin()}
    <div class="fin-grade">
      ${card("deposito", "Depósitos", f.depositos, { sub: f.depositos ? `${qtd(f.depositos.quantidade)} depósitos ` : "" })}
      ${card("saque", "Saques", f.saques, { inverso: true, sub: f.saques ? `${qtd(f.saques.quantidade)} saques ` : "" })}
      ${card("carteiraDin", "Líquido de caixa", f.liquidoDeCaixa, { classe: (f.liquidoDeCaixa?.valor || 0) >= 0 ? "verde" : "neg" })}
      ${card("mesa", "Lucro bruto (GGR)", f.ggr?.total)}
      ${card("resumo", "NGR", f.ngr)}
      ${card("financeiro", "Resultado líquido", f.resultadoLiquido, { classe: (f.resultadoLiquido?.valor || 0) >= 0 ? "destaque" : "neg" })}
    </div>
    ${f.resultadoLiquido?.conta ? `<p class="fin-nota">${esc(f.resultadoLiquido.conta)}</p>` : ""}
    ${grafico}
    <h4 class="secao">Detalhes</h4>
    <div class="grupo-lista">${linhas.map(([k, val]) => `<div class="item-lista linha-fin"><div class="txt">${k}</div><b>${val}</b></div>`).join("")}</div>
    ${pend.length ? `<h4 class="secao">Saques pendentes agora</h4>
      <div class="grupo-lista">${pend.map((p) => `<div class="item-lista linha-fin"><i class="bolha amb">${I.pendente}</i><div class="txt">${esc(p.player || "Jogador")}<small>${p.requestedAt ? ha(p.requestedAt) : ""}</small></div><b>${brl(p.amount)}</b></div>`).join("")}</div>` : ""}
    ${jogos.length ? `<h4 class="secao">Jogos mais apostados</h4>
      <div class="grupo-lista">${jogos.map((g, i) => `<div class="item-lista linha-fin"><i class="bolha">${i + 1}</i><div class="txt">${esc(g.name)}<small>${esc(g.provider || "")}</small></div><b>${brl(g.wagered)}</b></div>`).join("")}</div>` : ""}
    <h4 class="secao">Regra do cálculo</h4>
    ${regraFin(f, de, ate)}`;
  if (trend.length > 1) ligarGrafico(trend);
}

// ---------- gráfico do Financeiro (SVG com eixo, linha do líquido e dica ao passar o mouse) ----------
const passoBonito = (v) => { const p = 10 ** Math.floor(Math.log10(v || 1)), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
const eixoBRL = (v) => { const a = Math.abs(v), s = v < 0 ? "−" : "";
  return a >= 1e6 ? `${s}${(a / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi` : a >= 1000 ? `${s}${(a / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : `${s}${Math.round(a)}`; };
function graficoFin(trend) {
  const W = Math.max(300, ($("#fin")?.clientWidth || 700) - 34), H = 220, pe = 48, pd = 6, pt = 10, pb = 24;
  const liq = trend.map((t) => (t.deposits || 0) - (t.withdrawals || 0));
  const topo = Math.max(1, ...trend.flatMap((t) => [t.deposits || 0, t.withdrawals || 0]), ...liq);
  const fundo = Math.min(0, ...liq);
  const passo = passoBonito((topo - fundo) / 4);
  const max = Math.ceil(topo / passo) * passo, min = Math.floor(fundo / passo) * passo;
  const y = (v) => pt + ((max - v) / (max - min)) * (H - pt - pb);
  const n = trend.length, larg = (W - pe - pd) / n, bw = Math.max(2, Math.min(14, larg * 0.32));
  const cx = (i) => pe + larg * (i + 0.5);
  let grade = "";
  for (let v = min; v <= max + passo / 1e3; v += passo)
    grade += `<line x1="${pe}" x2="${W - pd}" y1="${y(v)}" y2="${y(v)}" class="g-linha${Math.abs(v) < passo / 1e3 ? " zero" : ""}"/><text x="${pe - 8}" y="${y(v) + 4}" class="g-eixo" text-anchor="end">${eixoBRL(v)}</text>`;
  const pular = Math.ceil(n / Math.max(1, Math.floor((W - pe) / 34)));
  const barras = trend.map((t, i) => {
    const y0 = y(0), d = t.deposits || 0, s = t.withdrawals || 0;
    return `<rect x="${cx(i) - bw - 1}" y="${y(d)}" width="${bw}" height="${Math.max(1, y0 - y(d))}" rx="2" class="g-dep"/>`
      + `<rect x="${cx(i) + 1}" y="${y(s)}" width="${bw}" height="${Math.max(1, y0 - y(s))}" rx="2" class="g-saq"/>`
      + (i % pular === 0 ? `<text x="${cx(i)}" y="${H - 6}" class="g-eixo" text-anchor="middle">${t.date.slice(8)}</text>` : "");
  }).join("");
  const linha = `<polyline points="${liq.map((v, i) => `${cx(i)},${y(v)}`).join(" ")}" class="g-liq"/>` + liq.map((v, i) => `<circle cx="${cx(i)}" cy="${y(v)}" r="3" class="g-ponto ${v < 0 ? "neg" : ""}"/>`).join("");
  const alvos = trend.map((_, i) => `<rect x="${pe + larg * i}" y="${pt}" width="${larg}" height="${H - pt - pb}" class="g-alvo" data-i="${i}"/>`).join("");
  return `<div class="g-caixa"><svg class="g-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Depósitos, saques e líquido por dia">${grade}${barras}${linha}${alvos}</svg><div class="g-dica" hidden></div></div>`;
}
function ligarGrafico(trend) {
  const caixa = $("#grafico-fin .g-caixa"); if (!caixa) return;
  const dica = caixa.querySelector(".g-dica");
  const mostrar = (alvo) => {
    caixa.querySelectorAll(".g-alvo.on").forEach((r) => r.classList.remove("on"));
    alvo.classList.add("on");
    const t = trend[+alvo.dataset.i], liq = (t.deposits || 0) - (t.withdrawals || 0);
    dica.innerHTML = `<b>${new Date(t.date + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })}</b>
      <span><i class="d"></i>Depósitos <em>${brl(t.deposits || 0)}</em></span><span><i class="s"></i>Saques <em>${brl(t.withdrawals || 0)}</em></span>
      <span><i class="l"></i>Líquido <em class="${liq < 0 ? "neg" : "pos"}">${brl(liq)}</em></span>`;
    dica.hidden = false;
    const r = alvo.getBoundingClientRect(), c = caixa.getBoundingClientRect();
    const meio = r.left - c.left + r.width / 2;
    dica.style.left = `${Math.min(Math.max(meio - dica.offsetWidth / 2, 0), c.width - dica.offsetWidth)}px`;
  };
  caixa.querySelectorAll(".g-alvo").forEach((a) => { a.addEventListener("mouseenter", () => mostrar(a)); a.addEventListener("click", () => mostrar(a)); });
  caixa.addEventListener("mouseleave", () => { dica.hidden = true; caixa.querySelectorAll(".g-alvo.on").forEach((r) => r.classList.remove("on")); });
}

// ================= Desempenho da atendente =================
// "Depositou depois do contato" = o Quantum Core registrou depósito do jogador em até 48h depois do contato.
const JANELA_CONV_MS = 48 * 3600e3;
function renderDesempenho(lista) {
  const el = $("#cont-desempenho");
  if (!lista.length) { el.innerHTML = ""; return; }
  const deps = Object.fromEntries((dados?.carteira || []).map((j) => [j.id, j.ao_vivo?.depositos || []]));
  const porAt = {};
  for (const c of lista) {
    const a = c.atendente || "Sem nome";
    const g = (porAt[a] ||= { contatos: 0, jogadores: new Set(), falou: 0, respondeu: 0, marcado: 0, conv: new Map() });
    g.contatos++; g.jogadores.add(c.jogadorId);
    if (c.falou) g.falou++;
    if (c.respondeu) g.respondeu++;
    g.marcado += Number(c.valorDeposito) || 0;
    const t0 = new Date(c.em).getTime();
    const depois = (deps[c.jogadorId] || []).filter((d) => { const t = new Date(d.data).getTime(); return t >= t0 && t - t0 <= JANELA_CONV_MS; });
    for (const d of depois) g.conv.set(`${c.jogadorId}:${d.id}`, { jogador: c.jogadorId, valor: d.valor || 0 });
  }
  const linhas = Object.entries(porAt).map(([nome, g]) => {
    const conv = [...g.conv.values()];
    const jogConv = new Set(conv.map((x) => x.jogador)).size;
    const valorConv = conv.reduce((s, x) => s + x.valor, 0);
    return { nome, contatos: g.contatos, jogadores: g.jogadores.size, resp: g.contatos ? g.respondeu / g.contatos : 0, marcado: g.marcado, jogConv, valorConv, taxa: g.jogadores.size ? jogConv / g.jogadores.size : 0 };
  }).sort((a, b) => b.valorConv - a.valorConv || b.contatos - a.contatos);
  const tot = linhas.reduce((t, x) => ({ contatos: t.contatos + x.contatos, jogadores: t.jogadores + x.jogadores, jogConv: t.jogConv + x.jogConv, valorConv: t.valorConv + x.valorConv }), { contatos: 0, jogadores: 0, jogConv: 0, valorConv: 0 });
  const pct = (v) => `${Math.round(v * 100)}%`;
  el.innerHTML = `
    <h4 class="secao">Desempenho no período</h4>
    <div class="desemp-hero">
      <div><span>Depositaram depois do contato</span><b>${tot.jogConv} de ${tot.jogadores}</b><em>${pct(tot.jogadores ? tot.jogConv / tot.jogadores : 0)} de conversão</em></div>
      <div><span>Valor depositado depois do contato</span><b class="verde">${brl(tot.valorConv)}</b><em>confirmado pelo Quantum Core, em até 48h</em></div>
    </div>
    <div class="grupo-lista desemp">
      <div class="item-lista desemp-cab"><span>Atendente</span><span>Contatos</span><span>Responderam</span><span>Conversão</span><span>Depositado</span></div>
      ${linhas.map((x) => `<div class="item-lista desemp-linha">
        <span class="nome"><i class="av">${esc(x.nome.slice(0, 1).toUpperCase())}</i>${esc(x.nome)}</span>
        <span data-r="Contatos"><b>${x.contatos}</b><small>${x.jogadores} jogadores</small></span>
        <span data-r="Responderam"><b>${pct(x.resp)}</b><i class="mini-barra"><i style="width:${x.resp * 100}%"></i></i></span>
        <span data-r="Conversão"><b>${pct(x.taxa)}</b><small>${x.jogConv} depositaram</small></span>
        <span data-r="Depositado"><b class="verde">${brl(x.valorConv)}</b><small>marcado: ${brl(x.marcado)}</small></span>
      </div>`).join("")}
    </div>
    <p class="fin-nota">Conversão = jogadores contatados que depositaram até 48h depois do contato (dado do Quantum Core). "Marcado" é o valor que a atendente anotou no registro.</p>`;
}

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
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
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
  const diasMedios = cred.length ? cred.reduce((s, j) => s + diasDe(j.ciclo), 0) / cred.length : 0;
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
      ${kpi("Ritmo de depósito", `${brl(ritmoDepois)}/dia`, `por jogador · antes: ${brl(ritmoAntes)}/dia ${diasMedios >= 1 ? delta(ritmoDepois, ritmoAntes) : "· compara a partir do 2º dia"}`)}
      ${kpi("Ganharam no jogo", `${ganharam.length}`, `${perderam.length} perderam · ${cred.length - ganharam.length - perderam.length} empatados ou sem jogar`)}
      ${kpi("Resultado dos jogadores", brl2(resJog), resJog > 0 ? "jogadores na frente (casa perdendo)" : resJog < 0 ? "jogadores atrás (casa ganhando)" : "sem resultado ainda", resJog > 0.004 ? "neg" : resJog < -0.004 ? "verde" : "")}
      ${kpi("Saques depois", brl2(saques), plural(cred.reduce((s, j) => s + (j.ciclo.nSaques || 0), 0), "pedido válido", "pedidos válidos"))}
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
    ? `<b class="pos">Sim</b><small>${plural(c.apostas, "aposta", "apostas")} · ${brl(c.apostado)}</small><small>1ª às ${hora(c.primeiraApostaEm)}</small>`
    : `<b>Não</b><small>${c.ultimoAcesso ? `último acesso ${dataHora(c.ultimoAcesso)}` : "sem apostas depois"}</small>`;
  return `<div class="cr-linha" style="--c:${j.casa.cor}">
    <span class="cr-nome"><b>${esc(j.nome)}</b><small><i class="tc-dot on" style="background:${j.casa.cor}"></i>${esc(j.casa.nome)}${c.creditos > 1 ? ` · ${c.creditos} créditos` : ""}</small></span>
    <span data-r="Crédito"><b>${dataHora(c.creditoEm)}</b><small class="${aberto ? "" : "fim"}">${aberto ? `dia ${dia} de ${d.dias}` : "encerrado"}</small></span>
    <span data-r="Usou?">${usou}</span>
    <span data-r="Resultado no jogo"><b class="${sinal(res) === "pos" ? "neg" : sinal(res) === "neg" ? "pos" : ""}">${resTxt}</b><small>${c.contagemCompleta ? "pelas apostas" : "pelo saldo"}</small></span>
    <span data-r="Depósitos depois"><b class="${c.depDepois ? "pos" : ""}">${brl2(c.depDepois || 0)}</b><small>${c.nDepDepois || 0} dep. · ${comp}</small></span>
    <span data-r="Saques"><b>${brl2(c.saques || 0)}</b><small>${c.saquesPendentes ? `${brl(c.saquesPendentes)} pendente` : plural(c.nSaques || 0, "pedido", "pedidos")}</small></span>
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
