// Heure de Paris pour la publication automatique Instagram. Tout se calcule
// dans le fuseau Europe/Paris (Intl), jamais en UTC à décalage fixe : le
// passage à l'heure d'été (dernier dimanche de mars) et à l'heure d'hiver
// (dernier dimanche d'octobre) est donc pris en compte.
// Fonctions pures, testées par scripts/instagram.test.js.

export const FUSEAU = "Europe/Paris";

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

// "12:30" → 750 ; null si l'heure est illisible.
export function minutesDepuisHeure(texte) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(texte ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export const heureDepuisMinutes = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// "AAAA-MM-JJ" du lendemain (calendrier, sans fuseau).
export function jourSuivant(jour, n = 1) {
  const [a, m, j] = jour.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + n));
  return d.toISOString().slice(0, 10);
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

// Le robot tourne toutes les heures pile (« 0 * * * * ») et publie au premier
// passage où l'heure de Paris atteint l'heure réglée : 12:30 → passage de 13:00.
export const minutesDuPassage = (minutesReglees) => Math.ceil(minutesReglees / 60) * 60;

// Dates prévues des `nombre` premiers carrousels de la file (un par jour).
// Le premier part aujourd'hui si le passage du jour n'est pas encore venu et
// qu'aucun post n'est déjà parti aujourd'hui, sinon demain.
export function datesPrevues(nombre, { heurePublication = "12:30", maintenant = new Date(), dejaPublieAujourdhui = false } = {}) {
  const reglees = Math.min(minutesDepuisHeure(heurePublication) ?? 750, HEURE_MAX);
  const passage = minutesDuPassage(reglees);
  const p = partiesParis(maintenant);
  const dates = [];
  let jour = p.jour;
  if (!dejaPublieAujourdhui) {
    // Passage du jour, ou le prochain passage horaire s'il est déjà dépassé
    // (le robot publie à tout passage où l'heure réglée est atteinte).
    const duJour = instantParis(p.jour, passage);
    const prochain = new Date(Math.ceil(maintenant.getTime() / 3_600_000) * 3_600_000);
    const premier = duJour > prochain ? duJour : prochain;
    if (jourParis(premier) === p.jour) dates.push(premier);
  }
  while (dates.length < nombre) {
    jour = jourSuivant(jour);
    dates.push(instantParis(jour, passage));
  }
  return dates.slice(0, nombre);
}

// Heure réglable la plus tardive : 23:00 (le dernier passage du jour).
export const HEURE_MAX = 23 * 60;

// « samedi 28 novembre à 13:00 »
export function libelleDateParis(date) {
  const d = date instanceof Date ? date : new Date(date);
  const jour = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, weekday: "long", day: "numeric", month: "long" }).format(d);
  const heure = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, hour: "2-digit", minute: "2-digit" }).format(d);
  return `${jour} à ${heure}`;
}
