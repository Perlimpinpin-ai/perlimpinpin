import { table } from "./instagram-memoire.js";

// Base en mémoire, au format du client Prisma, pour les trois tables du
// tweet long automatique (src/lib/tweet-long-auto.js). Sert aux tests
// (scripts/tweet-long-auto.test.js) et à la démonstration locale de
// /test/tweets (TWEET_LONG_DEMO=1, hors Vercel) : jamais la vraie base.
// Même moteur que la base en mémoire d'Instagram : updateMany conditionnel
// atomique, index unique (jourParis, creneau) reproduit (P2002, NULL sans conflit).

let compteur = 0;

export function creerBaseMemoireTweets({ publications = [], ignorees = [], reglages = null } = {}) {
  return {
    tweetLongPublication: table(publications, {
      defauts: () => ({
        id: `tw${++compteur}`,
        ficheId: null,
        candidat: null,
        titre: null,
        corps: "",
        texte: "",
        imageUrl: null,
        statut: "propose",
        ordre: null,
        avertissements: [],
        cout: 0,
        nbGenerations: 0,
        jourParis: null,
        creneau: null,
        bufferPostId: null,
        lienX: null,
        sansImage: false,
        erreur: null,
        creeLe: new Date(),
        valideLe: null,
        tenteLe: null,
        publieLe: null,
      }),
      uniques: [["jourParis", "creneau"]],
    }),
    tweetLongFicheIgnoree: table(ignorees, { cleId: "ficheId", defauts: () => ({ candidat: null, titre: null, raison: "", creeLe: new Date() }) }),
    tweetLongReglages: table(reglages ? [reglages] : [], {
      defauts: () => ({ id: 1, actif: false, activeLe: null, creneaux: ["10:00", "18:00"], reserveCible: 6, seuilAlerte: 6, plafondGenerationsJour: 8, generationsJour: null, generationsCompte: 0, alertePropositionsLe: null, alerteReserveLe: null, alerteStockLe: null }),
      majAuto: "majLe",
    }),
    async $transaction(operations) {
      return Promise.all(operations);
    },
  };
}
