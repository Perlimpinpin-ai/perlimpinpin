import { FORMATS_IG, HAUTEUR_IG, LARGEUR_IG, OCTETS_MAX_JPEG, SLIDES_MAX, controlerProgrammation } from "./instagram-controles.js";
import { ordreFinDeFile } from "./instagram-robot.js";

// Programmation d'un carrousel (bouton « Programmer sur Instagram » de
// /test/reseaux) : conversion des slides en JPEG et création de la ligne
// InstagramPublication en fin de file. Les dépendances (sharp, dépôt Blob,
// prisma) sont injectées : testé par scripts/instagram.test.js.
//
// Déroulé côté navigateur (src/app/test/BoutonProgrammerInstagram.js) :
//   1. verifierAvantProgrammation : doublons (déjà dans la file, déjà publié)
//      et identifiant de la future publication ;
//   2. une requête par slide vers /test/instagram/slide (PNG → JPEG → Blob),
//      pour rester sous la limite de 4,5 Mo d'une requête Vercel ;
//   3. programmerCore : contrôles bloquants revérifiés, ligne créée.

export const ID_PUBLICATION = /^[a-z0-9]{20,40}$/;
export const cheminBlob = (id, n) => `instagram/${id}/${n}.jpg`;

// PNG (ou autre) → JPEG 1080×1350, sRGB, qualité 90, moins de 8 Mo.
// Les dimensions d'origine sont renvoyées pour le contrôle « même format que
// la première slide » (le recadrage final ne doit pas masquer un écart).
export async function convertirSlide(sharp, entree) {
  const meta = await sharp(entree).metadata();
  if (!meta.width || !meta.height) throw new Error("image illisible");
  let qualite = 90;
  let jpeg;
  do {
    jpeg = await sharp(entree)
      .flatten({ background: "#ffffff" })
      .resize(LARGEUR_IG, HAUTEUR_IG, { fit: "cover", position: "centre" })
      .toColourspace("srgb")
      .withIccProfile("srgb")
      .jpeg({ quality: qualite, mozjpeg: true })
      .toBuffer();
    qualite -= 10;
  } while (jpeg.length >= OCTETS_MAX_JPEG && qualite >= 60);
  if (jpeg.length >= OCTETS_MAX_JPEG) throw new Error("JPEG de plus de 8 Mo");
  return { jpeg, largeur: meta.width, hauteur: meta.height, octets: jpeg.length };
}

// Doublons : programmé (en attente / en cours) ou déjà publié.
export async function doublons(prisma, reference) {
  const lignes = await prisma.instagramPublication.findMany({ where: { reference, statut: { in: ["en_attente", "en_cours", "publie"] } }, orderBy: { creeLe: "desc" } });
  return lignes.map((l) => ({ id: l.id, statut: l.statut, simulation: l.simulation, publieLe: l.publieLe, permalink: l.permalink }));
}

// Une URL de slide déposée par /test/instagram/slide pour cette publication.
export function urlSlideValide(url, id, n) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".public.blob.vercel-storage.com") && u.pathname === `/${cheminBlob(id, n)}`;
  } catch {
    return false;
  }
}

// Crée la ligne en fin de file. `slides` : [{ url, largeur, hauteur }] dans l'ordre.
// → { publication } ou { erreurs }
// `origine` : "manuel" (bouton) ou "auto" (remplissage automatique, avec le
// coût et le nombre d'appels à Claude de sa génération).
export async function programmerCore({ prisma, id, format, ficheId = null, reference, candidat = null, titre = null, legende, credits = null, slides, verifierUrl = urlSlideValide, origine = "manuel", cout = 0, nbGenerations = 0 }) {
  const erreurs = [];
  if (!ID_PUBLICATION.test(String(id ?? ""))) erreurs.push("Identifiant de publication invalide.");
  if (!FORMATS_IG.includes(format)) erreurs.push(`Format inconnu : ${format}.`);
  if (!String(reference ?? "").trim()) erreurs.push("Référence manquante.");
  if (!Array.isArray(slides)) return { erreurs: [...erreurs, "Slides manquantes."] };
  erreurs.push(...controlerProgrammation({ legende, dimensions: slides.map((s) => ({ largeur: Number(s.largeur), hauteur: Number(s.hauteur) })) }));
  if (slides.length <= SLIDES_MAX) slides.forEach((s, i) => {
    if (!verifierUrl(s.url, id, i + 1)) erreurs.push(`Slide ${i + 1} : adresse inattendue.`);
  });
  if (erreurs.length) return { erreurs };
  const publication = await prisma.instagramPublication.create({
    data: {
      id,
      format,
      ficheId: Number.isInteger(ficheId) ? ficheId : null,
      reference: String(reference),
      candidat: candidat ? String(candidat).slice(0, 200) : null,
      titre: titre ? String(titre).slice(0, 300) : null,
      slides: slides.map((s) => s.url),
      legende: String(legende),
      credits: credits ? String(credits).slice(0, 10000) : null,
      ordre: await ordreFinDeFile(prisma),
      statut: "en_attente",
      origine: origine === "auto" ? "auto" : "manuel",
      cout: Number(cout) || 0,
      nbGenerations: Number.isInteger(nbGenerations) ? nbGenerations : 0,
    },
  });
  return { publication };
}
