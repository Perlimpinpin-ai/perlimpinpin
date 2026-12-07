import { FORMAT_RECIT } from "./recit.js";
import { empreinteFiche } from "./recit-generation.js";
import { RELANCES_MAX_PAR_JOUR_DEFAUT } from "./budgets-carrousel.js";
import { blocageProgrammation } from "./instagram-controles.js";
import { programmerCore } from "./instagram-programmation.js";
import { fileAttente, lireReglages, planning } from "./instagram-robot.js";
import { dateDuJour, jourDeDate, jourParis, normaliserCreneaux, partiesParis } from "./instagram-horaire.js";

// Remplissage automatique de la file Instagram : le robot horaire
// (/api/cron/instagram, après la partie publication) ajoute lui-même des
// carrousels détaillés, tirés au hasard parmi les fiches déjà publiées sur le
// site. Arno garde un droit de veto : e-mail de 20h avec les carrousels du
// lendemain et un lien « Retirer de la file » (/test/instagram/retirer).
//
//   - Seulement si InstagramReglages.remplissageAuto ; UNE fiche au plus par
//     passage, tant que la file compte moins de `reserveCible` carrousels en
//     attente (4 par défaut : chaque carrousel automatique entre au moins un
//     jour avant sa publication).
//   - Fiche éligible : publiée sur le site (jamais un brouillon), jamais
//     publiée sur Instagram (les simulations ne comptent pas), pas déjà dans
//     la file, pas dans InstagramFicheIgnoree.
//   - Carrousel : le carrousel détaillé existant s'il est à jour (même
//     empreinte du texte de la fiche) et sans alerte bloquante ; sinon généré
//     par la même fonction que le bouton « Générer le carrousel détaillé »
//     (genererRecitPourFicheCore, avec ses relances ciblées puis l'ajustement
//     si un texte est trop long). Alerte bloquante restante → fiche ignorée (avec la
//     raison) et arrêt du passage. Sinon JPEG, Blob, ligne origine = "auto" en
//     fin de file (les carrousels manuels gardent leur place).
//   - Plafond : `generationsMaxParJour` générations complètes (appels à
//     Claude avec la fiche, second essai compris) par jour de Paris ; au-delà,
//     on attend le lendemain. Les relances ciblées (textes trop longs
//     seulement, src/lib/budgets-carrousel.js) sont comptées à part,
//     `relancesMaxParJour` (12) par jour ; au-delà, la génération passe
//     directement à l'ajustement (police, listes).
//
// Toutes les dépendances (prisma, fiches, rendu et dépôt des slides, appel à
// Claude, horloge, e-mails, hasard) sont injectées : testé sans réseau ni base
// par scripts/instagram-remplissage.test.js. Câblage réel :
// src/lib/instagram-remplissage-serveur.js.

export const RESERVE_DEFAUT = 4;
export const GENERATIONS_MAX_DEFAUT = 6;
export const SEUIL_STOCK = 20;
export const SEUIL_STOCK_BAS = 6;
export const JOURS_ENTRE_ALERTES_STOCK = 7;
export const HEURE_VETO = 20;
export const RAISON_VETO = "retirée par Arno";
export const DANS_LA_FILE = ["en_attente", "en_cours"];

const estUnique = (error) => error?.code === "P2002";
const R = (prisma) => prisma.instagramReglages;
const arrondi = (x) => Math.round((Number(x) || 0) * 10000) / 10000;

// ─── Réglages ─────────────────────────────────────────────────────────────────

// Validation des réglages du remplissage : validerReglagesRemplissage
// (src/lib/instagram-robot.js, avec les autres réglages).
export { validerReglagesRemplissage } from "./instagram-robot.js";

// ─── Carrousel existant : à jour ? bloqué ? ──────────────────────────────────

