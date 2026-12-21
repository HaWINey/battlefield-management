"use server";

import { revalidatePath } from "next/cache";
import { invaliderCacheOrganisation } from "@/lib/cache/organisation";
import { action } from "@/server/action";
import { recordAudit } from "@/lib/audit";
import { getOrgId } from "@/lib/organisation/contexte";
import { estOrganisationOperatrice, type ConfigsIntegration } from "@/lib/organisation/integrations";
import { enregistrerIntegration, lireIntegration, noterTest, supprimerIntegration } from "@/lib/integrations/coffre";
import { fusionnerSaisie, serviceDe, SERVICES_SAISIS, type NomService } from "@/lib/integrations/champs";
import { testerChatbotx, testerPostiz, testerTwilio, type Verdict } from "@/lib/integrations/tester";
import { UrlRefusee, verifierUrl } from "@/lib/marque/site-sur";
import { chiffrementDisponible } from "@/lib/securite/chiffrement";
import type { TypeLiaisonPub } from "@prisma/client";
import { DESCRIPTION_TYPE, numeroAffiche, peutVerifier, TYPES_LIAISON } from "@/lib/integrations/liaisons-pub";
import { demanderLiaison, liaisonDe } from "@/lib/integrations/liaisons-pub-db";
import { retirerLiaison, verifierLiaison } from "@/lib/integrations/liaisons-pub-flux";
import { journaliserPlateformeAuMieux } from "@/lib/console/journal";

/**
 * Paramètres → Intégrations (lot I0) — ADMIN de l'organisation ACTIVE, jamais une autre. L'opératrice (Exemple) n'a
 * rien à saisir : ses intégrations sont celles du serveur (.env), lecture seule. Journal de l'entreprise à chaque
 * enregistrement / retrait, SANS secret (seulement le nom du service).
 */

/** Onglet Intégrations des Réglages (fenêtre ou pleine page) ; /parametres/integrations y redirige. */
const PAGE = "/reglages/integrations";
const MSG_OPERATRICE = "Intégrations gérées par la plateforme (configuration du serveur).";

type Saisi = Extract<NomService, "postiz" | "chatbotx" | "twilio">;
const estSaisi = (nom: string): nom is Saisi => (SERVICES_SAISIS as string[]).includes(nom);

export const enregistrerIntegrationAction = action({ nom: "integrations.enregistrer", roles: ["ADMIN"] }, () => async (user, nom: string, fd: FormData) => {
  const orgId = await getOrgId();
  if (await estOrganisationOperatrice(orgId)) return { ok: false, error: MSG_OPERATRICE };
  if (!estSaisi(nom)) return { ok: false, error: "Service inconnu ou lié par accès partenaire (aucune clé)." };
  if (!chiffrementDisponible()) return { ok: false, error: "Chiffrement des secrets indisponible sur le serveur : contactez le soutien." };
  const saisie: Record<string, string> = {};
  for (const c of serviceDe(nom)?.champs ?? []) saisie[c.cle] = String(fd.get(c.cle) ?? "");
  const actuelle = (await lireIntegration(orgId, nom)) as Record<string, unknown> | null;
  const r = fusionnerSaisie(nom, saisie, actuelle);
  if (!r.ok) return { ok: false, error: r.error };
  // Adresses saisies : publiques seulement (jamais le réseau interne du serveur).
  for (const cle of ["apiUrl", "publicUrl"] as const) {
    const u = r.config[cle];
    if (!u) continue;
    try {
      await verifierUrl(u);
    } catch (e) {
      if (e instanceof UrlRefusee) return { ok: false, error: `${cle === "apiUrl" ? "URL de l'API" : "URL de l'application"} : ${e.message}` };
      throw e;
    }
  }
  await enregistrerIntegration(orgId, nom, r.config as ConfigsIntegration[Saisi], { id: user.id, nom: user.name ?? user.email ?? null });
  await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user, summary: `Intégration « ${serviceDe(nom)?.titre} » enregistrée` });
  invaliderCacheOrganisation(orgId, "*"); // statistiques des réseaux, état des intégrations : relus
  revalidatePath(PAGE);
  return { ok: true };
});

