import test from "node:test";
import assert from "node:assert/strict";
import { creerBaseMemoire } from "../src/lib/instagram-memoire.js";
import { passageRobot, publierMaintenantCore, verifierAlertes, menageBlob, reessayer, deplacer, retirer, validerReglages, enregistrerReglagesCore, planning } from "../src/lib/instagram-robot.js";
import { blocageProgrammation, controlerLegende, controlerProgrammation, compterHashtags, compterMentions } from "../src/lib/instagram-controles.js";
import { programmerCore, urlSlideValide } from "../src/lib/instagram-programmation.js";
import { configInstagram, masquerSecrets } from "../src/lib/instagram-api.js";
import { creneauCourant, instantParis, libelleCreneau, partiesParis, prochainsCreneaux } from "../src/lib/instagram-horaire.js";
import { composerAlerteInstagram, envoyerAlerteInstagram } from "../src/lib/instagram-alertes.js";
import { reserve } from "../src/lib/instagram-page.js";

// Publication automatique Instagram : ni réseau ni vraie base. L'API Graph
// (graph.facebook.com) est simulée (fetch), la base est en mémoire
// (src/lib/instagram-memoire.js, avec l'index unique (jourParis, creneau)),
// l'attente entre deux vérifications est nulle.
// Décembre 2026 : heure d'hiver, Paris = UTC+1.

const JETON = "EAAjetonSecretDeTest1234567890";
const ENV = { VERCEL_ENV: "production", INSTAGRAM_USER_ID: "1789", INSTAGRAM_TOKEN: JETON, INSTAGRAM_API_VERSION: "v26.0" };
const paris = (iso) => new Date(`${iso}+01:00`); // heure murale de Paris en hiver
const DIX_H_CINQ = paris("2026-12-10T10:05:00");
const silence = { log() {}, error() {}, warn() {} };

function publication(n, extra = {}) {
  return { id: `p${n}`, format: "une mesure", reference: `fiche-${n}`, candidat: "Candidat", titre: `Titre ${n}`, slides: [`https://x.public.blob.vercel-storage.com/instagram/p${n}/1.jpg`, `https://x.public.blob.vercel-storage.com/instagram/p${n}/2.jpg`], legende: "Légende", ordre: n, statut: "en_attente", jourParis: null, creneau: null, ...extra };
}

function base({ publications = [1, 2, 3, 4, 5, 6, 7].map((n) => publication(n)), reglages = {} } = {}) {
  return creerBaseMemoire({ publications, reglages: { id: 1, actif: true, activeLe: new Date("2026-12-01T00:00:00Z"), creneaux: ["10:00", "18:00"], seuilAlerte: 6, alerteFileLe: null, ...reglages } });
}

// Faux graph.facebook.com : journal des appels, réponses plausibles.
function fauxGraph({ echecA = null, code = 100, quota = 3 } = {}) {
  const appels = [];
  let n = 0;
  const fetch = async (url, options = {}) => {
    const u = new URL(url);
    const corps = options.body ? Object.fromEntries(new URLSearchParams(options.body)) : Object.fromEntries(u.searchParams);
    const chemin = u.pathname.replace(/^\/v[\d.]+/, "");
    appels.push({ hote: u.host, methode: options.method, chemin, corps });
    // Laisse les autres exécutions avancer (concurrence réaliste).
    await new Promise((r) => setImmediate(r));
    const repondre = (status, json) => ({ ok: status < 400, status, json: async () => json });
    if (echecA && chemin.endsWith(echecA)) return repondre(400, { error: { message: `Refus simulé (access_token=${corps.access_token})`, code } });
    if (chemin.endsWith("/content_publishing_limit")) return repondre(200, { data: [{ quota_usage: quota, config: { quota_total: 100 } }] });
    if (chemin.endsWith("/media") && options.method === "POST") return repondre(200, { id: `c${++n}` });
    if (chemin.endsWith("/media_publish")) return repondre(200, { id: "media42" });
    if (corps.fields === "status_code,status") return repondre(200, { status_code: "FINISHED" });
    if (corps.fields === "permalink") return repondre(200, { permalink: "https://www.instagram.com/p/ABC/" });
    if (corps.fields === "username") return repondre(200, { username: "perlimpinpin.ai", id: "1789" });
    return repondre(404, { error: { message: "inconnu" } });
  };
  return { fetch, appels };
}

