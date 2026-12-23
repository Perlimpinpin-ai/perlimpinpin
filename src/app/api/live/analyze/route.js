import { sessionExpiredResponse } from "@/lib/live-auth";
import { getGoUser } from "@/lib/go-auth";
import {
  DECLARATION_MAX_LENGTH,
  DECLARATION_MIN_LENGTH,
  LiveAnalyseError,
  analyseDeclaration,
  normalizeMode,
} from "@/lib/live-analyse";
import { saveLiveAnalyse } from "@/lib/live-history";
import { normalizeSourceUrl } from "@/lib/live-video";
import { debiterAnalyse, recrediterAnalyse } from "@/lib/go-credits";
import { COUTS } from "@/lib/go-credits-core";
import { prisma } from "@/lib/prisma";

// Mode « rapide » : génération non streamée d'une dizaine à une soixantaine de
// secondes. Mode « approfondie » : recherche web, 1 à 3 minutes (budget interne de
// 270 s dans live-analyse.js). La durée maximale s'applique à la route entière ;
// au-delà de 60 s, elle suppose le Fluid Compute (ou un plan Pro) sur Vercel.
export const maxDuration = 300;

export async function POST(request) {
  // Le proxy ne couvre que /live : cette route API revérifie elle-même la
  // session (elle déclenche un appel payant).
  const user = await getGoUser();
  if (!user) return sessionExpiredResponse();

  const body = await request.json().catch(() => null);
  const declaration = typeof body?.declaration === "string" ? body.declaration.trim() : "";
  if (declaration.length < DECLARATION_MIN_LENGTH || declaration.length > DECLARATION_MAX_LENGTH) {
    return Response.json(
      { error: `La déclaration doit faire entre ${DECLARATION_MIN_LENGTH} et ${DECLARATION_MAX_LENGTH} caractères.` },
      { status: 400 },
    );
  }

  // Mode d'analyse : "rapide" (par défaut si absent) ou "approfondie". Toute autre
  // valeur est refusée avant l'appel payant.
  const mode = normalizeMode(body?.mode);
  if (!mode) {
    return Response.json({ error: "Mode d'analyse inconnu : « rapide » ou « approfondie »." }, { status: 400 });
  }

  // Candidat facultatif (sélecteur du formulaire) : entier positif ou rien.
  const candidatId = Number.isInteger(body?.candidatId) && body.candidatId > 0 ? body.candidatId : null;

  // Lien de la source (facultatif) : validé AVANT l'appel payant. Un lien
  // invalide est refusé plutôt qu'ignoré en silence.
  let sourceUrl = null;
  if (typeof body?.sourceUrl === "string" && body.sourceUrl.trim() !== "") {
    sourceUrl = normalizeSourceUrl(body.sourceUrl);
    if (!sourceUrl) {
      return Response.json(
        { error: "Le lien de la source n'est pas valide : collez une adresse complète en http ou https." },
        { status: 400 },
      );
    }
  }

  // Adhérent du Club : crédits réservés AVANT l'appel payant, rendus si l'analyse
  // n'aboutit pas. L'équipe n'est pas décomptée.
  let debit = null;
  if (user.type === "adherent") {
    try {
      debit = await debiterAnalyse(prisma, user.id, mode);
    } catch (error) {
      console.error("[credits] débit impossible :", error?.code ?? error?.message);
      return Response.json({ error: "Vos crédits sont momentanément illisibles. Réessayez dans un instant." }, { status: 503 });
    }
    if (!debit) {
      return Response.json(
        { error: `Crédits insuffisants : cette analyse coûte ${COUTS[mode]} crédit${COUTS[mode] > 1 ? "s" : ""}.`, code: "credits" },
        { status: 402 },
      );
    }
  }

  try {
    const resultat = await analyseDeclaration(declaration, { mode });
    // Sauvegarde pour l'historique ; ne bloque ni ne fait échouer l'analyse.
    const saved = await saveLiveAnalyse({
      declaration,
      resultat,
      candidatId,
      sourceUrl,
      ...(debit ? { adherentId: user.id, creditRef: debit.ref } : { auteurId: user.id }),
    });
    // Rien à analyser dans ce texte : crédits rendus (avec un plafond quotidien)
    const recredite =
      debit && resultat.mesures.length === 0
        ? await recrediterAnalyse(prisma, debit.ref, { motif: "recredit_sans_mesure" })
        : false;
    // `id` : identifiant de la page dédiée /live/analyses/[id] (null si l'analyse
    // n'a pas pu être enregistrée, ex. aucune mesure analysable).
    return Response.json({ ...resultat, id: saved?.id ?? null, recredite });
  } catch (error) {
    if (debit) await recrediterAnalyse(prisma, debit.ref);
    if (error instanceof LiveAnalyseError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("[live] erreur inattendue :", error);
    return Response.json({ error: "Erreur interne." }, { status: 500 });
  }
}
