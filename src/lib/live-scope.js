// Portée des listes de /live (historique, analyses récentes, dossiers, recherche) :
// « Mes analyses » (par défaut) ou « Toutes les analyses » de l'équipe. Les favoris sont
// toujours personnels et ne dépendent pas de ce choix.
//
// Le choix est mémorisé dans un cookie de simple préférence d'affichage (aucun secret) ;
// les listes sont lues côté serveur, qui l'applique à chaque requête.

export const SCOPE_COOKIE_NAME = "live_portee";
export const SCOPES = ["mes", "toutes"];
export const DEFAULT_SCOPE = "mes";

export const SCOPE_LABELS = { mes: "Mes analyses", toutes: "Toutes les analyses" };

// Analyses créées avant les comptes individuels : aucun auteur enregistré
export const LEGACY_AUTHOR_LABEL = "Équipe éditoriale (historique)";

// Valeur inconnue ou absente => « mes » (la vue la plus restrictive).
export function normalizeScope(value) {
  return value === "toutes" ? "toutes" : DEFAULT_SCOPE;
}

// Analyses que cette personne a le droit d'ouvrir : l'équipe voit celles de
// l'équipe, un adhérent du Club uniquement les siennes. creditRef n'est rempli que
// pour les analyses d'adhérents. `user` vient de getGoUser ; il est EXIGÉ : sans lui,
// une liste ne doit jamais retomber sur « toutes ».
export function accesWhere(user) {
  if (!Number.isInteger(user?.id) || user.id <= 0) {
    throw new Error("Personne connectée requise pour lire les analyses.");
  }
  if (user.type === "equipe") return { creditRef: null };
  if (user.type === "adherent") return { adherentId: user.id };
  throw new Error("Type de compte inconnu.");
}

// Filtre Prisma des listes. La portée ne concerne que l'équipe : un adhérent n'a
// jamais accès à « toutes ».
export function scopeWhere(scope, user) {
  const acces = accesWhere(user);
  if (user.type !== "equipe" || normalizeScope(scope) === "toutes") return acces;
  return { ...acces, auteurId: user.id };
}

// Identifiant pour les favoris personnels (équipe seulement) ; -1 = aucun favori.
export function favoriUserId(user) {
  return user?.type === "equipe" ? user.id : -1;
}

// Libellé d'auteur affiché sur une analyse
export function authorLabel(auteur) {
  return auteur?.nom ? auteur.nom : LEGACY_AUTHOR_LABEL;
}
