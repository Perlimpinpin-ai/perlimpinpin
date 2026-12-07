// Textes trop longs du carrousel détaillé : budgets par champ calculés sur la
// mise en page réelle, relance ciblée, ajustement de dernier recours (police
// jusqu'à 90 %, listes jamais sous 2 points), comptage des relances du robot
// Instagram et remise des fiches ignorées. Sans réseau, sans base, sans appel payant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { controlerRecit } from "../src/lib/recit.js";
import { carrouselRecit } from "../src/lib/carrousel-recit.js";
import { genererRecitCore } from "../src/lib/recit-generation.js";
import { debordementsCarrousel, ECHELLE_MIN, LARGEURS_TEXTE, miseEnPageSlide, STYLES } from "../src/lib/mise-en-page-carrousel.js";
import { mesureurCarrousel } from "../src/lib/metriques-polices.js";
import { avecChamp, budgetsCarrousel, champsHorsBudget, consigneBudgets, ECHANTILLON, LIGNES_CHAMPS, MARGE_BUDGET, POINTS_MIN, RELANCES_CIBLEES, schemaLongueurs, valeurChamp } from "../src/lib/budgets-carrousel.js";
import { ajusterMiseEnPage, appliquerRelance, ciblesRelance } from "../src/lib/ajustement-carrousel.js";
import { creerBaseMemoire } from "../src/lib/instagram-memoire.js";
import { ignoreesTexteTropLong, prendreGeneration, prendreRelance, RAISON_VETO, relancesDuJour, remettreIgnoreesCore } from "../src/lib/instagram-remplissage.js";
import { CONTEXTE, FICHE, reponse } from "./lib/recit-fixture.js";

const m = mesureurCarrousel();
const BUDGETS = budgetsCarrousel(m);
const B = Object.fromEntries(BUDGETS.map((b) => [b.champ, b]));

function donnees(recit) {
  return {
    propositionId: 42,
    analyseId: 7,
    titre: "Smic à 2 200 euros brut",
    candidatNom: "Fabien Roussel",
    theme: "economie",
    score: 51,
    contenu: { ...FICHE, reseaux_recit: recit },
    handlesInstagram: { "Fabien Roussel": { compte: "@fabien_roussel", verifie: true } },
    couleursCarrousel: { "Fabien Roussel": { nom: "Brique", fond: "#B33A2B", accent: "#1C2A5E" } },
    photos: [],
    illustrations: [],
  };
}
// Mise en page réelle (polices lues sur disque), comme debordementsDuRecit.
const debordementsReels = (recit) => debordementsCarrousel(carrouselRecit(donnees(recit)).slides, m);

// Textes du récit (toutes les chaînes), pour vérifier qu'aucun n'est coupé.
const chaines = (o) => (typeof o === "string" ? [o] : Array.isArray(o) ? o.flatMap(chaines) : o && typeof o === "object" ? Object.values(o).flatMap(chaines) : []);

// ─── Budgets ─────────────────────────────────────────────────────────────────

test("budgets : calculés depuis la config (lignes × largeur réelle ÷ largeur moyenne d'un caractère, moins 10 %)", () => {
  // Mesureur factice : 10 px par caractère → le budget ne dépend que de la config et des largeurs.
  const fixe = (texte) => String(texte).length * 10;
  const budgets = budgetsCarrousel(fixe);
  for (const c of LIGNES_CHAMPS) {
    const b = budgets.find((x) => x.champ === c.champ);
    const attendu = Math.floor(c.lignes * (LARGEURS_TEXTE[c.largeur] / 10) * (1 - MARGE_BUDGET)) - (c.prefixe?.length ?? 0);
    assert.equal(b.max, attendu, c.champ);
  }
  // Polices réelles : même formule, largeur moyenne mesurée sur l'échantillon français.
  const titre = STYLES.titre;
  const moyenne = m(ECHANTILLON, titre.taille, titre.police, titre.espacement) / ECHANTILLON.length;
  assert.equal(B["constat.titre"].max, Math.floor(2 * (LARGEURS_TEXTE.pleine / moyenne) * 0.9));
  assert.ok(B["avis.coince.*"].maxSi3Points < B["avis.coince.*"].max);
});

