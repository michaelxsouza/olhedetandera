// Olho de Tandera — painel
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const brl = (v) => v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: v >= 1000 ? 0 : 2 });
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
let filtro = "todos";
let vapid = null;
let vistosLinha = Number(localStorage.getItem("tandera-vistos") || 0);

async function api(rota, opts = {}) {
  const r = await fetch(`/api/${rota}`, { ...opts, headers: { "Content-Type": "application/json", "x-senha": senha, ...(opts.headers || {}) } });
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
  ["manha", "☀️ Manhã", "6h às 11h59"],
  ["tarde", "🌤️ Tarde", "12h às 17h59"],
  ["noite", "🌙 Noite", "18h às 5h59"],
];

function renderCarteira() {
  const lista = dados.carteira.map((j) => ({ j, x: jogadorVivo(j) }));
  // resumo
  $("#k-online").textContent = lista.filter((o) => o.x.online).length;
  $("#k-dep").textContent = brl(lista.reduce((s, o) => s + o.x.depHoje, 0));
  $("#k-pend").textContent = lista.reduce((s, o) => s + o.x.pend.length, 0);
  $("#k-mesa").textContent = lista.filter((o) => o.x.naMesa).length;
  renderAprovacoes(lista);

  const passa = (o) => filtro === "todos" || (filtro === "online" && o.x.online) || (filtro === "mesa" && o.x.naMesa) ||
    (filtro === "pendente" && o.x.pend.length) || (filtro === "reativar" && o.x.reativar);

  let html = "";
  for (const [p, titulo, faixa] of PERIODOS) {
    const doPeriodo = lista.filter((o) => o.j.periodo === p && passa(o))
      .sort((a, b) => (b.x.naMesa - a.x.naMesa) || (b.x.online - a.x.online) || (b.x.pend.length - a.x.pend.length) || parseInt(a.j.mandar) - parseInt(b.j.mandar));
    if (!doPeriodo.length) continue;
    html += `<div class="grupo"><h2>${titulo}</h2><small>${faixa} · ${doPeriodo.length}</small></div>`;
    html += doPeriodo.map(card).join("");
  }
  $("#lista").innerHTML = html || `<div class="vazio"><img src="/icon.svg" alt="">Ninguém neste filtro agora.</div>`;
}

// 🚨 faixa fixa com saques que precisam de aprovação (some ao tocar em "Vi")
function renderAprovacoes(lista) {
  const vistos = new Set(JSON.parse(localStorage.getItem("tandera-aprov-vistos") || "[]"));
  const itens = lista.flatMap(({ j, x }) => x.pend.filter(precisaAprovacao).map((p) => ({ j, p }))).filter(({ p }) => !vistos.has(p.id));
  const el = $("#aprovacoes");
  el.hidden = !itens.length;
  el.innerHTML = itens.map(({ j, p }) => `<div class="aprov-item">
      <div><b>🚨 ${esc(j.nome.split(" ")[0])} pediu saque de ${brl(p.valor)}</b>
      <small>Precisa de aprovação${p.motivo ? " · " + esc(p.motivo) : ""}${p.data ? " · " + ha(p.data) : ""} · #${j.rank}</small></div>
      <button data-visto="${esc(p.id)}">Vi</button></div>`).join("");
  el.querySelectorAll("[data-visto]").forEach((b) => (b.onclick = () => {
    vistos.add(b.dataset.visto);
    localStorage.setItem("tandera-aprov-vistos", JSON.stringify([...vistos].slice(-200)));
    renderAprovacoes(lista);
  }));
}

// 💬 WhatsApp com mensagem pronta
const MSG_PADRAO = "{saudacao}, {nome}! Tudo bem? 😊 Aqui é da Jogou Ganhou. Passando pra saber como você está e lembrar que estou por aqui pra qualquer coisa!";
function linkWhats(j) {
  const h = new Date().getHours();
  const saudacao = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  const msg = (localStorage.getItem("tandera-msg") || MSG_PADRAO)
    .replaceAll("{saudacao}", saudacao).replaceAll("{nome}", j.nome.split(" ")[0]);
  let tel = String(j.telefone || "").replace(/\D/g, "");
  if (tel && tel.length <= 11) tel = "55" + tel;
  return `https://wa.me/${tel}?text=${encodeURIComponent(msg)}`;
}

