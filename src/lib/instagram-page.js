import { configInstagram, creerClientInstagram, erreurDeJeton } from "./instagram-api.js";
import { creneauCourant, dateDuJour, instantParis, jourParis, jourSuivant, libelleCreneau, minutesDepuisHeure, normaliserCreneaux } from "./instagram-horaire.js";
import { fileAttente, lireReglages, modeSimulation, planning, publicationAutorisee } from "./instagram-robot.js";
import { creerBaseMemoire } from "./instagram-memoire.js";
import { coutDuJour, generationsDuJour, relancesDuJour, RELANCES_MAX_PAR_JOUR_DEFAUT, SEUIL_STOCK, SEUIL_STOCK_BAS, stockFiches } from "./instagram-remplissage.js";

// Données de la page /test/instagram. Source : la base (prisma), ou, pour la
// démonstration locale (INSTAGRAM_DEMO=1, jamais sur Vercel), une base en
// mémoire de quatre carrousels qui n'écrit nulle part (ajoutés par le
// remplissage automatique, simulé), avec un stock fictif de 17 fiches.

export const demoActive = (env = process.env) => env.INSTAGRAM_DEMO === "1" && !env.VERCEL;

let baseDemo = null;
export function baseDemonstration(maintenant = new Date()) {
  if (baseDemo) return baseDemo;
  const heure = 3600 * 1000;
  const hier = jourSuivant(jourParis(maintenant), -1);
  const slides = (photo) => [`/photos/${photo}.jpg`, `/photos/${photo}.jpg`];
  const attente = (id, ordre, candidat, titre, photo, extra = {}) => ({ id, ficheId: ordre, format: "une mesure", reference: `fiche-${ordre}`, candidat, titre, slides: slides(photo), legende: "…", ordre, statut: "en_attente", jourParis: null, creneau: null, simulation: false, creeLe: maintenant, origine: "auto", cout: 0.06, nbGenerations: 1, ...extra });
  baseDemo = creerBaseMemoire({
    reglages: { id: 1, actif: true, activeLe: new Date(maintenant.getTime() - 72 * heure), creneaux: ["10:00", "18:00"], seuilAlerte: 6, alerteFileLe: null, majLe: maintenant, remplissageAuto: true, reserveCible: 4, generationsMaxParJour: 6, generationsJour: jourParis(maintenant), generationsCompte: 3, coutJour: 0.1842, relancesMaxParJour: 12, relancesJour: jourParis(maintenant), relancesCompte: 2 },
    ignorees: [
      { id: "ign-demo1", ficheId: 27, candidat: "Jordan Bardella", titre: "Priorité nationale au logement social", raison: "Texte trop long sur la slide 4 : pas d’archive. Régénérez ces slides (ou toutes) pour que le modèle raccourcisse les textes.", creeLe: new Date(maintenant.getTime() - 30 * heure) },
      { id: "ign-demo2", ficheId: 33, candidat: "Jean-Luc Mélenchon", titre: "Retraite à 60 ans", raison: "retirée par Arno", creeLe: new Date(maintenant.getTime() - 50 * heure) },
    ],
    publications: [
      attente("demo1", 12, "Raphaël Glucksmann", "Profs augmentés de 10 %", "raphael-glucksmann"),
      attente("demo2", 31, "Édouard Philippe", "Retraite à 67 ans", "edouard-philippe", { cout: 0, nbGenerations: 0 }),
      attente("demo3", 40, "Bruno Retailleau", "Expulsion des étrangers délinquants", "bruno-retailleau"),
      attente("demo4", 44, "Marine Tondelier", "Taxe sur les jets privés", "marine-tondelier", { cout: 0.1242, nbGenerations: 2 }),
      { id: "demo5", ficheId: 8, format: "une mesure", reference: "fiche-8", candidat: "Marine Le Pen", titre: "TVA à 0 % sur 100 produits", slides: slides("marine-le-pen"), legende: "…", ordre: 2, statut: "publie", jourParis: dateDuJour(hier), creneau: "18:00", simulation: true, publieLe: new Date(maintenant.getTime() - 20 * heure), tenteLe: new Date(maintenant.getTime() - 20 * heure), creeLe: maintenant },
      { id: "demo6", ficheId: 5, format: "une mesure", reference: "fiche-5", candidat: "Gabriel Attal", titre: "Service national universel", slides: slides("gabriel-attal"), legende: "…", ordre: 1, statut: "echec", jourParis: dateDuJour(hier), creneau: "10:00", erreur: "conteneur carrousel : Only photo or video can be accepted as media type. (code 9004/2207052)", tenteLe: new Date(maintenant.getTime() - 28 * heure), creeLe: maintenant },
    ],
  });
  // Créneaux du jour déjà passés : servis (en simulation), comme l'aurait fait le robot.
  const aujourdhui = jourParis(maintenant);
  const { creneau, precedents } = creneauCourant(["10:00", "18:00"], maintenant);
  for (const [i, c] of [...precedents, creneau].filter(Boolean).entries()) {
    const instant = instantParis(aujourdhui, minutesDepuisHeure(c));
    baseDemo.instagramPublication.lignes.push({ id: `demo-jour-${i}`, ficheId: 20 + i, format: "une mesure", reference: `fiche-${20 + i}`, candidat: ["Fabien Roussel", "David Lisnard"][i], titre: ["Smic à 1 600 € net", "Moins de normes pour les maires"][i], slides: slides(["fabien-roussel", "david-lisnard"][i]), legende: "…", ordre: 3 + i, statut: "publie", jourParis: dateDuJour(aujourdhui), creneau: c, simulation: true, publieLe: instant, tenteLe: instant, creeLe: maintenant });
  }
  return baseDemo;
}

