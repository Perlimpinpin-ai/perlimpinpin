import { avecChamp, budgetDe, champsHorsBudget, longueurAffichee, maxDuChamp, POINTS_MIN, valeurChamp } from "./budgets-carrousel.js";
import { ECHELLE_MIN } from "./mise-en-page-carrousel.js";

// Texte trop long au rendu du carrousel détaillé : ce que fait le code quand
// le modèle n'a pas tenu ses budgets (src/lib/budgets-carrousel.js).
//  1. Relance ciblée (src/lib/recit-generation.js) : seuls les champs hors
//     budget des slides qui débordent sont renvoyés au modèle
//     (ciblesRelance, appliquerRelance).
//  2. Ajustement de dernier recours (ajusterMiseEnPage), slide par slide :
//     a. police du champ réduite par paliers, jusqu'à ECHELLE_MIN (90 % de la
//        taille de la charte) au plus ;
//     b. sur une liste (effets, « ce qui tient / coince »), retrait du dernier
//        point entier, jamais en dessous de POINTS_MIN points, puis de
//        nouveau la police.
//  Le code ne coupe JAMAIS un texte et n'ajoute jamais de points de
//  suspension : un champ est gardé entier ou réécrit par le modèle, un point
//  de liste est gardé entier ou retiré entier.
//  3. Ce qui déborde encore reste un débordement : avertissement rouge, pas
//     d'archive, fiche ignorée par le robot Instagram.
// Fonctions PURES : `debordements(recit)` (mise en page réelle) est fourni
// par l'appelant. Testées par scripts/ajustement-carrousel.test.js.

export const PALIERS_ECHELLE = [0.98, 0.96, 0.94, 0.92, ECHELLE_MIN];
// Débordement sans champ hors budget : le champ le plus long au regard de son
// budget est visé, avec ce pourcentage de sa longueur actuelle.
export const REDUCTION_SANS_BUDGET = 0.85;

// Listes dont on peut retirer le dernier point.
const LISTES = [
  { liste: "court_terme.effets", element: (i) => `court_terme.effets.${i}.texte` },
  { liste: "long_terme.effets", element: (i) => `long_terme.effets.${i}.texte` },
  { liste: "avis.tient", element: (i) => `avis.tient.${i}` },
  { liste: "avis.coince", element: (i) => `avis.coince.${i}` },
];
const listeDuChamp = (champ) => LISTES.find((l) => champ.startsWith(`${l.liste}.`)) ?? null;

// Champs (chaînes) nommés par des débordements, présents dans le récit.
function champsNommes(recit, debordements) {
  return [...new Set(debordements.flatMap((d) => d.champs ?? []))].filter((c) => typeof valeurChamp(recit, c) === "string" && valeurChamp(recit, c).trim());
}

// Champs à renvoyer au modèle : [{ champ, libelle, slide, longueur, max, texte }].
// Seulement sur les slides qui débordent : leurs champs hors budget ; une
// slide qui déborde sans champ hors budget → son champ le plus long au
// regard de son budget, à raccourcir de 15 %.
export function ciblesRelance(recit, { debordements, budgets, candidatNom = "" }) {
  const hors = champsHorsBudget(recit, budgets, candidatNom);
  const cibles = new Map();
  const parSlide = groupe(debordements);
  for (const liste of parSlide.values()) {
    const nommes = champsNommes(recit, liste);
    const dedans = hors.filter((h) => nommes.includes(h.champ));
    if (dedans.length) {
      for (const h of dedans) cibles.set(h.champ, { ...h, texte: valeurChamp(recit, h.champ) });
      continue;
    }
    const classes = nommes
      .map((champ) => {
        const b = budgetDe(budgets, champ);
        const longueur = longueurAffichee(valeurChamp(recit, champ), candidatNom);
        const max = b ? maxDuChamp(recit, b, champ) : longueur;
        return { champ, libelle: b?.libelle ?? champ, slide: b?.slide ?? liste[0].numero, longueur, budget: max, rapport: longueur / Math.max(1, max) };
      })
      .sort((a, b) => b.rapport - a.rapport);
    const premier = classes[0];
    if (premier) {
      const max = Math.min(premier.budget, Math.floor(premier.longueur * REDUCTION_SANS_BUDGET));
      cibles.set(premier.champ, { champ: premier.champ, libelle: premier.libelle, slide: premier.slide, longueur: premier.longueur, max, texte: valeurChamp(recit, premier.champ) });
    }
  }
  return [...cibles.values()];
}

function groupe(liste) {
  const m = new Map();
  for (const d of liste) m.set(d.numero, [...(m.get(d.numero) ?? []), d]);
  return m;
}

// Réponse de la relance ciblée appliquée : seules les clés visées, avec une
// chaîne non vide, remplacent le texte ; le reste du récit est inchangé.
// Renvoie { recit, changes: [champ] }.
export function appliquerRelance(recit, reponse, cibles) {
  let nouveau = recit;
  const changes = [];
  for (const { champ } of cibles) {
    const texte = reponse?.[champ];
    if (typeof texte === "string" && texte.trim()) {
      nouveau = avecChamp(nouveau, champ, texte.trim());
      changes.push(champ);
    }
  }
  return { recit: nouveau, changes };
}

