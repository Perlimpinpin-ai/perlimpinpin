import { creneauCourant, dateDuJour, instantParis, jourDeDate, jourParis, jourSuivant, libelleCreneau, minutesDepuisHeure, normaliserCreneaux } from "./creneaux.js";
import { assemblerTweetLong } from "./tweet-long.js";
import { assemblerReseaux, lienAnalyse, longueurX, remplirTweet, valeursReseaux } from "./reseaux.js";
import { avertissementsCles, creneauxDesFiles, DANS_LA_FILE, delaiFiche, estCourt, exclusions, fichesPossibles, fileValidee, formatDe, generationsDuJour, lireReglages, modeSimulation, planning, publicationAutorisee, REGLAGES_COURT_DEFAUT } from "./tweet-long-auto.js";
import { creerBaseMemoireTweets } from "./tweet-long-auto-memoire.js";
import { etatPublicationX } from "./publication-x.js";
import { estFormat, FORMAT_COURT, FORMATS_X, imagePublication, libelleFormat, normaliserImages, normaliserPoids, urlImageFormat, valeursFiche } from "./x-formats.js";
import { controlerTweetCourt, finFixeCourt, libelleCourt, normaliserPoidsVariantes } from "./x-court.js";

// Données de la page /test/tweets (« Publications X »). Source : la base, ou,
// pour la démonstration locale (TWEET_LONG_DEMO=1, jamais sur Vercel), une
// base en mémoire (des propositions des quatre formats, une file validée, un
// historique simulé) qui n'écrit nulle part, avec des fiches fictives.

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
  ["Gabriel Attal", "Majorité numérique à 15 ans", "gabriel-attal", "🔎 Aucun réseau social avant 15 ans.\n\nGabriel Attal (@GabrielAttal) veut une majorité numérique. Est-ce applicable ?\n\nL'IA de Perlimpinpin a regardé de près.\n\n📊 Ce que révèle notre analyse :\n\n🟢 La mesure répond à une inquiétude largement partagée.\n\n🟠 Le contrôle de l'âge reste techniquement fragile.\n\n🔴 Le droit européen limite ce qu'un État peut imposer.\n\nUne bonne intention qui bute sur la mise en œuvre."],
  ["Gabriel Attal", "Portable interdit au collège", "gabriel-attal", "🔎 Plus de téléphone portable au collège, même à la récréation.\n\nGabriel Attal (@GabrielAttal) veut une pause numérique pour 3 millions de collégiens. Est-ce applicable ?\n\nL'IA de Perlimpinpin a regardé de près.\n\n📊 Ce que révèle notre analyse :\n\n🟢 Les enseignants y sont largement favorables.\n\n🟠 Le rangement des téléphones pèserait sur les établissements.\n\nUne règle simple, une application plus délicate."],
  // Fiches fictives supplémentaires pour les tweets courts de démonstration.
  ["Bruno Retailleau", "Prison ferme pour les multirécidivistes", "bruno-retailleau", "🔎 Une peine de prison ferme dès la troisième condamnation.\n\nBruno Retailleau (@BrunoRetailleau) veut durcir les peines."],
  ["Dominique de Villepin", "Compte social unique", "dominique-de-villepin", "🔎 Un seul compte pour toutes les aides sociales.\n\nDominique de Villepin (@Villepin) veut simplifier les démarches."],
  ["Jean-Luc Mélenchon", "Retraite à 60 ans", "jean-luc-melenchon", "🔎 Retour de l'âge légal à 60 ans.\n\nJean-Luc Mélenchon (@JLMelenchon) veut abaisser l'âge de départ."],
  ["Éric Zemmour", "Baisse des impôts de production", "eric-zemmour", "🔎 Des impôts de production divisés par deux.\n\nÉric Zemmour (@ZemmourEric) veut alléger les charges des usines."],
  ["Marine Tondelier", "Rénovation de 700 000 logements par an", "marine-tondelier", "🔎 700 000 logements rénovés chaque année.\n\nMarine Tondelier (@marinetondelier) veut accélérer la rénovation."],
  ["Édouard Philippe", "Budget des armées à 3 % du PIB", "edouard-philippe", "🔎 3 % du PIB pour la défense.\n\nÉdouard Philippe (@EPhilippe_LH) veut augmenter le budget des armées."],
];

