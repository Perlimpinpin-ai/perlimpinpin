"use client";

import { useState } from "react";
import Link from "next/link";
import { blocageProgrammation } from "@/lib/instagram-controles";
import { programmerPublication, verifierAvantProgrammation } from "./instagram/actions";

// Bouton « Programmer sur Instagram », à côté de « Tout télécharger (.zip) »
// (CarrouselPartage). Grisé tant qu'il reste une alerte bloquante : la même
// que celle qui bloque le zip (`blocage`), plus les limites de l'API
// (src/lib/instagram-controles.js). Au clic : doublons → une requête par
// slide vers /test/instagram/slide (JPEG sur Vercel Blob) → ligne en fin de
// file avec la légende telle qu'elle est dans la zone de texte (figée).
// `instagram` : { format, ficheId, reference, candidat, titre } ; `credits` :
// contenu de credits.txt, gardé avec la publication (page /credits-photos).
export default function BoutonProgrammerInstagram({ instagram, vignettes, legende, credits = null, blocage }) {
  const [etat, setEtat] = useState("repos"); // repos | envoi | fait | erreur
  const [message, setMessage] = useState("");
  const raison = blocageProgrammation({ blocage, legende, nombreSlides: vignettes.length });

  async function programmer() {
    if (raison || etat === "envoi") return;
    setEtat("envoi");
    setMessage("Vérification…");
    try {
      const v = await verifierAvantProgrammation({ reference: instagram.reference });
      if (!v.ok) throw new Error(v.erreur);
      if (v.doublons.length && !window.confirm(`Ce carrousel est ${v.doublons.join(", ")}. Le programmer quand même ?`)) {
        setEtat("repos");
        setMessage("");
        return;
      }
      const slides = [];
      for (const [i, { url }] of vignettes.entries()) {
        setMessage(`Conversion JPEG ${i + 1}/${vignettes.length}…`);
        const image = await fetch(url);
        if (!image.ok) throw new Error(`slide ${i + 1} indisponible (${image.status})`);
        const reponse = await fetch(`/test/instagram/slide?id=${v.id}&n=${i + 1}`, { method: "POST", body: await image.blob() });
        const r = await reponse.json().catch(() => ({}));
        if (!reponse.ok) throw new Error(r.erreur ?? `slide ${i + 1} : erreur ${reponse.status}`);
        slides.push({ url: r.url, largeur: r.largeur, hauteur: r.hauteur });
      }
      setMessage("Ajout à la file…");
      const p = await programmerPublication({ id: v.id, ...instagram, legende, credits: typeof credits === "string" ? credits : null, slides });
      if (!p.ok) throw new Error(p.erreur);
      setEtat("fait");
      setMessage("");
    } catch (error) {
      setEtat("erreur");
      setMessage(`Programmation impossible : ${error.message}`);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={programmer}
        disabled={Boolean(raison) || etat === "envoi"}
        title={raison ?? undefined}
        className="rounded-full border border-fuchsia-700 bg-fuchsia-700 px-4 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:border-zinc-300 disabled:bg-zinc-200 disabled:text-zinc-500"
      >
        {etat === "envoi" ? message : "Programmer sur Instagram"}
      </button>
      {raison && !blocage ? (
        <span role="alert" className="text-xs font-semibold text-red-700">
          Instagram : {raison}
        </span>
      ) : null}
      {etat === "fait" ? (
        <span role="status" className="text-xs font-semibold text-emerald-700">
          Ajouté à la file.{" "}
          <Link href="/test/instagram" className="underline underline-offset-2">
            Voir la file
          </Link>
        </span>
      ) : null}
      {etat === "erreur" ? (
        <span role="status" className="text-xs text-red-700">
          {message}
        </span>
      ) : null}
    </>
  );
}
