import { table } from "./instagram-memoire.js";

// Base en mémoire, au format du client Prisma, pour les trois tables des
// publications X automatiques (quatre formats) (src/lib/tweet-long-auto.js). Sert aux tests
// (scripts/tweet-long-auto.test.js) et à la démonstration locale de
// /test/tweets (TWEET_LONG_DEMO=1, hors Vercel) : jamais la vraie base.
// Même moteur que la base en mémoire d'Instagram : updateMany conditionnel
// atomique, index unique (jourParis, creneau) reproduit (P2002, NULL sans conflit).

let compteur = 0;

const defautsPublication = () => ({
        id: `tw${++compteur}`,
        ficheId: null,
        candidat: null,
        titre: null,
        format: "tweet_long",
        corps: "",
        texte: "",
        tweetsFil: null,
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
        avertissement: null,
        creeLe: new Date(),
        valideLe: null,
        tenteLe: null,
        publieLe: null,
});

export function creerBaseMemoireTweets({ publications = [], ignorees = [], reglages = null } = {}) {
  return {
    // Lignes de départ complétées par les valeurs par défaut (comme une
    // colonne DEFAULT : une ligne d'avant la migration a format = "tweet_long").
    tweetLongPublication: table(
      publications.map((p) => ({ ...defautsPublication(), ...p })),
      { defauts: defautsPublication, uniques: [["jourParis", "creneau"]] },
    ),
    tweetLongFicheIgnoree: table(ignorees, { cleId: "ficheId", defauts: () => ({ candidat: null, titre: null, raison: "", creeLe: new Date() }) }),
    tweetLongReglages: table(reglages ? [{ ...defautsReglages(), ...reglages }] : [], {
      defauts: defautsReglages,
      majAuto: "majLe",
    }),
    async $transaction(operations) {
      return Promise.all(operations);
    },
  };
}

function defautsReglages() {
  return { id: 1, actif: false, activeLe: null, creneaux: ["08:30", "12:30", "18:00", "21:00"], reserveCible: 12, seuilAlerte: 8, plafondGenerationsJour: 8, poidsFormats: { tweet_long: 25, carte: 25, chiffre: 25, tient: 25 }, imagesFormats: { tweet_long: false, carte: true, chiffre: true, tient: true }, generationsJour: null, generationsCompte: 0, alertePropositionsLe: null, alerteReserveLe: null, alerteStockLe: null, emailChaquePublication: false };
}
