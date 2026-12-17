import test from "node:test";
import assert from "node:assert/strict";
import { creerBaseMemoireTweets } from "../src/lib/tweet-long-auto-memoire.js";
import {
  avertissementsCles,
  modifierCore,
  ordreDeChoix,
  passageRobot,
  preparerCore,
  publierMaintenantCore,
  regenererCore,
  ignorerFicheCore,
  rejeterCore,
  remettreDansLeStockCore,
  validerCore,
  validerReglages,
  verifierAlertes,
} from "../src/lib/tweet-long-auto.js";
import { candidatNomme, finTweetLong } from "../src/lib/tweet-long.js";
import { creneauCourant, instantParis } from "../src/lib/creneaux.js";
import { etatPublicationX, publierTweet } from "../src/lib/publication-x.js";
import { composerAlerteTweetLong, envoyerAlerteTweetLong } from "../src/lib/tweet-long-auto-alertes.js";
import { FICHE } from "./lib/recit-fixture.js";

// Tweet long automatique : ni réseau ni vraie base. Buffer (api.buffer.com,
// uploads.buffer.com) et Claude sont simulés, la base est en mémoire
// (src/lib/tweet-long-auto-memoire.js, avec l'index unique (jourParis, creneau)).
// Décembre 2026 : heure d'hiver, Paris = UTC+1.
// Ces tests portent sur le tweet long : poids 100 % pour ce format, carte
// score jointe (case « avec image » cochée) sauf mention contraire. Les trois
// autres formats sont testés par scripts/x-quatre-formats.test.js.

const CLE = "bufferCleSecreteDeTest1234567890";
const ENV = { VERCEL_ENV: "production", BUFFER_API_KEY: CLE, BUFFER_CHANNEL_ID_X: "canalX" };
const paris = (iso) => new Date(`${iso}+01:00`);
const silence = { log() {}, error() {}, warn() {} };

// Corps valide pour la fiche Roussel (fixture) : tous ses nombres sont dans la fiche.
const CORPS_ROUSSEL = `🔎 Un Smic à 2 200 euros brut, c'est 20 % de plus d'un coup pour 3 millions de salariés.

Fabien Roussel (@Fabien_Roussel) veut redonner du pouvoir d'achat aux bas salaires, mais qui paierait la facture d'une hausse aussi rapide ?

L'intelligence artificielle de Perlimpinpin a épluché la proposition.

📊 Ce que révèle notre analyse :

⚪ Aujourd'hui, le Smic brut est de 1 830 euros par mois.

🟢 Pour les salariés au Smic, le gain serait réel et immédiat sur la fiche de paie.

🔴 Pour les petites entreprises, la facture n'est pas chiffrée. C'est le principal angle mort de la proposition.

🟠 En Espagne, le salaire minimum est passé de 736 à 900 euros en 2019. L'emploi y a ensuite moins progressé, sans que l'effet soit tranché.

Reste à savoir comment concilier un gain rapide pour les salariés et la survie des plus petites entreprises. Une hausse par paliers annuels, avec une étude d'impact publiée, rendrait la mesure plus solide.`;

// Même corps pour un autre candidat (compte X inconnu : nom sans @).
const corpsPour = (candidat) => (candidat === "Fabien Roussel" ? CORPS_ROUSSEL : CORPS_ROUSSEL.replace("Fabien Roussel (@Fabien_Roussel)", candidat));
const JOUR = 24 * 3600 * 1000;

// Fiches publiées fictives (contenu : la fiche Roussel de la fixture).
function fiches(liste) {
  return {
    liste: async () => liste.map(({ ficheId, candidat, titre, publieLe }) => ({ ficheId, candidat, titre, publieLe })),
    lire: async (id) => {
      const f = liste.find((x) => x.ficheId === id);
      return f ? { ficheId: id, slug: null, candidat: f.candidat, titre: f.titre ?? `Titre ${id}`, contenu: f.contenu ?? FICHE, score: 51, publieLe: f.publieLe } : null;
    },
  };
}

// Faux Claude : renvoie le corps du candidat nommé dans le message ;
// `refus` : candidats dont le texte est toujours refusé (hashtag).
function fauxClaude({ refus = [] } = {}) {
  const appels = [];
  const appelerClaude = async (message) => {
    const candidat = /CANDIDAT : (.+)/.exec(message)?.[1]?.trim() ?? "";
    appels.push(candidat);
    const corps = corpsPour(candidat);
    return { texte: refus.includes(candidat) ? `${corps}\n\n#Presidentielle2027` : corps, usage: { input_tokens: 4000, output_tokens: 500 } };
  };
  return { appelerClaude, appels };
}

