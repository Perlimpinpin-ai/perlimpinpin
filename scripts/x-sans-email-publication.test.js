import test from "node:test";
import assert from "node:assert/strict";
import { creerBaseMemoireTweets } from "../src/lib/tweet-long-auto-memoire.js";
import { enregistrerReglagesCore, passageRobot, validerReglages, verifierAlertes, CRENEAUX_X_DEFAUT } from "../src/lib/tweet-long-auto.js";
import { FORMATS_X } from "../src/lib/x-formats.js";
import { publierFil, publierTweet } from "../src/lib/publication-x.js";
import { finTweetLong } from "../src/lib/tweet-long.js";
import { donneesPage } from "../src/lib/tweet-long-auto-page.js";

// Plus d'e-mail à chaque publication X réussie : il ne part que si la case
// « E-mail à chaque publication » (TweetLongReglages.emailChaquePublication,
// décochée par défaut) est cochée. Les alertes (échec, pause sur erreur
// d'authentification Buffer, réserve sous le seuil) partent toujours.
// L'avertissement « aucun post ne respectait les règles » est enregistré sur
// la ligne (colonne avertissement), jamais envoyé par e-mail.
// Ni réseau ni vraie base : Buffer simulé, e-mails simulés, base en mémoire.
// Décembre 2026 : heure d'hiver, Paris = UTC+1.

const CLE = "bufferCleSecreteDeTest1234567890";
const ENV = { VERCEL_ENV: "production", BUFFER_API_KEY: CLE, BUFFER_CHANNEL_ID_X: "canalX" };
const paris = (iso) => new Date(`${iso}+01:00`);
const silence = { log() {}, error() {}, warn() {} };

function base({ publications = [], reglages = {} } = {}) {
  return creerBaseMemoireTweets({ publications, reglages: { id: 1, actif: true, activeLe: new Date("2026-12-01T00:00:00Z"), ...reglages } });
}
const lignes = (db) => db.tweetLongPublication.lignes;

// Faux Buffer : clé refusée (authKo), publication refusée (postKo) ou succès.
function fauxBuffer({ authKo = false, postKo = null } = {}) {
  const fetch = async (url, options = {}) => {
    const corps = options.body ? JSON.parse(options.body) : {};
    const hote = new URL(url).host;
    const repondre = (status, json) => ({ ok: status < 400, status, json: async () => json });
    if (authKo) return repondre(200, { data: null, errors: [{ message: "Not authorized", extensions: { code: "UNAUTHORIZED" } }] });
    if (hote === "uploads.buffer.com") return repondre(200, { id: "asset1", status: "ready" });
    const q = corps.query ?? "";
    if (q.includes("account")) return repondre(200, { data: { account: { organizations: [{ id: "org1" }] } } });
    if (q.includes("channels")) return repondre(200, { data: { channels: [{ id: "canalX", name: "PerlimpinpinAI", service: "twitter", isDisconnected: false, isLocked: false }] } });
    if (q.includes("createPost")) {
      if (postKo) return repondre(200, { data: { createPost: { __typename: "InvalidInputError", message: postKo } } });
      return repondre(200, { data: { createPost: { post: { id: "post1", status: "sent", externalLink: "https://x.com/PerlimpinpinAI/status/1" } } } });
    }
    return repondre(404, {});
  };
  return { fetch };
}

function robot(db, b, extra = {}) {
  const mails = [];
  const options = {
    prisma: db,
    env: ENV,
    publier: (d) => publierTweet(d, { env: ENV, fetch: b.fetch, attendre: async () => {} }),
    publierFil: (d) => publierFil(d, { env: ENV, fetch: b.fetch, attendre: async () => {} }),
    maintenant: paris("2026-12-10T08:30:00"),
    alerter: async (d) => mails.push(d),
    log: silence,
    ...extra,
  };
  return { mails, options };
}

