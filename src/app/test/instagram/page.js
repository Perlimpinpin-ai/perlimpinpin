/* eslint-disable @next/next/no-img-element -- vignettes JPEG déjà au format, servies par Vercel Blob. */
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { editionConfiguree, isEditor } from "@/lib/test-auth";
import { donneesPage } from "@/lib/instagram-page";
import { fichesServeur } from "@/lib/tweet-long-auto-serveur";
import EditorBar from "../EditorBar";
import { Apercu, BoutonsFile, FormulaireReglages, PublierMaintenant, Reessayer, RemettreDansLeStock } from "./Commandes";

// Toujours recalculée (file et quota du moment).
export const dynamic = "force-dynamic";
// « Publier le suivant maintenant » attend Instagram (jusqu'à 2 minutes).
export const maxDuration = 300;

// Page de travail, pas une page du site public.
export const metadata = {
  title: "Instagram — Perlimpinpin",
  robots: { index: false, follow: false },
};

// Publication automatique des carrousels Instagram : file d'attente (deux
// carrousels par jour par défaut, à 10:00 et 18:00 heure de Paris ; robot
// /api/cron/instagram), réglages, réserve, historique, quota et jeton. Réservée aux personnes déverrouillées sur /test (même code d'édition).

const FORMAT_COURT = { "une mesure": "Mesure", programme: "Programme", thématique: "Thématique" };
const PASTILLES = {
  publie: { texte: "Publié", classe: "bg-emerald-100 text-emerald-900" },
  simule: { texte: "Simulé", classe: "bg-amber-100 text-amber-900" },
  echec: { texte: "Échec", classe: "bg-red-100 text-red-800" },
  non_servi: { texte: "Non servi", classe: "bg-zinc-200 text-zinc-700" },
};
const pastille = (p) => PASTILLES[p.statut === "publie" && p.simulation ? "simule" : p.statut] ?? { texte: p.statut, classe: "" };
const dollars = (x) => `${(Number(x) || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const BANDEAUX_STOCK = {
  rouge: "border-red-500 bg-red-600 text-white",
  orange: "border-orange-400 bg-orange-100 text-orange-950",
};
const dateCourte = (d) => (d ? new Date(d).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "medium", timeStyle: "short" }) : "—");

export default async function InstagramPage({ searchParams }) {
  const { apercu = null } = (await searchParams) ?? {};
  const configuree = editionConfiguree();
  const editeur = configuree && (await isEditor());
  let d = null;
  let erreur = null;
  if (editeur) {
    try {
      d = await donneesPage({ prisma, fiches: fichesServeur });
    } catch (error) {
      console.error("[instagram] page :", error?.code ?? error?.message);
      erreur = error?.code === "P2021" ? "Les tables Instagram n’existent pas encore en base (migration à appliquer)." : "Base indisponible.";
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
          <h1 className="text-2xl font-bold tracking-tight">Instagram</h1>
          <p className="text-sm text-zinc-600">
            {d ? `${d.reserve.parJour} carrousel${d.reserve.parJour > 1 ? "s" : ""} par jour` : "Des carrousels"}, publiés par le robot aux créneaux réglés (heure de Paris), dans l’ordre de la file. On programme un
            carrousel depuis sa page de <Link href="/test/reseaux" className="underline underline-offset-2">/test/reseaux</Link>.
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
            {d.demo ? (
              <p className="rounded-xl border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900">Démonstration locale (INSTAGRAM_DEMO=1) : données en mémoire, rien n’est écrit en base.</p>
            ) : null}
            {d.simulation ? (
              <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                Mode test <code>INSTAGRAM_DRY_RUN=1</code> : le robot fait tout sauf <code>media_publish</code> ; rien ne paraît sur Instagram.
              </p>
            ) : null}
            {!d.production ? (
              <p className="rounded-xl border border-zinc-300 bg-white p-3 text-sm text-zinc-700">Environnement hors production : le robot ne publie rien ici.</p>
            ) : null}

            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold">File d’attente</h2>
                <PublierMaintenant desactive={!d.file.length} />
              </div>
              <p className="text-sm text-zinc-700">
                Réserve : <strong>{d.reserve.nombre} carrousel{d.reserve.nombre > 1 ? "s" : ""} en file</strong>
                {d.reserve.jours !== null ? `, soit ${String(d.reserve.jours).replace(".", ",")} jour${d.reserve.jours > 1 ? "s" : ""}` : ""} ({d.reserve.parJour} par jour, seuil d’alerte : {d.reglages.seuilAlerte}).
              </p>
              {d.file.length ? (
                <ol className="flex flex-col divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
                  {d.file.map((p, i) => (
                    <li key={p.id} id={p.id} className={`flex flex-wrap items-center gap-4 p-3 ${apercu === p.id ? "bg-amber-50" : ""}`}>
                      <span className="w-5 text-right text-sm font-semibold text-zinc-400">{i + 1}</span>
                      {p.slides[0] ? <img src={p.slides[0]} alt="" width={64} height={80} className="h-20 w-16 rounded-md border border-zinc-200 object-cover" /> : null}
                      <div className="flex min-w-48 flex-1 flex-col">
                        <span className="text-sm font-semibold">{p.candidat ?? "—"}</span>
                        <span className="text-sm text-zinc-700">{p.titre ?? p.reference}</span>
                        <span className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                          <span className={`rounded-full px-2 py-0.5 font-semibold ${p.origine === "auto" ? "bg-violet-100 text-violet-900" : "bg-zinc-100 text-zinc-700"}`}>{p.origine === "auto" ? "auto" : "manuel"}</span>
                          {FORMAT_COURT[p.format] ?? p.format} · {p.slides.length} slides
                          {p.origine === "auto" ? ` · ${p.nbGenerations ? `${p.nbGenerations} génération${p.nbGenerations > 1 ? "s" : ""}, ${dollars(p.cout)}` : "carrousel existant repris"}` : ""}
                        </span>
                      </div>
                      <span className="rounded-full bg-zinc-100 px-3 py-1 text-sm font-semibold text-zinc-800">{p.prevu ?? "—"}</span>
                      <Apercu slides={p.slides} ouvertAuDepart={apercu === p.id} />
                      <BoutonsFile id={p.id} premier={i === 0} dernier={i === d.file.length - 1} />
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-600">File vide.</p>
              )}
              <p className="text-xs text-zinc-500">
                Créneaux prévus{d.reglages.actif ? "" : " si la publication automatique est réactivée"} : {d.reglages.creneaux.join(" et ")} chaque jour (heure de Paris), dans l’ordre de la file. Un créneau manqué n’est pas rattrapé.
              </p>
            </section>

            <section className="grid gap-6 sm:grid-cols-2">
              <div className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-4 text-sm">
                <h2 className="text-lg font-semibold">Stock</h2>
                {d.stock ? (
                  <>
                    <p>
                      <strong>
                        {d.stock.nombre} fiche{d.stock.nombre > 1 ? "s" : ""}
                      </strong>
                      , soit environ {d.stock.jours} jour{d.stock.jours > 1 ? "s" : ""} à {d.stock.parJour} par jour.
                    </p>
                    <p className="text-xs text-zinc-500">Fiches publiées sur le site, jamais publiées sur Instagram, ni dans la file ni ignorées.</p>
                    {d.stock.niveau ? (
                      <p role="alert" className={`rounded-lg border-2 p-2 font-semibold ${BANDEAUX_STOCK[d.stock.niveau]}`}>
                        {d.stock.niveau === "rouge" ? "Stock presque vide (moins de 6 fiches) : publiez de nouvelles fiches sur le site." : "Stock sous 20 fiches : pensez à publier de nouvelles fiches."}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="text-zinc-500">Stock indisponible.</p>
                )}
                <p className="mt-2 border-t border-zinc-200 pt-2">
                  Générations aujourd’hui :{" "}
                  <strong className={d.generations.aujourdhui >= d.generations.max ? "text-red-700" : ""}>
                    {d.generations.aujourdhui} / {d.generations.max}
                  </strong>{" "}
                  · coût du jour : <strong>{dollars(d.generations.cout)}</strong>
                </p>
                <p>
                  Relances ciblées aujourd’hui :{" "}
                  <strong className={d.relances?.aujourdhui >= d.relances?.max ? "text-red-700" : ""}>
                    {d.relances?.aujourdhui ?? 0} / {d.relances?.max ?? 12}
                  </strong>
                </p>
                <p className="text-xs text-zinc-500">
                  Générations : carrousels générés en entier par Claude (fiche jointe) pour le remplissage automatique, jour de Paris ; au-delà du plafond, le robot attend le lendemain. Relances ciblées : seulement les textes trop longs renvoyés au modèle (2 au plus par carrousel), comptées à part ; au-delà, la police est réduite (90 % au plus) ou le dernier point d’une liste retiré.
                </p>
              </div>
              <div className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-4 text-sm">
                <h2 className="text-lg font-semibold">Fiches ignorées</h2>
                {d.ignorees.length ? (
                  <ul className="flex flex-col divide-y divide-zinc-200">
                    {d.ignorees.map((f) => (
                      <li key={f.ficheId} className="flex flex-wrap items-center gap-2 py-2">
                        <Link href={`/test/reseaux/${f.ficheId}`} className="font-semibold underline underline-offset-2">
                          {[f.candidat, f.titre].filter(Boolean).join(" · ") || `Fiche ${f.ficheId}`}
                        </Link>
                        <span className="text-xs text-zinc-500">{dateCourte(f.creeLe)}</span>
                        <span className="basis-full text-xs text-zinc-700">{f.raison}</span>
                        <RemettreDansLeStock ficheId={f.ficheId} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-zinc-500">Aucune : toutes les fiches publiées peuvent être tirées.</p>
                )}
              </div>
            </section>

            <section className="grid gap-6 sm:grid-cols-2">
              <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
                <h2 className="text-lg font-semibold">Réglages</h2>
                <FormulaireReglages reglages={d.reglages} />
              </div>
              <div className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-4 text-sm">
                <h2 className="text-lg font-semibold">Quota et jeton</h2>
                <p>
                  Quota (24 h glissantes) :{" "}
                  {d.quota?.erreur ? <span className="text-red-700">{d.quota.erreur}</span> : d.quota ? <strong>{d.quota.utilise} / {d.quota.total} publications</strong> : <span className="text-zinc-500">indisponible</span>}
                </p>
                <p>
                  Jeton :{" "}
                  {d.jeton.etat === "valide" ? (
                    <strong className="text-emerald-700">valide{d.jeton.username ? ` (@${d.jeton.username})` : ""}</strong>
                  ) : d.jeton.etat === "invalide" ? (
                    <strong className="text-red-700">invalide</strong>
                  ) : (
                    <span className="text-red-700">{d.jeton.etat === "absent" ? "absent" : "état inconnu"}</span>
                  )}
                </p>
                {d.jeton.detail ? <p className="text-xs text-zinc-500">{d.jeton.detail}</p> : null}
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold">Historique</h2>
              {d.historique.length ? (
                <ul className="flex flex-col divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
                  {d.historique.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${pastille(p).classe}`}>{pastille(p).texte}</span>
                      <span className="font-semibold">{p.creneauLibelle ?? dateCourte(p.publieLe ?? p.tenteLe)}</span>
                      {p.statut !== "non_servi" ? (
                        <>
                          <span>{p.candidat ?? "—"}</span>
                          <span className="text-zinc-700">{p.titre ?? p.reference}</span>
                        </>
                      ) : null}
                      {p.permalink ? (
                        <a href={p.permalink} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
                          Voir sur Instagram
                        </a>
                      ) : null}
                      {p.statut === "publie" && p.simulation ? <span className="text-xs text-zinc-500">tout sauf media_publish</span> : null}
                      {p.erreur ? <span className={`basis-full text-xs ${p.statut === "echec" ? "text-red-800" : "text-zinc-600"}`}>{p.erreur}</span> : null}
                      {p.peutReessayer ? <Reessayer id={p.id} /> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-600">Rien de publié pour l’instant.</p>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
