"use client";

import { useState, useTransition } from "react";
import { longueurX, remplirTweet } from "@/lib/reseaux";
import {
  autreVariante,
  descendre,
  enregistrerReglages,
  ignorerFiche,
  modifierTweet,
  monter,
  preparerMaintenant,
  publierMaintenant,
  rechargerTweet,
  regenererTweet,
  rejeterTweet,
  remettreDansLeStock,
  renvoyerEnRelecture,
  toutValider,
  validerTweet,
} from "./actions";

// Commandes de /test/tweets, « Publications X » (chaque action revérifie le mode édition).

const FORMATS = [
  ["tweet_long", "Tweet long"],
  ["carte", "Carte"],
  ["chiffre", "Chiffre"],
  ["tient", "Tient / tient pas"],
];

const petit = "rounded-full border border-zinc-300 px-2.5 py-1 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-100 disabled:opacity-40";

function useAction() {
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState("");
  const [message, setMessage] = useState("");
  const lancer = (fn) =>
    demarrer(async () => {
      setErreur("");
      setMessage("");
      const r = await fn();
      if (!r?.ok) setErreur(r?.erreur ?? "Action impossible.");
      else if (r.message) setMessage(r.message);
      return r;
    });
  return { enCours, erreur, message, lancer, setErreur, setMessage };
}

// Fin fixe : affichée, jamais modifiable (écrite par le code).
function finFixe(texte, corps) {
  return texte.startsWith(corps) ? texte.slice(corps.length).replace(/^\n+/, "") : "";
}

const MARQUEURS = "{CANDIDAT} (compte X), {NOM}, {PASTILLE}, {SCORE}, {APPRECIATION} et {LIEN}";

const VARIANTES = [
  ["verdict", "Verdict"],
  ["chiffre", "Chiffre"],
  ["manque", "Manque"],
];