function valide(n, { format = "tweet_long", candidat = "Fabien Roussel", ficheId = n, ...extra } = {}) {
  const fil = format === "carte" ? [1, 2, 3].map((i) => ({ corps: `${i + 1}/ suite {NOM}`, texte: `${i + 1}/ suite ${candidat}` })) : null;
  return { id: `v${n}`, ficheId, candidat, titre: `Titre ${ficheId}`, format, corps: `Tweet ${n}`, texte: format === "tweet_long" ? `Tweet ${n}\n\n${finTweetLong(`https://perlimpinpin.ai/declarations/${ficheId}`)}` : `Tweet ${n} de ${candidat}`, tweetsFil: fil, statut: "valide", ordre: n, creeLe: new Date("2026-12-01T00:00:00Z"), ...extra };
}

test("réglage par défaut : case « E-mail à chaque publication » décochée", () => {
  const db = base();
  assert.equal(db.tweetLongReglages.lignes[0].emailChaquePublication, false);
  const v = validerReglages({ actif: true, creneaux: CRENEAUX_X_DEFAUT, reserveCible: 12, seuilAlerte: 8, plafondGenerationsJour: 8 });
  assert.equal(v.donnees.emailChaquePublication, false);
});

for (const format of FORMATS_X) {
  test(`publication réussie, case décochée → aucun e-mail (${format})`, async () => {
    const db = base({ publications: [valide(1, { format })] });
    const r = robot(db, fauxBuffer());
    const res = await passageRobot(r.options);
    assert.equal(res.resultat, "publie");
    assert.equal(lignes(db).find((l) => l.id === "v1").statut, "publie");
    assert.deepEqual(r.mails, []);
  });
}

test("tweet court publié (fil de 2 avec le lien), case décochée → aucun e-mail ; case cochée → un e-mail", async () => {
  const court = (reglages) => base({
    reglages: { creneauxCourts: ["10:30", "15:00", "19:30"], ...reglages },
    publications: [{ id: "c1", ficheId: 9, candidat: "Fabien Roussel", titre: "Titre 9", format: "court", variante: "verdict", corps: "{CANDIDAT} promet.", texte: "Fabien Roussel promet.\n🟠 Partiellement fondé.", tweetsFil: [{ corps: "L’analyse complète : {LIEN}", texte: "L’analyse complète : https://perlimpinpin.ai/declarations/9" }], statut: "valide", ordre: 1, creeLe: new Date("2026-12-01T00:00:00Z") }],
  });
  const decoche = court({});
  const r1 = robot(decoche, fauxBuffer(), { maintenant: paris("2026-12-10T10:30:00") });
  assert.equal((await passageRobot(r1.options)).resultat, "publie");
  assert.equal(lignes(decoche).find((l) => l.id === "c1").statut, "publie");
  assert.deepEqual(r1.mails, []);

  const coche = court({ emailChaquePublication: true });
  const r2 = robot(coche, fauxBuffer(), { maintenant: paris("2026-12-10T10:30:00") });
  assert.equal((await passageRobot(r2.options)).resultat, "publie");
  assert.equal(r2.mails.length, 1);
  assert.equal(r2.mails[0].type, "publie");
  assert.equal(r2.mails[0].format, "court");
});

test("simulation (TWEET_LONG_DRY_RUN=1), case décochée → aucun e-mail", async () => {
  const db = base({ publications: [valide(1)] });
  const r = robot(db, fauxBuffer(), { env: { ...ENV, TWEET_LONG_DRY_RUN: "1" } });
  assert.equal((await passageRobot(r.options)).resultat, "simule");
  assert.deepEqual(r.mails, []);
});

test("publication réussie, case cochée → un e-mail de publication", async () => {
  const db = base({ publications: [valide(1, { format: "carte" })], reglages: { emailChaquePublication: true } });
  const r = robot(db, fauxBuffer());
  assert.equal((await passageRobot(r.options)).resultat, "publie");
  assert.equal(r.mails.length, 1);
  assert.equal(r.mails[0].type, "publie");
  assert.equal(r.mails[0].format, "carte");
});

for (const coche of [false, true]) {
  test(`échec de publication → un e-mail, case ${coche ? "cochée" : "décochée"}`, async () => {
    const db = base({ publications: [valide(1)], reglages: { emailChaquePublication: coche } });
    const r = robot(db, fauxBuffer({ postKo: "Texte refusé par X." }));
    assert.equal((await passageRobot(r.options)).resultat, "echec");
    assert.equal(r.mails.length, 1);
    assert.equal(r.mails[0].type, "echec");
  });
}

test("erreur d'authentification Buffer → robot en pause et un e-mail", async () => {
  const db = base({ publications: [valide(1)] });
  const r = robot(db, fauxBuffer({ authKo: true }));
  const res = await passageRobot(r.options);
  assert.equal(res.resultat, "echec");
  assert.equal(res.auth, true);
  assert.equal(db.tweetLongReglages.lignes[0].actif, false);
  assert.equal(r.mails.length, 1);
  assert.equal(r.mails[0].type, "auth");
});

test("réserve validée sous le seuil → un e-mail", async () => {
  const db = base({ publications: [valide(1), valide(2)], reglages: { seuilAlerte: 8 } });
  const mails = [];
  assert.deepEqual(await verifierAlertes({ prisma: db, maintenant: paris("2026-12-10T21:05:00"), alerter: async (d) => mails.push(d) }), ["reserve"]);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].type, "reserve");
});

