import { prisma } from "@/lib/prisma";
import { LIVE_THEMES, LIVE_THEME_SLUGS, liveThemeLabel } from "@/lib/live-themes";
import { countQuestions, parseStoredQuestions } from "@/lib/live-questions";
import { detectVideoSource, normalizeSourceUrl, sourceLabel } from "@/lib/live-video";
import { accesWhere, authorLabel, favoriUserId, scopeWhere } from "@/lib/live-scope";

// Persistance et lecture des analyses lancées depuis /live (table
// LiveAnalyse). Distinct du pipeline public (Proposition/Analyse) : rien
// ici n'est jamais publié.

const dateFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const TITRE_MAX_LENGTH = 120;

const longDateFormatter = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

// Chaîne vide -> null : une synthèse absente n'est pas un texte vide à afficher.
const orNull = (text) => (typeof text === "string" && text.trim() ? text.trim() : null);

function shorten(text, max) {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

// Enregistre une analyse produite par analyseDeclaration(). Ne sauvegarde
// rien si aucune mesure n'a été analysée (rien à afficher dans
// l'historique). Ne lève jamais : un échec de sauvegarde ne doit pas
// empêcher l'équipe de voir l'analyse déjà produite.
export async function saveLiveAnalyse({ declaration, resultat, candidatId, sourceUrl, auteurId, adherentId, creditRef }) {
  try {
    const { mesures } = resultat;
    if (mesures.length === 0) return null;

    const scores = mesures.map((mesure) => mesure.notation_detaillee.score_total);
    const score = Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length);

    return await prisma.liveAnalyse.create({
      data: {
        declaration,
        // Titre court généré ; à défaut, reformulation de la première mesure
        titre: shorten(orNull(resultat.titre_court) ?? mesures[0].mesure_reformulee, TITRE_MAX_LENGTH),
        score,
        nbMesures: mesures.length,
        theme: LIVE_THEME_SLUGS.includes(resultat.theme) ? resultat.theme : "autre",
        resultat,
        // Structure enrichie (page dédiée). Les listes sont toujours écrites
        // (éventuellement vides) : null signale une analyse antérieure.
        syntheseGlobale: orNull(resultat.synthese_globale),
        syntheseChiffrage: orNull(resultat.syntheses?.chiffrage),
        syntheseFaisabilite: orNull(resultat.syntheses?.faisabilite),
        syntheseImpact: orNull(resultat.syntheses?.impact),
        confiance: orNull(resultat.niveau_confiance),
        affirmations: resultat.affirmations ?? [],
        sources: resultat.sources ?? [],
        // Questions d'interview générées avec l'analyse ; undefined = colonne
        // laissée à NULL quand aucune question exploitable n'a été produite.
        questions: countQuestions(resultat.questions) > 0 ? { ...resultat.questions, etendu: false } : undefined,
        candidatId: candidatId ?? null,
        // Journaliste connecté qui a lancé l'analyse
        auteurId: auteurId ?? null,
        // … ou adhérent du Club, avec la référence de ses crédits dépensés
        adherentId: adherentId ?? null,
        creditRef: creditRef ?? null,
        // Lien de la source (déjà validé par la route) et indicateur vidéo ;
        // undefined = colonnes laissées à NULL.
        sourceUrl: sourceUrl ?? undefined,
        sourceVideo: (sourceUrl && detectVideoSource(sourceUrl)?.platform) || undefined,
      },
      select: { id: true },
    });
  } catch (error) {
    console.error("[live] sauvegarde de l'analyse impossible :", error);
    return null;
  }
}

// Champs lus pour afficher une analyse sous forme de carte (historique,
// analyses récentes, favoris, résultats de recherche).
// `favoris` : uniquement la ligne du journaliste connecté (favoris personnels).
function cardSelect(user) {
  const userId = favoriUserId(user);
  return {
    id: true,
    titre: true,
    score: true,
    nbMesures: true,
    theme: true,
    createdAt: true,
    candidat: { select: { nom: true, photoUrl: true } },
    auteur: { select: { nom: true } },
    favoris: { where: { userId }, select: { userId: true } },
  };
}

function toCard(row, user) {
  return {
    id: row.id,
    titre: row.titre,
    score: row.score,
    nbMesures: row.nbMesures,
    themeSlug: row.theme,
    themeLabel: liveThemeLabel(row.theme),
    // Favori DU journaliste connecté
    // (null : pas de favoris pour un adhérent, l'étoile n'est pas affichée)
    favori: user.type === "equipe" ? row.favoris.length > 0 : null,
    auteurLabel: authorLabel(row.auteur),
    dateLabel: dateFormatter.format(row.createdAt),
    // Instant exact (ISO) : sert au regroupement « Aujourd'hui / Cette semaine / Plus ancien »
    createdAt: row.createdAt.toISOString(),
    candidatNom: row.candidat?.nom ?? null,
    candidatPhotoUrl: row.candidat?.photoUrl ?? null,
  };
}