// Même mise en forme que normaliserTexteCourt (src/lib/x-court.js) : lignes
// rognées, lignes vides retirées.
const normaliserCourt = (t) =>
  String(t ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");

// Tweet court : seule la phrase du modèle est modifiable ; la ligne fixe
// (pastille et appréciation, ou score) et le tweet de lien sont écrits par le
// code. Compteur de caractères recalculé à chaque frappe (comme X : lien =
// 23, emoji = 2), en rouge au-delà de 240 (limite du tweet court, X en
// permet 280).
// Même valeur que LONGUEUR_MAX_COURT (src/lib/x-court.js), recopiée pour ne
// pas charger tout le module de génération dans la page.
const LONGUEUR_MAX_COURT = 240;

function CarteCourtARelire({ tweet, lienEnReponse }) {
  const { finFixe = "", valeurs = null, tweetLien = null } = tweet.court ?? {};
  const [edition, setEdition] = useState(false);
  const [texte, setTexte] = useState(tweet.corps);
  const { enCours, erreur, message, lancer, setMessage } = useAction();
  const refus = tweet.avertissements.some((a) => a.niveau === "refus");
  const corps = normaliserCourt(edition ? texte : tweet.corps);
  const complet = valeurs ? remplirTweet(finFixe ? `${corps}\n${finFixe}` : corps, valeurs) : tweet.texte;
  const longueur = longueurX(complet);
  const finRemplie = valeurs && finFixe ? remplirTweet(finFixe, valeurs) : "";
  const compteur = (
    <span className={`text-xs ${longueur > LONGUEUR_MAX_COURT ? "font-bold text-red-700" : "text-zinc-500"}`} aria-live="polite">
      {longueur} / {LONGUEUR_MAX_COURT} caractères{longueur > LONGUEUR_MAX_COURT ? " : trop long pour un tweet court, validation impossible" : ""}
    </span>
  );
  return (
    <div className="flex flex-col gap-3">
      {edition ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs text-zinc-500">
            Phrase du tweet ({"{CANDIDAT}"} devient le compte X du candidat)
            <textarea value={texte} onChange={(e) => setTexte(e.target.value)} rows={4} className="w-full rounded-lg border border-zinc-300 p-3 font-sans text-sm leading-relaxed text-zinc-900" aria-label="Phrase du tweet court" />
          </label>
          {finRemplie ? <pre className="whitespace-pre-wrap rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-3 font-sans text-sm text-zinc-500">{finRemplie}</pre> : null}
          {compteur}
          <p className="text-xs text-zinc-500">La ligne {finRemplie ? "ci-dessus" : "fixe"} et le tweet de lien sont écrits par le code et ne sont pas modifiables. Les contrôles sont relancés à l’enregistrement.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              disabled={enCours || normaliserCourt(texte) === normaliserCourt(tweet.corps)}
              onClick={() =>
                lancer(async () => {
                  const r = await modifierTweet(tweet.id, texte);
                  if (r.ok) {
                    setEdition(false);
                    if (r.refus?.length) return { ok: false, erreur: `Enregistré, mais refusé par les contrôles (validation impossible) : ${r.refus.join(" ; ")}` };
                    setMessage("Enregistré.");
                  }
                  return r;
                })
              }
            >
              Enregistrer
            </button>
            <button type="button" className={petit} onClick={() => (setTexte(tweet.corps), setEdition(false))}>
              Annuler
            </button>
          </div>
        </div>
      ) : (
        <ol className="flex flex-col gap-2">
          <li className="flex flex-col gap-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Tweet{lienEnReponse ? " 1/2" : ""} · {compteur}
            </span>
            <pre className="whitespace-pre-wrap rounded-lg border border-zinc-200 bg-white p-3 font-sans text-sm leading-relaxed">{tweet.texte}</pre>
          </li>
          <li className="flex flex-col gap-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{lienEnReponse ? "Tweet 2/2 · lien en réponse, écrit par le code" : "Lien en réponse : désactivé dans les réglages (le tweet part seul)"}</span>
            {lienEnReponse && tweetLien ? <pre className="whitespace-pre-wrap rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-3 font-sans text-sm text-zinc-600">{tweetLien}</pre> : null}
          </li>
        </ol>
      )}
      {!edition ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className="rounded-full bg-emerald-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-40" disabled={enCours || refus || longueur > LONGUEUR_MAX_COURT} onClick={() => lancer(() => validerTweet(tweet.id))}>
            Valider
          </button>
          <button type="button" className={petit} disabled={enCours} onClick={() => (setTexte(tweet.corps), setEdition(true))}>
            Modifier
          </button>
          <button type="button" className={petit} disabled={enCours} onClick={() => window.confirm("Régénérer ce tweet court (même fiche, même variante) ? Appel payant, compté dans le plafond du jour.") && lancer(() => regenererTweet(tweet.id))}>
            {enCours ? "…" : "Régénérer"}
          </button>
          <button type="button" className={petit} disabled={enCours} onClick={() => window.confirm("Écrire ce tweet court dans une autre variante (même fiche) ? Appel payant, compté dans le plafond du jour.") && lancer(() => autreVariante(tweet.id))}>
            Autre variante
          </button>
          <button
            type="button"
            className={`${petit} border-red-300 text-red-700 hover:bg-red-50`}
            disabled={enCours}
            onClick={() => window.confirm("Rejeter ce tweet court ? Cette fiche ne sera plus proposée au format court (les autres formats restent possibles).") && lancer(() => rejeterTweet(tweet.id))}
          >
            Rejeter
          </button>
          <button
            type="button"
            className={`${petit} border-red-300 text-red-700 hover:bg-red-50`}
            disabled={enCours}
            onClick={() => window.confirm("Ignorer toute la fiche ? Plus aucun format ne sera proposé pour elle (« Remettre dans le stock » l’annule).") && lancer(() => ignorerFiche(tweet.id))}
          >
            Ignorer toute la fiche
          </button>
          {message ? <span className="text-xs text-emerald-700">{message}</span> : null}
          {erreur ? <span className="basis-full text-xs text-red-700">{erreur}</span> : null}
        </div>
      ) : erreur ? (
        <span className="text-xs text-red-700">{erreur}</span>
      ) : null}
    </div>
  );
}

