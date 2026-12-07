import { additionnerUsage, CARACTERES_PAR_TOKEN, coutClaude, MODELE_REEL } from "./reel-generation.js";
import { valeursReseaux } from "./reseaux.js";
import { empreinte } from "./carte.js";
import { consigneRemarques, controlerRecit, fusionnerRecit, recitPourStockage, reponseDepuisRecit } from "./recit.js";
import { consigneBudgets, consigneRelanceCiblee, RELANCES_CIBLEES } from "./budgets-carrousel.js";
import { ajusterMiseEnPage, appliquerRelance, ciblesRelance } from "./ajustement-carrousel.js";

// Génération du carrousel détaillé (ex-« récit ») et du tweet long d'une
// fiche, partagée par le bouton « Générer le carrousel détaillé » de
// /test/reseaux/<id> (et la régénération avec remarques) et par scripts/recit.js.
// Fonctions PURES : l'appel à Claude (`appeler`) et la lecture de sa réponse
// (`analyser`) sont fournis par l'appelant. Testées par scripts/recit.test.js.

// Mêmes modèle et réglages que l'étape 3 ter (Claude Sonnet, sans recherche
// web, sans réflexion), en streaming.
export const MODELE_RECIT = MODELE_REEL;
export const TENTATIVES_RECIT = 2;

export function requeteRecit(message) {
  return {
    model: MODELE_RECIT,
    max_tokens: 4000,
    thinking: { type: "disabled" },
    messages: [{ role: "user", content: message }],
    stream: true,
  };
}

// Tokens de sortie d'une réponse (textes des 7 slides du modèle, légende,
// tweet long, JSON).
export const TOKENS_SORTIE_RECIT = 2200;

// Fiche envoyée au modèle (et référence du contrôle des nombres) : la fiche
// finale, sans les ajouts des étapes suivantes.
export function fichePourRecit(ficheFinale) {
  const {
    version_basique: _basique,
    reseaux: _reseaux,
    reseaux_recit: _recit,
    reel: _reel,
    reelPrecedent: _reelPrecedent,
    revision: _revision,
    ...fiche
  } = ficheFinale ?? {};
  return fiche;
}

// Empreinte du texte de la fiche dont part le carrousel détaillé : la fiche
// finale sans aucun ajout des étapes suivantes (clés reseaux*, réel, version
// basique, révision). Rangée avec le carrousel (empreinteFiche) : le
// remplissage automatique de la file Instagram reprend un carrousel existant
// seulement si la fiche n'a pas changé depuis (src/lib/instagram-remplissage.js).
export function empreinteFiche(ficheFinale) {
  const fiche = Object.fromEntries(Object.entries(fichePourRecit(ficheFinale)).filter(([cle]) => !cle.startsWith("reseaux")));
  return empreinte(JSON.stringify(fiche));
}

// Message du premier essai : le prompt (data/prompt-recit.md), les longueurs
// maximales champ par champ (src/lib/budgets-carrousel.js, calculées sur la
// mise en page réelle), puis la fiche. Avec la liste fermée des mots-clés
// d'illustration de toute la bibliothèque avant la fiche ; en régénération,
// la consigne des remarques (version précédente, remarque, partie à
// réécrire) à la fin.
export function construireMessageRecit(prompt, ficheFinale, { motsClesIllustration = [], remarques = null, budgets = [], candidatNom = "" } = {}) {
  const texte = String(prompt ?? "").replace(/\r\n/g, "\n").trim();
  const longueurs = budgets.length ? `\n\n${consigneBudgets(budgets, candidatNom)}` : "";
  const mots = `MOTS-CLÉS D'ILLUSTRATION DISPONIBLES (toute la bibliothèque) : ${motsClesIllustration.length ? motsClesIllustration.join(", ") : "(aucun : mets illustration_mots_cles à [])"}`;
  const base = `${texte}${longueurs}\n\n${mots}\n\nFICHE FINALE :\n${JSON.stringify(fichePourRecit(ficheFinale), null, 2)}`;
  return remarques ? `${base}\n\n${consigneRemarques(remarques)}` : base;
}

