import { creneauCourant, dateDuJour, instantParis, jourDeDate, jourParis, jourSuivant, libelleCreneau, minutesDepuisHeure, normaliserCreneaux } from "./creneaux.js";
import { assemblerTweetLong } from "./tweet-long.js";
import { lienAnalyse, longueurX } from "./reseaux.js";
import { avertissementsCles, DANS_LA_FILE, fichesExclues, fileValidee, generationsDuJour, lireReglages, modeSimulation, planning, publicationAutorisee } from "./tweet-long-auto.js";
import { creerBaseMemoireTweets } from "./tweet-long-auto-memoire.js";
import { etatPublicationX } from "./publication-x.js";

// Données de la page /test/tweets. Source : la base, ou, pour la
// démonstration locale (TWEET_LONG_DEMO=1, jamais sur Vercel), une base en
// mémoire (3 tweets à relire, 4 validés, un historique simulé) qui n'écrit
// nulle part, avec des fiches fictives.

export const demoActive = (env = process.env) => env.TWEET_LONG_DEMO === "1" && !env.VERCEL;

// ─── Démonstration locale ────────────────────────────────────────────────────

const CORPS_DEMO = [
  ["Raphaël Glucksmann", "Profs augmentés de 10 %", "raphael-glucksmann", "🔎 10 % de plus sur la fiche de paie de 850 000 enseignants.\n\nRaphaël Glucksmann (@rglucks1) promet d'augmenter tous les professeurs. Combien cela coûterait-il, et qui paierait ?\n\nL'intelligence artificielle de Perlimpinpin a examiné la mesure.\n\n📊 Ce que révèle notre analyse :\n\n🟢 La hausse rattraperait une partie du retard des salaires français sur la moyenne européenne.\n\n🟠 Le coût dépasserait 4 milliards d'euros par an, sans financement précisé.\n\n🔴 Rien ne garantit que la mesure suffise à pourvoir les postes vacants.\n\nReste à savoir si la promesse tiendrait face au budget de l'État."],
  ["Édouard Philippe", "Retraite à 67 ans", "edouard-philippe", "🔎 Deux ans de travail en plus pour tous les Français nés après 1970.\n\nÉdouard Philippe (@EPhilippe_LH) propose de repousser l'âge légal à 67 ans. Qui y gagnerait vraiment ?\n\nL'IA de Perlimpinpin s'est penchée sur les chiffres.\n\n📊 Ce que révèle notre analyse :\n\n🟢 Le déficit des retraites baisserait de 12 milliards d'euros à l'horizon 2035.\n\n🔴 Les métiers pénibles seraient les premiers touchés.\n\nUne réforme de plus, mais pour quel équilibre ?"],
  ["Marine Tondelier", "Taxe sur les jets privés", "marine-tondelier", "🔎 Une taxe sur les jets privés.\n\nMarine Tondelier (@marinetondelier) veut taxer les vols en jet privé.\n\n🟢 La mesure est simple à mettre en œuvre.\n\n🟠 Le rendement resterait modeste."],
  ["Gabriel Attal", "Service national universel obligatoire", "gabriel-attal", "🔎 Un mois de service pour 800 000 jeunes chaque année.\n\nGabriel Attal (@GabrielAttal) relance le service national universel. Que coûterait-il ?\n\nL'intelligence artificielle de Perlimpinpin a refait le tour de la question.\n\n📊 Ce que révèle notre analyse :\n\n🟢 Les jeunes volontaires en parlent positivement.\n\n🟠 L'encadrement manquerait pour accueillir toute une classe d'âge.\n\n🔴 Le coût atteindrait 2 milliards d'euros par an.\n\nUne ambition qui se heurte à la logistique."],
  ["Fabien Roussel", "Smic à 1 600 € net", "fabien-roussel", "🔎 1 600 € net par mois au Smic.\n\nFabien Roussel (@Fabien_Roussel) veut une hausse immédiate du salaire minimum. Qui la paierait ?\n\nL'intelligence artificielle de Perlimpinpin a regardé de près.\n\n📊 Ce que révèle notre analyse :\n\n🟢 3 millions de salariés verraient leur salaire augmenter.\n\n🟠 Les petites entreprises supporteraient l'essentiel du coût.\n\n🔴 Des embauches pourraient être freinées.\n\nLe pouvoir d'achat, oui, mais à quel prix ?"],
  ["David Lisnard", "Moins de normes pour les maires", "david-lisnard", "🔎 400 000 normes applicables aux collectivités.\n\nDavid Lisnard (@davidlisnard) veut alléger le fardeau des maires. Est-ce réaliste ?\n\nL'IA de Perlimpinpin a passé la mesure au crible.\n\n📊 Ce que révèle notre analyse :\n\n🟢 Les élus locaux gagneraient du temps.\n\n🟠 La méthode de tri des normes reste floue.\n\n⚪ Plusieurs gouvernements ont déjà essayé.\n\nSimplifier, tout le monde le promet."],
  ["Marine Le Pen", "TVA à 0 % sur 100 produits", "marine-le-pen", "🔎 0 % de TVA sur 100 produits de première nécessité.\n\nMarine Le Pen (@MLP_officiel) promet une baisse des prix en caisse. Le consommateur en verrait-il la couleur ?\n\nL'intelligence artificielle de Perlimpinpin a fait les comptes.\n\n📊 Ce que révèle notre analyse :\n\n🟢 Les prix pourraient baisser à court terme.\n\n🟠 Les distributeurs pourraient garder une partie de la baisse.\n\n🔴 L'État perdrait 12 milliards d'euros de recettes.\n\nUne baisse de prix qui coûterait cher aux finances publiques."],
];

