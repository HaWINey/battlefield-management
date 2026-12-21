"use server";
import { accesBanqueCourant } from "@/lib/finances-privees/verrou";

import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { estEtape, marquerEtape, masquer, terminer } from "@/lib/demarrage/etat";
import { importerClients } from "@/lib/demarrage/import-clients";
import { InvitationRefusee, inviterMembre } from "@/lib/organisation/invitation";

/**
 * Assistant de démarrage (module 13 R14) : propriétaire (ADMIN) d'une organisation NON opératrice. Chaque action
 * vérifie l'organisation active (jamais Exemple) côté serveur ; la progression est enregistrée à chaque étape.
 */

const CHEMIN = "/demarrage";
const texte = (fd: FormData, k: string, max = 300) => (typeof fd.get(k) === "string" ? (fd.get(k) as string).trim().slice(0, max) : "");
const ouNull = (v: string) => v || null;

async function orgNonOperatrice(): Promise<string> {
  const org = await getOrgId();
  if (org === ORG_OPERATEUR_ID) throw new InvitationRefusee("Assistant réservé aux nouvelles entreprises.");
  return org;
}

async function essayer(fn: () => Promise<void>): Promise<ResultatAction> {
  try {
    await fn();
    revalidatePath(CHEMIN);
    return { ok: true };
  } catch (e) {
    if (e instanceof InvitationRefusee) return { ok: false, error: e.message };
    throw e;
  }
}

/** Étape « passée » ou marquée faite (marque, équipe, clients…). */
export const marquerEtapeDemarrage = action({ nom: "demarrage.etape", roles: ["ADMIN"] }, () => async (_user, etape: string, etat: string) =>
  essayer(async () => {
    if (!estEtape(etape) || (etat !== "fait" && etat !== "passe")) throw new InvitationRefusee("Étape inconnue.");
    await marquerEtape(await orgNonOperatrice(), etape, etat);
  }));

export const terminerDemarrage = action({ nom: "demarrage.terminer", roles: ["ADMIN"] }, () => async () =>
  essayer(async () => {
    await terminer(await orgNonOperatrice());
  }));

/** « Plus tard » : masque le bandeau de rappel (l'assistant reste accessible depuis /demarrage). */
export const masquerDemarrage = action({ nom: "demarrage.masquer", roles: ["ADMIN"] }, () => async (_user, masque: boolean) =>
  essayer(async () => {
    await masquer(await orgNonOperatrice(), masque === true);
  }));

/** Étape 1 : infos de l'entreprise (OrganizationSettings). */
export const enregistrerInfosDemarrage = action({ nom: "demarrage.infos", roles: ["ADMIN"] }, () => async (_user, fd: FormData) =>
  essayer(async () => {
    const org = await orgNonOperatrice();
    const nomCommercial = texte(fd, "nomCommercial", 200);
    const raisonSociale = texte(fd, "raisonSociale", 200) || nomCommercial;
    if (nomCommercial.length < 2) throw new InvitationRefusee("Nom de l'entreprise requis.");
    const courriel = texte(fd, "courriel", 200).toLowerCase();
    if (courriel && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(courriel)) throw new InvitationRefusee("Courriel invalide.");
    const data = {
      nomCommercial, raisonSociale,
      neq: ouNull(texte(fd, "neq", 20)), licenceRbq: ouNull(texte(fd, "licenceRbq", 30)),
      adresse: ouNull(texte(fd, "adresse")), ville: ouNull(texte(fd, "ville", 120)), codePostal: ouNull(texte(fd, "codePostal", 10).toUpperCase()),
      telephone: ouNull(texte(fd, "telephone", 30)), courriel: ouNull(courriel), siteWeb: ouNull(texte(fd, "siteWeb", 200)),
      representant: ouNull(texte(fd, "representant", 120)),
    };
    await prismaPourOrg(prisma, org).organizationSettings.upsert({ where: { organizationId: org }, create: { organizationId: org, ...data }, update: data });
    const { viderCacheIdentite } = await import("@/lib/organisation/parametres");
    viderCacheIdentite(org);
    await marquerEtape(org, "infos", "fait");
  }));

/** Étape 3 : inviter un membre de l'équipe (courriel « Battlefield », lien 72 h ; compte existant : invitation à accepter). */
export const inviterMembreDemarrage = action({ nom: "demarrage.inviter", roles: ["ADMIN"] }, () => async (user, fd: FormData) =>
  essayer(async () => {
    const org = await orgNonOperatrice();
    const r = await inviterMembre(org, { nom: fd.get("nom"), courriel: fd.get("courriel"), role: fd.get("role") }, user);
    // Même réponse que le courriel ait déjà un compte ou non (aucune fuite d'existence, audit C1).
    if (!r.envoye) throw new InvitationRefusee("Invitation enregistrée, mais le courriel n'est pas parti : réessayez plus tard.");
  }));

/** Étape 4 : import de clients (CSV). */
export const importerClientsDemarrage = action({ nom: "demarrage.clients", roles: ["ADMIN"] }, () => async (_user, fd: FormData) => {
  const org = await orgNonOperatrice().catch(() => null);
  if (!org) return { ok: false, error: "Assistant réservé aux nouvelles entreprises." };
  const f = fd.get("fichier");
  let csv = texte(fd, "csv", 5_000_000);
  if (f instanceof File && f.size > 0) {
    if (f.size > 5 * 1024 * 1024) return { ok: false, error: "Fichier trop gros (5 Mo au plus)." };
    csv = await f.text();
  }
  const r = await importerClients(org, csv);
  if (r.crees > 0) await marquerEtape(org, "clients", "fait");
  revalidatePath(CHEMIN);
  if (!r.crees) return { ok: false, error: r.erreurs.join(" ") || "Aucun client importé." };
  return { ok: true, crees: r.crees, doublons: r.doublons, erreurs: r.erreurs };
});

/** Étape 5 : numéros de taxes et premier compte bancaire. */
export const enregistrerFinancesDemarrage = action({ nom: "demarrage.finances", roles: ["ADMIN"] }, () => async (_user, fd: FormData) =>
  essayer(async () => {
    const org = await orgNonOperatrice();
    const db = prismaPourOrg(prisma, org);
    await db.organizationSettings.update({ where: { organizationId: org }, data: { numeroTps: ouNull(texte(fd, "numeroTps", 30)), numeroTvq: ouNull(texte(fd, "numeroTvq", 30)) } });
    const nom = texte(fd, "banqueNom", 120);
    if (nom) {
      const accountId = texte(fd, "accountId", 60);
      const compte = await db.account.findFirst({ where: { id: accountId, type: "ACTIF", actif: true }, select: { id: true } });
      if (!compte) throw new InvitationRefusee("Choisissez le compte de trésorerie du grand livre.");
      if ((await accesBanqueCourant()) && (await db.bankAccount.count()) === 0) { // plan 20 : banque de Exemple = l'admin seulement
        await db.bankAccount.create({ data: { organizationId: org, nom, accountId: compte.id, numeroCompte: ouNull(texte(fd, "numeroCompte", 40)) } });
      }
    }
    await marquerEtape(org, "finances", "fait");
  }));
