// Crédits des photos des carrousels Instagram.
//
// Plus aucun crédit sur le post (ni dans la légende, ni sur les slides) : la
// slide de fin porte seulement, en tout petit, MENTION_CREDITS. Le crédit
// complet de chaque image (auteur, licence et son lien, source, modification)
// est gardé :
//   - dans credits.txt (zip et colonne InstagramPublication.credits), écrit par
//     texteCredits() dans un format que lireCredits() sait relire ;
//   - sur la page publique /credits-photos, pour chaque carrousel publié sur
//     Instagram (publicationsCredits()), ce qui suffit aux licences qui
//     imposent une attribution (CC BY, CC BY-SA).
// Fonctions pures, testées par scripts/credits-photos.test.js.

export const URL_CREDITS = "perlimpinpin.ai/credits-photos";
export const MENTION_CREDITS = `Crédits photos : ${URL_CREDITS}`;
// Avertissement orange (non bloquant) : photo sans auteur, licence ou crédit connus.
export const SOURCE_INCONNUE = "Source de la photo inconnue";
export const MODIFICATION_PORTRAIT = "détourage, noir et blanc";
export const MODIFICATION_THEME = "teinte jaune et trame";

const VIDE = /^\s*(|à compléter|a completer|inconnue?|\?)\s*$/i;
const renseigne = (v) => !VIDE.test(String(v ?? ""));

// Licences qui imposent de créditer l'auteur : CC BY et CC BY-SA, toutes versions.
export function attributionObligatoire(licence) {
  return /^CC BY(-SA)?\b/i.test(String(licence ?? "").trim());
}

// Lien vers le texte d'une licence Creative Commons (ou null).
export function lienLicence(licence) {
  const t = String(licence ?? "").trim();
  if (/^CC0\b/i.test(t)) return "https://creativecommons.org/publicdomain/zero/1.0/deed.fr";
  const m = t.match(/^CC (BY(?:-SA|-ND|-NC|-NC-SA|-NC-ND)?)\s+(\d\.\d)\b/i);
  return m ? `https://creativecommons.org/licenses/${m[1].toLowerCase()}/${m[2]}/deed.fr` : null;
}

// Licence connue et utilisable sans enquête : licence renseignée, et l'auteur
// aussi si elle impose une attribution. Le remplissage automatique de la file
// n'utilise jamais une image de thème qui ne passe pas ce contrôle.
export function licenceConnue(image) {
  if (!image || !renseigne(image.licence)) return false;
  return !attributionObligatoire(image.licence) || renseigne(image.auteur);
}

// Crédit d'une photo de candidat (src/lib/photos-candidats.js) : Commons
// (auteur, licence, lien) ou déposée à la main (un champ `credit` libre).
export function creditPhotoCandidat(photo) {
  if (!photo) return null;
  if (photo.deposee) {
    const credit = renseigne(photo.credit) ? String(photo.credit).trim() : null;
    return { role: "Photo du candidat", credit, source: renseigne(photo.source) ? String(photo.source).trim() : null, modification: MODIFICATION_PORTRAIT, connue: Boolean(credit) };
  }
  return {
    role: "Photo du candidat",
    auteur: renseigne(photo.auteur) ? photo.auteur : null,
    licence: renseigne(photo.licence) ? photo.licence : null,
    lienLicence: photo.lienLicence ?? lienLicence(photo.licence),
    source: photo.source ?? "Wikimedia Commons",
    lien: photo.lien ?? null,
    modification: String(photo.modification ?? MODIFICATION_PORTRAIT).replace(/^photo modifiée\s*:\s*/i, ""),
    connue: licenceConnue(photo),
  };
}

