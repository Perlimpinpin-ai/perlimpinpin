// Heure de Paris et créneaux de publication (robots Instagram et tweet long X).
// Tout se calcule dans le fuseau Europe/Paris (Intl), jamais en UTC à décalage
// fixe : le passage à l'heure d'été (dernier dimanche de mars) et à l'heure
// d'hiver (dernier dimanche d'octobre) est donc pris en compte.
// Fonctions pures, testées par scripts/instagram.test.js et scripts/tweet-long-auto.test.js.

export const FUSEAU = "Europe/Paris";
export const CRENEAUX_DEFAUT = ["10:00", "18:00"];

const formateur = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSEAU,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

// { jour: "AAAA-MM-JJ", heure, minute, minutes } à Paris pour cet instant.
export function partiesParis(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const p = Object.fromEntries(formateur.formatToParts(d).map((x) => [x.type, x.value]));
  const heure = Number(p.hour);
  const minute = Number(p.minute);
  return { jour: `${p.year}-${p.month}-${p.day}`, heure, minute, seconde: Number(p.second), minutes: heure * 60 + minute };
}

export const jourParis = (date = new Date()) => partiesParis(date).jour;

// Colonne InstagramPublication.jourParis (@db.Date) : minuit UTC du jour.
export const dateDuJour = (jour) => new Date(`${jour}T00:00:00.000Z`);
export const jourDeDate = (date) => (date ? new Date(date).toISOString().slice(0, 10) : null);

// "10:00" → 600 ; null si l'heure est illisible.
export function minutesDepuisHeure(texte) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(texte ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export const heureDepuisMinutes = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// Créneaux lisibles, normalisés ("9:00" → "09:00"), sans doublon, triés.
export function normaliserCreneaux(creneaux) {
  const minutes = (Array.isArray(creneaux) ? creneaux : []).map(minutesDepuisHeure).filter((m) => m !== null);
  return [...new Set(minutes)].sort((a, b) => a - b).map(heureDepuisMinutes);
}

// "AAAA-MM-JJ" du lendemain (calendrier, sans fuseau).
export function jourSuivant(jour, n = 1) {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, j + n)).toISOString().slice(0, 10);
}

// Instant (Date) correspondant à l'heure murale `minutes` du jour `jour` à
// Paris. Décalage relu à l'instant trouvé (deux passes) : correct de part et
// d'autre d'un changement d'heure.
export function instantParis(jour, minutes) {
  const [a, m, j] = jour.split("-").map(Number);
  const mural = Date.UTC(a, m - 1, j, Math.floor(minutes / 60), minutes % 60);
  let instant = mural;
  for (let i = 0; i < 2; i++) {
    const p = partiesParis(new Date(instant));
    const [pa, pm, pj] = p.jour.split("-").map(Number);
    const lu = Date.UTC(pa, pm - 1, pj, p.heure, p.minute);
    instant += mural - lu;
  }
  return new Date(instant);
}

// Créneau à servir à cet instant : le DERNIER créneau du jour déjà passé
// (heure de Paris), ou null s'il n'y en a pas encore. Pas de rattrapage : à
// 18:05, c'est 18:00, même si 10:00 n'a pas été servi.
// → { jour, creneau, precedents: [créneaux du jour antérieurs], dernierDuJour }
export function creneauCourant(creneaux, maintenant = new Date()) {
  const liste = normaliserCreneaux(creneaux);
  const p = partiesParis(maintenant);
  const passes = liste.filter((c) => minutesDepuisHeure(c) <= p.minutes);
  if (!passes.length) return { jour: p.jour, creneau: null, precedents: [], dernierDuJour: false };
  const creneau = passes.at(-1);
  return { jour: p.jour, creneau, precedents: passes.slice(0, -1), dernierDuJour: creneau === liste.at(-1) };
}

// Suite des créneaux à venir, à partir du créneau courant (inclus : encore
// servable s'il n'est pas pris) : [{ jour, creneau }]. `occupes` : Set de
// "jour|creneau" déjà pris (publié, en échec, non servi…), sautés.
export function prochainsCreneaux(nombre, { creneaux, maintenant = new Date(), occupes = new Set() }) {
  const liste = normaliserCreneaux(creneaux);
  if (!liste.length || nombre <= 0) return [];
  const { jour, creneau } = creneauCourant(liste, maintenant);
  const resultat = [];
  const debut = creneau ? liste.indexOf(creneau) : 0;
  for (const c of liste.slice(debut)) if (!occupes.has(`${jour}|${c}`)) resultat.push({ jour, creneau: c });
  for (let j = jourSuivant(jour); resultat.length < nombre; j = jourSuivant(j)) {
    for (const c of liste) if (!occupes.has(`${j}|${c}`)) resultat.push({ jour: j, creneau: c });
  }
  return resultat.slice(0, nombre);
}

// « jeu. 10 déc. 10h » (« 10h30 » si les minutes ne sont pas nulles).
export function libelleCreneau({ jour, creneau }) {
  const d = instantParis(jour, minutesDepuisHeure(creneau) ?? 0);
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, weekday: "short", day: "numeric", month: "short" }).format(d);
  const [h, m] = creneau.split(":");
  return `${date} ${Number(h)}h${m === "00" ? "" : m}`;
}

// « samedi 28 novembre à 13:00 »
export function libelleDateParis(date) {
  const d = date instanceof Date ? date : new Date(date);
  const jour = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, weekday: "long", day: "numeric", month: "long" }).format(d);
  const heure = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, hour: "2-digit", minute: "2-digit" }).format(d);
  return `${jour} à ${heure}`;
}
