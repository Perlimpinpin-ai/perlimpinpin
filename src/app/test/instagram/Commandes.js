"use client";

import { useState, useTransition } from "react";
import { descendre, enregistrerReglages, monter, publierMaintenant, reessayerPublication, remettreDansLeStock, retirerDeLaFile } from "./actions";

// Commandes de /test/instagram (chaque action revérifie le mode édition).

const petit = "rounded-full border border-zinc-300 px-2.5 py-1 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 disabled:opacity-40";

function useAction() {
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState("");
  const lancer = (fn) =>
    demarrer(async () => {
      setErreur("");
      const r = await fn();
      if (!r?.ok) setErreur(r?.erreur ?? "Action impossible.");
    });
  return { enCours, erreur, lancer };
}

export function BoutonsFile({ id, premier, dernier }) {
  const { enCours, erreur, lancer } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" className={petit} disabled={enCours || premier} onClick={() => lancer(() => monter(id))} aria-label="Monter">
        ↑ Monter
      </button>
      <button type="button" className={petit} disabled={enCours || dernier} onClick={() => lancer(() => descendre(id))} aria-label="Descendre">
        ↓ Descendre
      </button>
      <button
        type="button"
        className={`${petit} border-red-300 text-red-700 hover:bg-red-50`}
        disabled={enCours}
        onClick={() => window.confirm("Retirer ce carrousel de la file ?") && lancer(() => retirerDeLaFile(id))}
      >
        Retirer
      </button>
      {erreur ? <span className="text-xs text-red-700">{erreur}</span> : null}
    </div>
  );
}

export function Reessayer({ id }) {
  const { enCours, erreur, lancer } = useAction();
  return (
    <>
      <button type="button" className={petit} disabled={enCours} onClick={() => lancer(() => reessayerPublication(id))}>
        Réessayer
      </button>
      <span className="text-xs text-zinc-500">(une copie repart en tête de file, pour le prochain créneau libre)</span>
      {erreur ? <span className="text-xs text-red-700">{erreur}</span> : null}
    </>
  );
}

export function FormulaireReglages({ reglages }) {
  const [valeurs, setValeurs] = useState(reglages);
  const [statut, setStatut] = useState("");
  const { enCours, erreur, lancer } = useAction();
  const modifie = JSON.stringify(valeurs) !== JSON.stringify(reglages);
  return (
    <form
      className="flex flex-col gap-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        setStatut("");
        lancer(async () => {
          const r = await enregistrerReglages(valeurs);
          if (r.ok) setStatut("Enregistré.");
          return r;
        });
      }}
    >
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={valeurs.actif} onChange={(e) => setValeurs({ ...valeurs, actif: e.target.checked })} className="h-4 w-4" />
        <span className="font-semibold">Publication automatique active</span>
      </label>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1">Créneaux (heure de Paris)</legend>
        {valeurs.creneaux.map((c, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              type="time"
              step={60}
              value={c}
              aria-label={`Créneau ${i + 1}`}
              onChange={(e) => setValeurs({ ...valeurs, creneaux: valeurs.creneaux.map((x, j) => (j === i ? e.target.value : x)) })}
              className="rounded-md border border-zinc-300 px-2 py-1"
            />
            <button type="button" className={petit} disabled={valeurs.creneaux.length <= 1} onClick={() => setValeurs({ ...valeurs, creneaux: valeurs.creneaux.filter((_, j) => j !== i) })}>
              Retirer
            </button>
          </div>
        ))}
        <button type="button" className={`${petit} self-start`} disabled={valeurs.creneaux.length >= 6} onClick={() => setValeurs({ ...valeurs, creneaux: [...valeurs.creneaux, "12:00"] })}>
          + Ajouter un créneau
        </button>
        <span className="text-xs text-zinc-500">Le robot passe toutes les heures pile : un seul créneau par heure, 23:00 au plus.</span>
      </fieldset>
      <label className="flex items-center justify-between gap-2">
        Seuil d’alerte (carrousels en attente)
        <input type="number" min={0} max={100} value={valeurs.seuilAlerte} onChange={(e) => setValeurs({ ...valeurs, seuilAlerte: e.target.value })} className="w-20 rounded-md border border-zinc-300 px-2 py-1" />
      </label>
      <fieldset className="flex flex-col gap-2 border-t border-zinc-200 pt-3">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={valeurs.remplissageAuto} onChange={(e) => setValeurs({ ...valeurs, remplissageAuto: e.target.checked })} className="h-4 w-4" />
          <span className="font-semibold">Remplissage automatique de la file</span>
        </label>
        <span className="text-xs text-zinc-500">Le robot ajoute lui-même une fiche publiée tirée au hasard à chaque passage, tant que la file est sous la réserve. E-mail à 20h avec les carrousels du lendemain.</span>
        <label className="flex items-center justify-between gap-2">
          Réserve cible (carrousels en attente)
          <input type="number" min={0} max={30} value={valeurs.reserveCible} onChange={(e) => setValeurs({ ...valeurs, reserveCible: e.target.value })} className="w-20 rounded-md border border-zinc-300 px-2 py-1" />
        </label>
        <label className="flex items-center justify-between gap-2">
          Générations au plus par jour (appels à Claude)
          <input type="number" min={0} max={30} value={valeurs.generationsMaxParJour} onChange={(e) => setValeurs({ ...valeurs, generationsMaxParJour: e.target.value })} className="w-20 rounded-md border border-zinc-300 px-2 py-1" />
        </label>
      </fieldset>
      <div className="flex items-center gap-2">
        <button type="submit" disabled={enCours || !modifie} className="rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-40">
          Enregistrer
        </button>
        {statut ? <span className="text-xs text-emerald-700">{statut}</span> : null}
        {erreur ? <span className="text-xs text-red-700">{erreur}</span> : null}
      </div>
    </form>
  );
}