const options = (db, f, extra = {}) => ({ prisma: db, env: ENV, fetch: f.fetch, maintenant: DIX_H_CINQ, attendre: async () => {}, log: silence, ...extra });
const lignes = (db) => db.instagramPublication.lignes;
const publiees = (f) => f.appels.filter((a) => a.chemin.endsWith("/media_publish")).length;
const jour = (l) => l.jourParis?.toISOString().slice(0, 10);

test("10h05 → publie sur le créneau 10:00 (graph.facebook.com)", async () => {
  const db = base();
  const f = fauxGraph();
  const r = await passageRobot(options(db, f));
  assert.equal(r.resultat, "publie");
  assert.equal(r.creneau, "10:00");
  const p = lignes(db).find((l) => l.id === "p1");
  assert.equal(p.statut, "publie");
  assert.equal(p.creneau, "10:00");
  assert.equal(jour(p), "2026-12-10");
  assert.equal(p.permalink, "https://www.instagram.com/p/ABC/");
  assert.ok(f.appels.every((a) => a.hote === "graph.facebook.com"));
  const posts = f.appels.filter((a) => a.methode === "POST").map((a) => a.chemin);
  assert.deepEqual(posts, ["/1789/media", "/1789/media", "/1789/media", "/1789/media_publish"]);
  const carrousel = f.appels.find((a) => a.corps.media_type === "CAROUSEL");
  assert.equal(carrousel.corps.children, "c1,c2");
  assert.equal(carrousel.corps.caption, "Légende");
  assert.equal(f.appels.filter((a) => a.corps.is_carousel_item === "true").length, 2);
  // Quota vérifié avant de publier.
  assert.ok(f.appels.findIndex((a) => a.chemin.endsWith("/content_publishing_limit")) < f.appels.findIndex((a) => a.methode === "POST"));
});

test("11h → rien (10:00 déjà servi) ; 9h → rien (aucun créneau passé)", async () => {
  const db = base();
  await passageRobot(options(db, fauxGraph()));
  const f = fauxGraph();
  const r = await passageRobot(options(db, f, { maintenant: paris("2026-12-10T11:00:00") }));
  assert.equal(r.resultat, "ignore");
  assert.match(r.raison, /10:00 déjà servi/);
  assert.equal(f.appels.length, 0);
  const tot = await passageRobot(options(base(), f, { maintenant: paris("2026-12-10T09:00:00") }));
  assert.match(tot.raison, /aucun créneau/);
  assert.equal(f.appels.length, 0);
});

test("18h05 → publie sur le créneau 18:00 (le carrousel suivant)", async () => {
  const db = base();
  await passageRobot(options(db, fauxGraph()));
  const r = await passageRobot(options(db, fauxGraph(), { maintenant: paris("2026-12-10T18:05:00") }));
  assert.equal(r.resultat, "publie");
  assert.equal(r.creneau, "18:00");
  assert.equal(r.publication.id, "p2");
  assert.deepEqual(lignes(db).filter((l) => l.statut === "publie").map((l) => l.creneau), ["10:00", "18:00"]);
});

test("18h05 avec 10h manqué → un seul post, 10:00 noté « non servi »", async () => {
  const db = base();
  const f = fauxGraph();
  const r = await passageRobot(options(db, f, { maintenant: paris("2026-12-10T18:05:00") }));
  assert.equal(r.resultat, "publie");
  assert.equal(r.creneau, "18:00");
  assert.deepEqual(r.manques, ["10:00"]);
  assert.equal(publiees(f), 1);
  assert.equal(lignes(db).filter((l) => l.statut === "publie").length, 1);
  const manque = lignes(db).find((l) => l.statut === "non_servi");
  assert.equal(manque.creneau, "10:00");
  assert.match(manque.erreur, /pas de rattrapage/);
  // Passages suivants de la soirée : rien de plus.
  for (const h of ["19:00", "20:00", "23:00"]) assert.equal((await passageRobot(options(db, fauxGraph(), { maintenant: paris(`2026-12-10T${h}:00`) }))).resultat, "ignore");
  assert.equal(lignes(db).filter((l) => l.statut === "publie").length, 1);
});