// Le carrousel détaillé rangé dans la fiche part-il du texte actuel ?
// Empreinte du texte de la fiche (empreinteFiche, rangée à la génération) ;
// un carrousel plus ancien, sans empreinte, compte comme à jour s'il est au
// format actuel et a été généré après la dernière publication de la fiche.
export function carrouselAJour(contenu, { publieLe = null } = {}) {
  const r = contenu?.reseaux_recit;
  if (!r || r.format !== FORMAT_RECIT) return false;
  if (r.empreinteFiche) return r.empreinteFiche === empreinteFiche(contenu);
  if (!r.genereLe) return false;
  return !publieLe || new Date(r.genereLe).getTime() >= new Date(publieLe).getTime();
}

// Alerte bloquante d'un carrousel détaillé (recitDe, src/lib/carrousel-serveur.js) :
// celle qui bloque le zip (texte trop long), un
// avertissement fort (papier ou grain absent), une couverture sans photo
// détourée (sans transparence : vignette à la place), puis les limites de
// l'API Instagram. → texte, ou null.
export function blocageCarrousel(recit) {
  if (!recit?.slides?.length) return "Carrousel détaillé vide.";
  if (recit.blocageArchive) return recit.blocageArchive;
  const fort = (recit.avertissements ?? []).find((a) => a.fort);
  if (fort) return fort.message;
  const photo = (recit.avertissements ?? []).find((a) => a.cle === "photo");
  if (photo) return `Couverture sans photo détourée (transparence) : ${photo.message}`;
  return blocageProgrammation({ blocage: null, legende: recit.legende, nombreSlides: recit.slides.length });
}

// ─── Éligibilité et tirage ───────────────────────────────────────────────────

// Fiches à ne pas tirer : dans la file, publiées sur Instagram (hors
// simulations), ignorées.
export async function fichesExclues(prisma) {
  const [lignes, ignorees] = await Promise.all([
    prisma.instagramPublication.findMany({ where: { OR: [{ statut: { in: DANS_LA_FILE } }, { statut: "publie", simulation: false }] } }),
    prisma.instagramFicheIgnoree.findMany({}),
  ]);
  return new Set([...lignes.map((l) => l.ficheId), ...ignorees.map((i) => i.ficheId)].filter((id) => Number.isInteger(id)));
}

// fiches : [{ ficheId, candidat, titre, publieLe }] (publiées sur le site seulement).
export async function fichesEligibles(prisma, fiches) {
  const exclues = await fichesExclues(prisma);
  return fiches.filter((f) => Number.isInteger(f.ficheId) && !exclues.has(f.ficheId));
}

// Tirage au hasard (fonction pure). Règles, relâchées dans cet ordre plutôt
// que de laisser un créneau vide :
//   1. pas le même candidat que le carrousel juste avant dans la file ;
//   2. pas le même candidat sur les deux créneaux du même jour.
// contexte : { avant: candidat | null, memeJour: Set de candidats }.
export function tirerFiche(eligibles, { avant = null, memeJour = new Set() } = {}, alea = Math.random) {
  const paliers = [(f) => f.candidat !== avant && !memeJour.has(f.candidat), (f) => !memeJour.has(f.candidat), () => true];
  for (const ok of paliers) {
    const liste = eligibles.filter(ok);
    if (liste.length) return liste[Math.min(liste.length - 1, Math.floor(alea() * liste.length))];
  }
  return null;
}

// Contexte du tirage : candidat du carrousel juste avant (dernier de la file,
// sinon dernier publié) et candidats déjà prévus le jour du créneau que
// prendra le nouveau carrousel.
export async function contexteTirage(prisma, { reglages, maintenant = new Date() }) {
  const file = await fileAttente(prisma);
  const creneaux = await planning({ prisma, reglages, file: [...file, { id: "nouveau" }], maintenant });
  const cible = creneaux[file.length] ?? null;
  const memeJour = new Set();
  if (cible) {
    file.forEach((p, i) => {
      if (creneaux[i]?.jour === cible.jour && p.candidat) memeJour.add(p.candidat);
    });
    const servis = await prisma.instagramPublication.findMany({ where: { jourParis: dateDuJour(cible.jour), statut: { in: ["en_cours", "publie"] } } });
    for (const s of servis) if (s.candidat) memeJour.add(s.candidat);
  }
  let avant = file.at(-1)?.candidat ?? null;
  if (!file.length) {
    const dernier = await prisma.instagramPublication.findFirst({ where: { statut: { in: ["en_cours", "publie"] } }, orderBy: { tenteLe: "desc" } });
    avant = dernier?.candidat ?? null;
  }
  return { avant, memeJour, cible };
}