test("budgets : chaque slide remplie au budget maximal tient dans sa zone", () => {
  const LONG = `${ECHANTILLON} `.repeat(8);
  const t = (n, source = LONG) => {
    const s = source.slice(0, n + 1);
    return s.slice(0, s.lastIndexOf(" ")).trim();
  };
  const QUESTION = "Roussel veut-il vraiment porter le Smic à 2 200 euros brut pour tous les salariés du privé dès cette année ?";
  const criteres = Array.from({ length: 5 }, (_, i) => ({ label: `Critère ${i + 1}`, note: 5, max: 10 }));
  const slides = [
    { type: "couverture", question: t(B["couverture.question"].max, QUESTION), sousTitre: "Sa proposition : bonne idée… ou poudre de perlimpinpin ?" },
    { type: "constat", titre: t(B["constat.titre"].max), explication: t(B["constat.explication"].max), chiffres: [0, 1, 2, 3].map(() => ({ valeur: "~600 Md€", detail: t(B["constat.chiffres.*.detail"].max) })), proposition: t(B["constat.proposition"].max), imprecisions: t(B["constat.imprecisions"].max), sources: t(B["constat.sources"].max) },
    { type: "noteRecit", titre: t(B["note.titre"].max), explication: t(B["note.explication"].max), criteres },
    { type: "effetsCourt", onglet: "court", titre: t(B["court_terme.titre"].max), effets: [0, 1, 2].map(() => ({ acteur: "Pour l’État", texte: t(B["court_terme.effets.*.texte"].max) })) },
    { type: "effetsLong", onglet: "long", titre: t(B["long_terme.titre"].max), effets: [0, 1, 2].map(() => ({ acteur: "Pour l’État", texte: t(B["long_terme.effets.*.texte"].max) })) },
    { type: "ailleurs", titre: t(B["ailleurs.titre"].max), mesures: [0, 1].map(() => ({ lieu: "Allemagne", annee: "2005", fait: t(B["ailleurs.mesures.*.fait"].max), resultat: t(B["ailleurs.mesures.*.resultat"].max) })), sources: t(B["ailleurs.sources"].max) },
    { type: "avis", avis: t(B["avis.avis"].max), tient: [0, 1].map(() => t(B["avis.tient.*"].max)), coince: [0, 1].map(() => t(B["avis.coince.*"].max)) },
    { type: "avis", avis: t(B["avis.avis"].max), tient: [0, 1, 2].map(() => t(B["avis.tient.*"].maxSi3Points)), coince: [0, 1, 2].map(() => t(B["avis.coince.*"].maxSi3Points)) },
  ];
  for (const slide of slides) assert.deepEqual(miseEnPageSlide(slide, m).debordements, [], slide.type);
});

test("budgets : écrits champ par champ dans le message, avec un schéma JSON maxLength", () => {
  const texte = consigneBudgets(BUDGETS, "Fabien Roussel");
  assert.match(texte, new RegExp(`- question de couverture : ${B["couverture.question"].max} caractères au plus, espaces compris\\.`));
  assert.match(texte, new RegExp(`- titre du constat : ${B["constat.titre"].max} caractères au plus, espaces compris\\.`));
  assert.match(texte, /\{NOM\} compte pour la longueur du nom \(« Fabien Roussel » : 14 caractères\)/);
  const schema = schemaLongueurs(BUDGETS);
  assert.equal(schema.properties.constat.properties.titre.maxLength, B["constat.titre"].max);
  assert.equal(schema.properties.constat.properties.chiffres.items.properties.detail.maxLength, B["constat.chiffres.*.detail"].max);
  assert.equal(schema.properties.avis.properties.coince.items.maxLength, B["avis.coince.*"].max);
  assert.ok(texte.includes(JSON.stringify(schema)));
});

// ─── Relance ciblée ──────────────────────────────────────────────────────────

// Titre du constat trop long (4 lignes, 3 au plus), chiffres de la fiche, moins de 25 mots.
const TITRE_LONG = "Smic : trois millions de salariés touchent 1 830 euros brut par mois et peinent chaque mois davantage à suivre la hausse des prix.";
const TITRE_COURT = "Smic : 3 millions de salariés à 1 830 euros brut.";
// 4 lignes à la taille de la charte, 3 lignes à 92 % : tient avec la police réduite.
const TITRE_4_LIGNES = "Smic : trois millions de salariés touchent 1 830 euros brut et peinent chaque mois à suivre la hausse.";