test("créneau antérieur à la mise en route : pas noté « non servi »", async () => {
  const db = base({ reglages: { activeLe: paris("2026-12-10T14:00:00") } });
  const r = await passageRobot(options(db, fauxGraph(), { maintenant: paris("2026-12-10T18:00:00") }));
  assert.equal(r.resultat, "publie");
  assert.equal(r.manques, undefined);
  assert.equal(lignes(db).filter((l) => l.statut === "non_servi").length, 0);
});

test("double déclenchement simultané → une seule publication", async () => {
  const db = base();
  const f = fauxGraph();
  const resultats = await Promise.all([1, 2, 3, 4].map(() => passageRobot(options(db, f))));
  assert.equal(resultats.filter((r) => r.resultat === "publie").length, 1);
  assert.equal(publiees(f), 1);
  assert.deepEqual(lignes(db).map((l) => l.statut), ["publie", "en_attente", "en_attente", "en_attente", "en_attente", "en_attente", "en_attente"]);
  // Le bouton manuel en même temps que le robot : chacun son créneau, jamais deux sur le même.
  const db2 = base();
  const f2 = fauxGraph();
  await Promise.all([passageRobot(options(db2, f2)), passageRobot(options(db2, f2)), publierMaintenantCore(options(db2, f2))]);
  const pris = lignes(db2).filter((l) => l.creneau).map((l) => `${jour(l)} ${l.creneau}`);
  assert.equal(new Set(pris).size, pris.length);
});

test("index unique (jourParis, creneau) : une seconde prise du même créneau échoue", async () => {
  const db = base();
  await passageRobot(options(db, fauxGraph()));
  const p1 = lignes(db).find((l) => l.id === "p1");
  await assert.rejects(db.instagramPublication.updateMany({ where: { id: "p2", statut: "en_attente" }, data: { statut: "en_cours", jourParis: p1.jourParis, creneau: "10:00" } }), { code: "P2002" });
  assert.equal(lignes(db).find((l) => l.id === "p2").statut, "en_attente");
});

test("passage heure d'été / heure d'hiver : créneaux en heure de Paris", async () => {
  // Hiver (UTC+1) et été (UTC+2) : 10:00 à Paris.
  assert.equal(instantParis("2026-12-10", 600).toISOString(), "2026-12-10T09:00:00.000Z");
  assert.equal(instantParis("2026-07-14", 600).toISOString(), "2026-07-14T08:00:00.000Z");
  // Nuits du changement : 29 mars (02:00 → 03:00) et 25 octobre 2026 (03:00 → 02:00).
  assert.equal(instantParis("2026-03-29", 600).toISOString(), "2026-03-29T08:00:00.000Z");
  assert.equal(instantParis("2026-10-25", 1080).toISOString(), "2026-10-25T17:00:00.000Z");
  // Le cron tourne en UTC (« 0 * * * * ») : le bon passage sert le créneau, dans les deux sens.
  for (const [avant, pendant, creneau] of [
    ["2026-03-28T08:00:00Z", "2026-03-28T09:00:00Z", "10:00"], // veille, hiver
    ["2026-03-29T07:00:00Z", "2026-03-29T08:00:00Z", "10:00"], // jour du passage à l'été
    ["2026-10-25T08:00:00Z", "2026-10-25T09:00:00Z", "10:00"], // jour du passage à l'hiver
    ["2026-10-25T16:00:00Z", "2026-10-25T17:00:00Z", "18:00"],
    ["2026-07-14T15:00:00Z", "2026-07-14T16:00:00Z", "18:00"], // été
  ]) {
    const db = base({ reglages: { activeLe: new Date("2026-01-01T00:00:00Z") } });
    if (creneau === "18:00") lignes(db).push(publication(99, { statut: "publie", jourParis: new Date(`${pendant.slice(0, 10)}T00:00:00Z`), creneau: "10:00" }));
    const r1 = await passageRobot(options(db, fauxGraph(), { maintenant: new Date(avant) }));
    assert.equal(r1.resultat, "ignore", `${avant} : rien`);
    const r2 = await passageRobot(options(db, fauxGraph(), { maintenant: new Date(pendant) }));
    assert.equal(r2.resultat, "publie", `${pendant} : publie`);
    assert.equal(r2.creneau, creneau);
  }
  // 23:30 UTC le 10 = déjà le 11 à Paris.
  assert.equal(partiesParis(new Date("2026-12-10T23:30:00Z")).jour, "2026-12-11");
  // Créneau courant : le dernier passé.
  assert.deepEqual(creneauCourant(["18:00", "10:00"], paris("2026-12-10T18:05:00")), { jour: "2026-12-10", creneau: "18:00", precedents: ["10:00"], dernierDuJour: true });
});