// « Publier le suivant maintenant » : il faut taper « oui ».
export function PublierMaintenant({ desactive }) {
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState("");
  const [message, setMessage] = useState("");
  const { enCours, erreur, lancer } = useAction();
  if (!ouvert) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-xs">
        {message ? <span className="text-emerald-700">{message}</span> : null}
        <button type="button" disabled={desactive} onClick={() => setOuvert(true)} className="rounded-full border border-fuchsia-700 px-4 py-1.5 font-semibold text-fuchsia-800 hover:bg-fuchsia-50 disabled:opacity-40">
          Publier le suivant maintenant
        </button>
      </span>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        setMessage("");
        lancer(async () => {
          const r = await publierMaintenant(texte);
          if (r.ok) {
            setMessage(r.message);
            setOuvert(false);
            setTexte("");
          }
          return r;
        });
      }}
    >
      <label htmlFor="confirmation-ig">Publier le premier de la file tout de suite (il prend le prochain créneau du jour) ? Tapez « oui » :</label>
      <input id="confirmation-ig" value={texte} onChange={(e) => setTexte(e.target.value)} autoComplete="off" className="w-16 rounded-md border border-zinc-300 px-2 py-1" />
      <button type="submit" disabled={enCours || texte.trim().toLowerCase() !== "oui"} className="rounded-full bg-fuchsia-700 px-3 py-1 font-semibold text-white disabled:opacity-40">
        {enCours ? "Publication… (jusqu’à 2 min)" : "Publier"}
      </button>
      <button type="button" onClick={() => setOuvert(false)} className="font-semibold text-zinc-600 underline">
        Annuler
      </button>
      {message ? <span className="text-emerald-700">{message}</span> : null}
      {erreur ? <span className="basis-full text-red-700">{erreur}</span> : null}
    </form>
  );
}

// « Remettre dans le stock » : la fiche ignorée peut de nouveau être tirée.
export function RemettreDansLeStock({ ficheId }) {
  const { enCours, erreur, lancer } = useAction();
  return (
    <>
      <button type="button" className={petit} disabled={enCours} onClick={() => lancer(() => remettreDansLeStock(ficheId))}>
        Remettre dans le stock
      </button>
      {erreur ? <span className="text-xs text-red-700">{erreur}</span> : null}
    </>
  );
}

// « Aperçu » : les slides du carrousel (JPEG déposés sur Vercel Blob), dans l'ordre.
export function Apercu({ slides, ouvertAuDepart = false }) {
  const [ouvert, setOuvert] = useState(ouvertAuDepart);
  return (
    <>
      <button type="button" className={petit} onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert}>
        {ouvert ? "Masquer l’aperçu" : "Aperçu"}
      </button>
      {ouvert ? (
        <div className="flex basis-full gap-2 overflow-x-auto pb-1">
          {slides.map((url, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- JPEG déjà au format, servis par Vercel Blob.
            <img key={`${url}-${i}`} src={url} alt={`Slide ${i + 1}`} width={216} height={270} className="h-[270px] w-[216px] shrink-0 rounded-md border border-zinc-200 object-cover" />
          ))}
        </div>
      ) : null}
    </>
  );
}