// Réserve : « X carrousels en file, soit Y jours » (Y à une décimale, arrondi bas).
export function reserve(nombre, creneaux) {
  const parJour = normaliserCreneaux(creneaux).length;
  return { nombre, parJour, jours: parJour ? Math.floor((nombre / parJour) * 10) / 10 : null };
}

// « jeu. 10 déc. 10h » ; si l'heure du créneau est déjà passée (encore
// libre : robot en retard), il partira au prochain passage du robot.
function libellePrevu(prevu, maintenant) {
  if (!prevu) return null;
  const enRetard = instantParis(prevu.jour, minutesDepuisHeure(prevu.creneau)) <= maintenant;
  return `${libelleCreneau(prevu)}${enRetard ? " · au prochain passage" : ""}`;
}

// Jeton et quota : GET /<IG_ID>?fields=username et /content_publishing_limit.
async function etatCompte(env, fetchFn) {
  const config = configInstagram(env);
  if (config.manque) return { jeton: { etat: "absent", detail: config.manque }, quota: null };
  const client = creerClientInstagram({ ...config, fetch: fetchFn });
  const [compte, quota] = await Promise.allSettled([client.compte(), client.quota()]);
  const jeton = compte.status === "fulfilled" ? { etat: "valide", username: compte.value } : { etat: erreurDeJeton(compte.reason) ? "invalide" : "inconnu", detail: String(compte.reason?.message ?? "").slice(0, 300) };
  return { jeton, quota: quota.status === "fulfilled" ? quota.value : { erreur: String(quota.reason?.message ?? "quota illisible").slice(0, 300) } };
}