test("Preview → aucune publication (ni appel à l'API)", async () => {
  for (const VERCEL_ENV of ["preview", "development", undefined]) {
    const db = base();
    const f = fauxGraph();
    const r = await passageRobot(options(db, f, { env: { ...ENV, VERCEL_ENV } }));
    assert.equal(r.resultat, "ignore");
    assert.equal(f.appels.length, 0);
    assert.ok(lignes(db).every((l) => l.statut === "en_attente"));
    // Même le bouton manuel.
    assert.equal((await publierMaintenantCore(options(db, f, { env: { ...ENV, VERCEL_ENV } }))).resultat, "ignore");
    assert.equal(f.appels.length, 0);
  }
});

test("désactivé → rien", async () => {
  const f = fauxGraph();
  assert.match((await passageRobot(options(base({ reglages: { actif: false } }), f))).raison, /désactivée/);
  assert.equal(f.appels.length, 0);
});

test("erreur 190 → échec, pause automatique et alerte « jeton invalide »", async () => {
  const db = base();
  const alertes = [];
  const r = await passageRobot(options(db, fauxGraph({ echecA: "/media_publish", code: 190 }), { alerter: async (d) => alertes.push(d) }));
  assert.equal(r.resultat, "echec");
  assert.equal(lignes(db)[0].statut, "echec");
  assert.ok(!lignes(db)[0].erreur.includes(JETON), "jamais le jeton dans l'erreur");
  assert.equal(db.instagramReglages.lignes[0].actif, false, "pause automatique");
  assert.deepEqual(alertes.map((a) => a.type), ["jeton"]);
  const mail = composerAlerteInstagram(alertes[0]);
  assert.match(mail.objet, /jeton Instagram invalide/);
  assert.match(mail.texte, /à régénérer dans le portefeuille business/);
  assert.ok(!mail.texte.includes(JETON));
  // En pause : le créneau suivant ne publie rien.
  const f = fauxGraph();
  assert.equal((await passageRobot(options(db, f, { maintenant: paris("2026-12-10T18:05:00") }))).resultat, "ignore");
  assert.equal(f.appels.length, 0);
  // Jeton refusé dès le quota : pause aussi, aucun carrousel consommé.
  const db2 = base();
  const alertes2 = [];
  await passageRobot(options(db2, fauxGraph({ echecA: "/content_publishing_limit", code: 190 }), { alerter: async (d) => alertes2.push(d.type) }));
  assert.equal(db2.instagramReglages.lignes[0].actif, false);
  assert.deepEqual(alertes2, ["jeton"]);
  assert.ok(lignes(db2).every((l) => l.statut === "en_attente"));
});