function card({ j, x }) {
  const v = x.v;
  let estado;
  if (x.online) estado = `<span class="ponto"></span>online${v.saldo != null ? "<br><small>saldo " + brl(v.saldo) + "</small>" : ""}`;
  else if (v?.vistoEm) estado = `<span class="ponto"></span>visto ${ha(v.vistoEm)}`;
  else estado = `<span class="ponto"></span>${v ? "offline" : "aguardando"}`;

  const tags = [];
  if (x.online && v?.jogoAtual) tags.push(`<span class="tag ${x.naMesa ? "mesa" : "jogo"}">🎰 ${x.naMesa ? "NA MESA · " : ""}${esc(v.jogoAtual)}</span>`);
  tags.push(`<span class="tag hora">📲 Mandar às ${j.mandar}</span>`);
  for (const p of x.pend) tags.push(precisaAprovacao(p)
    ? `<span class="tag aprov">🚨 Saque ${brl(p.valor)} · precisa de aprovação${p.data ? " · " + ha(p.data) : ""}</span>`
    : `<span class="tag pend">⏳ Saque pendente ${brl(p.valor)}${p.data ? " · " + ha(p.data) : ""}</span>`);
  if (x.fichas[0]) tags.push(`<span class="tag ouro">🟡 ${esc(x.fichas[0].nome)}${x.fichas[0].valor ? " " + brl(x.fichas[0].valor) : ""}${x.fichas[0].data ? " · " + diaHora(x.fichas[0].data) : ""}</span>`);
  if (x.reativar) tags.push(`<span class="tag reat">🔁 Reativar · +72h sem depósito</span>`);
  if (j.nota) tags.push(`<span class="tag nota">ℹ️ ${esc(j.nota)}</span>`);

  return `<article class="card ${x.online ? "online" : ""} ${x.naMesa ? "mesa" : ""} ${x.pend.length ? "pend" : ""}">
    <div class="cab">
      <div class="rank">${j.rank}</div>
      <div class="nome"><b>${esc(j.nome)}</b><small>ID ${j.id} · total ${brl(j.base.depositado)}</small></div>
      <div class="estado">${estado}</div>
    </div>
    <div class="linhas">
      <div class="cel"><span>Último depósito</span><b>${x.ultDep?.valor != null ? brl(x.ultDep.valor) : (x.ultDep ? "—" : "—")}</b>${x.ultDep?.data ? `<em>${diaHora(x.ultDep.data)}</em>` : ""}</div>
      <div class="cel"><span>Último saque</span><b>${x.ultSaq ? brl(x.ultSaq.valor) : "—"}</b>${x.ultSaq?.data ? `<em>${diaHora(x.ultSaq.data)}</em>` : ""}</div>
    </div>
    <div class="tags">${tags.join("")}</div>
    <div class="acoes"><a class="zap" href="${linkWhats(j)}" target="_blank" rel="noopener">💬 WhatsApp${j.telefone ? "" : " · escolher contato"}</a></div>
  </article>`;
}

const ICONE = { aprovacao: "🚨", saldo: "🪫", reativar: "🔁", lembrete: "📲", resumo: "📊", mesa: "🎰", online: "🟢", deposito: "💰", pendente: "⏳", saque: "💸", fichas: "🟡" };
function renderLinha() {
  const ev = dados.eventos || [];
  if (!ev.length) {
    $("#linha").innerHTML = `<div class="vazio"><img src="/icon.svg" alt="">Nada ainda. Assim que um dos 15 entrar, depositar, sacar ou usar fichas, aparece aqui.</div>`;
    return;
  }
  let html = "", diaAtual = "";
  for (const e of ev) {
    const d = new Date(e.em).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit" });
    if (d !== diaAtual) { html += `<div class="dia">${d}</div>`; diaAtual = d; }
    html += `<div class="ev ${e.tipo}"><div class="ic">${ICONE[e.tipo] || "👁️"}</div>
      <div><b>${esc(e.titulo.replace(/^\S+\s/, ""))}</b><small>${esc(e.texto)}</small></div><div class="qd">${hora(e.em)}</div></div>`;
  }
  $("#linha").innerHTML = html;
}

