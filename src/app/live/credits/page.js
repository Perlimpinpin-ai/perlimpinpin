import Link from "next/link";
import { redirect } from "next/navigation";
import Header from "@/components/Header";
import { getGoUser } from "@/lib/go-auth";
import { lireMouvements, lireSolde, traiterAchatsRecents } from "@/lib/go-credits";
import { COUTS, MOTIFS, urlCgv } from "@/lib/go-credits-core";
import { getCheckoutIntent } from "@/lib/helloasso";
import { lireConfigHelloasso } from "@/lib/helloasso-core";
import { loginUrl } from "@/lib/live-redirect";
import { prisma } from "@/lib/prisma";
import AchatForm from "./AchatForm";

export const metadata = {
  title: "Mes crédits — PerlimpinpinGo",
  robots: { index: false, follow: false },
};

const dateCourte = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });

// Message au retour de HelloAsso. L'adresse ne prouve rien : le paiement est relu
// auprès de HelloAsso avant d'ajouter les crédits.
async function verifierRetour(adherentId) {
  const config = lireConfigHelloasso();
  if (!config) return "attente";
  const bilan = await traiterAchatsRecents(prisma, config, getCheckoutIntent, { adherentId, depuisMs: 2 * 60 * 60 * 1000, max: 3 });
  if (bilan.credite > 0) return "ok";
  // Déjà crédité par la notification HelloAsso, arrivée avant la personne
  return bilan.deja > 0 && bilan.attente === 0 && bilan.erreur === 0 ? "ok" : "attente";
}

const MESSAGES = {
  ok: "Merci ! Votre paiement est confirmé et vos crédits sont disponibles.",
  attente: "Votre paiement n'est pas encore confirmé par HelloAsso. Rechargez cette page dans une minute.",
  erreur: "Le paiement n'a pas abouti. Aucun crédit n'a été ajouté.",
};

export default async function CreditsPage({ searchParams }) {
  const user = await getGoUser();
  if (!user) redirect(loginUrl("/live/credits"));
  if (user.type !== "adherent") redirect("/live"); // équipe : analyses illimitées

  const { paiement } = await searchParams;
  let retour = null;
  if (paiement === "erreur") retour = "erreur";
  else if (paiement === "retour") retour = await verifierRetour(user.id);

  const [solde, mouvements] = await Promise.all([lireSolde(prisma, user.id), lireMouvements(prisma, user.id)]);
  const cgv = urlCgv();

  return (
    <div className="bg-go flex min-h-screen flex-col font-sans">
      <Header />
      <main className="mx-auto w-full max-w-2xl flex-1 px-5 pb-16 pt-12 sm:px-8">
        <Link href="/live" className="text-sm text-zinc-500 hover:text-zinc-900 hover:underline">
          ← Retour à l&apos;analyse
        </Link>
        <h1 className="mt-4 font-sans text-4xl font-extrabold tracking-[-0.035em] text-zinc-900">Mes crédits</h1>

        {retour && (
          <p role="status" className={`mt-5 rounded-xl px-4 py-3 text-sm ${retour === "ok" ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
            {MESSAGES[retour]}
          </p>
        )}

        <p className="mt-6 text-zinc-600">
          <span className="mr-2 text-5xl font-extrabold tabular-nums tracking-tight text-zinc-900">{solde}</span>
          crédit{Math.abs(solde) > 1 ? "s" : ""} disponible{Math.abs(solde) > 1 ? "s" : ""}
        </p>
        <p className="mt-2 text-sm text-zinc-500">
          Analyse rapide : {COUTS.rapide} crédit. Analyse approfondie : {COUTS.approfondie} crédits. Les crédits
          n&apos;expirent pas, et ils vous sont rendus si une analyse n&apos;aboutit pas.
        </p>

        <section className="mt-8 rounded-2xl border border-zinc-200 bg-white p-6">
          <h2 className="mb-4 text-lg font-bold text-zinc-900">Acheter des crédits (1 crédit = 1 €)</h2>
          {cgv ? <AchatForm urlCgv={cgv} /> : <p className="text-sm text-zinc-600">L&apos;achat de crédits ouvre bientôt.</p>}
        </section>

        <section className="mt-8">
          <h2 className="text-lg font-bold text-zinc-900">Derniers mouvements</h2>
          {mouvements.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-500">Aucun mouvement pour le moment.</p>
          ) : (
            <ul className="mt-3 divide-y divide-zinc-200 border-y border-zinc-200 text-sm">
              {mouvements.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-4 py-2.5">
                  <span className="min-w-0 text-zinc-800">
                    {MOTIFS[m.motif] ?? m.motif}
                    <span className="block text-xs text-zinc-500">{dateCourte.format(m.createdAt)}</span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-zinc-900">{m.delta > 0 ? `+${m.delta}` : m.delta}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
