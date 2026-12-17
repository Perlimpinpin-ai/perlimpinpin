import test from "node:test";
import assert from "node:assert/strict";
import { creerBaseMemoireTweets } from "../src/lib/tweet-long-auto-memoire.js";
import { CRENEAUX_X_DEFAUT, modifierCore, passageRobot, preparerCore, rechargerCore, regenererCore, rejeterCore, validerCore } from "../src/lib/tweet-long-auto.js";
import { choisirDansLaFile, controlerFormatReseaux, FORMATS_X, ordreDePublication, tirerFormat } from "../src/lib/x-formats.js";
import { creneauCourant } from "../src/lib/creneaux.js";
import { assemblerReseaux } from "../src/lib/reseaux.js";
import { publierFil, publierTweet } from "../src/lib/publication-x.js";
import { composerAlerteTweetLong } from "../src/lib/tweet-long-auto-alertes.js";
import { finTweetLong } from "../src/lib/tweet-long.js";
import { FICHE } from "./lib/recit-fixture.js";

// Publications X en quatre formats (tweet long, carte + fil, chiffre, tient) :
// ni réseau ni vraie base. Buffer est simulé, Claude aussi (et ne doit jamais
// être appelé pour la carte, le chiffre ou le tient), la base est en mémoire.
// Décembre 2026 : heure d'hiver, Paris = UTC+1.

const CLE = "bufferCleSecreteDeTest1234567890";
const ENV = { VERCEL_ENV: "production", BUFFER_API_KEY: CLE, BUFFER_CHANNEL_ID_X: "canalX" };
const paris = (iso) => new Date(`${iso}+01:00`);
const silence = { log() {}, error() {}, warn() {} };
const JOUR = 24 * 3600 * 1000;

// Textes réseaux (étape 3 ter) assemblés par le code, avec marqueurs ; tous
// leurs nombres sont dans la fiche (2 200, 20 %, 3 millions, 1 830).
const RESEAUX = assemblerReseaux({
  fil: {
    accroche: "Un Smic à 2 200 euros brut, soit 20 % de plus d'un coup.",
    suspense: "Qui paierait la hausse ?",
    tweet2: "Le Smic brut est aujourd'hui de 1 830 euros. {NOM} veut le relever en une fois.",
    tweet3: "3 millions de salariés seraient concernés, sans étude d'impact publiée.",
    angle_mort: "le coût pour les petites entreprises n'est pas chiffré.",
    point_solide: "un gain réel pour les bas salaires.",
  },
  chiffre: { valeur: "20 %", explication: "de hausse d'un coup pour le Smic brut.", mesure_courte: "un Smic à 2 200 euros brut" },
  tient: {
    titre: "Smic à 2 200 euros",
    tient: [{ texte: "Les bas salaires gagneraient nettement.", court: "Les bas salaires gagnent" }],
    tient_pas: [{ texte: "Le coût pour les PME n'est pas chiffré.", court: "Le coût PME n'est pas chiffré" }],
  },
});
const FICHE_RESEAUX = { ...FICHE, reseaux: RESEAUX };

// Corps de tweet long valide pour la fiche (voir scripts/tweet-long-auto.test.js).
const CORPS = `🔎 Un Smic à 2 200 euros brut, c'est 20 % de plus d'un coup pour 3 millions de salariés.

CANDIDAT_ICI veut redonner du pouvoir d'achat aux bas salaires, mais qui paierait la facture d'une hausse aussi rapide ?

L'intelligence artificielle de Perlimpinpin a épluché la proposition.

📊 Ce que révèle notre analyse :

⚪ Aujourd'hui, le Smic brut est de 1 830 euros par mois.

🟢 Pour les salariés au Smic, le gain serait réel et immédiat sur la fiche de paie.

🔴 Pour les petites entreprises, la facture n'est pas chiffrée. C'est le principal angle mort de la proposition.

🟠 En Espagne, le salaire minimum est passé de 736 à 900 euros en 2019. L'emploi y a ensuite moins progressé, sans que l'effet soit tranché.

Reste à savoir comment concilier un gain rapide pour les salariés et la survie des plus petites entreprises. Une hausse par paliers annuels, avec une étude d'impact publiée, rendrait la mesure plus solide.`;
const corpsPour = (candidat) => CORPS.replace("CANDIDAT_ICI", candidat === "Fabien Roussel" ? "Fabien Roussel (@Fabien_Roussel)" : candidat);

