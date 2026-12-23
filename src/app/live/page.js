import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getGoUser } from "@/lib/go-auth";
import {
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  getCandidatsForSelect,
  getLiveCandidatCounts,
  getLiveDossiers,
  getRecentLiveAnalyses,
  searchLiveAnalyses,
} from "@/lib/live-history";
import { SCOPE_COOKIE_NAME, normalizeScope } from "@/lib/live-scope";
import { LIVE_THEME_SLUGS, liveThemeLabel } from "@/lib/live-themes";
import { loginUrl } from "@/lib/live-redirect";
import LiveHome from "./LiveHome";
import LivePublicHome from "./LivePublicHome";
import { LiveSearchProvider } from "./LiveSearch";

export const metadata = {
  title: "PerlimpinpinGo — Perlimpinpin",
  robots: { index: false, follow: false },
};

const CARDS_COUNT = 4;
const CARDS_COUNT_FILTERED = 24;
const FAVORIS_COUNT = 100;
const VUES_PROTEGEES = ["q", "vue", "dossier", "candidat", "tout"];

export default async function LivePage({ searchParams }) {
  // Vues portées par l'URL : /live (accueil), ?dossier=<slug> (analyses d'un thème),
  // ?candidat=<id> (analyses d'un candidat), ?tout=1 (toutes les analyses de la
  // portée), ?vue=dossiers, ?vue=favoris, ?q=<texte> (recherche).
  const params = await searchParams;

  // Accueil ouvert à tous : sans session, version publique (barre d'analyse
  // seule, aucune analyse enregistrée n'est lue ni affichée). Les vues qui
  // montrent des analyses (?q=, ?dossier=, ?vue=…) demandent la connexion.
  const user = await getGoUser();
  if (!user) {
    const vueProtegee = VUES_PROTEGEES.filter((cle) => typeof params[cle] === "string");
    if (vueProtegee.length > 0) {
      const recherche = new URLSearchParams(vueProtegee.map((cle) => [cle, params[cle]]));
      redirect(loginUrl(`/live?${recherche}`));
    }
    // Sélecteur facultatif : base injoignable, la page s'affiche sans lui
    const candidats = await getCandidatsForSelect().catch((error) => {
      console.error("[live] liste des candidats illisible :", error?.message);
      return [];
    });
    return <LivePublicHome candidats={candidats} />;
  }

  const rawQuery = typeof params.q === "string" ? params.q.trim().slice(0, SEARCH_MAX_LENGTH) : "";
  const q = rawQuery.length >= SEARCH_MIN_LENGTH ? rawQuery : "";
  const vue = q
    ? "recherche"
    : params.vue === "dossiers" || (params.vue === "favoris" && user.type === "equipe")
      ? params.vue
      : "analyses";
  const dossier =
    vue === "analyses" && LIVE_THEME_SLUGS.includes(params.dossier) ? params.dossier : null;
  const candidatParam = Number(params.candidat);
  const candidatId =
    vue === "analyses" && !dossier && Number.isInteger(candidatParam) && candidatParam > 0 ? candidatParam : null;
  const tout = vue === "analyses" && !dossier && !candidatId && params.tout === "1";
  const filtree = Boolean(dossier || candidatId || tout);

  // Portée des listes : « Mes analyses » (défaut) ou « Toutes les analyses ». Les favoris
  // sont toujours ceux du journaliste connecté.
  // Un adhérent ne voit que ses analyses : la portée ne le concerne pas.
  const scope = user.type === "equipe" ? normalizeScope((await cookies()).get(SCOPE_COOKIE_NAME)?.value) : "mes";
  const listOptions = { user, scope };

  const [cartes, dossiers, candidatCounts, candidatsSelect, recherche] = await Promise.all([
    vue === "favoris"
      ? getRecentLiveAnalyses(FAVORIS_COUNT, { ...listOptions, favoris: true })
      : vue === "analyses"
        ? getRecentLiveAnalyses(filtree ? CARDS_COUNT_FILTERED : CARDS_COUNT, {
            ...listOptions,
            theme: dossier,
            candidatId,
          })
        : Promise.resolve([]),
    getLiveDossiers(listOptions),
    getLiveCandidatCounts(listOptions),
    // Liste du sélecteur de candidat de la zone de saisie (accueil et recherche)
    (vue === "analyses" && !filtree) || vue === "recherche" ? getCandidatsForSelect() : Promise.resolve([]),
    q ? searchLiveAnalyses(q, listOptions) : Promise.resolve(null),
  ]);

  const toutes = scope === "toutes";
  let filtre = null;
  if (dossier) {
    filtre = {
      titre: `Dossier : ${liveThemeLabel(dossier)}`,
      vide: "Aucune analyse dans ce dossier.",
    };
  } else if (candidatId) {
    // Nom du candidat : liste « Par candidat », sinon celle des cartes
    const nom =
      candidatCounts.find((candidat) => candidat.id === candidatId)?.nom ?? cartes[0]?.candidatNom ?? "candidat";
    filtre = {
      titre: `Analyses : ${nom}`,
      vide: toutes ? "Aucune analyse pour ce candidat." : "Vous n'avez pas encore analysé de déclaration de ce candidat.",
    };
  } else if (tout) {
    filtre = {
      titre: toutes ? "Toutes les analyses" : "Toutes mes analyses",
      vide: toutes ? "Aucune analyse pour le moment." : "Vous n'avez pas encore lancé d'analyse.",
    };
  }
  if (filtre) filtre.max = CARDS_COUNT_FILTERED;

  return (
    <LiveSearchProvider query={q}>
      <LiveHome
        user={user}
        scope={scope}
        vue={vue}
        filtre={filtre}
        dossierActif={dossier}
        candidatActif={candidatId}
        cartes={cartes}
        dossiers={dossiers}
        candidatCounts={candidatCounts}
        candidatsSelect={candidatsSelect}
        recherche={recherche}
      />
    </LiveSearchProvider>
  );
}
