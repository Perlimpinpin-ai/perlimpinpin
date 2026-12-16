import Header from "@/components/Header";
import DOSSIER from "../../../../data/hors-series/mots-pour-convaincre.json" with { type: "json" };
import { inter, variablesCharte } from "../mouvement-social/charte";
import { Etiquette, OMBRE_CARTE, TitreNumerote, TuileChiffre } from "../mouvement-social/elements";
import { morceauxCitation, nomCourt, numero, preparer, remplir } from "./calculs";
import Grille from "./Grille";

// Dossier « Les mots pour convaincre » (rhétorique, avec Chiasma),
// /dossiers/mots-pour-convaincre. Page de travail : hors registre
// (src/lib/hors-series.js), donc absente de /dossiers, du carrousel et du
// sitemap, et non indexée. Accessible par son adresse seulement.
// Tout le texte vient de data/hors-series/mots-pour-convaincre.json ; les
// comptes (pistes par famille, hors grille, candidats par procédé) sont
// calculés par ./calculs.js. Aucune lecture en base : page statique.

export const metadata = {
  title: "Les mots pour convaincre | Perlimpinpin",
  description: "Comment les candidats vendent leurs mesures : 12 phrases lues à l'aide d'une grille de procédés rhétoriques.",
  robots: { index: false, follow: false },
};

const SECTION = "w-full scroll-mt-20 px-6 pb-16 sm:px-8 sm:pb-20";
const CONTENEUR = "mx-auto w-full max-w-[1280px]";
const ancreMesure = (m) => `#mesure-${m.photo}`;

function Citation({ texte, grande = false }) {
  return (
    <blockquote
      className={`rounded-r-xl border-l-[3px] border-(--ms-jaune) bg-(--ms-gris50) px-4 py-3 text-(--ms-noir) ${grande ? "text-xl font-semibold leading-snug sm:text-[22px]" : "text-[15.5px] leading-normal"}`}
    >
      {morceauxCitation(texte).map((m, i) =>
        m.surligne ? (
          <mark
            key={i}
            className="bg-transparent bg-[linear-gradient(transparent_58%,#fde68a_58%)] px-px text-inherit underline decoration-(--ms-jauneFonce) decoration-2 underline-offset-[3px]"
          >
            {m.texte}
          </mark>
        ) : (
          <span key={i}>{m.texte}</span>
        ),
      )}
    </blockquote>
  );
}

