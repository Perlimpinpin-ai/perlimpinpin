import { secretsEgaux } from "@/lib/helloasso-core";
import { dependancesServeur } from "@/lib/tweet-long-auto-serveur";
import { passageRobot, publicationAutorisee, verifierAlertes } from "@/lib/tweet-long-auto";

// Robot de publication X, quatre formats (Cron Job Vercel, toutes les 30
// minutes, « 0,30 * * * * », voir vercel.json : les créneaux tombent à
// l'heure pile ou à la demie). Vercel appelle en GET avec
// « Authorization: Bearer <CRON_SECRET> ». Ne fait rien hors production
// (VERCEL_ENV) ni si la publication automatique est désactivée. Sert le
// dernier créneau du jour déjà passé (08:30, 12:30, 18:00 et 21:00 heure de
// Paris par défaut) avec le premier post validé qui respecte les règles
// (candidat, fiche), en tweet ou en fil selon le format, sans rattrapage :
// src/lib/tweet-long-auto.js. Mode test TWEET_LONG_DRY_RUN=1 : tout sauf
// l'appel de publication à Buffer. Réponse et logs sans aucun secret.

export const maxDuration = 300;

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || cronSecret.length < 16) return Response.json({ erreur: "CRON_SECRET absente" }, { status: 503 });
  if (!secretsEgaux(request.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) return Response.json({ erreur: "non autorisé" }, { status: 401 });
  if (!publicationAutorisee()) return Response.json({ resultat: "ignore", raison: `hors production (${process.env.VERCEL_ENV ?? "local"})` });

  const d = dependancesServeur();
  try {
    const r = await passageRobot(d);
    const alertes = await verifierAlertes(d).catch((e) => (console.error("[tweet-long] alertes :", e?.code ?? e?.message), []));
    console.log(`[tweet-long] robot : ${r.resultat}${r.creneau ? ` (créneau ${r.creneau})` : ""}${r.publication?.format ? ` [${r.publication.format}]` : ""}${r.raison ? ` : ${r.raison}` : ""}`);
    return Response.json({ resultat: r.resultat, creneau: r.creneau ?? null, raison: r.raison ?? null, publication: r.publication?.id ?? null, manques: r.manques ?? [], alertes });
  } catch (error) {
    console.error("[tweet-long] robot en erreur :", error?.code ?? error?.message);
    return Response.json({ erreur: "robot en erreur" }, { status: 500 });
  }
}
