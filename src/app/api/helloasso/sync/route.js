import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCheckoutIntent, listMembershipOrders } from "@/lib/helloasso";
import { crediterAdhesion, recrediterOrphelins, traiterAchatsRecents } from "@/lib/go-credits";
import { bienvenuesAEnvoyer, envoyerBienvenues } from "@/lib/mail-bienvenue";
import { enregistrerAdhesion, lireConfigHelloasso, masquerEmail, resumer, secretsEgaux } from "@/lib/helloasso-core";

// Laisse le temps au mail de bienvenue (envoyé dans after()) de partir.
export const maxDuration = 60;

// Filet de sécurité quotidien (Cron Job Vercel, voir vercel.json) : relit les
// adhésions des 7 derniers jours et crée les comptes manquants, avec exactement
// la même logique que la notification. Vercel appelle cette route en GET avec
// « Authorization: Bearer <CRON_SECRET> ». Réponse sans données personnelles.

const JOURS = 7;

export async function GET(request) {
  const config = lireConfigHelloasso();
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!config || !cronSecret || cronSecret.length < 16) {
    console.error("[helloasso] synchronisation : configuration incomplète (HELLOASSO_* ou CRON_SECRET)");
    return Response.json({ erreur: "service non configuré" }, { status: 503 });
  }

  const autorisation = request.headers.get("authorization") ?? "";
  if (!secretsEgaux(autorisation, `Bearer ${cronSecret}`)) {
    return Response.json({ erreur: "non autorisé" }, { status: 401 });
  }

  try {
    const from = new Date(Date.now() - JOURS * 24 * 60 * 60 * 1000);
    const commandes = await listMembershipOrders(config, { from });
    const resultats = [];
    for (const order of commandes) {
      const r = await enregistrerAdhesion({ prisma, order, config });
      if (r.resultat === "creee") {
        console.log(`[helloasso] synchro : adhérent ${r.adherentId} créé (${masquerEmail(r.email)}, commande ${r.orderId})`);
      }
      resultats.push(r);
    }
    const resume = resumer(resultats);
    console.log("[helloasso] synchro terminée :", JSON.stringify(resume));
    // Comptes rattrapés par la synchro (notification manquée) : ils reçoivent
    // eux aussi le mail de bienvenue, après la réponse.
    const bienvenues = bienvenuesAEnvoyer(resultats);
    if (bienvenues.length > 0) after(() => envoyerBienvenues(bienvenues));

    // Crédits de PerlimpinpinGo, à part : une panne ici ne touche pas les comptes.
    try {
      let adhesions = 0;
      for (const order of commandes) adhesions += await crediterAdhesion(prisma, order, config);
      const achats = await traiterAchatsRecents(prisma, config, getCheckoutIntent, {
        depuisMs: JOURS * 24 * 60 * 60 * 1000,
        max: 50,
      });
      const recredits = await recrediterOrphelins(prisma);
      console.log("[credits] synchro terminée :", JSON.stringify({ adhesions, achats, recredits }));
    } catch (error) {
      console.error("[credits] synchro impossible :", error?.code ?? error?.message);
    }
    return Response.json(resume);
  } catch (error) {
    console.error("[helloasso] synchronisation impossible :", error?.code ?? error?.message);
    return Response.json({ erreur: "synchronisation impossible" }, { status: 500 });
  }
}
