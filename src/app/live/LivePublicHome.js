import Link from "next/link";
import Header from "@/components/Header";
import { COUTS } from "@/lib/go-credits-core";
import LiveAnalyzer from "./LiveAnalyzer";

// Accueil public de PerlimpinpinGo (/live sans session) : la barre d'analyse,
// utilisable tout de suite. La connexion est demandée au clic sur « Analyser les
// faits » (voir LiveAnalyzer). N'affiche aucune analyse enregistrée.
export default function LivePublicHome({ candidats }) {
  return (
    <div className="bg-go flex min-h-screen flex-col font-sans">
      <Header />
      <main className="mx-auto w-full max-w-[1250px] flex-1 px-5 pb-16 pt-12 sm:px-8 sm:pt-16">
        <h1 className="font-sans text-5xl font-extrabold leading-[0.98] tracking-[-0.045em] text-zinc-900 sm:text-6xl lg:text-[76px]">
          Analysez, vérifiez,
          <br />
          <span className="text-blue-500">questionnez.</span>
        </h1>
        <p className="mt-3 text-xl text-zinc-500 sm:text-2xl">Les faits, rien que les faits.</p>

        <div className="mt-8">
          <LiveAnalyzer candidats={candidats} connecte={false} />
        </div>

        <p className="mt-8 text-center text-sm text-zinc-700">
          Réservé aux membres du Club. Analyse rapide : {COUTS.rapide} crédit, approfondie : {COUTS.approfondie} crédits.
          1 crédit = 1 €, et votre adhésion vous en donne autant que son montant en euros.
        </p>
        <p className="mt-2 text-center text-sm text-zinc-500">
          La connexion vous sera demandée au moment de lancer l&apos;analyse.{" "}
          <Link
            href="/live/login"
            className="font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-4 hover:decoration-zinc-900"
          >
            Se connecter
          </Link>
          {" · "}Pas encore membre ?{" "}
          <Link
            href="/nous-rejoindre"
            className="font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-4 hover:decoration-zinc-900"
          >
            Rejoindre le Club
          </Link>
        </p>
      </main>
    </div>
  );
}
