import { secretsEgaux } from "@/lib/helloasso-core";
import { dependancesServeur } from "@/lib/tweet-long-auto-serveur";
import { preparerCore, preparerCourtsCore, publicationAutorisee } from "@/lib/tweet-long-auto";

// Robot de préparation des publications X, quatre formats (Cron Job Vercel,
// toutes les heures pile, « 0 * * * * », voir vercel.json ; travaille de 7h à
// 22h, heure de Paris). Garde `reserveCible` posts proposés ou validés
// d'avance : au plus 3 nouveaux par passage, format tiré selon les poids des
// réglages ; seuls le tweet long et le format court (au plus 2 par passage, réserve à part) appellent Claude (`plafondGenerationsJour`
// appels par jour). Les posts sont créés au statut « propose » : rien ne part sans validation
// sur /test/tweets. Ne fait rien hors production (VERCEL_ENV) : ni génération,
// ni écriture. Réponse et logs sans aucun secret.

export const maxDuration = 300;

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || cronSecret.length < 16) return Response.json({ erreur: "CRON_SECRET absente" }, { status: 503 });
  if (!secretsEgaux(request.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) return Response.json({ erreur: "non autorisé" }, { status: 401 });
  if (!publicationAutorisee()) return Response.json({ resultat: "ignore", raison: `hors production (${process.env.VERCEL_ENV ?? "local"})` });

  try {
    const d = dependancesServeur();
    const r = await preparerCore(d);
    console.log(`[tweet-long] préparation : ${r.resultat}, ${r.creees.length} proposition(s), ${r.rejetes.length} couple(s) fiche-format rejeté(s)${r.raison ? ` : ${r.raison}` : ""}`);
    // Tweets courts : réserve à part, au plus 2 par passage (un appel à Claude chacun).
    const c = await preparerCourtsCore(d);
    console.log(`[tweet-long] tweets courts : ${c.resultat}, ${c.creees.length} proposition(s), ${c.rejetes.length} fiche(s) rejetée(s)${c.raison ? ` : ${c.raison}` : ""}`);
    return Response.json({ ...r, courts: c });
  } catch (error) {
    console.error("[tweet-long] préparation en erreur :", error?.code ?? error?.message);
    return Response.json({ erreur: "robot en erreur" }, { status: 500 });
  }
}
