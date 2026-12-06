import { configInstagram, creerClientInstagram, erreurDeJeton, masquerSecrets, publierCarrousel } from "./instagram-api.js";
import { CRENEAUX_DEFAUT, creneauCourant, dateDuJour, instantParis, jourDeDate, jourParis, minutesDepuisHeure, normaliserCreneaux, prochainsCreneaux } from "./instagram-horaire.js";

// Robot de publication Instagram (/api/cron/instagram, toutes les heures pile)
// et gestion de la file (/test/instagram). Deux carrousels par jour par
// défaut, à 10:00 et 18:00 heure de Paris (InstagramReglages.creneaux).
// Toutes les dépendances (prisma, fetch, horloge, envoi d'e-mail, suppression
// Blob) sont injectées : testé sans réseau ni base par scripts/instagram.test.js
// (base en mémoire, src/lib/instagram-memoire.js).
//
// À chaque passage :
//   1. rien hors production (VERCEL_ENV) ni si la publication est désactivée ;
//   2. créneau à servir = le dernier créneau du jour déjà passé (Paris) ;
//   3. rien si une ligne existe déjà pour (aujourd'hui, ce créneau) ;
//   4. pas de rattrapage : un créneau antérieur resté vide est noté
//      « non servi » (ligne sans slides, qui occupe le créneau) ;
//   5. verrou : la première publication en_attente passe à en_cours avec
//      jourParis et creneau en UN updateMany conditionnel (statut =
//      en_attente) ; l'index unique (jourParis, creneau) bloque toute seconde
//      tentative sur le créneau. On ne continue que si une ligne a changé.

export const STATUTS = ["en_attente", "en_cours", "publie", "echec", "retire", "non_servi"];
export const EN_COURS_MAX_MS = 10 * 60 * 1000;
export const JOURS_AVANT_MENAGE = 30;
export const REGLAGES_DEFAUT = { actif: false, creneaux: CRENEAUX_DEFAUT, seuilAlerte: 6, remplissageAuto: false, reserveCible: 4, generationsMaxParJour: 6 };
export const CRENEAUX_MAX = 6;

export const publicationAutorisee = (env = process.env) => env.VERCEL_ENV === "production";
export const modeSimulation = (env = process.env) => env.INSTAGRAM_DRY_RUN === "1";

const estUnique = (error) => error?.code === "P2002";

// Ligne de réglages (id = 1), créée avec les valeurs par défaut si absente.
export async function lireReglages(prisma) {
  const ligne = await prisma.instagramReglages.findUnique({ where: { id: 1 } });
  if (ligne) return ligne;
  try {
    return await prisma.instagramReglages.create({ data: { id: 1, ...REGLAGES_DEFAUT } });
  } catch (error) {
    if (!estUnique(error)) throw error;
    return prisma.instagramReglages.findUnique({ where: { id: 1 } });
  }
}

// Réglages validés → { donnees } ou { erreur }.
// Le robot passe une fois par heure (à l'heure pile) : un créneau à 10:30 est
// servi au passage de 11:00, et deux créneaux dans la même heure se
// gêneraient (le premier serait noté « non servi »). 23:00 au plus.
export function validerReglages({ actif, creneaux, seuilAlerte, remplissageAuto, reserveCible, generationsMaxParJour }) {
  const bruts = (Array.isArray(creneaux) ? creneaux : []).map((c) => String(c ?? "").trim()).filter(Boolean);
  if (!bruts.length) return { erreur: "Au moins un créneau." };
  const illisible = bruts.find((c) => minutesDepuisHeure(c) === null);
  if (illisible) return { erreur: `Créneau illisible : « ${illisible} » (HH:MM attendu).` };
  const liste = normaliserCreneaux(bruts);
  if (liste.length > CRENEAUX_MAX) return { erreur: `${CRENEAUX_MAX} créneaux au plus.` };
  if (liste.some((c) => minutesDepuisHeure(c) > 23 * 60)) return { erreur: "23:00 au plus : le robot passe une fois par heure, à l’heure pile." };
  const heures = liste.map((c) => c.slice(0, 2));
  if (new Set(heures).size !== heures.length) return { erreur: "Un seul créneau par heure : le robot passe une fois par heure." };
  const seuil = Number(seuilAlerte);
  if (!Number.isInteger(seuil) || seuil < 0 || seuil > 100) return { erreur: "Seuil d’alerte : un nombre entier entre 0 et 100." };
  const donnees = { actif: Boolean(actif), creneaux: liste, seuilAlerte: seuil };
  // Remplissage automatique de la file (src/lib/instagram-remplissage.js),
  // quand le formulaire l'envoie.
  if (reserveCible !== undefined || generationsMaxParJour !== undefined || remplissageAuto !== undefined) {
    const r = validerReglagesRemplissage({ remplissageAuto, reserveCible, generationsMaxParJour });
    if (r.erreur) return r;
    Object.assign(donnees, r.donnees);
  }
  return { donnees };
}

