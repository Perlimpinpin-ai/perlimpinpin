import { CRENEAUX_DEFAUT, creneauCourant, dateDuJour, instantParis, jourDeDate, jourParis, minutesDepuisHeure, normaliserCreneaux, partiesParis, prochainsCreneaux } from "./creneaux.js";
import { articleDepuisFiche, assemblerTweetLong, controlerTweetLong, genererTweetLongCore, handleTweetLong, introDe, lignesPastille, LIGNE_ANALYSE, VERSION_PROMPT_TWEET_LONG } from "./tweet-long.js";
import { lienAnalyse, longueurX, URL_SITE } from "./reseaux.js";
import { erreurAuthentification, masquerSecrets } from "./publication-x.js";

// Tweet long automatique sur @PerlimpinpinAI : deux tweets par jour (10:00
// et 18:00 heure de Paris par défaut), file validée par Arno sur
// /test/tweets, publication par Buffer (src/lib/publication-x.js).
//
//   - Robot de préparation (/api/cron/tweet-long-preparation, toutes les
//     heures, de 7h à 22h) : garde `reserveCible` tweets proposés ou validés
//     d'avance, au plus 2 nouveaux par passage et `plafondGenerationsJour`
//     appels à Claude par jour. Statut « propose » : rien ne part sans
//     validation.
//   - Robot de publication (/api/cron/tweet-long, toutes les heures) : sert
//     le dernier créneau du jour déjà passé avec le premier tweet « valide »,
//     sans rattrapage, avec le même verrou que le robot Instagram (updateMany
//     conditionnel + index unique (jourParis, creneau)).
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
export const REGLAGES_DEFAUT = { actif: false, creneaux: CRENEAUX_DEFAUT, reserveCible: 6, seuilAlerte: 6, plafondGenerationsJour: 8 };
export const CRENEAUX_MAX = 6;
export const PAR_PASSAGE = 2;
export const HEURE_DEBUT_PREPARATION = 7;
export const HEURE_FIN_PREPARATION = 22;
export const JOURS_RECENTES = 7;
// Le mail « tweets à relire » part une fois la réserve remplie, ou à partir de midi.
export const HEURE_MAIL_RELECTURE = 12;
// Fiches essayées au plus par passage, et temps maximal (maxDuration : 300 s).
const ESSAIS_PAR_PASSAGE = 6;
const DUREE_MAX_PREPARATION_MS = 200_000;
// Cibles des trois avertissements mis en évidence à la relecture.
export const CORPS_MIN_ROBOT = 600;
export const CORPS_MAX_ROBOT = 1800;
export const RAISON_REJET = "rejetée par Arno";

export const publicationAutorisee = (env = process.env) => env.VERCEL_ENV === "production";
export const modeSimulation = (env = process.env) => env.TWEET_LONG_DRY_RUN === "1";

const estUnique = (error) => error?.code === "P2002";
const T = (prisma) => prisma.tweetLongPublication;

export const urlCarte = (ficheId) => `${URL_SITE}/api/carte/${ficheId}?format=score`;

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

