// Service worker do Olho de Tandera: recebe os pushes e mostra na tela do celular
const CACHE = "tandera-v10";
const SHELL = ["/", "/index.html", "/style.css", "/app.js", "/icones.js", "/login.js", "/icon.svg", "/icon-192.png", "/badge.png", "/fonts/inter.woff2", "/fonts/oswald.woff2"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith("/api/") || e.request.method !== "GET") return;
  // rede primeiro, cache se estiver sem internet
  e.respondWith(
    fetch(e.request).then((r) => {
      const copia = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copia)).catch(() => {});
      return r;
    }).catch(() => caches.match(e.request))
  );
});

const VIBRA = {
  deposito: [120, 60, 120, 60, 240],
  pendente: [400, 120, 400],
  saque: [200, 80, 200],
  fichas: [80, 40, 80, 40, 80, 40, 80],
  online: [100],
  mesa: [300, 100, 300, 100, 300],
  aprovacao: [600, 150, 600, 150, 600],
  saldo: [200, 100, 200],
  lembrete: [80, 60, 80],
};

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { titulo: "Olho de Tandera", texto: e.data?.text() || "" }; }
  e.waitUntil(
    self.registration.showNotification(d.titulo || "Olho de Tandera", {
      body: d.texto || "",
      icon: "/icon-192.png",
      badge: "/badge.png",
      tag: d.tag,
      renotify: true,
      requireInteraction: d.tipo === "aprovacao",
      vibrate: VIBRA[d.tipo] || [150],
      data: { url: "/?aba=linha" },
    })
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const alvo = e.notification.data?.url || "/";
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((ws) => {
      for (const w of ws) { if ("focus" in w) { w.navigate(alvo); return w.focus(); } }
      return clients.openWindow(alvo);
    })
  );
});