const entier = (v, min, max) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

// Réglages du remplissage automatique (src/lib/instagram-remplissage.js) → { donnees } ou { erreur }.
export function validerReglagesRemplissage({ remplissageAuto, reserveCible, generationsMaxParJour }) {
  const reserve = entier(reserveCible, 0, 30);
  if (reserve === null) return { erreur: "Réserve cible : un nombre entier entre 0 et 30." };
  const plafond = entier(generationsMaxParJour, 0, 30);
  if (plafond === null) return { erreur: "Générations par jour : un nombre entier entre 0 et 30." };
  return { donnees: { remplissageAuto: Boolean(remplissageAuto), reserveCible: reserve, generationsMaxParJour: plafond } };
}

// Enregistre les réglages ; note l'heure de mise en route quand on (ré)active.
export async function enregistrerReglagesCore(prisma, donnees, maintenant = new Date()) {
  const v = validerReglages(donnees);
  if (v.erreur) return v;
  const avant = await lireReglages(prisma);
  const data = { ...v.donnees, ...(v.donnees.actif && !avant.actif ? { activeLe: maintenant } : {}) };
  await prisma.instagramReglages.update({ where: { id: 1 }, data });
  return { donnees: data };
}

export const fileAttente = (prisma) => prisma.instagramPublication.findMany({ where: { statut: "en_attente" }, orderBy: { ordre: "asc" } });

// Position de fin de file (ordre le plus grand + 1, toutes lignes confondues).
export async function ordreFinDeFile(prisma) {
  const r = await prisma.instagramPublication.aggregate({ _max: { ordre: true } });
  return (r?._max?.ordre ?? 0) + 1;
}

// Créneaux déjà pris (toutes lignes avec jourParis / creneau), en "jour|creneau".
export async function creneauxOccupes(prisma, depuisJour) {
  const lignes = await prisma.instagramPublication.findMany({ where: { jourParis: { gte: dateDuJour(depuisJour) } } });
  return new Set(lignes.filter((l) => l.creneau).map((l) => `${jourDeDate(l.jourParis)}|${l.creneau}`));
}

// Créneau prévu pour chaque carrousel de la file, dans l'ordre.
export async function planning({ prisma, reglages, file, maintenant = new Date() }) {
  const occupes = await creneauxOccupes(prisma, jourParis(maintenant));
  return prochainsCreneaux(file.length, { creneaux: reglages.creneaux, maintenant, occupes });
}

// ─── Gestion de la file (boutons de /test/instagram) ────────────────────────

// Échange la place d'un carrousel en attente avec son voisin (sens -1 : monter).
export async function deplacer(prisma, id, sens) {
  const file = await fileAttente(prisma);
  const i = file.findIndex((p) => p.id === id);
  const j = i + sens;
  if (i < 0 || j < 0 || j >= file.length) return { ok: false };
  const [a, b] = [file[i], file[j]];
  await prisma.$transaction([
    prisma.instagramPublication.update({ where: { id: a.id }, data: { ordre: b.ordre } }),
    prisma.instagramPublication.update({ where: { id: b.id }, data: { ordre: a.ordre } }),
  ]);
  return { ok: true };
}

export async function retirer(prisma, id) {
  const r = await prisma.instagramPublication.updateMany({ where: { id, statut: "en_attente" }, data: { statut: "retire" } });
  return { ok: r.count === 1 };
}

