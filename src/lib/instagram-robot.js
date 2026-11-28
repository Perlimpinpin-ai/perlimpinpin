import { creerClientInstagram, publierCarrousel } from "./instagram-api.js";
import { ErreurJeton, etatJeton, jetonBientotExpire, lireJeton, masquerSecrets, renouvelerJeton } from "./instagram-jeton.js";
import { HEURE_MAX, instantParis, jourParis, jourSuivant, minutesDepuisHeure, partiesParis } from "./instagram-horaire.js";

// Robot de publication Instagram (/api/cron/instagram, toutes les heures) et
// gestion de la file (/test/instagram). Toutes les dépendances (prisma,
// fetch, horloge, envoi d'e-mail, suppression Blob) sont injectées : testé
// sans réseau ni base par scripts/instagram.test.js (base en mémoire,
// src/lib/instagram-memoire.js).
//
// Garde-fous contre la double publication :
//  1. verrou du jour : InstagramReglages.jourVerrouille passe au jour de
//     Paris par un updateMany conditionnel (une seule exécution le gagne) ;
//     pris aussi en cas d'échec : pas de nouvel essai automatique le même jour ;
//  2. verrou de la publication : la première ligne "en_attente" passe à
//     "en_cours" par un updateMany conditionnel (where statut = en_attente) ;
//     on ne continue que si une ligne a été modifiée.

export const STATUTS = ["en_attente", "en_cours", "publie", "echec", "retire"];
export const EN_COURS_MAX_MS = 10 * 60 * 1000;
export const JOURS_AVANT_MENAGE = 30;
export const REGLAGES_DEFAUT = { actif: false, heurePublication: "12:30", seuilAlerte: 3 };

export const publicationAutorisee = (env = process.env) => env.VERCEL_ENV === "production";
export const modeSimulation = (env = process.env) => env.INSTAGRAM_DRY_RUN === "1";

// Ligne de réglages (id = 1), créée avec les valeurs par défaut si absente.
export async function lireReglages(prisma) {
  const ligne = await prisma.instagramReglages.findUnique({ where: { id: 1 } });
  if (ligne) return ligne;
  try {
    return await prisma.instagramReglages.create({ data: { id: 1, ...REGLAGES_DEFAUT } });
  } catch (error) {
    if (error?.code !== "P2002") throw error;
    return prisma.instagramReglages.findUnique({ where: { id: 1 } });
  }
}

// Réglages validés → { donnees } ou { erreur }.
export function validerReglages({ actif, heurePublication, seuilAlerte }) {
  const minutes = minutesDepuisHeure(heurePublication);
  if (minutes === null) return { erreur: "Heure illisible (HH:MM attendu)." };
  if (minutes > HEURE_MAX) return { erreur: "23:00 au plus : le robot passe une fois par heure." };
  const seuil = Number(seuilAlerte);
  if (!Number.isInteger(seuil) || seuil < 0 || seuil > 60) return { erreur: "Seuil d’alerte : un nombre entier entre 0 et 60." };
  const [h, m] = String(heurePublication).trim().split(":");
  return { donnees: { actif: Boolean(actif), heurePublication: `${h.padStart(2, "0")}:${m}`, seuilAlerte: seuil } };
}

// Début et fin (exclue) du jour de Paris `jour`, en instants.
function bornesJour(jour) {
  return { debut: instantParis(jour, 0), fin: instantParis(jourSuivant(jour), 0) };
}

export async function publieAujourdhui(prisma, maintenant = new Date()) {
  const { debut, fin } = bornesJour(jourParis(maintenant));
  const n = await prisma.instagramPublication.count({ where: { statut: "publie", publieLe: { gte: debut, lt: fin } } });
  return n > 0;
}

export const fileAttente = (prisma) => prisma.instagramPublication.findMany({ where: { statut: "en_attente" }, orderBy: { ordre: "asc" } });

// Position de fin de file (ordre le plus grand + 1, toutes lignes confondues).
export async function ordreFinDeFile(prisma) {
  const r = await prisma.instagramPublication.aggregate({ _max: { ordre: true } });
  return (r?._max?.ordre ?? 0) + 1;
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
  const r = await prisma.instagramPublication.updateMany({ where: { id, statut: { in: ["en_attente", "echec"] } }, data: { statut: "retire" } });
  return { ok: r.count === 1 };
}

