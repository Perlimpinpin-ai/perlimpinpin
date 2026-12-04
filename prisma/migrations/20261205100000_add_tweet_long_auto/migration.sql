-- Tweet long automatique sur X (branche tweet-long-auto).
-- Uniquement additif : TROIS nouvelles tables et trois index. Aucune table ni
-- colonne existante n'est modifiée, renommée ou supprimée.
-- SQL généré hors connexion par `prisma migrate diff --from-schema <schéma de
-- origin/main> --to-schema prisma/schema.prisma --script` (pas de shadow
-- database, jamais `migrate dev`).
-- À appliquer par Arno, après son accord, en exécutant CE fichier tel quel
-- (éditeur SQL de Neon) : d'abord sur la branche de test preview-club-ouvert,
-- puis en production. PAS `prisma migrate deploy` (voir la migration
-- 20261204100000_add_instagram_publication : deploy rejouerait des
-- migrations appliquées à la main).

-- CreateTable
CREATE TABLE "TweetLongPublication" (
    "id" TEXT NOT NULL,
    "ficheId" INTEGER,
    "candidat" TEXT,
    "titre" TEXT,
    "corps" TEXT NOT NULL DEFAULT '',
    "texte" TEXT NOT NULL DEFAULT '',
    "imageUrl" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'propose',
    "ordre" INTEGER,
    "avertissements" JSONB,
    "cout" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "nbGenerations" INTEGER NOT NULL DEFAULT 0,
    "jourParis" DATE,
    "creneau" TEXT,
    "bufferPostId" TEXT,
    "lienX" TEXT,
    "sansImage" BOOLEAN NOT NULL DEFAULT false,
    "erreur" TEXT,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valideLe" TIMESTAMP(3),
    "tenteLe" TIMESTAMP(3),
    "publieLe" TIMESTAMP(3),

    CONSTRAINT "TweetLongPublication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TweetLongFicheIgnoree" (
    "ficheId" INTEGER NOT NULL,
    "candidat" TEXT,
    "titre" TEXT,
    "raison" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TweetLongFicheIgnoree_pkey" PRIMARY KEY ("ficheId")
);

-- CreateTable
CREATE TABLE "TweetLongReglages" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "actif" BOOLEAN NOT NULL DEFAULT false,
    "activeLe" TIMESTAMP(3),
    "creneaux" TEXT[] DEFAULT ARRAY['10:00', '18:00']::TEXT[],
    "reserveCible" INTEGER NOT NULL DEFAULT 6,
    "seuilAlerte" INTEGER NOT NULL DEFAULT 6,
    "plafondGenerationsJour" INTEGER NOT NULL DEFAULT 8,
    "generationsJour" TEXT,
    "generationsCompte" INTEGER NOT NULL DEFAULT 0,
    "alertePropositionsLe" TEXT,
    "alerteReserveLe" TEXT,
    "alerteStockLe" TEXT,
    "majLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TweetLongReglages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TweetLongPublication_statut_ordre_idx" ON "TweetLongPublication"("statut", "ordre");

-- CreateIndex
CREATE INDEX "TweetLongPublication_ficheId_idx" ON "TweetLongPublication"("ficheId");

-- CreateIndex
CREATE UNIQUE INDEX "TweetLongPublication_jourParis_creneau_key" ON "TweetLongPublication"("jourParis", "creneau");

