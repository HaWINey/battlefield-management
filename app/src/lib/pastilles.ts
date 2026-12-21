import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { compterARepondre } from "@/lib/messages/boite";
import { compterAutresARepondre } from "@/lib/messages/compte-autres";
import { compterAValider, ROLES_FINANCE } from "@/lib/scan/avis";
import { journal } from "@/lib/journal";

/**
 * Pastilles « nouveau » du CRM (comme les messages du Chat) : pour chaque clé, ce qui est
 * arrivé depuis la dernière ouverture de la page ou de l'onglet par CET utilisateur.
 * Ajouter une pastille = une entrée ici + <MarquerVu cle> sur la page qui la « consomme ».
 */
export const CLES_PASTILLES = ["leads", "conversations", "devis", "ventes", "messages", "rendement", "scanner"] as const;
export type ClePastille = (typeof CLES_PASTILLES)[number];

const BUREAU: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE"];

const REGISTRE: Record<ClePastille, { roles: Role[]; compter: (depuis: Date, organizationId: string) => Promise<number> }> = {
  // Nouveaux leads (site, Meta, SoumissionRéno, courriels, scanner…)
  leads: {
    roles: BUREAU,
    compter: (depuis, organizationId) => prismaPourOrg(prisma, organizationId).lead.count({ where: { archivedAt: null, createdAt: { gt: depuis } } }),
  },
  // Textos et courriels reçus des leads
  conversations: {
    roles: BUREAU,
    compter: (depuis, organizationId) =>
      prismaPourOrg(prisma, organizationId).leadMessage.count({ where: { direction: "INBOUND", createdAt: { gt: depuis }, lead: { archivedAt: null } } }),
  },
  // Soumissions signées par le client
  devis: {
    roles: BUREAU,
    compter: (depuis, organizationId) => prismaPourOrg(prisma, organizationId).quote.count({ where: { signedAt: { gt: depuis } } }),
  },
  // Réponses des partenaires et des sous-traitants (courriel, texto, formulaire « Vos tarifs »)
  ventes: {
    roles: BUREAU,
    compter: async (depuis, organizationId) => {
      const [partenaires, sousTraitants] = await Promise.all([
        prismaPourOrg(prisma, organizationId).referrerMessage.count({ where: { sens: "ENTRANT", createdAt: { gt: depuis } } }),
        prismaPourOrg(prisma, organizationId).sousTraitantMessage.count({ where: { sens: { in: ["ENTRANT", "FORMULAIRE"] }, createdAt: { gt: depuis } } }),
      ]);
      return partenaires + sousTraitants;
    },
  },
  // L4-06 : boîte « À répondre » (/messages) — pas « nouveau depuis la visite » mais le NOMBRE de fils qui attendent
  // une réponse (la date de visite est ignorée : la pastille baisse quand on répond ou qu'on marque traité).
  messages: {
    roles: BUREAU,
    // Jamais d'erreur : un compte qui échoue ne doit pas faire tomber les autres pastilles du menu (Promise.all).
    compter: async (_depuis, organizationId) => {
      // Passe 17 : + partenaires et sous-traitants à répondre (en base ; Messenger / Instagram non : ChatbotX trop lent).
      const [leads, autres] = await Promise.all([
        compterARepondre(organizationId).catch((e) => { journal.warn("[pastilles] compte des messages à répondre en échec :", (e as Error).message); return 0; }),
        compterAutresARepondre(organizationId),
      ]);
      return leads + autres;
    },
  },
  // L7-02 : page Rendement — contrats signés (soumissions d'un lead) depuis la dernière visite de la page.
  rendement: {
    roles: BUREAU,
    compter: (depuis, organizationId) => prismaPourOrg(prisma, organizationId).quote.count({ where: { signedAt: { gt: depuis }, leadId: { not: null } } }),
  },
  // Scanner de factures (2026-12-17) : NOMBRE de reçus de la file à valider (lus ou en erreur), comme la boîte Messages
  // (la date de visite est ignorée : la pastille baisse quand le reçu est validé ou rejeté). Rôles des finances.
  scanner: {
    roles: ROLES_FINANCE,
    // Jamais d'erreur : un compte qui échoue ne doit pas faire tomber les autres pastilles du menu (Promise.all).
    compter: (_depuis, organizationId) => compterAValider(organizationId).catch((e) => { journal.warn("[pastilles] compte des reçus à valider en échec :", (e as Error).message); return 0; }),
  },
};

export function estClePastille(v: unknown): v is ClePastille {
  return typeof v === "string" && (CLES_PASTILLES as readonly string[]).includes(v);
}

export function clesPourRole(role: Role): ClePastille[] {
  return CLES_PASTILLES.filter((c) => REGISTRE[c].roles.includes(role));
}

/**
 * Date depuis laquelle tout est « nouveau » pour cet utilisateur. Premier passage : maintenant
 * (sinon tout l'historique s'afficherait comme nouveau). Vues par organisation (étape 7, lot 1) :
 * `orgId` par défaut = organisation active (getOrgId()).
 */
async function vuesDe(userId: string, cles: ClePastille[], orgId?: string): Promise<Map<ClePastille, Date>> {
  const organizationId = orgId ?? (await getOrgId());
  const db = prismaPourOrg(prisma, organizationId);
  const lignes = await db.vueSection.findMany({ where: { userId, cle: { in: cles } } });
  const vues = new Map(lignes.map((l) => [l.cle as ClePastille, l.vuJusqua]));
  const manquantes = cles.filter((c) => !vues.has(c));
  if (manquantes.length) {
    const maintenant = new Date();
    await db.vueSection.createMany({
      data: manquantes.map((cle) => ({ organizationId, userId, cle, vuJusqua: maintenant })),
      skipDuplicates: true,
    });
    for (const c of manquantes) vues.set(c, maintenant);
  }
  return vues;
}

export async function compterPastilles(userId: string, role: Role, orgId?: string): Promise<Partial<Record<ClePastille, number>>> {
  const cles = clesPourRole(role);
  if (!cles.length) return {};
  const organizationId = orgId ?? (await getOrgId());
  const vues = await vuesDe(userId, cles, organizationId);
  const comptes = await Promise.all(cles.map((c) => REGISTRE[c].compter(vues.get(c)!, organizationId)));
  return Object.fromEntries(cles.map((c, i) => [c, comptes[i]]));
}

/** Pour surligner les éléments arrivés depuis la dernière visite (lu AVANT que la page marque vu). */
export async function nouveauDepuis(userId: string, role: Role, cle: ClePastille, orgId?: string): Promise<Date | null> {
  if (!REGISTRE[cle].roles.includes(role)) return null;
  return (await vuesDe(userId, [cle], orgId)).get(cle) ?? null;
}

export async function marquerVu(userId: string, role: Role, cle: ClePastille, orgId?: string): Promise<void> {
  if (!REGISTRE[cle].roles.includes(role)) return;
  const organizationId = orgId ?? (await getOrgId());
  const maintenant = new Date();
  await prismaPourOrg(prisma, organizationId).vueSection.upsert({
    where: { organizationId_userId_cle: { organizationId, userId, cle } },
    create: { organizationId, userId, cle, vuJusqua: maintenant },
    update: { vuJusqua: maintenant },
  });
}
