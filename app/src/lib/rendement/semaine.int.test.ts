/**
 * L7-05 — lecture de l'onglet Semaine sur une base JETABLE (scripts/tests-integration.sh) : les requêtes tournent (avec et
 * sans bloc Argent) et les chiffres d'une semaine de mars 2020 (vide sinon) sont ceux des fiches créées ici : leads
 * valides (bidon et archivé exclus), RDV manqués, soumissions envoyées, ventes signées.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { lireSemaine } from "./semaine";

const ORG = "org_principale";
const db = prismaPourOrg(prisma, ORG);
// Mercredi 11 mars 2020 : la semaine précédente complète est celle du lundi 2 mars 2020.
const MAINTENANT = new Date("2020-03-11T15:00:00Z");
const leadIds: string[] = [];
const quoteIds: string[] = [];

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prismaPlateforme.organization.upsert({ where: { id: ORG }, update: {}, create: { id: ORG, nom: "Exemple (test)", estOperateur: true } });
}, 120_000);

afterAll(async () => {
  if (quoteIds.length) await db.quote.deleteMany({ where: { id: { in: quoteIds } } });
  if (leadIds.length) await db.lead.deleteMany({ where: { id: { in: leadIds } } });
  await prisma.$disconnect();
});

describe("L7-05 — onglet Semaine (base réelle)", () => {
  it("les requêtes tournent, avec et sans le bloc Argent", async () => {
    const sans = await lireSemaine(ORG, { avecArgent: false });
    expect(sans.blocs.argent).toBeNull();
    expect(sans.blocs.leads.length).toBeGreaterThan(0);
    const avec = await lireSemaine(ORG, { avecArgent: true, decalage: 0 });
    expect(avec.blocs.argent?.map((l) => l.cle)).toContain("carnet");
    expect(avec.semaine.enCours).toBe(true);
  }, 60_000);

  it("une semaine connue : leads valides, RDV manqués, soumissions envoyées, ventes signées", async () => {
    const t = (iso: string) => new Date(iso);
    const valide1 = await db.lead.create({ data: { organizationId: ORG, title: "Julie Tremblay L7-05", createdAt: t("2020-03-03T15:00:00Z"), premierAppelLe: t("2020-03-03T15:03:00Z") } });
    const valide2 = await db.lead.create({ data: { organizationId: ORG, title: "Marc Gagnon L7-05", createdAt: t("2020-03-04T15:00:00Z") } });
    const bidon = await db.lead.create({ data: { organizationId: ORG, title: "test", createdAt: t("2020-03-04T16:00:00Z") } });
    const archive = await db.lead.create({ data: { organizationId: ORG, title: "Paul Roy L7-05", createdAt: t("2020-03-05T15:00:00Z"), archivedAt: t("2020-03-06T15:00:00Z") } });
    leadIds.push(valide1.id, valide2.id, bidon.id, archive.id);
    await db.appointment.create({ data: { organizationId: ORG, leadId: valide1.id, dateHeure: t("2020-03-05T18:00:00Z"), statut: "NO_SHOW" } });
    await db.appointment.create({ data: { organizationId: ORG, leadId: valide2.id, dateHeure: t("2020-03-06T18:00:00Z"), statut: "COMPLETE" } });
    const suffixe = Date.now().toString(36);
    const envoyee = await db.quote.create({ data: { organizationId: ORG, numero: `T-L705-A-${suffixe}`, leadId: valide2.id, status: "ENVOYE", sousTotal: 8000, premierEnvoiLe: t("2020-03-07T15:00:00Z") } });
    const signee = await db.quote.create({ data: { organizationId: ORG, numero: `T-L705-B-${suffixe}`, leadId: valide1.id, status: "ACCEPTE", sousTotal: 10000, signedAt: t("2020-03-06T15:00:00Z") } });
    quoteIds.push(envoyee.id, signee.id);

    const s = await lireSemaine(ORG, { avecArgent: false, maintenant: MAINTENANT });
    expect(s.semaine.jourDebut).toBe("2020-03-02");
    expect(s.semaine.cle).toBe("2020-W10");
    const val = (bloc: "leads" | "vente", cle: string) => s.blocs[bloc].find((l) => l.cle === cle)!.semaine;
    expect(val("leads", "leadsValides").valeur).toBe(2);
    expect(val("leads", "delaiAppel").valeur).toBe(3);
    expect(val("leads", "rdvManques").texte).toBe("1 / 2");
    expect(val("vente", "soumissionsEnvoyees").valeur).toBe(1);
    expect(val("vente", "soumissionsEnvoyeesMontant").valeur).toBe(8000);
    expect(val("vente", "ventesSignees").valeur).toBe(10000);
    expect(val("vente", "ticketMoyen").valeur).toBe(10000);
    // Les 4 semaines d'avant sont vides : moyenne des leads = 0 (0 est une valeur), délai sans valeur (trous).
    expect(s.blocs.leads.find((l) => l.cle === "leadsValides")!.moyenne.valeur).toBe(0);
    expect(s.blocs.leads.find((l) => l.cle === "delaiAppel")!.moyenne.valeur).toBeNull();
  }, 60_000);
});
