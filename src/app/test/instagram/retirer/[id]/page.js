/* eslint-disable @next/next/no-img-element -- vignettes JPEG déjà au format, servies par Vercel Blob. */
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { editionConfiguree, isEditor } from "@/lib/test-auth";
import { baseInstagram } from "@/lib/instagram-page";
import EditorBar from "../../../EditorBar";
import BoutonRetirer from "./BoutonRetirer";

// « Retirer de la file » : lien de l'e-mail de 20h (carrousels du lendemain).
// Une page et un bouton, jamais un retrait à l'ouverture du lien (un
// antivirus de messagerie qui ouvre les liens ne doit rien retirer). Réservée
// au mode édition, revérifié par l'action (retirerParVeto) ; sous /test pour
// que le cookie d'édition (path: "/test") soit envoyé.

export const dynamic = "force-dynamic";
export const metadata = { title: "Retirer de la file — Instagram", robots: { index: false, follow: false } };

export default async function RetirerPage({ params }) {
  const { id } = await params;
  const configuree = editionConfiguree();
  const editeur = configuree && (await isEditor());
  const publication = editeur ? await baseInstagram(prisma).instagramPublication.findUnique({ where: { id: String(id) } }).catch(() => null) : null;

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-8 text-zinc-900 sm:px-8">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <Link href="/test/instagram" className="font-semibold underline underline-offset-2 hover:opacity-70">
            ← Instagram
          </Link>
          {configuree ? <EditorBar editeur={editeur} /> : null}
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Retirer de la file</h1>
        {!editeur ? (
          <p className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            {configuree ? "Mode édition requis : saisissez le code d’édition ci-dessus, puis retirez le carrousel." : "Le mode édition n’est pas configuré sur ce site."}
          </p>
        ) : !publication ? (
          <p className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-700">Carrousel introuvable.</p>
        ) : (
          <section className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-4">
            <div className="flex items-start gap-4">
              {publication.slides[0] ? <img src={publication.slides[0]} alt="" width={108} height={135} className="h-[135px] w-[108px] rounded-md border border-zinc-200 object-cover" /> : null}
              <div className="flex flex-col gap-1 text-sm">
                <span className="font-semibold">{publication.candidat ?? "—"}</span>
                <span>{publication.titre ?? publication.reference}</span>
                <span className="text-xs text-zinc-500">{publication.origine === "auto" ? "Ajouté par le robot" : "Programmé à la main"}</span>
              </div>
            </div>
            {publication.statut === "en_attente" ? (
              <BoutonRetirer id={publication.id} avecFiche={Number.isInteger(publication.ficheId)} />
            ) : (
              <p className="text-sm text-zinc-700">Ce carrousel n’est plus dans la file d’attente ({publication.statut === "retire" ? "déjà retiré" : publication.statut === "publie" ? "déjà publié" : publication.statut}).</p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