test("échec : pas de nouvel essai sur ce créneau, le créneau suivant prend le suivant ; « Réessayer »", async () => {
  const db = base();
  const alertes = [];
  const r = await passageRobot(options(db, fauxGraph({ echecA: "/media_publish" }), { alerter: async (d) => alertes.push(d) }));
  assert.equal(r.resultat, "echec");
  assert.match(lignes(db)[0].erreur, /Refus simulé \(access_token=\[jeton masqué\]\)/);
  assert.equal(alertes[0].type, "echec");
  // 11h : pas de nouvel essai sur 10:00.
  const f = fauxGraph();
  assert.equal((await passageRobot(options(db, f, { maintenant: paris("2026-12-10T11:00:00") }))).resultat, "ignore");
  assert.equal(f.appels.length, 0);
  // « Réessayer » : une copie en tête de file, la ligne en échec reste.
  assert.ok((await reessayer(db, "p1", "p1bis")).ok);
  assert.equal(lignes(db).find((l) => l.id === "p1").statut, "echec");
  assert.ok(!(await reessayer(db, "p1", "p1ter")).ok, "pas deux copies");
  // 18h : la copie part (tête de file), pas p2.
  const soir = await passageRobot(options(db, fauxGraph(), { maintenant: paris("2026-12-10T18:05:00") }));
  assert.equal(soir.publication.id, "p1bis");
  assert.equal(soir.creneau, "18:00");
});

test("échec qui ne bloque pas la suite : le créneau suivant prend le carrousel suivant", async () => {
  const db = base();
  await passageRobot(options(db, fauxGraph({ echecA: "/media_publish" })));
  const soir = await passageRobot(options(db, fauxGraph(), { maintenant: paris("2026-12-10T18:05:00") }));
  assert.equal(soir.resultat, "publie");
  assert.equal(soir.publication.id, "p2");
});

test("file vide au créneau : « non servi », alerte une seule fois", async () => {
  const db = base({ publications: [] });
  const alertes = [];
  const alerter = async (d) => alertes.push(d.type);
  assert.equal((await passageRobot(options(db, fauxGraph(), { alerter }))).resultat, "non_servi");
  assert.equal((await passageRobot(options(db, fauxGraph(), { alerter, maintenant: paris("2026-12-10T11:00:00") }))).resultat, "ignore");
  assert.deepEqual(alertes, ["vide"]);
  assert.equal(lignes(db).filter((l) => l.statut === "non_servi").length, 1);
  assert.match(composerAlerteInstagram({ type: "vide", creneau: "10:00" }).objet, /file vide, créneau de 10:00 non servi/);
});

test("mode test INSTAGRAM_DRY_RUN=1 : tout sauf media_publish, noté « simulé »", async () => {
  const db = base();
  const f = fauxGraph();
  const r = await passageRobot(options(db, f, { env: { ...ENV, INSTAGRAM_DRY_RUN: "1" } }));
  assert.equal(r.resultat, "publie");
  assert.equal(r.publication.simulation, true);
  assert.equal(publiees(f), 0);
  assert.ok(f.appels.some((a) => a.corps.media_type === "CAROUSEL"));
});

test("quota atteint → rien publié, créneau noté « non servi »", async () => {
  const db = base();
  const f = fauxGraph({ quota: 100 });
  const r = await passageRobot(options(db, f));
  assert.equal(r.resultat, "non_servi");
  assert.match(r.raison, /quota/);
  assert.ok(!f.appels.some((a) => a.methode === "POST"));
  assert.ok(lignes(db).filter((l) => l.ficheId !== undefined).every((l) => l.statut !== "en_cours"));
});

test("attente du conteneur : toutes les 5 s, 2 minutes au plus", async () => {
  const db = base();
  const f = fauxGraph();
  const fetch = async (url, o) => (String(url).includes("fields=status_code") ? { ok: true, status: 200, json: async () => ({ status_code: "IN_PROGRESS" }) } : f.fetch(url, o));
  const attentes = [];
  const r = await passageRobot(options(db, { fetch }, { attendre: async (ms) => attentes.push(ms) }));
  assert.equal(r.resultat, "echec");
  assert.match(r.raison, /pas prêt après 120 s/);
  assert.equal(attentes.length, 24);
  assert.ok(attentes.every((ms) => ms === 5000));
});

