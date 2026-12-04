import { prisma } from "./prisma.js";
import { appelerClaude, cleApiConfiguree } from "./claude-reel.js";
import { requeteTweetLong } from "./tweet-long.js";
import { introPrecedente, lirePromptTweetLong } from "./tweet-long-serveur.js";
import { publierTweet } from "./publication-x.js";
import { envoyerAlerteTweetLong } from "./tweet-long-auto-alertes.js";

// Dépendances réelles du tweet long automatique (robots et /test/tweets) :
// la base, les fiches publiées, l'appel à Claude (même requête et même
// prompt que le bouton de /test/reseaux/<id>), Buffer et les e-mails.
// Lecture seule des fiches : le robot n'écrit jamais dans Analyse.

// Fiches publiées sur le site (jamais un brouillon), sans leur contenu.
// → [{ ficheId, candidat, titre, publieLe }]
async function listeFiches() {
  const analyses = await prisma.analyse.findMany({
    where: { statut: "publie" },
    orderBy: { createdAt: "desc" },
    select: { propositionId: true, publieLe: true, createdAt: true, proposition: { select: { titre: true, candidat: { select: { nom: true } } } } },
  });
  const vues = new Map();
  for (const a of analyses) {
    if (vues.has(a.propositionId)) continue;
    vues.set(a.propositionId, { ficheId: a.propositionId, candidat: a.proposition?.candidat?.nom ?? null, titre: a.proposition?.titre ?? null, publieLe: a.publieLe ?? a.createdAt ?? null });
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
    introPrecedente,
    cleConfiguree: cleApiConfiguree(),
    publier: (donnees) => publierTweet(donnees),
    alerter: (d) => envoyerAlerteTweetLong(d),
    ...extra,
  };
}
