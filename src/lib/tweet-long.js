import { nombresHorsFiche } from "./nombres-fiche.js";
import { lienAnalyse, longueurX, URL_SITE } from "./reseaux.js";
import { palierEcrit, phrasesDe } from "./recit.js";
import { handleX } from "./handles-x.js";
import { additionnerUsage, CARACTERES_PAR_TOKEN, coutClaude, MODELE_REEL } from "./reel-generation.js";

// Tweet long X d'une fiche (section 5 de /test/reseaux/<id>), écrit par
// Claude avec son propre prompt (data/prompt-tweet-long.md, qui fait foi,
// version 2 : tweet de référence Villepin) et son propre appel : bouton
// « Générer le tweet long » ou scripts/tweet-long.js. Rangé dans
// contenuComplet.reseaux_tweet_long.
//
// Le modèle écrit le corps, de « 🔎 » jusqu'à la conclusion (accroche,
// présentation avec le @ du candidat, introduction de l'analyse,
// « 📊 Ce que révèle notre analyse : » et ses résultats à pastille,
// conclusion). Le code ajoute la fin fixe (🔗, lien, présentation de
// Perlimpinpin, invitation à suivre) : jamais le modèle. Pas de ligne de
// score : le score reste sur la carte score jointe en image. Fonctions
// PURES (l'appel à Claude est injecté), testées par scripts/tweet-long.test.js.

export const VERSION_PROMPT_TWEET_LONG = 2;
// Longueur visée du corps écrit par le modèle (caractères comptés comme X).
export const CORPS_MIN = 800;
export const CORPS_MAX = 1500;
export const MODELE_TWEET_LONG = MODELE_REEL;
export const TENTATIVES_TWEET_LONG = 2;
// Corps d'environ 1 200 caractères (emojis compris) : environ 500 tokens de sortie.
export const TOKENS_SORTIE_TWEET_LONG = 600;

// Pastilles des résultats (code couleur par effet) et emojis autorisés.
export const PASTILLES = ["🟢", "🔴", "🟠", "⚪"];
export const EMOJIS_AUTORISES = ["🔎", "📊", ...PASTILLES];
export const LIGNE_ANALYSE = "📊 Ce que révèle notre analyse :";

// Corps du tweet de référence (data/prompt-tweet-long.md), sans la fin fixe.
export const CORPS_REFERENCE = `🔎 213 000 € d'impôts en moins pour un héritage d'un million d'euros.

Dominique de Villepin (@Villepin) veut lutter contre une « société d'héritiers », mais à qui profiterait réellement sa réforme des successions ?

L'intelligence artificielle de Perlimpinpin a refait les calculs.

📊 Ce que révèle notre analyse :

🟢 Jusqu'à 4,35 millions d'euros d'héritage par enfant, les héritiers paieraient moins d'impôts qu'aujourd'hui.

⚪ Hériter d'un million d'euros, c'est déjà faire partie des 5 % d'héritiers les plus fortunés.

🟠 La moitié des Français reçoit moins de 70 000 € d'héritage au cours de sa vie. Pour ceux qui ne paient déjà aucun droit de succession, la réforme ne changerait rien.

🟠 Les plus gros héritages seraient davantage taxés, mais d'autres mesures proposées par @Villepin, notamment sur la transmission des entreprises, pourraient limiter cette hausse.

🔴 L'État pourrait perdre entre 3 et 7 milliards d'euros de recettes chaque année. Le retour de l'ISF ne suffirait pas, selon nos estimations, à combler ce manque à gagner.

Une question demeure : comment réduire les inégalités liées à l'héritage tout en diminuant l'impôt d'une grande partie des héritiers les plus aisés ?`;

// Formules propres au tweet de référence, à ne pas reprendre mot pour mot.
export const FORMULES_REFERENCE = ["a refait les calculs", "Une question demeure"];

// --- Ce que le code écrit -------------------------------------------------------------

// Fin fixe, écrite par le code après le corps du modèle.
export function finTweetLong(url) {
  return `🔗 Notre analyse complète, nos calculs, notre notation et toutes nos sources :
${url}

Perlimpinpin est une association indépendante et apartisane qui développe une intelligence artificielle pour éclairer le débat public par les faits.

Suivez-nous : nous passons les promesses politiques au crible, chiffres à l'appui.`;
}

