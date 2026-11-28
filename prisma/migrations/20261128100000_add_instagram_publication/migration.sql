-- Publication automatique des carrousels Instagram (branche instagram-auto).
-- Uniquement additif : TROIS nouvelles tables et deux index. Aucune table ni
-- colonne existante n'est modifiée, renommée ou supprimée.
-- SQL généré hors connexion par `prisma migrate diff --from-schema <schéma de
-- main> --to-schema prisma/schema.prisma --script` (pas de shadow database).
-- À appliquer par Arno, après son accord, avec `npx prisma migrate deploy`
-- (jamais `migrate dev` sur la production).
-- Retour arrière : DROP TABLE "InstagramPublication"; DROP TABLE "InstagramReglages"; DROP TABLE "InstagramJeton";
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
    "heurePublication" TEXT NOT NULL DEFAULT '12:30',
    "seuilAlerte" INTEGER NOT NULL DEFAULT 3,
    "jourVerrouille" TEXT,
    "alerteFileLe" TEXT,
    "alerteJetonLe" TEXT,
    "majLe" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstagramReglages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstagramJeton" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "jetonChiffre" TEXT NOT NULL,
    "expireLe" TIMESTAMP(3),
    "renouveleLe" TIMESTAMP(3),
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstagramJeton_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InstagramPublication_statut_ordre_idx" ON "InstagramPublication"("statut", "ordre");

-- CreateIndex
CREATE INDEX "InstagramPublication_reference_idx" ON "InstagramPublication"("reference");

