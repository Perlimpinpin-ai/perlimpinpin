import { test } from "node:test";
import assert from "node:assert/strict";
import { creerBaseMemoire } from "../src/lib/instagram-memoire.js";
import { FORMAT_RECIT } from "../src/lib/recit.js";
import { empreinteFiche } from "../src/lib/recit-generation.js";
import { composerAlerteInstagram, lienRetirer } from "../src/lib/instagram-alertes.js";
import { fileAttente, passageRobot } from "../src/lib/instagram-robot.js";
import {
  blocageCarrousel,
  carrouselAJour,
  envoyerVeto,
  remettreDansLeStockCore,
  remplirFile,
  retirerParVetoCore,
  tirerFiche,
  verifierStock,
} from "../src/lib/instagram-remplissage.js";

// Remplissage automatique de la file Instagram (src/lib/instagram-remplissage.js) :
// base en mémoire, Claude, rendu des slides, Blob et API Instagram simulés.
// Aucun appel réseau, aucune base réelle.

// Dimanche 6 décembre 2026, 15h00 à Paris (14h00 UTC).
const MAINTENANT = new Date("2026-12-06T14:00:00Z");
const heureParis = (h, jour = "2026-12-06") => new Date(`${jour}T${String(h - 1).padStart(2, "0")}:00:00Z`);

let compteurId = 0;
const nouvelId = () => `ig${String(++compteurId).padStart(22, "0")}`;
const urlSlide = (id, n) => `https://abc.public.blob.vercel-storage.com/instagram/${id}/${n}.jpg`;

function contenuFiche(ficheId, { aJour = true } = {}) {
  const base = { titre_fiche: `Fiche ${ficheId}`, resume: `Texte de la fiche ${ficheId}` };
  return { ...base, reseaux_recit: { format: FORMAT_RECIT, genereLe: "2026-12-01T10:00:00Z", empreinteFiche: aJour ? empreinteFiche(base) : "périmée" } };
}

const carrouselOk = (ficheId) => ({ slides: Array.from({ length: 8 }, (_, i) => ({ numero: i + 1 })), legende: `Légende de la fiche ${ficheId} #perlimpinpin`, avertissements: [], blocageArchive: null });

// Fausses dépendances. `etat[ficheId]` : { contenu, carrousel } ; `generation(ficheId)`
// → { appels, ok, blocage? } décrit ce que fera la génération.
function fauxDeps(base, { fiches, etat = {}, generation = () => ({ appels: 1, ok: true }), cleConfiguree = true, alea = () => 0 } = {}) {
  const journal = { alertes: [], generations: [], depots: [], appelsClaude: 0 };
  for (const f of fiches) etat[f.ficheId] ??= { contenu: contenuFiche(f.ficheId), carrousel: carrouselOk(f.ficheId) };
  return {
    journal,
    deps: {
      prisma: base,
      maintenant: MAINTENANT,
      alea,
      nouvelId,
      cleConfiguree,
      log: { log: () => {}, error: () => {} },
      alerter: async (d) => journal.alertes.push(d),
      fiches: { liste: async () => fiches.map((f) => ({ publieLe: null, ...f })) },
      appelerClaude: async () => {
        journal.appelsClaude += 1;
        return { texte: "{}", usage: { input_tokens: 10, output_tokens: 10 } };
      },
      carrousels: {
        async lire(ficheId) {
          const f = fiches.find((x) => x.ficheId === ficheId);
          const e = etat[ficheId];
          if (!f || !e) return null;
          return { ficheId, candidat: f.candidat, titre: f.titre ?? `Fiche ${ficheId}`, contenu: e.contenu, publieLe: null, carrousel: e.carrousel };
        },
        async generer(ficheId, { appeler }) {
          journal.generations.push(ficheId);
          const g = generation(ficheId);
          let cout = 0;
          for (let i = 0; i < g.appels; i++) {
            try {
              await appeler({ model: "simulé" });
              cout += 0.06;
            } catch {
              // Plafond atteint : genererRecitCore compte l'essai comme refusé.
              return { ok: false, erreur: "Carrousel détaillé refusé après deux essais, rien n’est écrit.", cout };
            }
          }
          if (!g.ok) return { ok: false, erreur: g.erreur ?? "Carrousel détaillé refusé après deux essais, rien n’est écrit. chiffre absent de la fiche", cout };
          etat[ficheId] = { contenu: contenuFiche(ficheId), carrousel: { ...carrouselOk(ficheId), ...(g.blocage ? { blocageArchive: g.blocage } : {}) } };
          return { ok: true, cout, avertissements: [] };
        },
        async deposer(fiche, id) {
          journal.depots.push(fiche.ficheId);
          return fiche.carrousel.slides.map((_, i) => ({ url: urlSlide(id, i + 1), largeur: 1080, hauteur: 1350 }));
        },
      },
    },
  };
}