test("avertissement de règles → enregistré sur la ligne de l'historique, aucun e-mail", async () => {
  const publiee = { ...valide(50, { candidat: "Gabriel Attal", ficheId: 50 }), statut: "publie", ordre: null, jourParis: new Date("2026-12-09T00:00:00Z"), creneau: "21:00", publieLe: paris("2026-12-09T21:00:00") };
  const db = base({ publications: [publiee, valide(1, { candidat: "Gabriel Attal" }), valide(2, { candidat: "Gabriel Attal" })] });
  const r = robot(db, fauxBuffer());
  const res = await passageRobot(r.options);
  assert.equal(res.resultat, "publie");
  assert.equal(res.publication.id, "v1");
  const ligne = lignes(db).find((l) => l.id === "v1");
  assert.match(ligne.avertissement, /Aucun post de la file ne respectait les règles/);
  assert.equal(ligne.erreur, null);
  assert.deepEqual(r.mails, []);
});

test("avertissement de règles, case cochée → l'e-mail de publication ne le contient pas", async () => {
  const publiee = { ...valide(50, { candidat: "Gabriel Attal", ficheId: 50 }), statut: "publie", ordre: null, jourParis: new Date("2026-12-09T00:00:00Z"), creneau: "21:00", publieLe: paris("2026-12-09T21:00:00") };
  const db = base({ publications: [publiee, valide(1, { candidat: "Gabriel Attal" })], reglages: { emailChaquePublication: true } });
  const r = robot(db, fauxBuffer());
  await passageRobot(r.options);
  assert.equal(r.mails.length, 1);
  assert.equal(r.mails[0].avertissement, undefined);
  assert.match(lignes(db).find((l) => l.id === "v1").avertissement, /Aucun post/);
});

test("la case s'enregistre depuis les réglages de la page", async () => {
  const db = base();
  const r = await enregistrerReglagesCore(db, { actif: true, creneaux: CRENEAUX_X_DEFAUT, reserveCible: 12, seuilAlerte: 8, plafondGenerationsJour: 8, emailChaquePublication: true });
  assert.equal(r.erreur, undefined);
  assert.equal(db.tweetLongReglages.lignes[0].emailChaquePublication, true);
});

test("page de démonstration : la case est dans les réglages, une ligne d'historique porte un avertissement", async () => {
  const d = await donneesPage({ prisma: null, env: { TWEET_LONG_DEMO: "1" }, maintenant: paris("2026-12-10T10:05:00") });
  assert.equal(d.reglages.emailChaquePublication, false);
  assert.ok(d.historique.some((t) => /Aucun post de la file/.test(t.avertissement ?? "")));
});
