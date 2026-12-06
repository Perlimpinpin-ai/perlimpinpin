"use client";

import { useState, useTransition } from "react";
import { retirerFiche } from "./actions";
import Confirmation from "./Confirmation";

// « Retirer » : la fiche passe en « ignorée » (rien n'est supprimé).
// Confirmation dans la page, puis la liste se met à jour (revalidatePath).
export default function RetirerBouton({ id, slug }) {
  const [confirmer, setConfirmer] = useState(false);
  const [message, setMessage] = useState(null);
  const [enCours, startTransition] = useTransition();

  function retirer() {
    setMessage(null);
    startTransition(async () => {
      try {
        const r = await retirerFiche(id);
        if (r?.ok && !r.simulation) return;
        setMessage(r?.message || "Erreur inattendue.");
      } catch {
        setMessage("Envoi impossible (connexion ou serveur). Réessayez.");
      }
      setConfirmer(false);
    });
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      {confirmer ? (
        <Confirmation
          titre={`Retirer « ${slug} » de la file ?`}
          label="Confirmation du retrait"
          libelleConfirmer="Confirmer le retrait"
          libelleEnCours="Retrait…"
          enCours={enCours}
          onConfirmer={retirer}
          onAnnuler={() => setConfirmer(false)}
        >
          <p>Elle ne sera pas traitée. Rien n&rsquo;est supprimé : vous pourrez la redéposer plus tard.</p>
        </Confirmation>
      ) : (
        <button
          type="button"
          onClick={() => {
            setMessage(null);
            setConfirmer(true);
          }}
          className="text-xs font-medium text-zinc-500 underline underline-offset-2 transition-colors hover:text-red-700"
        >
          Retirer
        </button>
      )}
      {message ? <span className="text-xs text-red-700">{message}</span> : null}
    </span>
  );
}
