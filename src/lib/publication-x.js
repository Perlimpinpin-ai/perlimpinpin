// Publication d’un tweet ou d’un fil sur X par Buffer (plan gratuit), en « publier
// maintenant ». Seul fichier qui parle à Buffer : pour changer d'outil
// (Typefully…), on ne remplace que publierTweet, publierFil et etatPublicationX.
//
// API Buffer (documentation developers.buffer.com, lue le 4 décembre 2026) :
//   - GraphQL, POST https://api.buffer.com, « Authorization: Bearer <clé> » ;
//   - organisations : query { account { organizations { id } } } ;
//   - canaux : channels(input: { organizationId }) { id service isDisconnected isLocked } ;
//   - image : téléversée d'abord depuis son URL publique,
//     POST https://uploads.buffer.com/uploads/url (« Prefer: wait=30 ») → asset { id, status } ;
//   - post : createPost(input: { channelId, text, schedulingType: automatic,
//     mode: shareNow, assets: [{ image: { id } }] }) ; texte seul : assets: []
//     (champ déclaré non nul dans le schéma : une liste vide est valide) ;
//   - fil (relu le 6 décembre 2026, examples/create-threaded-post) : UN SEUL
//     createPost, metadata: { twitter: { thread: [{ text, assets }, …] } },
//     chaque tweet du fil (le premier compris) dans `thread`, `text` égal au
//     premier ; l'image est jointe au premier élément du fil seulement ;
//     si Buffer refuse le mode shareNow, repli documenté : brouillon
//     (saveToDraft) puis publishPostNow(input: { id }) ;
//   - lien du tweet : Post.externalLink, relu par post(input: { id }) quand il
//     n'est pas encore connu ;
//   - erreurs : HTTP 401, ou HTTP 200 avec errors[].extensions.code
//     UNAUTHORIZED / FORBIDDEN, ou une erreur typée (UnauthorizedError…).
//
//   - limites (guides/api-limits.html, relue le 17 décembre 2026) : requêtes
//     GraphQL comptées (150 / 15 min, 600 / 24 h, 1 000 par canal sur
//     30 jours en plan gratuit) ; les téléversements d'image ne comptent pas.
//     Une publication coûte 3 requêtes (organisations, canaux, createPost),
//     4 si le lien du tweet doit être relu (UNE relecture au plus depuis le
//     format court : 7 publications par jour × 4 × 30 jours = 840, sous les
//     1 000) ; un fil aussi (un seul createPost, lien en réponse compris).
//
// La clé n'apparaît jamais dans un message d'erreur, un log ou une page
// (masquerSecrets). Testé sans réseau par scripts/tweet-long-auto.test.js et
// scripts/x-quatre-formats.test.js.

export const URL_API_BUFFER = "https://api.buffer.com";
export const URL_UPLOAD_BUFFER = "https://uploads.buffer.com/uploads/url";
export const LIEN_TABLEAU_BUFFER = "https://publish.buffer.com";
// Une seule relecture du lien (limite Buffer de 1 000 requêtes sur 30 jours,
// voir plus haut) : sans lien après 3 secondes, l'e-mail renvoie au tableau
// de bord Buffer.
export const RELECTURES_LIEN = 1;

export function configPublicationX(env = process.env) {
  const cle = env.BUFFER_API_KEY?.trim();
  const canal = env.BUFFER_CHANNEL_ID_X?.trim();
  if (!cle) return { manque: "BUFFER_API_KEY absente (Vercel, Production)" };
  if (!canal) return { manque: "BUFFER_CHANNEL_ID_X absente (Vercel, Production)" };
  return { cle, canal };
}

export function masquerSecrets(texte, secrets = []) {
  let t = String(texte ?? "");
  for (const s of secrets.filter((x) => x && x.length >= 6)) t = t.split(s).join("***");
  return t.replace(/Bearer\s+[\w.\-~+/=]+/gi, "Bearer ***");
}

// Erreur Buffer ; `auth` : clé invalide, canal introuvable, déconnecté ou verrouillé.
export class ErreurPublicationX extends Error {
  constructor(message, { auth = false, image = false } = {}) {
    super(message);
    this.name = "ErreurPublicationX";
    this.auth = auth;
    this.image = image;
  }
}

export const erreurAuthentification = (e) => Boolean(e?.auth);

const CODES_AUTH = new Set(["UNAUTHORIZED", "FORBIDDEN"]);
const TYPES_AUTH = new Set(["UnauthorizedError"]);

