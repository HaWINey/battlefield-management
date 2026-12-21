import { notFound, redirect } from "next/navigation";
import { requireUser, estOperateurSession, type SessionUser } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { droitsDe } from "@/lib/acces/droits";
import { ONGLET_PAR_DEFAUT, cheminOnglet, ongletVisible, ongletsVisibles, trouverOnglet, type Onglet } from "./onglets";

export interface ContexteReglages {
  user: SessionUser;
  onglets: Onglet[];
  actif: Onglet;
}

/**
 * Onglets permis à l'utilisateur (rôle, organisation opératrice, fonctions incluses) et onglet demandé.
 * Onglet inconnu → 404 ; onglet non permis → « Mon compte ». Chaque section revérifie ses droits (pages reprises).
 */
export async function contexteReglages(id: string): Promise<ContexteReglages> {
  const user = await requireUser();
  const demande = trouverOnglet(id);
  if (!demande) notFound();
  const orgId = await getOrgId();
  const ctx = { role: user.role, operatrice: estOperateurSession(user), fonctions: (await droitsDe(orgId)).features };
  if (!ongletVisible(demande, ctx)) {
    if (demande.id === ONGLET_PAR_DEFAUT) redirect("/dashboard");
    redirect(cheminOnglet(ONGLET_PAR_DEFAUT));
  }
  return { user, onglets: ongletsVisibles(ctx), actif: demande };
}
