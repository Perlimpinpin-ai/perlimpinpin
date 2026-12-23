import { randomUUID } from "node:crypto";
import { adhesionValide, extraireAdherent } from "./helloasso-core.js";
import { COUTS, RECREDITS_SANS_MESURE_MAX, achatPaye, creditsAdhesion } from "./go-credits-core.js";

// Registre des crédits de PerlimpinpinGo (table CreditMouvement). ÉCRITURE PAR
// AJOUT SEULEMENT : le solde est la somme des lignes. La colonne `cle`, unique,
// garantit qu'un même paiement ou un même recrédit n'est jamais compté deux fois.
// La base et l'API HelloAsso sont passées en paramètre (scripts et tests).

const JOUR_MS = 24 * 60 * 60 * 1000;
// Une analyse dure 5 minutes au plus : au-delà, un débit sans résultat est orphelin
const ORPHELIN_MS = 15 * 60 * 1000;

export async function lireSolde(prisma, adherentId) {
  const { _sum } = await prisma.creditMouvement.aggregate({ where: { adherentId }, _sum: { delta: true } });
  return _sum.delta ?? 0;
}

export function lireMouvements(prisma, adherentId, nombre = 20) {
  return prisma.creditMouvement.findMany({
    where: { adherentId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: nombre,
    select: { id: true, delta: true, motif: true, createdAt: true },
  });
}

// Ajoute une ligne ; false si cette clé est déjà enregistrée.
async function ajouter(prisma, data) {
  const { count } = await prisma.creditMouvement.createMany({ data: [data], skipDuplicates: true });
  return count === 1;
}

// Réserve les crédits AVANT l'appel à l'IA. Renvoie { ref } ou null (solde
// insuffisant). La ligne de l'adhérent est verrouillée : deux analyses lancées
// au même instant ne peuvent pas dépenser le même crédit.
export async function debiterAnalyse(prisma, adherentId, mode) {
  const cout = COUTS[mode];
  if (!cout) throw new Error(`Mode sans tarif : ${mode}`);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Adherent" WHERE "id" = ${adherentId} FOR UPDATE`;
    if ((await lireSolde(tx, adherentId)) < cout) return null;
    const ref = randomUUID();
    await tx.creditMouvement.create({
      data: { adherentId, delta: -cout, motif: `analyse_${mode}`, cle: `analyse:${ref}` },
    });
    return { ref };
  });
}

// Rend les crédits d'une analyse. Ne lève jamais (l'échec est rattrapé par
// recrediterOrphelins). Renvoie true si les crédits ont été rendus.
export async function recrediterAnalyse(prisma, ref, { motif = "recredit_echec", maintenant = Date.now() } = {}) {
  try {
    const debit = await prisma.creditMouvement.findUnique({ where: { cle: `analyse:${ref}` } });
    if (!debit) return false;
    if (motif === "recredit_sans_mesure") {
      const recents = await prisma.creditMouvement.count({
        where: { adherentId: debit.adherentId, motif, createdAt: { gte: new Date(maintenant - JOUR_MS) } },
      });
      if (recents >= RECREDITS_SANS_MESURE_MAX) {
        // Ligne à zéro : le débit est « soldé », le rattrapage ne le rendra pas
        await ajouter(prisma, { adherentId: debit.adherentId, delta: 0, motif, cle: `recredit:${ref}` });
        return false;
      }
    }
    return await ajouter(prisma, { adherentId: debit.adherentId, delta: -debit.delta, motif, cle: `recredit:${ref}` });
  } catch (error) {
    console.error("[credits] recrédit impossible :", error?.code ?? error?.message);
    return false;
  }
}