const reglagesActifs = (extra = {}) => ({ id: 1, actif: true, activeLe: new Date("2026-11-01T00:00:00Z"), creneaux: ["10:00", "18:00"], seuilAlerte: 6, remplissageAuto: true, reserveCible: 4, generationsMaxParJour: 6, ...extra });

const enAttente = (id, ordre, extra = {}) => ({ id, ficheId: 900 + ordre, format: "une mesure", reference: `fiche-${900 + ordre}`, candidat: `Manuel ${ordre}`, titre: `Manuel ${ordre}`, slides: [urlSlide(id, 1), urlSlide(id, 2)], legende: "…", ordre, statut: "en_attente", origine: "manuel", ...extra });

const FICHES = [
  { ficheId: 1, candidat: "Alice" },
  { ficheId: 2, candidat: "Bruno" },
  { ficheId: 3, candidat: "Chloé" },
  { ficheId: 4, candidat: "David" },
  { ficheId: 5, candidat: "Emma" },
];

test("remplissage : file à 2, réserve 4 → une fiche ajoutée par passage, puis plus rien", async () => {
  const base = creerBaseMemoire({ reglages: reglagesActifs(), publications: [enAttente("m1", 1), enAttente("m2", 2)] });
  const { deps, journal } = fauxDeps(base, { fiches: FICHES });
  const r1 = await remplirFile(deps);
  assert.equal(r1.resultat, "ajoute");
  assert.equal((await fileAttente(base)).length, 3);
  const r2 = await remplirFile(deps);
  assert.equal(r2.resultat, "ajoute");
  assert.equal((await fileAttente(base)).length, 4);
  const r3 = await remplirFile(deps);
  assert.equal(r3.resultat, "ignore");
  assert.match(r3.raison, /réserve suffisante \(4\/4\)/);
  assert.equal(journal.depots.length, 2);
  const auto = (await fileAttente(base)).filter((p) => p.origine === "auto");
  assert.equal(auto.length, 2);
  assert.ok(auto.every((p) => p.format === "une mesure" && p.reference === `fiche-${p.ficheId}` && p.slides.length === 8));
  // Carrousel existant et à jour : repris sans appel à Claude.
  assert.equal(journal.appelsClaude, 0);
  assert.ok(auto.every((p) => p.cout === 0 && p.nbGenerations === 0));
});

test("remplissage désactivé → rien n'est ajouté", async () => {
  const base = creerBaseMemoire({ reglages: reglagesActifs({ remplissageAuto: false }) });
  const { deps, journal } = fauxDeps(base, { fiches: FICHES });
  const r = await remplirFile(deps);
  assert.equal(r.resultat, "ignore");
  assert.match(r.raison, /désactivé/);
  assert.equal(await base.instagramPublication.count(), 0);
  assert.equal(journal.generations.length + journal.depots.length, 0);
});

test("éligibilité : un brouillon n'est jamais tiré (la liste ne contient que les fiches publiées) ni une fiche déjà publiée sur Instagram ; une simulation ne compte pas", async () => {
  const base = creerBaseMemoire({
    reglages: reglagesActifs(),
    publications: [
      { id: "p1", ficheId: 1, format: "une mesure", reference: "fiche-1", candidat: "Alice", slides: [], legende: "…", ordre: 1, statut: "publie", simulation: false },
      { id: "p2", ficheId: 2, format: "une mesure", reference: "fiche-2", candidat: "Bruno", slides: [], legende: "…", ordre: 2, statut: "publie", simulation: true },
    ],
  });
  // Fiche 3 : brouillon, absente de la liste des fiches publiées (fichesServeur.liste : statut « publie »).
  const publiees = [FICHES[0], FICHES[1]];
  const ajoutees = [];
  for (let i = 0; i < 3; i++) {
    const { deps } = fauxDeps(base, { fiches: publiees, alea: () => 0.99 });
    const r = await remplirFile(deps);
    if (r.resultat === "ajoute") ajoutees.push(r.ficheId);
  }
  assert.deepEqual(ajoutees, [2]);
  assert.ok(!ajoutees.includes(1));
  assert.ok(!ajoutees.includes(3));
});