// Crédit d'une image de thème (src/lib/illustrations.js).
export function creditImageTheme(illustration) {
  if (!illustration) return null;
  return {
    role: "Image de thème",
    auteur: renseigne(illustration.auteur) ? illustration.auteur : null,
    licence: renseigne(illustration.licence) ? illustration.licence : null,
    lienLicence: lienLicence(illustration.licence),
    source: illustration.source ?? null,
    lien: illustration.lien ?? null,
    modification: MODIFICATION_THEME,
    connue: licenceConnue(illustration),
  };
}

const CHAMPS = [
  ["credit", "Crédit"],
  ["auteur", "Auteur"],
  ["licence", "Licence"],
  ["lienLicence", "Texte de la licence"],
  ["source", "Source"],
  ["lien", "Lien"],
  ["modification", "Modifiée"],
];

// credits.txt : une ligne d'en-tête, puis un bloc par image.
//   Carrousel Perlimpinpin · <candidat ou thème> · <titre>
//
//   Photo du candidat
//     Auteur : …
//     Licence : CC BY-SA 4.0
//     Texte de la licence : https://creativecommons.org/…
//     Source : Wikimedia Commons
//     Lien : https://commons.wikimedia.org/wiki/File:…
//     Modifiée : détourage, noir et blanc
export function texteCredits({ entete, entrees = [] }) {
  const blocs = entrees.filter(Boolean).map((e) => {
    const lignes = CHAMPS.filter(([cle]) => e[cle]).map(([cle, libelle]) => `  ${libelle} : ${e[cle]}`);
    if (!e.connue) lignes.push(`  ${SOURCE_INCONNUE}`);
    return [e.role, ...lignes].join("\n");
  });
  return [entete, "", ...(blocs.length ? [blocs.join("\n\n")] : ["Aucune photo."])].join("\n");
}

// Relit un credits.txt écrit par texteCredits() → { entete, entrees }.
// Un ancien credits.txt (lignes « Photo : … ») donne une entrée par ligne,
// avec le texte brut dans `credit`.
export function lireCredits(texte) {
  const lignes = String(texte ?? "").replace(/\r/g, "").split("\n");
  const entete = (lignes.shift() ?? "").trim();
  const entrees = [];
  let courante = null;
  const libelles = new Map(CHAMPS.map(([cle, libelle]) => [libelle, cle]));
  for (const brute of lignes) {
    const ligne = brute.trimEnd();
    if (!ligne.trim() || /^Aucune photo/.test(ligne.trim())) continue;
    if (/^Photo\s*:/.test(ligne.trim())) {
      entrees.push({ role: "Photo", credit: ligne.trim().replace(/^Photo\s*:\s*/, ""), connue: !/à compléter/i.test(ligne) });
      courante = null;
      continue;
    }
    if (!/^\s/.test(ligne)) {
      courante = { role: ligne.trim(), connue: true };
      entrees.push(courante);
      continue;
    }
    if (!courante) continue;
    const t = ligne.trim();
    if (t === SOURCE_INCONNUE) {
      courante.connue = false;
      continue;
    }
    const i = t.indexOf(" : ");
    const cle = i > 0 ? libelles.get(t.slice(0, i)) : null;
    if (cle) courante[cle] = t.slice(i + 3).trim();
  }
  return { entete, entrees };
}

// Entrées de la page /credits-photos : une par carrousel publié sur Instagram
// (statut « publie », hors simulations), le plus récent d'abord, avec ses
// images. Les carrousels sans credits.txt enregistré (programmés avant cette
// colonne) n'ont pas d'images listées.
// publications : [{ id, titre, candidat, format, publieLe, jourParis, credits, permalink }]
export function publicationsCredits(publications) {
  return (publications ?? [])
    .map((p) => {
      const date = p.publieLe ?? p.jourParis ?? null;
      const { entrees } = lireCredits(p.credits ?? "");
      return {
        id: p.id,
        date: date ? new Date(date) : null,
        titre: p.titre ?? p.candidat ?? "Carrousel",
        candidat: p.candidat ?? null,
        format: p.format ?? null,
        permalink: p.permalink ?? null,
        images: entrees,
      };
    })
    .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
}
