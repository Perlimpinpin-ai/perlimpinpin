"use server";

import { revalidatePath } from "next/cache";
import { isEditor } from "@/lib/test-auth";
import { dependancesServeur } from "@/lib/tweet-long-auto-serveur";
import { baseDemonstration, demoActive, fichesDemo } from "@/lib/tweet-long-auto-page";
import {
  autreVarianteCore,
  deplacerCore,
  enregistrerReglagesCore,
  ignorerFicheCore,
  modifierCore,
  preparerCore,
  preparerCourtsCore,
  publierMaintenantCore,
  rechargerCore,
  regenererCore,
  rejeterCore,
  remettreDansLeStockCore,
  renvoyerEnRelectureCore,
  toutValiderCore,
  validerCore,
} from "@/lib/tweet-long-auto";
import { libelleCreneau } from "@/lib/creneaux";

// Actions de /test/tweets (« Publications X », quatre formats). Chacune revérifie elle-même le mode édition
// (isEditor) : masquer un bouton ne protège rien. Démonstration locale
// (TWEET_LONG_DEMO=1, hors Vercel) : base en mémoire, rien n'est écrit.

const refuse = { ok: false, erreur: "Mode édition requis." };
const PAGE = "/test/tweets";

function deps() {
  if (demoActive()) return { prisma: baseDemonstration(), fiches: fichesDemo, demo: true, cleConfiguree: false, publier: async () => ({}), publierFil: async () => ({}), alerter: async () => {}, appelerClaudeCourt: async () => ({}), lirePromptCourt: async () => "" };
  return dependancesServeur();
}

async function action(fn) {
  if (!(await isEditor())) return refuse;
  try {
    const r = await fn(deps());
    revalidatePath(PAGE);
    return r;
  } catch (error) {
    console.error("[tweet-long] action :", error?.code ?? error?.message);
    return { ok: false, erreur: error?.code === "P2021" || error?.code === "P2022" ? "Tables ou colonnes des publications X absentes (migration à appliquer)." : "Action impossible (base indisponible ?)." };
  }
}

const simple = (r) => (r.ok ? { ok: true } : { ok: false, erreur: "Action impossible (la file a changé ? rechargez la page)." });

// `contenu` : le corps (tweet long, chiffre, tient) ou la liste des 4 tweets (carte).
export const modifierTweet = async (id, contenu) => action((d) => modifierCore(d, String(id), Array.isArray(contenu) ? contenu.slice(0, 4).map((t) => String(t ?? "")) : String(contenu ?? "")));
export const validerTweet = async (id) => action((d) => validerCore(d, String(id)));
export const regenererTweet = async (id) => action((d) => regenererCore(d, String(id)));
export const autreVariante = async (id) => action((d) => autreVarianteCore(d, String(id)));
export const rechargerTweet = async (id) => action((d) => rechargerCore(d, String(id)));
export const rejeterTweet = async (id) => action((d) => rejeterCore(d, String(id)));
export const ignorerFiche = async (id) => action((d) => ignorerFicheCore(d, String(id)));
export const toutValider = async (confirmation) => action((d) => toutValiderCore(d, confirmation));
export const monter = async (id) => action(async (d) => simple(await deplacerCore(d.prisma, String(id), -1)));
export const descendre = async (id) => action(async (d) => simple(await deplacerCore(d.prisma, String(id), 1)));
export const renvoyerEnRelecture = async (id) => action(async (d) => simple(await renvoyerEnRelectureCore(d.prisma, String(id))));
export const remettreDansLeStock = async (ficheId) => action(async (d) => simple(await remettreDansLeStockCore(d.prisma, Number(ficheId))));

export async function enregistrerReglages(donnees) {
  return action(async (d) => {
    const r = await enregistrerReglagesCore(d.prisma, donnees);
    return r.erreur ? { ok: false, erreur: r.erreur } : { ok: true };
  });
}

export async function preparerMaintenant() {
  return action(async (d) => {
    const r = await preparerCore(d, { manuel: true });
    // Puis les tweets courts (au plus 2, un appel à Claude chacun).
    const c = await preparerCourtsCore(d, { manuel: true });
    const courts = c.creees.length ? ` + ${c.creees.length} tweet${c.creees.length > 1 ? "s" : ""} court${c.creees.length > 1 ? "s" : ""}` : c.raison ? ` ; tweets courts : ${c.raison}` : "";
    if (r.creees.length || c.creees.length) return { ok: true, message: `${r.creees.length} proposition${r.creees.length > 1 ? "s" : ""} préparée${r.creees.length > 1 ? "s" : ""}${r.raison ? ` (${r.raison})` : ""}${courts}.` };
    return { ok: false, erreur: `Rien de préparé : ${r.raison ?? "aucune fiche retenue"}${r.rejetes.length ? ` ; ${r.rejetes.length} couple(s) fiche-format refusé(s) par les contrôles` : ""}${courts}.` };
  });
}

// « Publier le suivant maintenant » : seulement si l'on a tapé « oui ».
export async function publierMaintenant(confirmation) {
  if (String(confirmation ?? "").trim().toLowerCase() !== "oui") return { ok: false, erreur: "Confirmation manquante : tapez « oui »." };
  return action(async (d) => {
    const r = await publierMaintenantCore(d);
    const creneau = r.jour ? ` (créneau ${libelleCreneau(r)})` : "";
    if (r.resultat === "publie" || r.resultat === "simule") return { ok: true, message: `${r.resultat === "simule" ? "Simulation terminée (sans Buffer)" : "Publié sur X"}${creneau}.` };
    return { ok: false, erreur: r.resultat === "echec" ? `Échec${creneau} : ${r.raison}` : `Rien publié : ${r.raison}.` };
  });
}
