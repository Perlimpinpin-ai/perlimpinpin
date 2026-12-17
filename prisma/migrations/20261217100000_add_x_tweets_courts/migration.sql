-- Publications X : format « court », 3 tweets courts par jour (branche x-tweets-courts).
-- Uniquement additif : sept colonnes ajoutées, une valeur par défaut changée.
-- Aucune table ni colonne n'est renommée ou supprimée.
--   - TweetLongPublication.variante : variante du tweet court (verdict,
--     chiffre, manque), gardée pour « Régénérer » (même variante), « Autre
--     variante », les étiquettes et l'e-mail ; NULL pour les autres formats.
--     Le format « court » lui-même va dans la colonne `format` existante.
--   - TweetLongReglages : créneaux courts, poids des variantes, case « lien
--     en réponse », réserve cible et seuil des tweets courts, délai entre deux
--     publications d'une même fiche. La ligne existante (id = 1) reçoit les
--     valeurs par défaut à l'ajout des colonnes.
-- Partie 1 générée hors connexion par `prisma migrate diff --from-schema
-- <schéma de origin/main> --to-schema prisma/schema.prisma --script` (pas de
-- shadow database, jamais `migrate dev`).
-- À appliquer par Arno, après son accord, en exécutant CE fichier tel quel
-- (éditeur SQL de Neon) : d'abord sur la branche de test, puis en
-- production, AVANT la fusion. PAS `prisma migrate deploy`.

-- ─── Partie 1 : schéma (prisma migrate diff) ─────────────────────────────────

-- AlterTable
ALTER TABLE "TweetLongPublication" ADD COLUMN     "variante" TEXT;

-- AlterTable
ALTER TABLE "TweetLongReglages" ADD COLUMN     "creneauxCourts" TEXT[] DEFAULT ARRAY['10:30', '15:00', '19:30']::TEXT[],
ADD COLUMN     "joursEntreFiche" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "lienEnReponseCourt" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "poidsVariantesCourt" JSONB NOT NULL DEFAULT '{"verdict": 33, "chiffre": 33, "manque": 33}',
ADD COLUMN     "reserveCibleCourt" INTEGER NOT NULL DEFAULT 9,
ADD COLUMN     "seuilAlerteCourt" INTEGER NOT NULL DEFAULT 6,
ALTER COLUMN "plafondGenerationsJour" SET DEFAULT 11;

-- ─── Partie 2 : la ligne de réglages existante (écrite à la main) ────────────
-- Plafond d'appels à Claude par jour : 8 → 11 (3 tweets courts par jour).
-- Seulement s'il vaut encore 8 (un plafond réglé autrement sur /test/tweets
-- n'est pas touché). Ne touche ni à l'interrupteur « actif » ni aux créneaux.
UPDATE "TweetLongReglages"
SET "plafondGenerationsJour" = 11
WHERE "id" = 1 AND "plafondGenerationsJour" = 8;
