import { prisma } from "./prisma.js";
import { estRetire } from "./candidats-retires.js";
import { appelerClaude, cleApiConfiguree } from "./claude-reel.js";
import { requeteTweetLong } from "./tweet-long.js";
import { introPrecedente, lirePromptTweetCourt, lirePromptTweetLong } from "./tweet-long-serveur.js";
import { requeteTweetCourt } from "./x-court.js";
import { publierFil, publierTweet } from "./publication-x.js";
import { envoyerAlerteTweetLong } from "./tweet-long-auto-alertes.js";

// Dépendances réelles du tweet long automatique (robots et /test/tweets) :
// la base, les fiches publiées, l'appel à Claude (même requête et même
// prompt que le bouton de /test/reseaux/<id>), Buffer et les e-mails.
// Lecture seule des fiches : le robot n'écrit jamais dans Analyse.

// Fiches publiées sur le site (jamais un brouillon), sans leur contenu, hors
// candidats retirés.
// `aReseaux` : la dernière analyse publiée a des textes réseaux (étape 3 ter),
// lu par Postgres sans rapatrier le contenu (formats carte, chiffre, tient).
// → [{ ficheId, candidat, titre, publieLe, aReseaux }]
async function listeFiches() {
  const [analyses, avecReseaux] = await Promise.all([
    prisma.analyse.findMany({
      where: { statut: "publie" },
      orderBy: { createdAt: "desc" },
      select: { id: true, propositionId: true, publieLe: true, createdAt: true, proposition: { select: { titre: true, candidat: { select: { nom: true } } } } },
    }),
    prisma.$queryRaw`SELECT id FROM "Analyse" WHERE statut = 'publie' AND jsonb_exists("contenuComplet", 'reseaux')`,
  ]);
  const ids = new Set(avecReseaux.map((l) => l.id));
  const vues = new Map();
  for (const a of analyses) {
    if (vues.has(a.propositionId)) continue;
    // Candidat retiré de la course (src/lib/candidats-retires.js) : ses fiches
    // archivées ne sont plus proposées aux robots X et Instagram.
    if (estRetire(a.proposition?.candidat?.nom)) continue;
    vues.set(a.propositionId, { ficheId: a.propositionId, candidat: a.proposition?.candidat?.nom ?? null, titre: a.proposition?.titre ?? null, publieLe: a.publieLe ?? a.createdAt ?? null, aReseaux: ids.has(a.id) });
  }
  return [...vues.values()];
}

// Une fiche publiée, avec son contenu. null si elle n'est pas (ou plus) publiée.
async function lireFiche(ficheId) {
  if (!Number.isInteger(ficheId)) return null;
  const p = await prisma.proposition.findUnique({
    where: { id: ficheId },
    select: {
      id: true,
      titre: true,
      slug: true,
      candidat: { select: { nom: true } },
      analyses: { where: { statut: "publie" }, orderBy: { createdAt: "desc" }, take: 1, select: { scoreFaisabilite: true, contenuComplet: true, publieLe: true } },
    },
  });
  const a = p?.analyses?.[0];
  if (!a) return null;
  const contenu = a.contenuComplet ?? {};
  return { ficheId: p.id, slug: p.slug ?? null, candidat: p.candidat?.nom ?? null, titre: p.titre ?? contenu.titre_fiche ?? null, contenu, score: a.scoreFaisabilite, publieLe: a.publieLe };
}

export const fichesServeur = { liste: listeFiches, lire: lireFiche };

export function dependancesServeur(extra = {}) {
  return {
    prisma,
    fiches: fichesServeur,
    appelerClaude: (message) => appelerClaude(requeteTweetLong(message)),
    lirePrompt: lirePromptTweetLong,
    // Format court : un appel par tweet, prompt data/prompt-tweet-court.md.
    appelerClaudeCourt: (message) => appelerClaude(requeteTweetCourt(message)),
    lirePromptCourt: lirePromptTweetCourt,
    introPrecedente,
    cleConfiguree: cleApiConfiguree(),
    publier: (donnees) => publierTweet(donnees),
    publierFil: (donnees) => publierFil(donnees),
    alerter: (d) => envoyerAlerteTweetLong(d),
    ...extra,
  };
}
