import test from "node:test";
import assert from "node:assert/strict";
import { creerBaseMemoire } from "../src/lib/instagram-memoire.js";
import { publierSuivant, verifierAlertes, menageBlob, reessayer, deplacer, renouvelerJetonRobot, validerReglages } from "../src/lib/instagram-robot.js";
import { blocageProgrammation, controlerLegende, controlerProgrammation, compterHashtags, compterMentions } from "../src/lib/instagram-controles.js";
import { programmerCore, urlSlideValide } from "../src/lib/instagram-programmation.js";
import { chiffrer, dechiffrer, masquerSecrets, cleDepuisEnv } from "../src/lib/instagram-jeton.js";
import { datesPrevues, instantParis, partiesParis } from "../src/lib/instagram-horaire.js";
import { composerAlerteInstagram, envoyerAlerteInstagram } from "../src/lib/instagram-alertes.js";

// Publication automatique Instagram : ni réseau ni vraie base. L'API
// graph.instagram.com est simulée (fetch), la base est en mémoire
// (src/lib/instagram-memoire.js), l'attente entre deux vérifications est nulle.

const CLE = "a".repeat(64);
const JETON = "IGAAjetonSecretDeTest1234567890";
const ENV = { VERCEL_ENV: "production", INSTAGRAM_USER_ID: "1789", INSTAGRAM_TOKEN: JETON, INSTAGRAM_TOKEN_KEY: CLE, INSTAGRAM_API_VERSION: "v23.0" };
// Samedi 28 novembre 2026, 13:00 à Paris (heure d'hiver, UTC+1).
const MIDI_TRENTE_PASSE = new Date("2026-11-28T12:00:00Z");
const silence = { log() {}, error() {}, warn() {} };

function publication(n, extra = {}) {
  return { id: `p${n}`, format: "une mesure", reference: `fiche-${n}`, candidat: "Candidat", titre: `Titre ${n}`, slides: [`https://x.public.blob.vercel-storage.com/instagram/p${n}/1.jpg`, `https://x.public.blob.vercel-storage.com/instagram/p${n}/2.jpg`], legende: "Légende", ordre: n, statut: "en_attente", ...extra };
}

function base({ publications = [publication(1), publication(2), publication(3)], reglages = {} } = {}) {
  return creerBaseMemoire({ publications, reglages: { id: 1, actif: true, heurePublication: "12:30", seuilAlerte: 3, jourVerrouille: null, alerteFileLe: null, alerteJetonLe: null, ...reglages } });
}

// Faux graph.instagram.com : journal des appels, réponses plausibles.
function fauxInstagram({ echecA = null, quota = 3 } = {}) {
  const appels = [];
  let n = 0;
  const fetch = async (url, options = {}) => {
    const u = new URL(url);
    const corps = options.body ? Object.fromEntries(new URLSearchParams(options.body)) : Object.fromEntries(u.searchParams);
    const chemin = u.pathname.replace(/^\/v[\d.]+/, "");
    appels.push({ methode: options.method, chemin, corps });
    // Laisse les autres exécutions avancer (concurrence réaliste).
    await new Promise((r) => setImmediate(r));
    const repondre = (status, json) => ({ ok: status < 400, status, json: async () => json });
    if (echecA && chemin.endsWith(echecA)) return repondre(400, { error: { message: `Refus simulé (access_token=${corps.access_token})`, code: 100 } });
    if (chemin.endsWith("/content_publishing_limit")) return repondre(200, { data: [{ quota_usage: quota, config: { quota_total: 100 } }] });
    if (chemin.endsWith("/media") && options.method === "POST") return repondre(200, { id: `c${++n}` });
    if (chemin.endsWith("/media_publish")) return repondre(200, { id: "media42" });
    if (chemin === "/refresh_access_token") return repondre(200, { access_token: "IGAAnouveauJeton987654321", token_type: "bearer", expires_in: 5184000 });
    if (corps.fields === "status_code,status") return repondre(200, { status_code: "FINISHED" });
    if (corps.fields === "permalink") return repondre(200, { permalink: "https://www.instagram.com/p/ABC/" });
    return repondre(404, { error: { message: "inconnu" } });
  };
  return { fetch, appels };
}

