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
//   - file vide au moment d'un créneau ;
//   - après chaque publication (lien du post, fiche, origine manuel/auto) ;
//   - remplissage automatique (src/lib/instagram-remplissage.js) : relecture
//     de 20h (carrousels du lendemain, lien « Retirer de la file »), fiche
//     ignorée (avec la raison), stock sous 20 (une fois par semaine au plus)
//     puis sous 6 (une fois par jour au plus), plafond de générations atteint
//     alors que la file est sous la réserve.
// Le jeton n'apparaît jamais dans ces mails (messages déjà masqués en amont).

export const DESTINATAIRE_INSTAGRAM = "club@perlimpinpin.ai";
export const LIEN_PAGE = "https://perlimpinpin.ai/test/instagram";
export const lienApercu = (id) => `${LIEN_PAGE}?apercu=${encodeURIComponent(id)}#${encodeURIComponent(id)}`;
export const lienRetirer = (id) => `${LIEN_PAGE}/retirer/${encodeURIComponent(id)}`;
const lienFiche = (ficheId) => `https://perlimpinpin.ai/test/reseaux/${ficheId}`;

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const nomCarrousel = (p) => [p?.candidat, p?.titre].filter(Boolean).join(" · ") || p?.reference || "carrousel";
const libelleOrigine = (o) => (o === "auto" ? "automatique (remplissage de la file)" : "manuelle (bouton « Programmer sur Instagram »)");
const heure = (creneau) => String(creneau ?? "").replace(/:00$/, "h");
const jourLong = (jour) => (jour ? new Date(`${jour}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" }) : "demain");

const bouton = `<a href="${LIEN_PAGE}" style="display:inline-block;background:#111114;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:6px">Ouvrir /test/instagram</a>`;

// E-mail de 20h (droit de veto) : une ligne par carrousel prévu le lendemain,
// avec la vignette de couverture, le titre, l'aperçu et « Retirer de la file ».
function composerVeto({ jour, carrousels = [] }) {
  const n = carrousels.length;
  const objet = n ? `Instagram : ${pluriel(n, "carrousel")} prévu${n > 1 ? "s" : ""} ${jourLong(jour)}` : `Instagram : aucun carrousel prévu ${jourLong(jour)}`;
  const intro = n
    ? "Un carrousel ne convient pas ? « Retirer de la file » (mode édition de /test requis) : il ne sera pas publié et sa fiche ne sera plus tirée."
    : "La file d’attente ne prévoit rien pour demain.";
  const lignes = carrousels.flatMap((c) => [`${heure(c.creneau)} · ${nomCarrousel(c)} (${c.origine === "auto" ? "auto" : "manuel"})`, `  Aperçu : ${lienApercu(c.id)}`, `  Retirer de la file : ${lienRetirer(c.id)}`, ""]);
  const texte = [intro, "", ...lignes, `Page de suivi : ${LIEN_PAGE}`, ""].join("\n");
  const cartes = carrousels
    .map(
      (c) => `<tr><td style="padding:12px 0;border-top:1px solid #E5E3DE;vertical-align:top;width:120px">${
        c.couverture ? `<a href="${echapperHtml(lienApercu(c.id))}"><img src="${echapperHtml(c.couverture)}" width="108" height="135" alt="Couverture" style="display:block;border-radius:4px;border:1px solid #E5E3DE"></a>` : ""
      }</td><td style="padding:12px 0 12px 12px;border-top:1px solid #E5E3DE;vertical-align:top">
<div style="font-weight:bold">${echapperHtml(heure(c.creneau))} · ${echapperHtml(nomCarrousel(c))}</div>
<div style="color:#55534E;font-size:13px;margin:2px 0 10px">${c.origine === "auto" ? "Ajouté par le robot" : "Programmé à la main"}</div>
<a href="${echapperHtml(lienApercu(c.id))}" style="color:#111114;margin-right:16px">Aperçu des slides</a>
<a href="${echapperHtml(lienRetirer(c.id))}" style="color:#D93025;font-weight:bold">Retirer de la file</a></td></tr>`,
    )
    .join("\n");
  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;background:#EEECE8;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111114">
<div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-top:6px solid #111114;padding:24px">
<h1 style="margin:0 0 8px;font-size:20px">${echapperHtml(objet)}</h1>
<p style="margin:0 0 12px;color:#55534E">${echapperHtml(intro)}</p>
${n ? `<table role="presentation" style="width:100%;border-collapse:collapse">${cartes}</table>` : ""}
<p style="margin:16px 0 0">${bouton}</p>
</div></body></html>`;
  return { objet, texte, html };
}

// { objet, texte, html } ; `type` : "echec" | "jeton" | "file" | "vide" |
// "publie" | "veto" | "ignoree" | "stock" | "stockBas" | "plafond".
export function composerAlerteInstagram(donnees) {
  const { type, erreur = "", publication = null, nombre = 0, seuil = 0, parJour = 2, creneau = "", jour = "", fiche = null, raison = "", jours = 0, plafond = 0, enFile = 0, reserve = 0 } = donnees ?? {};
  if (type === "veto") return composerVeto(donnees);
  const qui = publication ? nomCarrousel(publication) : "";
  const joursFile = parJour > 0 ? Math.floor((nombre / parJour) * 10) / 10 : 0;
  const nomFiche = fiche ? [fiche.candidat, fiche.titre].filter(Boolean).join(" · ") || `fiche ${fiche.ficheId}` : "";
  const contenus = {
    echec: { objet: `Instagram : publication en échec${qui ? ` (${qui})` : ""}`, lignes: [`La publication automatique a échoué${qui ? ` pour « ${qui} »` : ""}${publication?.creneau ? ` (créneau de ${publication.creneau})` : ""}.`, "", "Message d’erreur :", erreur || "(aucun)", "", "Pas de nouvel essai sur ce créneau ; le créneau suivant prend le carrousel suivant de la file. « Réessayer » sur la page remet ce carrousel en tête de file."] },
    jeton: { objet: "Instagram : jeton Instagram invalide, publication en pause", lignes: ["Jeton Instagram invalide : à régénérer dans le portefeuille business (Meta Business Suite > Paramètres > Utilisateurs système), puis à remplacer dans INSTAGRAM_TOKEN (Vercel, Production) et à redéployer.", "", "La publication automatique a été mise en pause : réactivez-la sur la page une fois le jeton remplacé.", "", "Message d’erreur :", erreur || "(aucun)"] },
    file: { objet: `Instagram : plus que ${pluriel(nombre, "carrousel")} en attente`, lignes: [`La file d’attente ne contient plus que ${pluriel(nombre, "carrousel")}, soit ${String(joursFile).replace(".", ",")} jour${joursFile > 1 ? "s" : ""} de réserve (seuil : ${seuil}).`, "Programmez-en d’autres depuis /test/reseaux."] },
    vide: { objet: `Instagram : file vide, créneau de ${creneau} non servi`, lignes: [`La file d’attente était vide au créneau de ${creneau}${jour ? ` (${jour})` : ""} : rien n’a été publié.`, "Programmez des carrousels depuis /test/reseaux."] },
    publie: {
      objet: `Instagram : ${publication?.simulation ? "publication simulée" : "carrousel publié"}${qui ? ` (${qui})` : ""}`,
      lignes: [
        `${publication?.simulation ? "Simulation (INSTAGRAM_DRY_RUN=1, sans media_publish)" : "Carrousel publié sur Instagram"}${publication?.creneau ? ` au créneau de ${publication.creneau}` : ""}.`,
        "",
        `Post : ${publication?.permalink ?? "(lien indisponible)"}`,
        `Fiche : ${qui || "(sans fiche)"}${publication?.ficheId ? ` (${lienFiche(publication.ficheId)})` : ""}`,
        `Origine : ${libelleOrigine(publication?.origine)}`,
      ],
    },
    ignoree: { objet: `Instagram : fiche ignorée par le remplissage automatique${nomFiche ? ` (${nomFiche})` : ""}`, lignes: [`Le robot ne tirera plus « ${nomFiche} »${fiche?.ficheId ? ` (${lienFiche(fiche.ficheId)})` : ""}.`, "", "Raison :", raison || "(aucune)", "", "« Remettre dans le stock » sur la page la rend de nouveau éligible (après correction)."] },
    stock: { objet: `Instagram : plus que ${pluriel(nombre, "fiche")} dans le stock`, lignes: [`Le stock du remplissage automatique ne compte plus que ${pluriel(nombre, "fiche")} jamais publiée${nombre > 1 ? "s" : ""} sur Instagram, soit environ ${pluriel(jours, "jour")} à ${parJour} par jour (alerte sous ${seuil}, une fois par semaine au plus).`, "Publiez de nouvelles fiches sur le site ou remettez des fiches ignorées dans le stock."] },
    stockBas: { objet: `Instagram : stock presque vide (${pluriel(nombre, "fiche")})`, lignes: [`Il ne reste que ${pluriel(nombre, "fiche")} à tirer pour le remplissage automatique, soit environ ${pluriel(jours, "jour")} (alerte sous ${seuil}, une fois par jour au plus).`, "Sans nouvelle fiche, la file se videra et des créneaux ne seront pas servis."] },
    plafond: { objet: `Instagram : plafond de ${plafond} générations atteint`, lignes: [`Le remplissage automatique a atteint son plafond de ${plafond} générations (appels à Claude) pour aujourd’hui, alors que la file ne compte que ${pluriel(enFile, "carrousel")} en attente (réserve visée : ${reserve}).`, "Il reprendra demain. Pour aller plus vite : relever le plafond sur la page, ou programmer des carrousels à la main."] },
  };
  const c = contenus[type] ?? contenus.echec;
  const objet = c.objet.replace(/[\r\n]+/g, " ");
  const texte = [...c.lignes, "", `Page de suivi : ${LIEN_PAGE}`, ""].join("\n");
  const couleur = type === "publie" ? "#1E8E3E" : "#D93025";
  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;background:#EEECE8;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111114">
<div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-top:6px solid ${couleur};padding:24px">
<h1 style="margin:0 0 16px;font-size:20px">${echapperHtml(objet)}</h1>
<div style="white-space:pre-wrap;margin:0 0 24px">${echapperHtml(c.lignes.join("\n"))}</div>
${bouton}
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
