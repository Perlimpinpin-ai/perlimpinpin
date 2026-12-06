"use server";

import { prisma } from "@/lib/prisma";
import { isEditor } from "@/lib/test-auth";
import { cleApiConfiguree, lirePromptRecit } from "@/lib/claude-reel";
import { genererRecitReel, imagesRecentes, sauvegarder } from "@/lib/recit-serveur";
import { changerPhotoCore, estimerRecitCore, genererRecitPourFicheCore, regenererAvecRemarquesCore, revenirAuPrecedentCore } from "@/lib/recit-action-core";
import { photosTirage } from "@/lib/photos-candidats-serveur";
import { DEMO_ACTIVE, genererDemo, genererTweetLongDemo, ID_DEMO, prismaDemo } from "@/lib/carrousel-demo";
import { genererTweetLongReel, introPrecedente, lirePromptTweetLong } from "@/lib/tweet-long-serveur";
import { estimerTweetLongCore, genererTweetLongPourFicheCore } from "@/lib/tweet-long-action-core";

// Actions du carrousel détaillé de /test/reseaux/[id] : « Générer le
// carrousel détaillé » / « Générer à nouveau », « Régénérer avec ces
// remarques », « Revenir à la version précédente » (un seul appel à Claude
// par génération). Chaque action revérifie elle-même le mode édition
// (isEditor) : masquer un bouton ne protège rien. TEST_DRY_RUN=1 (Preview) :
// aucun appel payant. Durée maximale (300 s) réglée sur la page (maxDuration).
// Identifiant « demo » (hors production) : démonstration locale sur un
// fichier, modèle simulé, jamais la base (src/lib/carrousel-demo.js).

// Dépendances de la vraie fiche, ou de la démonstration locale.
function dependances(propositionId, brouillon) {
  if (propositionId === ID_DEMO) {
    if (!DEMO_ACTIVE) return null;
    return { id: 1, brouillon: true, prisma: prismaDemo(), dryRun: false, cleConfiguree: true, generer: genererDemo, sauvegarder: async () => null, imagesRecentes: null, photos: photosTirage("mesure") };
  }
  return {
    id: Number(propositionId),
    brouillon: Boolean(brouillon),
    prisma,
    dryRun: process.env.TEST_DRY_RUN === "1",
    cleConfiguree: cleApiConfiguree(),
    generer: genererRecitReel(),
    sauvegarder,
    imagesRecentes,
    // Tirage des photos : les dossiers préparés présents sur le disque, moins les écartées.
    photos: photosTirage("mesure"),
  };
}

const INTROUVABLE = { ok: false, erreur: "Fiche introuvable." };

async function protege(fn) {
  try {
    return await fn();
  } catch (error) {
    return { ok: false, erreur: `Erreur inattendue : ${error.message}` };
  }
}

export async function estimerRecitAction(propositionId, brouillon = false, remarque = null, cible = null) {
  const d = dependances(propositionId, brouillon);
  if (!d) return INTROUVABLE;
  return protege(() => estimerRecitCore(d.id, { brouillon: d.brouillon, isEditor, prisma: d.prisma, lirePrompt: lirePromptRecit, remarque, cible }));
}

export async function genererRecitAction(propositionId, brouillon = false) {
  const d = dependances(propositionId, brouillon);
  if (!d) return INTROUVABLE;
  return protege(() => genererRecitPourFicheCore(d.id, { ...d, isEditor }));
}

export async function regenererAvecRemarquesAction(propositionId, brouillon = false, remarque = "", cible = "toutes") {
  const d = dependances(propositionId, brouillon);
  if (!d) return INTROUVABLE;
  return protege(() => regenererAvecRemarquesCore(d.id, { ...d, isEditor, remarque, cible }));
}

export async function changerPhotoAction(propositionId, brouillon = false) {
  const d = dependances(propositionId, brouillon);
  if (!d) return INTROUVABLE;
  return protege(() => changerPhotoCore(d.id, { ...d, isEditor }));
}

export async function revenirAuPrecedentAction(propositionId, brouillon = false) {
  const d = dependances(propositionId, brouillon);
  if (!d) return INTROUVABLE;
  return protege(() => revenirAuPrecedentCore(d.id, { ...d, isEditor }));
}

// --- Tweet long (section 5) : son propre prompt, son propre appel ---------------------
// Prompt, introduction précédente et génération : src/lib/tweet-long-serveur.js
// (partagé avec le robot du tweet long automatique).

function dependancesTweetLong(propositionId, brouillon) {
  if (propositionId === ID_DEMO) {
    if (!DEMO_ACTIVE) return null;
    return { id: 1, brouillon: true, prisma: prismaDemo(), dryRun: false, cleConfiguree: true, generer: genererTweetLongDemo, sauvegarder: async () => null, introPrecedente: async () => "" };
  }
  return {
    id: Number(propositionId),
    brouillon: Boolean(brouillon),
    prisma,
    dryRun: process.env.TEST_DRY_RUN === "1",
    cleConfiguree: cleApiConfiguree(),
    generer: genererTweetLongReel,
    sauvegarder: (ligne) => sauvegarder(ligne, "tweet-long"),
    introPrecedente,
  };
}

export async function estimerTweetLongAction(propositionId, brouillon = false) {
  const d = dependancesTweetLong(propositionId, brouillon);
  if (!d) return INTROUVABLE;
  return protege(() => estimerTweetLongCore(d.id, { brouillon: d.brouillon, isEditor, prisma: d.prisma, lirePrompt: lirePromptTweetLong }));
}

export async function genererTweetLongAction(propositionId, brouillon = false) {
  const d = dependancesTweetLong(propositionId, brouillon);
  if (!d) return INTROUVABLE;
  return protege(() => genererTweetLongPourFicheCore(d.id, { ...d, isEditor }));
}
