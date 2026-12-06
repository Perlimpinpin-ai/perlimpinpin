-- AlterTable
ALTER TABLE "InstagramPublication" ADD COLUMN     "cout" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "nbGenerations" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "origine" TEXT NOT NULL DEFAULT 'manuel';

-- AlterTable
ALTER TABLE "InstagramReglages" ADD COLUMN     "alertePlafondLe" TEXT,
ADD COLUMN     "alerteStockBasLe" TEXT,
ADD COLUMN     "alerteStockLe" TEXT,
ADD COLUMN     "coutJour" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "generationsCompte" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "generationsJour" TEXT,
ADD COLUMN     "generationsMaxParJour" INTEGER NOT NULL DEFAULT 6,
ADD COLUMN     "remplissageAuto" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reserveCible" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "vetoEnvoyeLe" TEXT;

-- CreateTable
CREATE TABLE "InstagramFicheIgnoree" (
    "id" TEXT NOT NULL,
    "ficheId" INTEGER NOT NULL,
    "candidat" TEXT,
    "titre" TEXT,
    "raison" TEXT NOT NULL,
    "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstagramFicheIgnoree_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InstagramFicheIgnoree_ficheId_key" ON "InstagramFicheIgnoree"("ficheId");