function renderStatus() {
  const s = $("#status-vigia");
  const banner = $("#banner");
  banner.hidden = true; banner.className = "banner";
  if (dados.erro) {
    s.style.setProperty("--cor", "var(--vermelho2)"); s.textContent = "Sem conexão com o Quantum Core";
    banner.hidden = false; banner.classList.add("erro"); banner.textContent = "⚠️ " + dados.erro;
  } else if (!dados.varridoEm) {
    s.style.setProperty("--cor", "var(--ambar)"); s.textContent = "Aguardando a primeira varredura";
    banner.hidden = false; banner.textContent = "Mostrando os dados do PDF de 09/12. O vigia começa a olhar ao vivo assim que o Quantum Core responder.";
  } else {
    const atraso = (Date.now() - new Date(dados.varridoEm)) / 60e3;
    s.style.setProperty("--cor", atraso < 3 ? "var(--verde)" : "var(--ambar)");
    s.textContent = `Vigiando · última olhada ${ha(dados.varridoEm)}`;
  }
  const f = dados.ferramentas || {};
  $("#vigia-info").innerHTML = dados.varridoEm
    ? `Última varredura: ${diaHora(dados.varridoEm)}.<br>Fontes: depósitos <b>${f.depositos || "—"}</b>, saques <b>${f.saques || "—"}</b>, fichas <b>${f.fichas || "—"}</b>, online <b>${f.sessao || f.perfil || "—"}</b>.<br>${dados.inscricoes} aparelho(s) recebendo avisos.`
    : "Ainda não varreu.";
  $("#avisos").innerHTML = (dados.avisos || []).map((a) => `<li>${esc(a)}</li>`).join("");

  // badge da linha do tempo
  const novos = (dados.eventos || []).filter((e) => new Date(e.em).getTime() > vistosLinha).length;
  const b = $("#badge-linha"); b.hidden = !novos; b.textContent = novos;
}

async function carregar() {
  try {
    dados = await api("estado");
    renderStatus(); renderCarteira();
    if (!$("#aba-linha").hidden) marcarLinhaVista();
    renderLinha();
  } catch (e) { if (senha) toast(e.message); }
}

function marcarLinhaVista() {
  vistosLinha = Date.now(); localStorage.setItem("tandera-vistos", vistosLinha);
  $("#badge-linha").hidden = true;
}

// ---------- abas e filtros ----------
function abrirAba(nome) {
  $$(".abas button").forEach((b) => b.classList.toggle("ativa", b.dataset.aba === nome));
  $$(".aba").forEach((a) => (a.hidden = a.id !== `aba-${nome}`));
  if (nome === "linha") marcarLinhaVista();
  if (nome === "ajustes") abrirEditor();
}
$$(".abas button").forEach((b) => (b.onclick = () => abrirAba(b.dataset.aba)));
$$(".filtros button").forEach((b) => (b.onclick = () => {
  filtro = b.dataset.f;
  $$(".filtros button").forEach((x) => x.classList.toggle("ativo", x === b));
  renderCarteira();
}));

// ---------- push ----------
const prefs = () => Object.fromEntries($$("[data-pref]").map((i) => [i.dataset.pref, i.checked]));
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
  el.textContent = on ? "✅ Ativado neste aparelho." : Notification.permission === "denied" ? "🚫 Bloqueado nas configurações do navegador." : "Ainda não ativado neste aparelho.";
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
    toast("🔔 Notificações ativadas!");
    statusPush();
  } catch (e) { toast("Erro: " + e.message); }
}
$("#btn-ativar").onclick = ativarPush;
$("#btn-sino").onclick = async () => { (await statusPush()) ? abrirAba("ajustes") : ativarPush(); };
$("#btn-teste").onclick = async () => {
  try { const r = await api("teste", { method: "POST" }); toast(r.enviados ? "Teste enviado 📲" : "Nenhum aparelho ativado ainda"); }
  catch (e) { toast(e.message); }
};
$("#btn-varrer").onclick = async () => {
  $("#olho").classList.add("varrendo"); toast("Olhando os 15…");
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
    <button data-rm="${i}" title="Tirar da carteira">✕</button>
  </div>`).join("");
  $$("#editor [data-k]").forEach((el) => (el.oninput = () => { rascunho[+el.closest(".ed-linha").dataset.i][el.dataset.k] = el.value; }));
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
  try { await api("carteira", { method: "PUT", body: JSON.stringify(rascunho) }); toast("Carteira salva ✅"); await carregar(); abrirEditor(); }
  catch (e) { toast(e.message); }
};

// tocar nos números do topo aplica o filtro (ex.: "saques pendentes" mostra só quem tem saque pendente)
$$(".kpi[data-ir]").forEach((k) => (k.onclick = () => {
  abrirAba("carteira");
  const b = document.querySelector(`.filtros [data-f="${k.dataset.ir}"]`);
  if (b) b.click();
  $("#lista").scrollIntoView({ behavior: "smooth", block: "start" });
}));
