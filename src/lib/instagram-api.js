// Client minimal de l'API Instagram Graph (app Meta en « connexion unifiée »,
// jeton d'utilisateur système qui n'expire pas) : hôte graph.facebook.com,
// version dans INSTAGRAM_API_VERSION, compte INSTAGRAM_USER_ID, jeton
// INSTAGRAM_TOKEN (Production seulement). Pas de renouvellement, rien en base.
// `fetch` et `attendre` sont remplaçables en test (scripts/instagram.test.js).
//
// Le jeton part dans le corps des POST ; les GET le portent en paramètre.
// Aucun message d'erreur ne sort d'ici sans passer par masquerSecrets() :
// jamais de jeton dans les logs, la base, les e-mails ou les pages.

export const HOTE = "https://graph.facebook.com";
export const VERSION_PAR_DEFAUT = "v26.0";
export const ATTENTE_INTERVALLE_MS = 5_000;
export const ATTENTE_MAX_MS = 120_000;
// Code d'erreur Graph « jeton invalide ou expiré ».
export const CODE_JETON_INVALIDE = 190;

export class ErreurInstagram extends Error {
  constructor(message, { code = null } = {}) {
    super(message);
    this.code = code;
  }
}

export const erreurDeJeton = (error) => Number(error?.code) === CODE_JETON_INVALIDE;

// Retire de `texte` toute trace des secrets donnés (et des paramètres
// access_token=… d'une URL).
export function masquerSecrets(texte, secrets = []) {
  let s = String(texte ?? "");
  for (const secret of secrets) {
    if (secret && secret.length >= 8) s = s.split(secret).join("[jeton masqué]");
  }
  return s.replace(/(access_token=)(?!\[jeton masqué\])[^&\s"']+/gi, "$1[jeton masqué]");
}

// Configuration lue dans l'environnement → { jeton, igId, version } ou { manque }.
export function configInstagram(env = process.env) {
  const jeton = env.INSTAGRAM_TOKEN?.trim();
  const igId = env.INSTAGRAM_USER_ID?.trim();
  if (!jeton) return { manque: "INSTAGRAM_TOKEN absente" };
  if (!igId) return { manque: "INSTAGRAM_USER_ID absente" };
  return { jeton, igId, version: env.INSTAGRAM_API_VERSION?.trim() || VERSION_PAR_DEFAUT };
}

export function creerClientInstagram({ jeton, igId, version = VERSION_PAR_DEFAUT, fetch: fetchFn = globalThis.fetch, attendre = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const base = `${HOTE}/${version || VERSION_PAR_DEFAUT}`;
  const masquer = (t) => masquerSecrets(t, [jeton]);

  async function lire(reponse, etape) {
    let corps = null;
    try {
      corps = await reponse.json();
    } catch {
      // Corps illisible : on garde le statut HTTP.
    }
    if (!reponse.ok || corps?.error) {
      const e = corps?.error;
      const detail = e ? `${e.message ?? "erreur"}${e.code ? ` (code ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ""})` : ""}` : `HTTP ${reponse.status}`;
      throw new ErreurInstagram(masquer(`${etape} : ${detail}`), { code: e?.code ?? reponse.status });
    }
    return corps;
  }

  async function appeler(methode, chemin, params, etape) {
    try {
      const corps = new URLSearchParams({ ...params, access_token: jeton });
      if (methode === "GET") return await lire(await fetchFn(`${base}${chemin}?${corps}`, { method: "GET" }), etape);
      return await lire(await fetchFn(`${base}${chemin}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: corps }), etape);
    } catch (error) {
      if (error instanceof ErreurInstagram) throw error;
      // Erreur réseau : le message peut contenir l'URL (donc le jeton).
      throw new ErreurInstagram(masquer(`${etape} : ${error?.message ?? "erreur réseau"}`));
    }
  }

  return {
    // Conteneur d'une slide (élément de carrousel).
    async creerConteneurImage(imageUrl) {
      return (await appeler("POST", `/${igId}/media`, { image_url: imageUrl, is_carousel_item: "true" }, "conteneur de slide")).id;
    },
    // Conteneur du carrousel.
    async creerCarrousel(enfants, legende) {
      return (await appeler("POST", `/${igId}/media`, { media_type: "CAROUSEL", children: enfants.join(","), caption: legende }, "conteneur carrousel")).id;
    },
    async statutConteneur(id) {
      const r = await appeler("GET", `/${id}`, { fields: "status_code,status" }, "statut du conteneur");
      return { statusCode: r.status_code, status: r.status };
    },
    // Attend status_code = FINISHED (toutes les 5 s, 2 minutes au plus).
    async attendreConteneur(id, { intervalle = ATTENTE_INTERVALLE_MS, max = ATTENTE_MAX_MS } = {}) {
      for (let ecoule = 0; ; ecoule += intervalle) {
        const { statusCode, status } = await this.statutConteneur(id);
        if (statusCode === "FINISHED") return;
        if (statusCode === "ERROR" || statusCode === "EXPIRED") throw new ErreurInstagram(masquer(`conteneur ${statusCode}${status ? ` : ${status}` : ""}`));
        if (ecoule + intervalle > max) throw new ErreurInstagram(`conteneur pas prêt après ${Math.round(max / 1000)} s (dernier état : ${statusCode ?? "inconnu"})`);
        await attendre(intervalle);
      }
    },
    async publier(creationId) {
      return (await appeler("POST", `/${igId}/media_publish`, { creation_id: creationId }, "publication")).id;
    },
    async permalink(mediaId) {
      return (await appeler("GET", `/${mediaId}`, { fields: "permalink" }, "lien du post")).permalink ?? null;
    },
    // { utilise, total } sur 24 h glissantes.
    async quota() {
      const r = await appeler("GET", `/${igId}/content_publishing_limit`, { fields: "quota_usage,config" }, "quota");
      const d = r?.data?.[0] ?? {};
      return { utilise: Number(d.quota_usage ?? 0), total: Number(d.config?.quota_total ?? 100) };
    },
    // État du jeton : GET /<IG_ID>?fields=username.
    async compte() {
      return (await appeler("GET", `/${igId}`, { fields: "username" }, "vérification du jeton")).username ?? null;
    },
  };
}

// Publie un carrousel : conteneurs des slides, conteneur carrousel, attente,
// media_publish (sauf simulation), permalink.
// → { mediaId, permalink, conteneurId, simulation }
export async function publierCarrousel(client, { slides, legende, simulation = false, attente = {} }) {
  const enfants = [];
  for (const url of slides) enfants.push(await client.creerConteneurImage(url));
  const conteneurId = await client.creerCarrousel(enfants, legende);
  await client.attendreConteneur(conteneurId, attente);
  if (simulation) return { mediaId: null, permalink: null, conteneurId, simulation: true };
  const mediaId = await client.publier(conteneurId);
  let permalink = null;
  try {
    permalink = await client.permalink(mediaId);
  } catch {
    // Le post est parti : un lien manquant ne doit pas le faire passer en échec.
  }
  return { mediaId, permalink, conteneurId, simulation: false };
}