export function CarteARelire({ tweet, lienEnReponse = true }) {
  if (tweet.format === "court") return <CarteCourtARelire tweet={tweet} lienEnReponse={lienEnReponse} />;
  return <CarteAutreFormat tweet={tweet} />;
}

function CarteAutreFormat({ tweet }) {
  const estTweetLong = tweet.format === "tweet_long";
  const estFil = tweet.format === "carte";
  const initiaux = estFil ? [tweet.corps, ...(tweet.tweetsFil ?? []).map((t) => t.corps)] : [tweet.corps];
  const [edition, setEdition] = useState(false);
  const [textes, setTextes] = useState(initiaux);
  const { enCours, erreur, message, lancer, setMessage } = useAction();
  const refus = tweet.avertissements.some((a) => a.niveau === "refus");
  const fin = estTweetLong ? finFixe(tweet.texte, tweet.corps) : "";
  const modifie = JSON.stringify(textes) !== JSON.stringify(initiaux);
  const publies = estFil ? [tweet.texte, ...(tweet.tweetsFil ?? []).map((t) => t.texte)] : [tweet.texte];
  const longueurs = [tweet.caracteres, ...(tweet.caracteresFil ?? [])];
  const retourEnregistrement = (r) => {
    if (r.ok) {
      setEdition(false);
      if (r.refus?.length) return { ok: false, erreur: `Enregistré, mais refusé par les contrôles (validation impossible) : ${r.refus.join(" ; ")}` };
      setMessage("Enregistré.");
    }
    return r;
  };
  return (
    <div className="flex flex-col gap-3">
      {edition ? (
        <div className="flex flex-col gap-2">
          {textes.map((t, i) => (
            <label key={i} className="flex flex-col gap-1 text-xs text-zinc-500">
              {estFil ? `Tweet ${i + 1}/4` : estTweetLong ? "Corps du tweet" : "Tweet"}
              <textarea
                value={t}
                onChange={(e) => setTextes(textes.map((x, j) => (j === i ? e.target.value : x)))}
                rows={estTweetLong ? 18 : 6}
                className="w-full rounded-lg border border-zinc-300 p-3 font-sans text-sm leading-relaxed text-zinc-900"
                aria-label={estFil ? `Tweet ${i + 1} du fil` : "Texte du tweet"}
              />
            </label>
          ))}
          {estTweetLong ? (
            <>
              <pre className="whitespace-pre-wrap rounded-lg border border-dashed border-zinc-300 bg-zinc-50 p-3 font-sans text-sm text-zinc-500">{fin}</pre>
              <p className="text-xs text-zinc-500">La fin (lien de la fiche et signature) est écrite par le code et n’est pas modifiable.</p>
            </>
          ) : (
            <p className="text-xs text-zinc-500">Les marqueurs {MARQUEURS} sont remplis par le code (score, compte X, lien) : ne les retirez pas, un marqueur retiré bloque la validation.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              disabled={enCours || !modifie}
              onClick={() => lancer(async () => retourEnregistrement(await modifierTweet(tweet.id, estFil ? textes : textes[0])))}
            >
              Enregistrer
            </button>
            <button type="button" className={petit} onClick={() => (setTextes(initiaux), setEdition(false))}>
              Annuler
            </button>
          </div>
        </div>
      ) : (
        <ol className="flex flex-col gap-2">
          {publies.map((t, i) => (
            <li key={i} className="flex flex-col gap-1">
              {estFil ? (
                <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                  Tweet {i + 1}/4{i === 0 ? " · porte l’image" : ""} · {longueurs[i] ?? "?"} / 280
                </span>
              ) : null}
              <pre className="whitespace-pre-wrap rounded-lg border border-zinc-200 bg-white p-3 font-sans text-sm leading-relaxed">{t}</pre>
            </li>
          ))}
        </ol>
      )}
      {!edition ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className="rounded-full bg-emerald-700 px-3 py-1 text-xs font-semibold text-white disabled:opacity-40" disabled={enCours || refus} onClick={() => lancer(() => validerTweet(tweet.id))}>
            Valider
          </button>
          <button type="button" className={petit} disabled={enCours} onClick={() => setEdition(true)}>
            Modifier
          </button>
          {estTweetLong ? (
            <button type="button" className={petit} disabled={enCours} onClick={() => window.confirm("Régénérer ce tweet ? (appel payant, compté dans le plafond du jour)") && lancer(() => regenererTweet(tweet.id))}>
              {enCours ? "…" : "Régénérer"}
            </button>
          ) : (
            <button
              type="button"
              className={petit}
              disabled={enCours}
              onClick={() => window.confirm("Recharger le texte depuis la fiche ? Vos modifications seront perdues (aucun appel payant).") && lancer(async () => retourEnregistrement(await rechargerTweet(tweet.id)))}
            >
              {enCours ? "…" : "Recharger depuis la fiche"}
            </button>
          )}
          <button
            type="button"
            className={`${petit} border-red-300 text-red-700 hover:bg-red-50`}
            disabled={enCours}
            onClick={() => window.confirm(`Rejeter ce post ? Le format « ${tweet.libelleFormat} » ne sera plus proposé pour cette fiche (les autres formats restent possibles).`) && lancer(() => rejeterTweet(tweet.id))}
          >
            Rejeter ce format
          </button>
          <button
            type="button"
            className={`${petit} border-red-300 text-red-700 hover:bg-red-50`}
            disabled={enCours}
            onClick={() => window.confirm("Ignorer toute la fiche ? Plus aucun format ne sera proposé pour elle (« Remettre dans le stock » l’annule).") && lancer(() => ignorerFiche(tweet.id))}
          >
            Ignorer toute la fiche
          </button>
          {message ? <span className="text-xs text-emerald-700">{message}</span> : null}
          {erreur ? <span className="basis-full text-xs text-red-700">{erreur}</span> : null}
        </div>
      ) : erreur ? (
        <span className="text-xs text-red-700">{erreur}</span>
      ) : null}
    </div>
  );
}

// Champ « tapez oui » réutilisé par « Tout valider » et « Publier le suivant maintenant ».
function Confirmation({ libelle, question, action, classe, desactive = false, identifiant }) {
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState("");
  const { enCours, erreur, message, lancer } = useAction();
  if (!ouvert) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-xs">
        {message ? <span className="text-emerald-700">{message}</span> : null}
        <button type="button" disabled={desactive} onClick={() => setOuvert(true)} className={classe}>
          {libelle}
        </button>
      </span>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        lancer(async () => {
          const r = await action(texte);
          if (r.ok) {
            setOuvert(false);
            setTexte("");
          }
          return r;
        });
      }}
    >
      <label htmlFor={identifiant}>{question} Tapez « oui » :</label>
      <input id={identifiant} value={texte} onChange={(e) => setTexte(e.target.value)} autoComplete="off" className="w-16 rounded-md border border-zinc-300 px-2 py-1" />
      <button type="submit" disabled={enCours || texte.trim().toLowerCase() !== "oui"} className="rounded-full bg-zinc-900 px-3 py-1 font-semibold text-white disabled:opacity-40">
        {enCours ? "En cours…" : "Confirmer"}
      </button>
      <button type="button" onClick={() => setOuvert(false)} className="font-semibold text-zinc-600 underline">
        Annuler
      </button>
      {erreur ? <span className="basis-full text-red-700">{erreur}</span> : null}
    </form>
  );
}