// URL publique canonique de la fiche (celle du fil X et de la carte) ; fiche
// pas encore publiée : l'accueil du site (avertissement à part).
export function urlTweetLong({ propositionId, publie }) {
  return publie ? lienAnalyse(propositionId) : URL_SITE;
}

// Texte final = corps du modèle + ligne vide + fin fixe.
export function assemblerTweetLong(corps, { url }) {
  return `${corps}\n\n${finTweetLong(url)}`;
}

// --- Article envoyé au modèle ---------------------------------------------------------

function sansMarkdown(t) {
  return String(t ?? "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\r\n?/g, "\n")
    .trim();
}

// Texte d'un champ de fiche : chaîne, liste de chaînes, ou { synthese, texte }.
function texteChamp(valeur) {
  if (typeof valeur === "string") return sansMarkdown(valeur);
  if (Array.isArray(valeur)) return valeur.map(texteChamp).filter(Boolean).map((t) => `- ${t}`).join("\n");
  if (valeur && typeof valeur === "object") {
    return [valeur.synthese, valeur.texte].filter((t) => typeof t === "string" && t.trim()).map(sansMarkdown).join("\n\n");
  }
  return "";
}

// Une source : chaîne (« Titre : https://… ») ou objet structuré. Les adresses
// sont retirées (le modèle n'écrit aucun lien) ; une adresse seule devient le
// nom du site (« lafrancehumaniste.fr »).
function texteSource(source) {
  if (typeof source === "string") {
    const texte = sansMarkdown(source).replace(/\s*:?\s*https?:\/\/\S+/g, "").replace(/[,;:\s]+$/, "");
    if (texte) return texte;
    const site = sansMarkdown(source).match(/^https?:\/\/(?:www\.)?([^/\s?#]+)/i);
    return site ? `Site ${site[1]}` : "";
  }
  if (source && typeof source === "object") return [source.titre, source.organisme, source.date ?? source.annee].filter(Boolean).map(String).join(", ");
  return "";
}

// Sections de la fiche publique, dans l'ordre de la page. Le score, les
// sous-notes, le palier et les clés des étapes suivantes ne sont jamais envoyés.
const SECTIONS = [
  ["titre_fiche", "Titre"],
  ["resume_court", "Résumé"],
  ["mesure_reformulee", "La mesure"],
  ["nature_et_existant", "Nature de la mesure et dispositifs existants"],
  ["contexte_programme", "Place dans le programme"],
  ["contexte_national", "Contexte national"],
  ["contexte_international", "Contexte international et précédents"],
  ["impact_environnement", "Impact environnemental"],
  ["analyse_longevites", "Dans la durée"],
  ["impact_temporel_et_sectoriel", "Effets dans le temps et par secteur"],
  ["ce_qui_est_etabli", "Ce qui est établi"],
  ["ce_qui_est_probable", "Ce qui est probable"],
  ["ce_qui_est_discutable", "Ce qui est discutable"],
  ["ce_qui_est_inconnu", "Ce qui est inconnu"],
  ["angles_morts", "Angles morts"],
  ["verdict_final", "Verdict (forces et faiblesses)"],
  ["verdict_conclusion", "Conclusion"],
  ["ce_qui_la_ferait_tenir", "Ce qui la ferait tenir"],
  ["niveau_de_confiance", "Niveau de confiance"],
  ["limites", "Limites de l'analyse"],
];
const CLES_EXCLUES = new Set([
  "notation_detaillee",
  "analyse_par_criteres",
  "mesure_vers_objectif",
  "sources_utilisees",
  "teaser_accueil",
  "schema_version",
  "niveau_confiance_echelle",
  "qualification_juridique",
  "version_basique",
  "reseaux",
  "reseaux_recit",
  "reseaux_tweet_long",
  "reel",
  "reelPrecedent",
  "revision",
  "auditArbitrage",
  "score",
  "score_total",
  "appreciation",
]);

// Texte public complet de la fiche, à la place de [ARTICLE_COMPLET].
export function articleDepuisFiche(contenu) {
  const c = contenu ?? {};
  const blocs = [];
  const ajouter = (titre, texte) => {
    if (texte) blocs.push(`## ${titre}\n${texte}`);
  };
  for (const [cle, titre] of SECTIONS.slice(0, 3)) ajouter(titre, texteChamp(c[cle]));
  const objectif = c.mesure_vers_objectif;
  if (objectif && typeof objectif === "object") {
    ajouter(
      "Objectif visé et mécanisme",
      [objectif.objectif_vise && `Objectif visé : ${sansMarkdown(objectif.objectif_vise)}`, objectif.mecanisme_propose && `Mécanisme proposé : ${sansMarkdown(objectif.mecanisme_propose)}`].filter(Boolean).join("\n"),
    );
  }
  for (const [cle, titre] of SECTIONS.slice(3, 10)) ajouter(titre, texteChamp(c[cle]));
  // Raisonnement par critère : le titre et le texte, jamais la note. Ancien
  // format (une chaîne) : les sous-notes « (16/30, sans plafond) » et
  // « D'où 5/10 INCERTAIN. » sont retirées.
  if (typeof c.analyse_par_criteres === "string") {
    ajouter(
      "Raisonnement par critère",
      sansMarkdown(c.analyse_par_criteres)
        .replace(/\s*\(\d+(?:[,.]\d+)?\s*\/\s*\d+[^)]*\)/g, "")
        .replace(/\s*D[’']où (?:une note de )?\d+(?:[,.]\d+)?\s*\/\s*\d+(?:\s+[A-ZÉ]+)?\s*\./g, "")
        .replace(/\s*\d+(?:[,.]\d+)?\s*\/\s*\d+\s+(?:SOLIDE|INCERTAIN|FRAGILE|FAIBLE|BLOQUANT)\b\.?/g, ""),
    );
  } else if (Array.isArray(c.analyse_par_criteres)) {
    ajouter(
      "Raisonnement par critère",
      c.analyse_par_criteres
        .map((critere) => [critere?.titre ?? critere?.critere, texteChamp(critere?.texte)].filter(Boolean).join(" : "))
        .filter(Boolean)
        .join("\n\n"),
    );
  }
  for (const [cle, titre] of SECTIONS.slice(10)) ajouter(titre, texteChamp(c[cle]));
  // Autres champs de texte (schémas plus anciens ou plus récents).
  const connues = new Set(SECTIONS.map(([cle]) => cle));
  for (const [cle, valeur] of Object.entries(c)) {
    if (connues.has(cle) || CLES_EXCLUES.has(cle) || /score|note|palier|appreciation/i.test(cle)) continue;
    const texte = texteChamp(valeur);
    if (texte) ajouter(cle.replace(/_/g, " "), texte);
  }
  if (Array.isArray(c.sources_utilisees)) {
    ajouter("Sources", [...new Set(c.sources_utilisees.map(texteSource).filter(Boolean))].map((s) => `- ${s}`).join("\n"));
  }
  return blocs.join("\n\n");
}

// Compte X officiel du candidat (src/lib/handles-x.js), ou null s'il est inconnu.
export function handleTweetLong(candidatNom, table) {
  return handleX(candidatNom, table);
}

// Message envoyé : le prompt, [CANDIDAT], [HANDLE_X] (« aucun » si le compte
// est inconnu) et [ANALYSE] remplacés.
export function construireMessageTweetLong(prompt, contenu, { candidatNom, handle }) {
  return String(prompt ?? "")
    .replace(/\r\n/g, "\n")
    .trim()
    .replace("[CANDIDAT]", () => candidatNom ?? "")
    .replace("[HANDLE_X]", () => handle ?? "aucun")
    .replace("[ANALYSE]", () => articleDepuisFiche(contenu));
}

export function requeteTweetLong(message) {
  return {
    model: MODELE_TWEET_LONG,
    max_tokens: 1500,
    thinking: { type: "disabled" },
    messages: [{ role: "user", content: message }],
    stream: true,
  };
}

// Coût estimé : premier essai accepté (min) ou second essai, qui renvoie
// aussi le texte refusé et les raisons (max).
export function estimationCoutTweetLong(caracteresMessage) {
  const entree = Math.ceil(caracteresMessage / CARACTERES_PAR_TOKEN);
  const min = { input_tokens: entree, output_tokens: TOKENS_SORTIE_TWEET_LONG };
  const max = { input_tokens: 2 * entree + TOKENS_SORTIE_TWEET_LONG + 200, output_tokens: 2 * TOKENS_SORTIE_TWEET_LONG };
  return { min: coutClaude(min), max: coutClaude(max), tokens: entree };
}

// --- Mise en page et contrôles --------------------------------------------------------

function sansAccents(t) {
  return String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// Forme de comparaison : sans accents, majuscules ni emojis, apostrophes
// unifiées, espaces et ponctuation réduits.
function forme(t) {
  return sansAccents(t)
    .replace(/[’']/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .trim();
}

const PASTILLE_DEBUT = /^(?:🟢|🔴|🟠|⚪)/u;

// Mise en page du corps : une seule ligne vide entre paragraphes, pas
// d'espace en fin de ligne, chaque ligne qui commence par une pastille
// (🟢 🔴 🟠 ⚪) forme son propre paragraphe. Retire aussi les sélecteurs de
// variante (« ⚪️ » → « ⚪ »), un éventuel bloc de code ou des séparateurs
// « --- » autour du texte.
export function normaliserCorps(texte) {
  const lignes = String(texte ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/️/g, "")
    .split("\n")
    .map((ligne) => ligne.replace(/[\s ]+$/u, "").replace(/^[ \t ]+/u, ""))
    .filter((ligne) => !/^(```\w*|-{3,})$/.test(ligne));
  const sortie = [];
  for (const ligne of lignes) {
    if (PASTILLE_DEBUT.test(ligne)) {
      if (sortie.length && sortie.at(-1) !== "") sortie.push("");
      sortie.push(ligne, "");
    } else {
      sortie.push(ligne);
    }
  }
  return sortie.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const DEBUT_NON_PUBLIEE = "Fiche pas encore publiée";
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|‍|⃣/gu;
const URL_ECRITE = /https?:\/\/|\bwww\.|\b[\p{L}\d-]+\.(?:ai|fr|com|org|net|eu|io|gouv)\b/iu;
const HASHTAG = /(^|[\s(«"])#[\p{L}\p{N}_]+/u;
const MENTION = /(^|[^\p{L}\p{N}_.@])@(\w{1,15})/gu;
const MENTION_IA = /(?:intelligence artificielle|\bIA\b)\s+(?:de\s+)?Perlimpinpin/iu;

// Comptes @ écrits dans un texte (« @Villepin »), dans l'ordre, sans doublon.
export function mentionsDe(t) {
  return [...new Set([...String(t ?? "").matchAll(MENTION)].map((m) => `@${m[2]}`))];
}

// Lignes du corps qui commencent par une pastille.
export function lignesPastille(corps) {
  return String(corps ?? "")
    .split("\n")
    .filter((ligne) => PASTILLE_DEBUT.test(ligne));
}

// Phrases d'un corps, paragraphe par paragraphe (emojis de structure et
// pastilles retirés en tête).
export function phrasesCorps(t) {
  return String(t ?? "")
    .split(/\n+/)
    .flatMap((paragraphe) => phrasesDe(paragraphe.replace(/^(?:(?:🔎|📊|🟢|🔴|🟠|⚪|🔗|→)\s*)+/u, "")));
}

// Phrase du corps qui introduit l'analyse (celle qui mentionne
// l'intelligence artificielle de Perlimpinpin), ou "".
export function introDe(corps) {
  return phrasesCorps(corps).find((phrase) => MENTION_IA.test(phrase)) ?? "";
}

// Formulations du tweet de référence reprises mot pour mot : ses formules
// propres (« a refait les calculs », « Une question demeure ») et ses phrases
// d'au moins 8 mots (la ligne « 📊 Ce que révèle notre analyse : », imposée,
// ne compte pas).
export function reprisesDeLaReference(corps) {
  const cible = ` ${forme(corps)} `;
  const formules = FORMULES_REFERENCE.filter((formule) => cible.includes(` ${forme(formule)} `));
  const phrases = phrasesCorps(CORPS_REFERENCE)
    .filter((phrase) => forme(phrase) !== forme(LIGNE_ANALYSE) && forme(phrase).split(" ").length >= 8)
    .filter((phrase) => cible.includes(` ${forme(phrase)} `));
  return [...formules, ...phrases];
}

// Le candidat est-il nommé dans le texte ? Son nom complet ou son nom de
// famille (tout sauf le premier prénom : « de Villepin »), sans tenir compte
// des accents ni des majuscules.
export function candidatNomme(corps, candidatNom) {
  const cible = ` ${forme(corps)} `;
  const nom = forme(candidatNom);
  if (!nom) return true;
  const famille = nom.split(" ").slice(1).join(" ");
  return cible.includes(` ${nom} `) || Boolean(famille && cible.includes(` ${famille} `));
}

// Contrôle de la réponse du modèle.
//   brut : texte renvoyé par le modèle ;
//   article : texte envoyé au modèle (référence des nombres) ;
//   handle : compte X officiel du candidat (« @Villepin »), null s'il est inconnu ;
//   score : note calculée par le code (pour repérer « 51 sur 100 ») ;
//   url : lien de la fin fixe ; publie : la fiche est-elle publiée ?
//   introPrecedente : phrase d'introduction du dernier tweet long généré ;
//   candidatNom : si donné (robot du tweet long automatique), refus quand le
//   candidat n'est pas nommé dans le texte.
// Refus : nombre absent de la fiche, score / « /100 » / palier, URL,
// hashtag, @ autre que le compte du candidat (tout @ s'il est inconnu).
// Corrigés avec avertissement : emoji hors liste (retiré), tiret cadratin
// (virgule), 🔗 (retiré). Le reste : avertissements.
// Renvoie { valide, erreurs, avertissements, corps, texte }.
export function controlerTweetLong(brut, { article, handle = null, score = null, url, publie = true, introPrecedente = "", candidatNom = null }) {
  const erreurs = [];
  const avertissements = [];
  let corps = normaliserCorps(brut);
  if (!corps) return { valide: false, erreurs: ["Réponse vide."], avertissements, corps: "", texte: "" };

  // --- Refus ---
  const mentions = mentionsDe(corps);
  const horsFiche = nombresHorsFiche([corps.replace(MENTION, "$1")], article);
  if (horsFiche.length) erreurs.push(`Nombre(s) absent(s) de la fiche : ${horsFiche.join(", ")}.`);
  const scoreSur100 = Number.isFinite(Number(score)) && score !== null && new RegExp(`(^|[^\\d,.])${String(score).replace(".", "[.,]")}\\s*sur\\s*100\\b`, "i").test(corps);
  if (/\/\s*100\b/.test(corps) || scoreSur100 || /score\s+perlimpinpin/i.test(corps)) {
    erreurs.push("Score ou note sur 100 écrit par le modèle (le score reste sur la carte score).");
  }
  if (candidatNom && !candidatNomme(corps, candidatNom)) erreurs.push(`Le candidat (${candidatNom}) n’est pas nommé dans le texte.`);
  const palier = palierEcrit(corps);
  if (palier) erreurs.push(`Palier « ${palier} » écrit par le modèle (le verdict reste sur la carte score).`);
  if (URL_ECRITE.test(corps)) erreurs.push("Lien écrit par le modèle (le code ajoute le lien à la fin).");
  const hashtag = corps.match(HASHTAG);
  if (hashtag) erreurs.push(`Hashtag écrit par le modèle (« ${hashtag[0].trim()} ») : aucun hashtag.`);
  const autres = mentions.filter((m) => !handle || m.toLowerCase() !== handle.toLowerCase());
  if (autres.length) {
    erreurs.push(
      handle
        ? `Compte X autre que celui du candidat (${autres.join(", ")}) : seul ${handle} est autorisé.`
        : `Compte X écrit par le modèle (${autres.join(", ")}) alors que le compte du candidat est inconnu : nom sans @.`,
    );
  }

  // --- Corrections automatiques ---
  if (/🔗/u.test(corps)) {
    corps = normaliserCorps(
      corps
        .split("\n")
        .filter((ligne) => !/^🔗/u.test(ligne))
        .join("\n")
        .replace(/🔗\s*/gu, ""),
    );
    avertissements.push("🔗 écrit par le modèle : retiré (la fin ajoutée par le code le porte).");
  }
  let emojiRetire = false;
  const sansEmoji = corps.replace(EMOJI, (emoji) => {
    if (EMOJIS_AUTORISES.includes(emoji)) return emoji;
    emojiRetire = true;
    return "";
  });
  if (emojiRetire) {
    corps = normaliserCorps(sansEmoji.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([,.])/g, "$1"));
    avertissements.push("Emoji hors de la liste 🔎 📊 🟢 🔴 🟠 ⚪ : retiré.");
  }
  if (corps.includes("—")) {
    corps = corps.replace(/[ \t]*—[ \t]*/g, ", ").replace(/,\s*([,.;:!?])/g, "$1").replace(/^,\s*/gm, "");
    avertissements.push("Tiret cadratin dans le texte : remplacé par une virgule.");
  }

  const texte = assemblerTweetLong(corps, { url });

  // --- Avertissements ---
  const longueur = longueurX(corps);
  if (longueur < CORPS_MIN || longueur > CORPS_MAX) {
    avertissements.push(`Corps de ${longueur.toLocaleString("fr-FR")} caractères (cible ${CORPS_MIN.toLocaleString("fr-FR")} à ${CORPS_MAX.toLocaleString("fr-FR")}).`);
  }
  if (!corps.startsWith("🔎")) avertissements.push("Le texte ne commence pas par 🔎 (l’accroche).");
  const lignes = corps.split("\n");
  if (!lignes.some((ligne) => ligne.startsWith("📊") && forme(ligne) === forme(LIGNE_ANALYSE))) avertissements.push(`Ligne « ${LIGNE_ANALYSE} » absente.`);
  const pastilles = lignesPastille(corps);
  if (pastilles.length < 3 || pastilles.length > 6) avertissements.push(`${pastilles.length} résultat(s) à pastille (cible 3 à 6).`);
  const couleurs = new Set(pastilles.map((ligne) => ligne.match(PASTILLE_DEBUT)[0]).filter((p) => p !== "⚪"));
  if (pastilles.length && couleurs.size <= 1) {
    avertissements.push(
      couleurs.size
        ? `Toutes les pastilles (hors ⚪) sont ${[...couleurs][0]} : vérifier que l’analyse est rendue dans ses nuances.`
        : "Aucune pastille de couleur (seulement ⚪) : vérifier que l’analyse est rendue dans ses nuances.",
    );
  }
  if (handle && !corps.toLowerCase().includes(handle.toLowerCase())) avertissements.push(`Le compte X du candidat (${handle}) n’apparaît pas dans le texte.`);
  if (!handle) avertissements.push("Compte X du candidat inconnu (src/lib/handles-x.js) : nom écrit sans @.");
  const intro = introDe(corps);
  if (!intro) avertissements.push("L’intelligence artificielle de Perlimpinpin n’est pas mentionnée dans le texte.");
  else if (introPrecedente && forme(intro) === forme(introPrecedente)) avertissements.push(`Formule d’introduction identique à celle du dernier tweet long (« ${intro} ») : varier la formulation.`);
  const reprises = reprisesDeLaReference(corps);
  if (reprises.length) {
    const liste = reprises.slice(0, 3).map((phrase) => `« ${phrase} »`).join(", ");
    avertissements.push(`Formulation du tweet de référence reprise mot pour mot : ${liste}${reprises.length > 3 ? ` (et ${reprises.length - 3} autre(s))` : ""}.`);
  }
  if (!publie) avertissements.push(`${DEBUT_NON_PUBLIEE} : le lien de fin pointe vers ${URL_SITE}. Régénérez ou corrigez le lien après publication.`);

  return { valide: erreurs.length === 0, erreurs, avertissements, corps, texte };
}

// --- Génération (deux essais au plus) -----------------------------------------------

// `appeler(message)` → { texte, usage } (réponse de l'API). Le second essai
// renvoie au modèle son texte refusé et les raisons. Renvoie { tweetLong,
// usage, cout, errors, avertissements, derniere } ; tweetLong (objet rangé
// dans contenuComplet.reseaux_tweet_long) vaut null si les deux essais échouent.
export async function genererTweetLongCore({
  contenu,
  candidatNom,
  handle = handleTweetLong(candidatNom),
  score = null,
  propositionId,
  publie,
  prompt,
  appeler,
  introPrecedente = "",
  // Robot du tweet long automatique : refus si le candidat n'est pas nommé.
  exigerCandidat = false,
  journal = console,
  date = () => new Date().toISOString(),
}) {
  const url = urlTweetLong({ propositionId, publie });
  const article = articleDepuisFiche(contenu);
  const base = construireMessageTweetLong(prompt, contenu, { candidatNom, handle });
  let usage = {};
  let errors = [];
  let derniere = null;

  for (let tentative = 1; tentative <= TENTATIVES_TWEET_LONG; tentative++) {
    const message =
      tentative === 1 || !derniere
        ? base
        : `${base}

ATTENTION : ton texte précédent a été refusé pour les raisons suivantes. Corrige-les, en gardant ce qui était bon. Retourne uniquement le texte corrigé, de « 🔎 » jusqu'à la conclusion.
${errors.map((error) => `- ${error}`).join("\n")}

Ton texte précédent :
${derniere}`;
    try {
      const reponse = await appeler(message);
      usage = additionnerUsage(usage, reponse?.usage);
      const controle = controlerTweetLong(reponse?.texte ?? "", { article, handle, score, url, publie, introPrecedente, candidatNom: exigerCandidat ? candidatNom : null });
      derniere = controle.corps || reponse?.texte || null;
      errors = controle.erreurs;
      if (controle.valide) {
        const cout = coutClaude(usage);
        return {
          tweetLong: {
            texte: controle.texte,
            corps_modele: controle.corps,
            version_prompt: VERSION_PROMPT_TWEET_LONG,
            date: date(),
            cout,
            avertissements: controle.avertissements,
          },
          usage,
          cout,
          errors: [],
          avertissements: controle.avertissements,
        };
      }
    } catch (error) {
      errors = [error.message];
    }
    if (tentative < TENTATIVES_TWEET_LONG) {
      journal.error("  ⚠️  Tweet long : texte refusé, nouvelle tentative :");
      for (const error of errors) journal.error(`     - ${error}`);
    }
  }
  return { tweetLong: null, usage, cout: coutClaude(usage), errors, avertissements: [], derniere };
}

// --- Stockage et affichage ------------------------------------------------------------

// contenuComplet après écriture : seule la clé reseaux_tweet_long change.
export function contenuAvecTweetLong(contenu, tweetLong) {
  return { ...(contenu ?? {}), reseaux_tweet_long: tweetLong };
}

// Tweet long à afficher en section 5 :
//  - « tweet-long » : format actuel (version_prompt 2), réassemblé avec le
//    lien du moment (la fiche a pu être publiée depuis) ;
//  - « ancien-format » : tweet long v1 (ligne de score, ancienne signature),
//    affiché tel quel, à régénérer ;
//  - « carrousel » : l'ancien tweet long du carrousel détaillé (reseaux_recit).
// null s'il n'y en a aucun. ancienTweet : texte de l'ancien tweet du
// carrousel, marqueurs déjà remplis.
export function tweetLongAffiche(contenu, { propositionId, publie, ancienTweet = "" }) {
  const stocke = contenu?.reseaux_tweet_long;
  if (stocke?.corps_modele && stocke.version_prompt === VERSION_PROMPT_TWEET_LONG) {
    const url = urlTweetLong({ propositionId, publie });
    return {
      source: "tweet-long",
      texte: assemblerTweetLong(stocke.corps_modele, { url }),
      date: stocke.date ?? null,
      cout: stocke.cout ?? null,
      // L'avertissement « pas encore publiée » suit l'état actuel de la fiche.
      avertissements: [
        ...(stocke.avertissements ?? []).filter((a) => !a.startsWith(DEBUT_NON_PUBLIEE)),
        ...(publie ? [] : [`${DEBUT_NON_PUBLIEE} : le lien de fin pointe vers ${URL_SITE}.`]),
      ],
    };
  }
  if (stocke?.texte) return { source: "ancien-format", texte: stocke.texte, date: stocke.date ?? null, cout: stocke.cout ?? null, avertissements: [] };
  if (ancienTweet) return { source: "carrousel", texte: ancienTweet, date: contenu?.reseaux_recit?.genereLe ?? null, cout: null, avertissements: [] };
  return null;
}