// ─── Plafond de générations (appels à Claude) par jour de Paris ─────────────

export const generationsDuJour = (reglages, jour) => (reglages.generationsJour === jour ? reglages.generationsCompte ?? 0 : 0);
export const relancesDuJour = (reglages, jour) => (reglages.relancesJour === jour ? reglages.relancesCompte ?? 0 : 0);
export { RELANCES_MAX_PAR_JOUR_DEFAUT };
export const coutDuJour = (reglages, jour) => (reglages.generationsJour === jour ? reglages.coutJour ?? 0 : 0);

// Réserve un appel à Claude : true si le plafond du jour le permet. Écriture
// conditionnelle sur la valeur lue (deux robots ne dépassent pas le plafond).
export async function prendreGeneration(prisma, jour) {
  for (let essai = 0; essai < 5; essai++) {
    const r = await lireReglages(prisma);
    const n = generationsDuJour(r, jour);
    if (n >= r.generationsMaxParJour) return false;
    const where = r.generationsJour === jour ? { id: 1, generationsJour: jour, generationsCompte: n } : { id: 1, generationsJour: r.generationsJour ?? null, generationsCompte: r.generationsCompte ?? 0 };
    const nouveauJour = r.generationsJour !== jour ? { coutJour: 0 } : {};
    const maj = await R(prisma).updateMany({ where, data: { generationsJour: jour, generationsCompte: n + 1, ...nouveauJour } });
    if (maj.count === 1) return true;
  }
  return false;
}

// Réserve une relance ciblée : true si le plafond du jour le permet (compteur
// à part des générations, même écriture conditionnelle).
export async function prendreRelance(prisma, jour) {
  for (let essai = 0; essai < 5; essai++) {
    const r = await lireReglages(prisma);
    const n = relancesDuJour(r, jour);
    if (n >= (r.relancesMaxParJour ?? RELANCES_MAX_PAR_JOUR_DEFAUT)) return false;
    const where = r.relancesJour === jour ? { id: 1, relancesJour: jour, relancesCompte: n } : { id: 1, relancesJour: r.relancesJour ?? null, relancesCompte: r.relancesCompte ?? 0 };
    const maj = await R(prisma).updateMany({ where, data: { relancesJour: jour, relancesCompte: n + 1 } });
    if (maj.count === 1) return true;
  }
  return false;
}

async function ajouterCout(prisma, jour, cout) {
  if (!cout) return;
  for (let essai = 0; essai < 5; essai++) {
    const r = await lireReglages(prisma);
    if (r.generationsJour !== jour) return;
    const maj = await R(prisma).updateMany({ where: { id: 1, generationsJour: jour, coutJour: r.coutJour ?? 0 }, data: { coutJour: arrondi((r.coutJour ?? 0) + cout) } });
    if (maj.count === 1) return;
  }
}

// Marque un e-mail « une fois par jour » (champ de réglages) : true si c'est
// le premier du jour.
async function marquerJour(prisma, champ, jour) {
  const r = await R(prisma).updateMany({ where: { id: 1, OR: [{ [champ]: null }, { [champ]: { not: jour } }] }, data: { [champ]: jour } });
  return r.count === 1;
}

// ─── Fiches ignorées ─────────────────────────────────────────────────────────

export async function ignorerFiche(prisma, { ficheId, candidat = null, titre = null }, raison, maintenant = new Date()) {
  try {
    await prisma.instagramFicheIgnoree.create({ data: { ficheId, candidat, titre, raison: String(raison).slice(0, 1000), creeLe: maintenant } });
    return true;
  } catch (error) {
    if (estUnique(error)) return false;
    throw error;
  }
}

// « Remettre dans le stock » (/test/instagram).
export async function remettreDansLeStockCore(prisma, ficheId) {
  if (!Number.isInteger(ficheId)) return { ok: false };
  const r = await prisma.instagramFicheIgnoree.deleteMany({ where: { ficheId } });
  return { ok: r.count > 0 };
}