const options = (db, f, extra = {}) => ({ prisma: db, env: ENV, fetch: f.fetch, maintenant: MIDI_TRENTE_PASSE, attendre: async () => {}, log: silence, ...extra });

test("publication : conteneurs, carrousel, attente, media_publish, permalink", async () => {
  const db = base();
  const f = fauxInstagram();
  const r = await publierSuivant(options(db, f));
  assert.equal(r.resultat, "publie");
  const p = db.instagramPublication.lignes.find((l) => l.id === "p1");
  assert.equal(p.statut, "publie");
  assert.equal(p.permalink, "https://www.instagram.com/p/ABC/");
  assert.equal(p.mediaId, "media42");
  const posts = f.appels.filter((a) => a.methode === "POST").map((a) => a.chemin);
  assert.deepEqual(posts, ["/1789/media", "/1789/media", "/1789/media", "/1789/media_publish"]);
  const carrousel = f.appels.find((a) => a.corps.media_type === "CAROUSEL");
  assert.equal(carrousel.corps.children, "c1,c2");
  assert.equal(carrousel.corps.caption, "Légende");
  assert.equal(f.appels.filter((a) => a.corps.is_carousel_item === "true").length, 2);
  // Jeton enregistré chiffré, jamais en clair.
  assert.ok(!db.instagramJeton.lignes[0].jetonChiffre.includes(JETON));
});

test("double déclenchement du robot → une seule publication", async () => {
  const db = base();
  const f = fauxInstagram();
  const resultats = await Promise.all([publierSuivant(options(db, f)), publierSuivant(options(db, f)), publierSuivant(options(db, f))]);
  assert.equal(resultats.filter((r) => r.resultat === "publie").length, 1);
  assert.equal(f.appels.filter((a) => a.chemin.endsWith("/media_publish")).length, 1);
  assert.deepEqual(db.instagramPublication.lignes.map((l) => l.statut), ["publie", "en_attente", "en_attente"]);
  // Un passage plus tard dans la journée ne publie rien de plus.
  const plusTard = await publierSuivant(options(db, f, { maintenant: new Date("2026-11-28T15:00:00Z") }));
  assert.equal(plusTard.resultat, "ignore");
});

test("verrou de la publication : updateMany conditionnel sur statut en_attente", async () => {
  const db = base({ publications: [publication(1, { statut: "en_cours", tenteLe: new Date(MIDI_TRENTE_PASSE.getTime() - 60_000) })] });
  const r = await publierSuivant(options(db, fauxInstagram()));
  assert.equal(r.resultat, "ignore");
  assert.match(r.raison, /en cours/);
});

test("Preview → aucune publication (ni appel à l'API)", async () => {
  for (const VERCEL_ENV of ["preview", "development", undefined]) {
    const db = base();
    const f = fauxInstagram();
    const r = await publierSuivant(options(db, f, { env: { ...ENV, VERCEL_ENV } }));
    assert.equal(r.resultat, "ignore");
    assert.equal(f.appels.length, 0);
    assert.ok(db.instagramPublication.lignes.every((l) => l.statut === "en_attente"));
  }
  // Même le bouton manuel.
  const f = fauxInstagram();
  const r = await publierSuivant(options(base(), f, { env: { ...ENV, VERCEL_ENV: "preview" }, manuel: true }));
  assert.equal(r.resultat, "ignore");
  assert.equal(f.appels.length, 0);
});

test("réglages : désactivé, avant l'heure → rien", async () => {
  const f = fauxInstagram();
  assert.match((await publierSuivant(options(base({ reglages: { actif: false } }), f))).raison, /désactivée/);
  // 13:00 à Paris, heure réglée 14:00.
  assert.match((await publierSuivant(options(base({ reglages: { heurePublication: "14:00" } }), f))).raison, /avant 14:00/);
  assert.equal(f.appels.length, 0);
});

