import Header from "@/components/Header";
import MonoTag from "@/components/MonoTag";
import CandidatsGrille from "@/components/CandidatsGrille";
import EncartDon from "@/components/EncartDon";
import CandidatCard from "@/components/CandidatCard";
import { dateRetraitEnLettres, estRetire } from "@/lib/candidats-retires";
import { getScoresCandidats } from "@/lib/queries";
import {
  AVERTISSEMENT_REMUNERATIONS,
  DATE_VERIFICATION_CONDAMNATIONS,
  DATE_VERIFICATION_REMUNERATIONS,
  getAllParcours,
} from "@/lib/parcours";
import { lireTextes } from "@/lib/textes-site-serveur";

// ISR : servie depuis le cache du CDN, recalculée au plus tard une fois par jour.
// Rafraîchie aussitôt après chaque publication (src/lib/rafraichir-public.js).
export const revalidate = 86400;

export const metadata = {
  title: "Les candidats | Perlimpinpin",
  description:
    "Le niveau moyen de solidité des propositions de chaque candidat à la présidentielle 2027, selon la méthode Perlimpinpin.",
};

// « 2026-10-07 » → « 7 octobre 2026 » (UTC : pas de décalage d'un jour).
function dateEnToutesLettres(date) {
  return new Date(date).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default async function CandidatsPage() {
  // Un candidat par entrée de data/candidats-parcours.json, rattaché à la base
  // par son nom complet. Recherche et tri : dans le navigateur
  // (CandidatsGrille), sur ces données, sans nouvelle requête.
  const [scores, t] = await Promise.all([getScoresCandidats(), lireTextes("candidats")]);
  const toutes = getAllParcours().map((parcours) => ({
    parcours,
    nomComplet: `${parcours.prenom} ${parcours.nom}`,
    score: scores.get(`${parcours.prenom} ${parcours.nom}`) ?? null,
  }));
  // Candidats retirés de la course (src/lib/candidats-retires.js) : hors de la
  // grille principale, dans la section « Archives » en bas de page.
  const cartes = toutes.filter((c) => !estRetire(c.nomComplet));
  const archives = toutes.filter((c) => estRetire(c.nomComplet));

  return (
    <div className="flex min-h-screen flex-col bg-page-gradient font-sans">
      <Header />

      <main className="w-full px-6 py-12 sm:px-8 sm:py-16">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
          {/* Titre à gauche, encart de don à droite (alignés en haut) ;
              sous md (768px), l'encart passe sous le titre en pleine
              largeur. */}
          <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div>
              <MonoTag>{t["entete.surtitre"]}</MonoTag>
              {/* text-3xl/sm:text-4xl (30-36px) mesuré trop petit sur la
                  maquette 456 : le "L" de "Les candidats" y fait ~41px de
                  capitale pour un rendu ~1604px de large, soit un corps
                  ~57px — plus petit que les gros titres héros (accueil, À
                  propos, Thèmes) mais tout de même nettement au-dessus de
                  sm:text-4xl. Paragraphe aussi élargi (text-sm → text-base),
                  la maquette le montre à la même taille que le corps de texte
                  courant du site, pas en petit texte secondaire. */}
              <h1 className="mt-2 text-[clamp(1.875rem,1.2rem+2.6vw,3.75rem)] font-extrabold tracking-tight text-zinc-900">
                {t["entete.titre"]}
              </h1>
              <p className="mt-2 max-w-xl text-base text-zinc-500">
                {t["entete.introduction"]}
              </p>
            </div>

            <EncartDon emplacement="candidats" />
          </div>

          <CandidatsGrille cartes={cartes} />

          {archives.length ? (
            <section className="flex flex-col gap-4 border-t border-zinc-200 pt-8">
              <div>
                <h2 className="text-lg font-bold text-zinc-900">Archives : candidatures retirées</h2>
                <p className="mt-1 max-w-xl text-sm text-zinc-500">
                  Ces personnalités ne sont plus candidates. Leurs analyses restent consultables
                  mais ne sont plus mises à jour.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-6 opacity-75 grayscale md:grid-cols-2 lg:grid-cols-3">
                {archives.map(({ parcours, nomComplet, score }) => (
                  <div key={parcours.slug} className="flex flex-col gap-2">
                    <CandidatCard parcours={parcours} score={score} />
                    <p className="text-xs text-zinc-500">
                      Candidature retirée le {dateRetraitEnLettres(nomComplet)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <p className="border-t border-zinc-200 pt-6 text-xs leading-relaxed text-zinc-400">
            {t["notes.score"]}
          </p>

          <p className="-mt-6 text-xs leading-relaxed text-zinc-400">
            {AVERTISSEMENT_REMUNERATIONS} Dernière vérification :{" "}
            {dateEnToutesLettres(DATE_VERIFICATION_REMUNERATIONS)}.
          </p>

          <p className="-mt-6 text-xs leading-relaxed text-zinc-400">
            {t["notes.condamnations"]} Dernière vérification :{" "}
            {dateEnToutesLettres(DATE_VERIFICATION_CONDAMNATIONS)}.
          </p>
        </div>
      </main>
    </div>
  );
}
