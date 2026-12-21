"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import { majSession } from "@/auth";
import { journal } from "@/lib/journal";
import { OperationRefusee, approuverInscription, creerAnnonce, definirMembreActif, modifierGeneral, refuserInscription, reinitialiser2fa, retirerAnnonce } from "@/lib/console/entreprises";
import { SupportRefuse, demarrerSupport } from "@/lib/console/support";
import { COOKIE_CONFORMITE, ConformiteRefusee, fermerConformite, ouvrirConformite } from "@/lib/console/conformite";
import { DUREE_CONFORMITE_MS } from "@/lib/console/acces";
import { RetroactionRefusee, changerStatutRetroaction } from "@/lib/retroaction/retroaction";
import { journaliserPlateforme } from "@/lib/console/journal";
import { CycleRefuse, exporter, fermer, reactiver, supprimerEntreprise, suspendre } from "@/lib/console/cycle";

/**
 * Actions de la console de la plateforme (module 13, T13.2/T13.6/T13.10) — TOUTES en roles: "plateforme" : rôle de
 * plateforme SUPER_ADMIN lu en base, 2FA active, session de 8 h (lib/console/garde.ts), jamais en session support.
 */

const REFUS = [OperationRefusee, SupportRefuse, ConformiteRefusee, CycleRefuse, RetroactionRefusee];
async function essayer(fn: () => Promise<void>, chemin?: string): Promise<ResultatAction> {
  try {
    await fn();
    if (chemin) revalidatePath(chemin);
    return { ok: true };
  } catch (e) {
    if (REFUS.some((c) => e instanceof c)) return { ok: false, error: (e as Error).message };
    throw e;
  }
}
const texte = (fd: FormData, k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string) : "");

export const modifierGeneralConsole = action({ nom: "console.entreprise.general", roles: "plateforme" }, () => async (user, organizationId: string, fd: FormData) =>
  essayer(() => modifierGeneral(user, organizationId, { statut: fd.get("statut"), finEssaiLe: fd.get("finEssaiLe"), notesInternes: fd.get("notesInternes") }), `/admin/entreprises/${organizationId}`));

export const reinitialiser2faConsole = action({ nom: "console.utilisateur.reinitialiser2fa", roles: "plateforme" }, () => async (user, organizationId: string, userId: string) =>
  essayer(() => reinitialiser2fa(user, organizationId, userId), `/admin/entreprises/${organizationId}`));

export const definirMembreActifConsole = action({ nom: "console.utilisateur.actif", roles: "plateforme" }, () => async (user, organizationId: string, userId: string, actif: boolean) =>
  essayer(() => definirMembreActif(user, organizationId, userId, actif === true), `/admin/entreprises/${organizationId}`));

/** « Se connecter en tant que » (R16) : ouvre la session, bascule le jeton, va au tableau de bord de l'entreprise. */
export const demarrerSupportConsole = action({ nom: "console.support.demarrer", roles: "plateforme" }, () => async (user, organizationId: string, cibleUserId: string, fd: FormData) => {
  let sessionId = "";
  const r = await essayer(async () => {
    sessionId = (await demarrerSupport({
      admin: user, cibleUserId, organizationId, motif: fd.get("motif"), dureeMin: fd.get("duree"),
      lectureSeule: fd.get("ecriture") !== "on",
    })).sessionId;
  });
  if (!r.ok) return r;
  await majSession({ support: sessionId } as never);
  journal.info(`[console] session support ${sessionId} ouverte par ${user.id}`);
  redirect("/dashboard");
});

/** Mode Conformité (R5) : code 2FA redemandé, session de 30 min (témoin httpOnly). */
export const ouvrirConformiteConsole = action({ nom: "console.conformite.ouvrir", roles: "plateforme" }, () => async (user, fd: FormData) => {
  let sessionId = "";
  const r = await essayer(async () => {
    sessionId = (await ouvrirConformite(user, texte(fd, "code"), fd.get("motif"))).sessionId;
  });
  if (!r.ok) return r;
  cookies().set(COOKIE_CONFORMITE, sessionId, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: DUREE_CONFORMITE_MS / 1000 });
  revalidatePath("/admin/conformite");
  return { ok: true };
});

export const fermerConformiteConsole = action({ nom: "console.conformite.fermer", roles: "plateforme" }, () => async (user) => {
  const id = cookies().get(COOKIE_CONFORMITE)?.value;
  if (id) await fermerConformite(user, id);
  cookies().delete(COOKIE_CONFORMITE);
  revalidatePath("/admin/conformite");
  return { ok: true };
});

export const approuverInscriptionConsole = action({ nom: "console.inscription.approuver", roles: "plateforme" }, () => async (user, entreeId: string, fd: FormData) =>
  essayer(async () => {
    const r = await approuverInscription(user, entreeId, { nom: fd.get("nom"), nomProprietaire: fd.get("nomProprietaire") });
    if (r.envoye === false) throw new OperationRefusee("Entreprise créée, mais le courriel n'est pas parti : renvoyez l'invitation depuis Organisations.");
  }, "/admin/inscriptions"));

export const refuserInscriptionConsole = action({ nom: "console.inscription.refuser", roles: "plateforme" }, () => async (user, entreeId: string) =>
  essayer(() => refuserInscription(user, entreeId), "/admin/inscriptions"));

export const creerAnnonceConsole = action({ nom: "console.annonce.creer", roles: "plateforme" }, () => async (user, fd: FormData) =>
  essayer(async () => {
    await creerAnnonce(user, { message: fd.get("message"), niveau: fd.get("niveau"), orgCibleId: fd.get("orgCibleId"), finLe: fd.get("finLe") });
  }, "/admin/annonces"));