const FICHES_DEMO = CORPS_DEMO.map(([candidat, titre, photo, corps], i) => ({ ficheId: 101 + i, candidat, titre, photo, corps, publieLe: new Date(Date.now() - (i + 2) * 24 * 3600 * 1000) }));

export const fichesDemo = {
  liste: async () => FICHES_DEMO.map(({ ficheId, candidat, titre, publieLe }) => ({ ficheId, candidat, titre, publieLe })),
  lire: async (ficheId) => {
    const f = FICHES_DEMO.find((x) => x.ficheId === ficheId);
    return f ? { ficheId, slug: null, candidat: f.candidat, titre: f.titre, contenu: { titre_fiche: f.titre, resume_court: f.corps }, score: 50, publieLe: f.publieLe } : null;
  },
};

let baseDemo = null;
export function baseDemonstration(maintenant = new Date()) {
  if (baseDemo) return baseDemo;
  const heure = 3600 * 1000;
  const hier = jourSuivant(jourParis(maintenant), -1);
  const avant = jourSuivant(jourParis(maintenant), -2);
  const tweet = (i, statut, extra = {}) => {
    const f = FICHES_DEMO[i];
    return { id: `demo${i}`, ficheId: f.ficheId, candidat: f.candidat, titre: f.titre, corps: f.corps, texte: assemblerTweetLong(f.corps, { url: lienAnalyse(f.ficheId) }), imageUrl: `/photos/${f.photo}.jpg`, statut, ordre: null, avertissements: avertissementsCles(f.corps).map((texte) => ({ niveau: "important", texte })), cout: 0.012, nbGenerations: 1, jourParis: null, creneau: null, creeLe: new Date(maintenant.getTime() - (10 - i) * heure), ...extra };
  };
  baseDemo = creerBaseMemoireTweets({
    reglages: { id: 1, actif: true, activeLe: new Date(maintenant.getTime() - 96 * heure), creneaux: ["10:00", "18:00"], reserveCible: 6, seuilAlerte: 6, plafondGenerationsJour: 8, generationsJour: jourParis(maintenant), generationsCompte: 3, alertePropositionsLe: null, alerteReserveLe: null, alerteStockLe: null, majLe: maintenant },
    publications: [
      tweet(0, "propose"),
      tweet(1, "propose"),
      tweet(2, "propose", { nbGenerations: 2, cout: 0.025 }),
      tweet(3, "valide", { ordre: 1, valideLe: maintenant }),
      tweet(4, "valide", { ordre: 2, valideLe: maintenant }),
      tweet(5, "valide", { ordre: 3, valideLe: maintenant }),
      tweet(6, "valide", { ordre: 4, valideLe: maintenant }),
      tweet(4, "simule", { id: "demo-h1", jourParis: dateDuJour(hier), creneau: "18:00", publieLe: new Date(maintenant.getTime() - 20 * heure), tenteLe: new Date(maintenant.getTime() - 20 * heure) }),
      { id: "demo-h2", ficheId: null, statut: "non_servi", jourParis: dateDuJour(hier), creneau: "10:00", erreur: "Créneau manqué (robot absent ou en panne) : pas de rattrapage.", tenteLe: new Date(maintenant.getTime() - 28 * heure), creeLe: maintenant, corps: "", texte: "" },
      tweet(6, "echec", { id: "demo-h3", jourParis: dateDuJour(avant), creneau: "18:00", erreur: "Buffer : limite de requêtes atteinte (HTTP 429).", tenteLe: new Date(maintenant.getTime() - 44 * heure) }),
      tweet(5, "simule", { id: "demo-h4", jourParis: dateDuJour(avant), creneau: "10:00", publieLe: new Date(maintenant.getTime() - 52 * heure), tenteLe: new Date(maintenant.getTime() - 52 * heure) }),
    ],
    ignorees: [{ ficheId: 90, candidat: "Jordan Bardella", titre: "Priorité nationale au logement", raison: "Refusée deux fois par les contrôles : Nombre(s) absent(s) de la fiche : 1,2 million.", creeLe: new Date(maintenant.getTime() - 30 * heure) }],
  });
  // Créneaux du jour déjà passés : servis en simulation, comme l'aurait fait le robot.
  const aujourdhui = jourParis(maintenant);
  const { creneau, precedents } = creneauCourant(["10:00", "18:00"], maintenant);
  for (const [i, c] of [...precedents, creneau].filter(Boolean).entries()) {
    const instant = instantParis(aujourdhui, minutesDepuisHeure(c));
    baseDemo.tweetLongPublication.lignes.push({ ...tweet(3 - i, "simule"), id: `demo-jour-${i}`, jourParis: dateDuJour(aujourdhui), creneau: c, publieLe: instant, tenteLe: instant });
  }
  return baseDemo;
}

