import test from "node:test";
import assert from "node:assert/strict";
import { creerBaseMemoireTweets } from "../src/lib/tweet-long-auto-memoire.js";
import { autreVarianteCore, modifierCore, passageRobot, planning, preparerCourtsCore, REGLAGES_DEFAUT, regenererCore, rejeterCore, validerCore, validerReglages, verifierAlertes } from "../src/lib/tweet-long-auto.js";
import { controlerTweetCourt, fichesEligiblesCourt, lireReponseCourt, tirerFicheCourt, tirerVariante } from "../src/lib/x-court.js";
import { publierFil, RELECTURES_LIEN } from "../src/lib/publication-x.js";
import { composerAlerteTweetLong } from "../src/lib/tweet-long-auto-alertes.js";
import { FICHE } from "./lib/recit-fixture.js";

// Format « court » des publications X (branche x-tweets-courts) : ni réseau
// ni vraie base. Claude et Buffer sont simulés, la base est en mémoire.
// Décembre : heure d'hiver (Paris = UTC+1) ; juillet : heure d'été (UTC+2).

const ENV = { VERCEL_ENV: "production", BUFFER_API_KEY: "bufferCleSecreteDeTest1234567890", BUFFER_CHANNEL_ID_X: "canalX" };
const paris = (iso) => new Date(`${iso}+01:00`);
const ete = (iso) => new Date(`${iso}+02:00`);
const silence = { log() {}, error() {}, warn() {} };
const COURTS = ["10:30", "15:00", "19:30"];

function base({ publications = [], ignorees = [], reglages = {} } = {}) {
  return creerBaseMemoireTweets({ publications, ignorees, reglages: { id: 1, actif: true, activeLe: new Date("2026-01-01T00:00:00Z"), creneauxCourts: COURTS, plafondGenerationsJour: 50, generationsJour: null, generationsCompte: 0, ...reglages } });
}
const lignes = (db) => db.tweetLongPublication.lignes;

// Post validé d'un des quatre formats, et tweet court validé.
const normal = (n, { format = "chiffre", candidat = `Candidat ${n}`, ficheId = n, ...extra } = {}) => ({ id: `n${n}`, ficheId, candidat, titre: `Titre ${ficheId}`, format, corps: `Tweet ${n}`, texte: `Tweet ${n} de ${candidat}`, statut: "valide", ordre: n, creeLe: new Date("2026-12-01T00:00:00Z"), ...extra });
const court = (n, { candidat = `Candidat ${n}`, ficheId = n, variante = "verdict", ...extra } = {}) => ({
  id: `c${n}`,
  ficheId,
  candidat,
  titre: `Titre ${ficheId}`,
  format: "court",
  variante,
  corps: `{CANDIDAT} promet ${n}.`,
  texte: `${candidat} promet ${n}.\n🟠 Partiellement fondé.`,
  tweetsFil: [{ corps: "L’analyse complète : {LIEN}", texte: `L’analyse complète : https://perlimpinpin.ai/declarations/${ficheId}` }],
  statut: "valide",
  ordre: 100 + n,
  creeLe: new Date("2026-12-01T00:00:00Z"),
  ...extra,
});
// Publication passée (tous formats), servie au créneau `creneau` du jour `jour`.
const passee = (p, jour, creneau) => ({ ...p, statut: "publie", ordre: null, jourParis: new Date(`${jour}T00:00:00Z`), creneau, publieLe: paris(`${jour}T${creneau}:00`) });

function espions() {
  const appels = [];
  return {
    appels,
    publier: async (d) => (appels.push({ type: "tweet", ...d }), { bufferPostId: "b1", lienX: "https://x.com/PerlimpinpinAI/status/1" }),
    publierFil: async (d) => (appels.push({ type: "fil", ...d }), { bufferPostId: "b2", lienX: "https://x.com/PerlimpinpinAI/status/2" }),
  };
}
const robot = (db, b, maintenant, mails = []) => passageRobot({ prisma: db, publier: b.publier, publierFil: b.publierFil, env: ENV, maintenant, alerter: async (d) => mails.push(d), log: silence });

// ─── Créneaux ────────────────────────────────────────────────────────────────

