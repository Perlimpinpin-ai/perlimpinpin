-- Publications X en quatre formats (branche x-quatre-formats).
-- Uniquement additif : quatre colonnes ajoutées, un index, trois valeurs par
-- défaut changées. Aucune table ni colonne n'est renommée ou supprimée.
-- Les lignes existantes de TweetLongPublication (tweets longs déjà validés
-- ou publiés) reçoivent format = 'tweet_long' par la valeur par défaut.
-- Partie 1 générée hors connexion par `prisma migrate diff --from-schema
-- <schéma de origin/main> --to-schema prisma/schema.prisma --script` (pas de
-- shadow database, jamais `migrate dev`).
-- À appliquer par Arno, après son accord, en exécutant CE fichier tel quel
-- (éditeur SQL de Neon) : d'abord sur la branche de test, puis en
-- production, AVANT la fusion. PAS `prisma migrate deploy`.

-- ─── Partie 1 : schéma (prisma migrate diff) ─────────────────────────────────

-- AlterTable
ALTER TABLE "TweetLongPublication" ADD COLUMN     "format" TEXT NOT NULL DEFAULT 'tweet_long',
ADD COLUMN     "tweetsFil" JSONB;

-- AlterTable
ALTER TABLE "TweetLongReglages" ADD COLUMN     "imagesFormats" JSONB NOT NULL DEFAULT '{"tweet_long": false, "carte": true, "chiffre": true, "tient": true}',
ADD COLUMN     "poidsFormats" JSONB NOT NULL DEFAULT '{"tweet_long": 25, "carte": 25, "chiffre": 25, "tient": 25}',
ALTER COLUMN "creneaux" SET DEFAULT ARRAY['08:30', '12:30', '18:00', '21:00']::TEXT[],
ALTER COLUMN "reserveCible" SET DEFAULT 12,
ALTER COLUMN "seuilAlerte" SET DEFAULT 8;

-- CreateIndex
CREATE INDEX "TweetLongPublication_ficheId_format_idx" ON "TweetLongPublication"("ficheId", "format");

-- ─── Partie 2 : la ligne de réglages existante (écrite à la main) ────────────
-- Nouveaux créneaux (4 par jour), réserve cible 12 (3 jours), seuil 8 (2 jours).
-- Remplace les créneaux actuels (10:00 et 18:00) : modifiables ensuite sur
-- /test/tweets. Ne touche ni à l'interrupteur « actif » ni au plafond.
UPDATE "TweetLongReglages"
SET "creneaux" = ARRAY['08:30', '12:30', '18:00', '21:00']::TEXT[],
    "reserveCible" = 12,
    "seuilAlerte" = 8
WHERE "id" = 1;