test("« Publier le suivant maintenant » : rattaché au prochain créneau du jour, qu'il consomme", async () => {
  // 14h : 10:00 déjà servi → le post prend 18:00 ; le robot de 18h ne publie rien.
  const db = base();
  await passageRobot(options(db, fauxGraph()));
  const r = await publierMaintenantCore(options(db, fauxGraph(), { maintenant: paris("2026-12-10T14:00:00") }));
  assert.equal(r.resultat, "publie");
  assert.equal(r.creneau, "18:00");
  assert.equal(r.jour, "2026-12-10");
  const f = fauxGraph();
  assert.equal((await passageRobot(options(db, f, { maintenant: paris("2026-12-10T18:05:00") }))).resultat, "ignore");
  assert.equal(publiees(f), 0);
  // Après 18:00 servi : le lendemain 10:00.
  const tard = await publierMaintenantCore(options(db, fauxGraph(), { maintenant: paris("2026-12-10T21:00:00") }));
  assert.equal(`${tard.jour} ${tard.creneau}`, "2026-12-11 10:00");
});

test("carrousel de 11 slides refusé (et 1 slide aussi)", async () => {
  const dims = (n) => Array.from({ length: n }, () => ({ largeur: 1080, hauteur: 1350 }));
  assert.match(controlerProgrammation({ legende: "ok", dimensions: dims(11) }).join(), /10 au plus/);
  assert.match(controlerProgrammation({ legende: "ok", dimensions: dims(1) }).join(), /2 au moins/);
  assert.deepEqual(controlerProgrammation({ legende: "ok", dimensions: dims(10) }), []);
  const db = base({ publications: [] });
  const id = "ig0123456789abcdef012345";
  const slides = Array.from({ length: 11 }, (_, i) => ({ url: `https://x.public.blob.vercel-storage.com/instagram/${id}/${i + 1}.jpg`, largeur: 1080, hauteur: 1350 }));
  const r = await programmerCore({ prisma: db, id, format: "une mesure", ficheId: 4, reference: "fiche-4", legende: "ok", slides });
  assert.ok(r.erreurs);
  assert.equal(lignes(db).length, 0);
  const ok = await programmerCore({ prisma: db, id, format: "une mesure", ficheId: 4, reference: "fiche-4", legende: "ok", slides: slides.slice(0, 10) });
  assert.equal(ok.publication.statut, "en_attente");
  assert.equal(ok.publication.slides.length, 10);
  assert.equal(ok.publication.jourParis, null, "créneau rempli seulement à la publication");
});

test("alerte bloquante → bouton grisé (même alerte que le zip)", () => {
  const blocage = "Crédit manquant pour la photo 2 de X (auteur ou licence) : pas d’archive.";
  assert.equal(blocageProgrammation({ blocage, legende: "ok", nombreSlides: 8 }), blocage);
  assert.match(blocageProgrammation({ blocage: null, legende: "x".repeat(2300), nombreSlides: 8 }), /2200 au plus/);
  assert.match(blocageProgrammation({ blocage: null, legende: "ok", nombreSlides: 11 }), /10 au plus/);
  assert.equal(blocageProgrammation({ blocage: null, legende: "ok", nombreSlides: 8 }), null);
});

test("contrôles : légende, hashtags, mentions, format de la première slide, adresses", () => {
  assert.deepEqual(controlerLegende("Bonjour #un #deux @perlimpinpin"), []);
  assert.match(controlerLegende("x".repeat(2201)).join(), /2200 au plus/);
  assert.match(controlerLegende(Array.from({ length: 31 }, (_, i) => `#h${i}`).join(" ")).join(), /31 hashtags/);
  assert.match(controlerLegende(Array.from({ length: 21 }, (_, i) => `@m${i}`).join(" ")).join(), /21 mentions/);
  assert.equal(compterHashtags("C’est l’#idée, pas un&#39;"), 1);
  assert.equal(compterMentions("écrire à club@perlimpinpin.ai ou @perlimpinpin"), 1);
  assert.match(controlerProgrammation({ legende: "ok", dimensions: [{ largeur: 1080, hauteur: 1350 }, { largeur: 1080, hauteur: 1080 }] }).join(), /Slide 2 : format différent/);
  assert.ok(urlSlideValide("https://abc.public.blob.vercel-storage.com/instagram/ig1/2.jpg", "ig1", 2));
  assert.ok(!urlSlideValide("https://evil.example/instagram/ig1/2.jpg", "ig1", 2));
});