// Même règle de créneaux qu'Instagram : le robot passe à l'heure pile, un
// créneau par heure au plus, 23:00 au plus.
export function validerReglages({ actif, creneaux, reserveCible, seuilAlerte, plafondGenerationsJour }) {
  const bruts = (Array.isArray(creneaux) ? creneaux : []).map((c) => String(c ?? "").trim()).filter(Boolean);
  if (!bruts.length) return { erreur: "Au moins un créneau." };
  const illisible = bruts.find((c) => minutesDepuisHeure(c) === null);
  if (illisible) return { erreur: `Créneau illisible : « ${illisible} » (HH:MM attendu).` };
  const liste = normaliserCreneaux(bruts);
  if (liste.length > CRENEAUX_MAX) return { erreur: `${CRENEAUX_MAX} créneaux au plus.` };
  if (liste.some((c) => minutesDepuisHeure(c) > 23 * 60)) return { erreur: "23:00 au plus : le robot passe une fois par heure, à l’heure pile." };
  const heures = liste.map((c) => c.slice(0, 2));
  if (new Set(heures).size !== heures.length) return { erreur: "Un seul créneau par heure : le robot passe une fois par heure." };
  const reserve = entier(reserveCible, 0, 50);
  if (reserve === null) return { erreur: "Réserve cible : un nombre entier entre 0 et 50." };
  const seuil = entier(seuilAlerte, 0, 100);
  if (seuil === null) return { erreur: "Seuil d’alerte : un nombre entier entre 0 et 100." };
  const plafond = entier(plafondGenerationsJour, 0, 50);
  if (plafond === null) return { erreur: "Plafond de générations : un nombre entier entre 0 et 50." };
  return { donnees: { actif: Boolean(actif), creneaux: liste, reserveCible: reserve, seuilAlerte: seuil, plafondGenerationsJour: plafond } };
}

export async function enregistrerReglagesCore(prisma, donnees, maintenant = new Date()) {
  const v = validerReglages(donnees);
  if (v.erreur) return v;
  const avant = await lireReglages(prisma);
  const data = { ...v.donnees, ...(v.donnees.actif && !avant.actif ? { activeLe: maintenant } : {}) };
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
  const dernier = await T(prisma).findFirst({ where: { statut: { in: ["propose", "valide", "en_cours", "publie", "simule"] } }, orderBy: { creeLe: "desc" } });
  if (dernier?.corps) return introDe(dernier.corps);
  return repli ? (await repli().catch(() => "")) ?? "" : "";
}

// ─── Choix des fiches ────────────────────────────────────────────────────────

