import CreditsPhotos from "@/components/CreditsPhotos";
import { prisma } from "@/lib/prisma";
import { publicationsCredits } from "@/lib/credits-photos";

// Page publique (indexable) des crédits photos des carrousels Instagram :
// rien n'est crédité sur les posts, la slide de fin renvoie ici
// (« Crédits photos : perlimpinpin.ai/credits-photos »). Construite à partir
// des publications au statut « publie » (hors simulations) et du credits.txt
// gardé avec chacune (InstagramPublication.credits).
export const revalidate = 3600;

export const metadata = {
  title: "Crédits photos — Perlimpinpin",
  description: "Auteur, licence et source des images utilisées dans les carrousels Instagram de Perlimpinpin.",
  alternates: { canonical: "/credits-photos" },
};

async function publicationsPubliees() {
  try {
    return await prisma.instagramPublication.findMany({
      where: { statut: "publie", simulation: false },
      orderBy: { publieLe: "desc" },
      select: { id: true, titre: true, candidat: true, format: true, publieLe: true, jourParis: true, credits: true, permalink: true },
    });
  } catch (error) {
    console.error("[credits-photos] lecture des publications :", error?.code ?? error?.message);
    return [];
  }
}

export default async function CreditsPhotosPage() {
  return <CreditsPhotos publications={publicationsCredits(await publicationsPubliees())} />;
}
