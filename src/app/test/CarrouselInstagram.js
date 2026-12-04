import { slugCandidat } from "@/lib/carte";
import { cheminSlide, nomArchiveCarrousel } from "@/lib/carrousel";
import { ciblesRemarques, listeARelire, nomArchiveRecit } from "@/lib/carrousel-recit";
import { carrouselDe, recitDe } from "@/lib/carrousel-serveur";
import CarrouselPartage from "./CarrouselPartage";
import EncadreARelire from "./EncadreARelire";
import BarreRemarques from "./reseaux/BarreRemarques";
import BoutonGenererRecit from "./reseaux/BoutonGenererRecit";
import ListeARelireCarrousel from "./reseaux/ListeARelireCarrousel";
import ChoixPhotoCandidat from "./reseaux/ChoixPhotoCandidat";
import ChoixImageTheme from "./reseaux/ChoixImageTheme";
import { creditsPhoto } from "@/lib/photos-candidats";
import { COULEURS_CARROUSEL_CANDIDATS } from "@/lib/couleurs-carrousel";
import TweetLong from "./reseaux/TweetLong";
import BoutonGenererTweetLong from "./reseaux/BoutonGenererTweetLong";
import { tweetLongAffiche } from "@/lib/tweet-long";

// Sections Instagram et tweet long de la page de partage (/test/reseaux/[id]) :
//  - « Carrousel Instagram » : le carrousel 6 slides, assemblé par le code
//    sans IA (src/lib/carrousel.js), et à côté le « Carrousel détaillé
//    (8 slides) » (src/lib/carrousel-recit.js), écrit par Claude à la demande
//    (bouton « Générer le carrousel détaillé »), avec sa barre de remarques ;
//  - « Tweet long » : son propre prompt et son propre appel (bouton
//    « Générer le tweet long », src/lib/tweet-long.js), rangé dans
//    contenuComplet.reseaux_tweet_long. Un tweet long v1 ou l'ancien tweet
//    du carrousel détaillé restent affichés (« ancien format, à régénérer »).
// Images : route /api/carrousel/[id]. La légende et le tweet modifiés ne
// vivent que dans la page ; seuls les boutons écrivent en base
// (contenuComplet.reseaux_recit). `demo` : démonstration locale
// (/test/reseaux/demo, fichier local, modèle simulé).
// `photo` : numéro de la photo du candidat demandée (?photo=, pour essayer une
// photo sans l'écrire ; « Changer de photo » mémorise la sienne dans le carrousel) ;
// `image` : fichier de l'image de thème demandée (?image=, « Changer d'image »).
export default function CarrouselInstagram({ proposition, analyse, brouillon = false, numero = 4, demo = false, photo = null, image = null }) {
  const slug = slugCandidat(proposition.candidat);
  const idSlides = demo ? "demo" : proposition.id;
  const archive = { propositionId: proposition.id, candidatNom: proposition.candidat.nom, photoUrl: proposition.candidat.photoUrl };
  const vignettes = (slides, version, recit = false, precedent = false, numeroPhoto = null, fichierImage = null) =>
    slides.map((slide) => ({
      numero: slide.numero,
      total: slide.total,
      libelle: slide.libelle,
      fichier: slide.fichier,
      url: cheminSlide({ propositionId: idSlides, numero: slide.numero, version, brouillon: brouillon && !demo, recit, precedent, photo: numeroPhoto, image: fichierImage }),
    }));

  const six = carrouselDe(proposition, analyse);
  const recit = recitDe(proposition, analyse, { photo, image });
  const precedent = recit ? recitDe(proposition, analyse, { precedent: true, photo }) : null;
  const candidatsCouleurs = Object.entries(COULEURS_CARROUSEL_CANDIDATS).map(([nom, c]) => ({ nom, fond: c.fond }));
  const stocke = analyse.contenuComplet?.reseaux_recit;
  // Bouton « Programmer sur Instagram » (pas sur la démonstration locale).
  const instagram = demo ? null : { format: "une mesure", ficheId: proposition.id, reference: `fiche-${proposition.id}`, candidat: proposition.candidat.nom, titre: proposition.titre ?? `Fiche ${proposition.id}` };
  // Section 5 : le tweet long v2 en priorité, sinon un ancien (v1 ou carrousel détaillé).
  const tweetLong = tweetLongAffiche(analyse.contenuComplet, {
    propositionId: proposition.id,
    publie: analyse.statut === "publie",
    ancienTweet: recit?.tweet ?? "",
  });

  return (
    <>
      <section className="flex flex-col gap-4 border-t border-zinc-200 pt-8">
        <h3 className="text-base font-semibold text-zinc-900">
          {numero}. Carrousel Instagram <span className="font-normal text-zinc-500">(jour J, avec la carte)</span>
        </h3>
        <EncadreARelire avertissements={six.avertissements} />
        <CarrouselPartage
          vignettes={vignettes(six.slides, six.version)}
          legendeInitiale={six.legende}
          archive={nomArchiveCarrousel(archive)}
          prefixeFichier={`carrousel-${proposition.id}-${slug}`}
          instagram={instagram}
        />

        <div className="mt-4 flex flex-col gap-4 rounded-xl border border-zinc-200 bg-zinc-100/60 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h4 className="text-sm font-semibold text-zinc-900">Carrousel détaillé (8 slides)</h4>
              <p className="max-w-2xl text-xs text-zinc-600">
                Selon docs/prompt-carrousel.md : le constat puis la proposition, la note, court et long terme, ailleurs ou avant, notre avis. Écrit par
                Claude à la demande, en un seul appel (environ 0,05 $). La note, le verdict, la couleur, les crédits et la fin restent
                écrits par le code.
              </p>
            </div>
            <BoutonGenererRecit propositionId={demo ? "demo" : proposition.id} brouillon={brouillon} aDejaUnRecit={Boolean(recit)} demo={demo} />
          </div>
          {recit ? (
            <>
              {recit.slides.length ? (
                <ListeARelireCarrousel
                  candidatNom={proposition.candidat.nom}
                  couleur={recit.couleur}
                  couleurAttribuee={recit.couleurAttribuee}
                  candidats={candidatsCouleurs}
                  items={listeARelire({ controles: recit.controles, debordements: recit.debordements })}
                />
              ) : null}
              {recit.slides.length ? (
                <ChoixImageTheme fichiers={recit.illustrations} actuelle={recit.illustration?.fichier ?? null} credit={recit.illustration?.creditVisible ?? null} sujet={recit.imageSujet} motsCles={recit.imageMotsCles} />
              ) : null}
              <EncadreARelire avertissements={recit.avertissements} />
              <CarrouselPartage
                vignettes={vignettes(recit.slides, recit.version, true, false, recit.photo?.n ?? null, image && recit.illustration?.fichier === image ? image : null)}
                legendeInitiale={recit.legende}
                blocage={recit.blocageArchive}
                archive={nomArchiveRecit({ ...archive, theme: proposition.theme })}
                prefixeFichier={`carrousel-${slug}`}
                fichiersSupplementaires={[{ nom: "credits.txt", donnees: recit.credits }]}
                instagram={instagram}
              />
              {recit.slides.length ? (
                <ChoixPhotoCandidat
                  propositionId={demo ? "demo" : proposition.id}
                  brouillon={brouillon}
                  nombre={recit.photos.length}
                  actuelle={recit.photo?.n ?? null}
                  credit={creditsPhoto(recit.photo)?.court ?? null}
                />
              ) : null}
              <BarreRemarques
                propositionId={demo ? "demo" : proposition.id}
                brouillon={brouillon}
                cibles={ciblesRemarques(stocke)}
                vignettesPrecedentes={precedent?.slides.length ? vignettes(precedent.slides, precedent.version, true, true, precedent.photo?.n ?? null) : null}
                retours={stocke?.retours ?? []}
                demo={demo}
              />
            </>
          ) : (
            <p className="text-sm text-zinc-600">
              Pas encore de carrousel détaillé pour cette fiche. En ligne de commande :{" "}
              <code>
                node scripts/recit.js {proposition.id}
                {brouillon ? " --brouillon" : ""} --simulation
              </code>{" "}
              (coût estimé, sans appel).
            </p>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-4 border-t border-zinc-200 pt-8">
        <h3 className="text-base font-semibold text-zinc-900">
          {numero + 1}. Tweet long <span className="font-normal text-zinc-500">(jour J, image conseillée : la carte score)</span>
        </h3>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="max-w-2xl text-xs text-zinc-600">
            Selon data/prompt-tweet-long.md : Claude écrit le texte, de « 🔎 » jusqu’à la conclusion (pastilles 🟢 🔴 🟠 ⚪ par effet, @ du
            candidat), un appel dédié d’environ 0,03 $. La fin (🔗, lien, présentation de Perlimpinpin) reste écrite par le code ; le score est
            sur la carte score jointe en image.
          </p>
          <BoutonGenererTweetLong
            propositionId={demo ? "demo" : proposition.id}
            brouillon={brouillon}
            aDejaUnTweetLong={Boolean(tweetLong) && tweetLong.source !== "carrousel"}
            demo={demo}
          />
        </div>
        {tweetLong ? (
          <>
            <EncadreARelire avertissements={tweetLong.avertissements.map((message) => ({ cle: "tweet long", message }))} />
            {tweetLong.source === "carrousel" ? (
              <p className="text-xs font-semibold text-amber-800">Ancien format, à régénérer : tweet long généré avec le carrousel détaillé.</p>
            ) : tweetLong.source === "ancien-format" ? (
              <p className="text-xs font-semibold text-amber-800">Ancien format, à régénérer : tweet long v1 (ligne de score, ancienne signature).</p>
            ) : (
              <p className="text-xs text-zinc-500">
                {tweetLong.date ? `Généré le ${new Date(tweetLong.date).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" })}` : "Généré"}
                {typeof tweetLong.cout === "number" ? ` · coût ${tweetLong.cout.toLocaleString("fr-FR", { maximumFractionDigits: 4 })} $` : ""}
              </p>
            )}
            <TweetLong key={tweetLong.texte} texteInitial={tweetLong.texte} />
          </>
        ) : (
          <p className="text-sm text-zinc-600">Pas encore de tweet long pour cette fiche.</p>
        )}
      </section>
    </>
  );
}
