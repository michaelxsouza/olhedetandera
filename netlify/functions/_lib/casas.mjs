// As casas do Michael no Quantum Core
// Token: QC_TOKEN_<SLUG> (ex.: QC_TOKEN_BETOUSORTE) ou, se não houver, QC_MCP_TOKEN.
// Um token que alcance várias casas pode ficar só em QC_MCP_TOKEN.
export const CASAS = [
  { slug: "premiaeganha", nome: "Premia e Ganha", dominio: "premiaeganha.com", cor: "#f5a524", logo: null },
  { slug: "pagatudobet", nome: "Paga Tudo Bet", dominio: "pagatudobet.com", cor: "#ef2b2b", logo: "/casas/pagatudobet.png" },
  { slug: "betousorte", nome: "Betou Sorte", dominio: "betousorte.com", cor: "#3b78ff", logo: "/casas/betousorte.png" },
  { slug: "betandotudo", nome: "Betando Tudo", dominio: "betandotudo.bet", cor: "#9b4dff", logo: "/casas/betandotudo.png" },
  { slug: "jogouganhou", nome: "Jogou Ganhou", dominio: "jogouganhou.io", cor: "#16e24c", logo: "/casas/jogouganhou.png" },
  { slug: "btogames", nome: "BT Games", dominio: "btogames.io", cor: "#2c9be0", logo: "/casas/btogames.png" },
  { slug: "ondagold", nome: "Onda Gold", dominio: "ondagold.bet", cor: "#d9a85b", logo: "/casas/ondagold.png" },
];
export const CASA_PADRAO = "jogouganhou";

export const casaDe = (slug) => CASAS.find((c) => c.slug === slug) || CASAS.find((c) => c.slug === CASA_PADRAO);
export const tokenDa = (slug) => process.env[`QC_TOKEN_${slug.toUpperCase()}`] || process.env.QC_MCP_TOKEN || "";

// chaves no Netlify Blobs: "<base>:<casa>". A Jogou Ganhou ainda lê as chaves antigas (sem casa).
export function chaves(base, casa) {
  return casa === CASA_PADRAO ? [`${base}:${casa}`, base] : [`${base}:${casa}`];
}
export async function lerJSON(loja, base, casa) {
  for (const k of chaves(base, casa)) {
    const v = await loja.get(k, { type: "json" }).catch(() => null);
    if (v != null) return v;
  }
  return null;
}
export const gravarJSON = (loja, base, casa, valor) => loja.setJSON(`${base}:${casa}`, valor);
export const semAcesso = (msg) => /não dá acesso|nao da acesso|casa não existe|HTTP 401|HTTP 403|Falta o token/i.test(String(msg || ""));