export const retirerIntegrationAction = action({ nom: "integrations.retirer", roles: ["ADMIN"] }, () => async (user, nom: string) => {
  const orgId = await getOrgId();
  if (await estOrganisationOperatrice(orgId)) return { ok: false, error: MSG_OPERATRICE };
  if (!estSaisi(nom)) return { ok: false, error: "Service inconnu." };
  if (await supprimerIntegration(orgId, nom)) {
    await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user, summary: `Intégration « ${serviceDe(nom)?.titre} » retirée` });
  }
  invaliderCacheOrganisation(orgId, "*");
  revalidatePath(PAGE);
  return { ok: true };
});

export const testerIntegrationAction = action({ nom: "integrations.tester", roles: ["ADMIN"] }, () => async (_user, nom: string) => {
  const orgId = await getOrgId();
  if (await estOrganisationOperatrice(orgId)) return { ok: false, error: MSG_OPERATRICE };
  if (!estSaisi(nom)) return { ok: false, error: "Service inconnu." };
  const cfg = await lireIntegration(orgId, nom);
  if (!cfg) return { ok: false, error: "Aucune configuration enregistrée." };
  let v: Verdict;
  try {
    v = nom === "postiz" ? await testerPostiz(cfg as ConfigsIntegration["postiz"])
      : nom === "chatbotx" ? await testerChatbotx(cfg as ConfigsIntegration["chatbotx"])
      : await testerTwilio(cfg as ConfigsIntegration["twilio"]);
  } catch (e) {
    v = { ok: false, message: e instanceof UrlRefusee ? e.message : (e as Error).name === "TimeoutError" ? "Le service ne répond pas (délai dépassé)." : "Service injoignable." };
  }
  await noterTest(orgId, nom, v.ok, v.message);
  revalidatePath(PAGE);
  return v.ok ? { ok: true, message: v.message } : { ok: false, error: v.message };
});

// ── Meta / Google Ads : accès partenaire (lots I3 / I4) ─────────────────────────
// L'entreprise DEMANDE la liaison de SES numéros ; l'opératrice approuve dans la console. Rien n'est lu chez Google /
// Meta avant l'approbation (le test n'est permis qu'ensuite) ; aucun secret de la plateforme n'est renvoyé.

const estTypeLiaison = (t: string): t is TypeLiaisonPub => (TYPES_LIAISON as string[]).includes(t);

export const demanderLiaisonPubAction = action({ nom: "integrations.liaison-pub.demander", roles: ["ADMIN"] }, () => async (user, type: string, fd: FormData) => {
  const orgId = await getOrgId();
  if (await estOrganisationOperatrice(orgId)) return { ok: false, error: MSG_OPERATRICE };
  if (!estTypeLiaison(type)) return { ok: false, error: "Type de compte inconnu." };
  const r = await demanderLiaison(orgId, type, String(fd.get("numero") ?? ""), { id: user.id, nom: user.name ?? user.email ?? null });
  if (!r.ok) return { ok: false, error: r.error };
  await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user, summary: `Liaison demandée : ${DESCRIPTION_TYPE[type].libelle} ${numeroAffiche(type, r.liaison.numero)}` });
  await journaliserPlateformeAuMieux({ admin: { id: user.id, name: user.name, email: user.email }, orgCibleId: orgId, ressource: "liaison-pub", ressourceId: r.liaison.id, action: "MODIFICATION", details: `${DESCRIPTION_TYPE[type].libelle} ${numeroAffiche(type, r.liaison.numero)} : demandée par l'entreprise` });
  revalidatePath(PAGE);
  return { ok: true, message: "Demande envoyée : Battlefield l'approuvera sous peu." };
});