test("éligibilité : fiche déjà dans la file ou ignorée, jamais tirée", async () => {
  const base = creerBaseMemoire({
    reglages: reglagesActifs(),
    publications: [enAttente("m1", 1, { ficheId: 1, reference: "fiche-1" })],
    ignorees: [{ id: "i1", ficheId: 2, raison: "retirée par Arno", creeLe: MAINTENANT }],
  });
  const { deps } = fauxDeps(base, { fiches: FICHES.slice(0, 3) });
  const r = await remplirFile(deps);
  assert.equal(r.ficheId, 3);
  const r2 = await remplirFile(deps);
  assert.equal(r2.resultat, "ignore");
  assert.match(r2.raison, /stock vide/);
});

test("alerte bloquante après génération et relance → fiche ignorée, aucune ligne créée, e-mail", async () => {
  const base = creerBaseMemoire({ reglages: reglagesActifs() });
  const etat = { 1: { contenu: contenuFiche(1, { aJour: false }), carrousel: carrouselOk(1) } };
  const blocage = "Texte trop long sur la slide 4 : pas d’archive. Régénérez ces slides (ou toutes) pour que le modèle raccourcisse les textes.";
  const { deps, journal } = fauxDeps(base, { fiches: [FICHES[0]], etat, generation: () => ({ appels: 2, ok: true, blocage }) });
  const r = await remplirFile(deps);
  assert.equal(r.resultat, "ignoree");
  assert.equal(r.raison, blocage);
  assert.equal(await base.instagramPublication.count(), 0);
  assert.equal(journal.depots.length, 0);
  const ignoree = await base.instagramFicheIgnoree.findFirst({ where: { ficheId: 1 } });
  assert.equal(ignoree.raison, blocage);
  assert.deepEqual(journal.alertes.map((a) => a.type), ["ignoree"]);
  // Relance comprise : deux générations comptées, coût du jour noté.
  const reglages = await base.instagramReglages.findUnique({ where: { id: 1 } });
  assert.equal(reglages.generationsCompte, 2);
  assert.equal(reglages.coutJour, 0.12);
  // Ignorée : plus jamais tirée.
  const r2 = await remplirFile(deps);
  assert.equal(r2.resultat, "ignore");
});

test("carrousel refusé par les contrôles après deux essais → fiche ignorée avec la raison", async () => {
  const base = creerBaseMemoire({ reglages: reglagesActifs() });
  const etat = { 1: { contenu: { titre_fiche: "x" }, carrousel: null } };
  const { deps } = fauxDeps(base, { fiches: [FICHES[0]], etat, generation: () => ({ appels: 2, ok: false }) });
  const r = await remplirFile(deps);
  assert.equal(r.resultat, "ignoree");
  assert.match(r.raison, /refusé après deux essais/);
  assert.equal(await base.instagramPublication.count(), 0);
});

test("plafond : 6 générations par jour au plus, relances comprises ; ensuite on attend le lendemain", async () => {
  const base = creerBaseMemoire({ reglages: reglagesActifs({ reserveCible: 10 }) });
  const fiches = Array.from({ length: 8 }, (_, i) => ({ ficheId: i + 1, candidat: `C${i}` }));
  const etat = Object.fromEntries(fiches.map((f) => [f.ficheId, { contenu: contenuFiche(f.ficheId, { aJour: false }), carrousel: carrouselOk(f.ficheId) }]));
  const { deps, journal } = fauxDeps(base, { fiches, etat, generation: () => ({ appels: 2, ok: true }) });
  const resultats = [];
  for (let i = 0; i < 5; i++) resultats.push((await remplirFile(deps)).resultat);
  assert.deepEqual(resultats, ["ajoute", "ajoute", "ajoute", "plafond", "plafond"]);
  assert.equal(journal.appelsClaude, 6);
  assert.equal((await base.instagramReglages.findUnique({ where: { id: 1 } })).generationsCompte, 6);
  // Une seule alerte « plafond » par jour, et aucune fiche ignorée à cause du plafond.
  assert.equal(journal.alertes.filter((a) => a.type === "plafond").length, 1);
  assert.equal(await base.instagramFicheIgnoree.count(), 0);
  // Le lendemain : le compteur repart.
  const r = await remplirFile({ ...deps, maintenant: new Date("2026-12-07T08:00:00Z") });
  assert.equal(r.resultat, "ajoute");
});