export function ToutValider({ desactive }) {
  return (
    <Confirmation
      identifiant="confirmation-tout-valider"
      libelle="Tout valider"
      question="Valider toutes les propositions (celles refusées par les contrôles restent à relire) ?"
      desactive={desactive}
      classe="rounded-full border border-emerald-700 px-4 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40"
      action={async (t) => {
        const r = await toutValider(t);
        if (!r.ok) return r;
        return { ok: true, message: `${r.valides} validé${r.valides > 1 ? "s" : ""}${r.refuses.length ? ` ; refusés : ${r.refuses.join(" | ")}` : ""}.` };
      }}
    />
  );
}

export function PublierMaintenant({ desactive }) {
  return (
    <Confirmation
      identifiant="confirmation-publier-x"
      libelle="Publier le suivant maintenant"
      question="Publier tout de suite le prochain post de la file (règles candidat et fiche comprises ; il prend le prochain créneau du jour) ?"
      desactive={desactive}
      classe="rounded-full border border-sky-700 px-4 py-1.5 font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-40"
      action={publierMaintenant}
    />
  );
}

export function PreparerMaintenant() {
  const { enCours, erreur, message, lancer } = useAction();
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <button type="button" disabled={enCours} onClick={() => window.confirm("Préparer jusqu’à 3 propositions et 2 tweets courts maintenant ? (le tweet long et chaque tweet court appellent Claude : appels payants, dans la limite du plafond du jour)") && lancer(() => preparerMaintenant())} className={petit}>
        {enCours ? "Préparation… (jusqu’à 3 min)" : "Préparer des propositions maintenant"}
      </button>
      {message ? <span className="text-emerald-700">{message}</span> : null}
      {erreur ? <span className="text-red-700">{erreur}</span> : null}
    </span>
  );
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
      <button type="button" className={petit} disabled={enCours} onClick={() => lancer(() => renvoyerEnRelecture(id))}>
        Renvoyer en relecture
      </button>
      {erreur ? <span className="text-xs text-red-700">{erreur}</span> : null}
    </div>
  );
}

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

