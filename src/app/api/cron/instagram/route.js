import { del } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { secretsEgaux } from "@/lib/helloasso-core";
import { envoyerAlerteInstagram } from "@/lib/instagram-alertes";
import { menageBlob, passageRobot, publicationAutorisee, verifierAlertes } from "@/lib/instagram-robot";

// Robot de publication Instagram (Cron Job Vercel, toutes les heures pile,
// « 0 * * * * », voir vercel.json). Vercel appelle en GET avec
// « Authorization: Bearer <CRON_SECRET> ». Ne fait rien hors production
// (VERCEL_ENV) ni si la publication automatique est désactivée. Sert le
// dernier créneau du jour déjà passé (10:00 et 18:00 heure de Paris par
// défaut), sans rattrapage : src/lib/instagram-robot.js.
// À chaque passage en production : alerte « file sous le seuil » (après le
// dernier créneau) et ménage des JPEG Blob des posts publiés depuis 30 jours.
// Réponse et logs sans le jeton.

export const maxDuration = 300;

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || cronSecret.length < 16) return Response.json({ erreur: "CRON_SECRET absente" }, { status: 503 });
  if (!secretsEgaux(request.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) return Response.json({ erreur: "non autorisé" }, { status: 401 });
  if (!publicationAutorisee()) return Response.json({ resultat: "ignore", raison: `hors production (${process.env.VERCEL_ENV ?? "local"})` });

  const alerter = (d) => envoyerAlerteInstagram(d);
  try {
    const r = await passageRobot({ prisma, alerter });
    const alertes = await verifierAlertes({ prisma, alerter }).catch((e) => (console.error("[instagram] alertes :", e?.code ?? e?.message), []));
    const menage = await menageBlob({ prisma, supprimer: (urls) => del(urls) }).catch((e) => (console.error("[instagram] ménage Blob :", e?.message), 0));
    console.log(`[instagram] robot : ${r.resultat}${r.creneau ? ` (créneau ${r.creneau})` : ""}${r.raison ? ` : ${r.raison}` : ""}`);
    return Response.json({ resultat: r.resultat, creneau: r.creneau ?? null, raison: r.raison ?? null, publication: r.publication?.id ?? null, manques: r.manques ?? [], alertes, menage });
  } catch (error) {
    console.error("[instagram] robot en erreur :", error?.code ?? error?.message);
    return Response.json({ erreur: "robot en erreur" }, { status: 500 });
  }
}