test("plafond atteint au milieu d'une génération : la fiche n'est pas ignorée", async () => {
  const base = creerBaseMemoire({ reglages: reglagesActifs({ generationsMaxParJour: 1 }) });
  const etat = { 1: { contenu: contenuFiche(1, { aJour: false }), carrousel: carrouselOk(1) } };
  const { deps, journal } = fauxDeps(base, { fiches: [FICHES[0]], etat, generation: () => ({ appels: 2, ok: true }) });
  const r = await remplirFile(deps);
  assert.equal(r.resultat, "plafond");
  assert.equal(journal.appelsClaude, 1);
  assert.equal(await base.instagramFicheIgnoree.count(), 0);
  assert.equal(await base.instagramPublication.count(), 0);
});

test("tirage : pas le même candidat que le carrousel juste avant, ni sur les deux créneaux du même jour, quand c'est possible", () => {
  const eligibles = [
    { ficheId: 1, candidat: "Alice" },
    { ficheId: 2, candidat: "Bruno" },
    { ficheId: 3, candidat: "Chloé" },
  ];
  for (const alea of [0, 0.5, 0.99]) {
    const f = tirerFiche(eligibles, { avant: "Alice", memeJour: new Set(["Bruno"]) }, () => alea);
    assert.equal(f.candidat, "Chloé");
  }
  // Règle 1 relâchée d'abord : seule Alice (juste avant) reste hors du jour.
  assert.equal(tirerFiche(eligibles.slice(0, 2), { avant: "Alice", memeJour: new Set(["Bruno"]) }, () => 0.99).candidat, "Alice");
  // Puis la règle 2 plutôt que de laisser un créneau vide.
  assert.equal(tirerFiche([{ ficheId: 2, candidat: "Bruno" }], { avant: "Alice", memeJour: new Set(["Bruno"]) }).candidat, "Bruno");
  assert.equal(tirerFiche([], {}), null);
});

test("remplissage : jamais deux fois le même candidat le même jour quand c'est possible", async () => {
  // File : un carrousel d'Alice prévu demain 10h (aujourd'hui 10h et 18h déjà servis).
  const base = creerBaseMemoire({
    reglages: reglagesActifs(),
    publications: [
      { id: "s1", ficheId: 50, format: "une mesure", reference: "fiche-50", candidat: "Zoé", slides: [], legende: "…", ordre: 1, statut: "publie", jourParis: new Date("2026-12-06T00:00:00Z"), creneau: "10:00", tenteLe: heureParis(10) },
      { id: "s2", ficheId: 51, format: "une mesure", reference: "fiche-51", candidat: "Yann", slides: [], legende: "…", ordre: 2, statut: "publie", jourParis: new Date("2026-12-06T00:00:00Z"), creneau: "18:00", tenteLe: heureParis(18) },
      enAttente("m1", 3, { candidat: "Alice", ficheId: 60, reference: "fiche-60" }),
    ],
  });
  // Alice et Bruno éligibles ; le hasard choisirait Alice (premier), mais elle a déjà le créneau de 10h demain.
  const { deps } = fauxDeps(base, { fiches: [{ ficheId: 1, candidat: "Alice" }, { ficheId: 2, candidat: "Bruno" }], alea: () => 0 });
  const r = await remplirFile({ ...deps, maintenant: heureParis(19) });
  assert.equal(r.resultat, "ajoute");
  assert.equal(r.ficheId, 2);
});

test("un carrousel manuel garde sa place avant les carrousels automatiques", async () => {
  const base = creerBaseMemoire({ reglages: reglagesActifs(), publications: [enAttente("m1", 1)] });
  const { deps } = fauxDeps(base, { fiches: FICHES });
  await remplirFile(deps);
  await remplirFile(deps);
  const file = await fileAttente(base);
  assert.equal(file[0].id, "m1");
  assert.deepEqual(file.map((p) => p.origine), ["manuel", "auto", "auto"]);
});