const TWEET_LONG_SEUL = { tweet_long: 100, carte: 0, chiffre: 0, tient: 0 };
const AVEC_CARTE = { tweet_long: true, carte: true, chiffre: true, tient: true };

function base({ publications = [], ignorees = [], reglages = {} } = {}) {
  return creerBaseMemoireTweets({ publications, ignorees, reglages: { id: 1, actif: true, activeLe: new Date("2026-12-01T00:00:00Z"), creneaux: ["10:00", "18:00"], reserveCible: 6, seuilAlerte: 6, plafondGenerationsJour: 8, poidsFormats: TWEET_LONG_SEUL, imagesFormats: AVEC_CARTE, generationsJour: null, generationsCompte: 0, alertePropositionsLe: null, alerteReserveLe: null, alerteStockLe: null, ...reglages } });
}

function valide(n, extra = {}) {
  return { id: `v${n}`, ficheId: n, candidat: n % 2 ? "Fabien Roussel" : "Marie Durand", titre: `Titre ${n}`, corps: CORPS_ROUSSEL, texte: `${CORPS_ROUSSEL}\n\n${finTweetLong(`https://perlimpinpin.ai/declarations/${n}`)}`, imageUrl: `https://perlimpinpin.ai/api/carte/${n}?format=score`, statut: "valide", ordre: n, jourParis: null, creneau: null, creeLe: new Date("2026-12-01T00:00:00Z"), ...extra };
}

// Faux Buffer : journal des appels, réponses plausibles.
function fauxBuffer({ authKo = false, deconnecte = false, imageKo = false, postKo = null, rapide = true } = {}) {
  const appels = [];
  const fetch = async (url, options = {}) => {
    const corps = options.body ? JSON.parse(options.body) : {};
    const hote = new URL(url).host;
    appels.push({ hote, corps, auth: options.headers?.Authorization });
    await new Promise((r) => setImmediate(r));
    const repondre = (status, json) => ({ ok: status < 400, status, json: async () => json });
    if (authKo) return repondre(200, { data: null, errors: [{ message: "Not authorized", extensions: { code: "UNAUTHORIZED" } }] });
    if (hote === "uploads.buffer.com") return imageKo ? repondre(422, { message: "Could not download the file" }) : repondre(200, { id: "asset1", status: "ready" });
    const q = corps.query ?? "";
    if (q.includes("account")) return repondre(200, { data: { account: { organizations: [{ id: "org1" }] } } });
    if (q.includes("channels")) return repondre(200, { data: { channels: [{ id: "canalX", name: "PerlimpinpinAI", service: "twitter", isDisconnected: deconnecte, isLocked: false }] } });
    if (q.includes("createPost")) {
      if (postKo) return repondre(200, { data: { createPost: { __typename: "InvalidInputError", message: postKo } } });
      return repondre(200, { data: { createPost: { post: { id: "post1", status: rapide ? "sent" : "sending", externalLink: rapide ? "https://x.com/PerlimpinpinAI/status/1" : null } } } });
    }
    if (q.includes("post(input")) return repondre(200, { data: { post: { id: "post1", status: "sent", externalLink: "https://x.com/PerlimpinpinAI/status/1" } } });
    return repondre(404, {});
  };
  return { fetch, appels, creations: () => appels.filter((a) => a.corps.query?.includes("createPost")) };
}

const publierAvec = (b, env = ENV) => (donnees) => publierTweet(donnees, { env, fetch: b.fetch, attendre: async () => {} });

function robot(db, b, extra = {}) {
  const mails = [];
  return { mails, options: { prisma: db, env: ENV, publier: publierAvec(b), maintenant: paris("2026-12-10T10:05:00"), alerter: async (d) => mails.push(d), log: silence, ...extra } };
}

const lignes = (db) => db.tweetLongPublication.lignes;
const jour = (l) => l.jourParis?.toISOString().slice(0, 10);

// ─── Créneaux et publication ──────────────────────────────────────────────────

test("10h05 → créneau 10:00 publié ; 11h → rien ; 18h05 → créneau 18:00 publié", async () => {
  const db = base({ publications: [1, 2, 3, 4, 5, 6, 7].map((n) => valide(n)) });
  const b = fauxBuffer();
  const r1 = robot(db, b);
  const a = await passageRobot(r1.options);
  assert.equal(a.resultat, "publie");
  assert.equal(a.creneau, "10:00");
  const p1 = lignes(db).find((l) => l.id === "v1");
  assert.equal(p1.statut, "publie");
  assert.equal(p1.bufferPostId, "post1");
  assert.equal(p1.lienX, "https://x.com/PerlimpinpinAI/status/1");
  assert.equal(jour(p1), "2026-12-10");
  // Texte figé et carte jointe envoyés à Buffer, avec la clé seulement dans l'en-tête.
  const creation = b.creations()[0].corps.variables.input;
  assert.equal(creation.text, valide(1).texte);
  assert.equal(creation.mode, "shareNow");
  assert.deepEqual(creation.assets, [{ image: { id: "asset1" } }]);
  assert.equal(b.appels.find((x) => x.hote === "uploads.buffer.com").corps.url, "https://perlimpinpin.ai/api/carte/1?format=score");
  // Case « E-mail à chaque publication » décochée par défaut : aucun e-mail.
  assert.deepEqual(r1.mails, []);

  assert.equal((await passageRobot({ ...r1.options, maintenant: paris("2026-12-10T11:00:00") })).resultat, "ignore");
  const c = await passageRobot({ ...r1.options, maintenant: paris("2026-12-10T18:05:00") });
  assert.equal(c.resultat, "publie");
  assert.equal(c.creneau, "18:00");
  assert.equal(lignes(db).find((l) => l.id === "v2").statut, "publie");
  assert.equal(b.creations().length, 2);
});

test("18h05 avec 10h manqué : un seul tweet, 10:00 noté « non servi »", async () => {
  const db = base({ publications: [1, 2, 3].map((n) => valide(n)) });
  const b = fauxBuffer();
  const r = await passageRobot(robot(db, b, { maintenant: paris("2026-12-10T18:05:00") }).options);
  assert.equal(r.creneau, "18:00");
  assert.deepEqual(r.manques, ["10:00"]);
  assert.equal(b.creations().length, 1);
  assert.equal(lignes(db).filter((l) => l.statut === "publie").length, 1);
  const nonServi = lignes(db).find((l) => l.statut === "non_servi");
  assert.equal(nonServi.creneau, "10:00");
  assert.equal(lignes(db).find((l) => l.id === "v2").statut, "valide");
});

test("deux déclenchements simultanés → une seule publication", async () => {
  const db = base({ publications: [1, 2, 3].map((n) => valide(n)) });
  const b = fauxBuffer();
  const { options } = robot(db, b);
  const resultats = await Promise.all([passageRobot(options), passageRobot(options), passageRobot(options)]);
  assert.equal(resultats.filter((r) => r.resultat === "publie").length, 1);
  assert.equal(b.creations().length, 1);
  assert.equal(lignes(db).filter((l) => l.statut === "publie").length, 1);
});

test("heure d'hiver (UTC+1) et heure d'été (UTC+2) : créneaux à 10h et 18h de Paris", () => {
  assert.equal(instantParis("2026-12-10", 600).toISOString(), "2026-12-10T09:00:00.000Z");
  assert.equal(instantParis("2026-07-10", 600).toISOString(), "2026-07-10T08:00:00.000Z");
  assert.equal(instantParis("2026-07-10", 1080).toISOString(), "2026-07-10T16:00:00.000Z");
  assert.equal(creneauCourant(["10:00", "18:00"], new Date("2026-12-10T09:05:00Z")).creneau, "10:00");
  assert.equal(creneauCourant(["10:00", "18:00"], new Date("2026-12-10T08:59:00Z")).creneau, null);
  assert.equal(creneauCourant(["10:00", "18:00"], new Date("2026-07-10T08:05:00Z")).creneau, "10:00");
  assert.equal(creneauCourant(["10:00", "18:00"], new Date("2026-07-10T07:59:00Z")).creneau, null);
  assert.equal(creneauCourant(["10:00", "18:00"], new Date("2026-07-10T16:05:00Z")).creneau, "18:00");
});

test("Preview : aucune publication, aucune génération", async () => {
  const db = base({ publications: [1, 2].map((n) => valide(n)) });
  const b = fauxBuffer();
  const claude = fauxClaude();
  const env = { ...ENV, VERCEL_ENV: "preview" };
  assert.equal((await passageRobot(robot(db, b, { env }).options)).resultat, "ignore");
  assert.equal((await publierMaintenantCore(robot(db, b, { env }).options)).resultat, "ignore");
  const p = await preparerCore({ prisma: db, env, fiches: fiches([{ ficheId: 9, candidat: "Fabien Roussel", publieLe: new Date() }]), appelerClaude: claude.appelerClaude, lirePrompt: async () => "CANDIDAT : [CANDIDAT]\n[ANALYSE]", cleConfiguree: true, maintenant: paris("2026-12-10T10:00:00"), log: silence }, { manuel: true });
  assert.equal(p.resultat, "ignore");
  assert.equal(b.appels.length, 0);
  assert.equal(claude.appels.length, 0);
  assert.equal(lignes(db).filter((l) => l.statut === "propose").length, 0);
});

test("un tweet « propose » n'est jamais publié ; file validée vide → rien, créneau non servi, e-mail", async () => {
  const db = base({ publications: [{ ...valide(1), statut: "propose", ordre: null }] });
  const b = fauxBuffer();
  const r = robot(db, b);
  const res = await passageRobot(r.options);
  assert.equal(res.resultat, "non_servi");
  assert.equal(b.appels.length, 0);
  assert.equal(lignes(db).find((l) => l.id === "v1").statut, "propose");
  assert.deepEqual(r.mails.map((m) => m.type), ["vide"]);
  // Un second passage sur le même créneau ne renvoie pas d'e-mail.
  await passageRobot(r.options);
  assert.equal(r.mails.length, 1);
});

test("échec Buffer → statut echec, pas de nouvel essai sur le créneau, le créneau suivant prend le tweet suivant", async () => {
  const db = base({ publications: [1, 2].map((n) => valide(n)) });
  const ko = fauxBuffer({ postKo: "X refuse ce texte" });
  const r = robot(db, ko);
  const a = await passageRobot(r.options);
  assert.equal(a.resultat, "echec");
  const v1 = lignes(db).find((l) => l.id === "v1");
  assert.equal(v1.statut, "echec");
  assert.match(v1.erreur, /X refuse ce texte/);
  assert.ok(!v1.erreur.includes(CLE));
  assert.equal(r.mails.at(-1).type, "echec");
  assert.equal((await passageRobot({ ...r.options, maintenant: paris("2026-12-10T10:30:00") })).resultat, "ignore");
  assert.equal(ko.creations().length, 1);
  const ok = fauxBuffer();
  const b = await passageRobot({ ...r.options, publier: publierAvec(ok), maintenant: paris("2026-12-10T18:05:00") });
  assert.equal(b.resultat, "publie");
  assert.equal(lignes(db).find((l) => l.id === "v2").statut, "publie");
});

test("erreur d'authentification Buffer → échec, pause automatique et e-mail", async () => {
  const db = base({ publications: [1, 2].map((n) => valide(n)) });
  const r = robot(db, fauxBuffer({ authKo: true }));
  const a = await passageRobot(r.options);
  assert.equal(a.resultat, "echec");
  assert.equal(a.auth, true);
  assert.equal(db.tweetLongReglages.lignes[0].actif, false);
  assert.equal(r.mails.at(-1).type, "auth");
  // Compte X déconnecté : même traitement.
  const db2 = base({ publications: [valide(1)] });
  const r2 = robot(db2, fauxBuffer({ deconnecte: true }));
  assert.equal((await passageRobot(r2.options)).auth, true);
  assert.equal(db2.tweetLongReglages.lignes[0].actif, false);
  assert.equal(r2.mails.at(-1).type, "auth");
  assert.match(composerAlerteTweetLong(r2.mails.at(-1)).objet, /clé Buffer invalide ou compte X déconnecté/);
});

test("image refusée → publication sans image, mention dans l'e-mail", async () => {
  // E-mail de publication : seulement avec la case « E-mail à chaque publication » cochée.
  const db = base({ publications: [valide(1)], reglages: { emailChaquePublication: true } });
  const b = fauxBuffer({ imageKo: true });
  const r = robot(db, b);
  assert.equal((await passageRobot(r.options)).resultat, "publie");
  assert.deepEqual(b.creations()[0].corps.variables.input.assets, []);
  const p = lignes(db).find((l) => l.id === "v1");
  assert.equal(p.sansImage, true);
  assert.equal(r.mails[0].sansImage, true);
  assert.match(composerAlerteTweetLong(r.mails[0]).objet, /sans image/);
});

test("TWEET_LONG_DRY_RUN=1 → aucun appel à Buffer, statut simule", async () => {
  const db = base({ publications: [valide(1)] });
  const b = fauxBuffer();
  const r = robot(db, b, { env: { ...ENV, TWEET_LONG_DRY_RUN: "1" } });
  assert.equal((await passageRobot(r.options)).resultat, "simule");
  assert.equal(b.appels.length, 0);
  assert.equal(lignes(db).find((l) => l.id === "v1").statut, "simule");
  // Case « E-mail à chaque publication » décochée par défaut : aucun e-mail.
  assert.deepEqual(r.mails, []);
});

test("Buffer : repli brouillon + publishPostNow si shareNow est refusé ; lien relu s'il manque ; clé masquée", async () => {
  const appels = [];
  const fetch = async (url, options = {}) => {
    const corps = options.body ? JSON.parse(options.body) : {};
    appels.push(corps.query ?? url);
    const r = (json) => ({ ok: true, status: 200, json: async () => json });
    if (url.includes("uploads")) return r({ id: "a1", status: "ready" });
    if (corps.query.includes("account")) return r({ data: { account: { organizations: [{ id: "o" }] } } });
    if (corps.query.includes("channels")) return r({ data: { channels: [{ id: "canalX", isDisconnected: false, isLocked: false }] } });
    if (corps.query.includes("createPost")) return corps.variables.input.mode === "shareNow" ? r({ data: { createPost: { __typename: "InvalidInputError", message: "Invalid value for mode: shareNow" } } }) : r({ data: { createPost: { post: { id: "p9", status: "draft" } } } });
    if (corps.query.includes("publishPostNow")) return r({ data: { publishPostNow: { post: { id: "p9", status: "sending", externalLink: null } } } });
    if (corps.query.includes("post(input")) return r({ data: { post: { id: "p9", status: "sent", externalLink: "https://x.com/p/9" } } });
    return r({});
  };
  const res = await publierTweet({ texte: "t", imageUrl: "https://i" }, { env: ENV, fetch, attendre: async () => {} });
  assert.deepEqual(res, { bufferPostId: "p9", lienX: "https://x.com/p/9", statut: "sent", sansImage: false, raisonSansImage: null });
  assert.ok(appels.some((q) => String(q).includes("publishPostNow")));
  const etat = await etatPublicationX({ env: ENV, fetch: async () => ({ ok: false, status: 500, json: async () => ({ errors: [{ message: `boom Bearer ${CLE}` }] }) }) });
  assert.equal(etat.etat, "probleme");
  assert.ok(!etat.detail.includes(CLE));
  assert.equal((await etatPublicationX({ env: {} })).etat, "absent");
});

// ─── Préparation ──────────────────────────────────────────────────────────────

function preparation(db, liste, extra = {}) {
  const claude = fauxClaude(extra.claude);
  const mails = [];
  const deps = { prisma: db, env: ENV, fiches: fiches(liste), appelerClaude: claude.appelerClaude, lirePrompt: async () => "CANDIDAT : [CANDIDAT]\nCOMPTE : [HANDLE_X]\n[ANALYSE]", cleConfiguree: true, maintenant: paris("2026-12-10T10:00:00"), alerter: async (d) => mails.push(d), log: silence, ...extra.deps };
  return { deps, claude, mails };
}
const maintenant = paris("2026-12-10T10:00:00").getTime();

test("ordre de choix : fiche publiée hier avant le stock (le plus ancien d'abord), jamais deux fois le même candidat de suite si possible", () => {
  const liste = [
    { ficheId: 1, candidat: "A", publieLe: new Date(maintenant - 300 * JOUR) },
    { ficheId: 2, candidat: "B", publieLe: new Date(maintenant - 100 * JOUR) },
    { ficheId: 3, candidat: "C", publieLe: new Date(maintenant - 1 * JOUR) },
    { ficheId: 4, candidat: "D", publieLe: new Date(maintenant - 3 * JOUR) },
  ];
  assert.deepEqual(ordreDeChoix(liste, { maintenant: new Date(maintenant) }).map((f) => f.ficheId), [3, 4, 1, 2]);
  assert.deepEqual(ordreDeChoix(liste, { maintenant: new Date(maintenant), exclues: new Set([3, 1]) }).map((f) => f.ficheId), [4, 2]);
});

test("préparation : récente avant le stock ; brouillon, fiche déjà publiée sur X et fiche ignorée jamais proposées", async () => {
  // La liste des fiches ne contient que des fiches publiées (le brouillon 50 n'y est pas).
  const liste = [
    { ficheId: 10, candidat: "Fabien Roussel", publieLe: new Date(maintenant - 200 * JOUR) },
    { ficheId: 11, candidat: "Marie Durand", publieLe: new Date(maintenant - 1 * JOUR) },
    { ficheId: 12, candidat: "Paul Martin", publieLe: new Date(maintenant - 300 * JOUR) },
    { ficheId: 13, candidat: "Léa Petit", publieLe: new Date(maintenant - 400 * JOUR) },
  ];
  const db = base({ publications: [{ ...valide(12), candidat: "Paul Martin", statut: "publie", ordre: 1, jourParis: new Date("2026-12-01"), creneau: "10:00" }], ignorees: [{ ficheId: 13, raison: "rejetée par Arno", creeLe: new Date() }] });
  const { deps, claude } = preparation(db, liste);
  const r = await preparerCore(deps);
  assert.equal(r.creees.length, 2);
  const proposes = lignes(db).filter((l) => l.statut === "propose");
  assert.deepEqual(proposes.map((p) => p.ficheId), [11, 10]);
  assert.ok(proposes.every((p) => p.texte.endsWith(finTweetLong(`https://perlimpinpin.ai/declarations/${p.ficheId}`))));
  assert.equal(proposes[0].imageUrl, "https://perlimpinpin.ai/api/carte/11?format=score");
  assert.deepEqual(claude.appels, ["Marie Durand", "Fabien Roussel"]);
  // Passage suivant : plus rien d'autre à proposer (12 publiée sur X, 13 ignorée, 50 jamais listée).
  const r2 = await preparerCore(deps);
  assert.equal(r2.creees.length, 0);
  assert.equal(r2.raison, "plus aucune fiche disponible");
});

test("préparation : tweet long v2 déjà enregistré réutilisé sans appel payant", async () => {
  const contenu = { ...FICHE, reseaux_tweet_long: { corps_modele: CORPS_ROUSSEL, version_prompt: 2 } };
  const db = base();
  const { deps, claude } = preparation(db, [{ ficheId: 20, candidat: "Fabien Roussel", contenu, publieLe: new Date(maintenant - JOUR) }]);
  const r = await preparerCore(deps);
  assert.equal(r.creees.length, 1);
  assert.equal(claude.appels.length, 0);
  assert.equal(lignes(db)[0].nbGenerations, 0);
});

test("refus puis refus → couple (fiche, tweet long) rejeté (e-mail), passage à la suivante ; la fiche n'est pas ignorée", async () => {
  const liste = [
    { ficheId: 30, candidat: "Paul Martin", publieLe: new Date(maintenant - JOUR) },
    { ficheId: 31, candidat: "Fabien Roussel", publieLe: new Date(maintenant - 2 * JOUR) },
  ];
  const db = base({ reglages: { reserveCible: 1 } });
  const { deps, claude, mails } = preparation(db, liste, { claude: { refus: ["Paul Martin"] } });
  const r = await preparerCore(deps);
  assert.deepEqual(r.rejetes, [{ ficheId: 30, format: "tweet_long" }]);
  assert.equal(r.creees.length, 1);
  assert.equal(lignes(db).find((l) => l.statut === "propose").ficheId, 31);
  assert.deepEqual(claude.appels, ["Paul Martin", "Paul Martin", "Fabien Roussel"]);
  const rejete = lignes(db).find((l) => l.statut === "rejete");
  assert.equal(rejete.ficheId, 30);
  assert.equal(rejete.format, "tweet_long");
  assert.match(rejete.erreur, /Hashtag/);
  assert.equal(db.tweetLongFicheIgnoree.lignes.length, 0);
  assert.ok(mails.some((m) => m.type === "ignoree" && m.format === "tweet_long"));
  // Remettre dans le stock (fiche ignorée en entier) : la fiche redevient disponible.
  db.tweetLongFicheIgnoree.lignes.push({ ficheId: 30, raison: "rejetée par Arno", creeLe: new Date() });
  assert.equal((await remettreDansLeStockCore(db, 30)).ok, true);
  assert.equal(db.tweetLongFicheIgnoree.lignes.length, 0);
});

test("contrôle bloquant : candidat non nommé dans le texte", async () => {
  assert.equal(candidatNomme("Dominique de Villepin veut…", "Dominique de Villepin"), true);
  assert.equal(candidatNomme("Pour de Villepin, …", "Dominique de Villepin"), true);
  assert.equal(candidatNomme("Le candidat veut…", "Dominique de Villepin"), false);
  const db = base({ reglages: { reserveCible: 1 } });
  const { deps } = preparation(db, [{ ficheId: 40, candidat: "Jeanne Absente", publieLe: new Date(maintenant - JOUR) }]);
  deps.appelerClaude = async () => ({ texte: CORPS_ROUSSEL.replace("Fabien Roussel (@Fabien_Roussel)", "Le candidat"), usage: {} });
  const r = await preparerCore(deps);
  assert.deepEqual(r.rejetes, [{ ficheId: 40, format: "tweet_long" }]);
  assert.match(lignes(db).find((l) => l.statut === "rejete").erreur, /n’est pas nommé/);
});

test("plafond de générations par jour respecté (appels à Claude comptés, fiche non ignorée)", async () => {
  const liste = [1, 2, 3, 4].map((i) => ({ ficheId: 60 + i, candidat: "Fabien Roussel", publieLe: new Date(maintenant - i * JOUR) }));
  const db = base({ reglages: { plafondGenerationsJour: 4 } });
  const { deps, claude } = preparation(db, [...liste, { ficheId: 65, candidat: "Fabien Roussel", publieLe: new Date(maintenant - 5 * JOUR) }]);
  const a = await preparerCore(deps);
  assert.equal(a.creees.length, 3);
  const b = await preparerCore({ ...deps, maintenant: paris("2026-12-10T11:00:00") });
  assert.equal(b.creees.length, 1);
  assert.equal(b.raison, "plafond de générations du jour atteint");
  assert.equal(claude.appels.length, 4);
  assert.equal(db.tweetLongFicheIgnoree.lignes.length, 0);
  // Régénérer est aussi compté (et refusé au plafond).
  const id = lignes(db)[0].id;
  assert.equal((await regenererCore(deps, id)).erreur, "Plafond de générations du jour atteint.");
  // Le lendemain, le compteur repart de zéro.
  const c = await preparerCore({ ...deps, maintenant: paris("2026-12-11T08:00:00") });
  assert.equal(c.creees.length, 1);
});

test("préparation : rien hors de 7h-22h ; rien quand la réserve est pleine ; e-mail « à relire » une fois par jour", async () => {
  const liste = [1, 2, 3].map((i) => ({ ficheId: 70 + i, candidat: "Fabien Roussel", publieLe: new Date(maintenant - i * JOUR) }));
  const db = base({ reglages: { reserveCible: 2 } });
  const { deps, mails } = preparation(db, liste);
  assert.equal((await preparerCore({ ...deps, maintenant: paris("2026-12-10T06:00:00") })).resultat, "ignore");
  assert.equal((await preparerCore({ ...deps, maintenant: paris("2026-12-10T23:00:00") })).resultat, "ignore");
  assert.equal((await preparerCore(deps)).creees.length, 2);
  assert.equal((await preparerCore(deps)).creees.length, 0);
  assert.deepEqual(mails.filter((m) => m.type === "relire").map((m) => m.nombre), [2]);
});

// ─── Relecture ────────────────────────────────────────────────────────────────

test("modifier le corps : un refus empêche la validation ; la fin fixe reste intacte", async () => {
  const db = base({ reglages: { reserveCible: 1 } });
  const { deps } = preparation(db, [{ ficheId: 80, candidat: "Fabien Roussel", publieLe: new Date(maintenant - JOUR) }]);
  await preparerCore(deps);
  const id = lignes(db)[0].id;
  const fin = finTweetLong("https://perlimpinpin.ai/declarations/80");
  // Tentative de réécrire la fin : le code remet la sienne (le 🔗 du corps est retiré).
  const r = await modifierCore(deps, id, `${CORPS_ROUSSEL}\n\nNote : 51/100 #Smic\n\n🔗 https://exemple.com`);
  assert.equal(r.ok, true);
  assert.ok(r.refus.length >= 1);
  assert.ok(lignes(db)[0].texte.endsWith(fin));
  assert.ok(lignes(db)[0].avertissements.some((a) => a.niveau === "refus"));
  const v = await validerCore(deps, id);
  assert.equal(v.ok, false);
  assert.equal(lignes(db)[0].statut, "propose");
  // Corps corrigé : validation possible, texte figé en fin de file.
  assert.deepEqual(await modifierCore(deps, id, CORPS_ROUSSEL.replace("épluché", "examiné")), { ok: true });
  assert.deepEqual(await validerCore(deps, id), { ok: true });
  const p = lignes(db)[0];
  assert.equal(p.statut, "valide");
  assert.equal(p.ordre, 1);
  assert.equal(p.texte, `${CORPS_ROUSSEL.replace("épluché", "examiné")}\n\n${fin}`);
});

test("rejeter → couple (fiche, format) rejeté, jamais reproposé ; « Ignorer toute la fiche » → fiche ignorée", async () => {
  const db = base({ reglages: { reserveCible: 1 } });
  const { deps } = preparation(db, [{ ficheId: 90, candidat: "Fabien Roussel", publieLe: new Date(maintenant - JOUR) }]);
  await preparerCore(deps);
  assert.deepEqual(await rejeterCore(deps, lignes(db)[0].id), { ok: true });
  assert.equal(lignes(db)[0].statut, "rejete");
  assert.equal(db.tweetLongFicheIgnoree.lignes.length, 0);
  assert.equal((await preparerCore(deps)).creees.length, 0);

  const db2 = base({ reglages: { reserveCible: 1 } });
  const p2 = preparation(db2, [{ ficheId: 91, candidat: "Fabien Roussel", publieLe: new Date(maintenant - JOUR) }]);
  await preparerCore(p2.deps);
  assert.deepEqual(await ignorerFicheCore(p2.deps, lignes(db2)[0].id), { ok: true });
  assert.equal(lignes(db2)[0].statut, "rejete");
  assert.equal(db2.tweetLongFicheIgnoree.lignes[0].raison, "rejetée par Arno");
});

test("avertissements mis en évidence : corps hors 600-1 800, ligne 📊 absente, moins de 3 pastilles", () => {
  assert.deepEqual(avertissementsCles(CORPS_ROUSSEL), []);
  const court = avertissementsCles("🔎 Court.\n\n🟢 Un.\n\n🔴 Deux.");
  assert.equal(court.length, 3);
  assert.match(court[0], /hors de 600 à 1\s800/);
});

// ─── Alertes, réglages, e-mails ───────────────────────────────────────────────

test("alerte réserve validée sous le seuil : une fois par jour, après 18h", async () => {
  const db = base({ publications: [1, 2].map((n) => valide(n)) });
  const mails = [];
  const alerter = async (d) => mails.push(d);
  assert.deepEqual(await verifierAlertes({ prisma: db, maintenant: paris("2026-12-10T10:05:00"), alerter }), []);
  assert.deepEqual(await verifierAlertes({ prisma: db, maintenant: paris("2026-12-10T18:05:00"), alerter }), ["reserve"]);
  assert.deepEqual(await verifierAlertes({ prisma: db, maintenant: paris("2026-12-10T19:00:00"), alerter }), []);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].nombre, 2);
});

