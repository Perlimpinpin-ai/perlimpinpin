import { getScoreBadge } from "./score.js";
import { empreinte, slugCandidat } from "./carte.js";
import { criteresPrincipaux } from "./criteresScore.js";
import { getThemeBySlug, resolveTheme } from "./themes.js";
import { remplirTweet, valeursReseaux } from "./reseaux.js";
import { hashtagsLegende, illustrationCouverture, LEGENDE_MAX, scoreAffiche, sourcesPrincipales, sujetCourt, texteRepris } from "./carrousel.js";
import { handleInstagramVerifie } from "./handles-instagram.js";
import { controlerRecit, formatAncien, SOUS_TITRE_COUVERTURE } from "./recit.js";
import { fichePourRecit } from "./recit-generation.js";
import { couleurCarrousel } from "./couleurs-carrousel.js";
import { controleRegistre } from "./charte-rs.js";
import { listeVerifications } from "./verifications-charte.js";
import { nomDeFamille } from "./ecriture-charte.js";
import { illustrationsProposees } from "./illustrations.js";
import { limiterMotsGras } from "./texte-gras.js";
import { choisirPhoto, fichierPhoto, PHOTOS_CANDIDATS, PHOTOS_MIN, photosDuCandidat } from "./photos-candidats.js";
import { creditImageTheme, creditPhotoCandidat, MENTION_CREDITS, SOURCE_INCONNUE, texteCredits } from "./credits-photos.js";

// Carrousel détaillé en 8 slides (7 sans mesure comparable), sa légende, ses
// crédits et le tweet long, assemblés à partir de contenuComplet.reseaux_recit
// (écrit par Claude, voir src/lib/recit-generation.js) et de la fiche, selon
// docs/prompt-carrousel.md (qui fait foi). Écrits par le code : le sous-titre
// de la couverture, la note, le verdict, les sous-notes, la slide de fin, la
// couleur du candidat, les crédits photo, les hashtags et la mention @.
// Fonctions PURES, testées par scripts/recit.test.js et
// scripts/carrousel-detaille.test.js.

export const TYPES_SLIDES_RECIT = {
  couverture: { fichier: "couverture", libelle: "Couverture" },
  constat: { fichier: "constat-et-proposition", libelle: "Le constat, puis la proposition" },
  noteRecit: { fichier: "la-note", libelle: "La note" },
  effetsCourt: { fichier: "court-terme", libelle: "Court terme" },
  effetsLong: { fichier: "long-terme", libelle: "Long terme" },
  ailleurs: { fichier: "ailleurs-ou-avant", libelle: "Ailleurs ou avant" },
  avis: { fichier: "notre-avis", libelle: "Notre avis" },
  fin: { fichier: "fin", libelle: "Fin" },
};

export const HASHTAGS_MIN = 3;
export const HASHTAGS_MAX_RECIT = 5;

