-- PerlimpinpinGo ouvert aux adhérents du Club, avec des crédits.
-- Uniquement additif : deux tables NOUVELLES et deux colonnes facultatives sur
-- "LiveAnalyse". Aucune donnée existante n'est modifiée.
-- À appliquer AVANT de mettre en ligne le code qui l'utilise.

-- AlterTable
ALTER TABLE "LiveAnalyse" ADD COLUMN "adherentId" INTEGER,
ADD COLUMN "creditRef" TEXT;

-- CreateTable
CREATE TABLE "CreditMouvement" (
    "id" SERIAL NOT NULL,
    "adherentId" INTEGER,
    "delta" INTEGER NOT NULL,
    "motif" TEXT NOT NULL,
    "cle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditMouvement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AchatCredits" (
    "id" SERIAL NOT NULL,
    "adherentId" INTEGER,
    "credits" INTEGER NOT NULL,
    "montantCentimes" INTEGER NOT NULL,
    "checkoutIntentId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AchatCredits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LiveAnalyse_creditRef_key" ON "LiveAnalyse"("creditRef");

-- CreateIndex
CREATE INDEX "LiveAnalyse_adherentId_createdAt_idx" ON "LiveAnalyse"("adherentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CreditMouvement_cle_key" ON "CreditMouvement"("cle");

-- CreateIndex
CREATE INDEX "CreditMouvement_adherentId_createdAt_idx" ON "CreditMouvement"("adherentId", "createdAt");

-- CreateIndex
CREATE INDEX "CreditMouvement_motif_createdAt_idx" ON "CreditMouvement"("motif", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AchatCredits_checkoutIntentId_key" ON "AchatCredits"("checkoutIntentId");

-- CreateIndex
CREATE INDEX "AchatCredits_adherentId_createdAt_idx" ON "AchatCredits"("adherentId", "createdAt");

-- AddForeignKey
ALTER TABLE "LiveAnalyse" ADD CONSTRAINT "LiveAnalyse_adherentId_fkey" FOREIGN KEY ("adherentId") REFERENCES "Adherent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditMouvement" ADD CONSTRAINT "CreditMouvement_adherentId_fkey" FOREIGN KEY ("adherentId") REFERENCES "Adherent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AchatCredits" ADD CONSTRAINT "AchatCredits_adherentId_fkey" FOREIGN KEY ("adherentId") REFERENCES "Adherent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
