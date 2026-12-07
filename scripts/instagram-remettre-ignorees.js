// Remet dans le stock du remplissage automatique Instagram les fiches
// ignorées pour un « texte trop long » (avant les budgets par champ, les
// relances ciblées et l'ajustement : src/lib/budgets-carrousel.js,
// src/lib/ajustement-carrousel.js). Le robot pourra les tirer de nouveau.
//
// Usage :
//   node scripts/instagram-remettre-ignorees.js              -> simulation :
//                                                               affiche ce qui serait remis
//   node scripts/instagram-remettre-ignorees.js --appliquer  -> écrit en base
//
// Sécurités :
//   - par défaut rien n'est écrit ;
//   - seules les fiches ignorées pour « Texte trop long… » sont remises ;
//   - les fiches retirées à la main (« retirée par Arno », veto de 20h) et
//     toute autre raison restent ignorées ;
//   - chaque suppression revérifie la fiche et la raison lues.
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { PrismaNeon } from "@prisma/adapter-neon";
import { neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { remettreIgnoreesCore } from "../src/lib/instagram-remplissage.js";

neonConfig.webSocketConstructor = ws;

const appliquer = process.argv.includes("--appliquer");
const court = (t, n = 90) => (String(t ?? "").length > n ? `${String(t).slice(0, n - 1)}…` : String(t ?? ""));
const ligne = (i) => `  - fiche ${i.ficheId} · ${i.candidat ?? "?"} · ${court(i.titre, 60)}\n      raison : ${court(i.raison)}`;

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL absente (.env).");
  const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });
  try {
    const { aRemettre, gardees, remises } = await remettreIgnoreesCore(prisma, { appliquer });
    console.log(`${appliquer ? "ÉCRITURE" : "SIMULATION (rien n'est écrit ; --appliquer pour écrire)"}`);
    console.log(`\nÀ remettre dans le stock (texte trop long) : ${aRemettre.length}`);
    for (const i of aRemettre) console.log(ligne(i));
    console.log(`\nRestent ignorées : ${gardees.length}`);
    for (const i of gardees) console.log(ligne(i));
    if (appliquer) console.log(`\n${remises} fiche(s) remise(s) dans le stock.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
