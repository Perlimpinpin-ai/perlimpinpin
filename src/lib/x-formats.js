import { avertissementsReseaux, longueurX, LONGUEUR_X_MAX, MARQUEURS_PAR_TWEET, mentionneCandidat, remplirTweet, URL_SITE, valeursReseaux } from "./reseaux.js";
import { nombresHorsFiche } from "./nombres-fiche.js";

// Les quatre formats publiés automatiquement sur X (robot de
// src/lib/tweet-long-auto.js, page /test/tweets), repris de /test/reseaux/<id> :
//   - tweet_long : un seul tweet (prompt v2, controlerTweetLong) ;
//   - carte      : carte score + fil de 4 tweets (contenuComplet.reseaux.fil) ;
//   - chiffre    : image « chiffre » + 1 tweet (reseaux.chiffre.tweet) ;
//   - tient      : image ✅/❌ + 1 tweet (reseaux.tient.tweet).
// Carte, chiffre et tient : aucun appel à Claude. Les textes viennent de
// l'étape 3 ter (enregistrés AVEC leurs marqueurs) et sont remplis par le
// code (remplirTweet, valeursReseaux : même fonction que /test/reseaux/<id>) :
// score, pastille, appréciation, @ du candidat et lien ne sont jamais écrits
// par le modèle. Fonctions PURES, testées par scripts/x-quatre-formats.test.js.

export const FORMATS_X = ["tweet_long", "carte", "chiffre", "tient"];
// Cinquième format (branche x-tweets-courts, src/lib/x-court.js) : à part
// des quatre autres (créneaux, réserve, tirage et réglages propres). Il
// n'entre ni dans FORMATS_X ni dans le tirage des formats.
export const FORMAT_COURT = "court";
export const TOUS_FORMATS_X = [...FORMATS_X, FORMAT_COURT];
export const LIBELLES_FORMATS = { tweet_long: "Tweet long", carte: "Carte", chiffre: "Chiffre", tient: "Tient / tient pas", court: "Court" };
export const POIDS_DEFAUT = { tweet_long: 25, carte: 25, chiffre: 25, tient: 25 };
export const IMAGES_DEFAUT = { tweet_long: false, carte: true, chiffre: true, tient: true };
// Format de l'image /api/carte/<id>?format=… de chaque format (tweet long :
// la carte score, si la case « avec image » est cochée).
const IMAGE_DU_FORMAT = { tweet_long: "score", carte: "score", chiffre: "chiffre", tient: "tient" };
// Clés des tweets dans contenuComplet.reseaux (MARQUEURS_PAR_TWEET de reseaux.js).
const CLES_DU_FORMAT = { carte: ["fil.0", "fil.1", "fil.2", "fil.3"], chiffre: ["chiffre.tweet"], tient: ["tient.tweet"] };
const PREFIXE_AVERTISSEMENTS = { carte: "fil.", chiffre: "chiffre.", tient: "tient." };

export const estFormat = (f) => TOUS_FORMATS_X.includes(f);
export const estCourt = (p) => p?.format === FORMAT_COURT;
export const libelleFormat = (f) => LIBELLES_FORMATS[f] ?? LIBELLES_FORMATS.tweet_long;
export const urlImageFormat = (format, ficheId) => `${URL_SITE}/api/carte/${ficheId}?format=${IMAGE_DU_FORMAT[format] ?? "score"}`;

// Poids lus en base (Json) → { format: entier 0-100 }, défaut si illisible.
export function normaliserPoids(poids) {
  const p = poids && typeof poids === "object" ? poids : {};
  return Object.fromEntries(FORMATS_X.map((f) => {
    const n = Number(p[f]);
    return [f, Number.isFinite(n) && n >= 0 ? Math.min(100, Math.round(n)) : POIDS_DEFAUT[f]];
  }));
}

export function normaliserImages(images) {
  const i = images && typeof images === "object" ? images : {};
  return Object.fromEntries(FORMATS_X.map((f) => [f, typeof i[f] === "boolean" ? i[f] : IMAGES_DEFAUT[f]]));
}

