/**
 * Module 16 — jeux de données des tests d'INTÉGRATION du démarrage de projet (base jetable seulement). Chaque appel
 * crée une organisation de test complète (réglages, responsable, tâches types, fournisseur avec délai de livraison),
 * puis des soumissions ACCEPTEES avec leur estimation V2.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import type { ResultatEstimation } from "@/lib/estimate/types";
import { detail, materiau, option, resultat, sousTraitance, tache } from "./fabrique-test";

export const FOURNISSEUR_SECRET = "Carrière Secrète";

export async function creerOrganisationTest(id: string, nom: string) {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prisma.organization.create({ data: { id, nom } });
  const db = prismaPourOrg(prisma, id);
  await db.organizationSettings.create({
    data: {
      organizationId: id, raisonSociale: `${nom} inc.`, nomCommercial: nom, courriel: "info@exemple.test", telephone: "418 555-0101", adresse: "1 rue Principale", ville: "Québec",
      codePostal: "G1A 1A1", signatureCommunications: nom, interacCourriel: "paiement@exemple.test", interacQuestion: "Nom de l'entreprise ?", interacReponse: "exemple",
    } as never,
  });
  const s = `${id}-${Date.now().toString(36)}`;
  const user = await prisma.user.create({ data: { email: `resp-${s}@test.local`, name: "Responsable", passwordHash: "x", role: "ADMIN" } });
  await db.workTask.createMany({
    data: [
      { organizationId: id, code: "EXC", nom: "Excavation", categorie: "TERRASSEMENT", unite: "vg³", tauxProduction: new Prisma.Decimal(1), ordre: 1, prerequisCodes: [] },
      { organizationId: id, code: "PAVE", nom: "Pose du pavé", categorie: "TERRASSEMENT", unite: "pi²", tauxProduction: new Prisma.Decimal(10), ordre: 2, prerequisCodes: ["EXC"] },
      { organizationId: id, code: "CERA", nom: "Pose de céramique", categorie: "FINITION", unite: "pi²", tauxProduction: new Prisma.Decimal(10), ordre: 3, prerequisCodes: [] },
    ],
  });
  const vendor = await db.vendor.create({ data: { organizationId: id, nom: FOURNISSEUR_SECRET } });
  await db.vendorDeliveryRule.create({ data: { organizationId: id, vendorId: vendor.id, delaiJours: 2 } });
  return { db, orgId: id, userId: user.id, vendorId: vendor.id };
}
export type OrgTest = Awaited<ReturnType<typeof creerOrganisationTest>>;

/** Option type d'un pavé : excavation (1 jour) puis pose (2 jours), 15,5 t de pierre livrée, un sous-traitant. */
export function optionPave(numero: number, vendorId: string, o: { pierre?: number; titre?: string } = {}) {
  return option(numero, {
    titre: o.titre ?? `Pavé uni ${numero}`,
    jours: [["EXC"], ["PAVE"], ["PAVE"]],
    taches: [tache("EXC", [1], { heuresPersonne: 37.5 }), tache("PAVE", [2, 3], { heuresPersonne: 41.25 })],
    materiaux: [materiau("PIERRE", o.pierre ?? 15.5, { nom: "Pierre 0-3/4", unite: "tonne", vendorId, vendorNom: FOURNISSEUR_SECRET, prixUnitaire: 23.17, montant: 359.14 })],
    livraisons: [{ vendorId, vendorNom: FOURNISSEUR_SECRET, voyages: 1, tonnes: 15.5, frais: 140 }],
    detailLignes: detail([{ code: "EXC", materiaux: ["PIERRE"] }]),
    sousTraitance: [sousTraitance("arpentage", { sousTraitantNom: "Arpenteur Secret" })],
  });
}

let compteur = 0;

/** Soumission ACCEPTEE (signée) + estimation V2. Total 4 599,00 $, versements 25 / 75. */
export async function creerSoumission(
  t: OrgTest,
  r: ResultatEstimation,
  o: { signedOptions?: unknown; signedAt?: Date; projectId?: string | null; clientId?: string | null; responsableId?: string | null; lignes?: string[]; dateDebutProposee?: string; titre?: string; email?: string | null } = {},
) {
  const n = ++compteur;
  const titre = o.titre ?? `Projet test ${n}`;
  const lead = await t.db.lead.create({
    data: {
      organizationId: t.orgId, title: titre, stage: "SOUMISSION", assignedToId: o.responsableId === undefined ? t.userId : o.responsableId,
      contacts: { create: [{ organizationId: t.orgId, nom: `Julie Client${n}`, email: o.email === undefined ? `julie${n}@client.test` : o.email, telephone: "418 555-0199" }] },
    } as never,
  });
  const lignes = o.lignes ?? r.options.map((x) => `Option ${x.numero} — ${x.titre}`);
  const quote = await t.db.quote.create({
    data: {
      organizationId: t.orgId, numero: `SOU-T-${String(n).padStart(4, "0")}`, status: "ACCEPTE", signedAt: o.signedAt ?? new Date(), leadId: lead.id, clientId: o.clientId ?? null, projectId: o.projectId ?? null,
      sousTotal: new Prisma.Decimal(4000), tps: new Prisma.Decimal(200), tvq: new Prisma.Decimal(399), total: new Prisma.Decimal(4599), typeSoumission: "EXTERIEUR",
      aiDraft: { draft: { versements: [25, 75] } }, signedOptions: o.signedOptions === undefined ? Prisma.DbNull : (o.signedOptions as Prisma.InputJsonValue),
      ...(o.dateDebutProposee ? { dateDebutProposee: new Date(`${o.dateDebutProposee}T00:00:00.000Z`) } : {}),
      lignes: { create: lignes.map((description, i) => ({ organizationId: t.orgId, description, montant: new Prisma.Decimal(1000), ordre: i })) },
    } as never,
  });
  const estimate = await t.db.estimate.create({ data: { organizationId: t.orgId, titre, typeSoumission: "EXTERIEUR", leadId: lead.id, quoteId: quote.id, statut: "VERROUILLE", resultat: r as unknown as Prisma.InputJsonValue } as never });
  return { quoteId: quote.id, numero: quote.numero, leadId: lead.id, estimateId: estimate.id };
}

export { resultat };
