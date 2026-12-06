import { ImageResponse } from "next/og";
import { HAUTEUR_SLIDE, LARGEUR_SLIDE } from "@/lib/carrousel";
import { policesCharteRS } from "@/lib/og-ressources";
import { elementSlideDetaille, PICTOS } from "./slides-detaille";
import { miseEnPageSlide } from "@/lib/mise-en-page-carrousel";
import { mesureurCarrousel } from "@/lib/metriques-polices";
import { CHEMIN_GRAIN, CHEMIN_PAPIER, cheminIllustrationTraitee, cheminVignetteNb, imageCandidatPrete, imagePrete } from "@/lib/images-carrousel";
import { dataUriPicto } from "@/lib/pictos-charte";
import { piedCarrousel } from "@/lib/carrousel-recit";

// Rendu PNG 1080 × 1350 d'une slide du carrousel détaillé, partagé par la
// route des images (./route.js) et par le remplissage automatique de la file
// Instagram (src/lib/instagram-remplissage-serveur.js) : même image des deux côtés.

// Images d'une slide du carrousel détaillé (data URI), toutes déjà prêtes
// (scripts/preparer-images-carrousel.js, scripts/detourer-candidats.py) :
// aucun traitement d'image ici. Grain du papier, pictogramme ; couverture :
// papier jaune déchiré, illustration déjà teintée et tramée, photo du
// candidat déjà détourée (noir et blanc, liseré blanc ; le grain est posé au
// rendu), sinon la silhouette grise de la charte (aucune photo préparée non écartée).
async function imagesDetaille(slide, candidat, couleur) {
  const couverture = slide.type === "couverture";
  const surCouleur = slide.type === "fin";
  const [grain, papier, portrait, illustration] = await Promise.all([
    imagePrete(CHEMIN_GRAIN),
    couverture ? imagePrete(CHEMIN_PAPIER) : null,
    couverture ? (slide.photo ? imageCandidatPrete({ detoure: slide.photo.fichier, vignette: cheminVignetteNb(candidat) }) : { silhouette: true }) : null,
    couverture && slide.illustration ? imagePrete(cheminIllustrationTraitee(slide.illustration.fichier)) : null,
  ]);
  return { grain, papier, candidat: portrait, illustration, picto: PICTOS[slide.type] ? dataUriPicto(PICTOS[slide.type], { taille: 6, fondSombre: surCouleur && !couleur.clair, couleur: surCouleur ? couleur.accent : couleur.accentCreme }) : null };
}

// `carrousel` : recitDe(proposition, analyse) (src/lib/carrousel-serveur.js) ;
// `slide` : une de ses slides. → ImageResponse (PNG).
export async function imageSlideDetaillee({ proposition, carrousel, slide, headers = {} }) {
  const { couleur, sujet } = carrousel;
  const images = await imagesDetaille(slide, proposition.candidat, couleur);
  return new ImageResponse(
    elementSlideDetaille({ slide, mise: miseEnPageSlide(slide, mesureurCarrousel()), couleur, images, candidatNom: proposition.candidat.nom, sujet, pied: piedCarrousel(proposition.candidat.nom, proposition.theme) }),
    { width: LARGEUR_SLIDE, height: HAUTEUR_SLIDE, fonts: await policesCharteRS(), headers },
  );
}
