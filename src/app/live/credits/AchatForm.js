"use client";

import { useActionState, useEffect, useState } from "react";
import { ACHATS_PROPOSES, ACHAT_MAX, ACHAT_MIN, quantiteValide } from "@/lib/go-credits-core";
import { acheterCredits } from "./actions";

export default function AchatForm({ urlCgv }) {
  const [etat, action, enCours] = useActionState(acheterCredits, null);
  const [credits, setCredits] = useState(String(ACHATS_PROPOSES[0]));
  const quantite = quantiteValide(credits);

  // Paiement prêt : départ vers HelloAsso
  useEffect(() => {
    if (etat?.ok) window.location.assign(etat.url);
  }, [etat]);

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        {ACHATS_PROPOSES.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={credits === String(n)}
            onClick={() => setCredits(String(n))}
            className={`rounded-full border px-5 py-2.5 text-sm font-semibold transition-colors ${
              credits === String(n) ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 bg-white text-zinc-800 hover:border-zinc-500"
            }`}
          >
            {n} crédits
          </button>
        ))}
        <label className="flex items-center gap-2 text-sm text-zinc-600">
          ou
          <input
            name="credits"
            type="number"
            required
            min={ACHAT_MIN}
            max={ACHAT_MAX}
            step={1}
            value={credits}
            onChange={(event) => setCredits(event.target.value)}
            aria-label="Nombre de crédits"
            className="w-20 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-200"
          />
        </label>
      </div>

      <label className="flex items-start gap-2.5 text-sm leading-relaxed text-zinc-700">
        <input type="checkbox" name="cgv" required className="mt-1 h-4 w-4 shrink-0" />
        <span>
          J&apos;accepte les{" "}
          <a href={urlCgv} target="_blank" rel="noopener noreferrer" className="font-medium text-zinc-900 underline underline-offset-4">
            conditions générales de vente
          </a>
          .
        </span>
      </label>

      {etat?.error && (
        <p role="alert" className="text-sm text-red-600">
          {etat.error}
        </p>
      )}

      <div>
        <button
          type="submit"
          disabled={enCours || etat?.ok || !quantite}
          className="rounded-full bg-zinc-900 px-7 py-3 text-sm font-semibold text-white transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {enCours || etat?.ok ? "Ouverture du paiement…" : quantite ? `Payer ${quantite} €` : "Payer"}
        </button>
        <p className="mt-2 text-xs text-zinc-500">
          Paiement sur HelloAsso, qui propose une contribution facultative : vous pouvez la mettre à zéro.
        </p>
      </div>
    </form>
  );
}
