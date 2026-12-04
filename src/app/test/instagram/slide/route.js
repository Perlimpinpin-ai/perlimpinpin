import sharp from "sharp";
import { put } from "@vercel/blob";
import { isEditor } from "@/lib/test-auth";
import { SLIDES_MAX } from "@/lib/instagram-controles";
import { ID_PUBLICATION, cheminBlob, convertirSlide } from "@/lib/instagram-programmation";

// Bouton « Programmer sur Instagram » (/test/reseaux) : reçoit UNE slide
// (l'image telle que l'affiche la page), la convertit en JPEG 1080×1350
// sRGB qualité 90 (seul format accepté par l'API Instagram) et la dépose sur
// Vercel Blob en accès public : instagram/<id-publication>/<n>.jpg.
// Une requête par slide : chacune reste sous la limite de 4,5 Mo de Vercel.
// Réservée au mode édition de /test. Rien n'est écrit en base ici.
// La route est SOUS /test (et non sous /api) parce que le cookie d'édition
// ppp_test_edit est posé avec path: "/test" (src/app/test/actions.js) : hors
// de /test, le navigateur ne l'envoie pas et isEditor() refuse toujours.

export const runtime = "nodejs";
export const maxDuration = 60;

const OCTETS_MAX_ENTREE = 4 * 1024 * 1024;

export async function POST(request) {
  if (!(await isEditor())) return Response.json({ erreur: "Mode édition requis." }, { status: 401 });
  if (!process.env.BLOB_READ_WRITE_TOKEN) return Response.json({ erreur: "BLOB_READ_WRITE_TOKEN absente : dépôt impossible." }, { status: 503 });
  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  const n = Number(url.searchParams.get("n"));
  if (!ID_PUBLICATION.test(id) || !Number.isInteger(n) || n < 1 || n > SLIDES_MAX) return Response.json({ erreur: "Paramètres invalides." }, { status: 400 });

  const entree = Buffer.from(await request.arrayBuffer());
  if (!entree.length || entree.length > OCTETS_MAX_ENTREE) return Response.json({ erreur: `Slide ${n} : image vide ou de plus de 4 Mo.` }, { status: 413 });
  try {
    const { jpeg, largeur, hauteur, octets } = await convertirSlide(sharp, entree);
    const blob = await put(cheminBlob(id, n), jpeg, { access: "public", contentType: "image/jpeg", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 31_536_000 });
    return Response.json({ url: blob.url, largeur, hauteur, octets });
  } catch (error) {
    console.error(`[instagram] slide ${n} : conversion ou dépôt impossible : ${error?.message}`);
    return Response.json({ erreur: `Slide ${n} : conversion ou dépôt impossible (${error?.message ?? "erreur"}).` }, { status: 500 });
  }
}
