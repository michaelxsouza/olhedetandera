// Roda sozinho a cada minuto no Netlify
import { rodarVigia } from "./_lib/vigia-core.mjs";

export default async () => {
  const r = await rodarVigia({ origem: "agenda" });
  console.log("vigia", JSON.stringify(r));
};

export const config = { schedule: "* * * * *" };