export const baseTweets = (prisma, env = process.env) => (demoActive(env) ? baseDemonstration() : prisma);

// ─── Données de la page ──────────────────────────────────────────────────────

export function reserve(nombre, creneaux) {
  const parJour = normaliserCreneaux(creneaux).length;
  return { nombre, parJour, jours: parJour ? Math.floor((nombre / parJour) * 10) / 10 : null };
}

function libellePrevu(prevu, maintenant) {
  if (!prevu) return null;
  const enRetard = instantParis(prevu.jour, minutesDepuisHeure(prevu.creneau)) <= maintenant;
  return `${libelleCreneau(prevu)}${enRetard ? " · au prochain passage" : ""}`;
}

const extrait = (corps, n = 160) => {
  const t = String(corps ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export async function donneesPage({ prisma, fiches, env = process.env, maintenant = new Date(), fetch: fetchFn = globalThis.fetch }) {
  const demo = demoActive(env);
  const base = demo ? baseDemonstration(maintenant) : prisma;
  const sourceFiches = demo ? fichesDemo : fiches;
  const [reglages, aRelire, file, historique, ignorees, listeFiches] = await Promise.all([
    lireReglages(base),
    base.tweetLongPublication.findMany({ where: { statut: "propose" }, orderBy: { creeLe: "asc" } }),
    fileValidee(base),
    base.tweetLongPublication.findMany({ where: { statut: { in: ["publie", "simule", "echec", "non_servi"] } }, orderBy: { creeLe: "desc" }, take: 80 }),
    base.tweetLongFicheIgnoree.findMany({ orderBy: { creeLe: "desc" } }),
    sourceFiches.liste(),
  ]);
  const prevus = await planning({ prisma: base, reglages, file, maintenant });
  const ordreHisto = (p) => new Date(p.tenteLe ?? p.publieLe ?? p.creeLe).getTime();
  historique.sort((a, b) => ordreHisto(b) - ordreHisto(a));

  // Stock : fiches publiées pas encore tweetées (ni simulées en mode test), ni ignorées, ni dans la file.
  const exclues = await fichesExclues(base, demo ? { TWEET_LONG_DRY_RUN: "1" } : env);
  const stock = listeFiches.filter((f) => !exclues.has(f.ficheId)).length;

  const r = reserve(file.length, reglages.creneaux);
  const etatX = demo ? { etat: "connecte", detail: "@PerlimpinpinAI (démonstration)" } : await etatPublicationX({ env, fetch: fetchFn });
  const dernierPassage = historique[0] ?? null;
  const alertes = [];
  if (!reglages.actif) alertes.push("Publication automatique en pause : rien ne part aux créneaux.");
  if (file.length < reglages.seuilAlerte) alertes.push(`Réserve validée sous le seuil : ${file.length} tweet${file.length > 1 ? "s" : ""} validé${file.length > 1 ? "s" : ""} (seuil : ${reglages.seuilAlerte}).`);
  if (dernierPassage?.statut === "echec") alertes.push(`Dernière publication en échec : ${dernierPassage.erreur ?? "erreur inconnue"}`);
  if (etatX.etat === "probleme") alertes.push(`Buffer : ${etatX.detail ?? "problème de connexion"}`);

  const jour = jourParis(maintenant);
  return {
    demo,
    reglages: { actif: reglages.actif, creneaux: normaliserCreneaux(reglages.creneaux), reserveCible: reglages.reserveCible, seuilAlerte: reglages.seuilAlerte, plafondGenerationsJour: reglages.plafondGenerationsJour },
    generations: { aujourdhui: generationsDuJour(reglages, jour), plafond: reglages.plafondGenerationsJour },
    aRelire: aRelire.map((p) => ({ ...p, caracteres: longueurX(p.texte), caracteresCorps: longueurX(p.corps), avertissements: Array.isArray(p.avertissements) ? p.avertissements : [] })),
    file: file.map((p, i) => ({ ...p, extrait: extrait(p.corps), prevu: libellePrevu(prevus[i], maintenant) })),
    reserve: r,
    stock,
    dansLaFile: await base.tweetLongPublication.count({ where: { statut: { in: DANS_LA_FILE } } }),
    historique: historique.map((p) => ({ ...p, extrait: extrait(p.corps, 120), creneauLibelle: p.jourParis && p.creneau ? libelleCreneau({ jour: jourDeDate(p.jourParis), creneau: p.creneau }) : null })),
    ignorees,
    etatX,
    alertes,
    production: demo || publicationAutorisee(env),
    simulation: demo || modeSimulation(env),
  };
}