test("créneaux : 10h30, 15h, 19h30 → seul un tweet court part ; 8h30, 12h30, 18h, 21h → jamais un tweet court", async () => {
  const publications = [1, 2, 3, 4].map((n) => normal(n)).concat([5, 6, 7].map((n) => court(n)));
  const db = base({ publications });
  const b = espions();
  const attendu = [["08:30", false], ["10:30", true], ["12:30", false], ["15:00", true], ["18:00", false], ["19:30", true], ["21:00", false]];
  for (const [heure, estCourt] of attendu) {
    const r = await robot(db, b, paris(`2026-12-10T${heure}:00`));
    assert.equal(r.creneau, heure);
    assert.equal(r.resultat, "publie", `${heure} : ${r.raison}`);
    assert.equal(r.publication.format === "court", estCourt, `${heure} : format ${r.publication.format}`);
  }
  assert.equal(b.appels.length, 7);
  // Un créneau court avec la file courte vide n'emprunte pas un post des quatre formats.
  const vide = base({ publications: [normal(1)] });
  const mails = [];
  const r = await robot(vide, espions(), paris("2026-12-10T10:30:00"), mails);
  assert.equal(r.resultat, "non_servi");
  assert.equal(lignes(vide).find((l) => l.id === "n1").statut, "valide");
  assert.deepEqual(mails.map((m) => [m.type, m.format]), [["vide", "court"]]);
  // Et l'inverse : file des quatre formats vide à 12h30, le tweet court attend son créneau.
  const seulCourt = base({ publications: [court(1)] });
  assert.equal((await robot(seulCourt, espions(), paris("2026-12-10T12:30:00"))).resultat, "non_servi");
  assert.equal(lignes(seulCourt).find((l) => l.id === "c1").statut, "valide");
});

test("créneaux : pas de rattrapage, d'une file comme de l'autre", async () => {
  const db = base({ publications: [normal(1), normal(2), court(5), court(6)] });
  const b = espions();
  // Robot absent à 10h30 : à 12h35, c'est 12h30 (quatre formats) qui est servi ; 10h30 est noté non servi.
  const r = await robot(db, b, paris("2026-12-10T12:35:00"));
  assert.equal(r.creneau, "12:30");
  assert.equal(r.publication.format, "chiffre");
  assert.deepEqual(r.manques, ["08:30", "10:30"]);
  assert.equal(lignes(db).filter((l) => l.format === "court" && l.statut === "valide").length, 2);
  // À 12h50, le créneau est déjà servi : rien ne part.
  assert.equal((await robot(db, b, paris("2026-12-10T12:50:00"))).raison, "créneau 12:30 déjà servi");
  // À 15h10, le tweet court part sur 15h00.
  const c = await robot(db, b, paris("2026-12-10T15:10:00"));
  assert.equal(c.creneau, "15:00");
  assert.equal(c.publication.format, "court");
  assert.equal(b.appels.length, 2);
});

test("créneaux : double déclenchement au même créneau court → une seule publication", async () => {
  const db = base({ publications: [court(1), court(2), court(3)] });
  const b = espions();
  const maintenant = paris("2026-12-10T15:00:00");
  const resultats = await Promise.all([robot(db, b, maintenant), robot(db, b, maintenant), robot(db, b, maintenant)]);
  assert.equal(resultats.filter((r) => r.resultat === "publie").length, 1);
  assert.equal(b.appels.length, 1);
  assert.equal(lignes(db).filter((l) => l.creneau === "15:00").length, 1);
});

test("créneaux : heure d'été et heure d'hiver", async () => {
  for (const [instant, attendu] of [
    [ete("2026-07-10T10:30:00"), "10:30"],
    [ete("2026-07-10T10:29:00"), "08:30"],
    [ete("2026-07-10T19:30:00"), "19:30"],
    [paris("2026-12-10T10:30:00"), "10:30"],
    [paris("2026-12-10T10:29:00"), "08:30"],
    [new Date("2026-07-10T08:30:00Z"), "10:30"], // 10h30 à Paris en été
    [new Date("2026-12-10T09:30:00Z"), "10:30"], // 10h30 à Paris en hiver
    [new Date("2026-03-29T08:30:00Z"), "10:30"], // jour du passage à l'heure d'été
    [new Date("2026-10-25T09:30:00Z"), "10:30"], // jour du passage à l'heure d'hiver
  ]) {
    const db = base({ publications: [normal(1), court(2)] });
    const r = await robot(db, espions(), instant);
    assert.equal(r.creneau, attendu, instant.toISOString());
    assert.equal(r.publication.format === "court", attendu === "10:30" || attendu === "19:30");
  }
});

// ─── Tirage des fiches ───────────────────────────────────────────────────────

test("tirage au hasard : sur 1 000 tirages, toutes les fiches éligibles sortent ; une fiche ignorée ou déjà passée au format court jamais", () => {
  const fiches = Array.from({ length: 8 }, (_, i) => ({ ficheId: i + 1, candidat: `C${i + 1}` }));
  const eligibles = fichesEligiblesCourt(fiches, { ignorees: new Set([2]), couples: new Set(["3|court", "4|chiffre"]), dansLaFile: new Set([5]), joursFiche: new Map([[6, "2026-12-09"], [7, "2026-12-01"]]), jour: "2026-12-10", joursEntreFiche: 3 });
  assert.deepEqual(eligibles.map((f) => f.ficheId), [1, 4, 7, 8]);
  const vues = new Map();
  for (let i = 0; i < 1000; i++) {
    const f = tirerFicheCourt(eligibles);
    vues.set(f.ficheId, (vues.get(f.ficheId) ?? 0) + 1);
  }
  assert.deepEqual([...vues.keys()].sort((a, b) => a - b), [1, 4, 7, 8]);
  for (const n of vues.values()) assert.ok(n > 150, `tirage déséquilibré : ${[...vues]}`);
  // Sans priorité aux fiches récentes : l'ordre de la liste ne change rien au tirage.
  assert.equal(tirerFicheCourt(eligibles, () => 0).ficheId, 1);
  assert.equal(tirerFicheCourt(eligibles, () => 0.99).ficheId, 8);
  // Délai réglable : à 0 jour, la fiche 6 redevient possible.
  assert.ok(fichesEligiblesCourt(fiches, { jour: "2026-12-10", joursFiche: new Map([[6, "2026-12-09"]]), joursEntreFiche: 0 }).some((f) => f.ficheId === 6));
});

