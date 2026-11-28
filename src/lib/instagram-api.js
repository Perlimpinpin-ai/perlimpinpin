import { masquerSecrets } from "./instagram-jeton.js";

// Client minimal de l'API « Instagram API with Instagram Login » (hôte
// graph.instagram.com, version dans INSTAGRAM_API_VERSION). `fetch` et
// `attendre` sont remplaçables en test (scripts/instagram.test.js).
// Le jeton part dans le corps des POST (jamais dans une URL journalisée) ;
// les GET le portent en paramètre, et aucun message d'erreur ne sort d'ici
// sans passer par masquerSecrets().

export const HOTE = "https://graph.instagram.com";
export const VERSION_PAR_DEFAUT = "v23.0";
export const ATTENTE_INTERVALLE_MS = 5_000;
export const ATTENTE_MAX_MS = 120_000;

export class ErreurInstagram extends Error {
  constructor(message, { code = null } = {}) {
    super(message);
    this.code = code;
  }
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
      if (methode === "GET") {
        const qs = new URLSearchParams({ ...params, access_token: jeton });
        return await lire(await fetchFn(`${chemin.startsWith("http") ? chemin : `${base}${chemin}`}?${qs}`, { method: "GET" }), etape);
      }
      const corps = new URLSearchParams({ ...params, access_token: jeton });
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
      const r = await appeler("POST", `/${igId}/media`, { image_url: imageUrl, is_carousel_item: "true" }, "conteneur de slide");
      return r.id;
    },
    // Conteneur du carrousel.
    async creerCarrousel(enfants, legende) {
      const r = await appeler("POST", `/${igId}/media`, { media_type: "CAROUSEL", children: enfants.join(","), caption: legende }, "conteneur carrousel");
      return r.id;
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
      const r = await appeler("POST", `/${igId}/media_publish`, { creation_id: creationId }, "publication");
      return r.id;
    },
    async permalink(mediaId) {
      const r = await appeler("GET", `/${mediaId}`, { fields: "permalink" }, "lien du post");
      return r.permalink ?? null;
    },
    // { utilise, total } sur 24 h glissantes.
    async quota() {
      const r = await appeler("GET", `/${igId}/content_publishing_limit`, { fields: "quota_usage,config" }, "quota");
      const d = r?.data?.[0] ?? {};
      return { utilise: Number(d.quota_usage ?? 0), total: Number(d.config?.quota_total ?? 100) };
    },
    async rafraichirJeton(jetonActuel = jeton) {
      const qs = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: jetonActuel });
      try {
        return await lire(await fetchFn(`${HOTE}/refresh_access_token?${qs}`, { method: "GET" }), "renouvellement du jeton");
      } catch (error) {
        if (error instanceof ErreurInstagram) throw new ErreurInstagram(masquerSecrets(error.message, [jetonActuel, jeton]), { code: error.code });
        throw new ErreurInstagram(masquerSecrets(`renouvellement du jeton : ${error?.message ?? "erreur réseau"}`, [jetonActuel, jeton]));
      }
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
