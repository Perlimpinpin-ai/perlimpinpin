/* eslint-disable @next/next/no-img-element -- cartes PNG servies par /api/carte (déjà au format). */
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { editionConfiguree, isEditor } from "@/lib/test-auth";
import { donneesPage } from "@/lib/tweet-long-auto-page";
import { fichesServeur } from "@/lib/tweet-long-auto-serveur";
import EditorBar from "../EditorBar";
import { BoutonsFile, CarteARelire, FormulaireReglages, PreparerMaintenant, PublierMaintenant, RemettreDansLeStock, ToutValider } from "./Commandes";

// Toujours recalculée (file et état Buffer du moment).
export const dynamic = "force-dynamic";
// « Préparer » attend Claude, « Publier le suivant » attend Buffer.
export const maxDuration = 300;

// Page de travail, pas une page du site public.
export const metadata = {
  title: "Publications X — Perlimpinpin",
  robots: { index: false, follow: false },
};

// Publications X automatiques sur @PerlimpinpinAI, en quatre formats (tweet
// long, carte + fil, chiffre, tient / tient pas) : propositions du robot à
// relire, file validée (quatre posts par jour par défaut, 08:30, 12:30, 18:00
// et 21:00 heure de Paris), réglages, état Buffer et historique. Réservée aux
// personnes déverrouillées sur /test (même code d'édition).
// ?format=<format> filtre l'historique ; ?buffer=1 vérifie la connexion Buffer
// (2 requêtes comptées dans les limites de l'API : plus à chaque affichage).

const FORMATS = [
  ["tweet_long", "Tweet long"],
  ["carte", "Carte"],
  ["chiffre", "Chiffre"],
  ["tient", "Tient / tient pas"],
  ["court", "Court"],
];

