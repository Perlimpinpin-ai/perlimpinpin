import { secretsEgaux } from "@/lib/helloasso-core";
import { dependancesServeur } from "@/lib/tweet-long-auto-serveur";
import { preparerCore, publicationAutorisee } from "@/lib/tweet-long-auto";

// Robot de préparation du tweet long X (Cron Job Vercel, toutes les heures
// pile, « 0 * * * * », voir vercel.json ; travaille de 7h à 22h, heure de
// Paris). Garde `reserveCible` tweets proposés ou validés d'avance : au plus
// 2 nouveaux par passage, `plafondGenerationsJour` appels à Claude par jour.
// Les tweets sont créés au statut « propose » : rien ne part sans validation
// sur /test/tweets. Ne fait rien hors production (VERCEL_ENV) : ni génération,
// ni écriture. Réponse et logs sans aucun secret.

export const maxDuration = 300;

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || cronSecret.length < 16) return Response.json({ erreur: "CRON_SECRET absente" }, { status: 503 });
  if (!secretsEgaux(request.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) return Response.json({ erreur: "non autorisé" }, { status: 401 });
  if (!publicationAutorisee()) return Response.json({ resultat: "ignore", raison: `hors production (${process.env.VERCEL_ENV ?? "local"})` });

  try {
    const r = await preparerCore(dependancesServeur());
    console.log(`[tweet-long] préparation : ${r.resultat}, ${r.creees.length} proposition(s), ${r.ignorees.length} fiche(s) ignorée(s)${r.raison ? ` : ${r.raison}` : ""}`);
    return Response.json(r);
  } catch (error) {
    console.error("[tweet-long] préparation en erreur :", error?.code ?? error?.message);
    return Response.json({ erreur: "robot en erreur" }, { status: 500 });
  }
}
