import { getStore } from "@netlify/blobs";

// Carteira da atendente — os 15 jogadores que mais depositaram na JogouGanhou
// Fonte: CARTEIRA_DOS_15_JOGADORES.pdf (Quantum, 09/12/2026 14:20)
// periodo: manha | tarde | noite · mandar: horário sugerido de contato

export const CARTEIRA = [
  { rank: 1,  id: "3dc7ced8", nome: "Jocivaldo Miranda de Oliveira",                periodo: "tarde", mandar: "13h", base: { depositado: 25980, depositos: 20, sacado: 22195.5, saques: 8,  ggr: 4982.5 } },
  { rank: 2,  id: "2bcba115", nome: "Richard Lucas Silva Alves",                    periodo: "tarde", mandar: "14h", base: { depositado: 21400, depositos: 8,  sacado: 22834,   saques: 8,  ggr: 4266 } },
  { rank: 3,  id: "461d6a21", nome: "Jose Henrique de Paulo",                       periodo: "tarde", mandar: "14h", base: { depositado: 16300, depositos: 6,  sacado: 5000,    saques: 1,  ggr: 15200 } },
  { rank: 4,  id: "5604309f", nome: "Pablo Dall Agnol",                             periodo: "tarde", mandar: "12h", base: { depositado: 15200, depositos: 7,  sacado: 21000,   saques: 6,  ggr: -3700 } },
  { rank: 5,  id: "c9ba1c1c", nome: "Neilton Viana de Oliveira",                    periodo: "tarde", mandar: "15h", base: { depositado: 14980, depositos: 21, sacado: 7239,    saques: 10, ggr: 9036.81 } },
  { rank: 6,  id: "54175c32", nome: "Willian Antonio Canedo Filho",                 periodo: "noite", mandar: "21h", base: { depositado: 14210, depositos: 15, sacado: 16500,   saques: 8,  ggr: -2215.2 } },
  { rank: 7,  id: "4eaa744d", nome: "Blendon Pablo Feriani Teófilo Fignana",        periodo: "manha", mandar: "10h", base: { depositado: 14000, depositos: 2,  sacado: 4000,    saques: 1,  ggr: 16000 } },
  { rank: 8,  id: "fdec89f7", nome: "Adalberto Martins",                            periodo: "tarde", mandar: "12h", base: { depositado: 13500, depositos: 3,  sacado: 8813,    saques: 5,  ggr: 6287 } },
  { rank: 9,  id: "b946c561", nome: "Carine Porto Ellwanger",                       periodo: "noite", mandar: "18h", base: { depositado: 12800, depositos: 5,  sacado: 5000,    saques: 1,  ggr: 12900 } },
  { rank: 10, id: "2ee05429", nome: "Nelson Oliveira Miranda",                      periodo: "noite", mandar: "19h", base: { depositado: 12501, depositos: 6,  sacado: 5000,    saques: 1,  ggr: 7501 } },
  { rank: 11, id: "7a01dcc1", nome: "Marilia Valente Carvalho",                     periodo: "manha", mandar: "8h",  base: { depositado: 11682, depositos: 7,  sacado: 6516,    saques: 3,  ggr: 2146 } },
  { rank: 12, id: "036551c7", nome: "Kliceide Adamyk",                              periodo: "tarde", mandar: "12h", base: { depositado: 11037, depositos: 76, sacado: 13010,   saques: 10, ggr: -1973.27 } },
  { rank: 13, id: "f7d767ff", nome: "David Guilherme Silva Mendes",                 periodo: "manha", mandar: "11h", base: { depositado: 10150, depositos: 44, sacado: 6392.15, saques: 11, ggr: 4281.5 } },
  { rank: 14, id: "acc81647", nome: "Diogo Costa",                                  periodo: "tarde", mandar: "15h", base: { depositado: 10000, depositos: 1,  sacado: 10000,   saques: 2,  ggr: -7580 }, nota: "Pode ser o Diogo dono da plataforma — confirmar antes de chamar" },
  { rank: 15, id: "af7d289c", nome: "Vinicius Almeida de Oliveira Verdile Pereira", periodo: "tarde", mandar: "14h", base: { depositado: 10000, depositos: 1,  sacado: 9900,    saques: 2,  ggr: 99.77 } },
];

