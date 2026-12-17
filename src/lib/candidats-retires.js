// Candidats qui ne sont plus en lice pour la présidentielle 2027.
//
// Leurs fiches publiées sont ARCHIVÉES, pas supprimées :
//   - elles restent en ligne à leur adresse (liens partagés, dossiers,
//     référencement), avec un bandeau « candidature retirée » ;
//   - elles sortent des listes publiques (accueil, /declarations, /themes,
//     classements, /prix-perlimpinpin, grille de /candidats) et des robots
//     X et Instagram ;
//   - le candidat passe dans la section « Archives » de /candidats.
// Aucune donnée n'est modifiée en base : il suffit d'ajouter ou de retirer
// une entrée ici (clé = nom complet, identique à Candidat.nom en base).
export const CANDIDATS_RETIRES = {
  "Marine Tondelier": {
    dateRetrait: "2026-12-13",
    motif: "après le vote des militants écologistes en faveur d’un ralliement à Jean-Luc Mélenchon",
  },
};

export const NOMS_CANDIDATS_RETIRES = Object.keys(CANDIDATS_RETIRES);

export function infoRetrait(nom) {
  return (nom && CANDIDATS_RETIRES[nom]) || null;
}

export const estRetire = (nom) => infoRetrait(nom) !== null;

// « 2026-12-13 » → « 13 décembre 2026 » (UTC : pas de décalage d'un jour).
export function dateRetraitEnLettres(nom) {
  const info = infoRetrait(nom);
  if (!info) return null;
  return new Date(info.dateRetrait).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

// Filtres Prisma : candidats encore en lice.
export const CANDIDAT_EN_LICE = { nom: { notIn: NOMS_CANDIDATS_RETIRES } };
// À fusionner dans un `where` sur Analyse.
export const ANALYSE_EN_LICE = { proposition: { candidat: CANDIDAT_EN_LICE } };
