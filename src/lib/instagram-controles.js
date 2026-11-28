// Contrôles bloquants avant de programmer un carrousel sur Instagram
// (bouton « Programmer sur Instagram » de /test/reseaux, revérifiés côté
// serveur par src/lib/instagram-programmation.js). Limites de l'API
// « Instagram API with Instagram Login » pour un carrousel.
// Fonctions pures, sans dépendance serveur : importables dans le navigateur.
// Testées par scripts/instagram.test.js.

export const SLIDES_MIN = 2;
export const SLIDES_MAX = 10;
export const LEGENDE_MAX_IG = 2200;
export const HASHTAGS_MAX_IG = 30;
export const MENTIONS_MAX_IG = 20;
export const OCTETS_MAX_JPEG = 8 * 1024 * 1024;
export const LARGEUR_IG = 1080;
export const HAUTEUR_IG = 1350;

// Formats programmables (colonne InstagramPublication.format).
export const FORMATS_IG = ["une mesure", "programme", "thématique"];

export const compterHashtags = (texte) => (String(texte ?? "").match(/(^|[^\p{L}\p{N}_&])#[\p{L}\p{N}_]+/gu) ?? []).length;
export const compterMentions = (texte) => (String(texte ?? "").match(/(^|[^\p{L}\p{N}_.@])@[\p{L}\p{N}_.]+/gu) ?? []).length;

// Erreurs de la légende (tableau vide si elle passe).
export function controlerLegende(legende) {
  const texte = String(legende ?? "");
  const erreurs = [];
  // Instagram compte en caractères (points de code).
  const longueur = Array.from(texte).length;
  if (!texte.trim()) erreurs.push("Légende vide.");
  if (longueur > LEGENDE_MAX_IG) erreurs.push(`Légende de ${longueur} caractères : ${LEGENDE_MAX_IG} au plus.`);
  const hashtags = compterHashtags(texte);
  if (hashtags > HASHTAGS_MAX_IG) erreurs.push(`${hashtags} hashtags : ${HASHTAGS_MAX_IG} au plus.`);
  const mentions = compterMentions(texte);
  if (mentions > MENTIONS_MAX_IG) erreurs.push(`${mentions} mentions @ : ${MENTIONS_MAX_IG} au plus.`);
  return erreurs;
}

export function controlerNombreSlides(nombre) {
  if (nombre < SLIDES_MIN) return [`${nombre} slide${nombre > 1 ? "s" : ""} : ${SLIDES_MIN} au moins pour un carrousel.`];
  if (nombre > SLIDES_MAX) return [`${nombre} slides : ${SLIDES_MAX} au plus (limite de l’API Instagram).`];
  return [];
}

// L'API recadre toutes les slides selon la première : elles doivent toutes
// avoir le même rapport largeur / hauteur (à 1 % près).
export function controlerFormats(dimensions) {
  if (!dimensions.length) return [];
  const [premiere] = dimensions;
  const rapport = premiere.largeur / premiere.hauteur;
  const differentes = dimensions
    .map((d, i) => ({ n: i + 1, ecart: Math.abs(d.largeur / d.hauteur - rapport) / rapport }))
    .filter((d) => d.ecart > 0.01)
    .map((d) => d.n);
  return differentes.length ? [`Slide${differentes.length > 1 ? "s" : ""} ${differentes.join(", ")} : format différent de la première (${premiere.largeur}×${premiere.hauteur}).`] : [];
}

// Toutes les erreurs bloquantes d'une programmation.
export function controlerProgrammation({ legende, dimensions }) {
  return [...controlerNombreSlides(dimensions.length), ...controlerFormats(dimensions), ...controlerLegende(legende)];
}

// Raison qui grise le bouton « Programmer sur Instagram », ou null.
// `blocage` : exactement la même alerte que celle qui bloque « Tout
// télécharger (.zip) » (crédit photo manquant, texte trop long sur une
// slide…), calculée côté serveur et passée telle quelle à CarrouselPartage :
// on la reprend, on ne refait pas ces contrôles. S'y ajoutent les limites
// propres à Instagram connues avant l'envoi (nombre de slides, légende).
export function blocageProgrammation({ blocage = null, legende = "", nombreSlides = 0 }) {
  if (blocage) return blocage;
  const erreurs = [...controlerNombreSlides(nombreSlides), ...controlerLegende(legende)];
  return erreurs.length ? erreurs.join(" ") : null;
}