test("tirage des variantes : poids égaux par défaut, « Autre variante » n'en ressort jamais la même", () => {
  const vues = new Set();
  for (let i = 0; i < 300; i++) vues.add(tirerVariante({ poids: REGLAGES_DEFAUT.poidsVariantesCourt }));
  assert.deepEqual([...vues].sort(), ["chiffre", "manque", "verdict"]);
  for (let i = 0; i < 100; i++) assert.notEqual(tirerVariante({ poids: REGLAGES_DEFAUT.poidsVariantesCourt, exclue: "verdict" }), "verdict");
  assert.equal(tirerVariante({ poids: { verdict: 0, chiffre: 100, manque: 0 } }), "chiffre");
  assert.notEqual(tirerVariante({ poids: { verdict: 0, chiffre: 100, manque: 0 }, exclue: "chiffre" }), "chiffre");
});

// ─── Règles d'enchaînement (tous formats) ────────────────────────────────────

test("règle candidat tous formats : carte Attal à 12h30, file courte [Attal, Philippe] → Philippe part à 15h", async () => {
  const carte = passee(normal(50, { format: "carte", candidat: "Gabriel Attal", ficheId: 50 }), "2026-12-10", "12:30");
  const db = base({ publications: [carte, court(1, { candidat: "Gabriel Attal", ficheId: 60 }), court(2, { candidat: "Édouard Philippe", ficheId: 61 })] });
  const r = await robot(db, espions(), paris("2026-12-10T15:00:00"));
  assert.equal(r.publication.candidat, "Édouard Philippe");
  assert.equal(lignes(db).find((l) => l.id === "c1").statut, "valide");
  // La page le montre aussi : « passera après ».
  const reglages = db.tweetLongReglages.lignes[0];
  const db2 = base({ publications: [carte, court(1, { candidat: "Gabriel Attal", ficheId: 60 }), court(2, { candidat: "Édouard Philippe", ficheId: 61 })] });
  const file = lignes(db2).filter((l) => l.statut === "valide").sort((a, b) => a.ordre - b.ordre);
  const ordre = await planning({ prisma: db2, reglages, file, maintenant: paris("2026-12-10T14:00:00") });
  assert.deepEqual(ordre.map((o) => [o.publication.candidat, o.prevu.creneau]), [["Édouard Philippe", "15:00"], ["Gabriel Attal", "19:30"]]);
});

test("règle des 3 jours : fiche publiée en « chiffre » il y a 2 jours → sautée au format court", async () => {
  const chiffre = passee(normal(70, { candidat: "Marie Durand", ficheId: 70 }), "2026-12-08", "18:00");
  const autre = passee(normal(99, { candidat: "Paul Martin", ficheId: 99 }), "2026-12-10", "12:30");
  const db = base({ publications: [chiffre, autre, court(1, { candidat: "Marie Durand", ficheId: 70 }), court(2, { candidat: "Léa Petit", ficheId: 71 })] });
  const r = await robot(db, espions(), paris("2026-12-10T15:00:00"));
  assert.equal(r.publication.ficheId, 71);
  // Trois jours après, la fiche 70 repasse.
  const db3 = base({ publications: [chiffre, autre, court(1, { candidat: "Marie Durand", ficheId: 70 }), court(2, { candidat: "Léa Petit", ficheId: 71 })] });
  assert.equal((await robot(db3, espions(), paris("2026-12-11T15:00:00"))).publication.ficheId, 70);
  // Délai réglé à 1 jour : la fiche 70 passe dès le 10.
  const db1 = base({ publications: [chiffre, autre, court(1, { candidat: "Marie Durand", ficheId: 70 }), court(2, { candidat: "Léa Petit", ficheId: 71 })], reglages: { joursEntreFiche: 1 } });
  assert.equal((await robot(db1, espions(), paris("2026-12-10T15:00:00"))).publication.ficheId, 70);
});

test("aucun tweet court ne respecte les règles : le premier part quand même, avec un avertissement sur la ligne (pas d'e-mail)", async () => {
  const carte = passee(normal(50, { format: "carte", candidat: "Gabriel Attal", ficheId: 50 }), "2026-12-10", "12:30");
  const db = base({ publications: [carte, court(1, { candidat: "Gabriel Attal", ficheId: 60 })] });
  const mails = [];
  const r = await robot(db, espions(), paris("2026-12-10T15:00:00"), mails);
  assert.equal(r.publication.id, "c1");
  assert.deepEqual(mails, []);
  const ligne = lignes(db).find((l) => l.id === "c1");
  assert.match(ligne.avertissement, /même candidat/);
  assert.match(ligne.avertissement, /Aucun post de la file/);
});

