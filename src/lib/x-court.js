import { LONGUEUR_X_MAX, longueurX, mentionneCandidat, remplirTweet, valeursReseaux } from "./reseaux.js";
import { nombresHorsFiche } from "./nombres-fiche.js";
import { getScoreBands } from "./score.js";
import { MODELE_REEL } from "./reel-generation.js";

// Format « court » des publications X (branche x-tweets-courts) : un tweet
// de 1 à 3 lignes, une seule idée, sur une fiche publiée tirée au hasard,
// 3 par jour sur ses propres créneaux (10:30, 15:00, 19:30 par défaut).
// Pas d'image ; le lien de la fiche part en réponse (fil de 2 tweets) si la
// case « lien en réponse » est cochée.
//
// Le modèle (prompt data/prompt-tweet-court.md, un appel par tweet) n'écrit
// QUE la phrase de contenu, avec le marqueur {CANDIDAT} à la place du
// candidat. Le code écrit le reste : le @ du candidat (remplirTweet), la
// pastille et l'appréciation (variante verdict), le score (variante chiffre)
// et le tweet de réponse avec le lien. Fonctions PURES, testées par
// scripts/x-tweets-courts.test.js.

export const FORMAT_COURT = "court";
export const VARIANTES_COURT = ["verdict", "chiffre", "manque"];
export const LIBELLES_VARIANTES = { verdict: "verdict", chiffre: "chiffre", manque: "manque" };
export const POIDS_VARIANTES_DEFAUT = { verdict: 33, chiffre: 33, manque: 33 };
export const CRENEAUX_COURTS_DEFAUT = ["10:30", "15:00", "19:30"];
export const LIGNES_MAX_COURT = 3;
// Un tweet court fait au plus 240 caractères (tweet complet, compté comme X) :
// au-delà, refus. Au-delà de 200, avertissement.
export const LONGUEUR_MAX_COURT = 240;
export const LONGUEUR_AVERTISSEMENT_COURT = 200;
// Tweet de réponse (2e tweet du fil), écrit par le code.
export const GABARIT_LIEN_COURT = "L’analyse complète : {LIEN}";
export const MODELE_TWEET_COURT = MODELE_REEL;
export const TOKENS_SORTIE_TWEET_COURT = 300;

export const estVariante = (v) => VARIANTES_COURT.includes(v);
export const libelleCourt = (variante) => (estVariante(variante) ? `Court · ${LIBELLES_VARIANTES[variante]}` : "Court");

// Parties fixes ajoutées par le code après la phrase du modèle (avec marqueurs).
const FIN_FIXE = {
  verdict: "{PASTILLE} {APPRECIATION}.",
  chiffre: "La mesure de {CANDIDAT} obtient {SCORE}/100.",
  manque: "",
};
export const finFixeCourt = (variante) => FIN_FIXE[variante] ?? "";

// Tweet complet AVEC marqueurs : phrase du modèle, puis la ligne fixe.
export function gabaritCourt(texteModele, variante) {
  const t = normaliserTexteCourt(texteModele);
  const fin = finFixeCourt(variante);
  return fin ? `${t}\n${fin}` : t;
}

