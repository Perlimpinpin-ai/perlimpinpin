import nodemailer from "nodemailer";
import { configSmtpClub } from "./mail-bienvenue.js";
import { envoiMailAutorise } from "./envoi-mail-autorise.js";
import { echapperHtml } from "./alerte-commentaire.js";
import { libelleCreneau } from "./creneaux.js";
import { LIEN_TABLEAU_BUFFER } from "./publication-x.js";
import { libelleFormat } from "./x-formats.js";
import { libelleCourt } from "./x-court.js";

// E-mails des publications X automatiques (quatre formats), envoyés à club@perlimpinpin.ai avec la
// configuration SMTP du Club (CLUB_SMTP_*, Production seulement ; jamais
// d'envoi hors production : envoi-mail-autorise.js). Types :
//   publie   : chaque publication (ou simulation), avec son format et le texte
//              publié (les 4 tweets pour un fil), SEULEMENT si la case
//              « E-mail à chaque publication » est cochée (décochée par
//              défaut). L'avertissement « aucun post ne respectait les
//              règles » ne part plus par e-mail : pastille de l'historique ;
//   relire   : propositions à relire (une fois par jour au plus) ;
//   echec    : publication en échec ;
//   auth     : clé Buffer invalide ou compte X déconnecté (mise en pause) ;
//   vide     : file validée vide au moment d'un créneau ;
//   reserve  : réserve validée sous le seuil (une fois par jour, après 18h) ;
//   ignoree  : couple (fiche, format) refusé par les contrôles ;
//   stock    : plus aucune fiche disponible (format court : `format` = "court") ;
//   reserve_court : réserve des tweets courts sous son seuil (même moment que reserve).
// Format court : le libellé porte la variante (« Court · verdict ») ; le
// tweet de lien en réponse est montré comme 2e tweet du fil.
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

function ligneReserveCourt({ nombre, seuil, parJour }) {
  const j = parJour > 0 ? Math.floor((nombre / parJour) * 10) / 10 : 0;
  return `Tweets courts : ${pluriel(nombre, "validé")}, soit ${String(j).replace(".", ",")} jour${j > 1 ? "s" : ""} de réserve (${parJour} par jour, seuil : ${seuil}).`;
}

