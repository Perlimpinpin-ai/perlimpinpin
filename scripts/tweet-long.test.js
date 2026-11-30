import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  articleDepuisFiche,
  assemblerTweetLong,
  construireMessageTweetLong,
  contenuAvecTweetLong,
  controlerTweetLong,
  CORPS_REFERENCE,
  finTweetLong,
  genererTweetLongCore,
  handleTweetLong,
  introDe,
  normaliserCorps,
  tweetLongAffiche,
  urlTweetLong,
} from "../src/lib/tweet-long.js";
import { estimerTweetLongCore, genererTweetLongPourFicheCore } from "../src/lib/tweet-long-action-core.js";
import { FICHE } from "./lib/recit-fixture.js";

// Texte final exact visé (prompt Claude Code v2, section 2 bis) : fiche
// Villepin « successions », /declarations/50.
const TEXTE_VILLEPIN = `🔎 213 000 € d'impôts en moins pour un héritage d'un million d'euros.

Dominique de Villepin (@Villepin) veut lutter contre une « société d'héritiers », mais à qui profiterait réellement sa réforme des successions ?

L'intelligence artificielle de Perlimpinpin a refait les calculs.

📊 Ce que révèle notre analyse :

🟢 Jusqu'à 4,35 millions d'euros d'héritage par enfant, les héritiers paieraient moins d'impôts qu'aujourd'hui.

⚪ Hériter d'un million d'euros, c'est déjà faire partie des 5 % d'héritiers les plus fortunés.

🟠 La moitié des Français reçoit moins de 70 000 € d'héritage au cours de sa vie. Pour ceux qui ne paient déjà aucun droit de succession, la réforme ne changerait rien.

🟠 Les plus gros héritages seraient davantage taxés, mais d'autres mesures proposées par @Villepin, notamment sur la transmission des entreprises, pourraient limiter cette hausse.

🔴 L'État pourrait perdre entre 3 et 7 milliards d'euros de recettes chaque année. Le retour de l'ISF ne suffirait pas, selon nos estimations, à combler ce manque à gagner.

Une question demeure : comment réduire les inégalités liées à l'héritage tout en diminuant l'impôt d'une grande partie des héritiers les plus aisés ?

🔗 Notre analyse complète, nos calculs, notre notation et toutes nos sources :
https://perlimpinpin.ai/declarations/50

Perlimpinpin est une association indépendante et apartisane qui développe une intelligence artificielle pour éclairer le débat public par les faits.

Suivez-nous : nous passons les promesses politiques au crible, chiffres à l'appui.`;

const URL_VILLEPIN = "https://perlimpinpin.ai/declarations/50";
// Corps tel que le modèle pourrait le rendre : ligne ⚪ et ligne 🟠 collées.
const CORPS_VILLEPIN_COLLE = CORPS_REFERENCE.replace("les plus fortunés.\n\n🟠", "les plus fortunés.\n🟠");
const CONTEXTE_VILLEPIN = { article: CORPS_REFERENCE, handle: "@Villepin", score: 51, url: URL_VILLEPIN };

// Corps valide pour la fiche Roussel « Smic à 2 200 euros brut » (fixture),
// tous ses nombres présents dans la fiche.
const CORPS_ROUSSEL = `🔎 Un Smic à 2 200 euros brut, c'est 20 % de plus d'un coup pour 3 millions de salariés.

Fabien Roussel (@Fabien_Roussel) veut redonner du pouvoir d'achat aux bas salaires, mais qui paierait la facture d'une hausse aussi rapide ?

L'intelligence artificielle de Perlimpinpin a épluché la proposition.

📊 Ce que révèle notre analyse :

⚪ Aujourd'hui, le Smic brut est de 1 830 euros par mois.

🟢 Pour les salariés au Smic, le gain serait réel et immédiat sur la fiche de paie.

🔴 Pour les petites entreprises, la facture n'est pas chiffrée. C'est le principal angle mort de la proposition.

🟠 En Espagne, le salaire minimum est passé de 736 à 900 euros en 2019. L'emploi y a ensuite moins progressé, sans que l'effet soit tranché.

Reste à savoir comment concilier un gain rapide pour les salariés et la survie des plus petites entreprises. Une hausse par paliers annuels, avec une étude d'impact publiée, rendrait la mesure plus solide.`;

