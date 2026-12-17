// Exemples de tweets courts (format « court » des publications X,
// src/lib/x-court.js) sur de vraies fiches publiées : 2 par variante
// (verdict, chiffre, manque), soit 6 fiches tirées au hasard. N'ÉCRIT RIEN
// en base (lecture seule des fiches publiées) ni sur X.
//
//   node scripts/tweets-courts-exemples.js
//       → simulation : tire les 6 fiches, affiche le message envoyé pour la
//         première, le coût estimé. AUCUN appel à Claude.
//   node scripts/tweets-courts-exemples.js --reel
//       → 6 appels à Claude (payants, environ 0,01 $ chacun), puis pour chaque
//         fiche : le tweet complet tel qu'il partirait, sa longueur, le tweet
//         de lien en réponse, les refus et avertissements des contrôles.
//
// DATABASE_URL (.env, donc la production) : lecture seule.
import "dotenv/config";
import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { appelerClaude } from "../src/lib/claude-reel.js";
import { coutClaude, CARACTERES_PAR_TOKEN } from "../src/lib/reel-generation.js";
import { construireMessageCourt, controlerTweetCourt, lireReponseCourt, requeteTweetCourt, TOKENS_SORTIE_TWEET_COURT, VARIANTES_COURT } from "../src/lib/x-court.js";

const { values } = parseArgs({ options: { reel: { type: "boolean", default: false } } });

const [{ PrismaClient }, { PrismaNeon }, { neonConfig }, { default: ws }] = await Promise.all([import("../src/generated/prisma/client.ts"), import("@prisma/adapter-neon"), import("@neondatabase/serverless"), import("ws")]);
neonConfig.webSocketConstructor = ws;
const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

const prompt = await readFile(join(process.cwd(), "data", "prompt-tweet-court.md"), "utf-8");
const analyses = await prisma.analyse.findMany({
  where: { statut: "publie" },
  orderBy: { createdAt: "desc" },
  select: { propositionId: true, scoreFaisabilite: true, contenuComplet: true, proposition: { select: { id: true, slug: true, candidat: { select: { nom: true } } } } },
});
// Dernière analyse publiée de chaque fiche, tirée au hasard.
const vues = new Map();
for (const a of analyses) if (!vues.has(a.propositionId)) vues.set(a.propositionId, a);
// Six candidats différents tant que possible.
const melangees = [...vues.values()].sort(() => Math.random() - 0.5);
const candidats = new Set();
const fiches = [];
for (const a of melangees) if (fiches.length < 6 && !candidats.has(a.proposition.candidat.nom)) (fiches.push(a), candidats.add(a.proposition.candidat.nom));
for (const a of melangees) if (fiches.length < 6 && !fiches.includes(a)) fiches.push(a);
const plan = fiches.map((a, i) => ({ variante: VARIANTES_COURT[Math.floor(i / 2)], fiche: { ficheId: a.proposition.id, slug: a.proposition.slug ?? null, candidat: a.proposition.candidat.nom, score: a.scoreFaisabilite, contenu: a.contenuComplet ?? {} } }));

let estime = 0;
for (const { variante, fiche } of plan) {
  const message = construireMessageCourt(prompt, fiche.contenu, { candidatNom: fiche.candidat, variante });
  estime += coutClaude({ input_tokens: Math.ceil(message.length / CARACTERES_PAR_TOKEN), output_tokens: TOKENS_SORTIE_TWEET_COURT });
}
console.log(`${plan.length} fiches tirées : ${plan.map((p) => `${p.fiche.candidat} (${p.variante})`).join(", ")}`);
console.log(`Coût estimé : ${estime.toFixed(3)} $ au plus.\n`);

if (!values.reel) {
  console.log("Simulation : aucun appel. Message envoyé pour la première fiche :\n");
  console.log(construireMessageCourt(prompt, plan[0].fiche.contenu, { candidatNom: plan[0].fiche.candidat, variante: plan[0].variante }));
  await prisma.$disconnect();
  process.exit(0);
}

let total = 0;
for (const [i, { variante, fiche }] of plan.entries()) {
  const message = construireMessageCourt(prompt, fiche.contenu, { candidatNom: fiche.candidat, variante });
  const r = await appelerClaude(requeteTweetCourt(message));
  total += coutClaude(r.usage ?? {});
  const texte = lireReponseCourt(r.texte);
  console.log(`\n━━━ ${i + 1}. ${fiche.candidat} · fiche ${fiche.ficheId} · variante ${variante} ━━━`);
  if (!texte) {
    console.log(`Réponse illisible : ${r.texte}`);
    continue;
  }
  const c = controlerTweetCourt(texte, fiche, variante);
  console.log(`Phrase du modèle : ${JSON.stringify(c.corps)}`);
  console.log(`\nTweet (${c.longueur} / 280) :\n${c.texte}`);
  console.log(`\nRéponse : ${c.texteLien}`);
  console.log(`\nContrôles : ${c.valide ? "accepté" : "REFUSÉ"}`);
  for (const a of c.avertissements) console.log(`  - [${a.niveau}] ${a.texte}`);
}
console.log(`\nCoût réel : ${total.toFixed(4)} $`);
await prisma.$disconnect();