// → { objet, texte, html }
export function composerAlerteTweetLong({ type, erreur = "", publication = null, fiche = null, format = null, variante = null, lienEnReponse = false, court = null, raison = "", nombre = 0, seuil = 0, parJour = 4, creneau = "", jour = "", simulation = false, sansImage = false, raisonSansImage = null, avertissement = null }) {
  const qui = quiDe(publication, fiche);
  const quand = creneauDe(publication);
  const jours = parJour > 0 ? Math.floor((nombre / parJour) * 10) / 10 : 0;
  const leFormat = format ?? publication?.format ?? "tweet_long";
  const estCourt = leFormat === "court";
  const nomFormat = estCourt ? libelleCourt(variante ?? publication?.variante) : libelleFormat(leFormat);
  const filCourt = estCourt && lienEnReponse && Array.isArray(publication?.tweetsFil) && publication.tweetsFil[0]?.texte;
  const estFil = leFormat === "carte" || Boolean(filCourt);
  const nbFil = estCourt ? 2 : 4;
  const lienTweet = publication?.lienX ?? (simulation ? null : LIEN_TABLEAU_BUFFER);
  const tweetsFil = estFil && Array.isArray(publication?.tweetsFil) ? publication.tweetsFil.slice(0, nbFil - 1).map((t) => t.texte) : [];
  const textePublie = estFil ? [publication?.texte ?? "", ...tweetsFil].map((t, i) => `[${i + 1}/${nbFil}]\n${t}`).join("\n\n") : publication?.texte ?? "";
  const contenus = {
    publie: {
      objet: `${nomFormat} ${simulation ? "simulé" : "publié"}${qui ? ` : ${qui}` : ""}${sansImage ? " (sans image)" : ""}${avertissement ? " (règles non tenues)" : ""}`,
      lignes: [
        simulation ? "Mode test TWEET_LONG_DRY_RUN=1 : rien n’est parti sur X (aucun appel à Buffer)." : `${estFil ? `Fil de ${nbFil} tweets publié` : "Tweet publié"} sur X${sansImage ? ", SANS IMAGE" : ""}.`,
        ...(estCourt ? [`Format court, variante : ${variante ?? publication?.variante ?? "—"} ; lien de la fiche ${filCourt ? "en réponse (2e tweet du fil)" : "non publié (case « lien en réponse » décochée)"}.`] : []),
        ...(avertissement ? [`⚠ ${avertissement}`] : []),
        ...(sansImage ? [`Image refusée : ${raisonSansImage ?? "raison inconnue"}`] : []),
        `Format : ${nomFormat}${publication?.imageUrl ? " (avec image)" : " (sans image)"}`,
        `Fiche : ${qui || "—"}`,
        `Créneau : ${quand || "—"}`,
        ...(lienTweet ? [`${publication?.lienX ? (estFil ? "Lien du premier tweet du fil" : "Lien du tweet") : "Tableau de bord Buffer"} : ${lienTweet}`] : []),
        "",
        estFil ? "Fil publié :" : "Texte publié :",
        textePublie,
      ],
      couleur: "#111114",
    },
    relire: { objet: `${pluriel(nombre, "publication")} X à relire`, lignes: [`${pluriel(nombre, "publication")} X ${nombre > 1 ? "attendent" : "attend"} votre relecture.`, "Rien ne part sur X sans votre validation."], couleur: "#111114" },
    echec: { objet: `Publication X en échec (${nomFormat}${qui ? `, ${qui}` : ""})`, lignes: [`La publication automatique a échoué${qui ? ` pour « ${qui} »` : ""} (format ${nomFormat})${quand ? ` (${quand})` : ""}.`, "", "Message d’erreur :", erreur || "(aucun)", "", "Pas de nouvel essai sur ce créneau ; le créneau suivant prend le post validé suivant."] },
    auth: { objet: "Publications X : clé Buffer invalide ou compte X déconnecté, publication en pause", lignes: ["Clé Buffer invalide ou compte X déconnecté de Buffer : vérifiez la connexion de @PerlimpinpinAI dans Buffer, ou régénérez la clé (Buffer > Settings > API) et remplacez BUFFER_API_KEY dans Vercel (Production), puis redéployez.", "", "La publication automatique a été mise en pause : réactivez-la sur la page une fois le problème réglé.", "", "Message d’erreur :", erreur || "(aucun)"] },
    vide: estCourt
      ? { objet: `Publications X : aucun tweet court validé, créneau de ${creneau} non servi`, lignes: [`Aucun tweet court validé au créneau court de ${creneau}${jour ? ` (${jour})` : ""} : rien n’a été publié (un créneau court ne sert jamais un autre format).`, "Validez des tweets courts sur la page."] }
      : { objet: `Publications X : file validée vide, créneau de ${creneau} non servi`, lignes: [`Aucun post validé au créneau de ${creneau}${jour ? ` (${jour})` : ""} : rien n’a été publié.`, "Validez des propositions sur la page."] },
    reserve: { objet: `Publications X : plus que ${pluriel(nombre, "post validé")}`, lignes: [`La file validée ne contient plus que ${pluriel(nombre, "post")}, soit ${String(jours).replace(".", ",")} jour${jours > 1 ? "s" : ""} de réserve (${parJour} par jour, seuil : ${seuil}).`, ...(court ? [ligneReserveCourt(court)] : []), "Relisez et validez des propositions sur la page."] },
    reserve_court: { objet: `Publications X : plus que ${pluriel(nombre, "tweet court validé")}`, lignes: [ligneReserveCourt({ nombre, seuil, parJour }), "Relisez et validez des propositions sur la page."] },
    ignoree: { objet: `Publications X : ${nomFormat} refusé${qui ? ` (${qui})` : ""}`, lignes: [`La fiche${qui ? ` « ${qui} »` : ""} a été refusée par les contrôles pour le format ${nomFormat} : ce format ne sera plus proposé pour elle. Les autres formats restent possibles.`, "", "Raison :", raison || "(aucune)"] },
    stock: estCourt
      ? { objet: "Publications X : plus aucune fiche disponible pour les tweets courts", lignes: ["Toutes les fiches publiées sont déjà passées au format court, sont dans la file, ont été publiées sur X ces derniers jours ou ont été ignorées : le robot ne peut plus proposer de tweet court.", "Publiez de nouvelles fiches, ou remettez des fiches ignorées dans le stock."] }
      : { objet: "Publications X : plus aucune fiche disponible", lignes: ["Toutes les fiches publiées ont déjà eu chacun des formats possibles, sont dans la file ou ont été ignorées : le robot ne peut plus rien proposer.", "Publiez de nouvelles fiches, ou remettez des fiches ignorées dans le stock."] },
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
