import { creneauCourant, dateDuJour, instantParis, jourDeDate, jourParis, minutesDepuisHeure, normaliserCreneaux, partiesParis, prochainsCreneaux } from "./creneaux.js";
import { articleDepuisFiche, assemblerTweetLong, controlerTweetLong, genererTweetLongCore, handleTweetLong, introDe, lignesPastille, LIGNE_ANALYSE, VERSION_PROMPT_TWEET_LONG } from "./tweet-long.js";
import { lienAnalyse, longueurX } from "./reseaux.js";
import { erreurAuthentification, masquerSecrets } from "./publication-x.js";
import { aContenuPour, choisirDansLaFile, controlerFormatReseaux, estFormat, FORMAT_COURT, FORMATS_X, gabaritsReseaux, IMAGES_DEFAUT, imagePublication, JOURS_ENTRE_FICHE, libelleFormat, normaliserPoids, ordreDePublicationMixte, POIDS_DEFAUT, tirerFormat, urlImageFormat } from "./x-formats.js";
import { construireMessageCourt, controlerTweetCourt, CRENEAUX_COURTS_DEFAUT, estVariante, fichesEligiblesCourt, libelleCourt, lireReponseCourt, normaliserPoidsVariantes, POIDS_VARIANTES_DEFAUT, tirerFicheCourt, tirerVariante, VARIANTES_COURT } from "./x-court.js";
import { coutClaude } from "./reel-generation.js";

// Publications X automatiques sur @PerlimpinpinAI, en QUATRE formats
// (src/lib/x-formats.js : tweet long, carte + fil de 4 tweets, chiffre,
// tient / tient pas) : quatre par jour (08:30, 12:30, 18:00 et 21:00 heure
// de Paris par défaut), file validée par Arno sur /test/tweets, publication
// par Buffer (src/lib/publication-x.js).
//
//   - Robot de préparation (/api/cron/tweet-long-preparation, toutes les
//     heures, de 7h à 22h) : garde `reserveCible` posts proposés ou validés
//     d'avance, au plus 3 nouveaux par passage ; format tiré au hasard selon
//     les poids des réglages, jamais celui de la proposition précédente ;
//     chaque couple (fiche, format) une seule fois. Seul le tweet long appelle
//     Claude (`plafondGenerationsJour` appels par jour). Statut « propose » :
//     rien ne part sans validation.
//   - Robot de publication (/api/cron/tweet-long, toutes les 30 minutes) :
//     sert le dernier créneau du jour déjà passé avec le premier post
//     « valide » de la file qui respecte les règles (candidat différent de la
//     publication précédente, fiche pas publiée depuis moins de 3 jours),
//     sans rattrapage, avec le même verrou que le robot Instagram
//     (updateMany conditionnel + index unique (jourParis, creneau)).
//
// Toutes les dépendances (prisma, fiches, appel à Claude, Buffer, horloge,
// e-mails) sont injectées : testé sans réseau ni base par
// scripts/tweet-long-auto.test.js (base en mémoire,
// src/lib/tweet-long-auto-memoire.js). Le score n'est jamais écrit par le
// modèle : la fin fixe (lien, signature) est ajoutée par le code
// (assemblerTweetLong), le score reste sur la carte jointe.

export const STATUTS = ["propose", "valide", "en_cours", "publie", "simule", "echec", "rejete", "non_servi"];
export const DANS_LA_FILE = ["propose", "valide", "en_cours"];
export const EN_COURS_MAX_MS = 10 * 60 * 1000;
export const CRENEAUX_X_DEFAUT = ["08:30", "12:30", "18:00", "21:00"];
// Format court (src/lib/x-court.js) : 3 créneaux à part, réserve à part
// (9 = 3 jours, alerte sous 6 = 2 jours), lien en réponse coché. Le plafond
// d'appels à Claude passe de 8 à 11 (3 tweets courts par jour).
export const REGLAGES_COURT_DEFAUT = { creneauxCourts: CRENEAUX_COURTS_DEFAUT, poidsVariantesCourt: POIDS_VARIANTES_DEFAUT, lienEnReponseCourt: true, reserveCibleCourt: 9, seuilAlerteCourt: 6, joursEntreFiche: JOURS_ENTRE_FICHE };
export const REGLAGES_DEFAUT = { actif: false, creneaux: CRENEAUX_X_DEFAUT, reserveCible: 12, seuilAlerte: 8, plafondGenerationsJour: 11, poidsFormats: POIDS_DEFAUT, imagesFormats: IMAGES_DEFAUT, ...REGLAGES_COURT_DEFAUT, emailChaquePublication: false };
export const CRENEAUX_MAX = 8;
export const PAR_PASSAGE = 3;
// Tweets courts préparés au plus par passage, et fiches essayées au plus.
export const PAR_PASSAGE_COURT = 2;
const ESSAIS_COURT = 6;
export const HEURE_DEBUT_PREPARATION = 7;
export const HEURE_FIN_PREPARATION = 22;
export const JOURS_RECENTES = 7;
// Le mail « tweets à relire » part une fois la réserve remplie, ou à partir de midi.
export const HEURE_MAIL_RELECTURE = 12;
// Couples (fiche, format) essayés au plus par passage, et temps maximal (maxDuration : 300 s).
const ESSAIS_PAR_PASSAGE = 12;
const DUREE_MAX_PREPARATION_MS = 200_000;
// Cibles des trois avertissements mis en évidence à la relecture.
export const CORPS_MIN_ROBOT = 600;
export const CORPS_MAX_ROBOT = 1800;
export const RAISON_REJET = "rejetée par Arno";

export const publicationAutorisee = (env = process.env) => env.VERCEL_ENV === "production";
export const modeSimulation = (env = process.env) => env.TWEET_LONG_DRY_RUN === "1";

const estUnique = (error) => error?.code === "P2002";
const T = (prisma) => prisma.tweetLongPublication;

export const urlCarte = (ficheId) => urlImageFormat("tweet_long", ficheId);

// ─── Réglages ─────────────────────────────────────────────────────────────────

export async function lireReglages(prisma) {
  const ligne = await prisma.tweetLongReglages.findUnique({ where: { id: 1 } });
  if (ligne) return ligne;
  try {
    return await prisma.tweetLongReglages.create({ data: { id: 1, ...REGLAGES_DEFAUT } });
  } catch (error) {
    if (!estUnique(error)) throw error;
    return prisma.tweetLongReglages.findUnique({ where: { id: 1 } });
  }
}

const entier = (v, min, max) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

// Le robot de publication passe toutes les 30 minutes (à l'heure pile et à la
// demie) : un créneau tombe sur :00 ou :30, un seul par demi-heure (les
// doublons sont fusionnés par normaliserCreneaux).
// Champs du format court absents (ancien appel) : valeurs par défaut.
export function validerReglages({ actif, creneaux, reserveCible, seuilAlerte, plafondGenerationsJour, poidsFormats, imagesFormats, emailChaquePublication, ...court }) {
  const bruts = (Array.isArray(creneaux) ? creneaux : []).map((c) => String(c ?? "").trim()).filter(Boolean);
  if (!bruts.length) return { erreur: "Au moins un créneau." };
  const illisible = bruts.find((c) => minutesDepuisHeure(c) === null);
  if (illisible) return { erreur: `Créneau illisible : « ${illisible} » (HH:MM attendu).` };
  const liste = normaliserCreneaux(bruts);
  if (liste.length > CRENEAUX_MAX) return { erreur: `${CRENEAUX_MAX} créneaux au plus.` };
  const horsDemi = liste.find((c) => minutesDepuisHeure(c) % 30 !== 0);
  if (horsDemi) return { erreur: `Créneau ${horsDemi} : à l’heure pile ou à la demie (le robot passe toutes les 30 minutes).` };
  const poidsBruts = poidsFormats && typeof poidsFormats === "object" ? poidsFormats : POIDS_DEFAUT;
  const poids = {};
  for (const f of FORMATS_X) {
    const n = entier(poidsBruts[f], 0, 100);
    if (n === null) return { erreur: `Poids du format « ${libelleFormat(f)} » : un nombre entier entre 0 et 100.` };
    poids[f] = n;
  }
  if (!Object.values(poids).some((n) => n > 0)) return { erreur: "Au moins un format avec un poids supérieur à 0." };
  const imagesBrutes = imagesFormats && typeof imagesFormats === "object" ? imagesFormats : IMAGES_DEFAUT;
  const images = Object.fromEntries(FORMATS_X.map((f) => [f, Boolean(imagesBrutes[f])]));
  const reserve = entier(reserveCible, 0, 50);
  if (reserve === null) return { erreur: "Réserve cible : un nombre entier entre 0 et 50." };
  const seuil = entier(seuilAlerte, 0, 100);
  if (seuil === null) return { erreur: "Seuil d’alerte : un nombre entier entre 0 et 100." };
  const plafond = entier(plafondGenerationsJour, 0, 50);
  if (plafond === null) return { erreur: "Plafond de générations : un nombre entier entre 0 et 50." };
  const c = validerReglagesCourt(court, liste);
  if (c.erreur) return c;
  return { donnees: { actif: Boolean(actif), creneaux: liste, reserveCible: reserve, seuilAlerte: seuil, plafondGenerationsJour: plafond, poidsFormats: poids, imagesFormats: images, ...c.donnees, emailChaquePublication: Boolean(emailChaquePublication) } };
}

