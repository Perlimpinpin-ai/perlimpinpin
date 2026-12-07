// Base en mémoire, au format du client Prisma, limitée aux trois tables
// Instagram et aux requêtes qu'utilise le code (src/lib/instagram-robot.js,
// src/lib/instagram-programmation.js, page /test/instagram). Sert aux tests
// (scripts/instagram.test.js) et à la démonstration locale de /test/instagram
// (INSTAGRAM_DEMO=1, hors Vercel) : jamais la vraie base.
// Chaque opération est synchrone sous une promesse : un updateMany
// conditionnel est donc atomique, comme en SQL. L'index unique
// (jourParis, creneau) est reproduit (erreur P2002), NULL n'entrant pas en
// conflit, comme dans PostgreSQL.
// table() est aussi reprise par src/lib/tweet-long-auto-memoire.js (robot du tweet long X).

function correspond(ligne, where = {}) {
  return Object.entries(where).every(([cle, cond]) => {
    if (cle === "OR") return cond.some((w) => correspond(ligne, w));
    if (cle === "AND") return cond.every((w) => correspond(ligne, w));
    const v = ligne[cle];
    if (cond === null) return v === null || v === undefined;
    if (cond instanceof Date) return v instanceof Date && v.getTime() === cond.getTime();
    if (typeof cond === "object") {
      return Object.entries(cond).every(([op, x]) => {
        const a = v instanceof Date ? v.getTime() : v;
        const b = x instanceof Date ? x.getTime() : x;
        if (op === "in") return x.includes(v);
        if (op === "not") return x === null ? v !== null && v !== undefined : v !== x;
        if (v === null || v === undefined) return false;
        if (op === "gte") return a >= b;
        if (op === "gt") return a > b;
        if (op === "lte") return a <= b;
        if (op === "lt") return a < b;
        throw new Error(`opérateur non géré : ${op}`);
      });
    }
    return v === cond;
  });
}

function trier(lignes, orderBy) {
  if (!orderBy) return lignes;
  const [[cle, sens]] = Object.entries(Array.isArray(orderBy) ? orderBy[0] : orderBy);
  return [...lignes].sort((a, b) => {
    const x = a[cle] instanceof Date ? a[cle].getTime() : a[cle];
    const y = b[cle] instanceof Date ? b[cle].getTime() : b[cle];
    return (x > y ? 1 : x < y ? -1 : 0) * (sens === "desc" ? -1 : 1);
  });
}

function erreurUnique() {
  const e = new Error("Unique constraint failed");
  e.code = "P2002";
  return e;
}

const valeurCle = (v) => (v instanceof Date ? v.getTime() : v);

export function table(lignes, { defauts = () => ({}), cleId = "id", majAuto = null, uniques = [] } = {}) {
  const copie = (l) => (l ? { ...l, ...(Array.isArray(l.slides) ? { slides: [...l.slides] } : {}), ...(Array.isArray(l.creneaux) ? { creneaux: [...l.creneaux] } : {}) } : null);
  // Vérifie les index uniques pour `candidates` (lignes après modification).
  function verifierUniques(candidates) {
    for (const champs of uniques) {
      const vues = new Set();
      for (const l of candidates) {
        const valeurs = champs.map((c) => l[c]);
        if (valeurs.some((v) => v === null || v === undefined)) continue;
        const cle = JSON.stringify(valeurs.map(valeurCle));
        if (vues.has(cle)) throw erreurUnique();
        vues.add(cle);
      }
    }
  }
  return {
    lignes,
    async findUnique({ where }) {
      return copie(lignes.find((l) => correspond(l, where)) ?? null);
    },
    async findFirst({ where, orderBy } = {}) {
      return copie(trier(lignes.filter((l) => correspond(l, where)), orderBy)[0] ?? null);
    },
    async findMany({ where, orderBy, take } = {}) {
      const r = trier(lignes.filter((l) => correspond(l, where)), orderBy).map(copie);
      return take ? r.slice(0, take) : r;
    },
    async count({ where } = {}) {
      return lignes.filter((l) => correspond(l, where)).length;
    },
    async aggregate({ where, _max, _min }) {
      const sel = lignes.filter((l) => correspond(l, where));
      const r = {};
      if (_max) r._max = Object.fromEntries(Object.keys(_max).map((k) => [k, sel.length ? Math.max(...sel.map((l) => l[k])) : null]));
      if (_min) r._min = Object.fromEntries(Object.keys(_min).map((k) => [k, sel.length ? Math.min(...sel.map((l) => l[k])) : null]));
      return r;
    },
    async create({ data }) {
      const ligne = { ...defauts(), ...data };
      if (lignes.some((l) => l[cleId] === ligne[cleId])) throw erreurUnique();
      verifierUniques([...lignes, ligne]);
      if (majAuto) ligne[majAuto] = new Date();
      lignes.push(ligne);
      return copie(ligne);
    },
    async update({ where, data }) {
      const ligne = lignes.find((l) => correspond(l, where));
      if (!ligne) {
        const e = new Error("Record to update not found");
        e.code = "P2025";
        throw e;
      }
      verifierUniques(lignes.map((l) => (l === ligne ? { ...l, ...data } : l)));
      Object.assign(ligne, data, majAuto ? { [majAuto]: new Date() } : {});
      return copie(ligne);
    },
    async updateMany({ where, data }) {
      const sel = lignes.filter((l) => correspond(l, where));
      verifierUniques(lignes.map((l) => (sel.includes(l) ? { ...l, ...data } : l)));
      for (const l of sel) Object.assign(l, data, majAuto ? { [majAuto]: new Date() } : {});
      return { count: sel.length };
    },
    async deleteMany({ where } = {}) {
      const sel = lignes.filter((l) => correspond(l, where));
      for (const l of sel) lignes.splice(lignes.indexOf(l), 1);
      return { count: sel.length };
    },
  };
}

let compteur = 0;

const REGLAGES_MEMOIRE = () => ({
  id: 1,
  actif: false,
  activeLe: null,
  creneaux: ["10:00", "18:00"],
  seuilAlerte: 6,
  alerteFileLe: null,
  remplissageAuto: false,
  reserveCible: 4,
  generationsMaxParJour: 6,
  generationsJour: null,
  generationsCompte: 0,
  coutJour: 0,
  relancesMaxParJour: 12,
  relancesJour: null,
  relancesCompte: 0,
  vetoEnvoyeLe: null,
  alerteStockLe: null,
  alerteStockBasLe: null,
  alertePlafondLe: null,
});

export function creerBaseMemoire({ publications = [], reglages = null, ignorees = [] } = {}) {
  return {
    instagramPublication: table(publications, {
      defauts: () => ({ id: `pub${++compteur}`, ficheId: null, candidat: null, titre: null, slides: [], statut: "en_attente", jourParis: null, creneau: null, simulation: false, mediaId: null, permalink: null, erreur: null, creeLe: new Date(), tenteLe: null, publieLe: null, slidesSupprimeesLe: null, origine: "manuel", cout: 0, nbGenerations: 0 }),
      uniques: [["jourParis", "creneau"]],
    }),
    instagramReglages: table(reglages ? [{ ...REGLAGES_MEMOIRE(), ...reglages }] : [], { defauts: REGLAGES_MEMOIRE, majAuto: "majLe" }),
    instagramFicheIgnoree: table(ignorees, { defauts: () => ({ id: `ign${++compteur}`, candidat: null, titre: null, creeLe: new Date() }), uniques: [["ficheId"]] }),
    async $transaction(operations) {
      return Promise.all(operations);
    },
  };
}