// Fiches ignorées pour un texte trop long (avant les budgets par champ et
// les relances ciblées) : celles que scripts/instagram-remettre-ignorees.js
// remet dans le stock. Jamais une fiche retirée à la main (RAISON_VETO).
export const RAISON_TEXTE_TROP_LONG = /texte trop long/i;
export function ignoreesTexteTropLong(ignorees) {
  return ignorees.filter((i) => i.raison !== RAISON_VETO && RAISON_TEXTE_TROP_LONG.test(String(i.raison ?? "")));
}

// Remise dans le stock des fiches ignorées pour un texte trop long :
// simulation par défaut (rien n'est écrit) ; `appliquer` : suppression de
// leurs lignes InstagramFicheIgnoree, une par une, raison revérifiée.
// → { aRemettre: [lignes], gardees: [lignes], remises: n }
export async function remettreIgnoreesCore(prisma, { appliquer = false } = {}) {
  const ignorees = await prisma.instagramFicheIgnoree.findMany({ orderBy: { creeLe: "asc" } });
  const aRemettre = ignoreesTexteTropLong(ignorees);
  const gardees = ignorees.filter((i) => !aRemettre.includes(i));
  let remises = 0;
  if (appliquer) {
    for (const i of aRemettre) {
      const r = await prisma.instagramFicheIgnoree.deleteMany({ where: { ficheId: i.ficheId, raison: i.raison } });
      remises += r.count;
    }
  }
  return { aRemettre, gardees, remises };
}

// « Retirer de la file » (lien de l'e-mail de 20h) : réservé au mode
// édition ; le carrousel passe à « retire » et sa fiche ne sera plus tirée.
export async function retirerParVetoCore({ prisma, isEditor, id, maintenant = new Date() }) {
  if (!(await isEditor())) return { ok: false, erreur: "Mode édition requis : déverrouillez /test, puis rouvrez le lien." };
  const p = await prisma.instagramPublication.findFirst({ where: { id: String(id ?? ""), statut: "en_attente" } });
  if (!p) return { ok: false, erreur: "Ce carrousel n’est plus dans la file d’attente (déjà publié ou retiré)." };
  const r = await prisma.instagramPublication.updateMany({ where: { id: p.id, statut: "en_attente" }, data: { statut: "retire" } });
  if (r.count !== 1) return { ok: false, erreur: "Ce carrousel vient de quitter la file d’attente." };
  if (Number.isInteger(p.ficheId)) await ignorerFiche(prisma, p, RAISON_VETO, maintenant);
  return { ok: true, publication: p };
}

// ─── Remplissage ─────────────────────────────────────────────────────────────

