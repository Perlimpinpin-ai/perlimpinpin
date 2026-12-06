"use client";

// Encadré de confirmation dans la page (pas de window.confirm), même style que
// la confirmation de « Lancer » : fond jaune pâle, Confirmer / Annuler.
export default function Confirmation({ titre, children, libelleConfirmer, libelleEnCours, enCours, onConfirmer, onAnnuler, label }) {
  return (
    <div className="w-full max-w-xl rounded-xl border border-yellow-200 bg-yellow-50/60 p-4 text-sm text-zinc-800" role="group" aria-label={label ?? titre}>
      <p className="font-semibold text-zinc-900">{titre}</p>
      {children ? <div className="mt-1">{children}</div> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={enCours}
          onClick={onConfirmer}
          className="rounded-full bg-yellow-300 px-4 py-1.5 text-sm font-semibold text-zinc-900 transition-colors hover:bg-yellow-400 disabled:cursor-wait disabled:opacity-60"
        >
          {enCours ? libelleEnCours : libelleConfirmer}
        </button>
        <button
          type="button"
          disabled={enCours}
          onClick={onAnnuler}
          className="rounded-full border border-zinc-300 bg-white px-4 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-60"
        >
          Annuler
        </button>
      </div>
    </div>
  );
}