// ─── Contrôles ───────────────────────────────────────────────────────────────

const FICHE_ROUSSEL = { ficheId: 9, slug: null, candidat: "Fabien Roussel", score: 51, contenu: FICHE };

// Texte de longueur exacte `n` (tweet complet compté comme X) pour la variante.
function texteDeLongueur(n, variante = "verdict") {
  const debut = "{CANDIDAT} promet un Smic à 2 200 euros brut. Le coût pour les PME n'est pas chiffré";
  const base = controlerTweetCourt(`${debut}.`, FICHE_ROUSSEL, variante).longueur;
  const texte = `${debut}${"a".repeat(Math.max(0, n - base))}.`;
  assert.equal(controlerTweetCourt(texte, FICHE_ROUSSEL, variante).longueur, n);
  return texte;
}

test("controlerTweetCourt : 281 caractères → refus ; 241 → refus (tweet court) ; 240 → accepté ; 210 → avertissement", () => {
  const c281 = controlerTweetCourt(texteDeLongueur(281), FICHE_ROUSSEL, "verdict");
  assert.equal(c281.valide, false);
  assert.ok(c281.erreurs.some((e) => /281 caractères comptés par X/.test(e)));
  const c241 = controlerTweetCourt(texteDeLongueur(241), FICHE_ROUSSEL, "verdict");
  assert.equal(c241.valide, false);
  assert.ok(c241.erreurs.some((e) => /241 caractères : trop long pour un tweet court \(240 au plus\)/.test(e)));
  assert.equal(controlerTweetCourt(texteDeLongueur(240), FICHE_ROUSSEL, "verdict").valide, true);
  const c210 = controlerTweetCourt(texteDeLongueur(210), FICHE_ROUSSEL, "verdict");
  assert.equal(c210.valide, true);
  assert.ok(c210.avertissements.some((a) => a.niveau === "important" && /plus de 200/.test(a.texte)));
  assert.deepEqual(controlerTweetCourt(texteDeLongueur(200), FICHE_ROUSSEL, "verdict").avertissements, []);
  // Un tweet court ordinaire : ni refus ni avertissement de longueur.
  const ok = controlerTweetCourt("{CANDIDAT} promet un Smic à 2 200 euros brut. Le coût pour les PME n'est pas chiffré.", FICHE_ROUSSEL, "verdict");
  assert.equal(ok.valide, true);
  assert.equal(ok.texte, "@Fabien_Roussel promet un Smic à 2 200 euros brut. Le coût pour les PME n'est pas chiffré.\n🟡 Plausible sous condition.");
  assert.equal(ok.texteLien, "L’analyse complète : https://perlimpinpin.ai/declarations/9");
  assert.deepEqual(ok.avertissements, []);
});

test("controlerTweetCourt : candidat absent, lien, 4 lignes, nombre hors fiche, tiret cadratin, méthode → refus", () => {
  const refus = (texte, variante = "verdict") => {
    const c = controlerTweetCourt(texte, FICHE_ROUSSEL, variante);
    assert.equal(c.valide, false, texte);
    return c.erreurs.join(" | ");
  };
  assert.match(refus("Le Smic passerait à 2 200 euros brut. Le coût n'est pas chiffré."), /n’est pas nommé/);
  assert.match(refus("{CANDIDAT} promet un Smic à 2 200 euros. Détails sur https://exemple.fr"), /Lien dans le texte/);
  assert.match(refus("{CANDIDAT} veut 2 200 euros.\nPour tous.\nTout de suite.\nCe qui manque : le coût.", "manque"), /4 lignes/);
  // Verdict : la ligne fixe compte ; 3 lignes du modèle + la pastille = 4.
  assert.match(refus("{CANDIDAT} promet un Smic à 2 200 euros.\nTout de suite.\nLe coût n'est pas chiffré."), /4 lignes/);
  assert.match(refus("{CANDIDAT} promet un Smic à 2 500 euros brut."), /2500/);
  assert.match(refus("{CANDIDAT} promet un Smic à 2 200 euros — sans financement."), /cadratin/);
  assert.match(refus("Selon l'IA, {CANDIDAT} promet un Smic à 2 200 euros."), /méthode, du pipeline ou de l’IA/);
  assert.match(refus("{CANDIDAT} promet un Smic à 2 200 euros. Notre méthodologie le montre."), /méthode/);
  assert.match(refus("@Fabien_Roussel promet un Smic à 2 200 euros."), /Compte @/);
  assert.match(refus("{CANDIDAT} promet un Smic à 2 200 euros. #Smic"), /Hashtag/);
  // Chiffre : le candidat est nommé par la ligne fixe du code.
  assert.equal(controlerTweetCourt("20 % de hausse d'un coup : le Smic brut passerait à 2 200 euros.", FICHE_ROUSSEL, "chiffre").valide, true);
});

