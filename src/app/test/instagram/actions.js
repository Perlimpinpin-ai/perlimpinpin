"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { isEditor } from "@/lib/test-auth";
import { doublons, programmerCore } from "@/lib/instagram-programmation";
import { deplacer, enregistrerReglagesCore, publierMaintenantCore, reessayer, retirer } from "@/lib/instagram-robot";
import { envoyerAlerteInstagram } from "@/lib/instagram-alertes";
import { libelleCreneau, libelleDateParis } from "@/lib/instagram-horaire";
import { baseInstagram } from "@/lib/instagram-page";
import { remettreDansLeStockCore, retirerParVetoCore } from "@/lib/instagram-remplissage";

// Actions de la publication automatique Instagram : bouton « Programmer sur
// Instagram » (/test/reseaux) et page /test/instagram. Chacune revérifie
// elle-même le mode édition (isEditor) : masquer un bouton ne protège rien.

const refuse = { ok: false, erreur: "Mode édition requis." };
const nouvelId = () => `ig${randomBytes(12).toString("hex")}`;

function libelleDoublon(d) {
  if (d.statut === "publie") return `déjà publié${d.simulation ? " (simulation)" : ""}${d.publieLe ? ` le ${libelleDateParis(d.publieLe)}` : ""}`;
  return d.statut === "en_cours" ? "en cours de publication" : "déjà dans la file d’attente";
}

// Étape 1 du bouton : doublons et identifiant de la future publication.
export async function verifierAvantProgrammation({ reference }) {
  if (!(await isEditor())) return refuse;
  try {
    const liste = await doublons(prisma, String(reference ?? ""));
    return { ok: true, id: nouvelId(), doublons: liste.map(libelleDoublon) };
  } catch (error) {
    console.error("[instagram] vérification avant programmation :", error?.code ?? error?.message);
    return { ok: false, erreur: "Base indisponible (tables Instagram créées ?)." };
  }
}

// Étape 3 : création de la ligne en fin de file.
export async function programmerPublication(donnees) {
  if (!(await isEditor())) return refuse;
  try {
    const r = await programmerCore({ prisma, ...donnees, origine: "manuel", cout: 0, nbGenerations: 0 });
    if (r.erreurs) return { ok: false, erreur: r.erreurs.join(" ") };
    revalidatePath("/test/instagram");
    return { ok: true, id: r.publication.id };
  } catch (error) {
    console.error("[instagram] programmation :", error?.code ?? error?.message);
    return { ok: false, erreur: "Enregistrement impossible." };
  }
}

async function surFile(operation) {
  if (!(await isEditor())) return refuse;
  const r = await operation();
  revalidatePath("/test/instagram");
  return r.ok ? { ok: true } : { ok: false, erreur: "Action impossible (la file a changé ? rechargez la page)." };
}

export const monter = async (id) => surFile(() => deplacer(baseInstagram(prisma), id, -1));
export const descendre = async (id) => surFile(() => deplacer(baseInstagram(prisma), id, 1));
export const retirerDeLaFile = async (id) => surFile(() => retirer(baseInstagram(prisma), id));
export const reessayerPublication = async (id) => surFile(() => reessayer(baseInstagram(prisma), id, nouvelId()));
export const remettreDansLeStock = async (ficheId) => surFile(() => remettreDansLeStockCore(baseInstagram(prisma), Number(ficheId)));

// « Retirer de la file » (lien de l'e-mail de 20h, /test/instagram/retirer/<id>) :
// mode édition requis (revérifié par retirerParVetoCore) ; la fiche passe
// dans les fiches ignorées (« retirée par Arno »).
export async function retirerParVeto(id) {
  try {
    const r = await retirerParVetoCore({ prisma: baseInstagram(prisma), isEditor, id });
    if (r.ok) revalidatePath("/test/instagram");
    return r.ok ? { ok: true } : { ok: false, erreur: r.erreur };
  } catch (error) {
    console.error("[instagram] retrait (veto) :", error?.code ?? error?.message);
    return { ok: false, erreur: "Base indisponible." };
  }
}

export async function enregistrerReglages(donnees) {
  if (!(await isEditor())) return refuse;
  const r = await enregistrerReglagesCore(baseInstagram(prisma), donnees);
  if (r.erreur) return { ok: false, erreur: r.erreur };
  revalidatePath("/test/instagram");
  return { ok: true };
}

// « Publier le suivant maintenant » : seulement si l'on a tapé « oui ». Le
// post est rattaché au prochain créneau libre, qu'il consomme.
export async function publierMaintenant(confirmation) {
  if (!(await isEditor())) return refuse;
  if (String(confirmation ?? "").trim().toLowerCase() !== "oui") return { ok: false, erreur: "Confirmation manquante : tapez « oui »." };
  const r = await publierMaintenantCore({ prisma, alerter: (d) => envoyerAlerteInstagram(d) });
  revalidatePath("/test/instagram");
  const creneau = r.jour ? ` (créneau ${libelleCreneau(r)})` : "";
  if (r.resultat === "publie") return { ok: true, message: `${r.publication.simulation ? "Simulation terminée (sans media_publish)" : "Publié sur Instagram"}${creneau}.` };
  return { ok: false, erreur: r.resultat === "echec" ? `Échec${creneau} : ${r.raison}` : `Rien publié : ${r.raison}.` };
}
