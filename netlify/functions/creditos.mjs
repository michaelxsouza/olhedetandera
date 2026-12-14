// Agendado: a cada 3 minutos atualiza o acompanhamento dos créditos de R$ 320
import { rodarCreditos } from "./_lib/creditos.mjs";

export default async () => {
  const r = await rodarCreditos();
  console.log("creditos", JSON.stringify(r));
};

export const config = { schedule: "*/3 * * * *" };