// Réglages du format court. Créneaux : à l'heure pile ou à la demie, jamais
// un créneau des quatre formats (un créneau sert une seule file) ; liste vide
// permise (format court arrêté).
export function validerReglagesCourt({ creneauxCourts, poidsVariantesCourt, lienEnReponseCourt, reserveCibleCourt, seuilAlerteCourt, joursEntreFiche } = {}, creneauxNormaux = []) {
  const d = REGLAGES_COURT_DEFAUT;
  const bruts = (Array.isArray(creneauxCourts) ? creneauxCourts : d.creneauxCourts).map((x) => String(x ?? "").trim()).filter(Boolean);
  const illisible = bruts.find((x) => minutesDepuisHeure(x) === null);
  if (illisible) return { erreur: `Créneau court illisible : « ${illisible} » (HH:MM attendu).` };
  const liste = normaliserCreneaux(bruts);
  if (liste.length > CRENEAUX_MAX) return { erreur: `${CRENEAUX_MAX} créneaux courts au plus.` };
  const horsDemi = liste.find((x) => minutesDepuisHeure(x) % 30 !== 0);
  if (horsDemi) return { erreur: `Créneau court ${horsDemi} : à l’heure pile ou à la demie (le robot passe toutes les 30 minutes).` };
  // Liste donnée : un créneau commun est une erreur ; liste absente (ancien
  // appel) : les créneaux par défaut, moins ceux des quatre formats.
  const commun = Array.isArray(creneauxCourts) ? liste.find((x) => creneauxNormaux.includes(x)) : null;
  if (!Array.isArray(creneauxCourts)) liste.splice(0, liste.length, ...liste.filter((x) => !creneauxNormaux.includes(x)));
  if (commun) return { erreur: `Le créneau ${commun} est à la fois un créneau des quatre formats et un créneau court : un créneau sert une seule file.` };
  const poidsBruts = poidsVariantesCourt && typeof poidsVariantesCourt === "object" ? poidsVariantesCourt : d.poidsVariantesCourt;
  const poids = {};
  for (const v of VARIANTES_COURT) {
    const n = entier(poidsBruts[v], 0, 100);
    if (n === null) return { erreur: `Poids de la variante « ${v} » : un nombre entier entre 0 et 100.` };
    poids[v] = n;
  }
  if (!Object.values(poids).some((n) => n > 0)) return { erreur: "Au moins une variante du format court avec un poids supérieur à 0." };
  const reserve = entier(reserveCibleCourt ?? d.reserveCibleCourt, 0, 50);
  if (reserve === null) return { erreur: "Réserve cible des tweets courts : un nombre entier entre 0 et 50." };
  const seuil = entier(seuilAlerteCourt ?? d.seuilAlerteCourt, 0, 100);
  if (seuil === null) return { erreur: "Seuil d’alerte des tweets courts : un nombre entier entre 0 et 100." };
  const delai = entier(joursEntreFiche ?? d.joursEntreFiche, 0, 30);
  if (delai === null) return { erreur: "Délai entre deux publications d’une même fiche : un nombre entier de jours entre 0 et 30." };
  return { donnees: { creneauxCourts: liste, poidsVariantesCourt: poids, lienEnReponseCourt: lienEnReponseCourt === undefined ? d.lienEnReponseCourt : Boolean(lienEnReponseCourt), reserveCibleCourt: reserve, seuilAlerteCourt: seuil, joursEntreFiche: delai } };
}

// Créneaux des deux files : quatre formats et format court (un créneau
// présent dans les deux listes reste aux quatre formats).
export function creneauxDesFiles(reglages) {
  const normaux = normaliserCreneaux(reglages?.creneaux);
  const courts = normaliserCreneaux(reglages?.creneauxCourts ?? []).filter((c) => !normaux.includes(c));
  return { normaux, courts, tous: normaliserCreneaux([...normaux, ...courts]) };
}

export const delaiFiche = (reglages) => (Number.isInteger(reglages?.joursEntreFiche) ? reglages.joursEntreFiche : JOURS_ENTRE_FICHE);
export const estCourt = (p) => p?.format === FORMAT_COURT;
// Filtre Prisma d'une file : tweets courts ou quatre autres formats.
const filtreFile = (court) => (court ? { format: FORMAT_COURT } : { format: { not: FORMAT_COURT } });

export async function enregistrerReglagesCore(prisma, donnees, maintenant = new Date()) {
  const v = validerReglages(donnees);
  if (v.erreur) return v;
  const avant = await lireReglages(prisma);
  // Un appel sans les champs du format court garde leurs valeurs actuelles.
  const garde = Object.fromEntries(Object.keys(REGLAGES_COURT_DEFAUT).filter((k) => donnees[k] === undefined && avant[k] !== undefined && avant[k] !== null).map((k) => [k, avant[k]]));
  const data = { ...v.donnees, ...garde, ...(v.donnees.actif && !avant.actif ? { activeLe: maintenant } : {}) };
  await prisma.tweetLongReglages.update({ where: { id: 1 }, data });
  return { donnees: data };
}

// ─── Plafond de générations (appels à Claude) par jour de Paris ─────────────

export function generationsDuJour(reglages, jour) {
  return reglages.generationsJour === jour ? reglages.generationsCompte ?? 0 : 0;
}

// Réserve un appel à Claude : true si le plafond du jour le permet. Écriture
// conditionnelle sur la valeur lue (deux robots ne dépassent pas le plafond).
export async function prendreGeneration(prisma, jour) {
  for (let essai = 0; essai < 5; essai++) {
    const r = await lireReglages(prisma);
    const n = generationsDuJour(r, jour);
    if (n >= r.plafondGenerationsJour) return false;
    const where = r.generationsJour === jour ? { id: 1, generationsJour: jour, generationsCompte: n } : { id: 1, generationsJour: r.generationsJour ?? null, generationsCompte: r.generationsCompte ?? 0 };
    const maj = await prisma.tweetLongReglages.updateMany({ where, data: { generationsJour: jour, generationsCompte: n + 1 } });
    if (maj.count === 1) return true;
  }
  return false;
}

// ─── Contrôles et avertissements ─────────────────────────────────────────────

const urlFicheTweet = (fiche) => lienAnalyse(fiche.ficheId, fiche.slug ?? null);

// Contrôles de controlerTweetLong (tweet long v2) + refus si le candidat
// n'est pas nommé. → { valide, erreurs, avertissements, corps, texte }
export function controlerCorps(corps, fiche, { introPrecedente = "" } = {}) {
  return controlerTweetLong(corps, {
    article: articleDepuisFiche(fiche.contenu),
    handle: handleTweetLong(fiche.candidat),
    score: fiche.score ?? null,
    url: urlFicheTweet(fiche),
    publie: true,
    introPrecedente,
    candidatNom: fiche.candidat,
  });
}

// Les trois avertissements mis en évidence à la relecture.
export function avertissementsCles(corps) {
  const liste = [];
  const longueur = longueurX(corps);
  if (longueur < CORPS_MIN_ROBOT || longueur > CORPS_MAX_ROBOT) liste.push(`Corps de ${longueur.toLocaleString("fr-FR")} caractères, hors de ${CORPS_MIN_ROBOT} à ${CORPS_MAX_ROBOT.toLocaleString("fr-FR")}.`);
  if (!String(corps ?? "").split("\n").some((l) => l.trim().startsWith("📊") && l.includes("Ce que révèle notre analyse"))) liste.push(`Ligne « ${LIGNE_ANALYSE} » absente.`);
  const n = lignesPastille(corps).length;
  if (n < 3) liste.push(`${n} ligne${n > 1 ? "s" : ""} à pastille (3 au moins).`);
  return liste;
}