// Passage du remplissage : UNE fiche au plus.
// deps : { prisma, fiches: { liste }, carrousels: { lire, generer, deposer },
//          appelerClaude, cleConfiguree, nouvelId, maintenant, alerter, alea, log }
//   carrousels.lire(ficheId) → { ficheId, candidat, titre, contenu, publieLe,
//     carrousel: recitDe(...) | null } ou null (fiche plus publiée) ;
//   carrousels.generer(ficheId, { appeler }) → résultat de genererRecitPourFicheCore ;
//   carrousels.deposer(fiche, id) → [{ url, largeur, hauteur }] (JPEG sur Blob).
// → { resultat: "ignore" | "ajoute" | "ignoree" | "plafond" | "stop", raison?, publication?, ficheId?, cout? }
export async function remplirFile(deps) {
  const { prisma, maintenant = new Date(), alerter = async () => {}, alea = Math.random, log = console } = deps;
  const reglages = await lireReglages(prisma);
  if (!reglages.remplissageAuto) return { resultat: "ignore", raison: "remplissage automatique désactivé" };
  const enFile = await prisma.instagramPublication.count({ where: { statut: "en_attente" } });
  if (enFile >= reglages.reserveCible) return { resultat: "ignore", raison: `réserve suffisante (${enFile}/${reglages.reserveCible})` };

  const jour = jourParis(maintenant);
  const eligibles = await fichesEligibles(prisma, await deps.fiches.liste());
  if (!eligibles.length) return { resultat: "ignore", raison: "stock vide : aucune fiche éligible" };
  const contexte = await contexteTirage(prisma, { reglages, maintenant });
  const choisie = tirerFiche(eligibles, contexte, alea);
  let fiche = await deps.carrousels.lire(choisie.ficheId);
  if (!fiche) return { resultat: "stop", raison: `fiche ${choisie.ficheId} introuvable ou plus publiée` };
  const quoi = { ficheId: fiche.ficheId, candidat: fiche.candidat ?? choisie.candidat ?? null, titre: fiche.titre ?? choisie.titre ?? null };
  const ignorer = async (raison, cout = 0) => {
    if (await ignorerFiche(prisma, quoi, raison, maintenant)) await alerter({ type: "ignoree", fiche: quoi, raison });
    log.log(`[instagram] remplissage : fiche ${quoi.ficheId} ignorée : ${raison}`);
    return { resultat: "ignoree", raison, ficheId: quoi.ficheId, cout };
  };
  const plafondAtteint = async (cout = 0) => {
    if (await marquerJour(prisma, "alertePlafondLe", jour)) await alerter({ type: "plafond", plafond: reglages.generationsMaxParJour, enFile, reserve: reglages.reserveCible });
    return { resultat: "plafond", raison: `plafond de ${reglages.generationsMaxParJour} générations du jour atteint`, ficheId: quoi.ficheId, cout };
  };

  let cout = 0;
  let appels = 0;
  let relances = 0;
  const reutilisable = fiche.carrousel && carrouselAJour(fiche.contenu, { publieLe: fiche.publieLe }) && !blocageCarrousel(fiche.carrousel);
  if (!reutilisable) {
    if (generationsDuJour(await lireReglages(prisma), jour) >= reglages.generationsMaxParJour) return plafondAtteint();
    if (!deps.cleConfiguree) return { resultat: "stop", raison: "ANTHROPIC_API_KEY absente : génération impossible" };
    let plafond = false;
    // Relance ciblée ({ relance: true }) : compteur à part ; plafond atteint →
    // pas d'appel, la génération passe à l'ajustement (la fiche n'est pas en cause).
    const appeler = async (corps, { relance = false } = {}) => {
      if (relance) {
        if (!(await prendreRelance(prisma, jour))) throw new Error("Plafond de relances ciblées du jour atteint.");
        relances += 1;
        return deps.appelerClaude(corps, { ficheId: quoi.ficheId, relance: true });
      }
      if (!(await prendreGeneration(prisma, jour))) {
        plafond = true;
        throw new Error("Plafond de générations du jour atteint.");
      }
      appels += 1;
      return deps.appelerClaude(corps, { ficheId: quoi.ficheId });
    };
    const g = await deps.carrousels.generer(quoi.ficheId, { appeler });
    cout = arrondi(g?.cout ?? 0);
    await ajouterCout(prisma, jour, cout);
    // Plafond atteint en cours de génération : la fiche n'y est pour rien.
    if (plafond) return plafondAtteint(cout);
    if (!g?.ok) {
      if (/modifiée pendant la génération/.test(g?.erreur ?? "")) return { resultat: "stop", raison: g.erreur, cout };
      return ignorer(g?.erreur ?? "génération impossible", cout);
    }
    fiche = await deps.carrousels.lire(quoi.ficheId);
    if (!fiche?.carrousel) return ignorer("Carrousel détaillé absent après génération.", cout);
    const blocage = blocageCarrousel(fiche.carrousel);
    if (blocage) return ignorer(blocage, cout);
  }

  const id = deps.nouvelId();
  let slides;
  try {
    slides = await deps.carrousels.deposer(fiche, id);
  } catch (error) {
    return { resultat: "stop", raison: `rendu ou dépôt des slides impossible : ${error?.message ?? "erreur"}`, ficheId: quoi.ficheId, cout };
  }
  const r = await programmerCore({
    prisma,
    id,
    format: "une mesure",
    ficheId: quoi.ficheId,
    reference: `fiche-${quoi.ficheId}`,
    candidat: quoi.candidat,
    titre: quoi.titre,
    legende: fiche.carrousel.legende,
    credits: fiche.carrousel.credits ?? null,
    slides,
    origine: "auto",
    cout,
    nbGenerations: appels,
    ...(deps.verifierUrl ? { verifierUrl: deps.verifierUrl } : {}),
  });
  if (r.erreurs) return ignorer(r.erreurs.join(" "), cout);
  log.log(`[instagram] remplissage : fiche ${quoi.ficheId} ajoutée à la file (${appels ? `${appels} génération(s), ${relances} relance(s) ciblée(s), ${cout} $` : "carrousel existant repris"})`);
  return { resultat: "ajoute", publication: r.publication, ficheId: quoi.ficheId, reutilise: appels === 0, cout };
}

