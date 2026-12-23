"use server";

import { getGoUser } from "@/lib/go-auth";
import { CENTIMES_PAR_CREDIT, quantiteValide, urlCgv } from "@/lib/go-credits-core";
import { createCheckoutIntent } from "@/lib/helloasso";
import { lireConfigHelloasso } from "@/lib/helloasso-core";
import { urlSite } from "@/lib/mot-de-passe-oublie-core";
import { prisma } from "@/lib/prisma";

const INDISPONIBLE = "Le paiement est indisponible pour le moment. Réessayez plus tard : rien n'a été débité.";

// Prépare le paiement chez HelloAsso et renvoie l'adresse où aller payer. Le
// montant est calculé ici, jamais reçu du navigateur. Aucun crédit n'est ajouté
// à ce stade : voir traiterAchat (src/lib/go-credits.js).
export async function acheterCredits(_etat, formData) {
  const user = await getGoUser();
  if (user?.type !== "adherent") return { error: "Connectez-vous avec votre compte du Club." };
  const credits = quantiteValide(formData.get("credits"));
  if (!credits) return { error: "Choisissez un nombre de crédits entre 1 et 100." };
  const config = lireConfigHelloasso();
  if (!config || !urlCgv()) return { error: INDISPONIBLE };
  if (formData.get("cgv") !== "on") return { error: "Acceptez les conditions générales de vente pour continuer." };

  const montantCentimes = credits * CENTIMES_PAR_CREDIT;
  const page = new URL("/live/credits", urlSite()).toString();
  try {
    const intention = await createCheckoutIntent(config, {
      centimes: montantCentimes,
      libelle: `${credits} crédit${credits > 1 ? "s" : ""} PerlimpinpinGo`,
      retour: `${page}?paiement=retour`,
      erreur: `${page}?paiement=erreur`,
      abandon: page,
      metadata: { adherentId: user.id, credits },
    });
    // Enregistré AVANT de partir payer : sans cette ligne, on n'envoie pas la personne
    await prisma.achatCredits.create({
      data: { adherentId: user.id, credits, montantCentimes, checkoutIntentId: intention.id },
    });
    return { ok: true, url: intention.redirectUrl };
  } catch (error) {
    console.error("[credits] préparation du paiement impossible :", error?.code ?? error?.message);
    return { error: INDISPONIBLE };
  }
}