function generer({ premiere, relance, debordements = debordementsReels }) {
  const appels = [];
  return genererRecitCore({
    ficheFinale: FICHE,
    candidatNom: "Fabien Roussel",
    score: 51,
    prompt: "Tu es rédacteur.\n\n1. Le ton\n- Phrases courtes.\n\n2. Les 8 slides\n…",
    budgets: BUDGETS,
    debordements,
    appeler: async (message, options = {}) => {
      appels.push({ message, options });
      const donnees = options.relance ? relance(appels.filter((a) => a.options.relance).length, message) : premiere;
      return { donnees, usage: { input_tokens: 100, output_tokens: 10 } };
    },
    analyser: (r) => {
      if (r.donnees instanceof Error) throw r.donnees;
      return r.donnees;
    },
    journal: { error() {} },
  }).then((resultat) => ({ ...resultat, appels }));
}

test("relance ciblée : seul le champ trop long est renvoyé, avec sa longueur et son budget", async () => {
  const premiere = reponse();
  premiere.constat.titre = TITRE_LONG;
  assert.ok(debordementsReels(controlerRecit(premiere, CONTEXTE).recit).some((d) => d.champs?.includes("constat.titre")));
  const r = await generer({ premiere, relance: () => ({ "constat.titre": TITRE_COURT }) });
  assert.equal(r.appels.length, 2);
  assert.equal(r.relances, 1);
  const relance = r.appels[1];
  assert.equal(relance.options.relance, true);
  assert.match(relance.message, new RegExp(`- constat\\.titre \\(titre du constat, slide 2\\) : ${TITRE_LONG.length} caractères, ${B["constat.titre"].max} au plus ; réécris-le sans perdre l'idée ni les chiffres`));
  // Seulement ce champ : aucune autre clé, ni la fiche, ni la réponse complète.
  assert.doesNotMatch(relance.message, /constat\.explication|avis\.|couverture\.question|FICHE FINALE/);
  assert.match(relance.message, /\{ "constat\.titre": "…" \}/);
  assert.equal(r.recit.constat.titre, TITRE_COURT);
  assert.equal(r.recit.constat.explication, reponse().constat.explication);
  assert.deepEqual(r.debordements, []);
  assert.equal(r.recit.ajustements, undefined);
});

test("relance ciblée : un champ réécrit qui casse les contrôles (chiffre inventé) est refusé", async () => {
  const premiere = reponse();
  premiere.constat.titre = TITRE_LONG;
  const r = await generer({ premiere, relance: (n) => ({ "constat.titre": n === 1 ? "Smic : 9 999 euros pour tous." : TITRE_COURT }) });
  assert.equal(r.relances, 2);
  assert.equal(r.recit.constat.titre, TITRE_COURT);
});

test("échec après 2 relances : police du champ réduite, jamais sous 90 %, texte gardé entier", async () => {
  const premiere = reponse();
  premiere.constat.titre = TITRE_4_LIGNES;
  const r = await generer({ premiere, relance: () => ({ "constat.titre": TITRE_4_LIGNES }) });
  assert.equal(r.relances, RELANCES_CIBLEES);
  assert.equal(r.appels.length, 1 + RELANCES_CIBLEES);
  const e = r.recit.ajustements.echelles["constat.titre"];
  assert.ok(e < 1 && e >= ECHELLE_MIN, `échelle ${e}`);
  assert.equal(r.recit.constat.titre, TITRE_4_LIGNES);
  assert.deepEqual(r.debordements, []);
  assert.match(r.avertissements.join("\n"), /Police réduite à \d+ % de la charte pour que le texte tienne : constat\.titre/);
  // La slide rendue porte bien la taille réduite.
  const slide = carrouselRecit(donnees(r.recit)).slides.find((s) => s.type === "constat");
  const mp = miseEnPageSlide(slide, m);
  assert.ok(mp.titre.style.taille >= STYLES.titre.taille * ECHELLE_MIN && mp.titre.style.taille < STYLES.titre.taille);
  assert.ok(mp.titre.lignes.length <= 3);
});

