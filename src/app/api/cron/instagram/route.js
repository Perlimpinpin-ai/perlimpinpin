import { del } from "@vercel/blob";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { secretsEgaux } from "@/lib/helloasso-core";
import { envoyerAlerteInstagram } from "@/lib/instagram-alertes";
import { menageBlob, passageRobot, publicationAutorisee, verifierAlertes } from "@/lib/instagram-robot";
import { envoyerVeto, remplirFile, verifierStock } from "@/lib/instagram-remplissage";
import { dependancesRemplissage } from "@/lib/instagram-remplissage-serveur";

// Robot de publication Instagram (Cron Job Vercel, toutes les heures pile,
// « 0 * * * * », voir vercel.json). Vercel appelle en GET avec
// « Authorization: Bearer <CRON_SECRET> ». Ne fait rien hors production
// (VERCEL_ENV) ni si la publication automatique est désactivée. Sert le
// dernier créneau du jour déjà passé (10:00 et 18:00 heure de Paris par
// défaut), sans rattrapage : src/lib/instagram-robot.js.
// À chaque passage en production, ensuite :
//   - remplissage automatique de la file (si activé) : UNE fiche au plus,
//     tirée au hasard parmi les fiches publiées (src/lib/instagram-remplissage.js) ;
//     pas sur un passage qui vient de publier (durée maximale de la fonction) ;
//   - e-mail de 20h : carrousels du lendemain, avec « Retirer de la file » ;
//   - alertes « file sous le seuil » (après le dernier créneau) et « stock » ;
//   - ménage des JPEG Blob des posts publiés depuis 30 jours.
// Réponse et logs sans le jeton.

export const maxDuration = 300;

const enErreur = (quoi, valeur) => (e) => (console.error(`[instagram] ${quoi} :`, e?.code ?? e?.message), valeur);

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || cronSecret.length < 16) return Response.json({ erreur: "CRON_SECRET absente" }, { status: 503 });
  if (!secretsEgaux(request.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) return Response.json({ erreur: "non autorisé" }, { status: 401 });
  if (!publicationAutorisee()) return Response.json({ resultat: "ignore", raison: `hors production (${process.env.VERCEL_ENV ?? "local"})` });

  const alerter = (d) => envoyerAlerteInstagram(d);
  try {
    const r = await passageRobot({ prisma, alerter });
    const aPublie = r.resultat === "publie" || r.resultat === "echec";
    // Nouveau carrousel publié : ses crédits apparaissent aussitôt sur /credits-photos.
    if (r.resultat === "publie") revalidatePath("/credits-photos");
    const deps = dependancesRemplissage({ alerter });
    const remplissage = aPublie ? { resultat: "ignore", raison: "passage de publication" } : await remplirFile(deps).catch(enErreur("remplissage", { resultat: "erreur" }));
    const veto = await envoyerVeto({ prisma, alerter }).catch(enErreur("e-mail de 20h", null));
    const alertes = [
      ...(await verifierAlertes({ prisma, alerter }).catch(enErreur("alertes", []))),
      ...(await verifierStock({ prisma, fiches: deps.fiches, alerter }).catch(enErreur("stock", []))),
    ];
    const menage = await menageBlob({ prisma, supprimer: (urls) => del(urls) }).catch(enErreur("ménage Blob", 0));
    console.log(`[instagram] robot : ${r.resultat}${r.creneau ? ` (créneau ${r.creneau})` : ""}${r.raison ? ` : ${r.raison}` : ""} ; remplissage : ${remplissage.resultat}${remplissage.raison ? ` : ${remplissage.raison}` : ""}`);
    return Response.json({
      resultat: r.resultat,
      creneau: r.creneau ?? null,
      raison: r.raison ?? null,
      publication: r.publication?.id ?? null,
      manques: r.manques ?? [],
      remplissage: { resultat: remplissage.resultat, raison: remplissage.raison ?? null, ficheId: remplissage.ficheId ?? null, publication: remplissage.publication?.id ?? null, cout: remplissage.cout ?? 0 },
      veto,
      alertes,
      menage,
    });
  } catch (error) {
    console.error("[instagram] robot en erreur :", error?.code ?? error?.message);
    return Response.json({ erreur: "robot en erreur" }, { status: 500 });
  }
}