function client({ cle, fetch: fetchFn = globalThis.fetch }) {
  const masquer = (t) => masquerSecrets(t, [cle]);

  async function graphql(query, variables = {}) {
    let reponse;
    try {
      reponse = await fetchFn(URL_API_BUFFER, { method: "POST", headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" }, body: JSON.stringify({ query, variables }) });
    } catch (error) {
      throw new ErreurPublicationX(masquer(`Buffer injoignable : ${error?.message ?? "erreur réseau"}`));
    }
    if (reponse.status === 401 || reponse.status === 403) throw new ErreurPublicationX(`Buffer : clé refusée (HTTP ${reponse.status}).`, { auth: true });
    if (reponse.status === 429) throw new ErreurPublicationX("Buffer : limite de requêtes atteinte (HTTP 429).");
    let json = null;
    try {
      json = await reponse.json();
    } catch {
      throw new ErreurPublicationX(`Buffer : réponse illisible (HTTP ${reponse.status}).`);
    }
    const erreur = json?.errors?.[0];
    if (erreur) {
      const code = erreur.extensions?.code ?? "";
      throw new ErreurPublicationX(masquer(`Buffer : ${erreur.message ?? "erreur"}${code ? ` (${code})` : ""}`), { auth: CODES_AUTH.has(code) });
    }
    if (!reponse.ok) throw new ErreurPublicationX(`Buffer : HTTP ${reponse.status}.`);
    return json?.data ?? {};
  }

  // Canal X : organisation, état de connexion. Lecture légère (2 requêtes).
  async function canal(idCanal) {
    const data = await graphql("query { account { organizations { id } } }");
    for (const { id: organizationId } of data?.account?.organizations ?? []) {
      // Identifiant en littéral (chaîne JSON, valide en GraphQL) : le nom du type
      // scalaire de organizationId n'est pas donné par la documentation.
      const r = await graphql(`query { channels(input: { organizationId: ${JSON.stringify(String(organizationId))} }) { id name service isDisconnected isLocked } }`);
      const c = (r?.channels ?? []).find((x) => x.id === idCanal);
      if (c) return { ...c, organizationId };
    }
    throw new ErreurPublicationX("Canal X introuvable dans Buffer (BUFFER_CHANNEL_ID_X ?).", { auth: true });
  }

  // Image depuis son URL publique → identifiant d'asset prêt, sinon erreur `image`.
  async function televerser(url, organizationId) {
    let reponse;
    try {
      reponse = await fetchFn(URL_UPLOAD_BUFFER, {
        method: "POST",
        headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json", Prefer: "wait=30" },
        body: JSON.stringify({ url, metadata: { name: "carte-score.png", organizationId } }),
      });
    } catch (error) {
      throw new ErreurPublicationX(masquer(`image : Buffer injoignable (${error?.message ?? "erreur réseau"})`), { image: true });
    }
    if (reponse.status === 401 || reponse.status === 403) throw new ErreurPublicationX(`Buffer : clé refusée au téléversement (HTTP ${reponse.status}).`, { auth: true });
    const json = await reponse.json().catch(() => null);
    const asset = json?.asset ?? json?.data ?? json;
    if (reponse.status === 200 && asset?.id && (asset.status ?? "ready") === "ready") return asset.id;
    const detail = reponse.status === 202 ? "toujours en traitement après 30 s" : masquer(json?.message ?? json?.error ?? `HTTP ${reponse.status}`);
    throw new ErreurPublicationX(`image refusée par Buffer : ${detail}`, { image: true });
  }

  const CHAMPS_POST = "id status externalLink error { message }";
  const SUITE = `... on PostActionSuccess { post { ${CHAMPS_POST} } } ... on MutationError { __typename message }`;

  function resultatMutation(r, nom) {
    const p = r?.[nom];
    if (p?.post) return p.post;
    const type = p?.__typename ?? "";
    throw new ErreurPublicationX(masquer(`Buffer refuse le post : ${p?.message ?? "réponse inattendue"}${type ? ` (${type})` : ""}`), { auth: TYPES_AUTH.has(type) });
  }

  // `fil` : textes des tweets 2 et suivants (fil X) ; l'image va sur le premier.
  async function creerPost({ canal: channelId, texte, fil = null, assetId, mode }) {
    const assets = assetId ? [{ image: { id: assetId } }] : [];
    const contenu = fil?.length ? { assets: [], metadata: { twitter: { thread: [{ text: texte, assets }, ...fil.map((t) => ({ text: t, assets: [] }))] } } } : { assets };
    const input = { channelId, text: texte, schedulingType: "automatic", ...(mode === "brouillon" ? { mode: "addToQueue", saveToDraft: true } : { mode: "shareNow" }), ...contenu };
    const r = await graphql(`mutation Creer($input: CreatePostInput!) { createPost(input: $input) { ${SUITE} } }`, { input });
    return resultatMutation(r, "createPost");
  }

  async function publierMaintenant(id) {
    const r = await graphql(`mutation Publier($id: PostId!) { publishPostNow(input: { id: $id }) { ${SUITE} } }`, { id });
    return resultatMutation(r, "publishPostNow");
  }

  async function lirePost(id) {
    const r = await graphql(`query Post($id: PostId!) { post(input: { id: $id }) { ${CHAMPS_POST} } }`, { id });
    return r?.post ?? null;
  }

  return { graphql, canal, televerser, creerPost, publierMaintenant, lirePost, masquer };
}

const refusDuMode = (e) => !e.auth && /shareNow|\bmode\b|ShareMode/i.test(e.message);
const refusImage = (e) => !e.auth && /image|asset|media/i.test(e.message);

// Publie `texte` sur X (et, pour un fil, les tweets de `fil` en réponses
// successives), image jointe au premier tweet si possible.
// → { bufferPostId, lienX (premier tweet), statut, sansImage, raisonSansImage }
// Lève ErreurPublicationX (erreurAuthentification(e) : clé ou canal).
async function publierPost({ texte, fil = null, imageUrl = null }, { env = process.env, fetch: fetchFn = globalThis.fetch, attendre = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const config = configPublicationX(env);
  if (config.manque) throw new ErreurPublicationX(config.manque, { auth: true });
  const b = client({ cle: config.cle, fetch: fetchFn });
  const c = await b.canal(config.canal);
  if (c.isDisconnected) throw new ErreurPublicationX("Compte X déconnecté de Buffer : reconnectez-le dans Buffer.", { auth: true });
  if (c.isLocked) throw new ErreurPublicationX("Canal X verrouillé dans Buffer (plan gratuit ?) : impossible d’y publier.", { auth: true });

  let assetId = null;
  let raisonSansImage = null;
  if (imageUrl) {
    try {
      assetId = await b.televerser(imageUrl, c.organizationId);
    } catch (error) {
      if (error.auth) throw error;
      raisonSansImage = error.message;
    }
  }

  const envoyer = async (avecImage) => {
    try {
      return await b.creerPost({ canal: config.canal, texte, fil, assetId: avecImage ? assetId : null, mode: "maintenant" });
    } catch (error) {
      if (!refusDuMode(error)) throw error;
      const brouillon = await b.creerPost({ canal: config.canal, texte, fil, assetId: avecImage ? assetId : null, mode: "brouillon" });
      return b.publierMaintenant(brouillon.id);
    }
  };

  let post;
  try {
    post = await envoyer(Boolean(assetId));
  } catch (error) {
    if (!assetId || !refusImage(error)) throw error;
    raisonSansImage = error.message;
    assetId = null;
    post = await envoyer(false);
  }

  // Lien du tweet : relu quelques fois si Buffer ne l'a pas encore.
  for (let i = 0; i < RELECTURES_LIEN && post && !post.externalLink && post.status !== "error"; i++) {
    await attendre(3000);
    post = (await b.lirePost(post.id).catch(() => null)) ?? post;
  }
  if (post?.status === "error") throw new ErreurPublicationX(b.masquer(`X a refusé le post : ${post.error?.message ?? "raison inconnue"}`));
  return { bufferPostId: post.id, lienX: post.externalLink ?? null, statut: post.status ?? null, sansImage: !assetId && Boolean(imageUrl), raisonSansImage };
}

// Un tweet (texte seul si imageUrl est null).
export async function publierTweet({ texte, imageUrl = null }, options = {}) {
  return publierPost({ texte, imageUrl }, options);
}

// Un fil : `tweets` dans l'ordre (le premier porte l'image), un seul createPost.
export async function publierFil({ tweets, imageUrl = null }, options = {}) {
  const liste = (Array.isArray(tweets) ? tweets : []).map((t) => String(t ?? "").trim());
  if (liste.length < 2 || liste.some((t) => !t)) throw new ErreurPublicationX("Fil incomplet : au moins deux tweets non vides.");
  return publierPost({ texte: liste[0], fil: liste.slice(1), imageUrl }, options);
}

// État pour /test/tweets : « connecte » | « probleme » | « absent », sans la clé.
export async function etatPublicationX({ env = process.env, fetch: fetchFn = globalThis.fetch } = {}) {
  const config = configPublicationX(env);
  if (config.manque) return { etat: "absent", detail: config.manque };
  try {
    const c = await client({ cle: config.cle, fetch: fetchFn }).canal(config.canal);
    if (c.isDisconnected) return { etat: "probleme", detail: "Compte X déconnecté de Buffer." };
    if (c.isLocked) return { etat: "probleme", detail: "Canal X verrouillé dans Buffer." };
    return { etat: "connecte", detail: c.name ? `@${String(c.name).replace(/^@/, "")}` : null };
  } catch (error) {
    return { etat: "probleme", detail: masquerSecrets(error?.message ?? "erreur", [config.cle]).slice(0, 300) };
  }
}
