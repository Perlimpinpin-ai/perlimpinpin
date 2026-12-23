// Crédits de PerlimpinpinGo : tarifs et règles, sans Next ni base (testé par
// scripts/go-credits.test.js). Les réglages à changer sont tous ici.

// 1 crédit = 1 €, pour un achat comme pour une adhésion.
export const CENTIMES_PAR_CREDIT = 100;
// Coût d'une analyse, en crédits
export const COUTS = { rapide: 1, approfondie: 3 };
export const ACHAT_MIN = 1;
export const ACHAT_MAX = 100;
export const ACHATS_PROPOSES = [5, 10, 20];
// Chat inclus dans l'analyse, plafonné pour un adhérent (équipe : MAX_EXCHANGES)
export const QUESTIONS_MAX_ADHERENT = 10;
// Texte sans aucune mesure analysable : recrédité, mais pas plus de 3 fois par
// jour (chaque essai nous coûte un appel à l'IA).
export const RECREDITS_SANS_MESURE_MAX = 3;

export const MOTIFS = {
  adhesion: "Adhésion au Club",
  achat: "Achat de crédits",
  analyse_rapide: "Analyse rapide",
  analyse_approfondie: "Analyse approfondie",
  recredit_echec: "Recrédit : analyse non aboutie",
  recredit_sans_mesure: "Recrédit : aucune mesure à analyser",
  ajustement: "Ajustement par l'équipe",
};

// Nombre de crédits demandé (formulaire) → entier valable, ou null.
export function quantiteValide(valeur) {
  const texte = typeof valeur === "number" ? String(valeur) : typeof valeur === "string" ? valeur.trim() : "";
  if (!/^\d{1,3}$/.test(texte)) return null;
  const n = Number(texte);
  return n >= ACHAT_MIN && n <= ACHAT_MAX ? n : null;
}

// Adresse des conditions générales de vente. Tant qu'elle n'est pas réglée
// (variable GO_CGV_URL), l'achat reste fermé : pas de vente sans CGV.
export function urlCgv(env = process.env) {
  const brute = env.GO_CGV_URL?.trim();
  if (!brute) return null;
  try {
    const url = new URL(brute);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

const PAYE = new Set(["Authorized"]);
const ANNULE = new Set(["Refunded", "Refunding", "Canceled", "Contested", "Deleted"]);
const paye = (etat, sandbox) => PAYE.has(etat) || (sandbox && etat === "AuthorizedPreprod");
const memeTexte = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

// Crédits donnés par une adhésion relue via l'API : une ligne par paiement
// encaissé (une adhésion mensuelle en a plusieurs), part « adhésion » seulement
// (un don ajouté au même paiement ne donne pas de crédits). La validité de la
// commande est vérifiée avant, par adhesionValide (helloasso-core.js).
export function creditsAdhesion(order, { sandbox = false } = {}) {
  const adhesions = new Set((order?.items ?? []).filter((a) => a?.type === "Membership").map((a) => a.id));
  return (order?.payments ?? [])
    .filter((p) => Number.isSafeInteger(p?.id) && paye(p.state, sandbox))
    .map((p) => {
      const parts = Array.isArray(p.items) ? p.items : [];
      const centimes =
        parts.length > 0
          ? parts.filter((part) => adhesions.has(part?.id)).reduce((somme, part) => somme + (Number(part.shareAmount) || 0), 0)
          : Number(p.amount) || 0;
      return { cle: `adhesion:${p.id}`, delta: Math.floor(centimes / CENTIMES_PAR_CREDIT) };
    })
    .filter((ligne) => ligne.delta > 0);
}

// L'achat est-il réellement payé ? `intention` : relue via l'API HelloAsso
// (jamais le contenu d'une notification ni l'adresse de retour).
export function achatPaye(intention, achat, { organisation, sandbox = false }) {
  const order = intention?.order;
  if (!order || intention.id !== achat.checkoutIntentId) return false;
  if (!memeTexte(order.organizationSlug, organisation)) return false;
  const paiements = Array.isArray(order.payments) ? order.payments : [];
  if (paiements.some((p) => ANNULE.has(p?.state))) return false;
  const total = paiements.filter((p) => paye(p?.state, sandbox)).reduce((somme, p) => somme + (Number(p.amount) || 0), 0);
  return total >= achat.montantCentimes;
}

// Numéro de l'intention de paiement annoncé par une notification « Order » d'un
// paiement Checkout, ou null. Simple indice : tout est relu via l'API ensuite.
export function intentionAnnoncee(corps) {
  const commande = corps?.eventType === "Order" ? corps.data : corps?.eventType === "Payment" ? corps.data?.order : null;
  if (commande?.formType !== "Checkout") return null;
  const id = commande.checkoutIntentId ?? corps.data?.checkoutIntentId;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