// Listes trop longues : 3 points de 2 lignes de chaque côté (3 points d'une ligne au plus).
const POINTS_TIENT = [
  "Le gain de pouvoir d'achat pour trois millions de salariés au Smic serait réel et visible.",
  "La mesure se décide vite, par un simple décret, sans attendre une longue réforme de fond.",
  "Les salaires juste au-dessus du Smic seraient tirés vers le haut, ce qui soutient la demande.",
];
const POINTS_COINCE = [
  "Le coût pour les petites entreprises n'est pas chiffré, alors qu'il pèserait d'abord sur elles.",
  "L'emploi peu qualifié serait le plus exposé si les entreprises réduisent leurs embauches.",
  "Rien n'est prévu pour compenser la hausse du coût du travail dans les secteurs fragiles.",
];

// Avis de 3 lignes : même à 90 %, les 6 points de 2 lignes ne tiennent pas.
const AVIS_LONG = "Le gain pour les salariés au Smic est réel, mais le coût pour les petites entreprises reste à chiffrer avant tout.";

test("liste trop longue : dernier point retiré entier, jamais en dessous de 2 points", async () => {
  const premiere = reponse();
  premiere.avis = { avis: AVIS_LONG, tient: [...POINTS_TIENT], coince: [...POINTS_COINCE] };
  // Relances impossibles (plafond du jour) : on passe directement à l'ajustement.
  const r = await generer({ premiere, relance: () => new Error("Plafond de relances ciblées du jour atteint.") });
  assert.ok(r.recit.avis.tient.length >= POINTS_MIN && r.recit.avis.coince.length >= POINTS_MIN);
  assert.ok(r.recit.ajustements.retraits.length >= 1);
  for (const { liste, texte } of r.recit.ajustements.retraits) {
    assert.ok([...POINTS_TIENT, ...POINTS_COINCE].includes(texte), liste);
    assert.ok(!valeurChamp(r.recit, liste).includes(texte));
  }
  // Points restants : les premiers points d'origine, entiers et dans l'ordre.
  assert.deepEqual(r.recit.avis.tient, POINTS_TIENT.slice(0, r.recit.avis.tient.length));
  assert.deepEqual(r.recit.avis.coince, POINTS_COINCE.slice(0, r.recit.avis.coince.length));
  assert.deepEqual(r.debordements, []);
  assert.match(r.avertissements.join("\n"), /Dernier point retiré de avis\.(tient|coince)/);
});

test("ajustement : une liste de 2 points n'est jamais raccourcie ; ce qui déborde encore reste un débordement", () => {
  const { recit } = controlerRecit(reponse(), CONTEXTE);
  const deux = avecChamp(recit, "avis.coince", POINTS_COINCE.slice(0, 2));
  // Débordement factice qui ne cède jamais : police au plancher, aucune liste raccourcie sous 2.
  const toujours = () => [{ numero: 7, libelle: "Notre avis", bloc: "« ce qui coince » touche le pied de page", raison: "300 px de trop", champs: ["avis.coince.0", "avis.coince.1"], manque: 300 }];
  const r = ajusterMiseEnPage(deux, { debordements: toujours, budgets: BUDGETS, candidatNom: "Fabien Roussel" });
  assert.equal(r.recit.avis.coince.length, 2);
  assert.equal(r.debordements.length, 1);
  assert.deepEqual(Object.values(r.ajustements.echelles), [ECHELLE_MIN, ECHELLE_MIN]);
});

test("jamais de texte coupé au milieu d'une phrase, jamais de points de suspension ajoutés par le code", async () => {
  const premiere = reponse();
  premiere.constat.titre = TITRE_LONG;
  premiere.avis = { ...premiere.avis, tient: [...POINTS_TIENT], coince: [...POINTS_COINCE] };
  const r = await generer({ premiere, relance: () => new Error("Plafond de relances ciblées du jour atteint.") });
  const avant = new Set(chaines(controlerRecit(premiere, CONTEXTE).recit));
  const { ajustements, ...apres } = r.recit;
  for (const texte of chaines(apres)) {
    if (["format", "genereLe", "modele", "empreinteFiche"].some((cle) => r.recit[cle] === texte)) continue;
    assert.ok(avant.has(texte), `texte modifié par le code : « ${texte} »`);
  }
  assert.ok(!chaines(apres).some((t) => /…$/.test(t) && !avant.has(t)));
  assert.ok(ajustements.retraits.every((x) => avant.has(x.texte)));
});

