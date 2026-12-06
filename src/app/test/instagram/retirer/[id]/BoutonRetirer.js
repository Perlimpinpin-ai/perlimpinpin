"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { retirerParVeto } from "../../actions";

// Bouton de la page « Retirer de la file » (lien de l'e-mail de 20h).
export default function BoutonRetirer({ id, avecFiche }) {
  const [enCours, demarrer] = useTransition();
  const [etat, setEtat] = useState({ fait: false, erreur: "" });
  if (etat.fait) {
    return (
      <p className="text-sm text-emerald-800">
        Retiré de la file{avecFiche ? " ; la fiche ne sera plus tirée (« retirée par Arno »)" : ""}.{" "}
        <Link href="/test/instagram" className="font-semibold underline underline-offset-2">
          Voir la file
        </Link>
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled={enCours}
        onClick={() =>
          demarrer(async () => {
            const r = await retirerParVeto(id);
            setEtat(r.ok ? { fait: true, erreur: "" } : { fait: false, erreur: r.erreur ?? "Retrait impossible." });
          })
        }
        className="rounded-full bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-40"
      >
        {enCours ? "Retrait…" : "Retirer de la file"}
      </button>
      <span className="text-xs text-zinc-500">{avecFiche ? "La fiche passe dans les fiches ignorées : le robot ne la tirera plus." : "Le carrousel ne sera pas publié."}</span>
      {etat.erreur ? <span className="basis-full text-sm text-red-700">{etat.erreur}</span> : null}
    </div>
  );
}