// « Réessayer » un carrousel en échec : une COPIE repart en tête de file,
// pour le prochain créneau libre. La ligne en échec reste dans l'historique
// et garde son créneau (pas de nouvelle tentative sur ce créneau-là).
export async function reessayer(prisma, id, nouvelId) {
  const p = await prisma.instagramPublication.findFirst({ where: { id, statut: "echec" } });
  if (!p) return { ok: false };
  const deja = await prisma.instagramPublication.count({ where: { reference: p.reference, statut: { in: ["en_attente", "en_cours"] } } });
  if (deja) return { ok: false };
  const tete = await prisma.instagramPublication.aggregate({ where: { statut: "en_attente" }, _min: { ordre: true } });
  const ordre = (tete?._min?.ordre ?? (await ordreFinDeFile(prisma))) - 1;
  const { ficheId, format, reference, candidat, titre, slides, legende, origine = "manuel" } = p;
  const copie = await prisma.instagramPublication.create({ data: { id: nouvelId, ficheId, format, reference, candidat, titre, slides, legende, ordre, statut: "en_attente", origine } });
  return { ok: true, id: copie.id };
}

// ─── Publication ─────────────────────────────────────────────────────────────

// Passe en échec les publications restées "en_cours" plus de 10 minutes
// (fonction interrompue) : jamais republiées automatiquement.
async function libererEnCoursBloques(prisma, maintenant) {
  const limite = new Date(maintenant.getTime() - EN_COURS_MAX_MS);
  await prisma.instagramPublication.updateMany({
    where: { statut: "en_cours", tenteLe: { lt: limite } },
    data: { statut: "echec", erreur: "Publication interrompue (plus de 10 minutes sans réponse). Vérifiez sur Instagram avant de réessayer." },
  });
}

// Note un créneau « non servi » (ligne sans slides qui occupe le créneau).
// → true si la ligne a été créée, false si le créneau était déjà pris.
async function noterNonServi(prisma, { jour, creneau, raison, maintenant }) {
  try {
    await prisma.instagramPublication.create({
      data: { format: "créneau", reference: `creneau/${jour}/${creneau}`, slides: [], legende: "", ordre: 0, statut: "non_servi", jourParis: dateDuJour(jour), creneau, erreur: raison, tenteLe: maintenant },
    });
    return true;
  } catch (error) {
    if (estUnique(error)) return false;
    throw error;
  }
}

// Créneaux antérieurs du jour restés sans ligne (robot absent ou en panne).
// Seulement ceux postérieurs à la mise en route de la publication.
async function noterCreneauxManques(prisma, { jour, precedents, reglages, maintenant }) {
  const notes = [];
  for (const c of precedents) {
    const instant = instantParis(jour, minutesDepuisHeure(c));
    if (reglages.activeLe && new Date(reglages.activeLe) > instant) continue;
    const existe = await prisma.instagramPublication.count({ where: { jourParis: dateDuJour(jour), creneau: c } });
    if (!existe && (await noterNonServi(prisma, { jour, creneau: c, raison: "Créneau manqué (robot absent ou en panne) : pas de rattrapage.", maintenant }))) notes.push(c);
  }
  return notes;
}

// Pause automatique après une erreur de jeton (code 190) et alerte.
async function pauseJeton(prisma, { alerter, erreur }) {
  await prisma.instagramReglages.updateMany({ where: { id: 1 }, data: { actif: false } });
  await alerter({ type: "jeton", erreur });
}

// Publie une publication déjà verrouillée (statut en_cours, créneau posé).
async function publierVerrouillee({ prisma, client, publication, env, attente, alerter, masquer, log }) {
  try {
    const r = await publierCarrousel(client, { slides: publication.slides, legende: publication.legende, simulation: modeSimulation(env), attente });
    const p = await prisma.instagramPublication.update({
      where: { id: publication.id },
      data: { statut: "publie", mediaId: r.mediaId, permalink: r.permalink, publieLe: new Date(), simulation: r.simulation, erreur: null },
    });
    log.log(`[instagram] ${r.simulation ? "simulation (sans media_publish)" : "publié"} : ${publication.id} (${publication.creneau})`);
    // E-mail après chaque publication : lien du post, fiche, origine.
    await alerter({ type: "publie", publication: p });
    return { resultat: "publie", publication: p };
  } catch (error) {
    const erreur = masquer(error?.message ?? "erreur inconnue").slice(0, 1000);
    const p = await prisma.instagramPublication.update({ where: { id: publication.id }, data: { statut: "echec", erreur } });
    log.error(`[instagram] échec : ${publication.id} : ${erreur}`);
    if (erreurDeJeton(error)) await pauseJeton(prisma, { alerter, erreur });
    else await alerter({ type: "echec", erreur, publication: p });
    return { resultat: "echec", raison: erreur, publication: p, jeton: erreurDeJeton(error) };
  }
}