// Image jointe à la publication : celle du format si sa case est cochée, sinon aucune.
export function imagePublication(format, ficheId, images) {
  return normaliserImages(images)[format] && ficheId ? urlImageFormat(format, ficheId) : null;
}

// Tirage pondéré d'un format. `eviter` : format de la dernière proposition,
// écarté tant qu'un autre format est possible ; `exclus` : formats sans
// fiche disponible pendant ce passage. → format | null
export function tirerFormat({ poids, eviter = null, exclus = new Set(), aleatoire = Math.random }) {
  const p = normaliserPoids(poids);
  let possibles = FORMATS_X.filter((f) => p[f] > 0 && !exclus.has(f));
  if (possibles.length > 1 && eviter) possibles = possibles.filter((f) => f !== eviter);
  if (!possibles.length) return null;
  const total = possibles.reduce((s, f) => s + p[f], 0);
  let tirage = aleatoire() * total;
  for (const f of possibles) {
    tirage -= p[f];
    if (tirage < 0) return f;
  }
  return possibles.at(-1);
}

// ─── Textes des formats carte, chiffre, tient ────────────────────────────────

// Tweets du format, AVEC marqueurs (contenuComplet.reseaux) ; null si la fiche
// n'a pas ce contenu (anciennes fiches sans étape 3 ter).
export function gabaritsReseaux(contenu, format) {
  const r = contenu?.reseaux;
  if (!r) return null;
  if (format === "carte") return Array.isArray(r.fil) && r.fil.length === 4 && r.fil.every((t) => typeof t === "string" && t.trim()) ? [...r.fil] : null;
  if (format === "chiffre") return typeof r.chiffre?.tweet === "string" && r.chiffre.tweet.trim() ? [r.chiffre.tweet] : null;
  if (format === "tient") return typeof r.tient?.tweet === "string" && r.tient.tweet.trim() ? [r.tient.tweet] : null;
  return null;
}

export const aContenuPour = (contenu, format) => format === "tweet_long" || Boolean(gabaritsReseaux(contenu, format));

export function valeursFiche(fiche) {
  return valeursReseaux({ candidatNom: fiche.candidat, score: fiche.score, propositionId: fiche.ficheId, slug: fiche.slug ?? null });
}

// Fiche finale de référence pour les nombres : le contenu sans les textes réseaux.
function ficheDeReference(contenu) {
  return Object.fromEntries(Object.entries(contenu ?? {}).filter(([cle]) => !cle.startsWith("reseaux")));
}

// Même nettoyage que validateReseaux (scripts/lib/scoring.js) : marqueurs,
// « {SCORE}/100 » et numérotation « 2/ » du fil ne sont pas des nombres à vérifier.
const sansMarqueurs = (t) => String(t ?? "").replace(/\{SCORE\}\s*\/\s*100/g, " ").replace(/\{[A-Z]+\}/g, " ").replace(/^\s*\d\/\s/, "");

