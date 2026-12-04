import nodemailer from "nodemailer";
import { configSmtpClub } from "./mail-bienvenue.js";
import { envoiMailAutorise } from "./envoi-mail-autorise.js";
import { echapperHtml } from "./alerte-commentaire.js";
import { libelleCreneau } from "./creneaux.js";
import { LIEN_TABLEAU_BUFFER } from "./publication-x.js";

// E-mails du tweet long automatique, envoyés à club@perlimpinpin.ai avec la
// configuration SMTP du Club (CLUB_SMTP_*, Production seulement ; jamais
// d'envoi hors production : envoi-mail-autorise.js). Types :
//   publie   : chaque publication (ou simulation), avec le texte publié ;
//   relire   : propositions à relire (une fois par jour au plus) ;
//   echec    : publication en échec ;
//   auth     : clé Buffer invalide ou compte X déconnecté (mise en pause) ;
//   vide     : file validée vide au moment d'un créneau ;
//   reserve  : réserve validée sous le seuil (une fois par jour, après 18h) ;
//   ignoree  : fiche ignorée après deux refus ;
//   stock    : plus aucune fiche disponible.
// Aucune clé dans ces mails (messages déjà masqués en amont).

export const DESTINATAIRE = "club@perlimpinpin.ai";
export const LIEN_PAGE = "https://perlimpinpin.ai/test/tweets";

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const jourIso = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");

function quiDe(publication, fiche) {
  const p = publication ?? fiche ?? {};
  return [p.candidat, p.titre].filter(Boolean).join(" · ") || (p.ficheId ? `fiche ${p.ficheId}` : "");
}

function creneauDe(publication) {
  if (!publication?.jourParis || !publication?.creneau) return "";
  return libelleCreneau({ jour: jourIso(publication.jourParis), creneau: publication.creneau });
}