// Prend la première publication en attente pour (jour, creneau) : un seul
// updateMany conditionnel ; l'index unique bloque une seconde prise.
// → la publication verrouillée, ou null.
async function prendreSuivante(prisma, { jour, creneau, maintenant }) {
  const suivante = await prisma.instagramPublication.findFirst({ where: { statut: "en_attente" }, orderBy: { ordre: "asc" } });
  if (!suivante) return { vide: true };
  try {
    const prise = await prisma.instagramPublication.updateMany({
      where: { id: suivante.id, statut: "en_attente" },
      data: { statut: "en_cours", jourParis: dateDuJour(jour), creneau, tenteLe: maintenant },
    });
    if (prise.count !== 1) return { publication: null };
  } catch (error) {
    if (estUnique(error)) return { publication: null };
    throw error;
  }
  return { publication: { ...suivante, statut: "en_cours", jourParis: dateDuJour(jour), creneau } };
}

// Client et quota. → { client, masquer } ou { stop: {resultat, raison} }.
async function preparerClient({ prisma, env, fetchFn, attendre, alerter }) {
  const config = configInstagram(env);
  if (config.manque) return { stop: { resultat: "ignore", raison: config.manque } };
  const client = creerClientInstagram({ ...config, fetch: fetchFn, ...(attendre ? { attendre } : {}) });
  const masquer = (t) => masquerSecrets(t, [config.jeton]);
  try {
    const q = await client.quota();
    if (q.utilise >= q.total) return { client, masquer, quotaAtteint: `quota atteint (${q.utilise}/${q.total} sur 24 h)` };
  } catch (error) {
    const raison = masquer(`quota illisible : ${error.message}`);
    if (erreurDeJeton(error)) {
      await pauseJeton(prisma, { alerter, erreur: raison });
      return { stop: { resultat: "echec", raison, jeton: true } };
    }
    return { stop: { resultat: "ignore", raison } };
  }
  return { client, masquer };
}

// Passage du robot. → { resultat: "ignore" | "publie" | "echec" | "non_servi", raison?, publication?, creneau? }
export async function passageRobot({ prisma, env = process.env, fetch: fetchFn = globalThis.fetch, maintenant = new Date(), attendre, attente, alerter = async () => {}, log = console }) {
  if (!publicationAutorisee(env)) return { resultat: "ignore", raison: `hors production (VERCEL_ENV=${env.VERCEL_ENV ?? "absent"})` };
  const reglages = await lireReglages(prisma);
  if (!reglages.actif) return { resultat: "ignore", raison: "publication automatique désactivée" };
  const { jour, creneau, precedents } = creneauCourant(reglages.creneaux, maintenant);
  if (!creneau) return { resultat: "ignore", raison: "aucun créneau passé aujourd’hui" };

  const manques = await noterCreneauxManques(prisma, { jour, precedents, reglages, maintenant });
  await libererEnCoursBloques(prisma, maintenant);
  const base = { creneau, jour, ...(manques.length ? { manques } : {}) };
  if (await prisma.instagramPublication.count({ where: { jourParis: dateDuJour(jour), creneau } })) return { ...base, resultat: "ignore", raison: `créneau ${creneau} déjà servi` };

  // File vide au moment du créneau : noté et signalé (une fois, grâce à l'index).
  if (!(await prisma.instagramPublication.count({ where: { statut: "en_attente" } }))) {
    if (await noterNonServi(prisma, { jour, creneau, raison: "File d’attente vide.", maintenant })) await alerter({ type: "vide", creneau, jour });
    return { ...base, resultat: "non_servi", raison: "file d’attente vide" };
  }

  const prep = await preparerClient({ prisma, env, fetchFn, attendre, alerter });
  if (prep.stop) return { ...base, ...prep.stop };
  if (prep.quotaAtteint) {
    await noterNonServi(prisma, { jour, creneau, raison: `Quota Instagram atteint : ${prep.quotaAtteint}.`, maintenant });
    return { ...base, resultat: "non_servi", raison: prep.quotaAtteint };
  }

  const { publication, vide } = await prendreSuivante(prisma, { jour, creneau, maintenant });
  if (vide) return { ...base, resultat: "ignore", raison: "file d’attente vide" };
  if (!publication) return { ...base, resultat: "ignore", raison: "créneau pris par une autre exécution" };
  return { ...base, ...(await publierVerrouillee({ prisma, client: prep.client, publication, env, attente, alerter, masquer: prep.masquer, log })) };
}

