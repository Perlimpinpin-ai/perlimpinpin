import { additionnerUsage, CARACTERES_PAR_TOKEN, coutClaude, MODELE_REEL } from "./reel-generation.js";
import { valeursReseaux } from "./reseaux.js";
import { empreinte } from "./carte.js";
import { consigneRaccourcir, consigneRemarques, controlerRecit, fusionnerRecit, recitPourStockage } from "./recit.js";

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

// Message du premier essai : le prompt (data/prompt-recit.md), puis la fiche.
// Avec la liste fermée des mots-clés d'illustration de toute la bibliothèque avant la fiche ;
// en régénération, la consigne des remarques (version précédente, remarque,
// partie à réécrire) à la fin.
export function construireMessageRecit(prompt, ficheFinale, { motsClesIllustration = [], remarques = null } = {}) {
  const texte = String(prompt ?? "").replace(/\r\n/g, "\n").trim();
  const mots = `MOTS-CLÉS D'ILLUSTRATION DISPONIBLES (toute la bibliothèque) : ${motsClesIllustration.length ? motsClesIllustration.join(", ") : "(aucun : mets illustration_mots_cles à [])"}`;
  const base = `${texte}\n\n${mots}\n\nFICHE FINALE :\n${JSON.stringify(fichePourRecit(ficheFinale), null, 2)}`;
  return remarques ? `${base}\n\n${consigneRemarques(remarques)}` : base;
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

// Débordements au rendu d'une réponse acceptée : jusqu'à RELANCES_RACCOURCIR
// relances pour raccourcir les textes visés (consigneRaccourcir : champs à
// raccourcir et lignes à gagner ; jamais la police). Renvoie { recit,
// avertissements, debordements, usage } ; une relance n'est gardée que si
// elle passe les mêmes contrôles et déborde moins (en px au total). Ce qui
// déborde encore devient un avertissement rouge et bloque l'archive
// (src/lib/carrousel-serveur.js).
export const RELANCES_RACCOURCIR = 2;
const pxDeTrop = (liste) => liste.reduce((total, d) => total + (d.manque ?? 1), 0);

async function raccourcirSiBesoin({ controle, base, contexte, appeler, analyser, debordements, journal }) {
  const message = (d) => `Texte trop long, slide ${d.numero} (${d.libelle}) : ${d.bloc}, ${d.raison}. On ne réduit pas la police : raccourcir ce texte.`;
  const avant = debordements ? debordements(controle.recit) : [];
  let retenu = { recit: controle.recit, avertissements: controle.avertissements, debordements: avant, usage: {} };
  let usage = {};
  for (let relance = 1; relance <= RELANCES_RACCOURCIR && retenu.debordements.length > 0; relance++) {
    journal.error(`  ⚠️  Carrousel détaillé : ${retenu.debordements.length} texte(s) trop long(s), relance ${relance} pour raccourcir.`);
    try {
      const reponse = await appeler(`${base}\n\n${consigneRaccourcir(retenu.recit, retenu.debordements)}`);
      usage = additionnerUsage(usage, reponse?.usage);
      const essai = controlerRecit(analyser(reponse), contexte);
      if (essai.valide) {
        const apres = debordements(essai.recit);
        if (pxDeTrop(apres) < pxDeTrop(retenu.debordements)) retenu = { recit: essai.recit, avertissements: essai.avertissements, debordements: apres };
      }
    } catch (error) {
      journal.error(`     - relance impossible : ${error.message}`);
    }
  }
  retenu.usage = usage;
  return { ...retenu, avertissements: [...retenu.avertissements, ...retenu.debordements.map(message)] };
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
//   debordements(recit) → [{ numero, libelle, bloc, raison }] : textes qui ne
//     tiennent pas dans leur slide au rendu (src/lib/mise-en-page-carrousel.js).
//     Réponse acceptée mais qui déborde : jusqu’à 2 relances demandent au modèle de
//     raccourcir ces textes ; la version qui déborde le moins est gardée, et
//     les débordements restants deviennent des avertissements.
export async function genererRecitCore({ ficheFinale, candidatNom, score, propositionId = 0, prompt, appeler, analyser, motsClesIllustration = [], remarques = null, debordements = null, journal = console }) {
  const fiche = fichePourRecit(ficheFinale);
  const contexte = { ficheFinale: fiche, candidatNom, score, valeurs: valeursReseaux({ candidatNom, score, propositionId }), motsClesIllustration };
  const base = construireMessageRecit(prompt, ficheFinale, { motsClesIllustration, remarques });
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
        const accepte = await raccourcirSiBesoin({ controle, base, contexte, appeler, analyser, debordements, journal });
        usage = additionnerUsage(usage, accepte.usage);
        return {
          recit: { ...recitPourStockage(accepte.recit, { modele: MODELE_RECIT }), empreinteFiche: empreinteFiche(ficheFinale) },
          usage,
          cout: coutClaude(usage),
          errors: [],
          avertissements: accepte.avertissements,
          debordements: accepte.debordements,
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
