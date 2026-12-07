import { AVIS_LIGNES_MAX, LARGEURS_TEXTE, STYLES } from "./mise-en-page-carrousel.js";
import { sansSurlignage } from "./recit.js";

// Budgets de longueur du carrousel détaillé, champ par champ : SEULE source
// des longueurs demandées au modèle (prompt et schéma JSON), de la relance
// ciblée et des tests. Le seul réglage à la main est le nombre de lignes
// permis par champ (LIGNES_CHAMPS) ; le budget en caractères en est CALCULÉ
// avec la mise en page réelle (src/lib/mise-en-page-carrousel.js : style,
// taille de police, largeur de la colonne) et les métriques des polices
// (src/lib/metriques-polices.js), moins MARGE_BUDGET.
//
// Les lignes permises sont choisies pour que chaque slide remplie au budget
// maximal tienne dans sa zone (vérifié par scripts/budgets-carrousel.test.js).
//
// Fonctions PURES : `mesurer(texte, taille, police, espacement)` est fourni
// par l'appelant (mesureurCarrousel côté serveur).

export const MARGE_BUDGET = 0.1; // 10 % de marge sous la place réelle
export const RELANCES_CIBLEES = 2; // relances ciblées par génération
export const RELANCES_MAX_PAR_JOUR_DEFAUT = 12; // robot Instagram
export const POINTS_MIN = 2; // une liste n'est jamais réduite sous 2 points

// Texte d'étalonnage : largeur moyenne d'un caractère d'un texte français
// courant (minuscules, majuscules, chiffres, ponctuation, espaces).
export const ECHANTILLON =
  "Le déficit des retraites atteindrait 6,8 milliards d’euros en 2030, selon le Conseil d’orientation des retraites. Sa proposition ne dit ni comment la financer, ni qui paierait la facture : une hausse de 2 % des cotisations pèserait sur les salaires nets.";

// Lignes permises par champ. `champ` : chemin de la clé dans la réponse du
// modèle (« * » : chaque élément d'une liste) ; `largeur` : clé de
// LARGEURS_TEXTE ; `prefixe` : texte ajouté par le code sur la même ligne ;
// `lignesSi3Points` : lignes permises par point quand la liste en a 3 (cartes
// « Ce qui tient » et « Ce qui coince » : 2 points de 2 lignes, ou 3 points
// d'une ligne, pour que les deux cartes tiennent sous un avis de 3 lignes).
export const LIGNES_CHAMPS = [
  { champ: "couverture.question", slide: 1, libelle: "question de couverture", style: "couverture", largeur: "couvertureLarge", lignes: 3 },
  { champ: "constat.titre", slide: 2, libelle: "titre du constat", style: "titre", largeur: "pleine", lignes: 2 },
  { champ: "constat.explication", slide: 2, libelle: "explication du constat", style: "courant", largeur: "pleine", lignes: 3 },
  { champ: "constat.chiffres.*.detail", slide: 2, libelle: "détail de chaque chiffre clé", style: "petit", largeur: "tuile", lignes: 2 },
  { champ: "constat.proposition", slide: 2, libelle: "proposition du candidat", style: "courant", largeur: "carteProposition", lignes: 2 },
  { champ: "constat.imprecisions", slide: 2, libelle: "imprécisions de la proposition", style: "secondaire", largeur: "carteProposition", lignes: 2 },
  { champ: "constat.sources", slide: 2, libelle: "sources du constat", style: "sources", largeur: "pleine", lignes: 2, prefixe: "Source : " },
  { champ: "note.titre", slide: 3, libelle: "titre d’avis de la note", style: "titreNote", largeur: "pleine", lignes: 3 },
  { champ: "note.explication", slide: 3, libelle: "explication de la note", style: "courant", largeur: "pleine", lignes: 3 },
  { champ: "court_terme.titre", slide: 4, libelle: "titre du court terme", style: "titre", largeur: "pleine", lignes: 2 },
  { champ: "court_terme.effets.*.texte", slide: 4, libelle: "texte de chaque effet à court terme", style: "courant", largeur: "carte", lignes: 3 },
  { champ: "long_terme.titre", slide: 5, libelle: "titre du long terme", style: "titre", largeur: "pleine", lignes: 2 },
  { champ: "long_terme.effets.*.texte", slide: 5, libelle: "texte de chaque effet à long terme", style: "courant", largeur: "carte", lignes: 3 },
  { champ: "ailleurs.titre", slide: 6, libelle: "titre d’ailleurs ou avant", style: "titre", largeur: "pleine", lignes: 2 },
  { champ: "ailleurs.mesures.*.fait", slide: 6, libelle: "ce qui a été fait (chaque mesure)", style: "courant", largeur: "carte", lignes: 3 },
  { champ: "ailleurs.mesures.*.resultat", slide: 6, libelle: "ce qui s’est passé (chaque mesure)", style: "courant", largeur: "carte", lignes: 2 },
  { champ: "ailleurs.sources", slide: 6, libelle: "sources d’ailleurs ou avant", style: "sources", largeur: "pleine", lignes: 2, prefixe: "Source : " },
  { champ: "avis.avis", slide: 7, libelle: "notre avis", style: "titreAvis", largeur: "pleine", lignes: AVIS_LIGNES_MAX - 1, prefixe: "Notre avis : " },
  { champ: "avis.tient.*", slide: 7, libelle: "chaque point « ce qui tient »", style: "courant", largeur: "point", lignes: 2, lignesSi3Points: 1 },
  { champ: "avis.coince.*", slide: 7, libelle: "chaque point « ce qui coince »", style: "courant", largeur: "point", lignes: 2, lignesSi3Points: 1 },
];