export function normaliserTexteCourt(texte) {
  return String(texte ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/️/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

// ─── Réglages ────────────────────────────────────────────────────────────────

export function normaliserPoidsVariantes(poids) {
  const p = poids && typeof poids === "object" ? poids : {};
  return Object.fromEntries(VARIANTES_COURT.map((v) => {
    const n = Number(p[v]);
    return [v, Number.isFinite(n) && n >= 0 ? Math.min(100, Math.round(n)) : POIDS_VARIANTES_DEFAUT[v]];
  }));
}

// Tirage pondéré d'une variante ; `exclue` : écartée tant qu'une autre est
// possible (bouton « Autre variante »). → variante | null
export function tirerVariante({ poids, exclue = null, aleatoire = Math.random }) {
  const p = normaliserPoidsVariantes(poids);
  let possibles = VARIANTES_COURT.filter((v) => p[v] > 0);
  if (exclue && possibles.length > 1) possibles = possibles.filter((v) => v !== exclue);
  if (exclue && possibles.length === 1 && possibles[0] === exclue) {
    // Seule la variante exclue a un poids : on prend une autre au hasard (poids égaux).
    possibles = VARIANTES_COURT.filter((v) => v !== exclue);
    const i = Math.min(possibles.length - 1, Math.floor(aleatoire() * possibles.length));
    return possibles[i];
  }
  if (!possibles.length) return null;
  const total = possibles.reduce((s, v) => s + p[v], 0);
  let tirage = aleatoire() * total;
  for (const v of possibles) {
    tirage -= p[v];
    if (tirage < 0) return v;
  }
  return possibles.at(-1);
}

// ─── Choix de la fiche ───────────────────────────────────────────────────────

// Fiches éligibles au format court (fonction pure), sans priorité aux fiches
// récentes : publiées (la liste ne contient que celles-là), hors fiches
// ignorées, jamais passées au format court (couple pris), absentes de la file
// (tous formats), pas publiées sur X depuis moins de `joursEntreFiche` jours.
// fiches : [{ ficheId, candidat }] ; couples : Set "ficheId|format".
export function fichesEligiblesCourt(fiches, { couples = new Set(), ignorees = new Set(), dansLaFile = new Set(), joursFiche = new Map(), jour = null, joursEntreFiche = 3, tentes = new Set() }) {
  return fiches.filter((f) => {
    if (ignorees.has(f.ficheId) || couples.has(`${f.ficheId}|${FORMAT_COURT}`) || dansLaFile.has(f.ficheId) || tentes.has(f.ficheId)) return false;
    const d = joursFiche.get(f.ficheId);
    return !(d && jour && joursEntreJours(d, jour) < joursEntreFiche);
  });
}

// Tirage uniforme d'une fiche. → fiche | null
export function tirerFicheCourt(eligibles, aleatoire = Math.random) {
  if (!eligibles.length) return null;
  return eligibles[Math.min(eligibles.length - 1, Math.floor(aleatoire() * eligibles.length))];
}

const joursEntreJours = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / (24 * 3600 * 1000));

// ─── Message envoyé au modèle ────────────────────────────────────────────────

function sansMarkdown(t) {
  return String(t ?? "").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\r\n?/g, "\n").trim();
}

function texteChamp(valeur) {
  if (typeof valeur === "string") return sansMarkdown(valeur);
  if (Array.isArray(valeur)) return valeur.map(texteChamp).filter(Boolean).map((t) => `- ${t}`).join("\n");
  if (valeur && typeof valeur === "object") return [valeur.synthese, valeur.texte].filter((t) => typeof t === "string" && t.trim()).map(sansMarkdown).join("\n\n");
  return "";
}

// Champs de la fiche donnés au modèle (jamais le score, les sous-notes ni le palier).
export function champsFicheCourt(contenu) {
  const c = contenu ?? {};
  const objectif = c.mesure_vers_objectif && typeof c.mesure_vers_objectif === "object" ? c.mesure_vers_objectif : {};
  const blocs = [
    ["MESURE", [texteChamp(c.titre_fiche), texteChamp(c.mesure_reformulee)].filter(Boolean).join("\n")],
    ["OBJECTIF VISÉ", texteChamp(objectif.objectif_vise ?? objectif.objectif_court)],
    ["RÉSUMÉ", texteChamp(c.resume_court)],
    ["VERDICT", [texteChamp(c.verdict_conclusion), texteChamp(c.verdict_final)].filter(Boolean).join("\n")],
    ["CHIFFRES CITÉS DANS LA FICHE", [texteChamp(c.ce_qui_est_etabli), texteChamp(c.contexte_national), texteChamp(c.ce_qui_est_probable)].filter(Boolean).join("\n\n")],
    ["POINTS FAIBLES", [texteChamp(c.angles_morts), texteChamp(c.ce_qui_est_discutable), texteChamp(c.ce_qui_est_inconnu)].filter(Boolean).join("\n\n")],
    ["CE QUI LA FERAIT TENIR", texteChamp(c.ce_qui_la_ferait_tenir)],
  ];
  return blocs.filter(([, t]) => t).map(([titre, t]) => `## ${titre}\n${t}`).join("\n\n");
}