// « Publier le suivant maintenant » (bouton de /test/instagram) : rattaché au
// prochain créneau libre (le créneau courant s'il n'est pas servi, sinon le
// suivant, aujourd'hui ou plus tard), qu'il consomme. Ignore l'interrupteur
// mais garde tous les verrous ; jamais hors production.
export async function publierMaintenantCore({ prisma, env = process.env, fetch: fetchFn = globalThis.fetch, maintenant = new Date(), attendre, attente, alerter = async () => {}, log = console }) {
  if (!publicationAutorisee(env)) return { resultat: "ignore", raison: `hors production (VERCEL_ENV=${env.VERCEL_ENV ?? "absent"})` };
  const reglages = await lireReglages(prisma);
  await libererEnCoursBloques(prisma, maintenant);
  if (!(await prisma.instagramPublication.count({ where: { statut: "en_attente" } }))) return { resultat: "ignore", raison: "file d’attente vide" };
  const [cible] = prochainsCreneaux(1, { creneaux: reglages.creneaux, maintenant, occupes: await creneauxOccupes(prisma, jourParis(maintenant)) });
  if (!cible) return { resultat: "ignore", raison: "aucun créneau réglé" };
  const prep = await preparerClient({ prisma, env, fetchFn, attendre, alerter });
  if (prep.stop) return prep.stop;
  if (prep.quotaAtteint) return { resultat: "ignore", raison: prep.quotaAtteint };
  const { publication } = await prendreSuivante(prisma, { ...cible, maintenant });
  if (!publication) return { resultat: "ignore", raison: "créneau ou carrousel pris par une autre exécution" };
  return { ...cible, ...(await publierVerrouillee({ prisma, client: prep.client, publication, env, attente, alerter, masquer: prep.masquer, log })) };
}

// ─── Alertes et ménage (à chaque passage du robot, en production) ───────────

// File sous le seuil : une alerte par jour au plus, après le dernier créneau
// du jour (18:00 par défaut).
export async function verifierAlertes({ prisma, maintenant = new Date(), alerter = async () => {} }) {
  const reglages = await lireReglages(prisma);
  const { jour, dernierDuJour } = creneauCourant(reglages.creneaux, maintenant);
  if (!reglages.actif || !dernierDuJour || reglages.alerteFileLe === jour) return [];
  const nombre = await prisma.instagramPublication.count({ where: { statut: "en_attente" } });
  if (nombre >= reglages.seuilAlerte) return [];
  const r = await prisma.instagramReglages.updateMany({ where: { id: 1, OR: [{ alerteFileLe: null }, { alerteFileLe: { not: jour } }] }, data: { alerteFileLe: jour } });
  if (r.count !== 1) return [];
  await alerter({ type: "file", nombre, seuil: reglages.seuilAlerte, parJour: normaliserCreneaux(reglages.creneaux).length });
  return ["file"];
}

// Supprime de Blob les JPEG des posts publiés depuis plus de 30 jours ; la
// ligne reste (slidesSupprimeesLe renseigné). Une slide partagée avec une
// ligne encore utile (copie « Réessayer » en attente) est gardée.
export async function menageBlob({ prisma, supprimer, maintenant = new Date() }) {
  const limite = new Date(maintenant.getTime() - JOURS_AVANT_MENAGE * 24 * 3600 * 1000);
  const anciennes = await prisma.instagramPublication.findMany({ where: { statut: "publie", publieLe: { lt: limite }, slidesSupprimeesLe: null }, take: 20 });
  for (const pub of anciennes) {
    const utiles = await prisma.instagramPublication.findMany({ where: { reference: pub.reference, statut: { in: ["en_attente", "en_cours"] } } });
    const gardees = new Set(utiles.flatMap((u) => u.slides));
    const aSupprimer = pub.slides.filter((s) => !gardees.has(s));
    if (aSupprimer.length) await supprimer(aSupprimer);
    await prisma.instagramPublication.update({ where: { id: pub.id }, data: { slidesSupprimeesLe: maintenant } });
  }
  return anciennes.length;
}