// Dernières analyses live, les plus récentes en premier, pour la personne `user` (getGoUser).
// `scope` : "mes" (défaut : ses propres analyses) ou "toutes" (celles de l'équipe).
// Filtres facultatifs : un dossier (slug de thème), un candidat (candidatId) ou les favoris seulement — les favoris
// sont ceux du journaliste, quelle que soit la portée.
export async function getRecentLiveAnalyses(limit, { user, scope, theme, candidatId, favoris } = {}) {
  // Lève une erreur sans identifiant valide : jamais de liste « ouverte » par défaut
  const portee = scopeWhere(scope, user);
  const where = {
    ...(favoris ? { ...accesWhere(user), favoris: { some: { userId: favoriUserId(user) } } } : portee),
    ...(theme ? { theme } : {}),
    ...(Number.isInteger(candidatId) && candidatId > 0 ? { candidatId } : {}),
  };
  const rows = await prisma.liveAnalyse.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
    select: cardSelect(user),
  });
  return rows.map((row) => toCard(row, user));
}

// --- Recherche ---------------------------------------------------------------

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 100;
const SEARCH_LIMIT = 50;

// Minuscules sans accents : sert uniquement à retrouver les thèmes (le thème est
// stocké sous forme de slug, ex. "sante", alors qu'on tape "santé").
function foldAccents(text) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

// Prisma n'échappe pas les jokers SQL LIKE dans `contains` : sans cela, chercher
// « % » ou « _ » renverrait toutes les analyses. Le caractère d'échappement par
// défaut de PostgreSQL est l'antislash.
function escapeLike(text) {
  return text.replace(/[\\%_]/g, "\\$&");
}

// Recherche simple (aucune IA) dans les analyses live, insensible à la casse :
// nom du candidat, thème (dossier), texte de la déclaration analysée et titre
// de l'analyse. Retourne { query, total, analyses } — les SEARCH_LIMIT plus
// récentes, le total permettant d'indiquer s'il y en a davantage.
export async function searchLiveAnalyses(rawQuery, { user, scope } = {}) {
  const query = String(rawQuery ?? "").trim().slice(0, SEARCH_MAX_LENGTH);
  if (query.length < SEARCH_MIN_LENGTH) return { query: "", total: 0, analyses: [] };

  const pattern = escapeLike(query);
  const folded = foldAccents(query);
  const themeSlugs = LIVE_THEMES.filter(
    (theme) => foldAccents(theme.label).includes(folded) || theme.slug.includes(folded),
  ).map((theme) => theme.slug);

  const where = {
    AND: [
      scopeWhere(scope, user),
      {
        OR: [
          { declaration: { contains: pattern, mode: "insensitive" } },
          { titre: { contains: pattern, mode: "insensitive" } },
          { candidat: { nom: { contains: pattern, mode: "insensitive" } } },
          ...(themeSlugs.length > 0 ? [{ theme: { in: themeSlugs } }] : []),
        ],
      },
    ],
  };

  const [rows, total] = await Promise.all([
    prisma.liveAnalyse.findMany({ where, orderBy: { createdAt: "desc" }, take: SEARCH_LIMIT, select: cardSelect(user) }),
    prisma.liveAnalyse.count({ where }),
  ]);
  return { query, total, analyses: rows.map((row) => toCard(row, user)), limit: SEARCH_LIMIT };
}

// Candidats proposés dans le sélecteur facultatif du formulaire.
export async function getCandidatsForSelect() {
  return prisma.candidat.findMany({
    select: { id: true, nom: true },
    orderBy: { nom: "asc" },
  });
}

// Dossiers : regroupement automatique par thème, un par thème présent dans la portée
// choisie (mes analyses / toutes), du plus fourni au moins fourni.
export async function getLiveDossiers({ user, scope } = {}) {
  const groups = await prisma.liveAnalyse.groupBy({
    by: ["theme"],
    where: scopeWhere(scope, user),
    _count: { _all: true },
  });
  return groups
    .map((group) => ({ slug: group.theme, label: liveThemeLabel(group.theme), count: group._count._all }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "fr"));
}

// « Par candidat » (barre latérale de /live) : candidats ayant au moins une analyse dans
// la portée choisie (mes analyses / toutes), du plus fourni au moins fourni. Lecture seule.
// Les analyses sans candidat précisé ne sont pas comptées.
export async function getLiveCandidatCounts({ user, scope } = {}) {
  const groups = await prisma.liveAnalyse.groupBy({
    by: ["candidatId"],
    where: { ...scopeWhere(scope, user), candidatId: { not: null } },
    _count: { _all: true },
  });
  if (groups.length === 0) return [];
  const candidats = await prisma.candidat.findMany({
    where: { id: { in: groups.map((group) => group.candidatId) } },
    select: { id: true, nom: true, photoUrl: true },
  });
  const byId = new Map(candidats.map((candidat) => [candidat.id, candidat]));
  return groups
    .filter((group) => byId.has(group.candidatId))
    .map((group) => ({ ...byId.get(group.candidatId), count: group._count._all }))
    .sort((a, b) => b.count - a.count || a.nom.localeCompare(b.nom, "fr"));
}

