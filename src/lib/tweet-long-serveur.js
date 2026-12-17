import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { prisma } from "./prisma.js";
import { appelerClaude } from "./claude-reel.js";
import { genererTweetLongCore, introDe, requeteTweetLong } from "./tweet-long.js";

// Génération du tweet long X côté serveur (prompt data/prompt-tweet-long.md,
// appel à Claude), partagée par le bouton « Générer le tweet long » de
// /test/reseaux/<id> (src/app/test/reseaux/actions.js) et par le robot du
// tweet long automatique (src/lib/tweet-long-auto.js) : une seule écriture du
// même code. Le prompt est embarqué dans les fonctions qui l'utilisent
// (outputFileTracingIncludes, next.config.mjs).

export async function lirePromptTweetLong() {
  return readFile(join(process.cwd(), "data", "prompt-tweet-long.md"), "utf-8");
}

// Prompt du format court des publications X (src/lib/x-court.js).
export async function lirePromptTweetCourt() {
  return readFile(join(process.cwd(), "data", "prompt-tweet-court.md"), "utf-8");
}

// Phrase d'introduction de l'analyse du dernier tweet long généré et rangé
// dans une fiche (toutes fiches confondues), pour varier d'une publication à
// l'autre. Lecture seule.
export async function introPrecedente() {
  const lignes = await prisma.$queryRaw`
    SELECT a."contenuComplet"->'reseaux_tweet_long'->>'corps_modele' AS corps
    FROM "Analyse" a
    WHERE jsonb_exists(a."contenuComplet", 'reseaux_tweet_long')
    ORDER BY a."contenuComplet"->'reseaux_tweet_long'->>'date' DESC NULLS LAST
    LIMIT 1
  `;
  return introDe(lignes[0]?.corps ?? "");
}

// Génère le tweet long d'une fiche (deux essais au plus, voir
// genererTweetLongCore). `appeler` peut être remplacé (compteur d'appels du
// robot) ; par défaut, l'appel réel à Claude.
export function genererTweetLongReel(contenu, options) {
  const appeler = options.appeler ?? ((message) => appelerClaude(requeteTweetLong(message)));
  return lirePromptTweetLong().then((prompt) => genererTweetLongCore({ ...options, contenu, prompt, appeler }));
}
