import { cache } from "react";
import { getLiveUser } from "@/lib/live-auth";
import { getAdherent } from "@/lib/relecture-auth";
import { lireSolde } from "@/lib/go-credits";
import { prisma } from "@/lib/prisma";

// Personne connectée à PerlimpinpinGo : membre de l'équipe (compte LiveUser,
// analyses illimitées) ou adhérent du Club (session de /relectures, crédits).
//   { type: "equipe", id, email, nom }
//   { type: "adherent", id, email, nom, solde }   (solde null si illisible)
// Une session d'équipe passe en premier. null = personne (fail closed).
// ATTENTION : `id` désigne deux tables différentes selon `type`.
export const getGoUser = cache(async () => {
  const membre = await getLiveUser();
  if (membre) return { type: "equipe", ...membre };

  const adherent = await getAdherent();
  if (!adherent) return null;
  let solde = null;
  try {
    solde = await lireSolde(prisma, adherent.id);
  } catch (error) {
    console.error("[credits] solde illisible :", error?.code ?? error?.message);
  }
  return { type: "adherent", id: adherent.id, email: adherent.email, nom: adherent.pseudo ?? adherent.nom, solde };
});
