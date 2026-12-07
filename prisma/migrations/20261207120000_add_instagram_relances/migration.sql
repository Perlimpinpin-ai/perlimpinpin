-- Relances ciblées du remplissage automatique Instagram (textes trop longs),
-- comptées à part des générations complètes : plafond (12 par jour) et compteur du jour de Paris.
ALTER TABLE "InstagramReglages"
ADD COLUMN     "relancesMaxParJour" INTEGER NOT NULL DEFAULT 12,
ADD COLUMN     "relancesJour" TEXT,
ADD COLUMN     "relancesCompte" INTEGER NOT NULL DEFAULT 0;