// Contrôles d'un format carte, chiffre ou tient (gabarits : tweets avec marqueurs).
// Refus : tweet vide, tiret cadratin, nombre absent de la fiche, candidat non
// nommé dans le premier tweet (celui qui porte son compte X ; dans les tweets
// 2 à 4 du fil, un avertissement comme sur /test/reseaux), marqueur
// obligatoire retiré (score, pastille, appréciation ou lien : parties fixes
// écrites par le code). Le reste (contrôles de /test/reseaux,
// avertissementsReseaux) : avertissements, « important » pour un tweet trop long.
// → { valide, erreurs, avertissements: [{ niveau, texte }], gabarits, textes }
export function controlerFormatReseaux(gabaritsBruts, fiche, format) {
  const cles = CLES_DU_FORMAT[format];
  const gabarits = (Array.isArray(gabaritsBruts) ? gabaritsBruts : [gabaritsBruts]).map((t) => String(t ?? "").replace(/\r\n/g, "\n").trim());
  const erreurs = [];
  if (!cles || gabarits.length !== cles.length) return { valide: false, erreurs: [`Format ${format} : ${cles?.length ?? "?"} tweet(s) attendu(s).`], avertissements: [], gabarits, textes: [] };
  const numero = (i) => (cles.length > 1 ? `Tweet ${i + 1}` : "Tweet");
  gabarits.forEach((t, i) => {
    if (!t) erreurs.push(`${numero(i)} : vide.`);
    if (t.includes("—")) erreurs.push(`${numero(i)} : tiret cadratin (interdit).`);
    if (t && i === 0 && !mentionneCandidat(t, fiche.candidat)) erreurs.push(`${numero(i)} : le candidat n’est pas nommé.`);
    for (const m of MARQUEURS_PAR_TWEET[cles[i]].filter((x) => x !== "NOM" && x !== "CANDIDAT")) {
      if (!t.includes(`{${m}}`)) erreurs.push(`${numero(i)} : le marqueur {${m}} a été retiré (partie écrite par le code).`);
    }
  });
  for (const n of nombresHorsFiche(gabarits.map(sansMarqueurs), ficheDeReference(fiche.contenu))) erreurs.push(`Le nombre « ${n} » n’apparaît pas dans la fiche.`);

  const valeurs = valeursFiche(fiche);
  const textes = gabarits.map((t) => remplirTweet(t, valeurs));
  // Avertissements de /test/reseaux, sur une copie des textes réseaux où les
  // tweets de ce format sont remplacés par les gabarits (éventuellement modifiés).
  const reseaux = structuredClone(fiche.contenu?.reseaux ?? {});
  if (format === "carte") reseaux.fil = gabarits;
  if (format === "chiffre") reseaux.chiffre = { ...reseaux.chiffre, tweet: gabarits[0] };
  if (format === "tient") reseaux.tient = { ...reseaux.tient, tweet: gabarits[0] };
  const doublon = (a) => /Le marqueur \{/.test(a.message) || (a.cle === cles[0] && /n'est pas nommé/.test(a.message));
  const avertissements = avertissementsReseaux(reseaux, { valeurs })
    .filter((a) => a.cle.startsWith(PREFIXE_AVERTISSEMENTS[format]) && !doublon(a))
    .map((a) => ({ niveau: a.fort ? "important" : "info", texte: `${a.cle} : ${a.message}` }));
  // Les clés des autres formats ne sont pas reprises ; la longueur est
  // recontrôlée ici pour chaque tweet (aussi pour le fil modifié).
  textes.forEach((t, i) => {
    const l = longueurX(t);
    if (l > LONGUEUR_X_MAX && !avertissements.some((a) => a.texte.startsWith(`${cles[i]} :`) && a.niveau === "important")) avertissements.push({ niveau: "important", texte: `${cles[i]} : ${l} caractères comptés par X (${LONGUEUR_X_MAX} au plus).` });
  });
  return { valide: erreurs.length === 0, erreurs, avertissements: [...erreurs.map((texte) => ({ niveau: "refus", texte })), ...avertissements], gabarits, textes };
}

// ─── Règles de publication ───────────────────────────────────────────────────

export const JOURS_ENTRE_FICHE = 3;

// Écart en jours de calendrier entre deux "AAAA-MM-JJ".
export function joursEntre(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / (24 * 3600 * 1000));
}

// Le post `p` respecte-t-il les règles pour un créneau du jour `jour` ?
//   - candidat différent de celui de la dernière publication ;
//   - fiche non publiée sur X depuis moins de 3 jours (jours de Paris) ;
// `joursFiche` : Map ficheId → dernier jour de publication "AAAA-MM-JJ".
// `joursEntreFiche` : délai réglable (TweetLongReglages.joursEntreFiche),
// 3 jours par défaut ; vaut pour tous les formats.
export function respecteRegles(p, { dernierCandidat = null, dernierFicheId = null, joursFiche = new Map(), jour, joursEntreFiche = JOURS_ENTRE_FICHE }) {
  if (dernierCandidat && p.candidat && p.candidat === dernierCandidat) return false;
  if (dernierFicheId && p.ficheId === dernierFicheId) return false;
  const d = joursFiche.get(p.ficheId);
  return !(d && jour && joursEntre(d, jour) < joursEntreFiche);
}

// Post à publier dans la file validée (ordre de la file) : le premier qui
// respecte les règles ; à défaut le premier de la file, avec un avertissement.
// → { publication, avertissement } | { publication: null }
export function choisirDansLaFile(file, contexte) {
  if (!file.length) return { publication: null };
  const ok = file.find((p) => respecteRegles(p, contexte));
  if (ok) return { publication: ok, avertissement: null };
  const premier = file[0];
  const raisons = [];
  if (contexte.dernierCandidat && premier.candidat === contexte.dernierCandidat) raisons.push(`même candidat que la publication précédente (${premier.candidat})`);
  const d = contexte.joursFiche?.get(premier.ficheId);
  if (d && contexte.jour && joursEntre(d, contexte.jour) < (contexte.joursEntreFiche ?? JOURS_ENTRE_FICHE)) raisons.push(`fiche déjà publiée sur X le ${d}`);
  if (contexte.dernierFicheId && premier.ficheId === contexte.dernierFicheId && !raisons.length) raisons.push("même fiche que la publication précédente");
  return { publication: premier, avertissement: `Aucun post de la file ne respectait les règles : le premier est parti quand même (${raisons.join(" ; ") || "règles non tenues"}).` };
}

// Ordre de publication prévu de la file sur les créneaux à venir (même choix
// que le robot, appliqué créneau après créneau).
// creneaux : [{ jour, creneau }] ; → [{ publication, prevu, avertissement }]
export function ordreDePublication(file, creneaux, { dernierCandidat = null, dernierFicheId = null, joursFiche = new Map(), joursEntreFiche = JOURS_ENTRE_FICHE } = {}) {
  const reste = [...file];
  const jours = new Map(joursFiche);
  let candidat = dernierCandidat;
  let ficheId = dernierFicheId;
  const resultat = [];
  for (const prevu of creneaux) {
    if (!reste.length) break;
    const { publication, avertissement } = choisirDansLaFile(reste, { dernierCandidat: candidat, dernierFicheId: ficheId, joursFiche: jours, jour: prevu.jour, joursEntreFiche });
    reste.splice(reste.indexOf(publication), 1);
    resultat.push({ publication, prevu, avertissement });
    candidat = publication.candidat ?? null;
    ficheId = publication.ficheId ?? null;
    if (publication.ficheId) jours.set(publication.ficheId, prevu.jour);
  }
  return resultat;
}

// Ordre prévu sur deux files : les quatre formats sur leurs créneaux, les
// tweets courts sur les leurs. `creneaux` : [{ jour, creneau, court }] dans
// l'ordre chronologique ; chaque créneau prend dans SA file (premier post
// qui respecte les règles), avec un contexte (dernier candidat, dernière
// publication de chaque fiche) commun aux deux files.
// → [{ publication, prevu, avertissement }]
export function ordreDePublicationMixte({ normaux, courts }, creneaux, { dernierCandidat = null, dernierFicheId = null, joursFiche = new Map(), joursEntreFiche = JOURS_ENTRE_FICHE } = {}) {
  const restes = { normal: [...normaux], court: [...courts] };
  const jours = new Map(joursFiche);
  let candidat = dernierCandidat;
  let ficheId = dernierFicheId;
  const resultat = [];
  for (const prevu of creneaux) {
    if (!restes.normal.length && !restes.court.length) break;
    const reste = restes[prevu.court ? "court" : "normal"];
    if (!reste.length) continue;
    const { publication, avertissement } = choisirDansLaFile(reste, { dernierCandidat: candidat, dernierFicheId: ficheId, joursFiche: jours, jour: prevu.jour, joursEntreFiche });
    reste.splice(reste.indexOf(publication), 1);
    resultat.push({ publication, prevu: { jour: prevu.jour, creneau: prevu.creneau }, avertissement });
    candidat = publication.candidat ?? null;
    ficheId = publication.ficheId ?? null;
    if (publication.ficheId) jours.set(publication.ficheId, prevu.jour);
  }
  return resultat;
}
