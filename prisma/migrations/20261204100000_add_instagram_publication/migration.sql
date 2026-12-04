-- Publication automatique des carrousels Instagram (branche instagram-auto).
-- Uniquement additif : DEUX nouvelles tables et trois index. Aucune table ni
-- colonne existante n'est modifiée, renommée ou supprimée.
-- SQL généré hors connexion par `prisma migrate diff --from-schema <schéma de
-- main> --to-schema prisma/schema.prisma --script` (pas de shadow database).
-- À appliquer par Arno, après son accord, en exécutant CE fichier tel quel
-- (éditeur SQL de Neon). PAS `prisma migrate deploy` : en production,
-- _prisma_migrations ne connaît pas 20261119100000_add_analyse_publie_le ni
-- 20261124100000_add_proposition_slug (appliquées à la main), deploy les
-- rejouerait. Jamais `migrate dev`.
-- CreateTable
CREATE TABLE "InstagramPublication" (
    "id" TEXT NOT NULL,
    "ficheId" INTEGER,
    "format" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "candidat" TEXT,
    "titre" TEXT,
    "slides" TEXT[],
    "legende" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'en_attente',
    "jourParis" DATE,
    "creneau" TEXT,
    "simulation" BOOLEAN NOT NULL DEFAULT false,
    "mediaId" TEXT,
    "permalink" TEXT,
    "erreur" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tenteLe" TIMESTAMP(3),
    "publieLe" TIMESTAMP(3),
    "slidesSupprimeesLe" TIMESTAMP(3),

    CONSTRAINT "InstagramPublication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstagramReglages" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "actif" BOOLEAN NOT NULL DEFAULT false,
    "activeLe" TIMESTAMP(3),
    "creneaux" TEXT[] DEFAULT ARRAY['10:00', '18:00']::TEXT[],
    "seuilAlerte" INTEGER NOT NULL DEFAULT 6,
    "alerteFileLe" TEXT,
    "majLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstagramReglages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InstagramPublication_statut_ordre_idx" ON "InstagramPublication"("statut", "ordre");

-- CreateIndex
CREATE INDEX "InstagramPublication_reference_idx" ON "InstagramPublication"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "InstagramPublication_jourParis_creneau_key" ON "InstagramPublication"("jourParis", "creneau");