// Textes réseaux fictifs (avec marqueurs), assemblés par le code comme à l'étape 3 ter.
function reseauxDemo(titre) {
  return assemblerReseaux({
    fil: {
      accroche: `${titre} : la promesse est-elle tenable ?`,
      suspense: "Ce que montrent les chiffres",
      tweet2: "{NOM} avance une mesure simple à expliquer, mais son coût n'est pas précisé.",
      tweet3: "Les effets attendus dépendent de conditions que la proposition de {NOM} ne détaille pas.",
      angle_mort: "le financement.",
      point_solide: "une mesure lisible.",
    },
    chiffre: { valeur: "2 milliards d'euros", explication: "C'est le coût annuel estimé dans notre analyse.", mesure_courte: `la mesure « ${titre} »` },
    tient: {
      titre,
      tient: [{ texte: "Une mesure simple à comprendre.", court: "La mesure est lisible" }, { texte: "Un objectif largement partagé.", court: "L'objectif est partagé" }],
      tient_pas: [{ texte: "Un coût jamais chiffré.", court: "Le coût n'est pas chiffré" }, { texte: "Une mise en œuvre floue.", court: "La mise en œuvre reste floue" }],
    },
  });
}

const FICHES_DEMO = CORPS_DEMO.map(([candidat, titre, photo, corps], i) => ({ ficheId: 101 + i, candidat, titre, photo, corps, reseaux: reseauxDemo(titre), publieLe: new Date(Date.now() - (i + 2) * 24 * 3600 * 1000) }));
const photoDemo = (ficheId) => {
  const f = FICHES_DEMO.find((x) => x.ficheId === ficheId);
  return f ? `/photos/${f.photo}.jpg` : null;
};

export const fichesDemo = {
  liste: async () => FICHES_DEMO.map(({ ficheId, candidat, titre, publieLe }) => ({ ficheId, candidat, titre, publieLe, aReseaux: true })),
  lire: async (ficheId) => {
    const f = FICHES_DEMO.find((x) => x.ficheId === ficheId);
    return f ? { ficheId, slug: null, candidat: f.candidat, titre: f.titre, contenu: { titre_fiche: f.titre, resume_court: `${f.corps} 2 milliards`, reseaux: f.reseaux }, score: 50, publieLe: f.publieLe } : null;
  },
};

// Tweets courts de démonstration (phrase du modèle, avec {CANDIDAT}) : tous
// leurs nombres sont dans le texte de la fiche fictive.
const COURTS_DEMO = {
  verdict: (titre) => `{CANDIDAT} promet « ${titre} ». Le coût n'est jamais chiffré, ni son financement.`,
  chiffre: () => "2 milliards d'euros par an : c'est le coût estimé, sans recette prévue en face.",
  manque: () => "{CANDIDAT} veut agir vite.\nCe qui manque : qui paierait, et selon quel calendrier.",
};

export function postCourtDemo(i, variante, statut, extra = {}, maintenant = new Date()) {
  const f = FICHES_DEMO[i];
  const fiche = { ficheId: f.ficheId, slug: null, candidat: f.candidat, score: 50, contenu: { titre_fiche: f.titre, resume_court: `${f.corps} 2 milliards` } };
  const c = controlerTweetCourt(COURTS_DEMO[variante](f.titre), fiche, variante);
  return { id: `demo-court-${variante}-${i}-${statut}`, ficheId: f.ficheId, candidat: f.candidat, titre: f.titre, format: FORMAT_COURT, variante, corps: c.corps, texte: c.texte, tweetsFil: [{ corps: c.gabaritLien, texte: c.texteLien }], imageUrl: null, statut, ordre: null, avertissements: c.avertissements, cout: 0.004, nbGenerations: 1, jourParis: null, creneau: null, creeLe: new Date(maintenant.getTime() - (5 - (i % 5)) * 3600 * 1000), ...extra };
}