export const retirerAnnonceConsole = action({ nom: "console.annonce.retirer", roles: "plateforme" }, () => async (user, id: string) =>
  essayer(() => retirerAnnonce(user, id), "/admin/annonces"));

// ── Cycle de vie (module 13 R15/R17) ─────────────────────────────────────────────────────────────────────────────

export const suspendreConsole = action({ nom: "console.cycle.suspendre", roles: "plateforme" }, () => async (user, organizationId: string, fd: FormData) =>
  essayer(() => suspendre(user, organizationId, fd.get("motif")), `/admin/entreprises/${organizationId}`));

export const reactiverConsole = action({ nom: "console.cycle.reactiver", roles: "plateforme" }, () => async (user, organizationId: string) =>
  essayer(async () => {
    await reactiver(user, organizationId);
  }, `/admin/entreprises/${organizationId}`));

export const exporterConsole = action({ nom: "console.cycle.exporter", roles: "plateforme" }, () => async (user, organizationId: string, fd: FormData) =>
  essayer(async () => {
    await exporter(user, organizationId, fd.get("motif"));
  }, `/admin/entreprises/${organizationId}`));

export const fermerConsole = action({ nom: "console.cycle.fermer", roles: "plateforme" }, () => async (user, organizationId: string, fd: FormData) =>
  essayer(async () => {
    await fermer(user, organizationId, fd.get("motif"));
  }, `/admin/entreprises/${organizationId}`));

/** Suppression DÉFINITIVE : confirmation explicite (nom retapé) du SUPER_ADMIN ; jamais automatique. */
export const supprimerConsole = action({ nom: "console.cycle.supprimer", roles: "plateforme" }, () => async (user, organizationId: string, fd: FormData) => {
  const r = await essayer(async () => {
    await supprimerEntreprise(user, organizationId, fd.get("confirmation"));
  });
  if (!r.ok) return r;
  revalidatePath("/admin/entreprises");
  redirect("/admin/entreprises");
});

// ── Rétroaction (module 13 R26) ──────────────────────────────────────────────────────────────────────────────────

export const statutRetroactionConsole = action({ nom: "console.retroaction.statut", roles: "plateforme" }, () => async (user, organizationId: string, id: string, fd: FormData) =>
  essayer(async () => {
    const statut = await changerStatutRetroaction(organizationId, id, fd.get("statut"), user);
    await journaliserPlateforme({ admin: user, orgCibleId: organizationId, ressource: "retroaction", ressourceId: id, action: "MODIFICATION", details: `Rétroaction → ${statut}` });
  }, "/admin/retroaction"));

// ── Espace Postiz de l'entreprise (lot I2) ───────────────────────────────────────────────────────────────────────────

/**
 * Crée (ou retrouve) l'espace Postiz de l'entreprise dans la base de Postiz et range sa clé dans le coffre de
 * l'entreprise. Le mot de passe du compte créé est renvoyé UNE fois (affiché, jamais journalisé ni rangé en clair).
 */
export const creerEspacePostizConsole = action({ nom: "console.postiz.creerEspace", roles: "plateforme" }, () => async (user, organizationId: string, fd: FormData) => {
  const { EspacePostizRefuse, creerEspacePostiz, journaliserEspace } = await import("@/lib/postiz/espace");
  try {
    const r = await creerEspacePostiz(organizationId, { id: user.id, nom: user.name ?? user.email ?? null }, { courriel: texte(fd, "courriel") || null });
    const resume = r.cree ? `Espace Postiz créé (compte ${r.courriel}${r.compteExistant ? ", compte existant relié" : ""})` : `Espace Postiz vérifié (déjà créé, compte ${r.courriel})`;
    await journaliserPlateforme({ admin: user, orgCibleId: organizationId, ressource: "postiz", ressourceId: organizationId, action: "MODIFICATION", details: resume });
    await journaliserEspace(organizationId, { id: user.id, nom: user.name ?? user.email ?? null }, resume);
    journal.info(`[postiz] ${resume} — entreprise ${organizationId}, par ${user.id}`);
    revalidatePath(`/admin/entreprises/${organizationId}`);
    return { ok: true, courriel: r.courriel, motDePasse: r.motDePasse ?? undefined, message: r.cree ? "Espace Postiz créé" : "Espace Postiz déjà créé : configuration vérifiée" };
  } catch (e) {
    if (e instanceof EspacePostizRefuse) return { ok: false, error: e.message };
    throw e;
  }
});

// ── Connecteur Claude (MCP) : révocation d'une compagnie (audit 2e organisation, lot 9) ─────────────────────────────

/**
 * Coupe TOUS les accès du connecteur Claude d'une compagnie (jetons émis avant maintenant refusés, effet immédiat) ; les
 * autres compagnies ne sont pas touchées. Action de sécurité (jetons) : jamais par le pont MCP (dossier de la console exclu).
 */
export const revoquerMcpConsole = action({ nom: "console.mcp.revoquer", roles: "plateforme" }, () => async (user, organizationId: string) => {
  const { revoquerMcpCompagnie } = await import("@/lib/mcp/oauth");
  await revoquerMcpCompagnie(organizationId);
  await journaliserPlateforme({ admin: user, orgCibleId: organizationId, ressource: "connecteur-mcp", ressourceId: organizationId, action: "MODIFICATION", details: "Connecteur Claude : accès de la compagnie coupés (jetons révoqués)" });
  revalidatePath(`/admin/entreprises/${organizationId}`);
  return { ok: true };
});