// Étiquette de format : jaune (couleur d'accent de la charte) pour tous, le
// libellé fait la différence.
// Tweets courts : bordure noire, pour les repérer d'un coup d'œil dans la file mêlée.
function Etiquette({ libelle }) {
  const court = String(libelle ?? "").startsWith("Court");
  return <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold text-zinc-900 ${court ? "border-zinc-900 bg-white" : "border-yellow-400 bg-yellow-100"}`}>{libelle}</span>;
}

function Apercu({ image, petit = false }) {
  const taille = petit ? "h-16 w-16" : "h-48 w-48";
  if (!image) return <span className={`flex ${taille} shrink-0 items-center justify-center rounded-md border border-dashed border-zinc-300 bg-zinc-50 text-center text-xs text-zinc-500`}>sans image</span>;
  return (
    <span className="flex flex-col gap-1">
      <img src={image.url} alt={`Image prévue : ${image.nom}`} width={petit ? 64 : 192} height={petit ? 64 : 192} className={`${taille} shrink-0 rounded-md border border-zinc-200 object-cover`} />
      {petit ? null : <span className="text-xs text-zinc-500">Image prévue : {image.nom}</span>}
    </span>
  );
}

const PASTILLES = {
  publie: { texte: "Publié", classe: "bg-emerald-100 text-emerald-900" },
  simule: { texte: "Simulé", classe: "bg-yellow-100 text-yellow-900" },
  echec: { texte: "Échec", classe: "bg-red-100 text-red-800" },
  non_servi: { texte: "Non servi", classe: "bg-zinc-200 text-zinc-700" },
};
const dateCourte = (d) => (d ? new Date(d).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "medium", timeStyle: "short" }) : "—");
const nombreFr = (n) => n.toLocaleString("fr-FR");

export default async function TweetsPage({ searchParams }) {
  const configuree = editionConfiguree();
  const editeur = configuree && (await isEditor());
  const { format: filtreFormat, buffer } = (await searchParams) ?? {};
  let d = null;
  let erreur = null;
  if (editeur) {
    try {
      d = await donneesPage({ prisma, fiches: fichesServeur, filtreFormat: typeof filtreFormat === "string" ? filtreFormat : null, verifierBuffer: buffer === "1" });
    } catch (error) {
      console.error("[tweet-long] page :", error?.code ?? error?.message);
      erreur = error?.code === "P2021" || error?.code === "P2022" ? "Les tables ou colonnes des publications X n’existent pas encore en base (migration à appliquer)." : "Base indisponible.";
    }
  }

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-8 text-zinc-900 sm:px-8">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <Link href="/test/reseaux" className="font-semibold underline underline-offset-2 hover:opacity-70">
            ← Réseaux sociaux
          </Link>
          {configuree ? <EditorBar editeur={editeur} /> : null}
        </div>

        <header className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Publications X</h1>
          <p className="text-sm text-zinc-600">
            Le robot propose des posts en quatre formats (tweet long, carte avec son fil de 4 tweets, chiffre, tient / tient pas) et des tweets courts (3 par jour, sur leurs propres créneaux) à partir des fiches publiées ; rien ne part sur @PerlimpinpinAI sans votre validation. Les posts validés sont publiés par Buffer aux créneaux réglés (heure de Paris), dans l’ordre de chaque file, jamais deux fois de suite sur le même candidat, tous formats confondus.
          </p>
        </header>

        {!editeur ? (
          <p className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            {configuree ? "Page réservée aux personnes déverrouillées : saisissez le code d’édition ci-dessus." : "Le mode édition n’est pas configuré sur ce site."}
          </p>
        ) : erreur ? (
          <p className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">{erreur}</p>
        ) : (
          <>
            {d.alertes.length ? (
              <div role="alert" className="rounded-xl border-2 border-red-500 bg-red-600 p-4 text-sm font-semibold text-white">
                {d.alertes.map((a) => (
                  <p key={a}>{a}</p>
                ))}
              </div>
            ) : null}
            {d.demo ? <p className="rounded-xl border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900">Démonstration locale (TWEET_LONG_DEMO=1) : données en mémoire, rien n’est écrit en base.</p> : null}
            {d.simulation ? (
              <p className="rounded-xl border border-yellow-300 bg-yellow-50 p-3 text-sm text-yellow-900">
                Mode test <code>TWEET_LONG_DRY_RUN=1</code> : le robot fait tout sauf l’appel de publication à Buffer ; rien ne paraît sur X.
              </p>
            ) : null}
            {!d.production ? <p className="rounded-xl border border-zinc-300 bg-white p-3 text-sm text-zinc-700">Environnement hors production : les robots ne génèrent et ne publient rien ici.</p> : null}

            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold">À relire ({d.aRelire.length})</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <PreparerMaintenant />
                  <ToutValider desactive={!d.aRelire.length} />
                </div>
              </div>
              <p className="text-xs text-zinc-500">
                Générations aujourd’hui : {d.generations.aujourdhui} / {d.generations.plafond}.
              </p>
              {d.aRelire.length ? (
                <ul className="flex flex-col gap-4">
                  {d.aRelire.map((t) => (
                    <li key={t.id} className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 sm:flex-row">
                      <div className="flex shrink-0 flex-col gap-2 sm:w-48">
                        <Etiquette libelle={t.libelleFormat} />
                        {t.format === "court" ? null : <Apercu image={t.image} />}
                        <span className="text-sm font-semibold">{t.candidat ?? "—"}</span>
                        <span className="text-sm text-zinc-700">{t.titre ?? `Fiche ${t.ficheId}`}</span>
                        {t.format === "court" ? (
                          <span className="text-xs text-zinc-500">
                            Sans image · {t.nbGenerations} génération{t.nbGenerations > 1 ? "s" : ""} · {Number(t.cout ?? 0).toFixed(3).replace(".", ",")} $
                          </span>
                        ) : t.format === "tweet_long" ? (
                          <>
                            <span className="text-xs text-zinc-500">
                              {nombreFr(t.caracteres)} caractères (corps : {nombreFr(t.caracteresCorps)})
                            </span>
                            <span className="text-xs text-zinc-500">
                              {t.nbGenerations} génération{t.nbGenerations > 1 ? "s" : ""} · {Number(t.cout ?? 0).toFixed(3).replace(".", ",")} $
                            </span>
                          </>
                        ) : (
                          <span className="text-xs text-zinc-500">
                            {t.format === "carte" ? "Fil de 4 tweets" : `${nombreFr(t.caracteres)} / 280 caractères`} · repris de la fiche, sans appel à Claude
                          </span>
                        )}
                        <Link href={`/test/reseaux/${t.ficheId}`} className="text-xs underline underline-offset-2">
                          Fiche dans /test/reseaux
                        </Link>
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-3">
                        {t.avertissements.length ? (
                          <ul className="flex flex-col gap-1 rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-xs text-yellow-900">
                            {t.avertissements.map((a, i) => (
                              <li key={i} className={a.niveau === "refus" ? "font-bold text-red-800" : a.niveau === "important" ? "font-bold" : ""}>
                                {a.niveau === "refus" ? "Refus : " : a.niveau === "important" ? "⚠ " : ""}
                                {a.texte}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <CarteARelire tweet={t} lienEnReponse={d.reglages.lienEnReponseCourt} />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-600">Rien à relire pour l’instant.</p>
              )}
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold">File validée</h2>
                <PublierMaintenant desactive={!d.file.length} />
              </div>
              <p className="text-sm text-zinc-700">
                Réserve : <strong>{d.reserve.nombre} post{d.reserve.nombre > 1 ? "s" : ""} validé{d.reserve.nombre > 1 ? "s" : ""}</strong>
                {d.reserve.jours !== null ? `, soit ${String(d.reserve.jours).replace(".", ",")} jour${d.reserve.jours > 1 ? "s" : ""}` : ""} ({d.reserve.parJour} par jour, seuil d’alerte : {d.reglages.seuilAlerte}) pour les quatre formats ;{" "}
                <strong>
                  {d.reserveCourt.nombre} tweet{d.reserveCourt.nombre > 1 ? "s" : ""} court{d.reserveCourt.nombre > 1 ? "s" : ""} validé{d.reserveCourt.nombre > 1 ? "s" : ""}
                </strong>
                {d.reserveCourt.jours !== null ? `, soit ${String(d.reserveCourt.jours).replace(".", ",")} jour${d.reserveCourt.jours > 1 ? "s" : ""} (${d.reserveCourt.parJour} par jour, seuil d’alerte : ${d.reglages.seuilAlerteCourt})` : " (aucun créneau court réglé)"}.
              </p>
              <ul className="flex flex-wrap gap-2 text-xs">
                {FORMATS.map(([f, libelle]) => (
                  <li key={f} className="rounded-full border border-zinc-200 bg-white px-3 py-1">
                    <strong>{libelle}</strong> : {d.reserve.repartition[f]} validé{d.reserve.repartition[f] > 1 ? "s" : ""} · stock {d.stock[f]} fiche{d.stock[f] > 1 ? "s" : ""}
                  </li>
                ))}
              </ul>
              {d.file.length ? (
                <ol className="flex flex-col divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
                  {d.file.map((t, i) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-4 p-3">
                      <span className="w-5 text-right text-sm font-semibold text-zinc-400">{i + 1}</span>
                      {t.format === "court" ? <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border border-zinc-900 bg-white text-center text-xs font-semibold text-zinc-900">court</span> : <Apercu image={t.image} petit />}
                      <div className="flex min-w-48 flex-1 flex-col gap-0.5">
                        <span className="flex flex-wrap items-center gap-2">
                          <Etiquette libelle={t.libelleFormat} />
                          <span className="text-sm font-semibold">{t.candidat ?? "—"}</span>
                        </span>
                        <span className="text-sm text-zinc-700">{t.titre ?? `Fiche ${t.ficheId}`}</span>
                        <span className="text-xs text-zinc-500">{t.extrait}</span>
                      </div>
                      <span className="flex flex-col items-end gap-1">
                        <span className="rounded-full bg-zinc-100 px-3 py-1 text-sm font-semibold text-zinc-800">{t.prevu ?? "—"}</span>
                        {t.passeraApres ? <span className="rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-semibold text-zinc-900">passera après {t.passeraApres}</span> : null}
                        {t.avertissementRegles ? <span className="max-w-64 text-right text-xs text-red-700">{t.avertissementRegles}</span> : null}
                      </span>
                      <BoutonsFile id={t.id} premier={t.premierDeSaFile} dernier={t.dernierDeSaFile} />
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-600">File validée vide.</p>
              )}
              <p className="text-xs text-zinc-500">
                Créneaux prévus{d.reglages.actif ? "" : " si la publication automatique est réactivée"} : {d.reglages.creneaux.join(", ")} pour les quatre formats{d.reglages.creneauxCourts.length ? `, ${d.reglages.creneauxCourts.join(", ")} pour les tweets courts` : ""}, chaque jour (heure de Paris). La liste est rangée dans l’ordre des créneaux ; chaque file part dans son ordre (↑ ↓ déplacent un post dans sa propre file), sauf si le post suivant est sur le même candidat que la publication précédente (tous formats) ou sur une fiche publiée sur X il y a moins de {d.reglages.joursEntreFiche} jour{d.reglages.joursEntreFiche > 1 ? "s" : ""} : il passe alors après le premier post de sa file qui respecte ces règles. Un créneau manqué n’est pas rattrapé.
              </p>
            </section>

            <section className="grid gap-6 sm:grid-cols-2">
              <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
                <h2 className="text-lg font-semibold">Réglages</h2>
                <FormulaireReglages reglages={d.reglages} />
              </div>
              <div className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-4 text-sm">
                <h2 className="text-lg font-semibold">État Buffer</h2>
                <p>
                  Buffer :{" "}
                  {d.etatX.etat === "connecte" ? <strong className="text-emerald-700">connecté</strong> : d.etatX.etat === "absent" ? <strong className="text-zinc-700">non configuré</strong> : d.etatX.etat === "non_verifie" ? <strong className="text-zinc-700">non vérifié</strong> : <strong className="text-red-700">problème</strong>}
                </p>
                {d.etatX.detail ? <p className="text-xs text-zinc-500">{d.etatX.detail}</p> : null}
                <Link href="/test/tweets?buffer=1" className="self-start rounded-full border border-zinc-300 px-3 py-1 text-xs font-semibold hover:bg-zinc-100">
                  Vérifier la connexion Buffer
                </Link>
                <p className="text-xs text-zinc-500">Lecture légère (liste des canaux), sans afficher la clé. Faite seulement à la demande : chaque vérification compte 2 requêtes dans la limite de Buffer (1 000 par mois en plan gratuit).</p>
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold">Historique</h2>
                <nav aria-label="Filtrer l’historique par format" className="flex flex-wrap gap-1.5 text-xs">
                  {[[null, "Tous"], ...FORMATS].map(([f, libelle]) => (
                    <Link
                      key={libelle}
                      href={f ? `/test/tweets?format=${f}` : "/test/tweets"}
                      aria-current={d.filtreFormat === f ? "page" : undefined}
                      className={`rounded-full border px-2.5 py-1 font-semibold ${d.filtreFormat === f ? "border-yellow-400 bg-yellow-100 text-zinc-900" : "border-zinc-300 text-zinc-700 hover:bg-zinc-100"}`}
                    >
                      {libelle}
                    </Link>
                  ))}
                </nav>
              </div>
              {d.historique.length ? (
                <ul className="flex flex-col divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
                  {d.historique.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${PASTILLES[t.statut]?.classe ?? ""}`}>{PASTILLES[t.statut]?.texte ?? t.statut}</span>
                      <span className="font-semibold">{t.creneauLibelle ?? dateCourte(t.publieLe ?? t.tenteLe)}</span>
                      {t.statut !== "non_servi" ? (
                        <>
                          <Etiquette libelle={t.libelleFormat} />
                          <span>{t.candidat ?? "—"}</span>
                          <span className="text-zinc-700">{t.titre ?? `Fiche ${t.ficheId}`}</span>
                        </>
                      ) : null}
                      {t.lienX ? (
                        <a href={t.lienX} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
                          {t.format === "carte" || (t.format === "court" && Array.isArray(t.tweetsFil) && t.tweetsFil.length) ? "Voir le fil sur X" : "Voir sur X"}
                        </a>
                      ) : null}
                      {t.statut === "simule" ? <span className="text-xs text-zinc-500">simulé, sans Buffer</span> : null}
                      {t.avertissement ? (
                        <details className="group text-xs">
                          <summary title={t.avertissement} className="w-fit cursor-pointer list-none rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900 hover:bg-amber-200 [&::-webkit-details-marker]:hidden">
                            ⚠ Avertissement
                          </summary>
                          <span className="mt-1 block max-w-prose text-amber-900">{t.avertissement}</span>
                        </details>
                      ) : null}
                      {t.extrait && t.statut !== "non_servi" ? <span className="basis-full text-xs text-zinc-500">{t.extrait}</span> : null}
                      {t.erreur ? <span className={`basis-full text-xs ${t.statut === "echec" ? "text-red-800" : "text-zinc-600"}`}>{t.erreur}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-600">{d.filtreFormat ? "Rien de publié dans ce format pour l’instant." : "Rien de publié pour l’instant."}</p>
              )}

              <h3 className="text-base font-semibold">Fiches ignorées ({d.ignorees.length})</h3>
              {d.ignorees.length ? (
                <ul className="flex flex-col divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
                  {d.ignorees.map((f) => (
                    <li key={f.ficheId} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                      <span className="font-semibold">{f.candidat ?? "—"}</span>
                      <span className="text-zinc-700">{f.titre ?? `Fiche ${f.ficheId}`}</span>
                      <span className="text-xs text-zinc-500">{dateCourte(f.creeLe)}</span>
                      <RemettreDansLeStock ficheId={f.ficheId} />
                      <span className="basis-full text-xs text-zinc-600">{f.raison}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-600">Aucune fiche ignorée.</p>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
