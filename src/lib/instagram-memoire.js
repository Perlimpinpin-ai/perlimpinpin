// Base en mémoire, au format du client Prisma, limitée aux trois tables
// Instagram et aux requêtes qu'utilise le code (src/lib/instagram-robot.js,
// src/lib/instagram-programmation.js, page /test/instagram). Sert aux tests
// (scripts/instagram.test.js) et à la démonstration locale de /test/instagram
// (INSTAGRAM_DEMO=1, hors Vercel) : jamais la vraie base.
// Chaque opération est synchrone sous une promesse : un updateMany
// conditionnel est donc atomique, comme en SQL.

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

function table(lignes, { defauts = () => ({}), cleId = "id", majAuto = null } = {}) {
  const copie = (l) => (l ? { ...l, ...(Array.isArray(l.slides) ? { slides: [...l.slides] } : {}) } : null);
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
      Object.assign(ligne, data, majAuto ? { [majAuto]: new Date() } : {});
      return copie(ligne);
    },
    async updateMany({ where, data }) {
      const sel = lignes.filter((l) => correspond(l, where));
      for (const l of sel) Object.assign(l, data, majAuto ? { [majAuto]: new Date() } : {});
      return { count: sel.length };
    },
  };
}

let compteur = 0;

export function creerBaseMemoire({ publications = [], reglages = null, jeton = null } = {}) {
  const base = {
    instagramPublication: table(publications, {
      defauts: () => ({ id: `pub${++compteur}`, ficheId: null, candidat: null, titre: null, slides: [], statut: "en_attente", simulation: false, mediaId: null, permalink: null, erreur: null, creeLe: new Date(), tenteLe: null, publieLe: null, slidesSupprimeesLe: null }),
    }),
    instagramReglages: table(reglages ? [reglages] : [], { defauts: () => ({ id: 1, actif: false, heurePublication: "12:30", seuilAlerte: 3, jourVerrouille: null, alerteFileLe: null, alerteJetonLe: null }), majAuto: "majLe" }),
    instagramJeton: table(jeton ? [jeton] : [], { defauts: () => ({ id: 1, expireLe: null, renouveleLe: null, creeLe: new Date() }) }),
    async $transaction(operations) {
      return Promise.all(operations);
    },
  };
  return base;
}