function PastillePiste({ piste, parNum }) {
  if (piste.calme)
    return <span className="rounded-full bg-(--ms-vertPale) px-2.5 py-1 text-[13px] font-semibold text-(--ms-vert)">{piste.libelle}</span>;
  if (Number.isInteger(piste.procede)) {
    const p = parNum.get(piste.procede);
    return (
      <a href={`#procede-${p.num}`} className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-1 text-[13px] font-semibold text-(--ms-gris900) hover:bg-(--ms-jaune)">
        <span className="font-mono text-[11px] font-medium text-(--ms-gris600)">{numero(p.num)}</span>
        {p.nom}
      </a>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-(--ms-gris400) px-2.5 py-1 text-[13px] font-semibold text-(--ms-gris900)">
      {piste.libelle}
      <span className="font-mono text-[10px] font-medium uppercase tracking-wide text-(--ms-gris600)">hors grille</span>
    </span>
  );
}

function Photo({ mesure }) {
  return (
    <img
      src={`/photos/vignettes/${mesure.photo}.webp`}
      alt=""
      className="h-[62px] w-[52px] flex-none rounded-[10px] border border-(--ms-gris200) bg-zinc-100 object-cover"
    />
  );
}

export default function DossierMotsPourConvaincrePage() {
  const { titre, titreSurligne, bandeauRelecture, etiquette, chapo, boutons, charte, plan, fondForme, grille, mesures, exemple, methode, partenaire } =
    DOSSIER;
  const { parNum, candidatsParProcede, valeurs } = preparer(DOSSIER);
  const parCandidat = new Map(mesures.items.map((m) => [m.candidat, m]));

  const procedes = grille.procedes.map((p) => ({
    ...p,
    candidats: (candidatsParProcede.get(p.num) ?? []).map((c) => ({ nom: nomCourt(c), ancre: ancreMesure(parCandidat.get(c)) })),
  }));
  const mesureExemple = parCandidat.get(exemple.candidat);
  const position = titre.indexOf(titreSurligne);

  return (
    <div className="flex min-h-screen flex-col bg-(--ms-gris50) font-sans" style={variablesCharte(charte?.couleurs)}>
      <Header />

      <main className={`${inter.variable} flex w-full flex-col font-(family-name:--font-inter) text-(--ms-gris900)`}>
        {bandeauRelecture ? (
          <div className="w-full bg-(--ms-noir) px-6 py-2.5 text-center font-mono text-xs font-semibold text-(--ms-jaune) sm:px-8">
            {bandeauRelecture}
          </div>
        ) : null}

        {/* En-tête */}
        <section className="w-full px-6 pb-12 pt-12 sm:px-8 sm:pb-14 sm:pt-20">
          <div className={`${CONTENEUR} grid grid-cols-1 items-center gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:gap-14`}>
            <div className="flex flex-col gap-6">
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-full bg-(--ms-jaune) px-3 py-1.5 font-mono text-xs font-bold uppercase tracking-[0.1em] text-(--ms-noir)">
                  Dossier spécial
                </span>
                <Etiquette>{etiquette}</Etiquette>
              </div>
              <h1 className="text-4xl font-black leading-[1.02] tracking-[-0.04em] text-(--ms-noir) sm:text-5xl xl:text-6xl">
                {position === -1 ? (
                  titre
                ) : (
                  <>
                    <span className="bg-[linear-gradient(transparent_55%,var(--ms-jaune)_55%)] box-decoration-clone px-0.5">{titreSurligne}</span>
                    <span className="text-(--ms-gris400)">{titre.slice(position + titreSurligne.length)}</span>
                  </>
                )}
              </h1>
              <p className="max-w-2xl text-lg leading-relaxed text-(--ms-gris600) sm:text-xl">{remplir(chapo, valeurs)}</p>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <a
                  href={partenaire.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-3 rounded-2xl border border-(--ms-gris200) bg-white px-4 py-2.5 hover:border-(--ms-gris400)"
                >
                  <span className="text-sm font-medium text-(--ms-gris600)">{partenaire.libelle}</span>
                  {/* Logo hébergé par Chiasma ; à remplacer par une copie dans public/ dès qu'on a le fichier. */}
                  <img src={partenaire.logo} alt={partenaire.nom} className="h-8 w-auto" />
                </a>
                <span className="text-sm text-(--ms-gris600)">
                  {valeurs.mesures} mesures · {valeurs.procedes} procédés · pas de note
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-3">
                {boutons.map((bouton, i) => (
                  <a
                    key={bouton.ancre}
                    href={bouton.ancre}
                    className={
                      i === 0
                        ? "inline-flex min-h-12 items-center gap-3 rounded-full bg-(--ms-noir) px-6 py-3 text-base font-semibold text-white hover:bg-(--ms-gris900)"
                        : "inline-flex min-h-12 items-center rounded-full border-2 border-(--ms-noir) bg-white px-6 py-3 text-base font-semibold text-(--ms-noir) hover:bg-(--ms-gris50)"
                    }
                  >
                    {bouton.label}
                    {i === 0 ? <span aria-hidden="true" className="text-(--ms-jaune)">→</span> : null}
                  </a>
                ))}
              </div>
            </div>
            {/* Emplacement de l'illustration, en attendant la photo validée par l'équipe. */}
            <div className={`grid aspect-[4/3] place-items-center rounded-2xl border border-(--ms-gris200) bg-[repeating-linear-gradient(135deg,#fafafa_0_14px,#f4f4f5_14px_28px)] p-6 text-center text-sm text-(--ms-gris400) ${OMBRE_CARTE}`}>
              <div>
                <p className="mb-2 text-4xl font-black tracking-[-0.03em] text-(--ms-noir)">
                  « <span className="bg-[linear-gradient(transparent_62%,var(--ms-jaune)_62%)]">4 min</span> de plus par jour »
                </p>
                Emplacement de l&apos;illustration du dossier (format 4:3)
              </div>
            </div>
          </div>
        </section>

        {/* Plan */}
        <section className={SECTION}>
          <div className={`${CONTENEUR} flex flex-col gap-5 rounded-3xl bg-(--ms-grisPlan) p-6 sm:p-10`}>
            <p className="font-mono text-sm font-bold uppercase tracking-[0.1em] text-(--ms-noir)">{plan.titre}</p>
            <ol className="flex flex-col">
              {plan.items.map((item) => (
                <li key={item.ancre} className="border-b border-(--ms-gris400)/40 pb-2">
                  <a href={item.ancre} className="group flex items-center gap-3.5 pb-1 pt-3">
                    <span className="inline-flex h-8 min-w-8 flex-none items-center justify-center rounded-md bg-(--ms-jaune) px-1 font-mono text-sm font-bold text-(--ms-noir) group-hover:bg-(--ms-noir) group-hover:text-(--ms-jaune)">
                      {item.num}
                    </span>
                    <span className="text-base font-bold leading-snug text-(--ms-noir) group-hover:underline sm:text-lg">{item.titre}</span>
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 1. Le fond et la forme */}
        <section id="fond-forme" className={SECTION}>
          <div className={`${CONTENEUR} flex flex-col gap-6`}>
            <TitreNumerote num={fondForme.num}>{fondForme.titre}</TitreNumerote>
            <p className="max-w-3xl text-lg leading-relaxed text-zinc-700">{fondForme.intro}</p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {fondForme.cartes.map((c) => (
                <div
                  key={c.titre}
                  className={`rounded-2xl border bg-white p-6 ${c.miseEnAvant ? "border-(--ms-noir) shadow-[inset_0_3px_0_var(--ms-jaune)]" : "border-(--ms-gris200)"}`}
                >
                  <Etiquette>{c.etiquette}</Etiquette>
                  <h3 className="mb-1.5 mt-2 text-xl font-extrabold text-(--ms-noir)">{c.titre}</h3>
                  <p className="text-(--ms-gris600)">{c.texte}</p>
                </div>
              ))}
            </div>
            <h3 className="pt-4 text-2xl font-extrabold tracking-[-0.02em] text-(--ms-noir)">{fondForme.criteres.titre}</h3>
            <p className="-mt-3 text-(--ms-gris600)">{fondForme.criteres.intro}</p>
            <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {fondForme.criteres.items.map((c, i) => (
                <li key={c.titre} className="rounded-2xl border border-(--ms-gris200) bg-white p-5">
                  <span className="font-mono text-xs text-(--ms-gris400)">{numero(i + 1)}</span>
                  <h4 className="mb-1 mt-1.5 font-bold text-(--ms-noir)">{c.titre}</h4>
                  <p className="text-sm text-(--ms-gris600)">{c.texte}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 2. La grille */}
        <section id="grille" className={SECTION}>
          <div className={`${CONTENEUR} flex flex-col gap-5`}>
            <TitreNumerote num={grille.num}>{grille.titre}</TitreNumerote>
            <p className="max-w-3xl text-lg leading-relaxed text-zinc-700">{grille.intro}</p>
            <Grille familles={grille.familles} procedes={procedes} />
            <p className="max-w-4xl rounded-2xl border border-(--ms-jauneFonce)/50 bg-(--ms-jaunePale) px-5 py-4 text-[15px] leading-relaxed text-(--ms-gris900)">
              {grille.encadre}
            </p>
          </div>
        </section>

        {/* 3. Les mesures */}
        <section id="mesures" className={SECTION}>
          <div className={`${CONTENEUR} flex flex-col gap-6`}>
            <TitreNumerote num={mesures.num}>{mesures.titre}</TitreNumerote>
            <p className="max-w-3xl text-lg leading-relaxed text-zinc-700">{mesures.intro}</p>

            <div className="flex flex-col gap-5 rounded-3xl border border-(--ms-gris200) bg-white p-6 sm:p-8">
              <Etiquette>{mesures.synthese.etiquette}</Etiquette>
              <h3 className="-mt-2 text-2xl font-extrabold tracking-[-0.02em] text-(--ms-noir)">{mesures.synthese.titre}</h3>
              <div className="flex max-w-4xl flex-col gap-3 text-base leading-relaxed text-(--ms-gris900)">
                {mesures.synthese.paragraphes.map((p) => (
                  <p key={p.gras}>
                    <b className="text-(--ms-noir)">{p.gras}</b> {remplir(p.texte, valeurs)}
                  </p>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {mesures.synthese.tuiles.map((t) => (
                  <TuileChiffre key={t.legende} item={{ valeur: remplir(t.valeur, valeurs), legende: remplir(t.legende, valeurs) }} />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {mesures.items.map((m) => (
                <article key={m.candidat} id={`mesure-${m.photo}`} className="flex scroll-mt-24 flex-col gap-3 rounded-2xl border border-(--ms-gris200) bg-white p-5 hover:border-(--ms-gris400)">
                  <div className="flex items-center gap-3.5">
                    <Photo mesure={m} />
                    <div>
                      <p className="text-[17px] font-semibold leading-tight text-(--ms-noir)">{m.candidat}</p>
                      <p className="text-sm text-(--ms-gris600)">{m.parti}</p>
                    </div>
                    <span className="ml-auto self-start whitespace-nowrap font-mono text-[11px] uppercase tracking-wide text-(--ms-gris400)">{m.theme}</span>
                  </div>
                  <h3 className="text-xl font-extrabold leading-tight tracking-[-0.01em] text-(--ms-noir)">{m.titre}</h3>
                  {m.contexte ? <p className="text-sm leading-normal text-(--ms-gris600)">{m.contexte}</p> : null}
                  <Citation texte={m.citation} />
                  <p className="text-[13px] text-(--ms-gris600)">
                    {m.source}
                    {m.veille ? ` · veille ${m.veille}` : m.noteVeille ? ` · ${m.noteVeille}` : ""}
                  </p>
                  {m.alerte ? <p className="text-[13px] font-medium text-(--ms-rose)">⚠ {m.alerte}</p> : null}
                  <ul className="mt-auto flex flex-col gap-3 border-t border-(--ms-gris200) pt-3">
                    {m.pistes.map((piste) => (
                      <li key={piste.texte} className="flex flex-col items-start gap-1.5 text-sm leading-normal text-(--ms-gris900)">
                        <PastillePiste piste={piste} parNum={parNum} />
                        <span>{piste.texte}</span>
                      </li>
                    ))}
                  </ul>
                  {m.ficheExemple ? (
                    <a href="#exemple" className="border-t border-(--ms-gris200) pt-3 text-sm font-semibold text-(--ms-noir) underline decoration-(--ms-jaune) decoration-2 underline-offset-4">
                      Voir l&apos;exemple de fiche <span aria-hidden="true">↓</span>
                    </a>
                  ) : null}
                </article>
              ))}
            </div>
            <p className="max-w-4xl rounded-2xl border border-(--ms-gris200) bg-white px-5 py-4 text-[15px] text-(--ms-gris900)">{mesures.encadre}</p>
          </div>
        </section>

        {/* 4. Exemple de fiche */}
        <section id="exemple" className={SECTION}>
          <div className={`${CONTENEUR} flex flex-col gap-5`}>
            <TitreNumerote num={exemple.num}>{exemple.titre}</TitreNumerote>
            <p className="max-w-3xl text-lg leading-relaxed text-zinc-700">{exemple.intro}</p>
            <article className={`overflow-hidden rounded-3xl border border-(--ms-gris200) bg-white ${OMBRE_CARTE}`}>
              <div className="border-b border-(--ms-gris200) px-6 py-6 sm:px-8">
                <div className="flex items-center gap-3.5">
                  <Photo mesure={mesureExemple} />
                  <div>
                    <p className="text-[17px] font-semibold text-(--ms-noir)">{mesureExemple.candidat}</p>
                    <p className="text-sm text-(--ms-gris600)">{mesureExemple.parti}</p>
                  </div>
                </div>
                <h3 className="mt-4 text-2xl font-extrabold leading-tight tracking-[-0.025em] text-(--ms-noir) sm:text-3xl">{exemple.titreFiche}</h3>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr]">
                <div className="flex flex-col gap-7 border-b border-(--ms-gris200) p-6 sm:p-8 lg:border-b-0 lg:border-r">
                  <div className="flex flex-col gap-2">
                    <Libelle>La phrase analysée</Libelle>
                    <p className="text-sm text-(--ms-gris600)">{mesureExemple.contexte}</p>
                    <Citation texte={mesureExemple.citation} grande />
                    <p className="text-[13px] text-(--ms-gris600)">{mesureExemple.source}</p>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    <Libelle>Les procédés repérés</Libelle>
                    {exemple.procedes.map((ep) => {
                      const p = parNum.get(ep.procede);
                      return (
                        <div key={p.num} className="rounded-2xl border border-(--ms-gris200) p-4">
                          <div className="flex items-center gap-2 font-bold text-(--ms-noir)">
                            <span className="font-mono text-xs font-medium text-(--ms-gris400)">{numero(p.num)}</span>
                            {p.nom}
                            <span className="ml-auto rounded-full bg-(--ms-jaunePale) px-2.5 py-0.5 text-xs font-semibold text-(--ms-gris900)">{ep.niveau}</span>
                          </div>
                          <p className="mt-1.5 text-[15px] text-(--ms-gris900)">{ep.texte}</p>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex flex-col gap-2">
                    <Libelle>Ce qui est exact</Libelle>
                    <p className="rounded-2xl border border-green-200 bg-(--ms-vertPale) px-4 py-3.5 text-[15px] text-green-900">{exemple.exact}</p>
                  </div>
                </div>
                <div className="flex flex-col gap-7 bg-(--ms-gris50) p-6 sm:p-8">
                  <div className="flex flex-col gap-2">
                    <Libelle>La même idée, dite simplement</Libelle>
                    <p className="rounded-2xl border border-(--ms-noir) bg-white p-4 text-lg font-semibold leading-snug text-(--ms-noir)">{exemple.neutre}</p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Libelle>Ce que la formule ne dit pas</Libelle>
                    <ul className="list-disc pl-5 text-[15px] text-(--ms-gris900)">
                      {exemple.ombre.map((o) => (
                        <li key={o} className="mb-1.5">{o}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Libelle>Le fond de la mesure</Libelle>
                    <p className="text-[15px] text-(--ms-gris600)">{exemple.fond}</p>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>

        {/* 5. Méthode */}
        <section id="methode" className={SECTION}>
          <div className={`${CONTENEUR} flex flex-col gap-6`}>
            <TitreNumerote num={methode.num}>{methode.titre}</TitreNumerote>
            <div className="grid grid-cols-1 gap-6 rounded-3xl border border-(--ms-gris200) bg-white p-6 sm:grid-cols-2 sm:p-8 lg:grid-cols-3">
              {methode.gardeFous.map((g, i) => (
                <div key={g.titre}>
                  <span className={`font-mono text-xs font-semibold ${g.type === "non" ? "text-(--ms-rose)" : "text-(--ms-vert)"}`}>
                    {g.type === "non" ? "✕" : "✓"} {numero(i + 1)}
                  </span>
                  <h3 className="mb-1 mt-1.5 font-bold text-(--ms-noir)">{g.titre}</h3>
                  <p className="text-[15px] text-(--ms-gris600)">{g.texte}</p>
                </div>
              ))}
            </div>
            <h3 className="pt-2 text-2xl font-extrabold tracking-[-0.02em] text-(--ms-noir)">Qui fait quoi</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {methode.roles.map((r) => (
                <div key={r.qui} className="rounded-2xl border border-(--ms-gris200) bg-white p-6">
                  <Etiquette>{r.qui}</Etiquette>
                  <h4 className="mb-2 mt-1.5 text-xl font-extrabold text-(--ms-noir)">{r.titre}</h4>
                  <ul className="list-disc pl-5 text-[15px] text-(--ms-gris900)">
                    {r.items.map((it) => (
                      <li key={it} className="mb-1">{it}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

function Libelle({ children }) {
  return <span className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-(--ms-gris600)">{children}</span>;
}