export const retirerLiaisonPubAction = action({ nom: "integrations.liaison-pub.retirer", roles: ["ADMIN"] }, () => async (user, id: string) => {
  const orgId = await getOrgId();
  if (await estOrganisationOperatrice(orgId)) return { ok: false, error: MSG_OPERATRICE };
  const r = await retirerLiaison(id, { orgId, user: { id: user.id, name: user.name, email: user.email } });
  revalidatePath(PAGE);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});

export const testerLiaisonPubAction = action({ nom: "integrations.liaison-pub.tester", roles: ["ADMIN"] }, () => async (_user, id: string) => {
  const orgId = await getOrgId();
  if (await estOrganisationOperatrice(orgId)) return { ok: false, error: MSG_OPERATRICE };
  const l = await liaisonDe(orgId, id);
  if (!l) return { ok: false, error: "Liaison introuvable." };
  if (!peutVerifier(l.etat)) return { ok: false, error: "Test possible après l'approbation de Battlefield." };
  const r = await verifierLiaison(l);
  revalidatePath(PAGE);
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
});

/**
 * Lot I2 — nouveau mot de passe du compte Postiz de l'entreprise (espace créé par la plateforme), renvoyé UNE fois.
 * Jamais journalisé ni rangé en clair ; le journal de l'entreprise note seulement le changement.
 */
export const nouveauMotDePassePostizAction = action({ nom: "integrations.postiz.motDePasse", roles: ["ADMIN"] }, () => async (user) => {
  const orgId = await getOrgId();
  if (await estOrganisationOperatrice(orgId)) return { ok: false, error: MSG_OPERATRICE };
  const { EspacePostizRefuse, reinitialiserMotDePassePostiz } = await import("@/lib/postiz/espace");
  try {
    const r = await reinitialiserMotDePassePostiz(orgId);
    await recordAudit({ entityType: "ORGANISATION", entityId: orgId, action: "UPDATE", user, summary: `Nouveau mot de passe Postiz (compte ${r.courriel})` });
    revalidatePath(PAGE);
    return { ok: true, courriel: r.courriel, motDePasse: r.motDePasse, message: "Nouveau mot de passe Postiz" };
  } catch (e) {
    if (e instanceof EspacePostizRefuse) return { ok: false, error: e.message };
    throw e;
  }
});

/**
 * Connecteur Claude (MCP) — révocation CIBLÉE (audit 2e organisation, lot 9) : un ADMIN coupe ses propres accès ou ceux
 * d'un membre de SA compagnie (jetons émis avant maintenant refusés, effet immédiat ; la personne se reconnecte depuis
 * Claude). Jamais une autre compagnie : la cible doit être membre de l'organisation ACTIVE. Action de SÉCURITÉ (jetons) :
 * exclue du pont MCP (lib/mcp/pont/exclusions.ts). Opératrice comprise (rien ne change tant qu'on ne clique pas).
 */
export const revoquerMcpAction = action({ nom: "mcp.revoquer", roles: ["ADMIN"] }, () => async (user, userId?: string | null) => {
  const orgId = await getOrgId();
  const cible = typeof userId === "string" && userId ? userId : user.id;
  const { prisma } = await import("@/lib/prisma");
  const m = await prisma.membership.findUnique({
    where: { userId_organizationId: { userId: cible, organizationId: orgId } },
    select: { user: { select: { name: true, email: true } } },
  });
  if (!m) return { ok: false, error: "Membre introuvable dans cette entreprise." };
  const { revoquerMcpMembre } = await import("@/lib/mcp/oauth");
  await revoquerMcpMembre(orgId, cible);
  const qui = cible === user.id ? "ses propres accès" : `les accès de ${m.user.name ?? m.user.email ?? cible}`;
  await recordAudit({ entityType: "USER", entityId: cible, action: "UPDATE", user, summary: `Connecteur Claude : ${qui} coupés (jetons révoqués)` });
  revalidatePath(PAGE);
  return { ok: true };
});