test("« barème » : le barème d'un impôt est permis, notre barème de notation non", () => {
  const ok = controlerTweetCourt("{CANDIDAT} promet un Smic à 2 200 euros brut. Le barème des cotisations n'est pas précisé.", FICHE_ROUSSEL, "verdict");
  assert.equal(ok.valide, true, ok.erreurs.join(" | "));
  for (const texte of ["{CANDIDAT} promet un Smic à 2 200 euros brut. Notre barème le juge fragile.", "{CANDIDAT} promet un Smic à 2 200 euros brut, selon le barème de notation."]) {
    const c = controlerTweetCourt(texte, FICHE_ROUSSEL, "verdict");
    assert.equal(c.valide, false, texte);
    assert.ok(c.erreurs.some((e) => /méthode/.test(e)));
  }
});

test("« fiche » : jamais de renvoi à notre fiche d'analyse ; « fiche de paie » permis", () => {
  for (const texte of ["{CANDIDAT} promet un Smic à 2 200 euros brut. Selon la fiche, le coût n'est pas chiffré.", "{CANDIDAT} promet un Smic à 2 200 euros brut. Les fiches ne disent rien du coût."]) {
    const c = controlerTweetCourt(texte, FICHE_ROUSSEL, "verdict");
    assert.equal(c.valide, false, texte);
    assert.ok(c.erreurs.some((e) => /méthode/.test(e)));
  }
  assert.equal(controlerTweetCourt("{CANDIDAT} promet 20 % de plus sur la fiche de paie, soit 2 200 euros brut.", FICHE_ROUSSEL, "verdict").valide, true);
});

test("variante chiffre : le modèle ne nomme pas le candidat (la ligne du code le nomme déjà)", () => {
  const double = controlerTweetCourt("2 200 euros brut : c'est le Smic que {CANDIDAT} vise, 20 % de plus d'un coup.", FICHE_ROUSSEL, "chiffre");
  assert.equal(double.valide, false);
  assert.ok(double.erreurs.some((e) => /Variante chiffre : le candidat est déjà nommé/.test(e)));
  const seul = controlerTweetCourt("2 200 euros brut : c'est le Smic visé, 20 % de plus d'un coup.", FICHE_ROUSSEL, "chiffre");
  assert.equal(seul.valide, true);
  assert.equal(seul.texte.match(/@Fabien_Roussel/g).length, 1);
  // En verdict et en manque, {CANDIDAT} reste obligatoire.
  assert.equal(controlerTweetCourt("{CANDIDAT} veut un Smic à 2 200 euros brut.\nCe qui manque : le coût pour les PME.", FICHE_ROUSSEL, "manque").valide, true);
});

test("score et appréciation : jamais écrits par le modèle (un texte du modèle contenant un score est refusé)", () => {
  for (const texte of [
    "{CANDIDAT} promet un Smic à 2 200 euros brut, noté 18/100.",
    "{CANDIDAT} promet un Smic à 2 200 euros brut : 18 sur 100.",
    "{CANDIDAT} promet un Smic à 2 200 euros brut. Score : 18.",
    "{CANDIDAT} promet un Smic à 2 200 euros brut. Plausible sous condition.",
    "{CANDIDAT} promet un Smic à 2 200 euros brut. 🟠",
    "{CANDIDAT} promet un Smic à 2 200 euros brut. {SCORE}",
  ]) {
    const c = controlerTweetCourt(texte, FICHE_ROUSSEL, "verdict");
    assert.equal(c.valide, false, texte);
  }
  // Le score n'apparaît que dans la ligne écrite par le code (variante chiffre).
  const c = controlerTweetCourt("2 200 euros brut : c'est le Smic visé, 20 % de plus d'un coup.", FICHE_ROUSSEL, "chiffre");
  assert.equal(c.texte.split("\n").at(-1), "La mesure de @Fabien_Roussel obtient 51/100.");
  // Avertissements : point d'exclamation, mot en majuscules (pas un sigle).
  const a = controlerTweetCourt("{CANDIDAT} promet un Smic à 2 200 euros brut ! Le coût n'est JAMAIS chiffré pour les PME.", FICHE_ROUSSEL, "verdict");
  assert.equal(a.valide, true);
  assert.ok(a.avertissements.some((x) => /exclamation/.test(x.texte)));
  assert.ok(a.avertissements.some((x) => /JAMAIS/.test(x.texte)));
  assert.ok(!a.avertissements.some((x) => /PME/.test(x.texte)));
});

test("réponse du modèle : JSON { texte } lu, éventuellement dans un bloc de code", () => {
  assert.equal(lireReponseCourt('{ "texte": "Bonjour" }'), "Bonjour");
  assert.equal(lireReponseCourt('```json\n{ "texte": "A\\nB" }\n```'), "A\nB");
  assert.equal(lireReponseCourt("pas de JSON"), null);
  assert.equal(lireReponseCourt('{ "autre": 1 }'), null);
});