// Débits sans analyse enregistrée ni recrédit (serveur coupé en cours de route,
// analyse non enregistrée) : crédits rendus. Passage quotidien, sur 7 jours.
export async function recrediterOrphelins(prisma, { maintenant = Date.now() } = {}) {
  const debits = await prisma.creditMouvement.findMany({
    where: {
      motif: { in: Object.keys(COUTS).map((mode) => `analyse_${mode}`) },
      createdAt: { gte: new Date(maintenant - 7 * JOUR_MS), lt: new Date(maintenant - ORPHELIN_MS) },
    },
    select: { cle: true },
  });
  const refs = debits.map((d) => d.cle.slice("analyse:".length));
  if (refs.length === 0) return 0;
  const [analyses, recredits] = await Promise.all([
    prisma.liveAnalyse.findMany({ where: { creditRef: { in: refs } }, select: { creditRef: true } }),
    prisma.creditMouvement.findMany({ where: { cle: { in: refs.map((r) => `recredit:${r}`) } }, select: { cle: true } }),
  ]);
  const soldes = new Set([...analyses.map((a) => a.creditRef), ...recredits.map((r) => r.cle.slice("recredit:".length))]);
  let rendus = 0;
  for (const ref of refs) if (!soldes.has(ref) && (await recrediterAnalyse(prisma, ref))) rendus += 1;
  return rendus;
}

// Crédits d'une adhésion HelloAsso (commande relue via l'API). Vaut aussi pour
// un renouvellement ou un compte créé avant les crédits. Renvoie les crédits
// ajoutés (0 si déjà comptés). `simulation` : rien n'est écrit.
export async function crediterAdhesion(prisma, order, config, { simulation = false } = {}) {
  const verdict = adhesionValide(order, {
    organisation: config.organisation,
    formulaires: config.formulaires,
    accepterPreprod: config.sandbox,
  });
  if (!verdict.valide) return 0;
  const lignes = creditsAdhesion(order, config);
  if (lignes.length === 0) return 0;

  const email = extraireAdherent(order)?.email;
  const adherent =
    (email && (await prisma.adherent.findUnique({ where: { email }, select: { id: true } }))) ||
    (await prisma.adherent.findUnique({ where: { helloassoOrderId: order.id }, select: { id: true } }));
  if (!adherent && !simulation) return 0;

  if (simulation) {
    const vues = await prisma.creditMouvement.findMany({ where: { cle: { in: lignes.map((l) => l.cle) } }, select: { cle: true } });
    const deja = new Set(vues.map((v) => v.cle));
    return lignes.filter((l) => !deja.has(l.cle)).reduce((somme, l) => somme + l.delta, 0);
  }
  let total = 0;
  for (const ligne of lignes) {
    if (await ajouter(prisma, { ...ligne, adherentId: adherent.id, motif: "adhesion" })) total += ligne.delta;
  }
  return total;
}

// Vérifie un achat auprès de HelloAsso et le crédite s'il est payé. `lireIntention`
// : getCheckoutIntent (helloasso.js). Renvoie "credite" | "deja" | "attente".
export async function traiterAchat(prisma, achat, config, lireIntention) {
  const cle = `achat:${achat.checkoutIntentId}`;
  if (await prisma.creditMouvement.findUnique({ where: { cle }, select: { id: true } })) return "deja";
  const intention = await lireIntention(config, achat.checkoutIntentId);
  if (!achatPaye(intention, achat, config)) return "attente";
  const nouveau = await ajouter(prisma, { adherentId: achat.adherentId, delta: achat.credits, motif: "achat", cle });
  if (nouveau) console.log(`[credits] achat ${achat.id} : ${achat.credits} crédit(s) ajouté(s)`);
  return nouveau ? "credite" : "deja";
}

// Achats récents pas encore crédités (d'un adhérent, ou de tous) : revérifiés un
// par un. Une panne sur l'un n'empêche pas les suivants.
export async function traiterAchatsRecents(prisma, config, lireIntention, { adherentId, depuisMs = JOUR_MS, max = 200, maintenant = Date.now() } = {}) {
  const achats = await prisma.achatCredits.findMany({
    where: { ...(adherentId ? { adherentId } : { adherentId: { not: null } }), createdAt: { gte: new Date(maintenant - depuisMs) } },
    orderBy: { createdAt: "desc" },
    take: max,
  });
  const bilan = { credite: 0, deja: 0, attente: 0, erreur: 0 };
  for (const achat of achats) {
    try {
      bilan[await traiterAchat(prisma, achat, config, lireIntention)] += 1;
    } catch (error) {
      bilan.erreur += 1;
      console.error(`[credits] vérification de l'achat ${achat.id} impossible : ${error?.message}`);
    }
  }
  return bilan;
}