test("« Retirer de la file » sans mode édition → refusé, rien ne change ; avec → retiré et fiche ignorée", async () => {
  const base = creerBaseMemoire({ reglages: reglagesActifs(), publications: [enAttente("a1", 1, { origine: "auto", ficheId: 7, reference: "fiche-7" })] });
  const refus = await retirerParVetoCore({ prisma: base, isEditor: async () => false, id: "a1" });
  assert.equal(refus.ok, false);
  assert.match(refus.erreur, /Mode édition requis/);
  assert.equal((await fileAttente(base)).length, 1);
  assert.equal(await base.instagramFicheIgnoree.count(), 0);

  const ok = await retirerParVetoCore({ prisma: base, isEditor: async () => true, id: "a1" });
  assert.equal(ok.ok, true);
  assert.equal((await base.instagramPublication.findUnique({ where: { id: "a1" } })).statut, "retire");
  assert.equal((await base.instagramFicheIgnoree.findFirst({ where: { ficheId: 7 } })).raison, "retirée par Arno");
  // « Remettre dans le stock » : la fiche redevient éligible.
  assert.deepEqual(await remettreDansLeStockCore(base, 7), { ok: true });
  assert.equal(await base.instagramFicheIgnoree.count(), 0);
});

test("e-mail de 20h : carrousels du lendemain avec lien « Retirer », une fois par jour", async () => {
  const base = creerBaseMemoire({
    reglages: reglagesActifs(),
    publications: [
      { id: "s1", format: "une mesure", reference: "fiche-50", slides: [], legende: "…", ordre: 1, statut: "publie", jourParis: new Date("2026-12-06T00:00:00Z"), creneau: "10:00" },
      { id: "s2", format: "une mesure", reference: "fiche-51", slides: [], legende: "…", ordre: 2, statut: "publie", jourParis: new Date("2026-12-06T00:00:00Z"), creneau: "18:00" },
      enAttente("a1", 3, { origine: "auto" }),
      enAttente("a2", 4),
      enAttente("a3", 5),
    ],
  });
  const alertes = [];
  const alerter = async (d) => alertes.push(d);
  assert.equal(await envoyerVeto({ prisma: base, maintenant: heureParis(19), alerter }), null);
  // 20h : les créneaux du jour sont servis, la file reprend demain à 10h.
  const r = await envoyerVeto({ prisma: base, maintenant: heureParis(20), alerter });
  assert.deepEqual(r, { jour: "2026-12-07", nombre: 2 });
  assert.deepEqual(alertes[0].carrousels.map((c) => [c.id, c.creneau, c.origine]), [
    ["a1", "10:00", "auto"],
    ["a2", "18:00", "manuel"],
  ]);
  assert.equal(await envoyerVeto({ prisma: base, maintenant: heureParis(21), alerter }), null);
  const mail = composerAlerteInstagram(alertes[0]);
  assert.match(mail.objet, /2 carrousels prévus lundi 7 décembre/);
  assert.ok(mail.html.includes(lienRetirer("a1")));
  assert.ok(mail.html.includes(urlSlide("a1", 1)));
  assert.match(mail.texte, /Retirer de la file : https:\/\/perlimpinpin\.ai\/test\/instagram\/retirer\/a1/);
});

test("alertes de stock : sous 20 une fois par semaine, sous 6 une fois par jour", async () => {
  const base = creerBaseMemoire({ reglages: reglagesActifs() });
  const alertes = [];
  const alerter = async (d) => alertes.push(d.type);
  const liste = (n) => ({ liste: async () => Array.from({ length: n }, (_, i) => ({ ficheId: i + 1, candidat: "X" })) });
  assert.deepEqual(await verifierStock({ prisma: base, fiches: liste(25), maintenant: MAINTENANT, alerter }), []);
  assert.deepEqual(await verifierStock({ prisma: base, fiches: liste(15), maintenant: MAINTENANT, alerter }), ["stock"]);
  assert.deepEqual(await verifierStock({ prisma: base, fiches: liste(15), maintenant: new Date("2026-12-10T14:00:00Z"), alerter }), []);
  assert.deepEqual(await verifierStock({ prisma: base, fiches: liste(15), maintenant: new Date("2026-12-13T14:00:00Z"), alerter }), ["stock"]);
  assert.deepEqual(await verifierStock({ prisma: base, fiches: liste(4), maintenant: new Date("2026-12-13T15:00:00Z"), alerter }), ["stockBas"]);
  assert.deepEqual(await verifierStock({ prisma: base, fiches: liste(4), maintenant: new Date("2026-12-13T16:00:00Z"), alerter }), []);
  assert.deepEqual(await verifierStock({ prisma: base, fiches: liste(4), maintenant: new Date("2026-12-14T09:00:00Z"), alerter }), ["stockBas"]);
  assert.deepEqual(alertes, ["stock", "stock", "stockBas", "stockBas"]);
});