// Hashtags d'une légende (mots commençant par #).
export function hashtagsDe(legende) {
  return String(legende ?? "").match(/(^|\s)#[\p{L}\p{N}_]+/gu)?.map((h) => h.trim()) ?? [];
}

// Avertissement si le nombre de hashtags sort de 3 à 5, sinon null.
export function controleHashtags(legende) {
  const nombre = hashtagsDe(legende).length;
  return nombre < HASHTAGS_MIN || nombre > HASHTAGS_MAX_RECIT ? `${nombre} hashtag(s) dans la légende (${HASHTAGS_MIN} à ${HASHTAGS_MAX_RECIT} attendus).` : null;
}

// Légende Instagram (section 5 du prompt) : 3 courts paragraphes, l'appel à
// lire et améliorer l'analyse, la mention @ si le compte est vérifié, 3 à 5
// hashtags. Aucun crédit photo (page /credits-photos, src/lib/credits-photos.js).
export function legendeRecit({ legende, candidatNom, theme, mention }) {
  const nom = (t) => remplirTweet(t, { NOM: candidatNom, CANDIDAT: candidatNom });
  return [
    nom(legende.question),
    nom(legende.avis),
    nom(legende.effet),
    "Lisez l’analyse complète et aidez-nous à l’améliorer sur notre site : lien en bio.",
    mention ? `La proposition de ${mention}.` : null,
    hashtagsLegende({ candidatNom, theme }).join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");
}

// Crédits photo : seulement dans credits.txt (et la base, puis la page
// /credits-photos). Rien sur le post : la slide de fin porte MENTION_CREDITS.
// `photo` : photo du candidat (src/lib/photos-candidats.js) ou null.
// → { entrees, inconnues } (inconnues : rôles des images sans source connue).
export function creditsPhotos({ illustration, photo }) {
  const entrees = [creditPhotoCandidat(photo), creditImageTheme(illustration)].filter(Boolean);
  return { entrees, inconnues: entrees.filter((e) => !e.connue).map((e) => e.role) };
}

// Nom du candidat sur la couverture (charte RS, page 4) : seulement le nom de
// famille (« Riner veut-il… », « Villepin », « Le Pen »), qui ne se coupe pas
// d'une ligne à l'autre.
export function nomInsecable(candidatNom) {
  return nomDeFamille(candidatNom).replace(/\s+/g, " ");
}

// Nom de l'archive : carrousel-<slug du candidat>-<thème>.zip.
export function nomArchiveRecit({ candidatNom, photoUrl, theme }) {
  const slugTheme = resolveTheme(theme) ?? "sans-theme";
  return `carrousel-${slugCandidat({ nom: candidatNom, photoUrl })}-${slugTheme}.zip`;
}

// `donnees` : comme controlerCarrousel (src/lib/carrousel.js), plus
// `precedent` (true : la version précédente, gardée sous
// reseaux_recit.precedent, pour comparer) et `photoDemandee` (numéro de la
// photo du candidat, bouton « Changer de photo »). Renvoie null si la fiche n'a pas encore de
// carrousel détaillé (ou pas de version précédente) ; sinon
// { slides, legende, credits, tweet, avertissements, version, couleur, sujet,
//   illustration, photo, photos, blocageArchive, controles } (avertissements : { cle, message, fort? } ;
// controles : ce que la check-list « À relire » coche d'elle-même).
export function carrouselRecit(donnees) {
  const { propositionId, analyseId, candidatNom, photoUrl, score, contenu, theme, precedent = false } = donnees;
  const stocke = precedent ? contenu?.reseaux_recit?.precedent : contenu?.reseaux_recit;
  if (!stocke) return null;
  const avertissements = [];
  const titre = texteRepris(donnees.titre, "titre de la mesure", avertissements);
  const sujet = titre.length <= 32 ? titre : sujetCourt(titre);
  const vide = (raison) => ({ slides: [], legende: "", credits: "", tweet: "", avertissements, version: `${analyseId}-vide`, couleur: null, sujet, illustration: null, controles: { ...raison } });

  if (formatAncien(stocke)) {
    avertissements.push({ cle: "carrousel détaillé", fort: true, message: "Carrousel généré avec l’ancien format (v5) : cliquez sur « Générer à nouveau » pour passer au nouveau prompt (constat puis proposition, notre avis)." });
    return vide({});
  }

  // Relecture du récit enregistré face à la fiche actuelle : ce qui serait
  // refusé à la génération devient un avertissement fort.
  const valeurs = valeursReseaux({ candidatNom, score, propositionId });
  const controle = controlerRecit(stocke, { ficheFinale: fichePourRecit(contenu), candidatNom, valeurs, score });
  for (const erreur of controle.erreurs) avertissements.push({ cle: "carrousel détaillé", fort: true, message: erreur });
  for (const message of controle.avertissements) avertissements.push({ cle: "carrousel détaillé", message });
  const recit = controle.recit;
  if (!recit) return vide({});

  const nom = (t) => remplirTweet(t, { NOM: candidatNom, CANDIDAT: candidatNom });

  // Couleur du candidat : registre de la charte RS (src/lib/charte-rs.js).
  // Candidat absent du registre : pas de carrousel (proposition de couleurs).
  const couleurChoisie = couleurCarrousel(candidatNom, donnees.couleursCarrousel ? { table: donnees.couleursCarrousel } : {});
  if (!couleurChoisie) {
    avertissements.push({ cle: "couleur", fort: true, message: controleRegistre(candidatNom, donnees.couleursCarrousel ?? undefined) });
    return vide({});
  }
  const couleur = couleurChoisie;

  // Image de thème : celle retenue à la génération de cette version, sinon tirage.
  const illustration = illustrationCouverture(
    { theme, contenu: { reseaux_recit: { illustration: stocke.illustration, illustration_mots_cles: recit.illustration_mots_cles, illustration_sujet: recit.illustration_sujet } }, propositionId, demandee: donnees.illustrationDemandee ?? null, liste: donnees.illustrations },
    avertissements,
  );
  // Photo du candidat (toutes les photos préparées non écartées, lues sur le
  // disque au rendu par src/lib/photos-candidats-serveur.js, et Commons) :
  // celle demandée, sinon celle retenue à la génération ou par « Changer de
  // photo » (reseaux_recit.photo), sinon un tirage stable pour cette
  // version ; aucune photo : silhouette grise.
  const slug = slugCandidat({ nom: candidatNom, photoUrl });
  const listePhotos = donnees.photos ?? PHOTOS_CANDIDATS;
  const photosCandidat = photosDuCandidat(slug, listePhotos);
  const photo = choisirPhoto({ slug, demandee: donnees.photoDemandee ?? null, retenue: stocke.photo ?? null, graine: `${propositionId}-${stocke.genereLe ?? ""}`, liste: listePhotos });
  if (photosCandidat.length === 0) {
    avertissements.push({ cle: "photo", fort: true, message: `Aucune photo préparée (non écartée) de ${candidatNom} : silhouette grise sur la couverture. Déposez des photos dans photos-sources/ et lancez scripts/preparer-photos-candidats.py.` });
  } else if (photosCandidat.length < PHOTOS_MIN) {
    avertissements.push({ cle: "photo", message: `Seulement ${photosCandidat.length} photo(s) de ${candidatNom} (${PHOTOS_MIN} au moins) : la couverture changera peu d’un carrousel à l’autre.` });
  }
  // Source inconnue (photo déposée « à compléter », auteur ou licence absents) :
  // avertissement orange, jamais bloquant (aucun crédit sur le post).
  const credits = creditsPhotos({ illustration, photo });
  for (const role of credits.inconnues) {
    const quoi = role === "Photo du candidat" && photo ? `photo n° ${photo.n} de ${candidatNom}${photo.origine ? `, ${photo.origine}` : ""} : à compléter sur /test/photos-candidats` : `image de thème ${illustration?.fichier ?? ""}`.trim();
    avertissements.push({ cle: "crédits", message: `${SOURCE_INCONNUE} (${quoi}).` });
  }
  const blocageArchive = null;

  // Critères : nom, barre et sous-note, tous écrits par le code
  // (notation_detaillee) ; plus de phrase d'explication sous chaque critère.
  const notation = contenu?.notation_detaillee;
  const criteres = notation ? criteresPrincipaux(notation).map((critere) => ({ label: critere.label, note: critere.note, max: critere.max })) : [];
  if (!notation) avertissements.push({ cle: "slide « La note »", message: "Pas de notation détaillée dans la fiche : sous-notes des critères absentes." });

  const effets = (liste) => liste.map((e) => ({ ...e, acteur: nom(e.acteur), texte: nom(e.texte) }));
  // 3 mots en gras au plus par slide (tous ses textes ensemble, dans l'ordre de lecture).
  const [constatTitre, constatExplication, constatProposition, constatImprecisions] = limiterMotsGras([recit.constat.titre, recit.constat.explication, recit.constat.proposition, recit.constat.imprecisions ?? ""].map(nom));
  const [noteTitre, noteExplication] = limiterMotsGras([recit.note.titre, recit.note.explication].map(nom));
  const effetsLimites = (partie) => {
    const textes = limiterMotsGras([recit[partie].titre, ...recit[partie].effets.map((e) => e.texte)].map(nom));
    return { titre: textes[0], effets: effets(recit[partie].effets).map((e, i) => ({ ...e, texte: textes[i + 1] })) };
  };
  const court = effetsLimites("court_terme");
  const long = effetsLimites("long_terme");
  const ailleursLimite = recit.ailleurs
    ? (() => {
        const mesures = recit.ailleurs.mesures;
        const textes = limiterMotsGras([recit.ailleurs.titre, ...mesures.flatMap((m) => [m.fait, m.resultat ?? ""])].map(nom));
        return { titre: textes[0], mesures: mesures.map((m, i) => ({ ...m, fait: textes[1 + 2 * i], resultat: textes[2 + 2 * i] })) };
      })()
    : null;
  const tientCoince = [...recit.avis.tient.slice(0, 3), ...recit.avis.coince.slice(0, 3)];
  const [avisTexte, ...pointsAvis] = limiterMotsGras([recit.avis.avis, ...tientCoince].map(nom));
  const nbTient = Math.min(3, recit.avis.tient.length);
  const brutes = [
    { type: "couverture", photo: photo ? { n: photo.n, fichier: fichierPhoto(photo, "mesure") } : null, theme: resolveTheme(theme), question: remplirTweet(recit.couverture.question, { NOM: nomInsecable(candidatNom), CANDIDAT: nomInsecable(candidatNom) }), sousTitre: SOUS_TITRE_COUVERTURE, illustration },
    {
      type: "constat",
      titre: constatTitre,
      explication: constatExplication,
      chiffres: recit.constat.chiffres,
      proposition: constatProposition,
      imprecisions: constatImprecisions,
      sources: recit.constat.sources,
      theme: resolveTheme(theme),
    },
    { type: "noteRecit", score: Number(score), scoreAffiche: scoreAffiche(score), palier: getScoreBadge(Number(score)).label, titre: noteTitre, explication: noteExplication, criteres },
    { type: "effetsCourt", onglet: "court", ...court },
    { type: "effetsLong", onglet: "long", ...long },
    ailleursLimite ? { type: "ailleurs", ...ailleursLimite, sources: recit.ailleurs.sources } : null,
    { type: "avis", avis: avisTexte, tient: pointsAvis.slice(0, nbTient), coince: pointsAvis.slice(nbTient) },
    { type: "fin", sources: sourcesPrincipales(contenu), credits: [MENTION_CREDITS] },
  ].filter(Boolean);
  if (!recit.ailleurs) {
    avertissements.push({ cle: "slide « Ailleurs ou avant »", message: `Slide sautée : la fiche ne cite aucune mesure comparable. Le carrousel passe à ${brutes.length} slides.` });
  }

  const total = brutes.length;
  const slides = brutes.map((slide, index) => {
    const numero = index + 1;
    const { fichier, libelle } = TYPES_SLIDES_RECIT[slide.type];
    // Police réduite par champ (ajustement de dernier recours, src/lib/ajustement-carrousel.js).
    const echelles = stocke.ajustements?.echelles;
    return { ...slide, numero, total, fichier: `${String(numero).padStart(2, "0")}-${fichier}.png`, libelle, ...(echelles && Object.keys(echelles).length ? { echelles } : {}) };
  });

  // Légende (section 5) et contrôle des hashtags.
  const mention = handleInstagramVerifie(candidatNom, donnees.handlesInstagram);
  if (!mention) avertissements.push({ cle: "légende", message: `Pas de compte Instagram vérifié pour ${candidatNom} (src/lib/handles-instagram.js, verifie: true) : pas de mention @.` });
  const legende = legendeRecit({ legende: recit.legende, candidatNom, theme, mention });
  const alerteHashtags = controleHashtags(legende);
  if (alerteHashtags) avertissements.push({ cle: "légende", message: alerteHashtags });
  if (legende.length > LEGENDE_MAX) avertissements.push({ cle: "légende", fort: true, message: `${legende.length} caractères (${LEGENDE_MAX} au plus sur Instagram) : à raccourcir avant de publier.` });
  const creditsTexte = texteCredits({ entete: `Carrousel Perlimpinpin · ${candidatNom} · ${titre}`, entrees: credits.entrees });

  // Ce que la check-list « À relire avant de publier » vérifie d'elle-même.
  const erreurSur = (motif) => controle.erreurs.some((e) => motif.test(e));
  const sommeCriteres = criteres.reduce((t, c) => t + (Number(c.note) || 0), 0);
  const controles = {
    constatAvantProposition: !erreurSur(/^slide 2 \((titre|explication|proposition)\) : (la proposition|le nom)/),
    chiffresSources: !erreurSur(/^Nombre\(s\) absent/) && Boolean(recit.constat.sources) && (!recit.ailleurs || Boolean(recit.ailleurs.sources)),
    sommeSousNotes: criteres.length > 0 && Math.round(sommeCriteres) === Math.round(Number(score)),
    noteHorsCouverture: !erreurSur(/^couverture : la note/),
    nomFamilleCouverture: !erreurSur(/^couverture : prénom/),
    titresInformatifs: !erreurSur(/intertitre de rubrique/),
    insecables: true, // appliqués par le code avant le rendu (src/lib/ecriture-charte.js)
    couleurRegistre: true,
    creditsPresents: credits.inconnues.length === 0,
    creditPhotoACompleter: credits.inconnues.length > 0,
    sansResteMaquette: !erreurSur(/reste de maquette/),
    finConforme: true, // fin écrite par le code (TEXTES_FIN, formules fixes)
  };
  if (criteres.length && !controles.sommeSousNotes) avertissements.push({ cle: "slide « La note »", fort: true, message: `La somme des sous-notes (${sommeCriteres}) n’égale pas la note (${score}).` });

  const tweet = remplirTweet(recit.tweet_assemble, valeurs);
  const version = `${analyseId}-${precedent ? "p" : "r"}-${empreinte(JSON.stringify([candidatNom, slugCandidat({ nom: candidatNom, photoUrl }), couleur, sujet, slides]))}`;
  return { slides, legende, credits: creditsTexte, tweet, avertissements, version, couleur, couleurAttribuee: Boolean(couleurChoisie), sujet, illustration, photo, photos: photosCandidat.map((p) => p.n), blocageArchive, controles, illustrations: illustrationsProposees({ theme, motsCles: recit.illustration_mots_cles ?? [] }, donnees.illustrations ?? undefined).map((ill) => ill.fichier), imageSujet: recit.illustration_sujet ?? "", imageMotsCles: recit.illustration_mots_cles ?? [] };
}

// Slides d'un carrousel détaillé stocké, dans l'ordre : [{ type, numero, libelle }].
export function slidesDuRecit(recit) {
  const types = ["couverture", "constat", "noteRecit", "effetsCourt", "effetsLong", ...(recit?.ailleurs ? ["ailleurs"] : []), "avis", "fin"];
  return types.map((type, i) => ({ type, numero: i + 1, libelle: TYPES_SLIDES_RECIT[type].libelle }));
}

// Slide visée par une remarque ({ numero, libelle }), ou null pour « toutes »,
// la légende.
export function slideDeCible(recit, cible) {
  const slide = slidesDuRecit(recit).find((s) => s.type === cible);
  return slide ? { numero: slide.numero, libelle: slide.libelle } : null;
}

// Choix du menu « Slide visée » de la barre de remarques. La slide de fin,
// écrite par le code, n'y figure pas.
export function ciblesRemarques(recit) {
  return [
    { valeur: "toutes", libelle: "Toutes les slides" },
    ...slidesDuRecit(recit)
      .filter((s) => s.type !== "fin")
      .map((s) => ({ valeur: s.type, libelle: `Slide ${s.numero} · ${s.libelle}` })),
    { valeur: "legende", libelle: "La légende" },
  ];
}

// Check-list « Vérifications avant publication » (page 20 de la charte RS) :
// src/lib/verifications-charte.js, commune aux trois formats.
export function listeARelire({ controles = {}, debordements = [] }) {
  return listeVerifications({ controles, debordements, format: "mesure" });
}

// Pied de page des slides (charte RS, page 14) : « Candidat · Thème ».
export function piedCarrousel(candidatNom, theme) {
  const t = getThemeBySlug(resolveTheme(theme));
  return t ? `${candidatNom} · ${t.shortName ?? t.name}` : candidatNom;
}
