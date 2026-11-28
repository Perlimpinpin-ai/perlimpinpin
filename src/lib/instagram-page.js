import { creerClientInstagram } from "./instagram-api.js";
import { etatJeton, jetonBientotExpire, lireJeton } from "./instagram-jeton.js";
import { datesPrevues, jourParis } from "./instagram-horaire.js";
import { fileAttente, lireReglages, modeSimulation, publicationAutorisee, publieAujourdhui } from "./instagram-robot.js";
import { creerBaseMemoire } from "./instagram-memoire.js";

// Données de la page /test/instagram. Source : la base (prisma), ou, pour la
// démonstration locale (INSTAGRAM_DEMO=1, jamais sur Vercel), une base en
// mémoire de trois carrousels qui n'écrit nulle part.

export const demoActive = (env = process.env) => env.INSTAGRAM_DEMO === "1" && !env.VERCEL;

let baseDemo = null;
export function baseDemonstration(maintenant = new Date()) {
  if (baseDemo) return baseDemo;
  const jour = 24 * 3600 * 1000;
  const slides = (photo) => [`/photos/${photo}.jpg`, `/photos/${photo}.jpg`];
  baseDemo = creerBaseMemoire({
    reglages: { id: 1, actif: true, heurePublication: "12:30", seuilAlerte: 3, jourVerrouille: null, alerteFileLe: null, alerteJetonLe: null, majLe: maintenant },
    publications: [
      { id: "demo1", ficheId: 12, format: "une mesure", reference: "fiche-12", candidat: "Raphaël Glucksmann", titre: "Profs augmentés de 10 %", slides: slides("raphael-glucksmann"), legende: "…", ordre: 3, statut: "en_attente", simulation: false, creeLe: maintenant },
      { id: "demo2", ficheId: 31, format: "une mesure", reference: "fiche-31", candidat: "Édouard Philippe", titre: "Retraite à 67 ans", slides: slides("edouard-philippe"), legende: "…", ordre: 4, statut: "en_attente", simulation: false, creeLe: maintenant },
      { id: "demo3", ficheId: null, format: "thématique", reference: "thematique/securite", candidat: null, titre: "Thématique : Sécurité", slides: slides("bruno-retailleau"), legende: "…", ordre: 5, statut: "en_attente", simulation: false, creeLe: maintenant },
      { id: "demo4", ficheId: 8, format: "une mesure", reference: "fiche-8", candidat: "Marine Le Pen", titre: "TVA à 0 % sur 100 produits", slides: slides("marine-le-pen"), legende: "…", ordre: 2, statut: "publie", simulation: true, publieLe: new Date(maintenant.getTime() - jour), creeLe: maintenant },
      { id: "demo5", ficheId: 5, format: "une mesure", reference: "fiche-5", candidat: "Marine Tondelier", titre: "Taxe sur les jets privés", slides: slides("marine-tondelier"), legende: "…", ordre: 1, statut: "echec", erreur: "conteneur carrousel : Only photo or video can be accepted as media type. (code 9004/2207052)", tenteLe: new Date(maintenant.getTime() - 2 * jour), creeLe: maintenant },
    ],
    jeton: { id: 1, jetonChiffre: "demo", expireLe: new Date(maintenant.getTime() + 52 * jour), renouveleLe: new Date(maintenant.getTime() - 3 * jour) },
  });
  return baseDemo;
}

export async function donneesPage({ prisma, env = process.env, maintenant = new Date(), fetch: fetchFn = globalThis.fetch }) {
  const demo = demoActive(env);
  const base = demo ? baseDemonstration(maintenant) : prisma;
  const [reglages, file, historique, jeton, deja] = await Promise.all([
    lireReglages(base),
    fileAttente(base),
    base.instagramPublication.findMany({ where: { statut: { in: ["publie", "echec"] } }, orderBy: { creeLe: "desc" }, take: 40 }),
    etatJeton({ prisma: base, env: demo ? { INSTAGRAM_TOKEN: "demo" } : env }),
    publieAujourdhui(base, maintenant),
  ]);
  historique.sort((a, b) => new Date(b.publieLe ?? b.tenteLe ?? b.creeLe) - new Date(a.publieLe ?? a.tenteLe ?? a.creeLe));
  const dates = datesPrevues(file.length, { heurePublication: reglages.heurePublication, maintenant, dejaPublieAujourdhui: deja || reglages.jourVerrouille === jourParis(maintenant) });

  let quota = null;
  if (demo) quota = { utilise: 1, total: 100 };
  else if (env.INSTAGRAM_USER_ID?.trim() && jeton.present) {
    try {
      const { jeton: secret } = await lireJeton({ prisma, env });
      quota = await creerClientInstagram({ jeton: secret, igId: env.INSTAGRAM_USER_ID.trim(), version: env.INSTAGRAM_API_VERSION?.trim(), fetch: fetchFn }).quota();
    } catch (error) {
      // Message déjà masqué (jamais le jeton).
      quota = { erreur: String(error?.message ?? "quota illisible").slice(0, 300) };
    }
  }

  const alertes = [];
  if (file.length < reglages.seuilAlerte) alertes.push(`Plus que ${file.length} carrousel${file.length > 1 ? "s" : ""} dans la file (seuil : ${reglages.seuilAlerte}).`);
  if (jetonBientotExpire(jeton.expireLe, maintenant)) alertes.push(`Le jeton Instagram expire le ${new Date(jeton.expireLe).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "long" })}.`);
  if (!jeton.present) alertes.push("Aucun jeton Instagram (INSTAGRAM_TOKEN absente en production).");

  return {
    demo,
    reglages,
    file: file.map((p, i) => ({ ...p, prevueLe: dates[i] })),
    historique,
    jeton,
    quota,
    alertes,
    production: demo || publicationAutorisee(env),
    simulation: demo || modeSimulation(env),
  };
}

// Base à utiliser par les actions de la page : la démonstration en mémoire
// si elle est active, sinon la vraie base.
export const baseInstagram = (prisma, env = process.env) => (demoActive(env) ? baseDemonstration() : prisma);