let baseDemo = null;
export function baseDemonstration(maintenant = new Date()) {
  if (baseDemo) return baseDemo;
  const heure = 3600 * 1000;
  const creneaux = ["08:30", "12:30", "18:00", "21:00"];
  const creneauxCourts = ["10:30", "15:00", "19:30"];
  const hier = jourSuivant(jourParis(maintenant), -1);
  const avant = jourSuivant(jourParis(maintenant), -2);
  // Post d'une fiche de démonstration, dans le format voulu (textes remplis par le code).
  const post = (i, format, statut, extra = {}) => {
    const f = FICHES_DEMO[i];
    const valeurs = valeursReseaux({ candidatNom: f.candidat, score: 50, propositionId: f.ficheId });
    const gabarits = format === "carte" ? f.reseaux.fil : format === "chiffre" ? [f.reseaux.chiffre.tweet] : format === "tient" ? [f.reseaux.tient.tweet] : null;
    const textes = format === "tweet_long" ? { corps: f.corps, texte: assemblerTweetLong(f.corps, { url: lienAnalyse(f.ficheId) }), tweetsFil: null } : { corps: gabarits[0], texte: remplirTweet(gabarits[0], valeurs), tweetsFil: format === "carte" ? gabarits.slice(1).map((c) => ({ corps: c, texte: remplirTweet(c, valeurs) })) : null };
    const avertissements = format === "tweet_long" ? avertissementsCles(f.corps).map((texte) => ({ niveau: "important", texte })) : [];
    return { id: `demo-${format}-${i}-${statut}`, ficheId: f.ficheId, candidat: f.candidat, titre: f.titre, format, ...textes, imageUrl: urlImageFormat(format, f.ficheId), statut, ordre: null, avertissements, cout: format === "tweet_long" ? 0.012 : 0, nbGenerations: format === "tweet_long" ? 1 : 0, jourParis: null, creneau: null, creeLe: new Date(maintenant.getTime() - (10 - i) * heure), ...extra };
  };
  const simule = (i, format, jour, creneau, extra = {}) => {
    const instant = instantParis(jour, minutesDepuisHeure(creneau));
    return post(i, format, "simule", { id: `demo-h-${jour}-${creneau}`, jourParis: dateDuJour(jour), creneau, publieLe: instant, tenteLe: instant, ...extra });
  };
  const simuleCourt = (i, variante, jour, creneau) => {
    const instant = instantParis(jour, minutesDepuisHeure(creneau));
    return postCourtDemo(i, variante, "simule", { id: `demo-h-${jour}-${creneau}`, jourParis: dateDuJour(jour), creneau, publieLe: instant, tenteLe: instant }, maintenant);
  };
  baseDemo = creerBaseMemoireTweets({
    reglages: { id: 1, actif: true, activeLe: new Date(maintenant.getTime() - 96 * heure), creneaux, creneauxCourts, reserveCibleCourt: 9, seuilAlerteCourt: 6, lienEnReponseCourt: true, joursEntreFiche: 3, reserveCible: 12, seuilAlerte: 8, plafondGenerationsJour: 11, generationsJour: jourParis(maintenant), generationsCompte: 3, alertePropositionsLe: null, alerteReserveLe: null, alerteStockLe: null, majLe: maintenant },
    publications: [
      // À relire : les quatre formats.
      post(0, "tweet_long", "propose"),
      post(1, "carte", "propose"),
      post(2, "chiffre", "propose"),
      post(6, "tient", "propose"),
      // File validée : Attal deux fois en tête, juste après une publication Attal → « passera après ».
      post(3, "carte", "valide", { ordre: 1, valideLe: maintenant }),
      post(7, "chiffre", "valide", { ordre: 2, valideLe: maintenant }),
      post(1, "tweet_long", "valide", { ordre: 3, valideLe: maintenant }),
      post(4, "tient", "valide", { ordre: 4, valideLe: maintenant }),
      post(5, "chiffre", "valide", { ordre: 5, valideLe: maintenant }),
      post(0, "carte", "valide", { ordre: 6, valideLe: maintenant }),
      // Tweets courts : trois à relire (une par variante), quatre validés.
      postCourtDemo(12, "verdict", "propose", {}, maintenant),
      postCourtDemo(13, "chiffre", "propose", {}, maintenant),
      postCourtDemo(14, "manque", "propose", {}, maintenant),
      postCourtDemo(9, "verdict", "valide", { ordre: 7, valideLe: maintenant }, maintenant),
      postCourtDemo(10, "chiffre", "valide", { ordre: 8, valideLe: maintenant }, maintenant),
      postCourtDemo(11, "manque", "valide", { ordre: 9, valideLe: maintenant }, maintenant),
      postCourtDemo(4, "verdict", "valide", { ordre: 10, valideLe: maintenant }, maintenant),
      simuleCourt(2, "verdict", hier, "10:30"),
      simuleCourt(6, "chiffre", hier, "15:00"),
      simuleCourt(8, "manque", hier, "19:30"),
      // Historique : uniquement des fiches absentes de la file (aucune n'est
      // donc bloquée par la règle des 3 jours) ; la dernière publiée est Attal.
      simule(6, "carte", avant, "08:30"),
      post(8, "tweet_long", "echec", { id: "demo-h-echec", jourParis: dateDuJour(avant), creneau: "12:30", erreur: "Buffer : limite de requêtes atteinte (HTTP 429).", tenteLe: instantParis(avant, 750) }),
      simule(2, "tweet_long", avant, "18:00"),
      { id: "demo-h-ns", ficheId: null, statut: "non_servi", jourParis: dateDuJour(avant), creneau: "21:00", erreur: "Créneau manqué (robot absent ou en panne) : pas de rattrapage.", tenteLe: instantParis(avant, 1260), creeLe: maintenant, corps: "", texte: "" },
      simule(6, "chiffre", hier, "08:30", { avertissement: "Aucun post de la file ne respectait les règles : le premier est parti quand même (Gabriel Attal publié au créneau précédent)." }),
      simule(8, "tient", hier, "12:30"),
      simule(2, "carte", hier, "18:00"),
      simule(6, "tweet_long", hier, "21:00"),
    ],
    ignorees: [{ ficheId: 90, candidat: "Jordan Bardella", titre: "Priorité nationale au logement", raison: "rejetée par Arno", creeLe: new Date(maintenant.getTime() - 30 * heure) }],
  });
  // Créneaux du jour déjà passés : servis en simulation, le dernier par Attal
  // (la règle « pas deux fois le même candidat » se voit dans la file).
  const aujourdhui = jourParis(maintenant);
  const { creneau, precedents } = creneauCourant(creneaux, maintenant);
  const passes = [...precedents, creneau].filter(Boolean);
  const rotation = [[2, "tient"], [6, "carte"], [2, "tweet_long"]];
  passes.forEach((c, k) => {
    const [i, format] = k === passes.length - 1 ? [8, "chiffre"] : rotation[k % rotation.length];
    baseDemo.tweetLongPublication.lignes.push(simule(i, format, aujourdhui, c));
  });
  // Créneaux courts du jour déjà passés, servis eux aussi en simulation
  // (seulement s'ils précèdent le dernier créneau des quatre formats servi,
  // pour que ce dernier reste la publication la plus récente : Attal).
  const dernierServi = passes.length ? minutesDepuisHeure(passes.at(-1)) : -1;
  creneauxCourts
    .filter((c) => minutesDepuisHeure(c) < dernierServi)
    .forEach((c, k) => baseDemo.tweetLongPublication.lignes.push(simuleCourt([2, 6, 8][k % 3], ["manque", "verdict", "chiffre"][k % 3], aujourdhui, c)));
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

// Libellé de l'étiquette : « Court · verdict » pour un tweet court.
const libelleDe = (p) => (estCourt(p) ? libelleCourt(p.variante) : libelleFormat(formatDe(p)));

// Tweet court à relire : ce que la page affiche et ce que le compteur du
// navigateur recalcule pendant la saisie (parties fixes AVEC marqueurs et
// valeurs des marqueurs : @ du candidat, pastille, appréciation, score).
function relectureCourt(p, fiche) {
  const valeurs = fiche ? valeursFiche(fiche) : null;
  return { finFixe: finFixeCourt(p.variante), valeurs, tweetLien: Array.isArray(p.tweetsFil) ? p.tweetsFil[0]?.texte ?? null : null };
}

const nomCourt = (p) => [p?.candidat, p?.titre].filter(Boolean).join(" · ") || `fiche ${p?.ficheId ?? "?"}`;

// Image prévue pour l'affichage : la carte du format (ou, en démonstration, la
// photo du candidat, faute de base pour dessiner la carte) ; null si la case
// « avec image » du format est décochée.
function imagePrevue(p, images, demo) {
  const url = imagePublication(formatDe(p), p.ficheId, images);
  if (!url) return null;
  return { url: demo ? photoDemo(p.ficheId) ?? url : url, nom: `carte « ${new URL(url).searchParams.get("format")} »` };
}

// options : filtreFormat (historique d'un seul format), verifierBuffer (lecture
// de l'état Buffer : 2 requêtes comptées dans les limites de l'API, faite
// seulement à la demande, plus à chaque affichage).
export async function donneesPage({ prisma, fiches, env = process.env, maintenant = new Date(), fetch: fetchFn = globalThis.fetch, filtreFormat = null, verifierBuffer = false }) {
  const demo = demoActive(env);
  const base = demo ? baseDemonstration(maintenant) : prisma;
  const sourceFiches = demo ? fichesDemo : fiches;
  const [reglages, aRelire, file, historiqueBrut, ignorees, listeFiches] = await Promise.all([
    lireReglages(base),
    base.tweetLongPublication.findMany({ where: { statut: "propose" }, orderBy: { creeLe: "asc" } }),
    fileValidee(base),
    base.tweetLongPublication.findMany({ where: { statut: { in: ["publie", "simule", "echec", "non_servi"] } }, orderBy: { creeLe: "desc" }, take: 120 }),
    base.tweetLongFicheIgnoree.findMany({ orderBy: { creeLe: "desc" } }),
    sourceFiches.liste(),
  ]);
  const images = normaliserImages(reglages.imagesFormats);
  const poids = normaliserPoids(reglages.poidsFormats);
  const ordre = await planning({ prisma: base, reglages, file, maintenant });
  const files = creneauxDesFiles(reglages);
  const ordreHisto = (p) => new Date(p.tenteLe ?? p.publieLe ?? p.creeLe).getTime();
  const filtre = estFormat(filtreFormat) ? filtreFormat : null;
  const historique = historiqueBrut
    .filter((p) => !filtre || (p.statut !== "non_servi" && formatDe(p) === filtre))
    .sort((a, b) => ordreHisto(b) - ordreHisto(a))
    .slice(0, 80);

  // Stock : couples (fiche, format) encore possibles, par format.
  const ex = await exclusions(base, demo ? { TWEET_LONG_DRY_RUN: "1" } : env);
  const stock = Object.fromEntries(FORMATS_X.map((f) => [f, fichesPossibles(listeFiches, f, ex).length]));
  // Format court : fiches publiées jamais passées au format court, hors fiches ignorées.
  stock[FORMAT_COURT] = listeFiches.filter((f) => !ex.ignorees.has(f.ficheId) && !ex.couples.has(`${f.ficheId}|${FORMAT_COURT}`)).length;

  // File (dans son ordre) : créneau prévu, règles comprises, et « passera après … » pour un post décalé.
  // Les deux files (quatre formats, tweets courts) sont affichées ensemble,
  // dans l'ordre chronologique des créneaux prévus ; « passera après » compare
  // un post à la place qu'il aurait dans SA file.
  const positions = new Map(ordre.map((o, k) => [o.publication.id, k]));
  const instantPrevu = (o) => (o ? instantParis(o.prevu.jour, minutesDepuisHeure(o.prevu.creneau)).getTime() : Number.MAX_SAFE_INTEGER);
  const fileNormale = file.filter((p) => !estCourt(p));
  const fileCourte = file.filter(estCourt);
  const affiche = (p) => {
    const sienne = estCourt(p) ? fileCourte : fileNormale;
    const i = sienne.indexOf(p);
    const k = positions.get(p.id);
    const o = k === undefined ? null : ordre[k];
    const ordreSienne = ordre.filter((x) => estCourt(x.publication) === estCourt(p));
    const kSienne = ordreSienne.findIndex((x) => x.publication.id === p.id);
    return {
      ...p,
      format: formatDe(p),
      libelleFormat: libelleDe(p),
      extrait: extrait(p.texte || p.corps),
      prevu: libellePrevu(o?.prevu, maintenant),
      instantPrevu: instantPrevu(o),
      passeraApres: kSienne > i && kSienne > 0 ? nomCourt(ordreSienne[kSienne - 1].publication) : null,
      avertissementRegles: o?.avertissement ?? null,
      image: estCourt(p) ? null : imagePrevue(p, images, demo),
      premierDeSaFile: i === 0,
      dernierDeSaFile: i === sienne.length - 1,
    };
  };
  const fileAffichee = file.map(affiche).sort((a, b) => a.instantPrevu - b.instantPrevu);
  const repartition = Object.fromEntries([...FORMATS_X, FORMAT_COURT].map((f) => [f, file.filter((p) => formatDe(p) === f).length]));

  const r = reserve(fileNormale.length, reglages.creneaux);
  const rCourt = reserve(fileCourte.length, files.courts);
  const etatX = demo ? { etat: "connecte", detail: "@PerlimpinpinAI (démonstration)" } : verifierBuffer ? await etatPublicationX({ env, fetch: fetchFn }) : { etat: "non_verifie", detail: null };
  const dernierPassage = historiqueBrut.sort((a, b) => ordreHisto(b) - ordreHisto(a))[0] ?? null;
  const alertes = [];
  if (!reglages.actif) alertes.push("Publication automatique en pause : rien ne part aux créneaux.");
  if (fileNormale.length < reglages.seuilAlerte) alertes.push(`Réserve validée sous le seuil : ${fileNormale.length} post${fileNormale.length > 1 ? "s" : ""} validé${fileNormale.length > 1 ? "s" : ""} (seuil : ${reglages.seuilAlerte}).`);
  const seuilCourt = reglages.seuilAlerteCourt ?? REGLAGES_COURT_DEFAUT.seuilAlerteCourt;
  if (files.courts.length && fileCourte.length < seuilCourt) alertes.push(`Réserve des tweets courts sous le seuil : ${fileCourte.length} validé${fileCourte.length > 1 ? "s" : ""} (seuil : ${seuilCourt}).`);
  if (dernierPassage?.statut === "echec") alertes.push(`Dernière publication en échec : ${dernierPassage.erreur ?? "erreur inconnue"}`);
  if (etatX.etat === "probleme") alertes.push(`Buffer : ${etatX.detail ?? "problème de connexion"}`);

  const jour = jourParis(maintenant);
  return {
    demo,
    reglages: {
      actif: reglages.actif,
      creneaux: normaliserCreneaux(reglages.creneaux),
      reserveCible: reglages.reserveCible,
      seuilAlerte: reglages.seuilAlerte,
      plafondGenerationsJour: reglages.plafondGenerationsJour,
      poidsFormats: poids,
      imagesFormats: images,
      creneauxCourts: normaliserCreneaux(reglages.creneauxCourts ?? []),
      poidsVariantesCourt: normaliserPoidsVariantes(reglages.poidsVariantesCourt),
      lienEnReponseCourt: reglages.lienEnReponseCourt !== false,
      reserveCibleCourt: reglages.reserveCibleCourt ?? REGLAGES_COURT_DEFAUT.reserveCibleCourt,
      seuilAlerteCourt: seuilCourt,
      joursEntreFiche: delaiFiche(reglages),
      emailChaquePublication: Boolean(reglages.emailChaquePublication),
    },
    generations: { aujourdhui: generationsDuJour(reglages, jour), plafond: reglages.plafondGenerationsJour },
    aRelire: await Promise.all(aRelire.map(async (p) => ({
      ...p,
      format: formatDe(p),
      libelleFormat: libelleDe(p),
      court: estCourt(p) ? relectureCourt(p, await sourceFiches.lire(p.ficheId).catch(() => null)) : null,
      tweetsFil: Array.isArray(p.tweetsFil) ? p.tweetsFil : null,
      caracteres: longueurX(p.texte),
      caracteresCorps: longueurX(p.corps),
      caracteresFil: Array.isArray(p.tweetsFil) ? p.tweetsFil.map((t) => longueurX(t.texte)) : [],
      avertissements: Array.isArray(p.avertissements) ? p.avertissements : [],
      image: estCourt(p) ? null : imagePrevue(p, images, demo),
    }))),
    file: fileAffichee,
    reserve: { ...r, repartition },
    reserveCourt: rCourt,
    stock,
    dansLaFile: await base.tweetLongPublication.count({ where: { statut: { in: DANS_LA_FILE } } }),
    historique: historique.map((p) => ({ ...p, format: formatDe(p), libelleFormat: p.statut === "non_servi" ? null : libelleDe(p), extrait: extrait(p.texte || p.corps, 120), creneauLibelle: p.jourParis && p.creneau ? libelleCreneau({ jour: jourDeDate(p.jourParis), creneau: p.creneau }) : null })),
    filtreFormat: filtre,
    ignorees,
    etatX,
    alertes,
    production: demo || publicationAutorisee(env),
    simulation: demo || modeSimulation(env),
  };
}
