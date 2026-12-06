"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { isEditor } from "@/lib/test-auth";
import { deposerFicheCore, retirerFicheCore, supprimerFicheCore, supprimerFichesTraiteesCore } from "@/lib/file-attente";
import { lancerFileAttenteCore } from "@/lib/file-attente-lancer";
import { declencherFileAttente, traitementFileEnCours } from "@/lib/github";

// Actions de /test/depot. Comme pour /test, ce sont ELLES qui contrôlent l'accès
// (isEditor), pas l'affichage des boutons. Un appel par fichier : chaque envoi
// reste sous la limite de 1 Mo des actions serveur.

export async function deposerFiche(entree) {
  const resultat = await deposerFicheCore(entree ?? {}, {
    isEditor,
    prisma,
    dryRun: process.env.TEST_DRY_RUN === "1",
  });
  if (resultat.ok && !resultat.simulation) {
    // Ni contenu ni nom de la personne dans les journaux : le slug suffit.
    console.log(`[test/depot] fiche « ${resultat.slug} » mise en file (n° ${resultat.id}) le ${new Date().toISOString()}`);
    revalidatePath("/test/depot");
  }
  return resultat;
}

// « Lancer les étapes 2 et 3 » ({ slug }) ou « Traiter toute la file »
// ({ toute: true }) : déclenche le workflow GitHub traiter-file-attente.yml.
export async function lancerFileAttente(entree) {
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  const resultat = await lancerFileAttenteCore(entree ?? {}, {
    isEditor,
    prisma,
    enCoursGitHub: () => traitementFileEnCours({ token }),
    declencher: ({ fiches, max }) => declencherFileAttente({ fiches, max, token }),
    dryRun: process.env.TEST_DRY_RUN === "1",
  });
  if (resultat.ok && !resultat.simulation) {
    console.log(`[test/depot] traitement lancé (${entree?.toute ? "toute la file" : `fiche « ${entree?.slug} »`}) le ${new Date().toISOString()}`);
    revalidatePath("/test/depot");
  }
  return resultat;
}

export async function retirerFiche(id) {
  const resultat = await retirerFicheCore(id, {
    isEditor,
    prisma,
    dryRun: process.env.TEST_DRY_RUN === "1",
  });
  if (resultat.ok && !resultat.simulation) {
    console.log(`[test/depot] fiche n° ${id} retirée de la file le ${new Date().toISOString()}`);
    revalidatePath("/test/depot");
  }
  return resultat;
}

// « Supprimer » ({ slug }) : efface la ligne de la file, jamais le brouillon
// (Analyse). Refusé pour une fiche en cours de traitement.
export async function supprimerFiche(entree) {
  const resultat = await supprimerFicheCore(entree ?? {}, {
    isEditor,
    prisma,
    dryRun: process.env.TEST_DRY_RUN === "1",
  });
  if (resultat.ok && !resultat.simulation) {
    console.log(`[test/depot] fiche « ${entree?.slug} » supprimée de la file le ${new Date().toISOString()}`);
    revalidatePath("/test/depot");
  }
  return resultat;
}

// « Supprimer les fiches traitées » ({ traitees: true }) : toutes les lignes
// « traitee », et seulement elles. Les brouillons restent sur /test.
export async function supprimerFichesTraitees(entree) {
  const resultat = await supprimerFichesTraiteesCore(entree ?? {}, {
    isEditor,
    prisma,
    dryRun: process.env.TEST_DRY_RUN === "1",
  });
  if (resultat.ok && !resultat.simulation) {
    console.log(`[test/depot] ${resultat.count} fiche(s) traitée(s) supprimée(s) de la file le ${new Date().toISOString()}`);
    revalidatePath("/test/depot");
  }
  return resultat;
}
