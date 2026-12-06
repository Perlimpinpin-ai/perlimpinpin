"use client";

import { useState, useTransition } from "react";
import { supprimerFiche, supprimerFichesTraitees } from "./actions";
import Confirmation from "./Confirmation";

// « Supprimer » (une fiche, par slug) ou « Supprimer les fiches traitées (N) »
// (toutes, avec traitees). Efface seulement la ligne de la file : le brouillon
// /test/<id> est conservé. Confirmation dans la page ; après suppression, la
// liste se met à jour sans recharger (revalidatePath dans l'action).
export default function SupprimerBouton({ slug = null, analyseId = null, traitees = false, nombre = 0 }) {
  const [confirmer, setConfirmer] = useState(false);
  const [message, setMessage] = useState(null);
  const [enCours, startTransition] = useTransition();

  function supprimer() {
    setMessage(null);
    startTransition(async () => {
      try {
        const r = traitees ? await supprimerFichesTraitees({ traitees: true }) : await supprimerFiche({ slug });
        if (r?.ok && !r.simulation) return;
        setMessage(r?.message || "Erreur inattendue.");
      } catch {
        setMessage("Envoi impossible (connexion ou serveur). Réessayez.");
      }
      setConfirmer(false);
    });
  }

  const titre = traitees
    ? `Supprimer ${nombre} ligne${nombre > 1 ? "s" : ""} traitée${nombre > 1 ? "s" : ""} de la file ?`
    : "Supprimer cette ligne de la file ?";
  const detail = traitees
    ? `Les brouillons correspondants sont conservés sur /test. Seules les fiches « Traitée » sont concernées.`
    : analyseId
      ? `Le brouillon /test/${analyseId} est conservé.`
      : "Aucun brouillon n'est touché.";

  return (
    <span className="inline-flex flex-col items-start gap-1">
      {confirmer ? (
        <Confirmation
          titre={titre}
          label="Confirmation de la suppression"
          libelleConfirmer="Confirmer la suppression"
          libelleEnCours="Suppression…"
          enCours={enCours}
          onConfirmer={supprimer}
          onAnnuler={() => setConfirmer(false)}
        >
          <p>{detail}</p>
        </Confirmation>
      ) : traitees ? (
        <button
          type="button"
          onClick={() => {
            setMessage(null);
            setConfirmer(true);
          }}
          className="rounded-full border border-zinc-300 bg-white px-4 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:border-yellow-400 hover:bg-yellow-50"
        >
          Supprimer les fiches traitées ({nombre})
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            setMessage(null);
            setConfirmer(true);
          }}
          className="text-xs font-medium text-zinc-500 underline underline-offset-2 transition-colors hover:text-red-700"
        >
          Supprimer
        </button>
      )}
      {message ? <span className="text-xs text-red-700">{message}</span> : null}
    </span>
  );
}