// ─── Publication ─────────────────────────────────────────────────────────────

test("lien en réponse coché → publierFil avec 2 tweets ; décoché → publierTweet ; jamais d'image", async () => {
  // E-mail de publication : seulement avec la case « E-mail à chaque publication » cochée.
  const coche = base({ publications: [court(1, { candidat: "Fabien Roussel", ficheId: 9 })], reglages: { emailChaquePublication: true } });
  const b = espions();
  const mails = [];
  await robot(coche, b, paris("2026-12-10T10:30:00"), mails);
  assert.equal(b.appels.length, 1);
  assert.equal(b.appels[0].type, "fil");
  assert.equal(b.appels[0].tweets.length, 2);
  assert.equal(b.appels[0].tweets[1], "L’analyse complète : https://perlimpinpin.ai/declarations/9");
  assert.equal(b.appels[0].imageUrl, null);
  const mail = composerAlerteTweetLong(mails.find((m) => m.type === "publie"));
  assert.match(mail.objet, /^Court · verdict publié/);
  assert.match(mail.texte, /\[2\/2\]\nL’analyse complète/);

  const decoche = base({ publications: [court(1, { candidat: "Fabien Roussel", ficheId: 9 })], reglages: { lienEnReponseCourt: false, emailChaquePublication: true } });
  const b2 = espions();
  const mails2 = [];
  await robot(decoche, b2, paris("2026-12-10T10:30:00"), mails2);
  assert.equal(b2.appels.length, 1);
  assert.equal(b2.appels[0].type, "tweet");
  assert.equal(b2.appels[0].imageUrl, null);
  assert.doesNotMatch(b2.appels[0].texte, /perlimpinpin\.ai/);
  assert.match(composerAlerteTweetLong(mails2.find((m) => m.type === "publie")).texte, /case « lien en réponse » décochée/);
});

test("Buffer : une seule relecture du lien (4 requêtes au plus pour un fil de 2)", async () => {
  assert.equal(RELECTURES_LIEN, 1);
  const requetes = [];
  const fetch = async (url, init) => {
    const corps = JSON.parse(init.body);
    requetes.push(corps.query);
    const r = (json) => ({ status: 200, ok: true, json: async () => json });
    if (corps.query.includes("organizations")) return r({ data: { account: { organizations: [{ id: "org1" }] } } });
    if (corps.query.includes("channels")) return r({ data: { channels: [{ id: "canalX", service: "twitter", isDisconnected: false, isLocked: false }] } });
    if (corps.query.includes("createPost")) {
      assert.equal(corps.variables.input.metadata.twitter.thread.length, 2);
      return r({ data: { createPost: { post: { id: "p1", status: "sending", externalLink: null } } } });
    }
    return r({ data: { post: { id: "p1", status: "sending", externalLink: null } } });
  };
  const res = await publierFil({ tweets: ["Tweet court", "L’analyse complète : https://perlimpinpin.ai/declarations/9"] }, { env: ENV, fetch, attendre: async () => {} });
  assert.equal(requetes.length, 4);
  assert.equal(res.lienX, null);
});

test("e-mail réserve : tweets courts comptés à part, alerte une fois par jour", async () => {
  const db = base({ publications: [...Array.from({ length: 10 }, (_, i) => normal(i + 1)), court(1)] });
  const mails = [];
  assert.deepEqual(await verifierAlertes({ prisma: db, maintenant: paris("2026-12-10T21:05:00"), alerter: async (d) => mails.push(d) }), ["reserve_court"]);
  assert.deepEqual(mails, [{ type: "reserve_court", nombre: 1, seuil: 6, parJour: 3 }]);
  assert.match(composerAlerteTweetLong(mails[0]).objet, /plus que 1 tweet court validé/);
  assert.deepEqual(await verifierAlertes({ prisma: db, maintenant: paris("2026-12-10T21:35:00"), alerter: async (d) => mails.push(d) }), []);
});

// ─── Préparation (robot horaire) ─────────────────────────────────────────────

function fichesDeTest(liste) {
  return {
    liste: async () => liste.map(({ ficheId, candidat }) => ({ ficheId, candidat, titre: `Titre ${ficheId}`, publieLe: new Date("2026-11-01T00:00:00Z"), aReseaux: true })),
    lire: async (id) => {
      const f = liste.find((x) => x.ficheId === id);
      return f ? { ficheId: id, slug: null, candidat: f.candidat, titre: `Titre ${id}`, contenu: FICHE, score: 51, publieLe: new Date("2026-11-01T00:00:00Z") } : null;
    },
  };
}

function claudeCourt(reponses) {
  const appels = [];
  return {
    appels,
    appelerClaudeCourt: async (message) => {
      appels.push(message);
      const texte = reponses[Math.min(appels.length - 1, reponses.length - 1)];
      return { texte: JSON.stringify({ texte }), usage: { input_tokens: 3000, output_tokens: 80 } };
    },
  };
}

