import { del } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { secretsEgaux } from "@/lib/helloasso-core";
import { envoyerAlerteInstagram } from "@/lib/instagram-alertes";
import { menageBlob, publicationAutorisee, publierSuivant, verifierAlertes } from "@/lib/instagram-robot";

// Robot de publication Instagram (Cron Job Vercel, toutes les heures pile,
// voir vercel.json). Vercel appelle en GET avec « Authorization: Bearer
// <CRON_SECRET> ». Ne fait rien hors production (VERCEL_ENV), si la
// publication automatique est désactivée, avant l'heure réglée (heure de
// Paris) ou si un post est déjà parti aujourd'hui : src/lib/instagram-robot.js.
// À chaque passage en production : alertes (file sous le seuil, jeton) et
// ménage des JPEG Blob des posts publiés depuis plus de 30 jours.
// Réponse et logs sans le jeton.

export const maxDuration = 300;

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || cronSecret.length < 16) return Response.json({ erreur: "CRON_SECRET absente" }, { status: 503 });
  if (!secretsEgaux(request.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) return Response.json({ erreur: "non autorisé" }, { status: 401 });
  if (!publicationAutorisee()) return Response.json({ resultat: "ignore", raison: `hors production (${process.env.VERCEL_ENV ?? "local"})` });

  const alerter = (d) => envoyerAlerteInstagram(d);
  try {
    const r = await publierSuivant({ prisma, alerter });
    const alertes = await verifierAlertes({ prisma, alerter }).catch((e) => (console.error("[instagram] alertes :", e?.code ?? e?.message), []));
    const menage = await menageBlob({ prisma, supprimer: (urls) => del(urls) }).catch((e) => (console.error("[instagram] ménage Blob :", e?.message), 0));
    console.log(`[instagram] robot : ${r.resultat}${r.raison ? ` (${r.raison})` : ""}`);
    return Response.json({ resultat: r.resultat, raison: r.raison ?? null, publication: r.publication?.id ?? null, alertes, menage });
  } catch (error) {
    console.error("[instagram] robot en erreur :", error?.code ?? error?.message);
    return Response.json({ erreur: "robot en erreur" }, { status: 500 });
  }
}