// Remet un carrousel en échec en tête de file (publié au prochain créneau).
export async function reessayer(prisma, id) {
  const tete = await prisma.instagramPublication.aggregate({ where: { statut: "en_attente" }, _min: { ordre: true } });
  const ordre = (tete?._min?.ordre ?? (await ordreFinDeFile(prisma))) - 1;
  const r = await prisma.instagramPublication.updateMany({ where: { id, statut: "echec" }, data: { statut: "en_attente", erreur: null, tenteLe: null, ordre } });
  return { ok: r.count === 1 };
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

// Publie le carrousel suivant de la file.
// `manuel` : bouton « Publier le suivant maintenant » (ignore l'interrupteur,
// l'heure et le « déjà publié aujourd'hui », mais garde tous les verrous).
// → { resultat: "ignore" | "publie" | "echec", raison?, publication? }
export async function publierSuivant({ prisma, env = process.env, fetch: fetchFn = globalThis.fetch, maintenant = new Date(), attendre, attente, alerter = async () => {}, manuel = false, log = console }) {
  if (!publicationAutorisee(env)) return { resultat: "ignore", raison: `hors production (VERCEL_ENV=${env.VERCEL_ENV ?? "absent"})` };
  const reglages = await lireReglages(prisma);
  const p = partiesParis(maintenant);
  if (!manuel) {
    if (!reglages.actif) return { resultat: "ignore", raison: "publication automatique désactivée" };
    const minutes = minutesDepuisHeure(reglages.heurePublication) ?? 750;
    if (p.minutes < minutes) return { resultat: "ignore", raison: `avant ${reglages.heurePublication} (heure de Paris)` };
    if (reglages.jourVerrouille === p.jour) return { resultat: "ignore", raison: "créneau du jour déjà pris" };
    if (await publieAujourdhui(prisma, maintenant)) return { resultat: "ignore", raison: "un post est déjà parti aujourd’hui" };
  }

  await libererEnCoursBloques(prisma, maintenant);
  if (await prisma.instagramPublication.count({ where: { statut: "en_cours" } })) return { resultat: "ignore", raison: "une publication est déjà en cours" };
  const suivante = await prisma.instagramPublication.findFirst({ where: { statut: "en_attente" }, orderBy: { ordre: "asc" } });
  if (!suivante) return { resultat: "ignore", raison: "file d’attente vide" };

  const igId = env.INSTAGRAM_USER_ID?.trim();
  if (!igId) return { resultat: "ignore", raison: "INSTAGRAM_USER_ID absente" };
  let jeton;
  try {
    ({ jeton } = await lireJeton({ prisma, env }));
  } catch (error) {
    const raison = error instanceof ErreurJeton ? error.message : "jeton illisible";
    await alerter({ type: "renouvellement", erreur: raison });
    return { resultat: "ignore", raison };
  }
  const client = creerClientInstagram({ jeton, igId, version: env.INSTAGRAM_API_VERSION?.trim(), fetch: fetchFn, ...(attendre ? { attendre } : {}) });
  const masquer = (t) => masquerSecrets(t, [jeton]);

  // Quota avant tout (100 posts / 24 h côté Instagram).
  try {
    const q = await client.quota();
    if (q.utilise >= q.total) return { resultat: "ignore", raison: `quota atteint (${q.utilise}/${q.total} sur 24 h)` };
  } catch (error) {
    return { resultat: "ignore", raison: masquer(`quota illisible : ${error.message}`) };
  }

  // Verrou 1 : le créneau du jour (une seule exécution le gagne).
  const verrou = await prisma.instagramReglages.updateMany({
    where: manuel ? { id: 1 } : { id: 1, OR: [{ jourVerrouille: null }, { jourVerrouille: { not: p.jour } }] },
    data: { jourVerrouille: p.jour },
  });
  if (verrou.count !== 1) return { resultat: "ignore", raison: "créneau du jour pris par une autre exécution" };

  // Verrou 2 : la publication elle-même.
  const prise = await prisma.instagramPublication.updateMany({ where: { id: suivante.id, statut: "en_attente" }, data: { statut: "en_cours", tenteLe: maintenant } });
  if (prise.count !== 1) return { resultat: "ignore", raison: "publication prise par une autre exécution" };

  const simulation = modeSimulation(env);
  try {
    const r = await publierCarrousel(client, { slides: suivante.slides, legende: suivante.legende, simulation, attente });
    const publication = await prisma.instagramPublication.update({
      where: { id: suivante.id },
      data: { statut: "publie", mediaId: r.mediaId, permalink: r.permalink, publieLe: new Date(), simulation: r.simulation, erreur: null },
    });
    log.log(`[instagram] ${r.simulation ? "simulation (sans media_publish)" : "publié"} : ${suivante.id}`);
    return { resultat: "publie", publication };
  } catch (error) {
    const erreur = masquer(error?.message ?? "erreur inconnue").slice(0, 1000);
    const publication = await prisma.instagramPublication.update({ where: { id: suivante.id }, data: { statut: "echec", erreur } });
    log.error(`[instagram] échec : ${suivante.id} : ${erreur}`);
    await alerter({ type: "echec", erreur, publication });
    return { resultat: "echec", raison: erreur, publication };
  }
}

// ─── Alertes et ménage (à chaque passage du robot, en production) ───────────

// File sous le seuil, jeton bientôt expiré : une alerte par jour au plus.
export async function verifierAlertes({ prisma, env = process.env, maintenant = new Date(), alerter = async () => {} }) {
  const reglages = await lireReglages(prisma);
  const jour = jourParis(maintenant);
  const envoyees = [];
  const nombre = await prisma.instagramPublication.count({ where: { statut: "en_attente" } });
  if (reglages.actif && nombre < reglages.seuilAlerte && reglages.alerteFileLe !== jour) {
    const r = await prisma.instagramReglages.updateMany({ where: { id: 1, OR: [{ alerteFileLe: null }, { alerteFileLe: { not: jour } }] }, data: { alerteFileLe: jour } });
    if (r.count === 1) {
      await alerter({ type: "file", nombre, seuil: reglages.seuilAlerte });
      envoyees.push("file");
    }
  }
  const jeton = await etatJeton({ prisma, env });
  if (jetonBientotExpire(jeton.expireLe, maintenant) && reglages.alerteJetonLe !== jour) {
    const r = await prisma.instagramReglages.updateMany({ where: { id: 1, OR: [{ alerteJetonLe: null }, { alerteJetonLe: { not: jour } }] }, data: { alerteJetonLe: jour } });
    if (r.count === 1) {
      await alerter({ type: "jeton", expireLe: jeton.expireLe });
      envoyees.push("jeton");
    }
  }
  return envoyees;
}

// Supprime de Blob les JPEG des posts publiés depuis plus de 30 jours ; la
// ligne reste (slidesSupprimeesLe renseigné).
export async function menageBlob({ prisma, supprimer, maintenant = new Date() }) {
  const limite = new Date(maintenant.getTime() - JOURS_AVANT_MENAGE * 24 * 3600 * 1000);
  const anciennes = await prisma.instagramPublication.findMany({ where: { statut: "publie", publieLe: { lt: limite }, slidesSupprimeesLe: null }, take: 20 });
  for (const pub of anciennes) {
    if (pub.slides.length) await supprimer(pub.slides);
    await prisma.instagramPublication.update({ where: { id: pub.id }, data: { slidesSupprimeesLe: maintenant } });
  }
  return anciennes.length;
}

// Renouvellement hebdomadaire du jeton (/api/cron/instagram-jeton).
export async function renouvelerJetonRobot({ prisma, env = process.env, fetch: fetchFn = globalThis.fetch, maintenant = new Date(), alerter = async () => {} }) {
  if (!publicationAutorisee(env)) return { resultat: "ignore", raison: "hors production" };
  try {
    const client = creerClientInstagram({ jeton: "", igId: env.INSTAGRAM_USER_ID?.trim() ?? "", fetch: fetchFn });
    const { expireLe } = await renouvelerJeton({ prisma, env, client, maintenant });
    return { resultat: "renouvele", expireLe };
  } catch (error) {
    const etat = await etatJeton({ prisma, env }).catch(() => ({}));
    const erreur = String(error?.message ?? "erreur inconnue").slice(0, 500);
    await alerter({ type: "renouvellement", erreur, expireLe: etat.expireLe ?? null });
    return { resultat: "echec", raison: erreur };
  }
}
