import { estRetire } from "@/lib/candidats-retires";

// Petite étiquette « Candidature retirée » posée sur les cartes (candidat ou
// fiche) d'un candidat qui n'est plus en lice (src/lib/candidats-retires.js).
export default function MentionRetrait({ nom, className = "" }) {
  if (!estRetire(nom)) return null;
  return (
    <span
      className={`inline-block rounded-full bg-zinc-200 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-600 ${className}`}
    >
      Candidature retirée
    </span>
  );
}

// Classes qui grisent une carte de candidat retiré ; vide sinon.
export const classeRetrait = (nom) => (estRetire(nom) ? " grayscale opacity-70" : "");
