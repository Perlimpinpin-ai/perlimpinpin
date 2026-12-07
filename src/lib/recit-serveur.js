import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { prisma } from "./prisma.js";
import { cleanContenu } from "../../scripts/lib/clean-text.js";
import { appelerClaude, lirePromptRecit } from "./claude-reel.js";
import { jsonDepuisTexte } from "./reel-generation.js";
import { genererRecitCore, requeteRecit } from "./recit-generation.js";
import { historiqueImages } from "./banque-images.js";
import { budgetsServeur, debordementsDuRecit } from "./carrousel-serveur.js";

// Dépendances réelles de la génération du carrousel détaillé, partagées par
// le bouton « Générer le carrousel détaillé » de /test/reseaux/<id>
// (src/app/test/reseaux/actions.js) et par le remplissage automatique de la
// file Instagram (src/lib/instagram-remplissage-serveur.js) : même prompt,
// même requête, mêmes contrôles et relances, même écriture.

// Sauvegarde de la ligne actuelle dans logs/sauvegardes/, comme
// scripts/reseaux.js. Sur un serveur sans disque inscriptible (Vercel), elle
// échoue : l'action le signale et l'ancienne version reste gardée sous `precedent`.
export async function sauvegarder({ analyse, contenu }, quoi = "carrousel-detaille") {
  const dossier = join(process.cwd(), "logs", "sauvegardes");
  await mkdir(dossier, { recursive: true });
  const horodatage = new Date().toISOString().replace(/[:.]/g, "-");
  const cible = join(dossier, `analyse-${analyse.id}-avant-${quoi}-${horodatage}.json`);
  await writeFile(cible, `${JSON.stringify({ analyseId: analyse.id, statut: analyse.statut, contenuComplet: contenu }, null, 2)}\n`, "utf-8");
  return cible;
}

// Images des carrousels détaillés déjà générés (src/lib/banque-images.js) :
// fichiers d'image de thème des carrousels du même thème et numéros de photo
// des carrousels du même candidat, le plus récent d'abord. Lecture seule, par
// Postgres, sans charger les fiches.
export async function imagesRecentes({ theme, slug }) {
  const lignes = await prisma.$queryRaw`
    SELECT p.theme, c.nom AS "candidatNom", c."photoUrl",
      a."contenuComplet"->'reseaux_recit'->>'illustration' AS illustration,
      a."contenuComplet"->'reseaux_recit'->>'photo' AS photo,
      a."contenuComplet"->'reseaux_recit'->>'genereLe' AS "genereLe",
      a."updatedAt"
    FROM "Analyse" a JOIN "Proposition" p ON p.id = a."propositionId" JOIN "Candidat" c ON c.id = p."candidatId"
    WHERE jsonb_exists(a."contenuComplet", 'reseaux_recit')
    ORDER BY a."updatedAt" DESC
    LIMIT 200
  `;
  return historiqueImages(lignes.map((l) => ({ ...l, updatedAt: l.updatedAt?.toISOString?.() ?? l.updatedAt })), { theme, slug });
}

// Génération réelle (fonction `generer` de genererRecitPourFicheCore).
// `appeler(corps)` : l'appel à Claude, remplaçable (le robot Instagram y
// compte ses générations et, hors production, le simule).
export function genererRecitReel({ appeler = appelerClaude } = {}) {
  return (contenu, { candidatNom, score, propositionId, motsClesIllustration, remarques, proposition }) =>
    lirePromptRecit().then((prompt) =>
      genererRecitCore({
        ficheFinale: contenu,
        candidatNom,
        score,
        propositionId,
        prompt,
        motsClesIllustration,
        remarques,
        debordements: proposition ? (recit) => debordementsDuRecit(recit, { proposition, contenu, score }) : null,
        budgets: budgetsServeur(),
        appeler: (message, options) => appeler(requeteRecit(message), options),
        analyser: (reponse) => cleanContenu(jsonDepuisTexte(reponse.texte)),
      }),
    );
}