// Message d'une relance ciblée : les règles de ton du prompt (section 1, sans
// la fiche ni le format de la réponse complète), puis les seuls champs à
// réécrire. Bien plus court que le premier essai.
export function messageRelanceCiblee(prompt, cibles) {
  const texte = String(prompt ?? "").replace(/\r\n/g, "\n");
  const debut = texte.indexOf("1. Le ton");
  const fin = texte.indexOf("2. Les 8 slides");
  const regles = debut >= 0 && fin > debut ? `${texte.slice(0, texte.indexOf("\n")).trim()}\n\n${texte.slice(debut, fin).trim()}\n\n` : "";
  return `${regles}${consigneRelanceCiblee(cibles)}`;
}

// Usage estimé du meilleur cas (premier essai accepté) et du pire cas (second
// essai, qui renvoie aussi la réponse refusée et les erreurs).
export function usageEstimeRecit(caracteresMessage) {
  const entree = Math.ceil(caracteresMessage / CARACTERES_PAR_TOKEN);
  return {
    min: { input_tokens: entree, output_tokens: TOKENS_SORTIE_RECIT },
    max: { input_tokens: 2 * entree + TOKENS_SORTIE_RECIT + 300, output_tokens: 2 * TOKENS_SORTIE_RECIT },
  };
}

export function estimationCoutRecit(caracteresMessage) {
  const { min, max } = usageEstimeRecit(caracteresMessage);
  return { min: coutClaude(min), max: coutClaude(max), tokens: min.input_tokens };
}

// Réponse acceptée mais trop longue pour ses slides (débordements au rendu) :
//  1. jusqu'à RELANCES_CIBLEES relances CIBLÉES : seuls les champs hors budget
//     des slides qui débordent, avec leur longueur et leur budget
//     (ciblesRelance) ; `appeler(message, { relance: true })` : le robot
//     Instagram les compte à part (plafond du jour) ; une relance n'est
//     gardée que si le récit complet repasse les contrôles ;
//  2. puis l'ajustement de dernier recours (ajusterMiseEnPage : police du
//     champ jusqu'à 90 %, dernier point d'une liste retiré, jamais sous 2) ;
//  3. ce qui déborde encore devient un avertissement rouge et bloque
//     l'archive (src/lib/carrousel-serveur.js).
// Renvoie { recit, avertissements, debordements, usage, relances }.
async function tenirDansLesSlides({ controle, prompt, contexte, appeler, analyser, debordements, budgets, journal }) {
  const message = (d) => `Texte trop long, slide ${d.numero} (${d.libelle}) : ${d.bloc}, ${d.raison}.`;
  let recit = controle.recit;
  let avertissements = controle.avertissements;
  let usage = {};
  let relances = 0;
  if (!debordements) return { recit, avertissements, debordements: [], usage, relances };
  let reste = debordements(recit);
  for (let relance = 1; relance <= RELANCES_CIBLEES && reste.length > 0; relance++) {
    const cibles = ciblesRelance(recit, { debordements: reste, budgets, candidatNom: contexte.candidatNom });
    if (!cibles.length) break;
    journal.error(`  ⚠️  Carrousel détaillé : ${cibles.length} texte(s) trop long(s), relance ciblée ${relance} : ${cibles.map((c) => `${c.champ} (${c.longueur} car., ${c.max} au plus)`).join(", ")}.`);
    let reponse;
    try {
      reponse = await appeler(messageRelanceCiblee(prompt, cibles), { relance: true });
    } catch (error) {
      journal.error(`     - relance ciblée impossible : ${error.message}`);
      break;
    }
    relances += 1;
    usage = additionnerUsage(usage, reponse?.usage);
    try {
      const { recit: fusion, changes } = appliquerRelance(recit, analyser(reponse), cibles);
      if (!changes.length) throw new Error("aucun des champs demandés dans la réponse");
      const essai = controlerRecit(reponseDepuisRecit(fusion), contexte);
      if (!essai.valide) throw new Error(essai.erreurs.join(" ; "));
      recit = essai.recit;
      avertissements = essai.avertissements;
      reste = debordements(recit);
    } catch (error) {
      journal.error(`     - relance ciblée refusée : ${error.message}`);
    }
  }
  const ajuste = ajusterMiseEnPage(recit, { debordements, budgets, candidatNom: contexte.candidatNom });
  return {
    recit: ajuste.recit,
    avertissements: [...avertissements, ...ajuste.notes, ...ajuste.debordements.map(message)],
    debordements: ajuste.debordements,
    usage,
    relances,
  };
}