export function FormulaireReglages({ reglages }) {
  const [valeurs, setValeurs] = useState(reglages);
  const { enCours, erreur, message, lancer, setMessage } = useAction();
  const modifie = JSON.stringify(valeurs) !== JSON.stringify(reglages);
  const nombre = (cle, libelle, max) => (
    <label className="flex items-center justify-between gap-2">
      {libelle}
      <input type="number" min={0} max={max} value={valeurs[cle]} onChange={(e) => setValeurs({ ...valeurs, [cle]: e.target.value })} className="w-20 rounded-md border border-zinc-300 px-2 py-1" />
    </label>
  );
  return (
    <form
      className="flex flex-col gap-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        lancer(async () => {
          const r = await enregistrerReglages(valeurs);
          if (r.ok) setMessage("Enregistré.");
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
              step={1800}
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
        <button type="button" className={`${petit} self-start`} disabled={valeurs.creneaux.length >= 8} onClick={() => setValeurs({ ...valeurs, creneaux: [...valeurs.creneaux, "15:00"] })}>
          + Ajouter un créneau
        </button>
        <span className="text-xs text-zinc-500">Le robot passe toutes les 30 minutes : un créneau tombe à l’heure pile ou à la demie.</span>
      </fieldset>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1">Formats : poids du tirage (%) et image</legend>
        {FORMATS.map(([f, libelle]) => (
          <div key={f} className="flex items-center justify-between gap-2">
            <span>{libelle}</span>
            <span className="flex items-center gap-3">
              <input
                type="number"
                min={0}
                max={100}
                value={valeurs.poidsFormats[f]}
                aria-label={`Poids du format ${libelle}`}
                onChange={(e) => setValeurs({ ...valeurs, poidsFormats: { ...valeurs.poidsFormats, [f]: e.target.value } })}
                className="w-16 rounded-md border border-zinc-300 px-2 py-1"
              />
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={valeurs.imagesFormats[f]} onChange={(e) => setValeurs({ ...valeurs, imagesFormats: { ...valeurs.imagesFormats, [f]: e.target.checked } })} className="h-4 w-4" />
                avec image
              </label>
            </span>
          </div>
        ))}
        <span className="text-xs text-zinc-500">Tirage au hasard selon les poids, jamais deux fois le même format de suite.</span>
      </fieldset>
      <fieldset className="flex flex-col gap-1.5 rounded-lg border border-zinc-200 p-3">
        <legend className="px-1 font-semibold">Format court</legend>
        <span className="text-xs text-zinc-500">Créneaux des tweets courts (heure de Paris), jamais un créneau des quatre autres formats :</span>
        {valeurs.creneauxCourts.map((c, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              type="time"
              step={1800}
              value={c}
              aria-label={`Créneau court ${i + 1}`}
              onChange={(e) => setValeurs({ ...valeurs, creneauxCourts: valeurs.creneauxCourts.map((x, j) => (j === i ? e.target.value : x)) })}
              className="rounded-md border border-zinc-300 px-2 py-1"
            />
            <button type="button" className={petit} onClick={() => setValeurs({ ...valeurs, creneauxCourts: valeurs.creneauxCourts.filter((_, j) => j !== i) })}>
              Retirer
            </button>
          </div>
        ))}
        <button type="button" className={`${petit} self-start`} disabled={valeurs.creneauxCourts.length >= 8} onClick={() => setValeurs({ ...valeurs, creneauxCourts: [...valeurs.creneauxCourts, "16:30"] })}>
          + Ajouter un créneau court
        </button>
        <span className="mt-1 text-xs text-zinc-500">Poids des variantes (tirage au hasard) :</span>
        {VARIANTES.map(([v, libelle]) => (
          <label key={v} className="flex items-center justify-between gap-2">
            {libelle}
            <input
              type="number"
              min={0}
              max={100}
              value={valeurs.poidsVariantesCourt[v]}
              aria-label={`Poids de la variante ${libelle}`}
              onChange={(e) => setValeurs({ ...valeurs, poidsVariantesCourt: { ...valeurs.poidsVariantesCourt, [v]: e.target.value } })}
              className="w-16 rounded-md border border-zinc-300 px-2 py-1"
            />
          </label>
        ))}
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={valeurs.lienEnReponseCourt} onChange={(e) => setValeurs({ ...valeurs, lienEnReponseCourt: e.target.checked })} className="h-4 w-4" />
          Lien en réponse (fil de 2 tweets ; décoché : le tweet part seul, sans lien)
        </label>
        {nombre("reserveCibleCourt", "Réserve cible des tweets courts", 50)}
        {nombre("seuilAlerteCourt", "Seuil d’alerte des tweets courts", 100)}
      </fieldset>
      {nombre("joursEntreFiche", "Délai entre deux publications X d’une même fiche (jours, tous formats)", 30)}
      {nombre("reserveCible", "Réserve cible (posts proposés ou validés d’avance)", 50)}
      {nombre("seuilAlerte", "Seuil d’alerte (posts validés)", 100)}
      {nombre("plafondGenerationsJour", "Plafond de générations par jour", 50)}
      <label className="flex flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <input type="checkbox" checked={Boolean(valeurs.emailChaquePublication)} onChange={(e) => setValeurs({ ...valeurs, emailChaquePublication: e.target.checked })} className="h-4 w-4" />
          E-mail à chaque publication
        </span>
        <span className="pl-6 text-xs text-zinc-500">Décoché : seules les alertes partent par e-mail (échec, pause sur erreur Buffer, réserve sous le seuil…).</span>
      </label>
      <div className="flex items-center gap-2">
        <button type="submit" disabled={enCours || !modifie} className="rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-40">
          Enregistrer
        </button>
        {message ? <span className="text-xs text-emerald-700">{message}</span> : null}
        {erreur ? <span className="text-xs text-red-700">{erreur}</span> : null}
      </div>
    </form>
  );
}