// `fiches` : { liste() } des fiches publiées sur le site (stock du remplissage automatique).
export async function donneesPage({ prisma, fiches = null, env = process.env, maintenant = new Date(), fetch: fetchFn = globalThis.fetch }) {
  const demo = demoActive(env);
  const base = demo ? baseDemonstration(maintenant) : prisma;
  const sourceFiches = demo ? fichesDemonstration : fiches;
  const [reglages, file, historique, ignorees] = await Promise.all([
    lireReglages(base),
    fileAttente(base),
    base.instagramPublication.findMany({ where: { statut: { in: ["publie", "echec", "non_servi"] } }, orderBy: { creeLe: "desc" }, take: 60 }),
    base.instagramFicheIgnoree.findMany({ orderBy: { creeLe: "desc" } }),
  ]);
  const stock = sourceFiches ? await stockFiches(base, await sourceFiches.liste(), { creneaux: reglages.creneaux }) : null;
  const jour = jourParis(maintenant);
  const prevus = await planning({ prisma: base, reglages, file, maintenant });
  historique.sort((a, b) => new Date(b.tenteLe ?? b.publieLe ?? b.creeLe) - new Date(a.tenteLe ?? a.publieLe ?? a.creeLe));
  // « Réessayer » seulement si aucune copie n'attend déjà.
  const enFile = new Set(file.map((p) => p.reference));
  const compte = demo ? { jeton: { etat: "valide", username: "perlimpinpin.ai" }, quota: { utilise: 1, total: 100 } } : await etatCompte(env, fetchFn);

  const r = reserve(file.length, reglages.creneaux);
  const alertes = [];
  if (file.length < reglages.seuilAlerte) alertes.push(`Plus que ${file.length} carrousel${file.length > 1 ? "s" : ""} dans la file (seuil : ${reglages.seuilAlerte}).`);
  if (compte.jeton.etat === "invalide") alertes.push("Jeton Instagram invalide : à régénérer dans le portefeuille business, puis à remplacer dans INSTAGRAM_TOKEN.");

  return {
    demo,
    reglages: { actif: reglages.actif, creneaux: normaliserCreneaux(reglages.creneaux), seuilAlerte: reglages.seuilAlerte, remplissageAuto: Boolean(reglages.remplissageAuto), reserveCible: reglages.reserveCible ?? 4, generationsMaxParJour: reglages.generationsMaxParJour ?? 6 },
    stock: stock ? { ...stock, niveau: niveauStock(stock.nombre) } : null,
    ignorees,
    generations: { aujourdhui: generationsDuJour(reglages, jour), max: reglages.generationsMaxParJour ?? 6, cout: coutDuJour(reglages, jour) },
    relances: { aujourdhui: relancesDuJour(reglages, jour), max: reglages.relancesMaxParJour ?? RELANCES_MAX_PAR_JOUR_DEFAUT },
    file: file.map((p, i) => ({ ...p, prevu: libellePrevu(prevus[i], maintenant) })),
    reserve: r,
    historique: historique.map((p) => ({ ...p, creneauLibelle: p.jourParis && p.creneau ? libelleCreneau({ jour: new Date(p.jourParis).toISOString().slice(0, 10), creneau: p.creneau }) : null, peutReessayer: p.statut === "echec" && !enFile.has(p.reference) })),
    jeton: compte.jeton,
    quota: compte.quota,
    alertes,
    production: demo || publicationAutorisee(env),
    simulation: demo || modeSimulation(env),
  };
}

// Stock fictif de la démonstration : 17 fiches publiées jamais passées sur Instagram.
export const fichesDemonstration = {
  async liste() {
    return Array.from({ length: 17 }, (_, i) => ({ ficheId: 100 + i, candidat: `Candidat ${i % 5}`, titre: `Fiche ${100 + i}`, publieLe: null }));
  },
};

// Bandeau du stock : rouge sous 6 fiches, orange sous 20.
export const niveauStock = (nombre) => (nombre < SEUIL_STOCK_BAS ? "rouge" : nombre < SEUIL_STOCK ? "orange" : null);

// Base à utiliser par les actions de la page : la démonstration en mémoire
// si elle est active, sinon la vraie base.
export const baseInstagram = (prisma, env = process.env) => (demoActive(env) ? baseDemonstration() : prisma);