test("réglages : créneaux normalisés, bornes, à l'heure pile ou à la demie", () => {
  assert.deepEqual(validerReglages({ actif: true, creneaux: ["18:00", "9:00"], reserveCible: 6, seuilAlerte: 6, plafondGenerationsJour: 8 }).donnees.creneaux, ["09:00", "18:00"]);
  assert.deepEqual(validerReglages({ creneaux: ["10:00", "10:30"], reserveCible: 6, seuilAlerte: 6, plafondGenerationsJour: 8 }).donnees.creneaux, ["10:00", "10:30"]);
  assert.match(validerReglages({ creneaux: ["10:15"], reserveCible: 6, seuilAlerte: 6, plafondGenerationsJour: 8 }).erreur, /pile ou à la demie/);
  assert.match(validerReglages({ creneaux: ["10:00"], reserveCible: 6, seuilAlerte: 6, plafondGenerationsJour: -1 }).erreur, /Plafond/);
});

test("e-mails : jamais hors production, jamais de clé", async () => {
  const envoyes = [];
  const transport = () => ({ sendMail: async (m) => envoyes.push(m) });
  const smtp = { CLUB_SMTP_HOST: "smtp.test", CLUB_SMTP_USER: "club@test", CLUB_SMTP_PASSWORD: "x", CLUB_SMTP_PORT: "587" };
  assert.equal((await envoyerAlerteTweetLong({ type: "relire", nombre: 3 }, { env: { ...smtp, VERCEL_ENV: "preview" }, creerTransport: transport, log: silence })).statut, "bloque-hors-production");
  assert.equal((await envoyerAlerteTweetLong({ type: "relire", nombre: 3 }, { env: { ...smtp, VERCEL_ENV: "production" }, creerTransport: transport, log: silence })).statut, "envoye");
  assert.equal(envoyes[0].subject, "3 publications X à relire");
  assert.equal(envoyes[0].to, "club@perlimpinpin.ai");
  const mail = composerAlerteTweetLong({ type: "publie", publication: { ...valide(1), lienX: "https://x.com/s/1", jourParis: new Date("2026-12-10"), creneau: "18:00" } });
  assert.match(mail.texte, /Lien du tweet : https:\/\/x\.com\/s\/1/);
  assert.match(mail.texte, /Créneau : jeu\. 10 déc\. 18h/);
  assert.ok(!mail.texte.includes(CLE));
});