const PROMPT = "Candidat : [CANDIDAT]\nVariante : [VARIANTE]\n[CONSIGNE_VARIANTE]\n[FICHE]";

test("préparation : au plus 2 tweets courts par passage, un refus rejette le couple (fiche, court) et le robot tire une autre fiche", async () => {
  const db = base({ publications: [court(1, { candidat: "Paul Martin", ficheId: 4, statut: "valide" })] });
  const claude = claudeCourt(["{CANDIDAT} promet un Smic à 2 200 euros brut, noté 18/100.", "{CANDIDAT} promet un Smic à 2 200 euros brut. Le coût pour les PME n'est pas chiffré."]);
  const mails = [];
  const liste = [1, 2, 3, 4, 5].map((ficheId) => ({ ficheId, candidat: `Candidat ${ficheId}` }));
  const deps = { prisma: db, env: ENV, fiches: fichesDeTest(liste), cleConfiguree: true, lirePromptCourt: async () => PROMPT, appelerClaudeCourt: claude.appelerClaudeCourt, maintenant: paris("2026-12-10T10:00:00"), alerter: async (d) => mails.push(d), aleatoire: () => 0 };
  const r = await preparerCourtsCore(deps);
  assert.equal(r.creees.length, 2);
  assert.equal(r.rejetes.length, 1);
  assert.equal(claude.appels.length, 3);
  // Toujours la variante tirée dans le message, la fiche, jamais le score.
  assert.match(claude.appels[0], /Variante : verdict/);
  assert.match(claude.appels[0], /2 200 euros brut/);
  assert.doesNotMatch(claude.appels[0], /operationnalite|notation/);
  const rejete = lignes(db).find((l) => l.statut === "rejete");
  assert.equal(rejete.format, "court");
  assert.equal(rejete.ficheId, 1);
  assert.match(rejete.erreur, /Score ou note/);
  assert.deepEqual(mails.map((m) => [m.type, m.format]), [["ignoree", "court"]]);
  const proposes = lignes(db).filter((l) => l.statut === "propose");
  assert.deepEqual(proposes.map((l) => l.ficheId), [2, 3]);
  for (const p of proposes) {
    assert.equal(p.format, "court");
    assert.equal(p.variante, "verdict");
    assert.equal(p.imageUrl, null);
    assert.equal(p.nbGenerations, 1);
    assert.match(p.texte, /^Candidat \d promet un Smic/);
    assert.equal(p.tweetsFil[0].texte, `L’analyse complète : https://perlimpinpin.ai/declarations/${p.ficheId}`);
  }
  // Les appels comptent dans le plafond du jour.
  assert.equal(db.tweetLongReglages.lignes[0].generationsCompte, 3);
  // Réserve : 1 validé + 2 proposés < 9 → encore 2 au passage suivant ; la
  // fiche 4 (dans la file) n'est jamais tirée, la fiche 1 (rejetée) non plus.
  const r2 = await preparerCourtsCore({ ...deps, maintenant: paris("2026-12-10T11:00:00") });
  assert.deepEqual(r2.creees.length, 1);
  assert.equal(r2.raison, "plus aucune fiche disponible pour le format court");
  assert.deepEqual(lignes(db).filter((l) => l.statut === "propose").map((l) => l.ficheId).sort(), [2, 3, 5]);
});

test("préparation : réserve courte pleine → aucun appel ; plafond atteint → arrêt", async () => {
  const pleine = base({ publications: Array.from({ length: 9 }, (_, i) => court(i + 1, { ficheId: 100 + i })) });
  const claude = claudeCourt(["x"]);
  const deps = { prisma: pleine, env: ENV, fiches: fichesDeTest([{ ficheId: 1, candidat: "A" }]), cleConfiguree: true, lirePromptCourt: async () => PROMPT, appelerClaudeCourt: claude.appelerClaudeCourt, maintenant: paris("2026-12-10T10:00:00") };
  assert.match((await preparerCourtsCore(deps)).raison, /réserve courte suffisante \(9\/9\)/);
  assert.equal(claude.appels.length, 0);
  const auPlafond = base({ reglages: { plafondGenerationsJour: 11, generationsJour: "2026-12-10", generationsCompte: 11 } });
  const r = await preparerCourtsCore({ ...deps, prisma: auPlafond });
  assert.equal(r.raison, "plafond de générations du jour atteint");
  assert.equal(claude.appels.length, 0);
  // Hors production : rien.
  assert.equal((await preparerCourtsCore({ ...deps, env: { VERCEL_ENV: "preview" } })).resultat, "ignore");
});

// ─── Relecture ───────────────────────────────────────────────────────────────