test("carrousel existant : à jour selon l'empreinte du texte ; alerte bloquante détectée", () => {
  assert.equal(carrouselAJour(contenuFiche(1)), true);
  assert.equal(carrouselAJour(contenuFiche(1, { aJour: false })), false);
  // Texte de la fiche modifié depuis la génération.
  assert.equal(carrouselAJour({ ...contenuFiche(1), resume: "autre texte" }), false);
  // Ajout d'une étape suivante (tweet long) : toujours à jour.
  assert.equal(carrouselAJour({ ...contenuFiche(1), reseaux_tweet_long: { corps_modele: "…" } }), true);
  // Ancien carrousel sans empreinte : à jour s'il suit la dernière publication.
  const ancien = { titre_fiche: "x", reseaux_recit: { format: FORMAT_RECIT, genereLe: "2026-12-01T10:00:00Z" } };
  assert.equal(carrouselAJour(ancien, { publieLe: "2026-11-30T10:00:00Z" }), true);
  assert.equal(carrouselAJour(ancien, { publieLe: "2026-12-02T10:00:00Z" }), false);
  assert.equal(carrouselAJour({ reseaux_recit: { format: FORMAT_RECIT - 1, genereLe: "2026-12-01" } }), false);

  assert.equal(blocageCarrousel(carrouselOk(1)), null);
  assert.match(blocageCarrousel({ ...carrouselOk(1), blocageArchive: "Crédit manquant pour la photo 2 de X (auteur ou licence) : pas d’archive." }), /Crédit manquant/);
  assert.match(blocageCarrousel({ ...carrouselOk(1), avertissements: [{ cle: "photo", message: "Photo 2 de X pas encore détourée" }] }), /sans photo détourée/);
  assert.match(blocageCarrousel({ ...carrouselOk(1), legende: "" }), /Légende vide/);
});

test("e-mail après chaque publication : lien du post, fiche, origine", async () => {
  const base = creerBaseMemoire({ reglages: reglagesActifs(), publications: [enAttente("a1", 1, { origine: "auto", ficheId: 12, candidat: "Alice", titre: "Profs augmentés" })] });
  const alertes = [];
  const reponses = { media: { id: "c1" }, statut: { status_code: "FINISHED" }, publish: { id: "m1" }, permalink: { permalink: "https://www.instagram.com/p/abc/" }, quota: { data: [{ quota_usage: 0, config: { quota_total: 100 } }] } };
  const fetch = async (url, init) => {
    const u = String(url);
    const corps = u.includes("content_publishing_limit") ? reponses.quota : u.includes("media_publish") ? reponses.publish : init?.method === "POST" ? reponses.media : u.includes("fields=permalink") ? reponses.permalink : reponses.statut;
    return { ok: true, status: 200, json: async () => corps };
  };
  const r = await passageRobot({ prisma: base, env: { VERCEL_ENV: "production", INSTAGRAM_TOKEN: "jeton-de-test-0123456789", INSTAGRAM_USER_ID: "1789" }, fetch, maintenant: new Date("2026-12-06T09:05:00Z"), attendre: async () => {}, alerter: async (d) => alertes.push(d), log: { log: () => {}, error: () => {} } });
  assert.equal(r.resultat, "publie");
  const publie = alertes.find((a) => a.type === "publie");
  assert.ok(publie);
  const mail = composerAlerteInstagram(publie);
  assert.match(mail.texte, /Post : https:\/\/www\.instagram\.com\/p\/abc\//);
  assert.match(mail.texte, /Alice · Profs augmentés/);
  assert.match(mail.texte, /Origine : automatique/);
});
