import { prisma } from "@/lib/prisma";
import { secretsEgaux } from "@/lib/helloasso-core";
import { envoyerAlerteInstagram } from "@/lib/instagram-alertes";
import { renouvelerJetonRobot } from "@/lib/instagram-robot";

// Renouvellement hebdomadaire du jeton Instagram (Cron Job Vercel, voir
// vercel.json) : GET graph.instagram.com/refresh_access_token, nouveau jeton
// enregistré chiffré avec sa date d'expiration. E-mail d'alerte en cas
// d'échec. Le jeton n'apparaît ni dans la réponse ni dans les logs.

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || cronSecret.length < 16) return Response.json({ erreur: "CRON_SECRET absente" }, { status: 503 });
  if (!secretsEgaux(request.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) return Response.json({ erreur: "non autorisé" }, { status: 401 });

  const r = await renouvelerJetonRobot({ prisma, alerter: (d) => envoyerAlerteInstagram(d) });
  console.log(`[instagram] jeton : ${r.resultat}${r.raison ? ` (${r.raison})` : ""}`);
  return Response.json({ resultat: r.resultat, raison: r.raison ?? null, expireLe: r.expireLe ?? null }, { status: r.resultat === "echec" ? 500 : 200 });
}
