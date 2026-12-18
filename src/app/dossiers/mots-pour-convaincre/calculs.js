// Calculs du dossier « Les mots pour convaincre » : tout ce qui se compte
// (pistes par famille, pistes hors grille, candidats concernés par chaque
// procédé) est tiré des pistes du JSON, jamais écrit à la main. Fonctions
// pures, sans dépendance : utilisables par la page comme par un script.

export function nomCourt(candidat) {
  return candidat.replace(/^(Dominique de|[^ ]+) /, "");
}

export function numero(n) {
  return String(n).padStart(2, "0");
}

export function preparer(dossier) {
  const { grille, mesures } = dossier;
  const parNum = new Map(grille.procedes.map((p) => [p.num, p]));
  const familleDe = (num) => parNum.get(num)?.famille ?? null;

  const toutes = mesures.items.flatMap((m) => m.pistes.map((p) => ({ ...p, candidat: m.candidat, mesureId: m.id })));
  const rattachees = toutes.filter((p) => Number.isInteger(p.procede));
  for (const p of rattachees) {
    if (!parNum.has(p.procede)) throw new Error(`Piste de ${p.candidat} : procédé ${p.procede} absent de la grille`);
  }
  const horsGrille = toutes.filter((p) => !Number.isInteger(p.procede) && !p.aucun);

  // Candidats concernés par chaque procédé, dans l'ordre des mesures : un
  // candidat apparaît une fois, avec l'id de sa première mesure concernée.
  const candidatsParProcede = new Map();
  for (const p of rattachees) {
    const liste = candidatsParProcede.get(p.procede) ?? [];
    if (!liste.some((c) => c.candidat === p.candidat)) liste.push({ candidat: p.candidat, mesureId: p.mesureId });
    candidatsParProcede.set(p.procede, liste);
  }

  const pistesParFamille = Object.fromEntries(grille.familles.map((f) => [f.id, 0]));
  for (const p of rattachees) pistesParFamille[familleDe(p.procede)] += 1;

  const valeurs = {
    procedes: grille.procedes.length,
    familles: grille.familles.length,
    mesures: mesures.items.length,
    pistesGrille: rattachees.length,
    pistesHorsGrille: horsGrille.length,
    pistesSansProcede: toutes.filter((p) => p.aucun).length,
    pistesMots: pistesParFamille.mots ?? 0,
    procedesUtilises: candidatsParProcede.size,
    citationsAVerifier: mesures.items.filter((m) => m.alerte).length,
  };

  return { parNum, candidatsParProcede, pistesParFamille, valeurs };
}

// Remplace les {clés} d'un texte par les valeurs calculées.
export function remplir(texte, valeurs) {
  return String(texte ?? "").replace(/\{(\w+)\}/g, (tout, cle) => (cle in valeurs ? String(valeurs[cle]) : tout));
}

// Découpe une citation en morceaux : les passages entre [[ ]] sont à surligner.
export function morceauxCitation(citation) {
  return String(citation)
    .split(/(\[\[.*?\]\])/)
    .filter(Boolean)
    .map((m) => (m.startsWith("[[") ? { surligne: true, texte: m.slice(2, -2) } : { surligne: false, texte: m }));
}