// Fiches déjà prises : dans la file, publiées sur X (et, en mode test,
// simulées, pour ne pas reproposer la même fiche toute la semaine), ignorées.
export async function fichesExclues(prisma, env = process.env) {
  const statuts = [...DANS_LA_FILE, "publie", ...(modeSimulation(env) ? ["simule"] : [])];
  const [lignes, ignorees] = await Promise.all([T(prisma).findMany({ where: { statut: { in: statuts } } }), prisma.tweetLongFicheIgnoree.findMany({})]);
  return new Set([...lignes.map((l) => l.ficheId), ...ignorees.map((i) => i.ficheId)].filter((id) => id !== null && id !== undefined));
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

async function dernierCandidatDeLaFile(prisma) {
  const d = await T(prisma).findFirst({ where: { statut: { in: DANS_LA_FILE } }, orderBy: { creeLe: "desc" } });
  return d?.candidat ?? null;
}

// ─── Génération (même code que le bouton de /test/reseaux/<id>) ─────────────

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

// Prépare UNE proposition pour `fiche` (réutilisation ou génération).
// → { cree } | { ignoree, raison } | { stop: raison }
async function preparerFiche(deps, fiche, { jour, maintenant, introPrecedente }) {
  const { prisma } = deps;
  const stocke = tweetStocke(fiche);
  if (stocke) {
    const controle = controlerCorps(stocke.corps_modele, fiche, { introPrecedente });
    if (controle.valide) {
      const cree = await T(prisma).create({ data: { ficheId: fiche.ficheId, candidat: fiche.candidat, titre: fiche.titre, ...donneesTexte(fiche, controle), imageUrl: urlCarte(fiche.ficheId), statut: "propose", cout: 0, nbGenerations: 0, creeLe: maintenant } });
      return { cree, reutilise: true };
    }
  }
  if (!deps.cleConfiguree) return { stop: "ANTHROPIC_API_KEY absente : génération impossible." };
  const g = await generer(deps, fiche, { jour, introPrecedente });
  if (g.plafond) return { stop: "plafond de générations du jour atteint", cout: g.cout };
  if (g.refus) {
    const raison = `Refusée deux fois par les contrôles : ${g.refus}`;
    if (await ignorerFiche(prisma, fiche, raison, maintenant)) await deps.alerter({ type: "ignoree", fiche, raison });
    return { ignoree: true, raison, cout: g.cout };
  }
  const cree = await T(prisma).create({ data: { ficheId: fiche.ficheId, candidat: fiche.candidat, titre: fiche.titre, ...donneesTexte(fiche, g.controle), imageUrl: urlCarte(fiche.ficheId), statut: "propose", cout: g.cout, nbGenerations: g.appels, creeLe: maintenant } });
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
//          cleConfiguree, introPrecedente?, env, maintenant, alerter, log, horloge? }
// → { resultat, raison?, creees: [id], ignorees: [ficheId] }
export async function preparerCore(deps, { manuel = false } = {}) {
  const { prisma, env = process.env, maintenant = new Date(), alerter = async () => {} } = deps;
  const horloge = deps.horloge ?? (() => Date.now());
  const debut = horloge();
  const d = { ...deps, alerter };
  if (!publicationAutorisee(env)) return { resultat: "ignore", raison: `hors production (VERCEL_ENV=${env.VERCEL_ENV ?? "absent"})`, creees: [], ignorees: [] };
  const { jour, heure } = partiesParis(maintenant);
  if (!manuel && (heure < HEURE_DEBUT_PREPARATION || heure > HEURE_FIN_PREPARATION)) return { resultat: "ignore", raison: "hors des heures de préparation (7h-22h)", creees: [], ignorees: [] };

  const reglages = await lireReglages(prisma);
  const enFile = await T(prisma).count({ where: { statut: { in: ["propose", "valide"] } } });
  const aPreparer = manuel ? PAR_PASSAGE : Math.min(PAR_PASSAGE, reglages.reserveCible - enFile);
  const creees = [];
  const ignorees = [];
  let raison = null;

  if (aPreparer <= 0) raison = `réserve suffisante (${enFile}/${reglages.reserveCible})`;
  else {
    const exclues = await fichesExclues(prisma, env);
    const ordre = ordreDeChoix(await d.fiches.liste(), { exclues, maintenant });
    let dernier = await dernierCandidatDeLaFile(prisma);
    const intro0 = await introDuDernier(prisma, deps.introPrecedente);
    let introPrecedente = intro0;
    for (let essais = 0; creees.length < aPreparer && ordre.length && essais < ESSAIS_PAR_PASSAGE; essais++) {
      if (horloge() - debut > DUREE_MAX_PREPARATION_MS) {
        raison = "temps du passage écoulé";
        break;
      }
      const choisie = prochaineFiche(ordre, dernier);
      ordre.splice(ordre.indexOf(choisie), 1);
      const fiche = await d.fiches.lire(choisie.ficheId);
      if (!fiche) continue;
      const r = await preparerFiche(d, fiche, { jour, maintenant, introPrecedente });
      if (r.stop) {
        raison = r.stop;
        break;
      }
      if (r.ignoree) ignorees.push(fiche.ficheId);
      if (r.cree) {
        creees.push(r.cree.id);
        dernier = fiche.candidat;
        introPrecedente = introDe(r.cree.corps) || introPrecedente;
      }
    }
    if (creees.length < aPreparer && !raison && !ordre.length) {
      raison = "plus aucune fiche disponible";
      if (await marquerJour(prisma, "alerteStockLe", jour)) await alerter({ type: "stock" });
    }
  }

  // « X tweets à relire » : une fois par jour, une fois la réserve remplie ou à partir de midi.
  const aRelire = await T(prisma).count({ where: { statut: "propose" } });
  const remplie = enFile + creees.length >= reglages.reserveCible;
  if (aRelire > 0 && (remplie || heure >= HEURE_MAIL_RELECTURE || manuel) && (await marquerJour(prisma, "alertePropositionsLe", jour))) await alerter({ type: "relire", nombre: aRelire });

  return { resultat: creees.length ? "prepare" : "ignore", ...(raison ? { raison } : {}), creees, ignorees };
}

// ─── Relecture et file (boutons de /test/tweets) ─────────────────────────────

async function ligne(prisma, id, statut) {
  return T(prisma).findFirst({ where: { id, ...(statut ? { statut } : {}) } });
}

export async function ordreFinDeFile(prisma) {
  const r = await T(prisma).aggregate({ where: { statut: "valide" }, _max: { ordre: true } });
  return (r?._max?.ordre ?? 0) + 1;
}

// Modifier : corps corrigé, contrôles relancés. La fin fixe reste celle du code.
// Un refus est enregistré (niveau « refus ») et bloque la validation.
export async function modifierCore({ prisma, fiches }, id, corps) {
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Tweet introuvable ou déjà validé." };
  const fiche = await fiches.lire(p.ficheId);
  if (!fiche) return { ok: false, erreur: "Fiche introuvable ou plus publiée." };
  const controle = controlerCorps(corps, fiche);
  if (!controle.corps) return { ok: false, erreur: "Texte vide." };
  await T(prisma).update({ where: { id }, data: donneesTexte(fiche, controle) });
  return controle.valide ? { ok: true } : { ok: true, refus: controle.erreurs };
}

// Valider : contrôles relancés ; le texte est figé (corps + fin fixe) et le
// tweet passe en fin de file.
export async function validerCore({ prisma, fiches, maintenant = new Date() }, id) {
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Tweet introuvable ou déjà validé." };
  const fiche = await fiches.lire(p.ficheId);
  if (!fiche) return { ok: false, erreur: "Fiche introuvable ou plus publiée." };
  const controle = controlerCorps(p.corps, fiche);
  if (!controle.valide) {
    await T(prisma).update({ where: { id }, data: { avertissements: listeAvertissements(controle) } });
    return { ok: false, erreur: `Validation impossible : ${controle.erreurs.join(" ; ")}` };
  }
  const r = await T(prisma).updateMany({ where: { id, statut: "propose" }, data: { ...donneesTexte(fiche, controle), statut: "valide", ordre: await ordreFinDeFile(prisma), valideLe: maintenant } });
  return r.count === 1 ? { ok: true } : { ok: false, erreur: "Le tweet a changé entre-temps : rechargez la page." };
}

export async function toutValiderCore(deps, confirmation) {
  if (String(confirmation ?? "").trim().toLowerCase() !== "oui") return { ok: false, erreur: "Confirmation manquante : tapez « oui »." };
  const propositions = await T(deps.prisma).findMany({ where: { statut: "propose" }, orderBy: { creeLe: "asc" } });
  const refuses = [];
  let valides = 0;
  for (const p of propositions) {
    const r = await validerCore(deps, p.id);
    if (r.ok) valides += 1;
    else refuses.push(`${p.candidat ?? p.ficheId} : ${r.erreur}`);
  }
  return { ok: true, valides, refuses };
}

// Régénérer : nouvelle génération (comptée dans le plafond), qui remplace le texte proposé.
export async function regenererCore(deps, id) {
  const { prisma, maintenant = new Date(), env = process.env } = deps;
  if (!publicationAutorisee(env) && !deps.demo) return { ok: false, erreur: "Génération réservée à la production." };
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Tweet introuvable ou déjà validé." };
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

// Rejeter : la fiche ne sera plus proposée (TweetLongFicheIgnoree).
export async function rejeterCore({ prisma, maintenant = new Date() }, id) {
  const p = await ligne(prisma, id, "propose");
  if (!p) return { ok: false, erreur: "Tweet introuvable ou déjà validé." };
  const r = await T(prisma).updateMany({ where: { id, statut: "propose" }, data: { statut: "rejete" } });
  if (r.count !== 1) return { ok: false, erreur: "Le tweet a changé entre-temps." };
  await ignorerFiche(prisma, { ficheId: p.ficheId, candidat: p.candidat, titre: p.titre }, RAISON_REJET, maintenant);
  return { ok: true };
}

export const fileValidee = (prisma) => T(prisma).findMany({ where: { statut: "valide" }, orderBy: { ordre: "asc" } });

// Échange la place d'un tweet validé avec son voisin (sens -1 : monter).
export async function deplacerCore(prisma, id, sens) {
  const file = await fileValidee(prisma);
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

// Premier tweet validé, verrouillé pour (jour, creneau) en UN updateMany conditionnel.
async function prendreSuivant(prisma, { jour, creneau, maintenant }) {
  const suivant = await T(prisma).findFirst({ where: { statut: "valide" }, orderBy: { ordre: "asc" } });
  if (!suivant) return { vide: true };
  try {
    const prise = await T(prisma).updateMany({ where: { id: suivant.id, statut: "valide" }, data: { statut: "en_cours", jourParis: dateDuJour(jour), creneau, tenteLe: maintenant } });
    if (prise.count !== 1) return { publication: null };
  } catch (error) {
    if (estUnique(error)) return { publication: null };
    throw error;
  }
  return { publication: { ...suivant, statut: "en_cours", jourParis: dateDuJour(jour), creneau } };
}

// Publie un tweet déjà verrouillé. Mode test : tout sauf l'appel à Buffer.
async function publierVerrouille({ prisma, publication, env, publier, alerter, log }) {
  if (modeSimulation(env)) {
    const p = await T(prisma).update({ where: { id: publication.id }, data: { statut: "simule", publieLe: new Date(), erreur: null } });
    log.log(`[tweet-long] simulation (sans Buffer) : ${publication.id} (${publication.creneau})`);
    await alerter({ type: "publie", publication: p, simulation: true });
    return { resultat: "simule", publication: p };
  }
  try {
    const r = await publier({ texte: publication.texte, imageUrl: publication.imageUrl });
    const p = await T(prisma).update({ where: { id: publication.id }, data: { statut: "publie", bufferPostId: r.bufferPostId ?? null, lienX: r.lienX ?? null, sansImage: Boolean(r.sansImage), publieLe: new Date(), erreur: r.sansImage ? `Publié sans image : ${r.raisonSansImage ?? "image refusée"}`.slice(0, 1000) : null } });
    log.log(`[tweet-long] publié : ${publication.id} (${publication.creneau})${r.sansImage ? " sans image" : ""}`);
    await alerter({ type: "publie", publication: p, sansImage: Boolean(r.sansImage), raisonSansImage: r.raisonSansImage ?? null });
    return { resultat: "publie", publication: p };
  } catch (error) {
    const erreur = masquerSecrets(error?.message ?? "erreur inconnue", [env.BUFFER_API_KEY]).slice(0, 1000);
    const p = await T(prisma).update({ where: { id: publication.id }, data: { statut: "echec", erreur } });
    log.error(`[tweet-long] échec : ${publication.id} : ${erreur}`);
    if (erreurAuthentification(error)) {
      await prisma.tweetLongReglages.updateMany({ where: { id: 1 }, data: { actif: false } });
      await alerter({ type: "auth", erreur, publication: p });
    } else await alerter({ type: "echec", erreur, publication: p });
    return { resultat: "echec", raison: erreur, publication: p, auth: erreurAuthentification(error) };
  }
}

// Passage du robot de publication.
// deps : { prisma, publier, env, maintenant, alerter, log }
export async function passageRobot({ prisma, publier, env = process.env, maintenant = new Date(), alerter = async () => {}, log = console }) {
  if (!publicationAutorisee(env)) return { resultat: "ignore", raison: `hors production (VERCEL_ENV=${env.VERCEL_ENV ?? "absent"})` };
  const reglages = await lireReglages(prisma);
  if (!reglages.actif) return { resultat: "ignore", raison: "publication automatique désactivée" };
  const { jour, creneau, precedents } = creneauCourant(reglages.creneaux, maintenant);
  if (!creneau) return { resultat: "ignore", raison: "aucun créneau passé aujourd’hui" };

  const manques = await noterCreneauxManques(prisma, { jour, precedents, reglages, maintenant });
  await libererEnCoursBloques(prisma, maintenant);
  const base = { creneau, jour, ...(manques.length ? { manques } : {}) };
  if (await T(prisma).count({ where: { jourParis: dateDuJour(jour), creneau } })) return { ...base, resultat: "ignore", raison: `créneau ${creneau} déjà servi` };

  if (!(await T(prisma).count({ where: { statut: "valide" } }))) {
    if (await noterNonServi(prisma, { jour, creneau, raison: "File validée vide.", maintenant })) await alerter({ type: "vide", creneau, jour });
    return { ...base, resultat: "non_servi", raison: "file validée vide" };
  }
  const { publication, vide } = await prendreSuivant(prisma, { jour, creneau, maintenant });
  if (vide) return { ...base, resultat: "ignore", raison: "file validée vide" };
  if (!publication) return { ...base, resultat: "ignore", raison: "créneau pris par une autre exécution" };
  return { ...base, ...(await publierVerrouille({ prisma, publication, env, publier, alerter, log })) };
}

// Créneaux déjà pris (toutes lignes avec jourParis / creneau), en "jour|creneau".
export async function creneauxOccupes(prisma, depuisJour) {
  const lignes = await T(prisma).findMany({ where: { jourParis: { gte: dateDuJour(depuisJour) } } });
  return new Set(lignes.filter((l) => l.creneau).map((l) => `${jourDeDate(l.jourParis)}|${l.creneau}`));
}

export async function planning({ prisma, reglages, file, maintenant = new Date() }) {
  const occupes = await creneauxOccupes(prisma, jourParis(maintenant));
  return prochainsCreneaux(file.length, { creneaux: reglages.creneaux, maintenant, occupes });
}

// « Publier le suivant maintenant » : rattaché au prochain créneau libre,
// qu'il consomme. Ignore l'interrupteur mais garde tous les verrous.
export async function publierMaintenantCore({ prisma, publier, env = process.env, maintenant = new Date(), alerter = async () => {}, log = console }) {
  if (!publicationAutorisee(env)) return { resultat: "ignore", raison: `hors production (VERCEL_ENV=${env.VERCEL_ENV ?? "absent"})` };
  const reglages = await lireReglages(prisma);
  await libererEnCoursBloques(prisma, maintenant);
  if (!(await T(prisma).count({ where: { statut: "valide" } }))) return { resultat: "ignore", raison: "file validée vide" };
  const [cible] = prochainsCreneaux(1, { creneaux: reglages.creneaux, maintenant, occupes: await creneauxOccupes(prisma, jourParis(maintenant)) });
  if (!cible) return { resultat: "ignore", raison: "aucun créneau réglé" };
  const { publication } = await prendreSuivant(prisma, { ...cible, maintenant });
  if (!publication) return { resultat: "ignore", raison: "créneau ou tweet pris par une autre exécution" };
  return { ...cible, ...(await publierVerrouille({ prisma, publication, env, publier, alerter, log })) };
}

// Réserve validée sous le seuil : une alerte par jour au plus, après le
// dernier créneau du jour (18:00 par défaut).
export async function verifierAlertes({ prisma, maintenant = new Date(), alerter = async () => {} }) {
  const reglages = await lireReglages(prisma);
  const { jour, dernierDuJour } = creneauCourant(reglages.creneaux, maintenant);
  if (!reglages.actif || !dernierDuJour || reglages.alerteReserveLe === jour) return [];
  const nombre = await T(prisma).count({ where: { statut: "valide" } });
  if (nombre >= reglages.seuilAlerte) return [];
  if (!(await marquerJour(prisma, "alerteReserveLe", jour))) return [];
  await alerter({ type: "reserve", nombre, seuil: reglages.seuilAlerte, parJour: normaliserCreneaux(reglages.creneaux).length });
  return ["reserve"];
}