test("changement d'heure été / hiver : calcul en Europe/Paris", async () => {
  // Été (UTC+2) : 10:30 UTC = 12:30 à Paris. Hiver (UTC+1) : 11:30 UTC = 12:30.
  assert.equal(partiesParis(new Date("2026-07-14T10:30:00Z")).minutes, 750);
  assert.equal(partiesParis(new Date("2026-11-28T11:30:00Z")).minutes, 750);
  assert.equal(instantParis("2026-07-14", 750).toISOString(), "2026-07-14T10:30:00.000Z");
  assert.equal(instantParis("2026-11-28", 750).toISOString(), "2026-11-28T11:30:00.000Z");
  // Nuits du changement : 29 mars et 25 octobre 2026.
  assert.equal(instantParis("2026-03-29", 780).toISOString(), "2026-03-29T11:00:00.000Z");
  assert.equal(instantParis("2026-10-25", 780).toISOString(), "2026-10-25T12:00:00.000Z");
  // Le robot (cron UTC « 0 * * * * ») publie au bon passage dans les deux saisons.
  for (const [avant, apres] of [
    ["2026-07-14T10:00:00Z", "2026-07-14T11:00:00Z"],
    ["2026-11-28T11:00:00Z", "2026-11-28T12:00:00Z"],
  ]) {
    const db = base();
    assert.equal((await publierSuivant(options(db, fauxInstagram(), { maintenant: new Date(avant) }))).resultat, "ignore");
    assert.equal((await publierSuivant(options(db, fauxInstagram(), { maintenant: new Date(apres) }))).resultat, "publie");
  }
  // Dates prévues de part et d'autre du passage à l'heure d'hiver.
  const dates = datesPrevues(3, { heurePublication: "12:30", maintenant: new Date("2026-10-24T14:00:00Z"), dejaPublieAujourdhui: true });
  // Rien de parti aujourd’hui et heure dépassée : prochain passage horaire.
  assert.equal(datesPrevues(1, { heurePublication: "12:30", maintenant: new Date("2026-10-24T14:10:00Z") })[0].toISOString(), "2026-10-24T15:00:00.000Z");
  assert.deepEqual(dates.map((d) => d.toISOString()), ["2026-10-25T12:00:00.000Z", "2026-10-26T12:00:00.000Z", "2026-10-27T12:00:00.000Z"]);
  // Jour calendaire de Paris : 23:30 UTC le 28 = déjà le 29 à Paris.
  assert.equal(partiesParis(new Date("2026-11-28T23:30:00Z")).jour, "2026-11-29");
});

test("échec : statut echec, message sans jeton, alerte, pas de nouvel essai le même jour", async () => {
  const db = base();
  const alertes = [];
  const r = await publierSuivant(options(db, fauxInstagram({ echecA: "/media_publish" }), { alerter: async (d) => alertes.push(d) }));
  assert.equal(r.resultat, "echec");
  const p = db.instagramPublication.lignes[0];
  assert.equal(p.statut, "echec");
  assert.match(p.erreur, /Refus simulé/);
  assert.ok(!p.erreur.includes(JETON), "le jeton ne doit jamais apparaître dans l'erreur");
  assert.equal(alertes[0].type, "echec");
  // Plus tard le même jour : rien.
  const f = fauxInstagram();
  assert.equal((await publierSuivant(options(db, f, { maintenant: new Date("2026-11-28T16:00:00Z") }))).resultat, "ignore");
  assert.equal(f.appels.length, 0);
  // « Réessayer » : en tête de file, publié le lendemain.
  await reessayer(db, "p1");
  assert.equal(db.instagramPublication.lignes[0].statut, "en_attente");
  assert.ok(db.instagramPublication.lignes[0].ordre < 2);
  const demain = await publierSuivant(options(db, fauxInstagram(), { maintenant: new Date("2026-11-29T12:00:00Z") }));
  assert.equal(demain.publication.id, "p1");
});

test("mode test INSTAGRAM_DRY_RUN=1 : tout sauf media_publish", async () => {
  const db = base();
  const f = fauxInstagram();
  const r = await publierSuivant(options(db, f, { env: { ...ENV, INSTAGRAM_DRY_RUN: "1" } }));
  assert.equal(r.resultat, "publie");
  assert.equal(r.publication.simulation, true);
  assert.equal(f.appels.filter((a) => a.chemin.endsWith("/media_publish")).length, 0);
  assert.ok(f.appels.some((a) => a.corps.media_type === "CAROUSEL"));
});

