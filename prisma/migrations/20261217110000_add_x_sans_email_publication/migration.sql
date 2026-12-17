-- Plus d'e-mail à chaque publication X (branche x-sans-email-publication).
-- Uniquement additif. Généré par prisma migrate diff (schéma de main → schéma de la branche).

-- Avertissement « aucun post ne respectait les règles » : pastille de l'historique de /test/tweets.
ALTER TABLE "TweetLongPublication" ADD COLUMN     "avertissement" TEXT;

-- Case « E-mail à chaque publication » (décochée par défaut).
ALTER TABLE "TweetLongReglages" ADD COLUMN     "emailChaquePublication" BOOLEAN NOT NULL DEFAULT false;
