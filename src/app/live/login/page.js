import Link from "next/link";
import { redirect } from "next/navigation";
import { getGoUser } from "@/lib/go-auth";
import { postLoginPath } from "@/lib/live-redirect";
import LoginForm from "./LoginForm";
import LoginShell, { lienClass } from "./LoginShell";

export const metadata = {
  title: "Connexion — PerlimpinpinGo",
  robots: { index: false, follow: false },
};

export default async function LiveLoginPage({ searchParams }) {
  // Page à rouvrir après connexion (?next=), validée : uniquement une page interne de /live
  const { next } = await searchParams;
  const redirectTo = postLoginPath(typeof next === "string" ? next : null);

  // Déjà connecté : pas de formulaire, on va directement à la page demandée
  if (await getGoUser()) redirect(redirectTo);

  return (
    <LoginShell
      titre="Connexion"
      intro="Connectez-vous avec votre compte du Club Perlimpinpin pour lancer votre analyse."
      basDePage={
        <>
          Pas encore membre ?{" "}
          <a href="/relectures/adherer?retour=/live" className={lienClass}>
            Adhérer au Club
          </a>
          <br />
          Adhérent, première connexion ?{" "}
          <Link href="/relectures/inscription?retour=/live" className={lienClass}>
            Créer mon mot de passe
          </Link>
        </>
      }
    >
      <LoginForm next={redirectTo} />
    </LoginShell>
  );
}