// Avertissements rangés en base : [{ niveau: "refus" | "important" | "info", texte }].
export function listeAvertissements(controle) {
  const cles = avertissementsCles(controle.corps);
  // Les avertissements de longueur, de ligne 📊 et de nombre de pastilles du
  // contrôle v2 doublonnent les trois mis en évidence (cibles du robot).
  const doublon = (a) => /^Corps de .* caractères \(cible/.test(a) || a.startsWith(`Ligne « ${LIGNE_ANALYSE} »`) || /résultat\(s\) à pastille/.test(a);
  return [
    ...controle.erreurs.map((texte) => ({ niveau: "refus", texte })),
    ...cles.map((texte) => ({ niveau: "important", texte })),
    ...controle.avertissements.filter((a) => !doublon(a)).map((texte) => ({ niveau: "info", texte })),
  ];
}

// Phrase d'introduction du dernier tweet long proposé par le robot (pour varier).
async function introDuDernier(prisma, repli) {
  const dernier = await T(prisma).findFirst({ where: { format: "tweet_long", statut: { in: ["propose", "valide", "en_cours", "publie", "simule"] } }, orderBy: { creeLe: "desc" } });
  if (dernier?.corps) return introDe(dernier.corps);
  return repli ? (await repli().catch(() => "")) ?? "" : "";
}

// ─── Contrôles par format ────────────────────────────────────────────────────

// Contrôle d'un post : tweet long (controlerCorps, `contenu` = corps) ou
// carte / chiffre / tient (controlerFormatReseaux, `contenu` = gabarits).
// → { valide, erreurs, vide, donnees } ; donnees : champs à écrire (corps,
//    texte, tweetsFil, avertissements).
export function controlerPost(format, contenu, fiche, { introPrecedente = "", variante = null } = {}) {
  if (format === FORMAT_COURT) {
    const c = controlerTweetCourt(String(Array.isArray(contenu) ? contenu[0] : contenu ?? ""), fiche, variante);
    return { valide: c.valide, erreurs: c.erreurs, vide: !c.corps, donnees: donneesCourt(c, variante) };
  }
  if (format === "tweet_long") {
    const c = controlerCorps(String(Array.isArray(contenu) ? contenu[0] : contenu ?? ""), fiche, { introPrecedente });
    return { valide: c.valide, erreurs: c.erreurs, vide: !c.corps, donnees: { ...donneesTexte(fiche, c), tweetsFil: null } };
  }
  const c = controlerFormatReseaux(contenu, fiche, format);
  return {
    valide: c.valide,
    erreurs: c.erreurs,
    vide: c.gabarits.every((g) => !g),
    donnees: {
      corps: c.gabarits[0] ?? "",
      texte: c.textes[0] ?? "",
      tweetsFil: format === "carte" ? c.gabarits.slice(1).map((corps, i) => ({ corps, texte: c.textes[i + 1] ?? "" })) : null,
      avertissements: c.avertissements,
    },
  };
}

// Champs écrits pour un tweet court : la phrase (corps), le tweet complet
// (texte), le tweet de réponse avec le lien (tweetsFil[0]), pas d'image.
export function donneesCourt(c, variante) {
  return { corps: c.corps, texte: c.texte, tweetsFil: [{ corps: c.gabaritLien, texte: c.texteLien }], avertissements: c.avertissements, variante, imageUrl: null };
}

// Gabarits enregistrés d'un post (pour les relancer dans les contrôles).
export const gabaritsDuPost = (p) => [p.corps, ...(Array.isArray(p.tweetsFil) ? p.tweetsFil.map((t) => t.corps) : [])];

// ─── Choix des fiches ────────────────────────────────────────────────────────

export const formatDe = (l) => (estFormat(l?.format) ? l.format : "tweet_long");
export const cleCouple = (ficheId, format) => `${ficheId}|${format}`;

// Couples (fiche, format) déjà pris — proposés, validés, publiés, rejetés,
// en échec… (et, en mode test seulement, simulés) — et fiches ignorées en entier.
export async function exclusions(prisma, env = process.env) {
  const [lignes, ignorees] = await Promise.all([T(prisma).findMany({ where: { ficheId: { not: null } } }), prisma.tweetLongFicheIgnoree.findMany({})]);
  const pris = lignes.filter((l) => l.ficheId !== null && l.ficheId !== undefined && l.statut !== "non_servi" && (l.statut !== "simule" || modeSimulation(env)));
  return { couples: new Set(pris.map((l) => cleCouple(l.ficheId, formatDe(l)))), ignorees: new Set(ignorees.map((i) => i.ficheId)) };
}

// Fiches encore disponibles pour un format (fonction pure). `aReseaux` de la
// liste : false si la fiche n'a pas de textes réseaux (formats carte, chiffre,
// tient impossibles) ; absent → vérifié à la lecture de la fiche.
export function fichesPossibles(fiches, format, { couples, ignorees, tentes = new Set() }) {
  return fiches.filter((f) => !ignorees.has(f.ficheId) && !couples.has(cleCouple(f.ficheId, format)) && !tentes.has(cleCouple(f.ficheId, format)) && (format === "tweet_long" || f.aReseaux !== false));
}

// Ordre de choix (fonction pure) : fiches publiées depuis moins de 7 jours,
// la plus récente d'abord ; puis le stock, la plus ancienne d'abord. Une
// fiche sans date de publication compte comme ancienne.
// fiches : [{ ficheId, candidat, publieLe }] (fiches publiées seulement).
export function ordreDeChoix(fiches, { exclues = new Set(), maintenant = new Date() } = {}) {
  const limite = maintenant.getTime() - JOURS_RECENTES * 24 * 3600 * 1000;
  const t = (f) => (f.publieLe ? new Date(f.publieLe).getTime() : 0);
  const libres = fiches.filter((f) => !exclues.has(f.ficheId));
  const recentes = libres.filter((f) => t(f) >= limite).sort((a, b) => t(b) - t(a) || b.ficheId - a.ficheId);
  const stock = libres.filter((f) => t(f) < limite).sort((a, b) => t(a) - t(b) || a.ficheId - b.ficheId);
  return [...recentes, ...stock];
}

// Prochaine fiche de `ordre`, en évitant si possible le candidat `dernier`.
export function prochaineFiche(ordre, dernier) {
  return ordre.find((f) => !dernier || f.candidat !== dernier) ?? ordre[0] ?? null;
}

// Dernière proposition : son candidat et son format, à ne pas répéter tout de suite.
async function derniereProposition(prisma) {
  const d = await T(prisma).findFirst({ where: { ficheId: { not: null }, format: { not: FORMAT_COURT }, statut: { in: ["propose", "valide", "en_cours", "publie", "simule", "echec"] } }, orderBy: { creeLe: "desc" } });
  return { candidat: d?.candidat ?? null, format: d ? formatDe(d) : null };
}

// ─── Génération du tweet long (même code que le bouton de /test/reseaux/<id>) ─

// Tweet long v2 déjà rangé dans la fiche, réutilisable sans appel payant ?
function tweetStocke(fiche) {
  const t = fiche.contenu?.reseaux_tweet_long;
  return t?.corps_modele && t.version_prompt === VERSION_PROMPT_TWEET_LONG ? t : null;
}

// Génère le corps d'une fiche : deux essais au plus (genererTweetLongCore),
// chacun compté dans le plafond du jour.
// → { corps, controle, cout, appels } | { refus, cout, appels } | { plafond, cout, appels }
async function generer(deps, fiche, { jour, introPrecedente }) {
  let appels = 0;
  let plafond = false;
  const appeler = async (message) => {
    if (!(await prendreGeneration(deps.prisma, jour))) {
      plafond = true;
      throw new Error("Plafond de générations du jour atteint.");
    }
    appels += 1;
    return deps.appelerClaude(message);
  };
  const r = await genererTweetLongCore({
    contenu: fiche.contenu,
    candidatNom: fiche.candidat,
    score: fiche.score ?? null,
    propositionId: fiche.ficheId,
    publie: true,
    prompt: await deps.lirePrompt(),
    appeler,
    introPrecedente,
    exigerCandidat: true,
    journal: deps.log ?? console,
  });
  const cout = r.cout ?? 0;
  if (plafond && !r.tweetLong) return { plafond: true, cout, appels };
  if (!r.tweetLong) return { refus: (r.errors ?? []).join(" ; ") || "raison inconnue", cout, appels };
  // Contrôle refait avec le lien canonique (adresse avec le slug).
  return { corps: r.tweetLong.corps_modele, controle: controlerCorps(r.tweetLong.corps_modele, fiche, { introPrecedente }), cout, appels };
}

async function ignorerFiche(prisma, fiche, raison, maintenant) {
  try {
    await prisma.tweetLongFicheIgnoree.create({ data: { ficheId: fiche.ficheId, candidat: fiche.candidat ?? null, titre: fiche.titre ?? null, raison: raison.slice(0, 1000), creeLe: maintenant } });
    return true;
  } catch (error) {
    if (estUnique(error)) return false;
    throw error;
  }
}

function donneesTexte(fiche, controle) {
  return { corps: controle.corps, texte: assemblerTweetLong(controle.corps, { url: urlFicheTweet(fiche) }), avertissements: listeAvertissements(controle) };
}

const baseLigne = (fiche, format, maintenant) => ({ ficheId: fiche.ficheId, candidat: fiche.candidat, titre: fiche.titre, format, imageUrl: format === FORMAT_COURT ? null : urlImageFormat(format, fiche.ficheId), creeLe: maintenant });

// Couple refusé par les contrôles : ligne « rejete » (le couple ne sera plus
// proposé ; la fiche reste disponible pour les autres formats).
async function rejeterCouple(deps, fiche, format, { raison, donnees = {}, cout = 0, appels = 0, maintenant }) {
  await T(deps.prisma).create({ data: { ...baseLigne(fiche, format, maintenant), ...donnees, statut: "rejete", erreur: raison.slice(0, 1000), cout, nbGenerations: appels } });
  await deps.alerter({ type: "ignoree", fiche, format, raison });
  return { rejete: true, raison, cout };
}

// Prépare UNE proposition pour (fiche, format).
// → { cree } | { rejete, raison } | { sansContenu } | { stop: raison }
async function preparerCouple(deps, fiche, format, { jour, maintenant, introPrecedente }) {
  const { prisma } = deps;
  if (format !== "tweet_long") {
    const gabarits = gabaritsReseaux(fiche.contenu, format);
    if (!gabarits) return { sansContenu: true };
    const c = controlerPost(format, gabarits, fiche);
    if (!c.valide) return rejeterCouple(deps, fiche, format, { raison: `Refusée par les contrôles : ${c.erreurs.join(" ; ")}`, donnees: c.donnees, maintenant });
    const cree = await T(prisma).create({ data: { ...baseLigne(fiche, format, maintenant), ...c.donnees, statut: "propose", cout: 0, nbGenerations: 0 } });
    return { cree, reutilise: true };
  }
  const stocke = tweetStocke(fiche);
  if (stocke) {
    const c = controlerPost(format, stocke.corps_modele, fiche, { introPrecedente });
    if (c.valide) {
      const cree = await T(prisma).create({ data: { ...baseLigne(fiche, format, maintenant), ...c.donnees, statut: "propose", cout: 0, nbGenerations: 0 } });
      return { cree, reutilise: true };
    }
  }
  if (!deps.cleConfiguree) return { stop: "ANTHROPIC_API_KEY absente : génération impossible." };
  const g = await generer(deps, fiche, { jour, introPrecedente });
  if (g.plafond) return { stop: "plafond de générations du jour atteint", cout: g.cout };
  if (g.refus) return rejeterCouple(deps, fiche, format, { raison: `Refusée deux fois par les contrôles : ${g.refus}`, cout: g.cout, appels: g.appels, maintenant });
  const cree = await T(prisma).create({ data: { ...baseLigne(fiche, format, maintenant), ...donneesTexte(fiche, g.controle), statut: "propose", cout: g.cout, nbGenerations: g.appels } });
  return { cree, cout: g.cout };
}

// Marque un e-mail « une fois par jour » (champ de réglages) : true si c'est
// le premier du jour.
async function marquerJour(prisma, champ, jour) {
  const r = await prisma.tweetLongReglages.updateMany({ where: { id: 1, OR: [{ [champ]: null }, { [champ]: { not: jour } }] }, data: { [champ]: jour } });
  return r.count === 1;
}

// Passage du robot de préparation (ou bouton « Préparer des propositions
// maintenant » : manuel, sans condition d'heure ni de réserve).
// deps : { prisma, fiches: { liste, lire }, appelerClaude, lirePrompt,
//          cleConfiguree, introPrecedente?, env, maintenant, alerter, log,
//          horloge?, aleatoire? }
// → { resultat, raison?, creees: [id], rejetes: [{ ficheId, format }] }
export async function preparerCore(deps, { manuel = false } = {}) {
  const { prisma, env = process.env, maintenant = new Date(), alerter = async () => {} } = deps;
  const horloge = deps.horloge ?? (() => Date.now());
  const aleatoire = deps.aleatoire ?? Math.random;
  const debut = horloge();
  const d = { ...deps, alerter };
  const rien = { creees: [], rejetes: [] };
  if (!publicationAutorisee(env)) return { resultat: "ignore", raison: `hors production (VERCEL_ENV=${env.VERCEL_ENV ?? "absent"})`, ...rien };
  const { jour, heure } = partiesParis(maintenant);
  if (!manuel && (heure < HEURE_DEBUT_PREPARATION || heure > HEURE_FIN_PREPARATION)) return { resultat: "ignore", raison: "hors des heures de préparation (7h-22h)", ...rien };

  const reglages = await lireReglages(prisma);
  const poids = normaliserPoids(reglages.poidsFormats);
  // Réserve des quatre formats : les tweets courts ont la leur (preparerCourtsCore).
  const enFile = await T(prisma).count({ where: { statut: { in: ["propose", "valide"] }, format: { not: FORMAT_COURT } } });
  const aPreparer = manuel ? PAR_PASSAGE : Math.min(PAR_PASSAGE, reglages.reserveCible - enFile);
  const creees = [];
  const rejetes = [];
  const arrets = [];
  let raison = null;

  if (aPreparer <= 0) raison = `réserve suffisante (${enFile}/${reglages.reserveCible})`;
  else {
    const ex = await exclusions(prisma, env);
    const liste = (await d.fiches.liste()).map((f) => ({ ...f }));
    const tentes = new Set();
    const epuises = new Set();
    let { candidat: dernierCandidat, format: dernierFormat } = await derniereProposition(prisma);
    let introPrecedente = await introDuDernier(prisma, deps.introPrecedente);
    for (let essais = 0; creees.length < aPreparer && essais < ESSAIS_PAR_PASSAGE; ) {
      if (horloge() - debut > DUREE_MAX_PREPARATION_MS) {
        raison = "temps du passage écoulé";
        break;
      }
      const format = tirerFormat({ poids, eviter: dernierFormat, exclus: epuises, aleatoire });
      if (!format) break;
      const ordre = ordreDeChoix(fichesPossibles(liste, format, { ...ex, tentes }), { maintenant });
      if (!ordre.length) {
        // Aucune fiche pour ce format : un autre format est tiré.
        epuises.add(format);
        continue;
      }
      essais += 1;
      const choisie = prochaineFiche(ordre, dernierCandidat);
      tentes.add(cleCouple(choisie.ficheId, format));
      const fiche = await d.fiches.lire(choisie.ficheId);
      if (!fiche) continue;
      if (!aContenuPour(fiche.contenu, format)) {
        // Fiche sans textes réseaux : plus essayée en carte, chiffre ni tient.
        choisie.aReseaux = false;
        essais -= 1;
        continue;
      }
      // Une milliseconde d'écart entre les lignes d'un même passage : ordre de création sans ambiguïté.
      const r = await preparerCouple(d, fiche, format, { jour, maintenant: new Date(maintenant.getTime() + creees.length + rejetes.length), introPrecedente });
      if (r.stop) {
        // Seul le tweet long appelle Claude : les autres formats continuent.
        arrets.push(r.stop);
        epuises.add(format);
        continue;
      }
      if (r.rejete) rejetes.push({ ficheId: fiche.ficheId, format });
      if (r.cree) {
        creees.push(r.cree.id);
        dernierCandidat = fiche.candidat;
        dernierFormat = format;
        if (format === "tweet_long") introPrecedente = introDe(r.cree.corps) || introPrecedente;
      }
    }
    if (creees.length < aPreparer && !raison) {
      const tousEpuises = FORMATS_X.every((f) => epuises.has(f) || !poids[f]);
      if (arrets.length) raison = [...new Set(arrets)].join(" ; ");
      else if (tousEpuises) {
        raison = "plus aucune fiche disponible";
        if (await marquerJour(prisma, "alerteStockLe", jour)) await alerter({ type: "stock" });
      }
    }
  }

  // « X publications à relire » : une fois par jour, une fois la réserve remplie ou à partir de midi.
  const aRelire = await T(prisma).count({ where: { statut: "propose" } });
  const remplie = enFile + creees.length >= reglages.reserveCible;
  if (aRelire > 0 && (remplie || heure >= HEURE_MAIL_RELECTURE || manuel) && (await marquerJour(prisma, "alertePropositionsLe", jour))) await alerter({ type: "relire", nombre: aRelire });

  return { resultat: creees.length ? "prepare" : "ignore", ...(raison ? { raison } : {}), creees, rejetes };
}

// ─── Tweets courts : génération et préparation ──────────────────────────────

// Un appel à Claude (compté dans le plafond du jour) pour un tweet court.
// → { controle, cout, appels } | { refus, controle?, cout, appels } | { plafond } | { erreur }
async function genererCourt(deps, fiche, variante, jour) {
  if (!(await prendreGeneration(deps.prisma, jour))) return { plafond: true, cout: 0, appels: 0 };
  const message = construireMessageCourt(await deps.lirePromptCourt(), fiche.contenu, { candidatNom: fiche.candidat, variante });
  let reponse;
  try {
    reponse = await deps.appelerClaudeCourt(message);
  } catch (error) {
    return { erreur: `Appel à Claude en erreur : ${String(error?.message ?? "erreur inconnue").slice(0, 300)}`, cout: 0, appels: 1 };
  }
  const cout = coutClaude(reponse?.usage ?? {});
  const texte = lireReponseCourt(reponse?.texte);
  if (!texte) return { refus: "Réponse illisible (JSON { \"texte\": … } attendu).", cout, appels: 1 };
  const controle = controlerTweetCourt(texte, fiche, variante);
  if (!controle.valide) return { refus: controle.erreurs.join(" ; "), controle, cout, appels: 1 };
  return { controle, cout, appels: 1 };
}

// Passage de préparation des tweets courts (robot horaire, et bouton
// « Préparer des propositions maintenant »). Réserve à part : propose +
// valide au format court sous `reserveCibleCourt` → au plus 2 nouveaux.
// Fiche tirée au hasard (src/lib/x-court.js, fichesEligiblesCourt), variante
// tirée selon les poids ; un refus des contrôles rejette le couple
// (fiche, court) et le robot tire une autre fiche.
// deps : { prisma, fiches, appelerClaudeCourt, lirePromptCourt, cleConfiguree,
//          env, maintenant, alerter, aleatoire?, horloge? }
// → { resultat, raison?, creees: [id], rejetes: [{ ficheId, format }] }
export async function preparerCourtsCore(deps, { manuel = false } = {}) {
  const { prisma, env = process.env, maintenant = new Date(), alerter = async () => {} } = deps;
  const aleatoire = deps.aleatoire ?? Math.random;
  const horloge = deps.horloge ?? (() => Date.now());
  const debut = horloge();
  const d = { ...deps, alerter };
  const creees = [];
  const rejetes = [];
  if (!publicationAutorisee(env) && !deps.demo) return { resultat: "ignore", raison: `hors production (VERCEL_ENV=${env.VERCEL_ENV ?? "absent"})`, creees, rejetes };
  const { jour, heure } = partiesParis(maintenant);
  if (!manuel && (heure < HEURE_DEBUT_PREPARATION || heure > HEURE_FIN_PREPARATION)) return { resultat: "ignore", raison: "hors des heures de préparation (7h-22h)", creees, rejetes };
  const reglages = await lireReglages(prisma);
  if (!manuel && !creneauxDesFiles(reglages).courts.length) return { resultat: "ignore", raison: "aucun créneau court réglé", creees, rejetes };
  const enFile = await T(prisma).count({ where: { statut: { in: ["propose", "valide"] }, format: FORMAT_COURT } });
  const cible = reglages.reserveCibleCourt ?? REGLAGES_COURT_DEFAUT.reserveCibleCourt;
  const aPreparer = manuel ? PAR_PASSAGE_COURT : Math.min(PAR_PASSAGE_COURT, cible - enFile);
  if (aPreparer <= 0) return { resultat: "ignore", raison: `réserve courte suffisante (${enFile}/${cible})`, creees, rejetes };
  if (!deps.cleConfiguree) return { resultat: "ignore", raison: "ANTHROPIC_API_KEY absente : génération impossible", creees, rejetes };

  const ex = await exclusions(prisma, env);
  const enCours = await T(prisma).findMany({ where: { statut: { in: DANS_LA_FILE }, ficheId: { not: null } } });
  const dansLaFile = new Set(enCours.map((l) => l.ficheId));
  const { joursFiche } = await contextePublication(prisma);
  const liste = await d.fiches.liste();
  const tentes = new Set();
  const poids = normaliserPoidsVariantes(reglages.poidsVariantesCourt);
  const joursEntreFiche = delaiFiche(reglages);
  let raison = null;
  for (let essais = 0; creees.length < aPreparer && essais < ESSAIS_COURT; essais++) {
    if (horloge() - debut > DUREE_MAX_PREPARATION_MS) {
      raison = "temps du passage écoulé";
      break;
    }
    const eligibles = fichesEligiblesCourt(liste, { ...ex, dansLaFile, joursFiche, jour, joursEntreFiche, tentes });
    const choisie = tirerFicheCourt(eligibles, aleatoire);
    if (!choisie) {
      raison = "plus aucune fiche disponible pour le format court";
      if (await marquerJour(prisma, "alerteStockLe", jour)) await alerter({ type: "stock", format: FORMAT_COURT });
      break;
    }
    tentes.add(choisie.ficheId);
    const fiche = await d.fiches.lire(choisie.ficheId);
    if (!fiche) continue;
    const variante = tirerVariante({ poids, aleatoire });
    const g = await genererCourt(d, fiche, variante, jour);
    if (g.plafond) {
      raison = "plafond de générations du jour atteint";
      break;
    }
    if (g.erreur) {
      raison = g.erreur;
      break;
    }
    const instant = new Date(maintenant.getTime() + creees.length + rejetes.length);
    if (g.refus) {
      await rejeterCouple(d, fiche, FORMAT_COURT, { raison: `Refusée par les contrôles : ${g.refus}`, donnees: { ...(g.controle ? donneesCourt(g.controle, variante) : {}), variante, imageUrl: null }, cout: g.cout, appels: g.appels, maintenant: instant });
      rejetes.push({ ficheId: fiche.ficheId, format: FORMAT_COURT });
      continue;
    }
    const cree = await T(prisma).create({ data: { ...baseLigne(fiche, FORMAT_COURT, instant), ...donneesCourt(g.controle, variante), statut: "propose", cout: g.cout, nbGenerations: g.appels } });
    creees.push(cree.id);
    dansLaFile.add(fiche.ficheId);
  }
  return { resultat: creees.length ? "prepare" : "ignore", ...(raison ? { raison } : {}), creees, rejetes };
}

// ─── Relecture et file (boutons de /test/tweets) ─────────────────────────────

async function ligne(prisma, id, statut) {
  return T(prisma).findFirst({ where: { id, ...(statut ? { statut } : {}) } });
}

export async function ordreFinDeFile(prisma) {
  const r = await T(prisma).aggregate({ where: { statut: "valide" }, _max: { ordre: true } });
  return (r?._max?.ordre ?? 0) + 1;
}

// Modifier : texte corrigé, contrôles relancés. Tweet long : `contenu` est le
// corps (la fin fixe reste celle du code). Carte : les 4 tweets du fil
// (liste) ; chiffre et tient : le tweet. Ces trois formats gardent leurs
// marqueurs ({CANDIDAT}, {SCORE}…), remplis par le code. Un refus est
// enregistré (niveau « refus ») et bloque la validation.
export async function modifierCore({ prisma, fiches }, id, contenu) {
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Publication introuvable ou déjà validée." };
  const fiche = await fiches.lire(p.ficheId);
  if (!fiche) return { ok: false, erreur: "Fiche introuvable ou plus publiée." };
  const format = formatDe(p);
  // Tweet court : seule la phrase (corps) est modifiable ; le reste est réécrit par le code.
  const c = format === FORMAT_COURT ? controlerPost(format, Array.isArray(contenu) ? contenu[0] : contenu, fiche, { variante: p.variante }) : controlerPost(format, format === "tweet_long" || Array.isArray(contenu) ? contenu : [contenu], fiche);
  if (c.vide) return { ok: false, erreur: "Texte vide." };
  await T(prisma).update({ where: { id }, data: c.donnees });
  return c.valide ? { ok: true } : { ok: true, refus: c.erreurs };
}

// Valider : contrôles relancés ; le texte est figé (marqueurs remplis, fin
// fixe) et le post passe en fin de file.
export async function validerCore({ prisma, fiches, maintenant = new Date() }, id) {
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Publication introuvable ou déjà validée." };
  const fiche = await fiches.lire(p.ficheId);
  if (!fiche) return { ok: false, erreur: "Fiche introuvable ou plus publiée." };
  const format = formatDe(p);
  const c = controlerPost(format, format === "tweet_long" || format === FORMAT_COURT ? p.corps : gabaritsDuPost(p), fiche, { variante: p.variante });
  if (!c.valide) {
    await T(prisma).update({ where: { id }, data: { avertissements: c.donnees.avertissements } });
    return { ok: false, erreur: `Validation impossible : ${c.erreurs.join(" ; ")}` };
  }
  const r = await T(prisma).updateMany({ where: { id, statut: "propose" }, data: { ...c.donnees, statut: "valide", ordre: await ordreFinDeFile(prisma), valideLe: maintenant } });
  return r.count === 1 ? { ok: true } : { ok: false, erreur: "La publication a changé entre-temps : rechargez la page." };
}

export async function toutValiderCore(deps, confirmation) {
  if (String(confirmation ?? "").trim().toLowerCase() !== "oui") return { ok: false, erreur: "Confirmation manquante : tapez « oui »." };
  const propositions = await T(deps.prisma).findMany({ where: { statut: "propose" }, orderBy: { creeLe: "asc" } });
  const refuses = [];
  let valides = 0;
  for (const p of propositions) {
    const r = await validerCore(deps, p.id);
    if (r.ok) valides += 1;
    else refuses.push(`${p.candidat ?? p.ficheId} (${libelleFormat(formatDe(p))}) : ${r.erreur}`);
  }
  return { ok: true, valides, refuses };
}

// Régénérer (tweet long seulement) : nouvelle génération (comptée dans le
// plafond), qui remplace le texte proposé.
export async function regenererCore(deps, id) {
  const { prisma, maintenant = new Date(), env = process.env } = deps;
  if (!publicationAutorisee(env) && !deps.demo) return { ok: false, erreur: "Génération réservée à la production." };
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Publication introuvable ou déjà validée." };
  if (formatDe(p) === FORMAT_COURT) return regenererCourt(deps, p, p.variante);
  if (formatDe(p) !== "tweet_long") return { ok: false, erreur: "Seul le tweet long se régénère : les autres formats viennent de la fiche (« Recharger depuis la fiche »)." };
  if (!deps.cleConfiguree) return { ok: false, erreur: "ANTHROPIC_API_KEY absente : génération impossible." };
  const fiche = await deps.fiches.lire(p.ficheId);
  if (!fiche) return { ok: false, erreur: "Fiche introuvable ou plus publiée." };
  const g = await generer(deps, fiche, { jour: jourParis(maintenant), introPrecedente: await introDuDernier(prisma, deps.introPrecedente) });
  const cout = (p.cout ?? 0) + (g.cout ?? 0);
  const nbGenerations = (p.nbGenerations ?? 0) + (g.appels ?? 0);
  if (g.plafond) {
    await T(prisma).update({ where: { id }, data: { cout, nbGenerations } });
    return { ok: false, erreur: "Plafond de générations du jour atteint." };
  }
  if (g.refus) {
    await T(prisma).update({ where: { id }, data: { cout, nbGenerations } });
    return { ok: false, erreur: `Nouveau texte refusé deux fois, l’ancien est gardé : ${g.refus}` };
  }
  await T(prisma).update({ where: { id }, data: { ...donneesTexte(fiche, g.controle), cout, nbGenerations } });
  return { ok: true };
}

// Tweet court : nouvel appel (même fiche), variante donnée ; un texte refusé
// laisse l'ancien en place.
async function regenererCourt(deps, p, variante) {
  const { prisma, maintenant = new Date() } = deps;
  if (!estVariante(variante)) return { ok: false, erreur: "Variante inconnue." };
  if (!deps.cleConfiguree) return { ok: false, erreur: "ANTHROPIC_API_KEY absente : génération impossible." };
  const fiche = await deps.fiches.lire(p.ficheId);
  if (!fiche) return { ok: false, erreur: "Fiche introuvable ou plus publiée." };
  const g = await genererCourt(deps, fiche, variante, jourParis(maintenant));
  if (g.plafond) return { ok: false, erreur: "Plafond de générations du jour atteint." };
  if (g.erreur) return { ok: false, erreur: g.erreur };
  const cumul = { cout: (p.cout ?? 0) + (g.cout ?? 0), nbGenerations: (p.nbGenerations ?? 0) + (g.appels ?? 0) };
  if (g.refus) {
    await T(prisma).update({ where: { id: p.id }, data: cumul });
    return { ok: false, erreur: `Nouveau texte (${libelleCourt(variante)}) refusé par les contrôles, l’ancien est gardé : ${g.refus}` };
  }
  await T(prisma).update({ where: { id: p.id }, data: { ...donneesCourt(g.controle, variante), ...cumul } });
  return { ok: true };
}

// « Autre variante » (tweet court) : variante tirée parmi les autres (poids des réglages).
export async function autreVarianteCore(deps, id) {
  const { prisma, env = process.env } = deps;
  if (!publicationAutorisee(env) && !deps.demo) return { ok: false, erreur: "Génération réservée à la production." };
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Publication introuvable ou déjà validée." };
  if (formatDe(p) !== FORMAT_COURT) return { ok: false, erreur: "« Autre variante » ne concerne que les tweets courts." };
  const reglages = await lireReglages(prisma);
  const variante = tirerVariante({ poids: reglages.poidsVariantesCourt, exclue: p.variante, aleatoire: deps.aleatoire ?? Math.random });
  return regenererCourt(deps, p, variante);
}

// Recharger depuis la fiche (carte, chiffre, tient) : textes relus dans
// contenuComplet.reseaux, sans appel à Claude ; les modifications sont perdues.
export async function rechargerCore({ prisma, fiches }, id) {
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Publication introuvable ou déjà validée." };
  const format = formatDe(p);
  if (format === "tweet_long" || format === FORMAT_COURT) return { ok: false, erreur: "Ce format se régénère (bouton « Régénérer »)." };
  const fiche = await fiches.lire(p.ficheId);
  if (!fiche) return { ok: false, erreur: "Fiche introuvable ou plus publiée." };
  const gabarits = gabaritsReseaux(fiche.contenu, format);
  if (!gabarits) return { ok: false, erreur: "La fiche n’a plus de textes pour ce format." };
  const c = controlerPost(format, gabarits, fiche);
  await T(prisma).update({ where: { id }, data: c.donnees });
  return c.valide ? { ok: true } : { ok: true, refus: c.erreurs };
}

// Rejeter : ce couple (fiche, format) ne sera plus proposé ; la fiche reste
// disponible pour les autres formats.
export async function rejeterCore({ prisma }, id) {
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Publication introuvable ou déjà validée." };
  const r = await T(prisma).updateMany({ where: { id, statut: "propose" }, data: { statut: "rejete", erreur: RAISON_REJET } });
  return r.count === 1 ? { ok: true } : { ok: false, erreur: "La publication a changé entre-temps." };
}

// Ignorer toute la fiche : rejet de ce post et des autres propositions de la
// fiche ; plus aucun format proposé pour elle (TweetLongFicheIgnoree,
// « Remettre dans le stock » l'annule).
export async function ignorerFicheCore({ prisma, maintenant = new Date() }, id) {
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Publication introuvable ou déjà validée." };
  const raison = `${RAISON_REJET} (toute la fiche)`;
  const r = await T(prisma).updateMany({ where: { id, statut: "propose" }, data: { statut: "rejete", erreur: raison } });
  if (r.count !== 1) return { ok: false, erreur: "La publication a changé entre-temps." };
  await ignorerFiche(prisma, { ficheId: p.ficheId, candidat: p.candidat, titre: p.titre }, RAISON_REJET, maintenant);
  await T(prisma).updateMany({ where: { ficheId: p.ficheId, statut: "propose" }, data: { statut: "rejete", erreur: raison } });
  return { ok: true };
}

export const fileValidee = (prisma) => T(prisma).findMany({ where: { statut: "valide" }, orderBy: { ordre: "asc" } });

// Échange la place d'un post validé avec son voisin (sens -1 : monter).
// Les tweets courts et les quatre autres formats ont chacun leur file : un
// post s'échange avec son voisin de la même file.
export async function deplacerCore(prisma, id, sens) {
  const toute = await fileValidee(prisma);
  const cible = toute.find((p) => p.id === id);
  const file = cible ? toute.filter((p) => estCourt(p) === estCourt(cible)) : [];
  const i = file.findIndex((p) => p.id === id);
  const j = i + sens;
  if (i < 0 || j < 0 || j >= file.length) return { ok: false };
  const [a, b] = [file[i], file[j]];
  await prisma.$transaction([T(prisma).update({ where: { id: a.id }, data: { ordre: b.ordre } }), T(prisma).update({ where: { id: b.id }, data: { ordre: a.ordre } })]);
  return { ok: true };
}

export async function renvoyerEnRelectureCore(prisma, id) {
  const r = await T(prisma).updateMany({ where: { id, statut: "valide" }, data: { statut: "propose", ordre: null, valideLe: null } });
  return { ok: r.count === 1 };
}

export async function remettreDansLeStockCore(prisma, ficheId) {
  const r = await prisma.tweetLongFicheIgnoree.deleteMany({ where: { ficheId } });
  return { ok: r.count === 1 };
}

// ─── Publication ─────────────────────────────────────────────────────────────

async function libererEnCoursBloques(prisma, maintenant) {
  const limite = new Date(maintenant.getTime() - EN_COURS_MAX_MS);
  await T(prisma).updateMany({
    where: { statut: "en_cours", tenteLe: { lt: limite } },
    data: { statut: "echec", erreur: "Publication interrompue (plus de 10 minutes sans réponse). Vérifiez sur X et dans Buffer." },
  });
}

async function noterNonServi(prisma, { jour, creneau, raison, maintenant }) {
  try {
    await T(prisma).create({ data: { ficheId: null, statut: "non_servi", jourParis: dateDuJour(jour), creneau, erreur: raison, tenteLe: maintenant, creeLe: maintenant } });
    return true;
  } catch (error) {
    if (estUnique(error)) return false;
    throw error;
  }
}

async function noterCreneauxManques(prisma, { jour, precedents, reglages, maintenant }) {
  const notes = [];
  for (const c of precedents) {
    const instant = instantParis(jour, minutesDepuisHeure(c));
    if (reglages.activeLe && new Date(reglages.activeLe) > instant) continue;
    const existe = await T(prisma).count({ where: { jourParis: dateDuJour(jour), creneau: c } });
    if (!existe && (await noterNonServi(prisma, { jour, creneau: c, raison: "Créneau manqué (robot absent ou en panne) : pas de rattrapage.", maintenant }))) notes.push(c);
  }
  return notes;
}

// Contexte des règles de publication : dernière publication (publiée,
// simulée ou en cours) et dernier jour de publication de chaque fiche.
export async function contextePublication(prisma) {
  const passees = await T(prisma).findMany({ where: { statut: { in: ["publie", "simule", "en_cours"] }, ficheId: { not: null } } });
  // Ordre : le créneau servi (jour et heure de Paris), à défaut la date de publication.
  const instant = (l) => (l.jourParis && minutesDepuisHeure(l.creneau) !== null ? instantParis(jourDeDate(l.jourParis), minutesDepuisHeure(l.creneau)) : new Date(l.publieLe ?? l.tenteLe ?? l.creeLe ?? 0)).getTime();
  passees.sort((a, b) => instant(a) - instant(b));
  const joursFiche = new Map();
  for (const l of passees) {
    const j = jourDeDate(l.jourParis) ?? (l.publieLe ? jourParis(new Date(l.publieLe)) : null);
    if (j && (!joursFiche.has(l.ficheId) || joursFiche.get(l.ficheId) < j)) joursFiche.set(l.ficheId, j);
  }
  const derniere = passees.at(-1) ?? null;
  return { dernierCandidat: derniere?.candidat ?? null, dernierFicheId: derniere?.ficheId ?? null, joursFiche };
}

// Post de la file qui respecte les règles, verrouillé pour (jour, creneau) en
// UN updateMany conditionnel. → { publication, avertissement } | { vide } | { publication: null }
async function prendreSuivant(prisma, { jour, creneau, maintenant, court = false, joursEntreFiche = JOURS_ENTRE_FICHE }) {
  const file = (await fileValidee(prisma)).filter((p) => estCourt(p) === court);
  if (!file.length) return { vide: true };
  const { publication: suivant, avertissement } = choisirDansLaFile(file, { ...(await contextePublication(prisma)), jour, joursEntreFiche });
  try {
    const prise = await T(prisma).updateMany({ where: { id: suivant.id, statut: "valide" }, data: { statut: "en_cours", jourParis: dateDuJour(jour), creneau, tenteLe: maintenant } });
    if (prise.count !== 1) return { publication: null };
  } catch (error) {
    if (estUnique(error)) return { publication: null };
    throw error;
  }
  return { publication: { ...suivant, statut: "en_cours", jourParis: dateDuJour(jour), creneau }, avertissement };
}

// Publie un post déjà verrouillé, selon son format : un tweet (tweet long,
// chiffre, tient) ou un fil de 4 tweets (carte), avec l'image du format si
// sa case « avec image » est cochée. Mode test : tout sauf l'appel à Buffer.
// E-mails : une publication réussie (ou simulée) n'envoie un e-mail que si la
// case « E-mail à chaque publication » est cochée ; l'échec et la pause sur
// erreur d'authentification Buffer envoient toujours le leur. L'avertissement
// « aucun post ne respectait les règles » est enregistré sur la ligne
// (colonne avertissement, pastille de l'historique), jamais envoyé par e-mail.
async function publierVerrouille({ prisma, publication, env, publier, publierFil, alerter, log, reglages, avertissement = null, maintenant = new Date() }) {
  const format = formatDe(publication);
  const court = format === FORMAT_COURT;
  const imageUrl = court ? null : imagePublication(format, publication.ficheId, reglages?.imagesFormats);
  // Tweet court : fil de 2 (tweet, puis le lien en réponse) si la case « lien en réponse » est cochée.
  const lienCourt = court && reglages?.lienEnReponseCourt !== false ? (Array.isArray(publication.tweetsFil) ? publication.tweetsFil[0]?.texte : null) : null;
  const fil = format === "carte" ? [publication.texte, ...(Array.isArray(publication.tweetsFil) ? publication.tweetsFil.map((t) => t.texte) : [])] : court && lienCourt ? [publication.texte, lienCourt] : null;
  const extra = { format, ...(court ? { variante: publication.variante ?? null, lienEnReponse: Boolean(lienCourt) } : {}) };
  const mailPublication = Boolean(reglages?.emailChaquePublication);
  const avert = avertissement ? avertissement.slice(0, 1000) : null;
  if (modeSimulation(env)) {
    const p = await T(prisma).update({ where: { id: publication.id }, data: { statut: "simule", imageUrl, publieLe: maintenant, erreur: null, avertissement: avert } });
    log.log(`[tweet-long] simulation (sans Buffer) : ${publication.id} (${format}, ${publication.creneau})`);
    if (mailPublication) await alerter({ type: "publie", publication: p, simulation: true, ...extra });
    return { resultat: "simule", publication: p };
  }
  try {
    if (fil && fil.length !== (court ? 2 : 4)) throw new Error(`Fil incomplet (${fil.length} tweet(s) au lieu de ${court ? 2 : 4}).`);
    const r = fil ? await publierFil({ tweets: fil, imageUrl }) : await publier({ texte: publication.texte, imageUrl });
    const note = r.sansImage ? `Publié sans image : ${r.raisonSansImage ?? "image refusée"}` : null;
    const p = await T(prisma).update({ where: { id: publication.id }, data: { statut: "publie", imageUrl: r.sansImage ? null : imageUrl, bufferPostId: r.bufferPostId ?? null, lienX: r.lienX ?? null, sansImage: Boolean(r.sansImage), publieLe: maintenant, erreur: note ? note.slice(0, 1000) : null, avertissement: avert } });
    log.log(`[tweet-long] publié : ${publication.id} (${format}, ${publication.creneau})${r.sansImage ? " sans image" : ""}`);
    if (mailPublication) await alerter({ type: "publie", publication: p, sansImage: Boolean(r.sansImage), raisonSansImage: r.raisonSansImage ?? null, ...extra });
    return { resultat: "publie", publication: p };
  } catch (error) {
    const erreur = masquerSecrets(error?.message ?? "erreur inconnue", [env.BUFFER_API_KEY]).slice(0, 1000);
    const p = await T(prisma).update({ where: { id: publication.id }, data: { statut: "echec", erreur, avertissement: avert } });
    log.error(`[tweet-long] échec : ${publication.id} (${format}) : ${erreur}`);
    if (erreurAuthentification(error)) {
      await prisma.tweetLongReglages.updateMany({ where: { id: 1 }, data: { actif: false } });
      await alerter({ type: "auth", erreur, publication: p, ...extra });
    } else await alerter({ type: "echec", erreur, publication: p, ...extra });
    return { resultat: "echec", raison: erreur, publication: p, auth: erreurAuthentification(error) };
  }
}

// Passage du robot de publication.
// deps : { prisma, publier, publierFil, env, maintenant, alerter, log }
export async function passageRobot({ prisma, publier, publierFil, env = process.env, maintenant = new Date(), alerter = async () => {}, log = console }) {
  if (!publicationAutorisee(env)) return { resultat: "ignore", raison: `hors production (VERCEL_ENV=${env.VERCEL_ENV ?? "absent"})` };
  const reglages = await lireReglages(prisma);
  if (!reglages.actif) return { resultat: "ignore", raison: "publication automatique désactivée" };
  // Dernier créneau passé du jour, toutes files confondues : un créneau des
  // quatre formats ne sert jamais un tweet court, un créneau court ne sert
  // qu'un tweet court ; pas de rattrapage, d'une file comme de l'autre.
  const files = creneauxDesFiles(reglages);
  const { jour, creneau, precedents } = creneauCourant(files.tous, maintenant);
  if (!creneau) return { resultat: "ignore", raison: "aucun créneau passé aujourd’hui" };
  const court = files.courts.includes(creneau);

  const manques = await noterCreneauxManques(prisma, { jour, precedents, reglages, maintenant });
  await libererEnCoursBloques(prisma, maintenant);
  const base = { creneau, jour, ...(manques.length ? { manques } : {}) };
  if (await T(prisma).count({ where: { jourParis: dateDuJour(jour), creneau } })) return { ...base, resultat: "ignore", raison: `créneau ${creneau} déjà servi` };

  if (!(await T(prisma).count({ where: { statut: "valide", ...filtreFile(court) } }))) {
    if (await noterNonServi(prisma, { jour, creneau, raison: court ? "File validée des tweets courts vide." : "File validée vide.", maintenant })) await alerter({ type: "vide", creneau, jour, ...(court ? { format: FORMAT_COURT } : {}) });
    return { ...base, resultat: "non_servi", raison: court ? "file validée des tweets courts vide" : "file validée vide" };
  }
  const { publication, vide, avertissement } = await prendreSuivant(prisma, { jour, creneau, maintenant, court, joursEntreFiche: delaiFiche(reglages) });
  if (vide) return { ...base, resultat: "ignore", raison: "file validée vide" };
  if (!publication) return { ...base, resultat: "ignore", raison: "créneau pris par une autre exécution" };
  return { ...base, ...(await publierVerrouille({ prisma, publication, env, publier, publierFil, alerter, log, reglages, avertissement, maintenant })) };
}

// Créneaux déjà pris (toutes lignes avec jourParis / creneau), en "jour|creneau".
export async function creneauxOccupes(prisma, depuisJour) {
  const lignes = await T(prisma).findMany({ where: { jourParis: { gte: dateDuJour(depuisJour) } } });
  return new Set(lignes.filter((l) => l.creneau).map((l) => `${jourDeDate(l.jourParis)}|${l.creneau}`));
}

// Ordre et créneaux prévus de la file validée, règles comprises :
// → [{ publication, prevu: { jour, creneau }, avertissement }] dans l'ordre de passage.
// Deux files (quatre formats, tweets courts), chacune sur ses créneaux.
export async function planning({ prisma, reglages, file, maintenant = new Date() }) {
  const occupes = await creneauxOccupes(prisma, jourParis(maintenant));
  const files = creneauxDesFiles(reglages);
  const normaux = file.filter((p) => !estCourt(p));
  const courts = files.courts.length ? file.filter(estCourt) : [];
  // Assez de créneaux pour placer les deux files (au pire une file n'a qu'un créneau par jour).
  const n = (normaux.length + courts.length) * Math.max(1, files.tous.length) + files.tous.length;
  const creneaux = prochainsCreneaux(n, { creneaux: files.tous, maintenant, occupes }).map((c) => ({ ...c, court: files.courts.includes(c.creneau) }));
  return ordreDePublicationMixte({ normaux, courts }, creneaux, { ...(await contextePublication(prisma)), joursEntreFiche: delaiFiche(reglages) });
}

// « Publier le suivant maintenant » : rattaché au prochain créneau libre,
// qu'il consomme. Ignore l'interrupteur mais garde tous les verrous et les règles.
export async function publierMaintenantCore({ prisma, publier, publierFil, env = process.env, maintenant = new Date(), alerter = async () => {}, log = console }) {
  if (!publicationAutorisee(env)) return { resultat: "ignore", raison: `hors production (VERCEL_ENV=${env.VERCEL_ENV ?? "absent"})` };
  const reglages = await lireReglages(prisma);
  await libererEnCoursBloques(prisma, maintenant);
  if (!(await T(prisma).count({ where: { statut: "valide" } }))) return { resultat: "ignore", raison: "file validée vide" };
  // Prochain créneau libre dont la file a un post validé (créneau court →
  // tweet court, autre créneau → un des quatre formats).
  const files = creneauxDesFiles(reglages);
  const avecPosts = { true: await T(prisma).count({ where: { statut: "valide", ...filtreFile(true) } }), false: await T(prisma).count({ where: { statut: "valide", ...filtreFile(false) } }) };
  const libres = prochainsCreneaux(files.tous.length * 2, { creneaux: files.tous, maintenant, occupes: await creneauxOccupes(prisma, jourParis(maintenant)) });
  const cible = libres.find((c) => avecPosts[files.courts.includes(c.creneau)] > 0);
  if (!cible) return { resultat: "ignore", raison: libres.length ? "aucun créneau à venir pour les posts validés" : "aucun créneau réglé" };
  const { publication, avertissement } = await prendreSuivant(prisma, { ...cible, maintenant, court: files.courts.includes(cible.creneau), joursEntreFiche: delaiFiche(reglages) });
  if (!publication) return { resultat: "ignore", raison: "créneau ou post pris par une autre exécution" };
  return { ...cible, ...(await publierVerrouille({ prisma, publication, env, publier, publierFil, alerter, log, reglages, avertissement, maintenant })) };
}

// Réserve validée sous le seuil : une alerte par jour au plus, après le
// dernier créneau du jour (21:00 par défaut).
export async function verifierAlertes({ prisma, maintenant = new Date(), alerter = async () => {} }) {
  const reglages = await lireReglages(prisma);
  const { jour, dernierDuJour } = creneauCourant(reglages.creneaux, maintenant);
  if (!reglages.actif || !dernierDuJour || reglages.alerteReserveLe === jour) return [];
  const nombre = await T(prisma).count({ where: { statut: "valide", format: { not: FORMAT_COURT } } });
  // Réserve des tweets courts, comptée à part (si des créneaux courts sont réglés).
  const parJourCourt = creneauxDesFiles(reglages).courts.length;
  const nombreCourt = parJourCourt ? await T(prisma).count({ where: { statut: "valide", format: FORMAT_COURT } }) : 0;
  const seuilCourt = reglages.seuilAlerteCourt ?? REGLAGES_COURT_DEFAUT.seuilAlerteCourt;
  const basCourt = parJourCourt > 0 && nombreCourt < seuilCourt;
  const court = { nombre: nombreCourt, seuil: seuilCourt, parJour: parJourCourt };
  if (nombre >= reglages.seuilAlerte && !basCourt) return [];
  if (!(await marquerJour(prisma, "alerteReserveLe", jour))) return [];
  if (nombre >= reglages.seuilAlerte) {
    await alerter({ type: "reserve_court", ...court });
    return ["reserve_court"];
  }
  await alerter({ type: "reserve", nombre, seuil: reglages.seuilAlerte, parJour: normaliserCreneaux(reglages.creneaux).length, ...(basCourt ? { court } : {}) });
  return basCourt ? ["reserve", "reserve_court"] : ["reserve"];
}