function fiches(liste) {
  return {
    liste: async () => liste.map(({ ficheId, candidat, titre, publieLe, contenu }) => ({ ficheId, candidat, titre, publieLe, aReseaux: Boolean((contenu ?? FICHE_RESEAUX).reseaux?.fil) })),
    lire: async (id) => {
      const f = liste.find((x) => x.ficheId === id);
      return f ? { ficheId: id, slug: null, candidat: f.candidat, titre: f.titre ?? `Titre ${id}`, contenu: f.contenu ?? FICHE_RESEAUX, score: 51, publieLe: f.publieLe } : null;
    },
  };
}

function fauxClaude() {
  const appels = [];
  return {
    appels,
    appelerClaude: async (message) => {
      const candidat = /CANDIDAT : (.+)/.exec(message)?.[1]?.trim() ?? "";
      appels.push(candidat);
      return { texte: corpsPour(candidat), usage: { input_tokens: 4000, output_tokens: 500 } };
    },
  };
}

function base({ publications = [], ignorees = [], reglages = {} } = {}) {
  return creerBaseMemoireTweets({ publications, ignorees, reglages: { id: 1, actif: true, activeLe: new Date("2026-12-01T00:00:00Z"), plafondGenerationsJour: 50, generationsJour: null, generationsCompte: 0, alertePropositionsLe: null, alerteReserveLe: null, alerteStockLe: null, ...reglages } });
}
const lignes = (db) => db.tweetLongPublication.lignes;

function preparation(db, liste, extra = {}) {
  const claude = fauxClaude();
  const mails = [];
  const deps = { prisma: db, env: ENV, fiches: fiches(liste), appelerClaude: claude.appelerClaude, lirePrompt: async () => "CANDIDAT : [CANDIDAT]\nCOMPTE : [HANDLE_X]\n[ANALYSE]", cleConfiguree: true, maintenant: paris("2026-12-10T10:00:00"), alerter: async (d) => mails.push(d), log: silence, ...extra };
  return { deps, claude, mails };
}

