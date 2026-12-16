"use client";

import { useState } from "react";

// Grille des procédés, filtrable par famille. Reçoit des valeurs simples
// préparées par la page (procédés, familles, candidats concernés).
export default function Grille({ familles, procedes }) {
  const [filtre, setFiltre] = useState("toutes");
  const visibles = familles.filter((f) => filtre === "toutes" || f.id === filtre);

  const bouton = (actif) =>
    `rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors ${
      actif
        ? "border-(--ms-noir) bg-(--ms-noir) text-white"
        : "border-(--ms-gris200) bg-white text-(--ms-gris900) hover:border-(--ms-gris400)"
    }`;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer les procédés par famille">
        <button type="button" className={bouton(filtre === "toutes")} aria-pressed={filtre === "toutes"} onClick={() => setFiltre("toutes")}>
          Toutes les familles <span className="font-mono text-xs opacity-70">{procedes.length}</span>
        </button>
        {familles.map((f) => (
          <button key={f.id} type="button" className={bouton(filtre === f.id)} aria-pressed={filtre === f.id} onClick={() => setFiltre(f.id)}>
            {f.nom} <span className="font-mono text-xs opacity-70">{procedes.filter((p) => p.famille === f.id).length}</span>
          </button>
        ))}
      </div>

      <div className="relative w-full min-w-0 overflow-x-auto rounded-3xl border border-(--ms-gris200) bg-white">
        <table className="w-full min-w-[960px] border-collapse text-left text-[14.5px]">
          <caption className="sr-only">Grille des procédés rhétoriques, par famille</caption>
          <thead>
            <tr className="border-b border-(--ms-gris200) bg-(--ms-gris50) font-mono text-[11px] uppercase tracking-[0.1em] text-(--ms-gris600)">
              <th scope="col" className="w-[190px] px-4 py-3.5 font-semibold">Procédé</th>
              <th scope="col" className="px-4 py-3.5 font-semibold">En clair</th>
              <th scope="col" className="w-[300px] px-4 py-3.5 font-semibold">Exemples (inventés)</th>
              <th scope="col" className="w-[220px] px-4 py-3.5 font-semibold">La question à se poser</th>
              <th scope="col" className="w-[150px] px-4 py-3.5 font-semibold">Dans ce dossier</th>
            </tr>
          </thead>
          {visibles.map((famille) => (
            <tbody key={famille.id}>
              <tr className="bg-(--ms-jaunePale)">
                <th scope="colgroup" colSpan={5} className="border-y border-(--ms-gris200) px-4 py-2.5">
                  <span className="text-[15px] font-extrabold text-(--ms-noir)">{famille.nom}</span>
                  <span className="ml-2 text-sm font-normal text-(--ms-gris600)">{famille.texte}</span>
                </th>
              </tr>
              {procedes
                .filter((p) => p.famille === famille.id)
                .map((p) => (
                  <tr key={p.num} id={`procede-${p.num}`} className="scroll-mt-24 border-b border-(--ms-gris200)/70 align-top last:border-b-0">
                    <td className="px-4 py-4">
                      <span className="block font-mono text-xs text-(--ms-gris400)">{String(p.num).padStart(2, "0")}</span>
                      <b className="text-base text-(--ms-noir)">{p.nom}</b>
                    </td>
                    <td className="px-4 py-4 text-(--ms-gris900)">{p.definition}</td>
                    <td className="px-4 py-4">
                      <ul className="flex flex-col gap-1.5">
                        {p.exemples.map((ex) => (
                          <li key={ex} className="rounded-r-lg border-l-[3px] border-(--ms-jaune) bg-(--ms-gris50) px-2.5 py-1.5 text-(--ms-noir)">
                            {ex}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="px-4 py-4 italic text-(--ms-noir)">{p.question}</td>
                    <td className="px-4 py-4">
                      {p.candidats.length ? (
                        <div className="flex flex-wrap gap-1.5">
                          {p.candidats.map((c) => (
                            <a
                              key={c.ancre}
                              href={c.ancre}
                              className="rounded-full bg-zinc-100 px-2.5 py-1 text-[13px] font-semibold text-(--ms-gris900) hover:bg-(--ms-jaune)"
                            >
                              {c.nom}
                            </a>
                          ))}
                        </div>
                      ) : (
                        <span className="text-(--ms-gris400)">—</span>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}