test("jeton : lu dans INSTAGRAM_TOKEN, jamais en base ni dans les messages", () => {
  assert.equal(masquerSecrets(`erreur ${JETON} https://x/?access_token=${JETON}&a=1`, [JETON]), "erreur [jeton masqué] https://x/?access_token=[jeton masqué]&a=1");
  assert.deepEqual(configInstagram(ENV), { jeton: JETON, igId: "1789", version: "v26.0" });
  assert.match(configInstagram({ INSTAGRAM_USER_ID: "1" }).manque, /INSTAGRAM_TOKEN/);
  assert.equal(creerBaseMemoire().instagramJeton, undefined, "pas de table de jeton");
});

test("créneaux prévus de la file et réserve", async () => {
  const db = base();
  await passageRobot(options(db, fauxGraph()));
  const reglages = db.instagramReglages.lignes[0];
  const file = lignes(db).filter((l) => l.statut === "en_attente");
  const prevus = (await planning({ prisma: db, reglages, file, maintenant: paris("2026-12-10T10:30:00") })).map(libelleCreneau);
  assert.deepEqual(prevus.slice(0, 4), ["jeu. 10 déc. 18h", "ven. 11 déc. 10h", "ven. 11 déc. 18h", "sam. 12 déc. 10h"]);
  // Avant 10h, le créneau du jour est encore libre.
  assert.deepEqual(prochainsCreneaux(2, { creneaux: ["10:00", "18:00"], maintenant: paris("2026-12-10T08:00:00") }), [{ jour: "2026-12-10", creneau: "10:00" }, { jour: "2026-12-10", creneau: "18:00" }]);
  assert.deepEqual(reserve(6, ["10:00", "18:00"]), { nombre: 6, parJour: 2, jours: 3 });
  assert.equal(reserve(7, ["10:00", "18:00"]).jours, 3.5);
});

test("alerte « file sous le seuil » : après 18:00, une fois par jour", async () => {
  const db = base({ publications: [publication(1), publication(2)] });
  const envoyees = [];
  const alerter = async (d) => envoyees.push(d);
  await verifierAlertes({ prisma: db, maintenant: paris("2026-12-10T10:05:00"), alerter });
  assert.equal(envoyees.length, 0, "pas avant le dernier créneau");
  await verifierAlertes({ prisma: db, maintenant: paris("2026-12-10T18:00:00"), alerter });
  await verifierAlertes({ prisma: db, maintenant: paris("2026-12-10T19:00:00"), alerter });
  assert.equal(envoyees.length, 1);
  assert.match(composerAlerteInstagram(envoyees[0]).texte, /2 carrousels, soit 1 jour de réserve \(seuil : 6\)/);
  await verifierAlertes({ prisma: db, maintenant: paris("2026-12-11T18:00:00"), alerter });
  assert.equal(envoyees.length, 2);
});

test("e-mails d'alerte : jamais hors production, destinataire", async () => {
  const mail = composerAlerteInstagram({ type: "echec", erreur: "conteneur ERROR", publication: { candidat: "A", titre: "B", creneau: "10:00" } });
  assert.match(mail.objet, /échec \(A · B\)/);
  assert.match(mail.texte, /conteneur ERROR/);
  assert.match(mail.texte, /perlimpinpin\.ai\/test\/instagram/);
  const envoyes = [];
  const smtp = { CLUB_SMTP_HOST: "smtp.test", CLUB_SMTP_PORT: "465", CLUB_SMTP_USER: "club@perlimpinpin.ai", CLUB_SMTP_PASSWORD: "x" };
  const creerTransport = () => ({ sendMail: async (m) => envoyes.push(m) });
  assert.equal((await envoyerAlerteInstagram({ type: "file", nombre: 1, seuil: 6 }, { env: { ...smtp, VERCEL_ENV: "preview" }, creerTransport, log: silence })).statut, "bloque-hors-production");
  assert.equal((await envoyerAlerteInstagram({ type: "file", nombre: 1, seuil: 6 }, { env: { ...smtp, VERCEL_ENV: "production" }, creerTransport, log: silence })).statut, "envoye");
  assert.equal(envoyes[0].to, "club@perlimpinpin.ai");
});