const URL_ROUSSEL = "https://perlimpinpin.ai/declarations/42";
const CONTEXTE_ROUSSEL = { article: articleDepuisFiche(FICHE), handle: "@Fabien_Roussel", score: 51, url: URL_ROUSSEL };
const PROMPT = readFileSync(new URL("../data/prompt-tweet-long.md", import.meta.url), "utf-8");

// Avertissements de longueur ou de structure (tout sauf les reprises de la référence).
const STRUCTURE = /^(Corps de|Le texte ne commence pas|Ligne « 📊|\d+ résultat|Toutes les pastilles|Aucune pastille|Le compte X|Compte X|L’intelligence artificielle)/;

// --- Assemblage et prompt -------------------------------------------------------------

test("assemblage Villepin : corps + URL /declarations/50 donnent exactement le texte visé, ligne ⚪ et ligne 🟠 séparées", () => {
  assert.equal(assemblerTweetLong(CORPS_REFERENCE, { url: URL_VILLEPIN }), TEXTE_VILLEPIN);
  const controle = controlerTweetLong(CORPS_VILLEPIN_COLLE, CONTEXTE_VILLEPIN);
  assert.equal(controle.valide, true, controle.erreurs.join(" | "));
  assert.equal(controle.corps, CORPS_REFERENCE);
  assert.equal(controle.texte, TEXTE_VILLEPIN);
  const structure = controle.avertissements.filter((a) => STRUCTURE.test(a));
  assert.deepEqual(structure, []);
  // Seul avertissement : le tweet de référence se reprend lui-même mot pour mot.
  assert.equal(controle.avertissements.length, 1);
  assert.match(controle.avertissements[0], /reprise mot pour mot : « a refait les calculs », « Une question demeure »/);
});