// Faux Buffer (api.buffer.com, uploads.buffer.com) : journal des appels.
function fauxBuffer({ postKo = null } = {}) {
  const appels = [];
  const fetch = async (url, options = {}) => {
    const corps = options.body ? JSON.parse(options.body) : {};
    const hote = new URL(url).host;
    appels.push({ hote, corps });
    const repondre = (status, json) => ({ ok: status < 400, status, json: async () => json });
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
  return { fetch, appels, creations: () => appels.filter((a) => a.corps.query?.includes("createPost")).map((a) => a.corps.variables.input), televersements: () => appels.filter((a) => a.hote === "uploads.buffer.com") };
}

function robot(db, b, extra = {}) {
  const mails = [];
  const appelsFil = [];
  const options = {
    prisma: db,
    env: ENV,
    publier: (d) => publierTweet(d, { env: ENV, fetch: b.fetch, attendre: async () => {} }),
    publierFil: (d) => (appelsFil.push(d), publierFil(d, { env: ENV, fetch: b.fetch, attendre: async () => {} })),
    maintenant: paris("2026-12-10T08:30:00"),
    alerter: async (d) => mails.push(d),
    log: silence,
    ...extra,
  };
  return { mails, appelsFil, options };
}

// Post validé d'un format donné (textes déjà remplis comme à la validation).
function valide(n, { format = "tweet_long", candidat = "Fabien Roussel", ficheId = n, ...extra } = {}) {
  const fil = format === "carte" ? [1, 2, 3].map((i) => ({ corps: `${i + 1}/ suite {NOM}`, texte: `${i + 1}/ suite ${candidat}` })) : null;
  return { id: `v${n}`, ficheId, candidat, titre: `Titre ${ficheId}`, format, corps: `Tweet ${n}`, texte: format === "tweet_long" ? `Tweet ${n}\n\n${finTweetLong(`https://perlimpinpin.ai/declarations/${ficheId}`)}` : `Tweet ${n} de ${candidat}`, tweetsFil: fil, statut: "valide", ordre: n, creeLe: new Date("2026-12-01T00:00:00Z"), ...extra };
}

// ─── Créneaux ─────────────────────────────────────────────────────────────────

test("créneaux par défaut : 8h30 → 08:30 ; 9h → rien ; 12h30, 18h, 21h ; double déclenchement → une seule publication", async () => {
  assert.deepEqual(CRENEAUX_X_DEFAUT, ["08:30", "12:30", "18:00", "21:00"]);
  const db = base({ publications: [1, 2, 3, 4, 5].map((n) => valide(n, { candidat: n % 2 ? "Fabien Roussel" : "Marie Durand" })) });
  assert.deepEqual(db.tweetLongReglages.lignes[0].creneaux, CRENEAUX_X_DEFAUT);
  const b = fauxBuffer();
  const r = robot(db, b);
  const tous = await Promise.all([passageRobot(r.options), passageRobot(r.options), passageRobot(r.options)]);
  assert.equal(tous.filter((x) => x.resultat === "publie").length, 1);
  assert.equal(tous.find((x) => x.resultat === "publie").creneau, "08:30");
  const a9h = await passageRobot({ ...r.options, maintenant: paris("2026-12-10T09:00:00") });
  assert.equal(a9h.resultat, "ignore");
  assert.match(a9h.raison, /08:30 déjà servi/);
  for (const [heure, creneau] of [["12:30", "12:30"], ["18:00", "18:00"], ["21:00", "21:00"]]) {
    const x = await passageRobot({ ...r.options, maintenant: paris(`2026-12-10T${heure}:00`) });
    assert.equal(x.resultat, "publie", heure);
    assert.equal(x.creneau, creneau);
  }
  assert.equal(b.creations().length, 4);
  // 8h29 : aucun créneau encore passé.
  assert.equal((await passageRobot({ ...r.options, maintenant: paris("2026-12-11T08:29:00") })).raison, "aucun créneau passé aujourd’hui");
});

test("créneaux à la demie : heure d'hiver (UTC+1) et d'été (UTC+2)", () => {
  assert.equal(creneauCourant(CRENEAUX_X_DEFAUT, new Date("2026-12-10T07:30:00Z")).creneau, "08:30");
  assert.equal(creneauCourant(CRENEAUX_X_DEFAUT, new Date("2026-12-10T07:29:00Z")).creneau, null);
  assert.equal(creneauCourant(CRENEAUX_X_DEFAUT, new Date("2026-12-10T11:30:00Z")).creneau, "12:30");
  assert.equal(creneauCourant(CRENEAUX_X_DEFAUT, new Date("2026-07-10T06:30:00Z")).creneau, "08:30");
  assert.equal(creneauCourant(CRENEAUX_X_DEFAUT, new Date("2026-07-10T06:29:00Z")).creneau, null);
  assert.equal(creneauCourant(CRENEAUX_X_DEFAUT, new Date("2026-07-10T10:30:00Z")).creneau, "12:30");
  assert.equal(creneauCourant(CRENEAUX_X_DEFAUT, new Date("2026-07-10T19:00:00Z")).creneau, "21:00");
  assert.equal(creneauCourant(CRENEAUX_X_DEFAUT, new Date("2026-07-10T19:00:00Z")).dernierDuJour, true);
});

test("pas de rattrapage : à 12h30 avec 8h30 manqué, un seul post publié, 08:30 noté « non servi »", async () => {
  const db = base({ publications: [1, 2].map((n) => valide(n, { candidat: n === 1 ? "A" : "B" })) });
  const b = fauxBuffer();
  const r = await passageRobot(robot(db, b, { maintenant: paris("2026-12-10T12:30:00") }).options);
  assert.equal(r.creneau, "12:30");
  assert.deepEqual(r.manques, ["08:30"]);
  assert.equal(b.creations().length, 1);
});

// ─── Tirage des formats ───────────────────────────────────────────────────────

test("tirage : sur 1 000 tirages, répartition proche des poids ; jamais deux fois le même format de suite", () => {
  let graine = 42;
  const aleatoire = () => ((graine = (graine * 1103515245 + 12345) % 2147483648) / 2147483648);
  const compte = (poids) => {
    const n = Object.fromEntries(FORMATS_X.map((f) => [f, 0]));
    for (let i = 0; i < 1000; i++) n[tirerFormat({ poids, aleatoire })] += 1;
    return n;
  };
  for (const [f, v] of Object.entries(compte({ tweet_long: 25, carte: 25, chiffre: 25, tient: 25 }))) assert.ok(v > 200 && v < 300, `${f} : ${v}`);
  const inegal = compte({ tweet_long: 70, carte: 10, chiffre: 10, tient: 10 });
  assert.ok(inegal.tweet_long > 640 && inegal.tweet_long < 760, `tweet_long : ${inegal.tweet_long}`);
  assert.equal(compte({ tweet_long: 0, carte: 100, chiffre: 0, tient: 0 }).carte, 1000);
  let precedent = null;
  for (let i = 0; i < 1000; i++) {
    const f = tirerFormat({ poids: { tweet_long: 25, carte: 25, chiffre: 25, tient: 25 }, eviter: precedent, aleatoire });
    assert.notEqual(f, precedent);
    precedent = f;
  }
  // Un seul format possible : il revient (rien d'autre à proposer).
  assert.equal(tirerFormat({ poids: { tweet_long: 0, carte: 100, chiffre: 0, tient: 0 }, eviter: "carte" }), "carte");
});

test("préparation : propositions jamais deux fois du même format de suite ; carte, chiffre, tient sans appel à Claude", async () => {
  const liste = Array.from({ length: 12 }, (_, i) => ({ ficheId: 200 + i, candidat: i % 2 ? "Fabien Roussel" : "Marie Durand", publieLe: new Date(paris("2026-12-10T10:00:00").getTime() - (i + 1) * JOUR) }));
  const db = base({ reglages: { reserveCible: 30, poidsFormats: { tweet_long: 0, carte: 34, chiffre: 33, tient: 33 } } });
  const { deps, claude } = preparation(db, liste);
  for (let i = 0; i < 4; i++) await preparerCore({ ...deps, maintenant: new Date(deps.maintenant.getTime() + i * 3600 * 1000) });
  const formats = lignes(db).filter((l) => l.statut === "propose").sort((a, b) => a.creeLe - b.creeLe).map((l) => l.format);
  assert.equal(formats.length, 12);
  formats.forEach((f, i) => i && assert.notEqual(f, formats[i - 1]));
  assert.equal(claude.appels.length, 0);
  // Texte rempli par le code : compte X du candidat, score, lien ; marqueurs gardés dans le corps.
  const carte = lignes(db).find((l) => l.format === "carte");
  assert.match(carte.texte, /Note : .* 51\/100/);
  assert.match(carte.corps, /\{CANDIDAT\}/);
  assert.equal(carte.tweetsFil.length, 3);
  assert.match(carte.tweetsFil[2].texte, /https:\/\/perlimpinpin\.ai\/declarations\//);
});

test("couple (fiche, format) jamais proposé deux fois ; fiche ignorée jamais proposée ; fiche sans textes réseaux → tweet long seulement", async () => {
  const sansReseaux = { ...FICHE, reseaux: undefined };
  const liste = [
    { ficheId: 1, candidat: "Fabien Roussel", publieLe: new Date(paris("2026-12-09T10:00:00")) },
    { ficheId: 2, candidat: "Marie Durand", publieLe: new Date(paris("2026-12-08T10:00:00")) },
    { ficheId: 3, candidat: "Paul Martin", publieLe: new Date(paris("2026-12-07T10:00:00")), contenu: sansReseaux },
  ];
  const db = base({ reglages: { reserveCible: 50 }, ignorees: [{ ficheId: 2, raison: "rejetée par Arno", creeLe: new Date() }] });
  const { deps } = preparation(db, liste);
  for (let i = 0; i < 6; i++) await preparerCore({ ...deps, maintenant: new Date(deps.maintenant.getTime() + i * 3600 * 1000) });
  const proposes = lignes(db).filter((l) => l.statut === "propose");
  const couples = proposes.map((l) => `${l.ficheId}|${l.format}`);
  assert.equal(new Set(couples).size, couples.length);
  assert.deepEqual(proposes.filter((l) => l.ficheId === 1).map((l) => l.format).sort(), ["carte", "chiffre", "tient", "tweet_long"]);
  assert.ok(!proposes.some((l) => l.ficheId === 2));
  assert.deepEqual(proposes.filter((l) => l.ficheId === 3).map((l) => l.format), ["tweet_long"]);
  assert.equal(proposes.length, 5);
  assert.equal((await preparerCore(deps)).raison, "plus aucune fiche disponible");
});

test("contrôles carte / chiffre / tient : tiret cadratin ou nombre absent → ce couple seulement est rejeté", async () => {
  const fiche = { ficheId: 7, candidat: "Fabien Roussel", contenu: FICHE_RESEAUX, score: 51 };
  assert.equal(controlerFormatReseaux(RESEAUX.fil, fiche, "carte").valide, true);
  const cadratin = controlerFormatReseaux([RESEAUX.chiffre.tweet.replace(".", " — ")], fiche, "chiffre");
  assert.ok(cadratin.erreurs.some((e) => e.includes("tiret cadratin")));
  const nombre = controlerFormatReseaux([RESEAUX.tient.tweet.replace("Smic à 2 200 euros", "Smic à 2 500 euros")], fiche, "tient");
  assert.ok(nombre.erreurs.some((e) => e.includes("« 2500 »")));
  const sansNom = controlerFormatReseaux([RESEAUX.chiffre.tweet.replace("{CANDIDAT}", "Le candidat")], fiche, "chiffre");
  assert.ok(sansNom.erreurs.some((e) => e.includes("pas nommé")));
  const sansScore = controlerFormatReseaux([RESEAUX.chiffre.tweet.replace("{SCORE}/100", "")], fiche, "chiffre");
  assert.ok(sansScore.erreurs.some((e) => e.includes("{SCORE}")));

  // Préparation : chiffre refusé pour la fiche → rejeté ; la fiche reste disponible pour les autres formats.
  const contenu = { ...FICHE_RESEAUX, reseaux: { ...RESEAUX, chiffre: { ...RESEAUX.chiffre, tweet: RESEAUX.chiffre.tweet.replace(".", " — ") } } };
  const db = base({ reglages: { reserveCible: 50, poidsFormats: { tweet_long: 0, carte: 0, chiffre: 100, tient: 0 } } });
  const { deps, mails } = preparation(db, [{ ficheId: 8, candidat: "Fabien Roussel", publieLe: new Date(), contenu }]);
  const r = await preparerCore(deps);
  assert.deepEqual(r.rejetes, [{ ficheId: 8, format: "chiffre" }]);
  assert.equal(db.tweetLongFicheIgnoree.lignes.length, 0);
  assert.ok(mails.some((m) => m.type === "ignoree" && m.format === "chiffre"));
  db.tweetLongReglages.lignes[0].poidsFormats = { tweet_long: 0, carte: 0, chiffre: 0, tient: 100 };
  assert.equal((await preparerCore(deps)).creees.length, 1);
  assert.equal(lignes(db).find((l) => l.statut === "propose").format, "tient");
});

// ─── Relecture ────────────────────────────────────────────────────────────────

test("relecture de la carte : 4 tweets modifiables séparément, parties fixes par le code, refus → validation impossible ; recharger ; régénérer réservé au tweet long", async () => {
  const db = base({ reglages: { reserveCible: 1, poidsFormats: { tweet_long: 0, carte: 100, chiffre: 0, tient: 0 } } });
  const { deps } = preparation(db, [{ ficheId: 9, candidat: "Fabien Roussel", publieLe: new Date() }]);
  await preparerCore(deps);
  const p = lignes(db)[0];
  assert.equal(p.format, "carte");
  const gabarits = [p.corps, ...p.tweetsFil.map((t) => t.corps)];
  const modifies = [...gabarits];
  modifies[2] = "3/ Le coût n'est pas chiffré, regrette-t-on chez {NOM}.";
  assert.deepEqual(await modifierCore(deps, p.id, modifies), { ok: true });
  assert.equal(lignes(db)[0].tweetsFil[1].texte, "3/ Le coût n'est pas chiffré, regrette-t-on chez Fabien Roussel.");
  assert.equal(lignes(db)[0].corps, gabarits[0]);
  // Score retiré à la main : refusé, validation impossible.
  const sansScore = [gabarits[0].replace("{SCORE}/100", "62/100"), ...gabarits.slice(1)];
  const r = await modifierCore(deps, p.id, sansScore);
  assert.ok(r.refus.some((e) => e.includes("{SCORE}")));
  assert.equal((await validerCore(deps, p.id)).ok, false);
  assert.match((await regenererCore(deps, p.id)).erreur, /Seul le tweet long/);
  assert.deepEqual(await rechargerCore(deps, p.id), { ok: true });
  assert.equal(lignes(db)[0].corps, gabarits[0]);
  assert.deepEqual(await validerCore(deps, p.id), { ok: true });
  assert.equal(lignes(db)[0].statut, "valide");
  assert.match(lignes(db)[0].texte, /@Fabien_Roussel/);
});

test("rejeter une carte : la même fiche reste proposable dans un autre format", async () => {
  const db = base({ reglages: { reserveCible: 1, poidsFormats: { tweet_long: 0, carte: 100, chiffre: 0, tient: 0 } } });
  const { deps } = preparation(db, [{ ficheId: 10, candidat: "Fabien Roussel", publieLe: new Date() }]);
  await preparerCore(deps);
  assert.deepEqual(await rejeterCore(deps, lignes(db)[0].id), { ok: true });
  assert.equal((await preparerCore(deps)).creees.length, 0);
  db.tweetLongReglages.lignes[0].poidsFormats = { tweet_long: 0, carte: 100, chiffre: 100, tient: 0 };
  await preparerCore(deps);
  assert.equal(lignes(db).find((l) => l.statut === "propose").format, "chiffre");
});

// ─── Règles de publication ────────────────────────────────────────────────────

test("règle candidat : file [Attal, Attal, Philippe] après une publication Attal → Philippe, puis Attal", async () => {
  const publiee = { ...valide(50, { candidat: "Gabriel Attal", ficheId: 50 }), statut: "publie", ordre: null, jourParis: new Date("2026-12-09T00:00:00Z"), creneau: "21:00", publieLe: paris("2026-12-09T21:00:00") };
  const db = base({ publications: [publiee, valide(1, { candidat: "Gabriel Attal" }), valide(2, { candidat: "Gabriel Attal" }), valide(3, { candidat: "Édouard Philippe" })] });
  const r = robot(db, fauxBuffer());
  assert.equal((await passageRobot(r.options)).publication.id, "v3");
  assert.equal((await passageRobot({ ...r.options, maintenant: paris("2026-12-10T12:30:00") })).publication.id, "v1");
  // Les autres gardent leur place : v2 reste dans la file.
  assert.equal(lignes(db).find((l) => l.id === "v2").statut, "valide");
  assert.ok(!r.mails.some((m) => m.avertissement));
});

test("règle des 3 jours : fiche publiée il y a 2 jours dans un autre format → sautée ; il y a 3 jours → acceptée", async () => {
  const autreFormat = (jour) => ({ ...valide(60, { format: "chiffre", candidat: "Marie Durand", ficheId: 70 }), statut: "publie", ordre: null, jourParis: new Date(`${jour}T00:00:00Z`), creneau: "18:00", publieLe: paris(`${jour}T18:00:00`) });
  const file = () => [valide(1, { format: "carte", candidat: "Fabien Roussel", ficheId: 70 }), valide(2, { candidat: "Paul Martin", ficheId: 71 })];
  // Dernière publication : un autre candidat, pour isoler la règle de la fiche.
  const autre = { ...valide(61, { candidat: "Léa Petit", ficheId: 99 }), statut: "publie", ordre: null, jourParis: new Date("2026-12-09T00:00:00Z"), creneau: "21:00", publieLe: paris("2026-12-09T21:00:00") };
  const db2 = base({ publications: [autreFormat("2026-12-08"), autre, ...file()] });
  assert.equal((await passageRobot(robot(db2, fauxBuffer()).options)).publication.id, "v2");
  const db3 = base({ publications: [autreFormat("2026-12-07"), autre, ...file()] });
  assert.equal((await passageRobot(robot(db3, fauxBuffer()).options)).publication.id, "v1");
  // Fonction pure : même règle.
  const joursFiche = new Map([[70, "2026-12-08"]]);
  assert.equal(choisirDansLaFile(file(), { joursFiche, jour: "2026-12-10" }).publication.id, "v2");
  assert.equal(choisirDansLaFile(file(), { joursFiche, jour: "2026-12-11" }).publication.id, "v1");
});

test("aucun post ne respecte les règles → le premier part quand même, avec un avertissement sur la ligne (pas d'e-mail)", async () => {
  const publiee = { ...valide(50, { candidat: "Gabriel Attal", ficheId: 50 }), statut: "publie", ordre: null, jourParis: new Date("2026-12-09T00:00:00Z"), creneau: "21:00", publieLe: paris("2026-12-09T21:00:00") };
  const db = base({ publications: [publiee, valide(1, { candidat: "Gabriel Attal" }), valide(2, { candidat: "Gabriel Attal" })] });
  const r = robot(db, fauxBuffer());
  const res = await passageRobot(r.options);
  assert.equal(res.resultat, "publie");
  assert.equal(res.publication.id, "v1");
  assert.deepEqual(r.mails, []);
  assert.match(lignes(db).find((l) => l.id === "v1").avertissement, /Aucun post de la file ne respectait les règles/);
});

test("planning de la page : « passera après » quand la règle candidat décale un post", () => {
  const file = [valide(1, { candidat: "Gabriel Attal" }), valide(2, { candidat: "Gabriel Attal" }), valide(3, { candidat: "Édouard Philippe" })];
  const creneaux = [{ jour: "2026-12-10", creneau: "08:30" }, { jour: "2026-12-10", creneau: "12:30" }, { jour: "2026-12-10", creneau: "18:00" }];
  const ordre = ordreDePublication(file, creneaux, { dernierCandidat: "Gabriel Attal" });
  assert.deepEqual(ordre.map((o) => [o.publication.id, o.prevu.creneau]), [["v3", "08:30"], ["v1", "12:30"], ["v2", "18:00"]]);
});

// ─── Images et fil ────────────────────────────────────────────────────────────

test("images : tweet long sans image ; carte avec image sur le premier tweet du fil seulement ; case décochée → sans image", async () => {
  const db = base({ publications: [valide(1, { format: "tweet_long", candidat: "A" }), valide(2, { format: "carte", candidat: "B" }), valide(3, { format: "chiffre", candidat: "C" })] });
  const b = fauxBuffer();
  const r = robot(db, b);
  await passageRobot(r.options);
  assert.equal(b.televersements().length, 0);
  assert.deepEqual(b.creations()[0].assets, []);
  assert.equal(b.creations()[0].metadata, undefined);
  assert.equal(lignes(db).find((l) => l.id === "v1").imageUrl, null);

  await passageRobot({ ...r.options, maintenant: paris("2026-12-10T12:30:00") });
  assert.equal(b.televersements()[0].corps.url, "https://perlimpinpin.ai/api/carte/2?format=score");
  const fil = b.creations()[1];
  assert.deepEqual(fil.assets, []);
  assert.equal(fil.metadata.twitter.thread.length, 4);
  assert.deepEqual(fil.metadata.twitter.thread[0].assets, [{ image: { id: "asset1" } }]);
  assert.ok(fil.metadata.twitter.thread.slice(1).every((t) => t.assets.length === 0));
  assert.equal(fil.text, fil.metadata.twitter.thread[0].text);

  db.tweetLongReglages.lignes[0].imagesFormats = { tweet_long: false, carte: true, chiffre: false, tient: true };
  await passageRobot({ ...r.options, maintenant: paris("2026-12-10T18:00:00") });
  assert.equal(b.televersements().length, 1);
  assert.deepEqual(b.creations()[2].assets, []);
  // Case cochée pour le chiffre : image « chiffre ».
  const db2 = base({ publications: [valide(4, { format: "chiffre" })] });
  const b2 = fauxBuffer();
  await passageRobot(robot(db2, b2).options);
  assert.equal(b2.televersements()[0].corps.url, "https://perlimpinpin.ai/api/carte/4?format=chiffre");
});

test("fil : publierFil appelé avec les 4 tweets ; échec du fil → echec, e-mail, créneau suivant normal", async () => {
  const db = base({ publications: [valide(1, { format: "carte", candidat: "A" }), valide(2, { format: "tient", candidat: "B" })] });
  const ko = fauxBuffer({ postKo: "Thread refusé par X" });
  const r = robot(db, ko);
  const a = await passageRobot(r.options);
  assert.equal(r.appelsFil.length, 1);
  assert.deepEqual(r.appelsFil[0].tweets, ["Tweet 1 de A", "2/ suite A", "3/ suite A", "4/ suite A"]);
  assert.equal(a.resultat, "echec");
  assert.equal(lignes(db).find((l) => l.id === "v1").statut, "echec");
  const mail = r.mails.find((m) => m.type === "echec");
  assert.equal(mail.format, "carte");
  assert.match(composerAlerteTweetLong(mail).objet, /Carte/);
  const ok = fauxBuffer();
  const b = await passageRobot({ ...r.options, publier: (d) => publierTweet(d, { env: ENV, fetch: ok.fetch, attendre: async () => {} }), maintenant: paris("2026-12-10T12:30:00") });
  assert.equal(b.resultat, "publie");
  assert.equal(b.publication.id, "v2");
});

test("e-mail de publication d'un fil : format et lien du premier tweet", async () => {
  // E-mail de publication : seulement avec la case « E-mail à chaque publication » cochée.
  const db = base({ publications: [valide(1, { format: "carte" })], reglages: { emailChaquePublication: true } });
  const r = robot(db, fauxBuffer());
  await passageRobot(r.options);
  const mail = composerAlerteTweetLong(r.mails.find((m) => m.type === "publie"));
  assert.match(mail.objet, /^Carte publié/);
  assert.match(mail.texte, /Format : Carte \(avec image\)/);
  assert.match(mail.texte, /Lien du premier tweet du fil : https:\/\/x\.com\/PerlimpinpinAI\/status\/1/);
  assert.match(mail.texte, /\[4\/4\]\n4\/ suite Fabien Roussel/);
});

test("tweets longs validés avant la migration (sans colonne format) : publiés normalement comme tweet long", async () => {
  const ancien = valide(1);
  delete ancien.format;
  delete ancien.tweetsFil;
  const db = base({ publications: [ancien] });
  assert.equal(lignes(db)[0].format, "tweet_long");
  const b = fauxBuffer();
  const r = robot(db, b);
  const res = await passageRobot(r.options);
  assert.equal(res.resultat, "publie");
  assert.equal(r.appelsFil.length, 0);
  assert.equal(b.creations()[0].text, ancien.texte);
  assert.equal(res.publication.format, "tweet_long");
  assert.deepEqual(r.mails, []);
});