// Génère le récit d'une fiche en deux essais au plus ; le second renvoie au
// modèle sa réponse refusée et les raisons du refus.
//   appeler(message) → réponse brute de l'API (avec `usage`)
//   analyser(reponse) → objet JSON proposé par le modèle (lève si illisible)
// Renvoie { recit, usage, cout, errors, avertissements, derniere } : recit
// (objet rangé dans contenuComplet.reseaux_recit) vaut null si les deux essais
// ont échoué ; derniere : la dernière réponse refusée, normalisée si possible.
//   motsClesIllustration : liste fermée du thème (src/lib/illustrations.js) ;
//   remarques : { precedent, remarque, cible, libelleCible } pour une
//     régénération avec remarques : seule la partie visée est reprise de la
//     réponse (fusionnerRecit), le reste vient de la version précédente, puis
//     le tout passe les mêmes contrôles ;
//   debordements(recit) → [{ numero, libelle, bloc, raison, champs }] : textes
//     qui ne tiennent pas dans leur slide au rendu (src/lib/mise-en-page-carrousel.js).
//     Réponse acceptée mais qui déborde : relances ciblées puis ajustement
//     (tenirDansLesSlides) ;
//   budgets : longueurs par champ (src/lib/budgets-carrousel.js, budgetsCarrousel),
//     écrites dans le message et utilisées par les relances ciblées.
// `relances` (résultat) : nombre de relances ciblées faites.
export async function genererRecitCore({ ficheFinale, candidatNom, score, propositionId = 0, prompt, appeler, analyser, motsClesIllustration = [], remarques = null, debordements = null, budgets = [], journal = console }) {
  const fiche = fichePourRecit(ficheFinale);
  const contexte = { ficheFinale: fiche, candidatNom, score, valeurs: valeursReseaux({ candidatNom, score, propositionId }), motsClesIllustration };
  const base = construireMessageRecit(prompt, ficheFinale, { motsClesIllustration, remarques, budgets, candidatNom });
  let usage = {};
  let errors = [];
  let derniere = null;

  for (let tentative = 1; tentative <= TENTATIVES_RECIT; tentative++) {
    const message =
      tentative === 1 || !derniere
        ? base
        : `${base}

ATTENTION : ta réponse précédente a été refusée pour les raisons suivantes. Corrige-les, en gardant ce qui était accepté.
${errors.map((error) => `- ${error}`).join("\n")}

Ta réponse précédente :
${JSON.stringify(derniere, null, 2)}`;

    try {
      const reponse = await appeler(message);
      usage = additionnerUsage(usage, reponse?.usage);
      const brut = analyser(reponse);
      const raw = remarques ? fusionnerRecit(remarques.precedent, brut, remarques.cible) : brut;
      const controle = controlerRecit(raw, contexte);
      derniere = controle.recit ?? raw;
      errors = controle.erreurs;
      if (controle.valide) {
        const accepte = await tenirDansLesSlides({ controle, prompt, contexte, appeler, analyser, debordements, budgets, journal });
        usage = additionnerUsage(usage, accepte.usage);
        return {
          recit: { ...recitPourStockage(accepte.recit, { modele: MODELE_RECIT }), empreinteFiche: empreinteFiche(ficheFinale) },
          usage,
          cout: coutClaude(usage),
          errors: [],
          avertissements: accepte.avertissements,
          debordements: accepte.debordements,
          relances: accepte.relances,
        };
      }
    } catch (error) {
      errors = [error.message];
    }
    if (tentative < TENTATIVES_RECIT) {
      journal.error("  ⚠️  Carrousel détaillé : réponse refusée, nouvelle tentative :");
      for (const error of errors) journal.error(`     - ${error}`);
    }
  }

  journal.error(`  ⚠️  Carrousel détaillé : ÉCHEC après ${TENTATIVES_RECIT} tentatives, rien n'est enregistré.`);
  for (const error of errors) journal.error(`     - ${error}`);
  return { recit: null, usage, cout: coutClaude(usage), errors, avertissements: [], derniere };
}