// Ajoute ou retire l'analyse `id` des favoris du journaliste `userId` (favoris
// personnels : ligne LiveFavori). Ne touche ni à l'analyse ni aux favoris des autres.
// Idempotent. Retourne { id, favori }, ou null si l'analyse n'existe pas.
export async function setLiveFavori(userId, id, favori) {
  if (!Number.isInteger(userId) || userId <= 0) throw new Error("Identifiant de journaliste requis.");
  if (!favori) {
    await prisma.liveFavori.deleteMany({ where: { userId, analyseId: id } });
    const exists = await prisma.liveAnalyse.findUnique({ where: { id }, select: { id: true } });
    return exists ? { id, favori: false } : null;
  }
  try {
    await prisma.liveFavori.upsert({
      where: { userId_analyseId: { userId, analyseId: id } },
      create: { userId, analyseId: id },
      update: {},
    });
    return { id, favori: true };
  } catch (error) {
    // Clé étrangère : l'analyse n'existe pas
    if (error.code === "P2003") return null;
    throw error;
  }
}

// Détail complet d'une analyse pour la page /live/analyses/[id]. Compatible
// avec les analyses créées avant la structure enrichie : leurs champs
// enrichis sont null en base, et `enrichi` vaut alors false (la page affiche
// une version simplifiée). Retourne null si l'analyse n'existe pas OU si `user`
// (getGoUser, obligatoire) n'a pas le droit de l'ouvrir.
export async function getLiveAnalyseDetail(id, { user } = {}) {
  const row = await prisma.liveAnalyse.findFirst({
    where: { id, ...accesWhere(user) },
    select: {
      id: true,
      declaration: true,
      titre: true,
      score: true,
      nbMesures: true,
      theme: true,
      favoris: { where: { userId: favoriUserId(user) }, select: { userId: true } },
      auteur: { select: { nom: true } },
      createdAt: true,
      resultat: true,
      syntheseGlobale: true,
      syntheseChiffrage: true,
      syntheseFaisabilite: true,
      syntheseImpact: true,
      confiance: true,
      affirmations: true,
      sources: true,
      questions: true,
      sourceUrl: true,
      candidat: { select: { nom: true, parti: true, photoUrl: true } },
    },
  });
  if (!row) return null;

  const enrichi = Array.isArray(row.affirmations);
  // Lien de la source re-validé à la lecture (défense en profondeur : une valeur
  // invalide en base n'est jamais renvoyée à l'affichage).
  const sourceUrl = row.sourceUrl ? normalizeSourceUrl(row.sourceUrl) : null;
  return {
    id: row.id,
    declaration: row.declaration,
    titre: row.titre,
    score: row.score,
    nbMesures: row.nbMesures,
    themeSlug: row.theme,
    themeLabel: liveThemeLabel(row.theme),
    favori: row.favoris.length > 0,
    auteurLabel: user.type === "adherent" ? "vous" : authorLabel(row.auteur),
    dateLabel: longDateFormatter.format(row.createdAt),
    mesures: Array.isArray(row.resultat?.mesures) ? row.resultat.mesures : [],
    remarque: typeof row.resultat?.remarque === "string" ? row.resultat.remarque : null,
    // Mode d'analyse (stocké dans le résultat) ; les analyses antérieures sont « rapide »
    mode: row.resultat?.mode === "approfondie" ? "approfondie" : "rapide",
    enrichi,
    syntheseGlobale: row.syntheseGlobale,
    syntheses: {
      chiffrage: row.syntheseChiffrage,
      faisabilite: row.syntheseFaisabilite,
      impact: row.syntheseImpact,
    },
    confiance: row.confiance,
    affirmations: enrichi ? row.affirmations : [],
    sources: Array.isArray(row.sources) ? row.sources : [],
    // Questions d'interview : listes vides pour une analyse antérieure ou sans question
    questions: parseStoredQuestions(row.questions),
    // Source d'origine. Le lecteur vidéo est reconstruit ici depuis le lien stocké
    // (jamais lu tel quel en base) ; null pour une source qui n'est pas une vidéo.
    sourceUrl,
    sourceLabel: sourceUrl ? sourceLabel(sourceUrl) : null,
    video: sourceUrl ? detectVideoSource(sourceUrl) : null,
    candidat: row.candidat
      ? { nom: row.candidat.nom, parti: row.candidat.parti, photoUrl: row.candidat.photoUrl }
      : null,
  };
}

// Met à jour CE SEUL champ (interview complète). Ne touche ni au score ni aux
// affirmations ni aux sources. Retourne null si l'analyse n'existe pas.
export async function setLiveQuestions(id, questions) {
  try {
    return await prisma.liveAnalyse.update({
      where: { id },
      data: { questions },
      select: { id: true },
    });
  } catch (error) {
    if (error.code === "P2025") return null;
    throw error;
  }
}