test("file : monter / descendre / retirer ; ménage Blob à 30 jours", async () => {
  const db = base({ publications: [publication(1), publication(2), publication(3)] });
  await deplacer(db, "p3", -1);
  assert.ok((await retirer(db, "p2")).ok);
  const ordre = (await db.instagramPublication.findMany({ where: { statut: "en_attente" }, orderBy: { ordre: "asc" } })).map((p) => p.id);
  assert.deepEqual(ordre, ["p1", "p3"]);
  const vieux = base({ publications: [publication(1, { statut: "publie", publieLe: new Date("2026-10-01T12:00:00Z") }), publication(2, { statut: "publie", publieLe: new Date("2026-12-01T12:00:00Z") })] });
  const supprimees = [];
  assert.equal(await menageBlob({ prisma: vieux, supprimer: async (u) => supprimees.push(...u), maintenant: DIX_H_CINQ }), 1);
  assert.equal(supprimees.length, 2);
  assert.ok(lignes(vieux)[0].slidesSupprimeesLe);
  assert.equal(lignes(vieux).length, 2, "les lignes restent");
});

test("réglages : créneaux par défaut, validation, mise en route", async () => {
  assert.deepEqual(creerBaseMemoire().instagramReglages.lignes, []);
  assert.deepEqual(validerReglages({ actif: true, creneaux: ["18:00", "9:00"], seuilAlerte: "6" }).donnees, { actif: true, creneaux: ["09:00", "18:00"], seuilAlerte: 6 });
  assert.match(validerReglages({ actif: true, creneaux: ["10:00", "10:30"], seuilAlerte: 6 }).erreur, /Un seul créneau par heure/);
  assert.match(validerReglages({ actif: true, creneaux: ["23:30"], seuilAlerte: 6 }).erreur, /23:00 au plus/);
  assert.match(validerReglages({ actif: true, creneaux: [], seuilAlerte: 6 }).erreur, /Au moins un créneau/);
  assert.match(validerReglages({ actif: true, creneaux: ["midi"], seuilAlerte: 6 }).erreur, /illisible/);
  const db = base({ reglages: { actif: false, activeLe: null } });
  await enregistrerReglagesCore(db, { actif: true, creneaux: ["10:00", "18:00"], seuilAlerte: 6 }, DIX_H_CINQ);
  assert.equal(db.instagramReglages.lignes[0].activeLe.getTime(), DIX_H_CINQ.getTime());
});

test("conversion d'une slide : JPEG 1080×1350, sRGB, < 8 Mo (vrai sharp)", async () => {
  const { default: sharp } = await import("sharp");
  const { convertirSlide } = await import("../src/lib/instagram-programmation.js");
  const png = await sharp({ create: { width: 1080, height: 1350, channels: 4, background: { r: 255, g: 228, b: 92, alpha: 0.5 } } }).png().toBuffer();
  const r = await convertirSlide(sharp, png);
  const meta = await sharp(r.jpeg).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 1080);
  assert.equal(meta.height, 1350);
  assert.equal(meta.space, "srgb");
  assert.ok(meta.icc, "profil sRGB embarqué");
  assert.ok(r.octets < 8 * 1024 * 1024);
});

test("route des slides sous le chemin du cookie d'édition (sinon « Mode édition requis »)", async () => {
  const { readFile, access } = await import("node:fs/promises");
  const racine = new URL("../", import.meta.url);
  const lire = (chemin) => readFile(new URL(chemin, racine), "utf8");
  // Chemin du cookie ppp_test_edit, tel que posé par le mode édition de /test.
  const chemin = /path:\s*"([^"]+)"/.exec(await lire("src/app/test/actions.js"))[1];
  assert.equal(chemin, "/test");
  // Adresse appelée par le bouton « Programmer sur Instagram ».
  const url = /fetch\(`([^`?]+)\?/.exec(await lire("src/app/test/BoutonProgrammerInstagram.js"))[1];
  assert.ok(url === chemin || url.startsWith(`${chemin}/`), `${url} hors de ${chemin} : le navigateur n'y envoie pas le cookie`);
  // La route existe bien à cette adresse.
  await access(new URL(`src/app${url}/route.js`, racine));
});