test("ciblesRelance : slide qui déborde sans champ hors budget → son champ le plus long, réduit de 15 %", () => {
  const { recit } = controlerRecit(reponse(), CONTEXTE);
  const d = [{ numero: 2, libelle: "Le constat", bloc: "« Source : … » touche le pied de page", raison: "10 px de trop", champs: ["constat.explication", "constat.proposition"] }];
  assert.deepEqual(champsHorsBudget(recit, BUDGETS, "Fabien Roussel"), []);
  const cibles = ciblesRelance(recit, { debordements: d, budgets: BUDGETS, candidatNom: "Fabien Roussel" });
  assert.equal(cibles.length, 1);
  assert.ok(cibles[0].max < cibles[0].longueur);
  // Réponse appliquée : seules les clés visées changent.
  const { recit: apres, changes } = appliquerRelance(recit, { [cibles[0].champ]: "Plus court.", "constat.titre": "Autre chose." }, cibles);
  assert.deepEqual(changes, [cibles[0].champ]);
  assert.equal(apres.constat.titre, recit.constat.titre);
});

// ─── Robot Instagram : comptage ──────────────────────────────────────────────

test("robot : relances ciblées comptées à part des générations, plafonnées à 12 par jour", async () => {
  const base = creerBaseMemoire({ reglages: { id: 1, remplissageAuto: true, reserveCible: 4, generationsMaxParJour: 6, generationsJour: null, generationsCompte: 0, coutJour: 0, relancesMaxParJour: 12, relancesJour: null, relancesCompte: 0 } });
  const jour = "2026-12-07";
  for (let i = 0; i < 12; i++) assert.equal(await prendreRelance(base, jour), true);
  assert.equal(await prendreRelance(base, jour), false);
  const r = await base.instagramReglages.findUnique({ where: { id: 1 } });
  assert.equal(relancesDuJour(r, jour), 12);
  assert.equal(r.generationsCompte, 0);
  assert.equal(await prendreGeneration(base, jour), true);
  assert.equal((await base.instagramReglages.findUnique({ where: { id: 1 } })).relancesCompte, 12);
  // Nouveau jour : compteur remis à zéro.
  assert.equal(await prendreRelance(base, "2026-12-08"), true);
  assert.equal(relancesDuJour(await base.instagramReglages.findUnique({ where: { id: 1 } }), "2026-12-08"), 1);
});

// ─── Remise des fiches ignorées ──────────────────────────────────────────────

test("remise des fiches ignorées : seulement « texte trop long », jamais une fiche retirée à la main ; simulation par défaut", async () => {
  const ignorees = [
    { ficheId: 21, candidat: "Bruno Retailleau", titre: "Aides sociales", raison: "Texte trop long sur la slide 2, 7 : pas d’archive. Régénérez ces slides." },
    { ficheId: 107, candidat: "Jean-Luc Mélenchon", titre: "Règle verte", raison: "Texte trop long sur la slide 1, 2, 7 : pas d’archive." },
    { ficheId: 33, candidat: "X", titre: "Retirée", raison: RAISON_VETO },
    { ficheId: 44, candidat: "Y", titre: "Autre", raison: "Carrousel détaillé refusé après deux essais, rien n’est écrit." },
  ];
  assert.deepEqual(ignoreesTexteTropLong(ignorees).map((i) => i.ficheId), [21, 107]);
  const base = creerBaseMemoire({ ignorees: ignorees.map((i, n) => ({ id: `i${n}`, creeLe: new Date(2026, 11, n + 1), ...i })) });
  const simulation = await remettreIgnoreesCore(base);
  assert.equal(simulation.remises, 0);
  assert.equal((await base.instagramFicheIgnoree.findMany({})).length, 4);
  const ecriture = await remettreIgnoreesCore(base, { appliquer: true });
  assert.equal(ecriture.remises, 2);
  assert.deepEqual((await base.instagramFicheIgnoree.findMany({})).map((i) => i.ficheId).sort(), [33, 44]);
});
