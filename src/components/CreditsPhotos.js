import Header from "@/components/Header";
import SectionHeading from "@/components/SectionHeading";

// Contenu de la page publique /credits-photos : pour chaque carrousel publié
// sur Instagram, la date, le titre de la fiche et le crédit complet de chaque
// image (src/lib/credits-photos.js, publicationsCredits). Séparé de la page
// pour être rendu sans base (tests, aperçus).

const LIEN = "text-blue-600 underline-offset-2 transition-colors hover:text-blue-800 hover:underline";
const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });

function Lien({ href, children }) {
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={LIEN}>
      {children}
    </a>
  ) : (
    children
  );
}

function CreditImage({ image }) {
  const auteur = image.auteur ?? image.credit ?? null;
  return (
    <li className="flex flex-col gap-0.5 text-sm leading-relaxed text-zinc-600">
      <span className="font-semibold text-zinc-800">{image.role}</span>
      <span>
        {auteur ? <>{auteur}</> : <span className="italic">Auteur non renseigné</span>}
        {image.licence ? (
          <>
            {" · "}
            <Lien href={image.lienLicence}>{image.licence}</Lien>
          </>
        ) : null}
        {image.source ? (
          <>
            {" · "}
            <Lien href={image.lien}>{image.source}</Lien>
          </>
        ) : image.lien ? (
          <>
            {" · "}
            <Lien href={image.lien}>source</Lien>
          </>
        ) : null}
      </span>
      {image.modification ? <span className="text-zinc-500">Modifiée : {image.modification}</span> : null}
    </li>
  );
}

export default function CreditsPhotos({ publications = [] }) {
  return (
    <div className="flex min-h-screen flex-col bg-page-gradient font-sans">
      <Header />
      <main className="w-full px-6 py-12 sm:px-8 sm:py-16">
        <article className="mx-auto w-full max-w-3xl">
          <div className="flex flex-col items-center text-center">
            <p className="text-sm font-semibold uppercase tracking-widest text-zinc-400">Perlimpinpin</p>
            <h1 className="mt-3 font-serif text-4xl font-bold leading-tight text-zinc-900 sm:text-5xl">Crédits photos</h1>
            <p className="mt-5 max-w-[60ch] text-base leading-relaxed text-zinc-600">
              Les images de nos carrousels Instagram, carrousel par carrousel : auteur, licence, source et retouches. Les
              photos sous licence Creative Commons sont utilisées dans le respect de leur licence.
            </p>
          </div>

          <hr className="mt-10 border-zinc-200" />

          {publications.length === 0 ? (
            <p className="mt-10 text-center text-base text-zinc-500">Aucun carrousel publié pour l’instant.</p>
          ) : (
            <ol className="mx-auto mt-2 mb-16 flex max-w-[68ch] flex-col">
              {publications.map((p) => (
                <li key={p.id} className="flex flex-col gap-3 border-b border-zinc-200 py-8 last:border-b-0">
                  <p className="font-mono text-xs uppercase tracking-widest text-zinc-400">
                    {p.date ? <time dateTime={p.date.toISOString()}>{DATE.format(p.date)}</time> : null}
                    {p.permalink ? (
                      <>
                        {" · "}
                        <Lien href={p.permalink}>voir sur Instagram</Lien>
                      </>
                    ) : null}
                  </p>
                  <SectionHeading>{p.titre}</SectionHeading>
                  {p.candidat && p.titre !== p.candidat ? <p className="-mt-1 text-sm text-zinc-500">{p.candidat}</p> : null}
                  {p.images.length ? (
                    <ul className="mt-1 flex flex-col gap-3">
                      {p.images.map((image, i) => (
                        <CreditImage key={i} image={image} />
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm italic text-zinc-500">Aucune photo créditée pour ce carrousel.</p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </article>
      </main>
    </div>
  );
}