// Último depósito segundo o PDF (usado até chegar o dado ao vivo)
const ULT_DEP_PDF = {
  1: "2026-12-07T12:00:00-03:00", 2: "2026-12-07T17:41:00-03:00", 3: "2026-12-09T08:20:00-03:00",
  4: "2026-12-08T12:41:00-03:00", 5: "2026-12-09T13:35:00-03:00", 6: "2026-12-08T21:15:00-03:00",
  7: "2026-12-07T10:54:00-03:00", 8: "2026-12-08T12:41:00-03:00", 9: "2026-12-01T22:40:00-03:00",
  10: "2026-12-07T15:33:00-03:00", 11: "2026-12-09T08:32:00-03:00", 12: "2026-12-08T15:23:00-03:00",
  13: "2026-12-09T11:35:00-03:00", 14: "2026-12-02T15:42:00-03:00", 15: "2026-12-04T14:20:00-03:00",
};
for (const j of CARTEIRA) j.base.ultimoDeposito = new Date(ULT_DEP_PDF[j.rank]).toISOString();

// Id completo de cada jogador no Quantum Core
const UUIDS = [
  "3dc7ced8-06df-4777-8f7e-a4a920fe4a36",
  "2bcba115-1b07-422f-80e5-07babbdd8b0d",
  "461d6a21-9382-4d5c-b317-ac7e735b4453",
  "5604309f-2c63-4910-8504-ea5727370716",
  "c9ba1c1c-653e-4c7f-9ffe-9ecb4c957fab",
  "54175c32-2e1c-450f-98f2-4809d0333bdb",
  "4eaa744d-8099-4196-8859-f339b56ad473",
  "fdec89f7-ab73-4802-b154-d933048e0a22",
  "b946c561-1c17-4e37-ab51-63aef49ac2c3",
  "2ee05429-125b-4108-822b-a96499663d9d",
  "7a01dcc1-f974-4834-a409-09fac42f047a",
  "036551c7-8594-4842-91ea-f10a326b4f9e",
  "f7d767ff-6920-4833-a9dc-c3a634e7ee06",
  "acc81647-fbab-4efa-8934-f4d66a993164",
  "af7d289c-5438-4c71-92a1-d9ddfe4cebf4",
];
for (const j of CARTEIRA) j.uuid = UUIDS.find((u) => u.startsWith(j.id));

export const primeiroNome = (nome) => nome.split(" ")[0];

// ---------- carteira editável, uma por casa (guardada no Netlify Blobs) ----------
// Jogou Ganhou começa com a lista acima (PDF de 09/12). As outras casas começam
// com o top 20 automático do Quantum Core, gerado pelo vigia na primeira leitura.
import { CASA_PADRAO, lerJSON, gravarJSON } from "./casas.mjs";
const loja = () => getStore({ name: "olho", consistency: "strong" });

export async function lerCarteira(casa = CASA_PADRAO) {
  const salva = await lerJSON(loja(), "carteira", casa);
  if (Array.isArray(salva) && salva.length) return salva;
  return casa === CASA_PADRAO ? CARTEIRA : [];
}

export async function salvarCarteira(lista, casa = CASA_PADRAO) {
  const limpa = lista
    .filter((j) => /^[0-9a-f-]{36}$/i.test(j.uuid || ""))
    .slice(0, 50)
    .map((j, i) => ({
      rank: i + 1,
      uuid: j.uuid.toLowerCase(),
      id: j.uuid.slice(0, 8).toLowerCase(),
      nome: String(j.nome || "").trim().slice(0, 80) || "Sem nome",
      periodo: ["manha", "tarde", "noite"].includes(j.periodo) ? j.periodo : "tarde",
      mandar: /^\d{1,2}h$/.test(j.mandar || "") ? j.mandar : "14h",
      telefone: String(j.telefone || "").replace(/\D/g, "").slice(0, 13) || null,
      nota: String(j.nota || "").slice(0, 200) || null,
      base: j.base || { depositado: 0, depositos: 0, sacado: 0, saques: 0, ultimoDeposito: null },
      ...(j.lembrar === false ? { lembrar: false } : {}),
      ...(j.estagio ? { estagio: j.estagio } : {}),
      ...(j.faixa ? { faixa: j.faixa } : {}),
    }));
  await gravarJSON(loja(), "carteira", casa, limpa);
  return limpa;
}