const CONSIGNES = {
  verdict: "Variante VERDICT. Écris : « {CANDIDAT} promet [la mesure, en quelques mots]. [Le point faible principal, en une phrase]. » Deux phrases, sur une ou deux lignes. Le code ajoute ensuite une ligne avec la pastille et l'appréciation : ne les écris pas.",
  chiffre: "Variante CHIFFRE. Écris : « [Le chiffre clé de la fiche] : [ce qu'il signifie]. » Le chiffre ouvre le texte. Une ou deux lignes. Le code ajoute ensuite la ligne « La mesure de {CANDIDAT} obtient [score]/100. » : ne l'écris pas, et n'écris aucune note. N'écris pas {CANDIDAT} : le candidat est nommé par cette ligne.",
  manque: "Variante MANQUE. Écris : « {CANDIDAT} veut [l'objectif, en quelques mots]. Ce qui manque : [l'élément absent de la proposition]. » Une à trois lignes. Rien n'est ajouté après.",
};

export function construireMessageCourt(prompt, contenu, { candidatNom, variante }) {
  return String(prompt ?? "")
    .replace(/\r\n/g, "\n")
    .trim()
    .replaceAll("[CANDIDAT]", () => candidatNom ?? "")
    .replace("[VARIANTE]", () => variante)
    .replace("[CONSIGNE_VARIANTE]", () => CONSIGNES[variante] ?? "")
    .replace("[FICHE]", () => champsFicheCourt(contenu));
}

export function requeteTweetCourt(message) {
  return { model: MODELE_TWEET_COURT, max_tokens: 600, thinking: { type: "disabled" }, messages: [{ role: "user", content: message }], stream: true };
}

