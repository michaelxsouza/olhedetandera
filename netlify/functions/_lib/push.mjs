import webpush from "web-push";
import { getStore } from "@netlify/blobs";

const loja = () => getStore({ name: "olho", consistency: "strong" });

function configurar() {
  const pub = process.env.VAPID_PUBLIC, priv = process.env.VAPID_PRIVATE;
  if (!pub || !priv) throw new Error("Faltam VAPID_PUBLIC e VAPID_PRIVATE no Netlify");
  webpush.setVapidDetails(`mailto:${process.env.VAPID_EMAIL || "contato@jogouganhou.io"}`, pub, priv);
}

export async function lerInscricoes() {
  return (await loja().get("inscricoes", { type: "json" })) || [];
}

export async function salvarInscricao(sub, prefs) {
  const lista = await lerInscricoes();
  const outras = lista.filter((i) => i.sub.endpoint !== sub.endpoint);
  outras.push({ sub, prefs, desde: new Date().toISOString() });
  await loja().setJSON("inscricoes", outras);
  return outras.length;
}

export async function enviarPush(eventos) {
  if (!eventos.length) return 0;
  configurar();
  const lista = await lerInscricoes();
  const mortas = new Set();
  let enviados = 0;
  for (const ins of lista) {
    const prefs = ins.prefs || {};
    for (const e of eventos) {
      if (prefs[e.tipo] === false) continue;
      // casas escolhidas neste aparelho (sem escolha = todas)
      if (e.casa && Array.isArray(prefs.casas) && !prefs.casas.includes(e.casa)) continue;
      try {
        await webpush.sendNotification(ins.sub, JSON.stringify({
          titulo: e.casaNome ? `${e.titulo} · ${e.casaNome}` : e.titulo, texto: e.texto, tipo: e.tipo, casa: e.casa || null,
          tag: `${e.casa || "x"}-${e.jogadorId || "x"}-${e.tipo}-${Date.now()}`,
        }), { TTL: 600, urgency: "high" });
        enviados++;
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) { mortas.add(ins.sub.endpoint); break; }
        console.error("push falhou", err.statusCode, err.body);
      }
    }
  }
  if (mortas.size) await loja().setJSON("inscricoes", lista.filter((i) => !mortas.has(i.sub.endpoint)));
  return enviados;
}