// → { objet, texte, html }
export function composerAlerteTweetLong({ type, erreur = "", publication = null, fiche = null, raison = "", nombre = 0, seuil = 0, parJour = 2, creneau = "", jour = "", simulation = false, sansImage = false, raisonSansImage = null }) {
  const qui = quiDe(publication, fiche);
  const quand = creneauDe(publication);
  const jours = parJour > 0 ? Math.floor((nombre / parJour) * 10) / 10 : 0;
  const lienTweet = publication?.lienX ?? (simulation ? null : LIEN_TABLEAU_BUFFER);
  const contenus = {
    publie: {
      objet: `${simulation ? "Tweet long simulé" : "Tweet long publié"}${qui ? ` : ${qui}` : ""}${sansImage ? " (sans image)" : ""}`,
      lignes: [
        simulation ? "Mode test TWEET_LONG_DRY_RUN=1 : rien n’est parti sur X (aucun appel à Buffer)." : `Tweet publié sur X${sansImage ? ", SANS IMAGE" : ""}.`,
        ...(sansImage ? [`Image refusée : ${raisonSansImage ?? "raison inconnue"}`] : []),
        `Fiche : ${qui || "—"}`,
        `Créneau : ${quand || "—"}`,
        ...(lienTweet ? [`${publication?.lienX ? "Lien du tweet" : "Tableau de bord Buffer"} : ${lienTweet}`] : []),
        "",
        "Texte publié :",
        publication?.texte ?? "",
      ],
      couleur: "#111114",
    },
    relire: { objet: `${pluriel(nombre, "tweet")} à relire`, lignes: [`${pluriel(nombre, "tweet long")} ${nombre > 1 ? "attendent" : "attend"} votre relecture.`, "Rien ne part sur X sans votre validation."], couleur: "#111114" },
    echec: { objet: `Tweet long : publication en échec${qui ? ` (${qui})` : ""}`, lignes: [`La publication automatique a échoué${qui ? ` pour « ${qui} »` : ""}${quand ? ` (${quand})` : ""}.`, "", "Message d’erreur :", erreur || "(aucun)", "", "Pas de nouvel essai sur ce créneau ; le créneau suivant prend le tweet validé suivant."] },
    auth: { objet: "Tweet long : clé Buffer invalide ou compte X déconnecté, publication en pause", lignes: ["Clé Buffer invalide ou compte X déconnecté de Buffer : vérifiez la connexion de @PerlimpinpinAI dans Buffer, ou régénérez la clé (Buffer > Settings > API) et remplacez BUFFER_API_KEY dans Vercel (Production), puis redéployez.", "", "La publication automatique a été mise en pause : réactivez-la sur la page une fois le problème réglé.", "", "Message d’erreur :", erreur || "(aucun)"] },
    vide: { objet: `Tweet long : file validée vide, créneau de ${creneau} non servi`, lignes: [`Aucun tweet validé au créneau de ${creneau}${jour ? ` (${jour})` : ""} : rien n’a été publié.`, "Validez des propositions sur la page."] },
    reserve: { objet: `Tweet long : plus que ${pluriel(nombre, "tweet validé")}`, lignes: [`La file validée ne contient plus que ${pluriel(nombre, "tweet")}, soit ${String(jours).replace(".", ",")} jour${jours > 1 ? "s" : ""} de réserve (seuil : ${seuil}).`, "Relisez et validez des propositions sur la page."] },
    ignoree: { objet: `Tweet long : fiche ignorée${qui ? ` (${qui})` : ""}`, lignes: [`La fiche${qui ? ` « ${qui} »` : ""} a été refusée deux fois par les contrôles : elle ne sera plus proposée.`, "", "Raison :", raison || "(aucune)", "", "« Remettre dans le stock » sur la page la rend de nouveau disponible."] },
    stock: { objet: "Tweet long : plus aucune fiche disponible", lignes: ["Toutes les fiches publiées ont déjà eu un tweet long, sont dans la file ou ont été ignorées : le robot ne peut plus rien proposer.", "Publiez de nouvelles fiches, ou remettez des fiches ignorées dans le stock."] },
  };
  const c = contenus[type] ?? contenus.echec;
  const objet = c.objet.replace(/[\r\n]+/g, " ");
  const texte = [...c.lignes, "", `Page de suivi : ${LIEN_PAGE}`, ""].join("\n");
  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;background:#EEECE8;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111114">
<div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-top:6px solid ${c.couleur ?? "#D93025"};padding:24px">
<h1 style="margin:0 0 16px;font-size:20px">${echapperHtml(objet)}</h1>
<div style="white-space:pre-wrap;margin:0 0 24px">${echapperHtml(c.lignes.join("\n"))}</div>
<a href="${LIEN_PAGE}" style="display:inline-block;background:#111114;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:6px">Ouvrir /test/tweets</a>
</div></body></html>`;
  return { objet, texte, html };
}

// Ne lève jamais d'exception. → { statut: "envoye" | "non-configure" | "bloque-hors-production" | "echec" }
export async function envoyerAlerteTweetLong(donnees, { env = process.env, creerTransport = (c) => nodemailer.createTransport(c), log = console } = {}) {
  try {
    const config = configSmtpClub(env);
    if (!config) {
      log.log("[tweet-long] SMTP absent : pas d'e-mail");
      return { statut: "non-configure" };
    }
    if (!envoiMailAutorise(env)) {
      log.log("[tweet-long] hors production : pas d'e-mail");
      return { statut: "bloque-hors-production" };
    }
    const mail = composerAlerteTweetLong(donnees);
    await creerTransport(config).sendMail({ from: `"Perlimpinpin" <${config.auth.user}>`, to: DESTINATAIRE, subject: mail.objet, text: mail.texte, html: mail.html });
    log.log(`[tweet-long] e-mail envoyé (${donnees?.type})`);
    return { statut: "envoye" };
  } catch (e) {
    const erreur = `${e?.code ?? "erreur"}${e?.responseCode ? ` ${e.responseCode}` : ""}`;
    log.error(`[tweet-long] échec de l'envoi de l'e-mail : ${erreur}`);
    return { statut: "echec", erreur };
  }
}