// Caractères moyens par ligne d'un style dans une largeur.
export function caracteresParLigne(style, largeur, mesurer) {
  const moyenne = mesurer(ECHANTILLON, style.taille, style.police, style.espacement) / ECHANTILLON.length;
  return largeur / moyenne;
}

// Budgets calculés : [{ champ, slide, libelle, lignes, max, maxSi3Points? }] ;
// max : caractères au plus, espaces compris (préfixe du code déduit).
export function budgetsCarrousel(mesurer, { config = LIGNES_CHAMPS, marge = MARGE_BUDGET } = {}) {
  return config.map((c) => {
    const style = STYLES[c.style];
    const largeur = LARGEURS_TEXTE[c.largeur];
    if (!style || !largeur) throw new Error(`Budget ${c.champ} : style ou largeur inconnus (${c.style}, ${c.largeur}).`);
    const parLigne = caracteresParLigne(style, largeur, mesurer);
    const prefixe = c.prefixe ? c.prefixe.length : 0;
    const budget = (lignes) => Math.floor(lignes * parLigne * (1 - marge)) - prefixe;
    return { champ: c.champ, slide: c.slide, libelle: c.libelle, lignes: c.lignes, max: budget(c.lignes), ...(c.lignesSi3Points ? { lignesSi3Points: c.lignesSi3Points, maxSi3Points: budget(c.lignesSi3Points) } : {}) };
  });
}

// --- Chemins des champs ----------------------------------------------------------------

const morceaux = (champ) => champ.split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p));

export function valeurChamp(objet, champ) {
  return morceaux(champ).reduce((o, cle) => (o === null || o === undefined ? undefined : o[cle]), objet);
}

// Copie de `objet` avec le champ remplacé (les autres clés partagées, pas modifiées).
export function avecChamp(objet, champ, valeur) {
  const [tete, ...reste] = morceaux(champ);
  const copie = Array.isArray(objet) ? [...objet] : { ...(objet ?? {}) };
  copie[tete] = reste.length ? avecChamp(objet?.[tete], reste.join("."), valeur) : valeur;
  return copie;
}

// Champs concrets d'un récit pour un budget à « * » : constat.chiffres.0.detail…
export function champsConcrets(recit, champ) {
  if (!champ.includes("*")) return valeurChamp(recit, champ) === undefined ? [] : [champ];
  const [avant, apres] = champ.split(".*");
  const liste = valeurChamp(recit, avant);
  if (!Array.isArray(liste)) return [];
  return liste.map((_, i) => `${avant}.${i}${apres}`).filter((c) => typeof valeurChamp(recit, c) === "string");
}

// Budget d'un champ concret (constat.chiffres.2.detail → constat.chiffres.*.detail).
export function budgetDe(budgets, champ) {
  const modele = champ.replace(/\.\d+(?=\.|$)/g, ".*");
  return budgets.find((b) => b.champ === modele) ?? null;
}

// Longueur affichée : sans les marques de gras (**) ni de surlignage (==),
// {NOM} remplacé par le nom complet du candidat (cas le plus long).
export function longueurAffichee(texte, candidatNom = "") {
  return sansSurlignage(String(texte ?? ""))
    .replace(/\*\*/g, "")
    .replace(/\{NOM\}|\{CANDIDAT\}/g, candidatNom || "{NOM}")
    .trim().length;
}

