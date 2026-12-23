import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { HelloassoError, getCheckoutIntent, getOrder } from "@/lib/helloasso";
import { crediterAdhesion, traiterAchat } from "@/lib/go-credits";
import { intentionAnnoncee } from "@/lib/go-credits-core";
import { bienvenuesAEnvoyer, envoyerBienvenues } from "@/lib/mail-bienvenue";
import {
  enregistrerAdhesion,
  lireConfigHelloasso,
  lireNotification,
  lireTokenWebhook,
  masquerEmail,
  notificationHorsAdhesion,
  secretsEgaux,
} from "@/lib/helloasso-core";

// Laisse le temps au mail de bienvenue (envoyé dans after()) de partir.
export const maxDuration = 60;

// URL de notification HelloAsso (Mon compte > Intégrations et API) :
//   https://perlimpinpin.ai/api/helloasso/notification?token=<HELLOASSO_WEBHOOK_TOKEN>
//
// HelloAsso réessaie tant qu'il ne reçoit pas 200 (jusqu'à ~27 h). Donc :
//   - 200 pour tout ce qui est traité OU définitivement sans intérêt (autre
//     formulaire, commande introuvable, paiement non validé…) ;
//   - 500 seulement pour une panne passagère (API HelloAsso, base), pour être rappelé.
// Le corps n'est jamais cru : on relit la commande auprès de l'API HelloAsso.
// Hors du matcher de src/proxy.js : aucune session n'est demandée ici.

const ok = (statut = "ok") => Response.json({ statut }, { status: 200 });

export async function POST(request) {
  const config = lireConfigHelloasso();
  const tokenAttendu = lireTokenWebhook();
  if (!config || !tokenAttendu) {
    console.error("[helloasso] notification reçue mais configuration incomplète (variables HELLOASSO_*)");
    return Response.json({ erreur: "service non configuré" }, { status: 503 });
  }

  const tokenRecu = new URL(request.url).searchParams.get("token");
  if (!secretsEgaux(tokenRecu ?? "", tokenAttendu)) {
    return Response.json({ erreur: "non autorisé" }, { status: 401 });
  }

  const corps = await request.json().catch(() => null);

  // Achat de crédits PerlimpinpinGo (paiement Checkout) : seul le numéro est lu
  // ici ; l'achat vient de notre base et le paiement est relu chez HelloAsso.
  const intentionId = intentionAnnoncee(corps);
  if (intentionId) {
    try {
      const achat = await prisma.achatCredits.findUnique({ where: { checkoutIntentId: intentionId } });
      return ok(achat ? await traiterAchat(prisma, achat, config, getCheckoutIntent) : "ignoree");
    } catch (error) {
      if (error instanceof HelloassoError && !error.passagere) return ok("ignoree");
      console.error(`[credits] notification du paiement ${intentionId} non traitée :`, error?.code ?? error?.message);
      return Response.json({ erreur: "réessayer plus tard" }, { status: 500 });
    }
  }

  const notif = lireNotification(corps);
  if (!notif || notificationHorsAdhesion(notif, config)) return ok("ignoree");

  let order;
  try {
    order = await getOrder(config, notif.orderId);
  } catch (error) {
    if (error instanceof HelloassoError && !error.passagere) {
      // Commande inexistante ou d'une autre association : rien à faire, ne pas relancer
      console.warn(`[helloasso] commande ${notif.orderId} non lisible (${error.message}) : ignorée`);
      return ok("ignoree");
    }
    console.error(`[helloasso] lecture de la commande ${notif.orderId} impossible : ${error.message}`);
    return Response.json({ erreur: "réessayer plus tard" }, { status: 500 });
  }

  try {
    const r = await enregistrerAdhesion({ prisma, order, config });
    if (r.resultat === "creee") {
      console.log(`[helloasso] adhérent ${r.adherentId} créé (${masquerEmail(r.email)}, commande ${r.orderId})`);
      // Mail de bienvenue après la réponse : HelloAsso n'attend pas l'envoi, et
      // un échec SMTP ne remet jamais en cause la création du compte.
      after(() => envoyerBienvenues(bienvenuesAEnvoyer([r])));
    } else if (r.resultat === "ignoree") {
      console.log(`[helloasso] commande ${notif.orderId} ignorée : ${r.raison}`);
    }
    // Crédits de Go compris dans l'adhésion (aussi pour un renouvellement). Une
    // panne ici répond 500 : HelloAsso rappelle, et rien n'est compté deux fois.
    const credits = await crediterAdhesion(prisma, order, config);
    if (credits > 0) console.log(`[credits] adhésion ${order.id} : ${credits} crédit(s) ajouté(s)`);
    return ok(r.resultat);
  } catch (error) {
    console.error(`[helloasso] enregistrement de la commande ${notif.orderId} impossible :`, error?.code ?? error?.message);
    return Response.json({ erreur: "réessayer plus tard" }, { status: 500 });
  }
}
