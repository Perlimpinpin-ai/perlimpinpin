// Saisie de la barre d'analyse de PerlimpinpinGo, gardée le temps de se connecter.
// sessionStorage : reste dans l'onglet, n'est jamais envoyé au serveur, et disparaît
// à la fermeture. Lue une seule fois. Testé par scripts/live-brouillon.test.js.

const CLE = "live_brouillon";
const VALIDITE_MS = 60 * 60 * 1000; // au-delà d'une heure, on repart d'une barre vide
const DECLARATION_MAX = 20000;

const texte = (valeur, max) => (typeof valeur === "string" ? valeur.slice(0, max) : "");

function stockageParDefaut() {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null; // stockage bloqué par le navigateur
  }
}

export function enregistrerBrouillon(saisie, { stockage = stockageParDefaut(), maintenant = Date.now() } = {}) {
  try {
    stockage?.setItem(CLE, JSON.stringify({ ...saisie, date: maintenant }));
  } catch {
    // Stockage plein ou bloqué : la connexion reste possible, la saisie sera à refaire
  }
}

// La saisie mémorisée (puis effacée), ou null.
export function reprendreBrouillon({ stockage = stockageParDefaut(), maintenant = Date.now() } = {}) {
  try {
    const brut = stockage?.getItem(CLE);
    if (!brut) return null;
    stockage.removeItem(CLE);
    const lu = JSON.parse(brut);
    if (!Number.isFinite(lu?.date) || maintenant - lu.date > VALIDITE_MS) return null;
    return {
      declaration: texte(lu.declaration, DECLARATION_MAX),
      mode: lu.mode === "approfondie" ? "approfondie" : "rapide",
      candidatId: /^\d{1,9}$/.test(lu.candidatId) ? lu.candidatId : "",
      sourceUrl: texte(lu.sourceUrl, 2000),
      urlValue: texte(lu.urlValue, 2000),
    };
  } catch {
    return null;
  }
}