test("prompt v2 : le tweet de référence du fichier est exactement le texte visé ; placeholders remplacés", () => {
  const prompt = PROMPT.replace(/\r\n/g, "\n");
  assert.ok(prompt.includes(`Voici le tweet de référence :\n\n${TEXTE_VILLEPIN}\n\n(adaptation) Retourne uniquement`));
  const message = construireMessageTweetLong(PROMPT, FICHE, { candidatNom: "Fabien Roussel", handle: "@Fabien_Roussel" });
  assert.ok(!/\[(CANDIDAT|HANDLE_X|ANALYSE)\]/.test(message));
  assert.match(message, /CANDIDAT : Fabien Roussel\nCOMPTE X OFFICIEL : @Fabien_Roussel\n\nANALYSE :\n## La mesure\nFabien Roussel veut porter le Smic/);
  assert.match(construireMessageTweetLong(PROMPT, FICHE, { candidatNom: "Jeanne Inconnue", handle: null }), /COMPTE X OFFICIEL : aucun\n/);
});

test("compte X : lu dans src/lib/handles-x.js, null s'il est inconnu", () => {
  assert.equal(handleTweetLong("Dominique de Villepin"), "@Villepin");
  assert.equal(handleTweetLong("Fabien Roussel"), "@Fabien_Roussel");
  assert.equal(handleTweetLong("Jeanne Inconnue"), null);
});

test("article : texte public de la fiche, jamais le score, les sous-notes ni le palier", () => {
  const article = articleDepuisFiche({
    ...FICHE,
    titre_fiche: "Smic à 2 200 euros brut",
    resume_court: "Roussel veut un Smic à 2 200 euros.",
    analyse_par_criteres: [{ critere: "efficacite", titre: "Efficacité", note: 12, note_max: 30, texte: "Le gain est réel." }],
    notation_detaillee: { ...FICHE.notation_detaillee, score_total: 51, appreciation: "plausible sous condition" },
    reseaux_recit: { tweet: { accroche: "ancien" } },
    reseaux_tweet_long: { texte: "ancien tweet" },
  });
  for (const attendu of ["## Résumé", "## La mesure", "## Raisonnement par critère\nEfficacité : Le gain est réel.", "## Verdict (forces et faiblesses)", "## Ce qui la ferait tenir\n- Étaler la hausse", "## Sources\n- Ministère du Travail, montants du Smic 2026"]) {
    assert.ok(article.includes(attendu), attendu);
  }
  assert.ok(!/score_total|51|plausible sous condition|INCERTAIN|ancien|https?:/i.test(article), article);
  // Adresses seules (fiche Villepin) : le nom du site, sans lien ni doublon.
  assert.equal(articleDepuisFiche({ sources_utilisees: ["https://www.insee.fr/a", "https://insee.fr/b?x=1", "Cour des comptes : https://ccomptes.fr"] }), "## Sources\n- Site insee.fr\n- Cour des comptes");
});

test("lien : URL canonique de la fiche publiée ; non publiée : accueil du site et avertissement", () => {
  assert.equal(urlTweetLong({ propositionId: 50, publie: true }), URL_VILLEPIN);
  assert.equal(urlTweetLong({ propositionId: 50, publie: false }), "https://perlimpinpin.ai");
  const controle = controlerTweetLong(CORPS_ROUSSEL, { ...CONTEXTE_ROUSSEL, url: "https://perlimpinpin.ai", publie: false });
  assert.ok(controle.avertissements.some((a) => a.startsWith("Fiche pas encore publiée")));
  assert.ok(controle.texte.endsWith(finTweetLong("https://perlimpinpin.ai")));
});

test("mise en page : une ligne vide entre paragraphes, pas d'espace final, chaque pastille isolée, ⚪️ ramené à ⚪", () => {
  const brut = "```\n🔎 Accroche.  \n\n\n\nPrésentation.\n📊 Ce que révèle notre analyse :\n🟢 Un.\n🔴 Deux.\n⚪️ Trois.\nConclusion.   \n```";
  assert.equal(normaliserCorps(brut), "🔎 Accroche.\n\nPrésentation.\n📊 Ce que révèle notre analyse :\n\n🟢 Un.\n\n🔴 Deux.\n\n⚪ Trois.\n\nConclusion.");
});

// --- Fiche Roussel ------------------------------------------------------------------------

test("fiche Roussel « Smic à 2 200 euros brut » : acceptée, fin ajoutée par le code, aucun avertissement", () => {
  const controle = controlerTweetLong(CORPS_ROUSSEL, CONTEXTE_ROUSSEL);
  assert.equal(controle.valide, true, controle.erreurs.join(" | "));
  assert.equal(controle.texte, `${CORPS_ROUSSEL}\n\n${finTweetLong(URL_ROUSSEL)}`);
  assert.ok(controle.texte.includes(`toutes nos sources :\n${URL_ROUSSEL}\n\nPerlimpinpin est une association`));
  assert.deepEqual(controle.avertissements, []);
});

// --- Refus ----------------------------------------------------------------------------------

test("refus : « 51/100 » ou « Plausible sous condition » écrits par le modèle", () => {
  const note = controlerTweetLong(CORPS_REFERENCE.replace("Une question demeure", "Note : 51/100. Une question demeure"), CONTEXTE_VILLEPIN);
  assert.equal(note.valide, false);
  assert.ok(note.erreurs.some((e) => /Score ou note sur 100/.test(e)));
  const palier = controlerTweetLong(`${CORPS_REFERENCE} Une mesure plausible sous condition.`, CONTEXTE_VILLEPIN);
  assert.equal(palier.valide, false);
  assert.ok(palier.erreurs.some((e) => /Palier « Plausible sous condition »/.test(e)));
  assert.equal(controlerTweetLong(CORPS_ROUSSEL.replace("20 %", "51 sur 100"), CONTEXTE_ROUSSEL).valide, false);
});

test("refus : chiffre inventé (absent de la fiche)", () => {
  const controle = controlerTweetLong(CORPS_ROUSSEL.replace("3 millions de salariés", "3,4 millions de salariés"), CONTEXTE_ROUSSEL);
  assert.equal(controle.valide, false);
  assert.deepEqual(controle.erreurs, ["Nombre(s) absent(s) de la fiche : 3,4."]);
});

test("refus : hashtag « #Presidentielle2027 »", () => {
  const controle = controlerTweetLong(`${CORPS_ROUSSEL}\n\n#Presidentielle2027`, CONTEXTE_ROUSSEL);
  assert.equal(controle.valide, false);
  assert.ok(controle.erreurs.some((e) => /Hashtag .*#Presidentielle2027/.test(e)));
});

test("refus : lien écrit par le modèle", () => {
  assert.ok(controlerTweetLong(`${CORPS_ROUSSEL}\n\n${URL_ROUSSEL}`, CONTEXTE_ROUSSEL).erreurs.some((e) => /Lien écrit/.test(e)));
  assert.equal(controlerTweetLong(`${CORPS_ROUSSEL} À lire sur perlimpinpin.ai.`, CONTEXTE_ROUSSEL).valide, false);
});

test("refus : « @Retailleau » dans un tweet sur Villepin ; compte inconnu et @ écrit", () => {
  const autre = controlerTweetLong(CORPS_REFERENCE.replace("proposées par @Villepin", "proposées par @Retailleau"), CONTEXTE_VILLEPIN);
  assert.equal(autre.valide, false);
  assert.ok(autre.erreurs.some((e) => /Compte X autre que celui du candidat \(@Retailleau\) : seul @Villepin/.test(e)), autre.erreurs.join(" | "));
  // La casse du compte du candidat ne compte pas.
  assert.equal(controlerTweetLong(CORPS_REFERENCE.replace("(@Villepin)", "(@villepin)"), CONTEXTE_VILLEPIN).valide, true);
  const inconnu = controlerTweetLong(CORPS_REFERENCE, { ...CONTEXTE_VILLEPIN, handle: null });
  assert.equal(inconnu.valide, false);
  assert.ok(inconnu.erreurs.some((e) => /Compte X écrit par le modèle \(@Villepin\) alors que le compte du candidat est inconnu/.test(e)));
  // Sans @ : accepté, avec l'avertissement « compte X inconnu ».
  const sansArobase = controlerTweetLong(CORPS_REFERENCE.replace(" (@Villepin)", "").replace("par @Villepin", "par le candidat"), { ...CONTEXTE_VILLEPIN, handle: null });
  assert.equal(sansArobase.valide, true, sansArobase.erreurs.join(" | "));
  assert.ok(sansArobase.avertissements.some((a) => a.startsWith("Compte X du candidat inconnu")));
});

// --- Corrections automatiques ------------------------------------------------------------

test("emoji 🚀 retiré ; 🟢 et → conservés", () => {
  const brut = CORPS_ROUSSEL.replace("🔎 Un Smic", "🔎 🚀 Un Smic").replace("🟢 Pour les salariés au Smic,", "🟢 Pour les salariés au Smic →");
  const controle = controlerTweetLong(brut, CONTEXTE_ROUSSEL);
  assert.equal(controle.valide, true, controle.erreurs.join(" | "));
  assert.ok(!controle.corps.includes("🚀"));
  assert.ok(controle.corps.startsWith("🔎 Un Smic"));
  assert.ok(controle.corps.includes("🟢 Pour les salariés au Smic →"));
  assert.ok(controle.avertissements.includes("Emoji hors de la liste 🔎 📊 🟢 🔴 🟠 ⚪ : retiré."));
});

test("🔗 écrit par le modèle : retiré ; tiret cadratin : virgule", () => {
  const lien = controlerTweetLong(`${CORPS_ROUSSEL}\n\n🔗 Notre analyse complète, nos calculs, notre notation et toutes nos sources :`, CONTEXTE_ROUSSEL);
  assert.equal(lien.corps, CORPS_ROUSSEL);
  assert.equal(lien.texte.match(/🔗/gu).length, 1);
  assert.ok(lien.avertissements.some((a) => a.startsWith("🔗 écrit par le modèle : retiré")));
  const tiret = controlerTweetLong(CORPS_ROUSSEL.replace("20 % de plus d'un coup", "20 % de plus — d'un coup"), CONTEXTE_ROUSSEL);
  assert.ok(tiret.corps.includes("20 % de plus, d'un coup"));
  assert.ok(tiret.avertissements.includes("Tiret cadratin dans le texte : remplacé par une virgule."));
});

// --- Avertissements ----------------------------------------------------------------------

test("avertissement : corps sans 🔎", () => {
  const controle = controlerTweetLong(CORPS_ROUSSEL.replace("🔎 ", ""), CONTEXTE_ROUSSEL);
  assert.equal(controle.valide, true);
  assert.ok(controle.avertissements.includes("Le texte ne commence pas par 🔎 (l’accroche)."));
});

test("avertissement : 2 lignes à pastille ; toutes de la même couleur", () => {
  const deux = CORPS_ROUSSEL.replace(/\n\n🔴[^\n]+/u, "").replace(/\n\n🟠[^\n]+/u, "");
  const controle = controlerTweetLong(deux, CONTEXTE_ROUSSEL);
  assert.ok(controle.avertissements.includes("2 résultat(s) à pastille (cible 3 à 6)."), controle.avertissements.join(" | "));
  const vert = controlerTweetLong(CORPS_ROUSSEL.replace("🔴", "🟢").replace("🟠", "🟢"), CONTEXTE_ROUSSEL);
  assert.ok(vert.avertissements.some((a) => a.startsWith("Toutes les pastilles (hors ⚪) sont 🟢")));
});

test("avertissements : longueur, ligne 📊 absente, @ du candidat absent, IA non mentionnée", () => {
  const court = controlerTweetLong("🔎 Le Smic à 2 200 euros.\n\n🟢 Un.\n\n🔴 Deux.\n\n🟠 Trois.", CONTEXTE_ROUSSEL);
  assert.equal(court.valide, true, court.erreurs.join(" | "));
  const texte = court.avertissements.join(" | ");
  assert.match(texte, /Corps de \d+ caractères \(cible 800 à 1\s500\)/);
  assert.match(texte, /Ligne « 📊 Ce que révèle notre analyse : » absente/);
  assert.match(texte, /Le compte X du candidat \(@Fabien_Roussel\) n’apparaît pas/);
  assert.match(texte, /L’intelligence artificielle de Perlimpinpin n’est pas mentionnée/);
});

test("avertissements : formule d'introduction identique au dernier tweet long ; formule de la référence reprise", () => {
  const intro = introDe(CORPS_ROUSSEL);
  assert.equal(intro, "L'intelligence artificielle de Perlimpinpin a épluché la proposition.");
  assert.ok(controlerTweetLong(CORPS_ROUSSEL, { ...CONTEXTE_ROUSSEL, introPrecedente: intro }).avertissements.some((a) => a.startsWith("Formule d’introduction identique")));
  const reprise = controlerTweetLong(CORPS_ROUSSEL.replace("a épluché la proposition", "a refait les calculs"), CONTEXTE_ROUSSEL);
  assert.ok(reprise.avertissements.some((a) => a.startsWith("Formulation du tweet de référence reprise mot pour mot : « a refait les calculs »")));
});

// --- Génération, stockage, affichage -------------------------------------------------

test("génération : second essai après refus, avec les raisons ; version_prompt 2 ; coût additionné", async () => {
  const messages = [];
  const reponses = [`${CORPS_ROUSSEL} 51/100.`, CORPS_ROUSSEL];
  const resultat = await genererTweetLongCore({
    contenu: FICHE,
    candidatNom: "Fabien Roussel",
    score: 51,
    propositionId: 42,
    publie: true,
    prompt: PROMPT,
    appeler: async (message) => {
      messages.push(message);
      return { texte: reponses.shift(), usage: { input_tokens: 3000, output_tokens: 500 } };
    },
    journal: { error() {} },
    date: () => "2026-11-30T10:00:00.000Z",
  });
  assert.equal(messages.length, 2);
  assert.match(messages[0], /COMPTE X OFFICIEL : @Fabien_Roussel/);
  assert.match(messages[1], /ATTENTION : ton texte précédent a été refusé/);
  assert.match(messages[1], /Score ou note sur 100/);
  assert.deepEqual(Object.keys(resultat.tweetLong), ["texte", "corps_modele", "version_prompt", "date", "cout", "avertissements"]);
  assert.equal(resultat.tweetLong.version_prompt, 2);
  assert.equal(resultat.tweetLong.corps_modele, CORPS_ROUSSEL);
  assert.ok(resultat.cout > 0);
});

test("génération : deux refus, rien à enregistrer", async () => {
  const resultat = await genererTweetLongCore({ contenu: FICHE, candidatNom: "Fabien Roussel", propositionId: 42, publie: true, prompt: PROMPT, appeler: async () => ({ texte: "#Smic", usage: {} }), journal: { error() {} } });
  assert.equal(resultat.tweetLong, null);
  assert.ok(resultat.errors.some((e) => /Hashtag/.test(e)));
});

test("stockage : seule la clé reseaux_tweet_long change ; affichage : v2 réassemblé, v1 « ancien format », carrousel sinon", () => {
  const contenu = { ...FICHE, reseaux_recit: { couverture: {} } };
  const v2 = { texte: "x", corps_modele: CORPS_ROUSSEL, version_prompt: 2, date: "2026-11-30T10:00:00.000Z", cout: 0.02, avertissements: ["Fiche pas encore publiée : …"] };
  const apres = contenuAvecTweetLong(contenu, v2);
  assert.deepEqual(Object.keys(apres).filter((k) => apres[k] !== contenu[k]), ["reseaux_tweet_long"]);
  const affiche = tweetLongAffiche(apres, { propositionId: 42, publie: true, ancienTweet: "ancien" });
  assert.equal(affiche.source, "tweet-long");
  assert.equal(affiche.texte, `${CORPS_ROUSSEL}\n\n${finTweetLong(URL_ROUSSEL)}`);
  assert.deepEqual(affiche.avertissements, []);
  const v1 = contenuAvecTweetLong(contenu, { texte: "Ancien texte v1", corps_modele: "Ancien corps", date: "d", cout: 0.02, avertissements: [] });
  const ancien = tweetLongAffiche(v1, { propositionId: 42, publie: true, ancienTweet: "ancien" });
  assert.deepEqual([ancien.source, ancien.texte], ["ancien-format", "Ancien texte v1"]);
  assert.equal(tweetLongAffiche(contenu, { propositionId: 42, publie: true, ancienTweet: "ancien" }).source, "carrousel");
  assert.equal(tweetLongAffiche(FICHE, { propositionId: 42, publie: true }), null);
});

// --- Bouton (dépendances injectées, sans base ni appel payant) ------------------------

function fauxPrisma({ statut = "publie" } = {}) {
  const ecrits = [];
  return {
    ecrits,
    proposition: {
      async findUnique() {
        return { id: 42, theme: "economie", candidat: { nom: "Fabien Roussel" }, analyses: [{ id: 7, statut, scoreFaisabilite: 51, updatedAt: "t0", contenuComplet: FICHE }] };
      },
    },
    analyse: {
      async updateMany(arg) {
        ecrits.push(arg);
        return { count: 1 };
      },
    },
  };
}

test("bouton : mode édition requis ; estimation sans appel (compte X) ; génération écrite après sauvegarde", async () => {
  const commun = { brouillon: false, isEditor: async () => true, lirePrompt: async () => PROMPT };
  assert.equal((await estimerTweetLongCore(42, { ...commun, isEditor: async () => false, prisma: fauxPrisma() })).ok, false);
  const estimation = await estimerTweetLongCore(42, { ...commun, prisma: fauxPrisma() });
  assert.ok(estimation.ok && estimation.min > 0 && estimation.max > estimation.min && estimation.publie === true);
  assert.equal(estimation.handle, "@Fabien_Roussel");

  const prisma = fauxPrisma({ statut: "brouillon" });
  const sauvegardes = [];
  let recu = null;
  const resultat = await genererTweetLongPourFicheCore(42, {
    ...commun,
    prisma,
    dryRun: false,
    cleConfiguree: true,
    sauvegarder: async (ligne) => sauvegardes.push(ligne) && "logs/sauvegardes/x.json",
    introPrecedente: async () => "Phrase d'avant.",
    generer: async (contenu, options) => {
      recu = options;
      return { tweetLong: { texte: "t", corps_modele: CORPS_ROUSSEL, version_prompt: 2, date: "d", cout: 0.02, avertissements: [] }, cout: 0.02, avertissements: [] };
    },
  });
  assert.equal(resultat.ok, true, resultat.erreur);
  assert.deepEqual(recu, { candidatNom: "Fabien Roussel", score: 51, propositionId: 42, publie: false, introPrecedente: "Phrase d'avant." });
  assert.equal(sauvegardes.length, 1);
  assert.deepEqual(Object.keys(prisma.ecrits[0].data.contenuComplet).filter((k) => !(k in FICHE)), ["reseaux_tweet_long"]);
  assert.deepEqual(prisma.ecrits[0].where, { id: 7, updatedAt: "t0" });
});

test("bouton : texte refusé → rien n'est écrit ; TEST_DRY_RUN → aucun appel", async () => {
  const prisma = fauxPrisma();
  const commun = { brouillon: false, isEditor: async () => true, prisma, cleConfiguree: true, sauvegarder: async () => null };
  const refuse = await genererTweetLongPourFicheCore(42, { ...commun, dryRun: false, generer: async () => ({ tweetLong: null, cout: 0.03, errors: ["Hashtag écrit par le modèle."] }) });
  assert.equal(refuse.ok, false);
  assert.match(refuse.erreur, /refusé après deux essais, rien n’est enregistré\. Hashtag/);
  let appele = false;
  const simule = await genererTweetLongPourFicheCore(42, { ...commun, dryRun: true, generer: async () => (appele = true) });
  assert.equal(simule.simulation, true);
  assert.equal(appele, false);
  assert.equal(prisma.ecrits.length, 0);
});