// ─── Stock et alertes ────────────────────────────────────────────────────────

// Fiches éligibles et jours de réserve (à `parJour` carrousels par jour).
export async function stockFiches(prisma, fiches, { creneaux = null } = {}) {
  const eligibles = await fichesEligibles(prisma, fiches);
  const parJour = creneaux ? normaliserCreneaux(creneaux).length || 2 : 2;
  return { nombre: eligibles.length, jours: Math.floor(eligibles.length / parJour), parJour };
}

const joursEntre = (a, b) => Math.round((dateDuJour(b).getTime() - dateDuJour(a).getTime()) / (24 * 3600 * 1000));

// Stock sous 6 : un e-mail par jour au plus ; sous 20 : un par semaine au plus.
export async function verifierStock({ prisma, fiches, maintenant = new Date(), alerter = async () => {} }) {
  const reglages = await lireReglages(prisma);
  if (!reglages.remplissageAuto) return [];
  const jour = jourParis(maintenant);
  const { nombre, jours } = await stockFiches(prisma, await fiches.liste(), { creneaux: reglages.creneaux });
  if (nombre < SEUIL_STOCK_BAS) {
    if (!(await marquerJour(prisma, "alerteStockBasLe", jour))) return [];
    await alerter({ type: "stockBas", nombre, jours, seuil: SEUIL_STOCK_BAS });
    return ["stockBas"];
  }
  if (nombre < SEUIL_STOCK) {
    const dernier = reglages.alerteStockLe;
    if (dernier && joursEntre(dernier, jour) < JOURS_ENTRE_ALERTES_STOCK) return [];
    const r = await R(prisma).updateMany({ where: { id: 1, alerteStockLe: dernier ?? null }, data: { alerteStockLe: jour } });
    if (r.count !== 1) return [];
    await alerter({ type: "stock", nombre, jours, seuil: SEUIL_STOCK });
    return ["stock"];
  }
  return [];
}

// E-mail de 20h (droit de veto) : les carrousels prévus le lendemain, une
// fois par jour, à partir de 20h (Paris), si la publication ou le
// remplissage est actif.
export async function envoyerVeto({ prisma, maintenant = new Date(), alerter = async () => {} }) {
  const reglages = await lireReglages(prisma);
  if (!reglages.actif && !reglages.remplissageAuto) return null;
  const { jour, heure } = partiesParis(maintenant);
  if (heure < HEURE_VETO || reglages.vetoEnvoyeLe === jour) return null;
  const demain = jourDeDate(new Date(dateDuJour(jour).getTime() + 24 * 3600 * 1000));
  const file = await fileAttente(prisma);
  const prevus = await planning({ prisma, reglages, file, maintenant });
  const carrousels = file.map((p, i) => ({ ...p, prevu: prevus[i] })).filter((p) => p.prevu?.jour === demain);
  if (!(await marquerJour(prisma, "vetoEnvoyeLe", jour))) return null;
  await alerter({ type: "veto", jour: demain, carrousels: carrousels.map((p) => ({ id: p.id, ficheId: p.ficheId, candidat: p.candidat, titre: p.titre, origine: p.origine ?? "manuel", creneau: p.prevu.creneau, couverture: p.slides?.[0] ?? null })) });
  return { jour: demain, nombre: carrousels.length };
}
