import nodemailer from "nodemailer";
import { configSmtpClub } from "./mail-bienvenue.js";
import { envoiMailAutorise } from "./envoi-mail-autorise.js";
import { echapperHtml } from "./alerte-commentaire.js";

// Alertes e-mail de la publication automatique Instagram, envoyées à
// club@perlimpinpin.ai avec la configuration SMTP du Club (CLUB_SMTP_*,
// Production seulement ; jamais d'envoi hors production : envoi-mail-autorise.js).
//   - publication en échec (message d'erreur, lien vers /test/instagram) ;
//   - jeton invalide (erreur 190), avec mise en pause automatique ;
//   - file sous le seuil (une fois par jour au plus, après le dernier créneau) ;
//   - file vide au moment d'un créneau.
// Le jeton n'apparaît jamais dans ces mails (messages déjà masqués en amont).

export const DESTINATAIRE_INSTAGRAM = "club@perlimpinpin.ai";
export const LIEN_PAGE = "https://perlimpinpin.ai/test/instagram";

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;

// { objet, texte, html } ; `type` : "echec" | "jeton" | "file" | "vide".
export function composerAlerteInstagram({ type, erreur = "", publication = null, nombre = 0, seuil = 0, parJour = 2, creneau = "", jour = "" }) {
  const qui = publication ? [publication.candidat, publication.titre].filter(Boolean).join(" · ") || publication.reference : "";
  const jours = parJour > 0 ? Math.floor((nombre / parJour) * 10) / 10 : 0;
  const contenus = {
    echec: { objet: `Instagram : publication en échec${qui ? ` (${qui})` : ""}`, lignes: [`La publication automatique a échoué${qui ? ` pour « ${qui} »` : ""}${publication?.creneau ? ` (créneau de ${publication.creneau})` : ""}.`, "", "Message d’erreur :", erreur || "(aucun)", "", "Pas de nouvel essai sur ce créneau ; le créneau suivant prend le carrousel suivant de la file. « Réessayer » sur la page remet ce carrousel en tête de file."] },
    jeton: { objet: "Instagram : jeton Instagram invalide, publication en pause", lignes: ["Jeton Instagram invalide : à régénérer dans le portefeuille business (Meta Business Suite > Paramètres > Utilisateurs système), puis à remplacer dans INSTAGRAM_TOKEN (Vercel, Production) et à redéployer.", "", "La publication automatique a été mise en pause : réactivez-la sur la page une fois le jeton remplacé.", "", "Message d’erreur :", erreur || "(aucun)"] },
    file: { objet: `Instagram : plus que ${pluriel(nombre, "carrousel")} en attente`, lignes: [`La file d’attente ne contient plus que ${pluriel(nombre, "carrousel")}, soit ${String(jours).replace(".", ",")} jour${jours > 1 ? "s" : ""} de réserve (seuil : ${seuil}).`, "Programmez-en d’autres depuis /test/reseaux."] },
    vide: { objet: `Instagram : file vide, créneau de ${creneau} non servi`, lignes: [`La file d’attente était vide au créneau de ${creneau}${jour ? ` (${jour})` : ""} : rien n’a été publié.`, "Programmez des carrousels depuis /test/reseaux."] },
  };
  const c = contenus[type] ?? contenus.echec;
  const objet = c.objet.replace(/[\r\n]+/g, " ");
  const texte = [...c.lignes, "", `Page de suivi : ${LIEN_PAGE}`, ""].join("\n");
  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;background:#EEECE8;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111114">
<div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-top:6px solid #D93025;padding:24px">
<h1 style="margin:0 0 16px;font-size:20px">${echapperHtml(objet)}</h1>
<div style="white-space:pre-wrap;margin:0 0 24px">${echapperHtml(c.lignes.join("\n"))}</div>
<a href="${LIEN_PAGE}" style="display:inline-block;background:#111114;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:6px">Ouvrir /test/instagram</a>
</div></body></html>`;
  return { objet, texte, html };
}

// Ne lève jamais d'exception. → { statut: "envoye" | "non-configure" | "bloque-hors-production" | "echec" }
export async function envoyerAlerteInstagram(donnees, { env = process.env, creerTransport = (c) => nodemailer.createTransport(c), log = console } = {}) {
  try {
    const config = configSmtpClub(env);
    if (!config) {
      log.log("[instagram] SMTP absent : pas d'e-mail d'alerte");
      return { statut: "non-configure" };
    }
    if (!envoiMailAutorise(env)) {
      log.log("[instagram] hors production : pas d'e-mail d'alerte");
      return { statut: "bloque-hors-production" };
    }
    const mail = composerAlerteInstagram(donnees);
    await creerTransport(config).sendMail({ from: `"Perlimpinpin" <${config.auth.user}>`, to: DESTINATAIRE_INSTAGRAM, subject: mail.objet, text: mail.texte, html: mail.html });
    log.log(`[instagram] alerte envoyée (${donnees?.type})`);
    return { statut: "envoye" };
  } catch (e) {
    const erreur = `${e?.code ?? "erreur"}${e?.responseCode ? ` ${e.responseCode}` : ""}`;
    log.error(`[instagram] échec de l'envoi de l'alerte : ${erreur}`);
    return { statut: "echec", erreur };
  }
}
