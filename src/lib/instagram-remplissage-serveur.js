import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { put } from "@vercel/blob";
import { prisma } from "./prisma.js";
import { appelerClaude, cleApiConfiguree } from "./claude-reel.js";
import { reponseDepuisRecit } from "./recit.js";
import { recitDe } from "./carrousel-serveur.js";
import { ILLUSTRATIONS } from "./illustrations.js";
import { licenceConnue } from "./credits-photos.js";
import { genererRecitPourFicheCore } from "./recit-action-core.js";
import { genererRecitReel, imagesRecentes, sauvegarder } from "./recit-serveur.js";
import { photosTirage } from "./photos-candidats-serveur.js";
import { fichesServeur } from "./tweet-long-auto-serveur.js";
import { cheminBlob, convertirSlide } from "./instagram-programmation.js";
import { envoyerAlerteInstagram } from "./instagram-alertes.js";
import { imageSlideDetaillee } from "../app/api/carrousel/[id]/rendu-detaille.js";

// Dépendances réelles du remplissage automatique de la file Instagram
// (src/lib/instagram-remplissage.js), branchées par /api/cron/instagram :
//   - fiches publiées sur le site : la même liste que le tweet long automatique ;
//   - carrousel détaillé : recitDe (comme la page /test/reseaux/<id> et la
//     route des images), génération par genererRecitPourFicheCore (même
//     fonction, même prompt, mêmes contrôles et même écriture que le bouton
//     « Générer le carrousel détaillé ») ;
//   - slides : rendu PNG par imageSlideDetaillee (même rendu que
//     /api/carrousel/<id>), puis JPEG 1080×1350 et Vercel Blob, comme le
//     bouton « Programmer sur Instagram ».
// Appel à Claude réel en production seulement. En Preview et en local, il est
// SIMULÉ (aucun appel payant) : la réponse rejoue le carrousel déjà rangé dans
// la fiche, et rien n'est écrit dans Analyse.

export const nouvelId = () => `ig${randomBytes(12).toString("hex")}`;

// Images de thème que le robot peut utiliser : licence connue (et auteur
// connu si elle impose une attribution). Une image retenue à la génération
// qui n'y est pas est remplacée par une autre de la banque, ou la couverture
// part sans image de thème (papier jaune seul).
export const illustrationsRobot = (liste = ILLUSTRATIONS) => liste.filter(licenceConnue);
export const appelReel = (env = process.env) => env.VERCEL_ENV === "production";

async function lireFicheEtAnalyse(ficheId) {
  if (!Number.isInteger(ficheId)) return null;
  const p = await prisma.proposition.findUnique({
    where: { id: ficheId },
    select: {
      id: true,
      titre: true,
      texteOriginal: true,
      theme: true,
      candidat: { select: { nom: true, photoUrl: true } },
      analyses: { where: { statut: "publie" }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true, statut: true, scoreFaisabilite: true, contenuComplet: true, publieLe: true, updatedAt: true } },
    },
  });
  const analyse = p?.analyses?.[0];
  return analyse ? { proposition: p, analyse } : null;
}

// Analyse dont l'écriture est simulée (hors production) : genererRecitPourFicheCore
// croit écrire, le contenu est gardé en mémoire pour le rendu des slides.
function prismaSansEcritureAnalyse(contenus) {
  return new Proxy(prisma, {
    get(cible, cle) {
      if (cle !== "analyse") return cible[cle];
      const analyse = cible.analyse;
      return new Proxy(analyse, {
        get(a, methode) {
          if (methode === "updateMany") {
            return async ({ where, data }) => {
              contenus.set(where.id, data.contenuComplet);
              return { count: 1 };
            };
          }
          const v = a[methode];
          return typeof v === "function" ? v.bind(a) : v;
        },
      });
    },
  });
}

export function dependancesRemplissage({ env = process.env, alerter = (d) => envoyerAlerteInstagram(d), log = console } = {}) {
  const reel = appelReel(env);
  const contenusSimules = new Map();
  const recitsLus = new Map();

  async function lire(ficheId) {
    const f = await lireFicheEtAnalyse(ficheId);
    if (!f) return null;
    const { proposition, analyse } = f;
    const contenu = contenusSimules.get(analyse.id) ?? analyse.contenuComplet ?? {};
    const a = { ...analyse, contenuComplet: contenu };
    recitsLus.set(ficheId, contenu.reseaux_recit ?? null);
    return { ficheId, candidat: proposition.candidat?.nom ?? null, titre: proposition.titre ?? contenu.titre_fiche ?? null, contenu, publieLe: analyse.publieLe, proposition, analyse: a, carrousel: recitDe(proposition, a, { illustrations: illustrationsRobot() }) };
  }

  // Simulation : la « réponse du modèle » rejoue le carrousel déjà rangé.
  async function appelSimule(_corps, { ficheId } = {}) {
    const recit = recitsLus.get(ficheId);
    if (!recit) throw new Error("Simulation (hors production) : pas de carrousel détaillé existant à rejouer, aucun appel payant.");
    return { texte: JSON.stringify(reponseDepuisRecit(recit)), usage: { input_tokens: 0, output_tokens: 0 } };
  }

  return {
    prisma,
    fiches: fichesServeur,
    cleConfiguree: reel ? cleApiConfiguree() : true,
    appelerClaude: reel ? (corps) => appelerClaude(corps) : appelSimule,
    nouvelId,
    alerter,
    log,
    carrousels: {
      lire,
      generer: (ficheId, { appeler }) =>
        genererRecitPourFicheCore(ficheId, {
          brouillon: false,
          // Robot protégé par CRON_SECRET : pas de session d'édition.
          isEditor: async () => true,
          prisma: reel ? prisma : prismaSansEcritureAnalyse(contenusSimules),
          dryRun: false,
          cleConfiguree: true,
          generer: genererRecitReel({ appeler: (corps) => appeler(corps) }),
          sauvegarder,
          imagesRecentes,
          photos: photosTirage("mesure"),
          illustrations: illustrationsRobot(),
        }),
      // Rendu, JPEG et dépôt de chaque slide → [{ url, largeur, hauteur }].
      async deposer(fiche, id) {
        const slides = [];
        for (const slide of fiche.carrousel.slides) {
          const image = await imageSlideDetaillee({ proposition: fiche.proposition, carrousel: fiche.carrousel, slide });
          const { jpeg, largeur, hauteur } = await convertirSlide(sharp, Buffer.from(await image.arrayBuffer()));
          const blob = await put(cheminBlob(id, slides.length + 1), jpeg, { access: "public", contentType: "image/jpeg", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 31_536_000 });
          slides.push({ url: blob.url, largeur, hauteur });
        }
        return slides;
      },
    },
  };
}