// Réponse du modèle : { "texte": "..." }, éventuellement dans un bloc de code.
// → texte | null
export function lireReponseCourt(brut) {
  const t = String(brut ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const debut = t.indexOf("{");
  const fin = t.lastIndexOf("}");
  if (debut < 0 || fin <= debut) return null;
  try {
    const json = JSON.parse(t.slice(debut, fin + 1));
    return typeof json?.texte === "string" && json.texte.trim() ? json.texte : null;
  } catch {
    return null;
  }
}

// ─── Contrôles ───────────────────────────────────────────────────────────────

const URL_ECRITE = /https?:\/\/|\bwww\.|\b[\p{L}\d-]+\.(?:ai|fr|com|org|net|eu|io|gouv)\b/iu;
const METHODE = /\bIA\b|intelligence artificielle|\bpipeline\b|méthodologie|notre méthode|\bméthode (?:de notation|perlimpinpin)\b|\balgorithme|\bLLM\b|modèle de langage|\bClaude\b|perlimpinpin|notre analyse|notre grille|notre barème|barème de notation|barème (?:de|du) perlimpinpin|\bfiches?\b(?!\s+de\s+paie)/iu;
const SCORE_ECRIT = /\/\s*100\b|\bsur\s+100\b|\bscore\b|\bnote\s+(?:de\s+)?\d/iu;
const PASTILLES = /🟢|🔴|🟠|🟡|⚪|🔵/u;
const MARQUEUR_INTERDIT = /\{(?!CANDIDAT\}|NOM\})[A-Z]+\}/;
const MENTION = /(^|[^\p{L}\p{N}_.@])@\w{1,15}/u;
const HASHTAG = /(^|[\s(«"])#[\p{L}\p{N}_]+/u;
// Sigles admis en majuscules même s'ils ne sont pas dans la fiche.
const SIGLES = new Set(["SMIC", "TVA", "RSA", "CSG", "PME", "TPE", "ETI", "HLM", "SNCF", "EDF", "UE", "PIB", "ISF", "IFI", "CAF", "APL", "EHPAD", "RN", "LFI", "PS", "LR", "OTAN", "ONU", "USA", "BCE", "INSEE", "OCDE", "CNRS", "SNU", "CDI", "CDD", "IVG", "PMA", "GPA", "AAH"]);

const sansMarqueurs = (t) => String(t ?? "").replace(/\{[A-Z]+\}/g, " ");

// Appréciations : les libellés de plusieurs mots sont refusés tels quels ;
// un libellé d'un seul mot (« fragile », « exemplaire »…) est aussi un mot
// courant : avertissement seulement.
function appreciationsEcrites(texte) {
  const t = String(texte ?? "").toLowerCase();
  const labels = getScoreBands().map((b) => b.label.toLowerCase());
  const trouve = labels.filter((l) => new RegExp(`(^|[^\\p{L}])${l}($|[^\\p{L}])`, "u").test(t));
  return { multi: trouve.filter((l) => l.includes(" ")), simples: trouve.filter((l) => !l.includes(" ")) };
}

function motsEnMajuscules(texte, contenu) {
  const fiche = JSON.stringify(contenu ?? {});
  return [...new Set((sansMarqueurs(texte).match(/\b\p{Lu}{2,}\b/gu) ?? []).filter((m) => m.length >= 2 && !SIGLES.has(m) && !new RegExp(`\\b${m}\\b`, "u").test(fiche)))];
}

// Fiche de référence pour les nombres : le contenu sans les textes réseaux.
function ficheDeReference(contenu) {
  return Object.fromEntries(Object.entries(contenu ?? {}).filter(([cle]) => !cle.startsWith("reseaux")));
}

// Contrôle d'un tweet court.
//   texteModele : phrase écrite par le modèle (ou corrigée par Arno), avec {CANDIDAT} ;
//   fiche : { ficheId, slug, candidat, score, contenu } ; variante : verdict | chiffre | manque.
// Refus : plus de 240 caractères (tweet complet, compté comme X), candidat
// non nommé, nombre absent de la fiche, tiret cadratin, lien, plus de 3
// lignes, mention de la méthode / du pipeline / de l'IA, score ou
// appréciation écrits par le modèle, pastille, @ ou hashtag écrits par le
// modèle, marqueur autre que {CANDIDAT} / {NOM}, candidat nommé par le
// modèle en variante chiffre (la ligne du code le nomme déjà).
// « barème » seul est permis (barème d'un impôt) ; « barème de notation »,
// « notre barème » non. « fiche » (notre fiche d'analyse) non, sauf « fiche de paie ».
// Avertissements : plus de 200 caractères, point d'exclamation, mot en
// majuscules (hors sigles), appréciation d'un seul mot.
// → { valide, erreurs, avertissements: [{ niveau, texte }], corps, gabarit, texte, gabaritLien, texteLien, longueur }
export function controlerTweetCourt(texteModele, fiche, variante) {
  const corps = normaliserTexteCourt(texteModele);
  const erreurs = [];
  const avert = [];
  const valeurs = valeursReseaux({ candidatNom: fiche.candidat, score: fiche.score, propositionId: fiche.ficheId, slug: fiche.slug ?? null });
  const gabarit = gabaritCourt(corps, variante);
  const texte = remplirTweet(gabarit, valeurs);
  const texteLien = remplirTweet(GABARIT_LIEN_COURT, valeurs);
  const longueur = longueurX(texte);
  const base = { corps, gabarit, texte, gabaritLien: GABARIT_LIEN_COURT, texteLien, longueur };

  if (!estVariante(variante)) erreurs.push(`Variante inconnue (« ${variante} »).`);
  if (!corps) return { valide: false, erreurs: ["Texte vide."], avertissements: [{ niveau: "refus", texte: "Texte vide." }], ...base };

  if (longueur > LONGUEUR_X_MAX) erreurs.push(`${longueur} caractères comptés par X (${LONGUEUR_X_MAX} au plus).`);
  else if (longueur > LONGUEUR_MAX_COURT) erreurs.push(`${longueur} caractères : trop long pour un tweet court (${LONGUEUR_MAX_COURT} au plus).`);
  if (!mentionneCandidat(gabarit, fiche.candidat)) erreurs.push(`Le candidat (${fiche.candidat ?? "?"}) n’est pas nommé.`);
  const horsFiche = nombresHorsFiche([sansMarqueurs(corps)], ficheDeReference(fiche.contenu));
  if (horsFiche.length) erreurs.push(`Nombre(s) absent(s) de la fiche : ${horsFiche.join(", ")}.`);
  if (corps.includes("—")) erreurs.push("Tiret cadratin (interdit).");
  if (URL_ECRITE.test(corps)) erreurs.push("Lien dans le texte (le lien part en réponse, écrit par le code).");
  const lignes = texte.split("\n").filter((l) => l.trim()).length;
  if (lignes > LIGNES_MAX_COURT) erreurs.push(`${lignes} lignes (${LIGNES_MAX_COURT} au plus).`);
  const methode = corps.match(METHODE);
  if (methode) erreurs.push(`Mention de la méthode, du pipeline ou de l’IA (« ${methode[0]} »).`);
  if (SCORE_ECRIT.test(corps)) erreurs.push("Score ou note écrits par le modèle (le score est écrit par le code).");
  const { multi, simples } = appreciationsEcrites(corps);
  if (multi.length) erreurs.push(`Appréciation « ${multi[0]} » écrite par le modèle (écrite par le code).`);
  if (PASTILLES.test(corps)) erreurs.push("Pastille écrite par le modèle (écrite par le code).");
  if (MENTION.test(corps)) erreurs.push("Compte @ écrit par le modèle : utiliser {CANDIDAT}, rempli par le code.");
  if (HASHTAG.test(corps)) erreurs.push("Hashtag (interdit).");
  const marqueur = corps.match(MARQUEUR_INTERDIT);
  if (marqueur) erreurs.push(`Marqueur ${marqueur[0]} : seul {CANDIDAT} est permis (le reste est écrit par le code).`);
  if (variante === "chiffre" && /\{(?:CANDIDAT|NOM)\}/.test(corps)) erreurs.push("Variante chiffre : le candidat est déjà nommé par la ligne écrite par le code, ne pas l’écrire dans la phrase.");

  if (longueur > LONGUEUR_AVERTISSEMENT_COURT && longueur <= LONGUEUR_MAX_COURT) avert.push({ niveau: "important", texte: `${longueur} caractères : plus de ${LONGUEUR_AVERTISSEMENT_COURT} (un tweet court vise moins).` });
  if (corps.includes("!")) avert.push({ niveau: "info", texte: "Point d’exclamation : ton à vérifier (percutant mais neutre)." });
  const majuscules = motsEnMajuscules(corps, fiche.contenu);
  if (majuscules.length) avert.push({ niveau: "info", texte: `Mot(s) en majuscules : ${majuscules.join(", ")} (sigle ? sinon, à éviter).` });
  if (simples.length) avert.push({ niveau: "info", texte: `Le mot « ${simples[0]} » est aussi une appréciation du barème : vérifier qu’il ne juge pas la mesure à la place du score.` });
  if (variante === "chiffre" && !/\d/.test(corps.split("\n")[0])) avert.push({ niveau: "info", texte: "Variante chiffre : la première ligne ne contient pas de chiffre." });

  return { valide: erreurs.length === 0, erreurs, avertissements: [...erreurs.map((t) => ({ niveau: "refus", texte: t })), ...avert], ...base };
}
