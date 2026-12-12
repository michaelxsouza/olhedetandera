// Tela de login: o olho vivo (piscar, pupila, brilho, faíscas, profundidade)
const IMG_W = 1672, IMG_H = 941;
const OLHO = { x: 1243, y: 410 };          // centro da pupila na imagem
const reduzir = matchMedia("(prefers-reduced-motion: reduce)").matches;

const login = document.getElementById("login");
const palco = document.getElementById("palco");
const pupila = document.getElementById("pupila");
const palpebras = document.getElementById("palpebras");

// ---------- enquadramento: a imagem cobre a tela e o olho fica sempre visível ----------
let escala = 1, baseX = 0, baseY = 0;
function enquadrar() {
  const W = innerWidth, H = innerHeight;
  const celular = W < 900 && H > W;
  // celular em pé: a imagem cobre só a parte de cima (o cartão fica embaixo, no escuro)
  escala = celular ? Math.max(W / IMG_W, (H * 0.62) / IMG_H, (W * 1.45) / IMG_W) : Math.max(W / IMG_W, H / IMG_H) * 1.04;
  const w = IMG_W * escala, h = IMG_H * escala;
  const alvoX = W < 900 ? W * 0.5 : W * 0.7;     // celular: olho no meio · desktop: à direita
  const alvoY = celular ? H * 0.27 : W < 900 ? H * 0.3 : H * 0.45;
  baseX = Math.min(0, Math.max(W - w, alvoX - OLHO.x * escala));
  baseY = Math.min(0, Math.max(H - h, alvoY - OLHO.y * escala));
  palco.style.width = `${w}px`;
  palco.style.height = `${h}px`;
  mover();
}

// ---------- profundidade + pupila seguindo o mouse / inclinação do celular ----------
let alvo = { x: 0, y: 0 }, atual = { x: 0, y: 0 };
function mover() {
  palco.style.transform = `translate3d(${baseX - atual.x * 14}px, ${baseY - atual.y * 10}px, 0)`;
  pupila.style.setProperty("--dx", `${atual.x * 9 * escala}px`);
  pupila.style.setProperty("--dy", `${atual.y * 6 * escala}px`);
}
function loopMovimento() {
  atual.x += (alvo.x - atual.x) * 0.06;
  atual.y += (alvo.y - atual.y) * 0.06;
  mover();
  if (!login.hidden) requestAnimationFrame(loopMovimento); else rodando = false;
}
addEventListener("pointermove", (e) => {
  alvo.x = (e.clientX / innerWidth - 0.5) * 2;
  alvo.y = (e.clientY / innerHeight - 0.5) * 2;
});
addEventListener("deviceorientation", (e) => {
  if (e.gamma == null) return;
  alvo.x = Math.max(-1, Math.min(1, e.gamma / 25));
  alvo.y = Math.max(-1, Math.min(1, (e.beta - 45) / 25));
});
// sem mouse: o olho "procura" devagar
let vagar = 0;
setInterval(() => {
  if (matchMedia("(hover: hover)").matches && vagar++ % 3) return;
  alvo = { x: (Math.random() - 0.5) * 1.4, y: (Math.random() - 0.5) * 0.8 };
}, 2600);

// ---------- piscar ----------
function piscar(duplo = false) {
  palpebras.classList.remove("piscando"); void palpebras.offsetWidth;
  palpebras.classList.add("piscando");
  if (duplo) setTimeout(() => piscar(false), 380);
}
function agendarPiscada() {
  setTimeout(() => { if (!login.hidden) piscar(Math.random() < 0.25); agendarPiscada(); }, 3500 + Math.random() * 4500);
}

// ---------- reações ao login ----------
const senha = document.getElementById("senha");
senha.addEventListener("focus", () => pupila.classList.add("atento"));
senha.addEventListener("blur", () => pupila.classList.remove("atento"));
senha.addEventListener("input", () => { pupila.classList.remove("pulso"); void pupila.offsetWidth; pupila.classList.add("pulso"); });
addEventListener("tandera:olho", (e) => {
  login.classList.remove("erro", "carregando");
  if (e.detail === "erro") { login.classList.add("erro"); piscar(true); setTimeout(() => login.classList.remove("erro"), 900); }
  if (e.detail === "carregando") login.classList.add("carregando");
  if (e.detail === "ok") { pupila.classList.add("fechar"); login.classList.add("saindo"); }
});
document.getElementById("ver-senha").onclick = () => {
  const mostrar = senha.type === "password";
  senha.type = mostrar ? "text" : "password";
  document.getElementById("ver-senha").classList.toggle("on", mostrar);
  piscar();
};

// ---------- faíscas ----------
const cv = document.getElementById("brasas");
const ctx = cv.getContext("2d");
let brasas = [];
function tamanhoCanvas() {
  const d = Math.min(devicePixelRatio || 1, 2);
  cv.width = innerWidth * d; cv.height = innerHeight * d;
  ctx.setTransform(d, 0, 0, d, 0, 0);
}
function novaBrasa(inicio = false) {
  return {
    x: Math.random() * innerWidth,
    y: inicio ? Math.random() * innerHeight : innerHeight + 10,
    r: 0.6 + Math.random() * 1.8,
    v: 0.25 + Math.random() * 0.8,
    o: 0.2 + Math.random() * 0.7,
    f: Math.random() * Math.PI * 2,
  };
}
function loopBrasas() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  for (const b of brasas) {
    b.y -= b.v; b.f += 0.02; b.x += Math.sin(b.f) * 0.35;
    if (b.y < -10) Object.assign(b, novaBrasa());
    const brilho = b.o * (0.6 + 0.4 * Math.sin(b.f * 3));
    ctx.beginPath();
    ctx.fillStyle = `rgba(255, ${90 + Math.round(b.r * 40)}, 40, ${brilho})`;
    ctx.shadowColor = "rgba(255,80,20,.9)"; ctx.shadowBlur = 8;
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }
  if (!login.hidden) requestAnimationFrame(loopBrasas);
}

// ---------- liga tudo quando a tela de login aparece ----------
let piscadasAgendadas = false, rodando = false;
function ligar() {
  if (login.hidden || rodando) return;
  enquadrar(); tamanhoCanvas();
  login.classList.add("acordando");
  setTimeout(() => login.classList.remove("acordando"), 1600);
  if (reduzir) return;
  rodando = true;
  brasas = Array.from({ length: innerWidth < 700 ? 28 : 55 }, () => novaBrasa(true));
  requestAnimationFrame(loopMovimento);
  requestAnimationFrame(loopBrasas);
  if (!piscadasAgendadas) { piscadasAgendadas = true; agendarPiscada(); }
}
addEventListener("resize", () => { enquadrar(); tamanhoCanvas(); });
addEventListener("tandera:login-aberto", ligar);
new MutationObserver(ligar).observe(login, { attributes: true, attributeFilter: ["hidden"] });
