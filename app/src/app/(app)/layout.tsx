import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getIdentite } from "@/lib/organisation/parametres";
import { cheminFichierMarque } from "@/lib/marque/marque";
import { currentUser, estOperateurSession, requireUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { UploadManagerProvider } from "@/components/upload-manager";
import { COOKIE_BARRE } from "@/lib/barre-laterale";
import { organisationsDe } from "@/lib/organisation/membres";
import { getOrgId } from "@/lib/organisation/contexte";
import { annoncesActives } from "@/lib/console/annonces";
import { redirect } from "next/navigation";
import { navItems } from "@/lib/nav";
import { accueilDuRole, pagePermise } from "@/lib/securite/permissions";
import { FournisseurAccueil } from "@/components/accueil-role";
import { AccesOrganisationRefuse } from "@/lib/organisation/active";
import { BandeauSupport } from "@/components/console/bandeau-support";
import { BandeauAnnonce } from "@/components/console/bandeau-annonce";
import { ignorerErreur } from "@/lib/journal";
import { liensMasques } from "@/lib/acces/menu";
import { themeDeLOrganisation } from "@/lib/marque/serveur";
import { StyleMarque } from "@/components/marque/style-marque";
import { CadrePlateforme } from "@/components/console/cadre-plateforme";
import { ETAPES, nbTraitees, rappelDemarrage } from "@/lib/demarrage/etat";
import { BandeauDemarrage } from "@/components/demarrage/bandeau";
import { PrechargementIntention } from "@/components/prechargement-intention";
import { pagesMasqueesDe } from "@/lib/menu-personnel";
import { droitsDe } from "@/lib/acces/droits";
import { ongletsVisibles } from "@/lib/reglages/onglets";

/** Icône de l'onglet : celle de l'organisation non opératrice si elle en a déposé une (module 13 R21) ; sinon inchangée. */
export async function generateMetadata(): Promise<Metadata> {
  if ((await currentUser().catch(() => undefined))?.plateforme) return { title: "Battlefield — Console" };
  const m = (await getIdentite().catch(() => null))?.marque;
  const icone = m && !m.operatrice ? cheminFichierMarque(m, "icone") : null;
  return icone ? { icons: { icon: icone, apple: icone } } : {};
}

export default async function AppLayout({
  children,
  reglages,
}: {
  children: React.ReactNode;
  /** Fenêtre Réglages (route parallèle @reglages, interceptée) : null hors navigation douce vers /reglages/<onglet>. */
  reglages: React.ReactNode;
}) {
  const user = await requireUser();
  // Compte de la PLATEFORME : aucune organisation → cadre de la console seulement (le middleware limite déjà ses chemins).
  if (user.plateforme) return <CadrePlateforme nom={user.name ?? user.email ?? "Plateforme"}>{children}</CadrePlateforme>;
  // Lu côté serveur : la barre s'affiche déjà réduite au chargement (aucun saut).
  const barreReduite = cookies().get(COOKIE_BARRE)?.value === "reduite";
  // Sélecteur d'organisation (T7.9) : passé seulement à partir de 2 Membership actifs (Exemple seule : rien).
  // getOrgId() vérifie le Membership actif de l'organisation de la session (AccesOrganisationRefuse sinon).
  // Membre ou compte désactivé (console) avec un jeton encore valide : fin de session propre plutôt qu'une page d'erreur.
  const orgActive = await getOrgId().catch((e) => {
    if (e instanceof AccesOrganisationRefuse) redirect("/api/session/fin?raison=acces");
    throw e;
  });
  // Console de la plateforme (module 13) : annonces de la plateforme ; bandeau rouge d'une session support.
  // Module 13 R6 : menus des fonctions non incluses masqués (Exemple : aucun ; la garde serveur reste dans chaque section).
  // Assistant de démarrage (module 13 R14) : rappel au propriétaire d'une organisation NON opératrice (Exemple : aucune requête).
  // Vitesse (2026-11-20) : toutes les lectures du gabarit en parallèle (avant : organisations, puis le reste, puis le thème).
  const [orgs, annonces, masques, demarrage, theme, pagesCachees, fonctions] = await Promise.all([
    organisationsDe(user.id),
    annoncesActives(orgActive).catch((e) => { ignorerErreur("console.annonces")(e); return []; }),
    liensMasques(orgActive),
    rappelDemarrage({ ...user, orgId: orgActive }).catch((e) => { ignorerErreur("demarrage.rappel")(e); return null; }),
    // Thème de l'organisation active (module 13 R19) ; opératrice : rien (globals.css, inchangé).
    themeDeLOrganisation(orgActive),
    // Pages retirées de son menu par l'utilisateur (Réglages → Pages du menu).
    pagesMasqueesDe(user.id).catch((e) => { ignorerErreur("menu.pagesMasquees")(e); return [] as string[]; }),
    // L11-14 : fonctions incluses, pour les onglets des Réglages proposés dans ⌘K (échec : aucun onglet proposé).
    droitsDe(orgActive).then((d) => d.features).catch((e) => { ignorerErreur("reglages.ongletsPalette")(e); return null; }),
  ]);
  const ongletsReglages = fonctions
    ? ongletsVisibles({ role: user.role, operatrice: estOperateurSession(user), fonctions }).map((o) => ({ id: o.id, label: o.label }))
    : [];
  // Rôles à liste blanche de pages (FIELD, CHARGE_PROJET…) : les menus des pages refusées sont masqués aussi.
  const masquesRole = [...masques, ...navItems.filter((i) => !pagePermise(user.role, i.href.split("?")[0]) && !masques.includes(i.href)).map((i) => i.href)];
  const organisations = orgs.length >= 2 ? orgs : undefined;
  const bandeau =
    user.support || annonces.length || demarrage ? (
      <>
        {user.support && <BandeauSupport support={user.support} />}
        {annonces.map((a) => <BandeauAnnonce key={a.id} id={a.id} message={a.message} niveau={a.niveau} />)}
        {demarrage && <BandeauDemarrage faites={nbTraitees(demarrage.etat)} total={ETAPES.length} />}
      </>
    ) : undefined;
  // L3-02 : accueil du rôle pour les boutons « Retour » des pages d'erreur et « Introuvable » (chaîne seulement).
  return (
    <FournisseurAccueil accueil={accueilDuRole(user.role)}>
      <UploadManagerProvider>
        <StyleMarque theme={theme} />
        <PrechargementIntention />
        <AppShell user={{ name: user.name, email: user.email, role: user.role }} barreReduite={barreReduite} organisations={organisations} orgActive={orgActive} bandeau={bandeau} masques={masquesRole.length ? masquesRole : undefined} pagesCachees={pagesCachees.length ? pagesCachees : undefined} fenetre={reglages} ongletsReglages={ongletsReglages}>
          {children}
        </AppShell>
      </UploadManagerProvider>
    </FournisseurAccueil>
  );
}
