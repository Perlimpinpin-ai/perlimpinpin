import { dateRetraitEnLettres, infoRetrait } from "@/lib/candidats-retires";

// Bandeau gris affiché sur la page d'un candidat retiré de la course et sur
// chacune de ses fiches archivées (src/lib/candidats-retires.js). Rien pour un
// candidat encore en lice.
export default function BandeauCandidatRetire({ nom, surFiche = false }) {
  const info = infoRetrait(nom);
  if (!info) return null;

  return (
    <div className="rounded-2xl border border-zinc-300 bg-zinc-100 px-5 py-4 text-sm leading-relaxed text-zinc-700">
      <p className="text-xs font-bold uppercase tracking-widest text-zinc-500">Archive</p>
      <p className="mt-1">
        {nom} a retiré sa candidature à l&rsquo;élection présidentielle le{" "}
        {dateRetraitEnLettres(nom)}
        {info.motif ? `, ${info.motif}` : ""}.{" "}
        {surFiche
          ? "Cette analyse est archivée : elle reste consultable, mais n’est plus mise à jour."
          : "Ses analyses sont archivées : elles restent consultables, mais ne sont plus mises à jour."}
      </p>
    </div>
  );
}
