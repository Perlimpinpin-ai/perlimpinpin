// Candidats qui ne sont plus en lice pour la présidentielle 2027.
//
// Ils restent sur le site, grisés, avec la mention « Candidature retirée » :
//   - grille de /candidats, /declarations, /themes : cartes grisées ;
//   - leur page candidat et chacune de leurs fiches : bandeau gris ;
//   - ils sortent seulement de la une et du top de l'accueil, du classement
//     des candidats, de /prix-perlimpinpin et des robots X et Instagram.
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