test("quota atteint → rien", async () => {
  const f = fauxInstagram({ quota: 100 });
  const r = await publierSuivant(options(base(), f));
  assert.equal(r.resultat, "ignore");
  assert.match(r.raison, /quota/);
  assert.ok(!f.appels.some((a) => a.methode === "POST"));
});

test("attente du conteneur : 2 minutes au plus", async () => {
  const db = base();
  const f = fauxInstagram();
  const fetch = async (url, o) => (String(url).includes("fields=status_code") ? { ok: true, status: 200, json: async () => ({ status_code: "IN_PROGRESS" }) } : f.fetch(url, o));
  let attentes = 0;
  const r = await publierSuivant(options(db, { fetch }, { attendre: async () => attentes++ }));
  assert.equal(r.resultat, "echec");
  assert.match(r.raison, /pas prêt après 120 s/);
  assert.equal(attentes, 24); // 25 vérifications espacées de 5 s (0 à 120 s)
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
  assert.equal(db.instagramPublication.lignes.length, 0);
  // 10 slides : acceptées, en fin de file.
  const ok = await programmerCore({ prisma: db, id, format: "une mesure", ficheId: 4, reference: "fiche-4", legende: "ok", slides: slides.slice(0, 10) });
  assert.equal(ok.publication.statut, "en_attente");
  assert.equal(ok.publication.slides.length, 10);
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

test("alerte bloquante → bouton grisé (même alerte que le zip)", () => {
  const blocage = "Crédit manquant pour la photo 2 de X (auteur ou licence) : pas d’archive.";
  assert.equal(blocageProgrammation({ blocage, legende: "ok", nombreSlides: 8 }), blocage);
  assert.equal(blocageProgrammation({ blocage: "Texte trop long sur la slide 3 : pas d’archive.", legende: "ok", nombreSlides: 8 }), "Texte trop long sur la slide 3 : pas d’archive.");
  assert.match(blocageProgrammation({ blocage: null, legende: "x".repeat(2300), nombreSlides: 8 }), /2200 au plus/);
  assert.match(blocageProgrammation({ blocage: null, legende: "ok", nombreSlides: 11 }), /10 au plus/);
  assert.equal(blocageProgrammation({ blocage: null, legende: "ok", nombreSlides: 8 }), null);
});

test("jeton : chiffrement AES-256-GCM, masquage, renouvellement", async () => {
  const cle = cleDepuisEnv({ INSTAGRAM_TOKEN_KEY: CLE });
  const paquet = chiffrer(JETON, cle);
  assert.ok(!paquet.includes(JETON));
  assert.equal(dechiffrer(paquet, cle), JETON);
  assert.throws(() => dechiffrer(paquet, cleDepuisEnv({ INSTAGRAM_TOKEN_KEY: "b".repeat(64) })));
  assert.equal(masquerSecrets(`erreur ${JETON} https://x/?access_token=${JETON}&a=1`, [JETON]), "erreur [jeton masqué] https://x/?access_token=[jeton masqué]&a=1");
  const db = base();
  const f = fauxInstagram();
  const r = await renouvelerJetonRobot({ prisma: db, env: ENV, fetch: f.fetch, maintenant: MIDI_TRENTE_PASSE });
  assert.equal(r.resultat, "renouvele");
  assert.equal(dechiffrer(db.instagramJeton.lignes[0].jetonChiffre, cle), "IGAAnouveauJeton987654321");
  assert.equal(r.expireLe.toISOString(), new Date(MIDI_TRENTE_PASSE.getTime() + 60 * 24 * 3600 * 1000).toISOString());
  // Échec : alerte, message sans jeton.
  const alertes = [];
  const echec = await renouvelerJetonRobot({ prisma: db, env: ENV, fetch: fauxInstagram({ echecA: "/refresh_access_token" }).fetch, alerter: async (d) => alertes.push(d) });
  assert.equal(echec.resultat, "echec");
  assert.ok(!echec.raison.includes("IGAAnouveauJeton987654321"));
  assert.equal(alertes[0].type, "renouvellement");
});

test("alertes : file sous le seuil une fois par jour, jeton < 10 jours", async () => {
  const db = base({ publications: [publication(1)] });
  db.instagramJeton.lignes.push({ id: 1, jetonChiffre: "x", expireLe: new Date(MIDI_TRENTE_PASSE.getTime() + 5 * 24 * 3600 * 1000) });
  const envoyees = [];
  const alerter = async (d) => envoyees.push(d.type);
  await verifierAlertes({ prisma: db, env: ENV, maintenant: MIDI_TRENTE_PASSE, alerter });
  await verifierAlertes({ prisma: db, env: ENV, maintenant: new Date("2026-11-28T18:00:00Z"), alerter });
  assert.deepEqual(envoyees, ["file", "jeton"]);
  await verifierAlertes({ prisma: db, env: ENV, maintenant: new Date("2026-11-29T12:00:00Z"), alerter });
  assert.deepEqual(envoyees, ["file", "jeton", "file", "jeton"]);
});

test("e-mails d'alerte : jamais hors production, contenu", async () => {
  const mail = composerAlerteInstagram({ type: "echec", erreur: "conteneur ERROR", publication: { candidat: "A", titre: "B" } });
  assert.match(mail.objet, /échec \(A · B\)/);
  assert.match(mail.texte, /conteneur ERROR/);
  assert.match(mail.texte, /perlimpinpin\.ai\/test\/instagram/);
  const envoyes = [];
  const smtp = { CLUB_SMTP_HOST: "smtp.test", CLUB_SMTP_PORT: "465", CLUB_SMTP_USER: "club@perlimpinpin.ai", CLUB_SMTP_PASSWORD: "x" };
  const creerTransport = () => ({ sendMail: async (m) => envoyes.push(m) });
  assert.equal((await envoyerAlerteInstagram({ type: "file", nombre: 1, seuil: 3 }, { env: { ...smtp, VERCEL_ENV: "preview" }, creerTransport, log: silence })).statut, "bloque-hors-production");
  assert.equal((await envoyerAlerteInstagram({ type: "file", nombre: 1, seuil: 3 }, { env: { ...smtp, VERCEL_ENV: "production" }, creerTransport, log: silence })).statut, "envoye");
  assert.equal(envoyes[0].to, "club@perlimpinpin.ai");
});

test("file : monter / descendre, ménage Blob à 30 jours", async () => {
  const db = base();
  await deplacer(db, "p3", -1);
  const ordre = (await db.instagramPublication.findMany({ where: { statut: "en_attente" }, orderBy: { ordre: "asc" } })).map((p) => p.id);
  assert.deepEqual(ordre, ["p1", "p3", "p2"]);
  const vieux = base({ publications: [publication(1, { statut: "publie", publieLe: new Date("2026-10-01T12:00:00Z") }), publication(2, { statut: "publie", publieLe: new Date("2026-11-20T12:00:00Z") })] });
  const supprimees = [];
  assert.equal(await menageBlob({ prisma: vieux, supprimer: async (u) => supprimees.push(...u), maintenant: MIDI_TRENTE_PASSE }), 1);
  assert.equal(supprimees.length, 2);
  assert.ok(vieux.instagramPublication.lignes[0].slidesSupprimeesLe);
  assert.equal(vieux.instagramPublication.lignes.length, 2, "les lignes restent");
});

test("réglages validés", () => {
  assert.deepEqual(validerReglages({ actif: true, heurePublication: "9:05", seuilAlerte: "3" }).donnees, { actif: true, heurePublication: "09:05", seuilAlerte: 3 });
  assert.ok(validerReglages({ actif: true, heurePublication: "23:30", seuilAlerte: 3 }).erreur);
  assert.ok(validerReglages({ actif: true, heurePublication: "12:30", seuilAlerte: -1 }).erreur);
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
  assert.deepEqual([r.largeur, r.hauteur], [1080, 1350]);
});