test("relecture : seule la phrase est modifiable, contrôles relancés ; un refus empêche la validation", async () => {
  const propose = { ...court(1, { candidat: "Fabien Roussel", ficheId: 9 }), statut: "propose", ordre: null };
  const db = base({ publications: [propose] });
  const deps = { prisma: db, fiches: fichesDeTest([{ ficheId: 9, candidat: "Fabien Roussel" }]), maintenant: paris("2026-12-10T10:00:00") };
  // Texte refusé (trop long) : enregistré, validation impossible.
  const r = await modifierCore(deps, "c1", texteDeLongueur(281));
  assert.equal(r.ok, true);
  assert.ok(r.refus.some((e) => /281/.test(e)));
  assert.equal((await validerCore(deps, "c1")).ok, false);
  // Texte correct : la ligne fixe et le tweet de lien restent ceux du code.
  await modifierCore(deps, "c1", "{CANDIDAT} promet 2 200 euros brut.\n🟢 Exemplaire.");
  assert.equal((await validerCore(deps, "c1")).ok, false, "pastille écrite à la main : refus");
  await modifierCore(deps, "c1", "{CANDIDAT} promet un Smic à 2 200 euros brut. Les PME paieraient.");
  const v = await validerCore(deps, "c1");
  assert.equal(v.ok, true);
  const l = lignes(db).find((x) => x.id === "c1");
  assert.equal(l.statut, "valide");
  assert.equal(l.texte, "@Fabien_Roussel promet un Smic à 2 200 euros brut. Les PME paieraient.\n🟡 Plausible sous condition.");
  assert.equal(l.tweetsFil[0].texte, "L’analyse complète : https://perlimpinpin.ai/declarations/9");
});

test("relecture : Régénérer (même variante), Autre variante (une autre), Rejeter ce couple", async () => {
  const propose = { ...court(1, { candidat: "Fabien Roussel", ficheId: 9, variante: "manque" }), statut: "propose", ordre: null };
  const db = base({ publications: [propose, { ...court(2, { ficheId: 10 }), statut: "propose", ordre: null }] });
  const claude = claudeCourt(["{CANDIDAT} veut un Smic à 2 200 euros brut.\nCe qui manque : le coût pour les PME."]);
  const deps = { prisma: db, env: ENV, fiches: fichesDeTest([{ ficheId: 9, candidat: "Fabien Roussel" }]), cleConfiguree: true, lirePromptCourt: async () => PROMPT, appelerClaudeCourt: claude.appelerClaudeCourt, maintenant: paris("2026-12-10T10:00:00") };
  assert.equal((await regenererCore(deps, "c1")).ok, true);
  assert.match(claude.appels[0], /Variante : manque/);
  assert.equal(lignes(db).find((l) => l.id === "c1").variante, "manque");
  const r = await autreVarianteCore({ ...deps, aleatoire: () => 0 }, "c1");
  assert.match(claude.appels[1], /Variante : verdict/);
  // Même phrase, variante verdict : le code ajoute la ligne pastille + appréciation.
  assert.equal(r.ok, true);
  assert.equal(lignes(db).find((l) => l.id === "c1").variante, "verdict");
  assert.equal(lignes(db).find((l) => l.id === "c1").nbGenerations, 2);
  assert.equal((await rejeterCore(deps, "c2")).ok, true);
  assert.equal(lignes(db).find((l) => l.id === "c2").statut, "rejete");
});

test("réglages : créneaux courts propres, jamais un créneau des quatre formats ; anciens appels sans champs courts acceptés", () => {
  const ok = validerReglages({ actif: true, creneaux: ["08:30", "12:30", "18:00", "21:00"], creneauxCourts: ["19:30", "10:30", "15:00"], reserveCible: 12, seuilAlerte: 8, plafondGenerationsJour: 11, poidsVariantesCourt: { verdict: 50, chiffre: 25, manque: 25 }, lienEnReponseCourt: false, reserveCibleCourt: 9, seuilAlerteCourt: 6, joursEntreFiche: 4 });
  assert.deepEqual(ok.donnees.creneauxCourts, ["10:30", "15:00", "19:30"]);
  assert.equal(ok.donnees.lienEnReponseCourt, false);
  assert.equal(ok.donnees.joursEntreFiche, 4);
  assert.match(validerReglages({ creneaux: ["08:30", "12:30"], creneauxCourts: ["12:30"], reserveCible: 12, seuilAlerte: 8, plafondGenerationsJour: 11 }).erreur, /un créneau sert une seule file/);
  assert.match(validerReglages({ creneaux: ["08:30"], creneauxCourts: ["10:15"], reserveCible: 12, seuilAlerte: 8, plafondGenerationsJour: 11 }).erreur, /pile ou à la demie/);
  assert.match(validerReglages({ creneaux: ["08:30"], poidsVariantesCourt: { verdict: 0, chiffre: 0, manque: 0 }, reserveCible: 12, seuilAlerte: 8, plafondGenerationsJour: 11 }).erreur, /Au moins une variante/);
  assert.deepEqual(validerReglages({ creneaux: ["08:30"], creneauxCourts: [], reserveCible: 12, seuilAlerte: 8, plafondGenerationsJour: 11 }).donnees.creneauxCourts, []);
  assert.equal(REGLAGES_DEFAUT.plafondGenerationsJour, 11);
  assert.deepEqual(REGLAGES_DEFAUT.creneauxCourts, ["10:30", "15:00", "19:30"]);
});
