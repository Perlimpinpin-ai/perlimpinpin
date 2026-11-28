import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Jeton d'accès Instagram chiffré en base (table InstagramJeton, une ligne
// id = 1). AES-256-GCM, clé de 32 octets dans INSTAGRAM_TOKEN_KEY (64
// caractères hexadécimaux, ou 32 octets en base64). Au premier lancement, le
// jeton est lu dans INSTAGRAM_TOKEN puis enregistré chiffré.
// Le jeton n'apparaît JAMAIS dans les logs, les messages d'erreur ou la page :
// masquerSecrets() nettoie tout message qui sort d'ici.
// Testé par scripts/instagram.test.js.

// Clé (Buffer de 32 octets) ou null si absente / illisible.
export function cleDepuisEnv(env = process.env) {
  const brute = env.INSTAGRAM_TOKEN_KEY?.trim();
  if (!brute) return null;
  if (/^[0-9a-f]{64}$/i.test(brute)) return Buffer.from(brute, "hex");
  try {
    const b = Buffer.from(brute, "base64");
    return b.length === 32 ? b : null;
  } catch {
    return null;
  }
}

// "iv.tag.chiffré" (base64url).
export function chiffrer(texte, cle) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", cle, iv);
  const chiffre = Buffer.concat([c.update(String(texte), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), chiffre].map((b) => b.toString("base64url")).join(".");
}

export function dechiffrer(paquet, cle) {
  const [iv, tag, chiffre] = String(paquet).split(".").map((s) => Buffer.from(s, "base64url"));
  if (!iv?.length || !tag?.length || !chiffre) throw new Error("jeton chiffré illisible");
  const d = createDecipheriv("aes-256-gcm", cle, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(chiffre), d.final()]).toString("utf8");
}

// Retire de `texte` toute trace des secrets donnés (et des paramètres
// access_token=… d'une URL), pour les logs et les messages d'erreur.
export function masquerSecrets(texte, secrets = []) {
  let s = String(texte ?? "");
  for (const secret of secrets) {
    if (secret && secret.length >= 8) s = s.split(secret).join("[jeton masqué]");
  }
  return s.replace(/(access_token=)(?!\[jeton masqué\])[^&\s"']+/gi, "$1[jeton masqué]");
}

export class ErreurJeton extends Error {}

// Jeton en clair (uniquement en mémoire, pour l'appel à l'API) et sa ligne.
// Crée la ligne chiffrée à partir de INSTAGRAM_TOKEN si elle n'existe pas.
export async function lireJeton({ prisma, env = process.env }) {
  const cle = cleDepuisEnv(env);
  if (!cle) throw new ErreurJeton("INSTAGRAM_TOKEN_KEY absente ou illisible (64 caractères hexadécimaux attendus).");
  let ligne = await prisma.instagramJeton.findUnique({ where: { id: 1 } });
  if (!ligne) {
    const initial = env.INSTAGRAM_TOKEN?.trim();
    if (!initial) throw new ErreurJeton("Aucun jeton enregistré et INSTAGRAM_TOKEN absente.");
    try {
      ligne = await prisma.instagramJeton.create({ data: { id: 1, jetonChiffre: chiffrer(initial, cle) } });
    } catch (error) {
      // Créée entre-temps par un autre passage du robot : on la relit.
      if (error?.code !== "P2002") throw new ErreurJeton("Enregistrement du jeton impossible.");
      ligne = await prisma.instagramJeton.findUnique({ where: { id: 1 } });
    }
  }
  try {
    return { jeton: dechiffrer(ligne.jetonChiffre, cle), ligne };
  } catch {
    throw new ErreurJeton("Jeton enregistré indéchiffrable (INSTAGRAM_TOKEN_KEY a-t-elle changé ?).");
  }
}

// Infos affichables (jamais le jeton) : { present, expireLe, renouveleLe }.
export async function etatJeton({ prisma, env = process.env }) {
  const ligne = await prisma.instagramJeton.findUnique({ where: { id: 1 }, select: { expireLe: true, renouveleLe: true } });
  return { present: Boolean(ligne) || Boolean(env.INSTAGRAM_TOKEN?.trim()), enregistre: Boolean(ligne), expireLe: ligne?.expireLe ?? null, renouveleLe: ligne?.renouveleLe ?? null };
}

export const JOURS_ALERTE_JETON = 10;

// Le jeton expire-t-il dans moins de 10 jours ?
export function jetonBientotExpire(expireLe, maintenant = new Date()) {
  if (!expireLe) return false;
  return new Date(expireLe).getTime() - maintenant.getTime() < JOURS_ALERTE_JETON * 24 * 3600 * 1000;
}

// Renouvellement (GET refresh_access_token) et enregistrement chiffré.
export async function renouvelerJeton({ prisma, env = process.env, client, maintenant = new Date() }) {
  const cle = cleDepuisEnv(env);
  const { jeton } = await lireJeton({ prisma, env });
  const r = await client.rafraichirJeton(jeton);
  if (!r?.access_token) throw new ErreurJeton("Réponse de renouvellement sans jeton.");
  const expireLe = Number.isFinite(Number(r.expires_in)) ? new Date(maintenant.getTime() + Number(r.expires_in) * 1000) : null;
  await prisma.instagramJeton.update({ where: { id: 1 }, data: { jetonChiffre: chiffrer(r.access_token, cle), expireLe, renouveleLe: maintenant } });
  return { expireLe };
}