// Budget d'un champ concret dans un récit (liste de 3 points : maxSi3Points).
export function maxDuChamp(recit, budget, champ) {
  if (!budget.maxSi3Points) return budget.max;
  const liste = valeurChamp(recit, champ.replace(/\.\d+$/, ""));
  return Array.isArray(liste) && liste.length >= 3 ? budget.maxSi3Points : budget.max;
}

// Champs hors budget d'un récit : [{ champ, libelle, slide, longueur, max }].
export function champsHorsBudget(recit, budgets, candidatNom = "") {
  const hors = [];
  for (const b of budgets) {
    for (const champ of champsConcrets(recit, b.champ)) {
      const longueur = longueurAffichee(valeurChamp(recit, champ), candidatNom);
      const max = maxDuChamp(recit, b, champ);
      if (longueur > max) hors.push({ champ, libelle: b.libelle, slide: b.slide, longueur, max });
    }
  }
  return hors;
}

// --- Consigne au modèle ----------------------------------------------------------------

// Schéma JSON (JSON Schema, maxLength en caractères) des champs à budget,
// dans la forme de la réponse demandée.
export function schemaLongueurs(budgets) {
  const racine = { type: "object", properties: {} };
  for (const b of budgets) {
    let noeud = racine;
    const parties = b.champ.split(".");
    parties.forEach((partie, i) => {
      const dernier = i === parties.length - 1;
      if (partie === "*") {
        noeud.type = "array";
        noeud.items ??= dernier ? {} : { type: "object", properties: {} };
        noeud = noeud.items;
      } else {
        noeud.type ??= "object";
        noeud.properties ??= {};
        noeud.properties[partie] ??= {};
        noeud = noeud.properties[partie];
      }
      if (dernier) Object.assign(noeud, { type: "string", maxLength: b.max });
    });
    if (b.maxSi3Points) {
      const liste = valeurChamp(racine, `properties.${b.champ.replace(/\.\*$/, "").split(".").join(".properties.")}`);
      if (liste) liste.description = `2 points de ${b.max} caractères au plus, ou 3 points de ${b.maxSi3Points} caractères au plus`;
    }
  }
  return racine;
}

// Section ajoutée au message du modèle : un budget par ligne, puis le schéma.
export function consigneBudgets(budgets, candidatNom = "") {
  const nom = candidatNom ? ` Le marqueur {NOM} compte pour la longueur du nom (« ${candidatNom} » : ${candidatNom.length} caractères).` : "";
  return [
    "LONGUEURS MAXIMALES (calculées sur la mise en page réelle de chaque slide ; espaces compris, sans compter les ** et les ==). Un texte plus long ne tient pas dans sa slide : écris court du premier coup." + nom,
    ...budgets.map((b) => `- ${b.libelle} : ${b.max} caractères au plus, espaces compris${b.maxSi3Points ? ` si la liste a 2 points, ${b.maxSi3Points} au plus si elle en a 3` : ""}.`),
    "",
    "Schéma de ces longueurs (JSON Schema, maxLength) :",
    JSON.stringify(schemaLongueurs(budgets)),
  ].join("\n");
}

// Consigne de la relance ciblée : seulement les champs à raccourcir, avec
// leur longueur et leur budget ; réponse : un objet { champ: texte }.
// `cibles` : [{ champ, libelle, slide, longueur, max, texte }].
export function consigneRelanceCiblee(cibles) {
  return [
    "RELANCE CIBLÉE : TEXTES TROP LONGS.",
    "Ta réponse est acceptée, sauf ces textes, trop longs pour leur slide. Réécris SEULEMENT ces champs, sans perdre l'idée ni les chiffres, avec les mêmes règles (ton, faits de la fiche, {NOM}, gras **…** inchangé si possible) :",
    ...cibles.map((c) => `- ${c.champ} (${c.libelle}, slide ${c.slide}) : ${c.longueur} caractères, ${c.max} au plus ; réécris-le sans perdre l'idée ni les chiffres. Texte actuel : « ${c.texte} »`),
    "",
    'Réponds uniquement en JSON, un objet avec ces clés exactement et le nouveau texte en valeur : { "' + cibles.map((c) => c.champ).join('": "…", "') + '": "…" }',
  ].join("\n");
}