// --- Ajustement de dernier recours ---------------------------------------------------

const avecAjustements = (recit, echelles, retraits) => ({ ...recit, ajustements: { echelles: { ...echelles }, retraits: [...retraits] } });

// Champs dont on réduit la police pour un débordement : ses champs hors
// budget, sinon tous ses champs ; un point de liste entraîne toute sa liste
// (même taille dans une carte).
function champsAReduire(recit, debordements, budgets, candidatNom) {
  const nommes = champsNommes(recit, debordements);
  const hors = new Set(champsHorsBudget(recit, budgets, candidatNom).map((h) => h.champ));
  const vises = nommes.some((c) => hors.has(c)) ? nommes.filter((c) => hors.has(c)) : nommes;
  const tous = new Set();
  for (const champ of vises) {
    const l = listeDuChamp(champ);
    const elements = l ? valeurChamp(recit, l.liste) : null;
    if (l && Array.isArray(elements)) elements.forEach((_, i) => tous.add(l.element(i)));
    else tous.add(champ);
  }
  return [...tous];
}

// Liste dont retirer le dernier point pour une slide qui déborde : parmi ses
// listes de plus de POINTS_MIN points, la plus longue (en points, puis en
// caractères).
function listeARaccourcir(recit, debordements) {
  const nommes = [...new Set(debordements.flatMap((d) => d.champs ?? []))];
  const candidates = LISTES.filter((l) => nommes.some((c) => c.startsWith(`${l.liste}.`)))
    .map((l) => ({ ...l, points: valeurChamp(recit, l.liste) }))
    .filter((l) => Array.isArray(l.points) && l.points.length > POINTS_MIN);
  const longueur = (l) => l.points.reduce((t, p) => t + String(typeof p === "string" ? p : (p?.texte ?? "")).length, 0);
  return candidates.sort((a, b) => b.points.length - a.points.length || longueur(b) - longueur(a))[0] ?? null;
}

// Ajuste la mise en page d'un récit qui déborde encore. Renvoie
// { recit, debordements, ajustements: { echelles, retraits } | null, notes } :
// recit porte `ajustements` (lu par src/lib/carrousel-recit.js) ;
// debordements : ce qui déborde encore malgré tout ; notes : avertissements lisibles.
export function ajusterMiseEnPage(recit, { debordements, budgets = [], candidatNom = "" }) {
  let r = recit;
  let d = debordements(r);
  if (!d.length) return { recit: r, debordements: [], ajustements: null, notes: [] };
  const echelles = { ...(recit.ajustements?.echelles ?? {}) };
  const retraits = [...(recit.ajustements?.retraits ?? [])];
  const abandonnees = new Set();
  for (let tour = 0; tour < 20; tour++) {
    const restants = d.filter((x) => !abandonnees.has(x.numero));
    if (!restants.length) break;
    const numero = restants[0].numero;
    const dSlide = restants.filter((x) => x.numero === numero);
    const champs = champsAReduire(r, dSlide, budgets, candidatNom);
    let tient = false;
    for (const e of PALIERS_ECHELLE) {
      for (const c of champs) echelles[c] = e;
      r = avecAjustements(r, echelles, retraits);
      d = debordements(r);
      if (!d.some((x) => x.numero === numero)) {
        tient = true;
        break;
      }
    }
    if (tient) continue;
    // Toujours trop long à 90 % : retrait du dernier point d'une liste.
    const liste = listeARaccourcir(r, dSlide);
    if (!liste) {
      abandonnees.add(numero);
      continue;
    }
    const dernier = liste.points.at(-1);
    r = avecChamp(r, liste.liste, liste.points.slice(0, -1));
    retraits.push({ liste: liste.liste, texte: typeof dernier === "string" ? dernier : (dernier?.texte ?? "") });
    // Police remise à la taille de la charte pour la slide, avant de réessayer.
    for (const c of champs) delete echelles[c];
    delete echelles[liste.element(liste.points.length - 1)];
    r = avecAjustements(r, echelles, retraits);
    d = debordements(r);
  }
  const ajustements = Object.keys(echelles).length || retraits.length ? { echelles, retraits } : null;
  r = ajustements ? avecAjustements(r, echelles, retraits) : r;
  const notes = [];
  const parEchelle = new Map();
  for (const [champ, e] of Object.entries(echelles)) parEchelle.set(e, [...(parEchelle.get(e) ?? []), champ]);
  for (const [e, liste] of parEchelle) notes.push(`Police réduite à ${Math.round(e * 100)} % de la charte pour que le texte tienne : ${liste.join(", ")}.`);
  for (const x of retraits) notes.push(`Dernier point retiré de ${x.liste} pour que la slide tienne : « ${x.texte} ».`);
  return { recit: r, debordements: d, ajustements, notes };
}
