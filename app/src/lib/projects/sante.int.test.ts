import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/** Santé des projets sur base JETABLE : alerte au passage au rouge (une seule fois par raison) et résumé du lundi. */
const textos: string[] = [];
vi.mock("@/lib/notify-admin", () => ({
  texterAdmin: vi.fn(async (t: string) => { textos.push(t); }),
  texterAdminSeulement: vi.fn(async () => undefined),
  lienCrm: (c: string) => `https://crm.test${c}`,
  estContactInterne: () => false,
  alerterBug: vi.fn(async () => false),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { startProject } from "./start";
import { santesProjets } from "./sante";
import { planifierSanteProjets, traiterSanteProjets, ecrireReglagesSante } from "./sante-taches";
import { creerOrganisationTest, creerSoumission, optionPave, resultat, type OrgTest } from "./fabrique-int-test";

const ORG = "org_test_sante_projets";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined), 60_000);
let t: OrgTest;
let projectId = "";

// Lundi 10 juin 2030, 9 h à Québec (13 h UTC) ; mardi 11 juin.
const LUNDI = new Date("2030-06-10T13:00:00Z");
const MARDI = new Date("2030-06-11T13:00:00Z");
const alertes = () => textos.filter((x) => x.startsWith("🔴"));
const resumes = () => textos.filter((x) => x.startsWith("Chantiers :"));

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Santé test");
  await avecOrganisation(ORG, async () => {
    const q = await creerSoumission(t, resultat([optionPave(1, t.vendorId)]), { titre: "Pavé Santé" });
    const r = await startProject(q.quoteId, { mode: "auto" });
    if (!r.ok || r.etat !== "GENERE") throw new Error("plan non généré");
    projectId = r.projectId!;
    // En chantier, fin prévue dépassée au lundi 10 juin 2030 ; dépôt reçu.
    await t.db.project.update({ where: { id: projectId }, data: { name: "Pavé Santé", status: "EN_COURS", dateDebut: new Date("2030-06-03T00:00:00Z"), dateFin: new Date("2030-06-05T00:00:00Z") } });
    await t.db.projectStart.update({ where: { projectId }, data: { acompteMontant: new Prisma.Decimal(1150), acompteRecuLe: new Date() } });
  });
}, 120_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("santé des projets", () => {
  it("le projet en retard est rouge, raison sans montant", async () => {
    const s = (await santesProjets(undefined, LUNDI)).get(projectId)!;
    expect(s.niveau).toBe("rouge");
    expect(s.details.filter((d) => d.niveau === "rouge").map((d) => d.code)).toEqual(["FIN_DEPASSEE"]);
    expect(s.raisons.join(" ")).not.toMatch(/\$/);
  });

  it("tâche du lundi : un seul job par jour ; un texto d'alerte et le résumé, puis plus rien au deuxième passage", async () => {
    expect(await planifierSanteProjets(LUNDI)).toBe(true);
    expect(await planifierSanteProjets(LUNDI)).toBe(false);
    expect(await planifierSanteProjets(new Date("2030-06-10T02:00:00Z"))).toBe(false); // 22 h la veille : hors matinée
    const jobs = await t.db.scheduledJob.findMany({ where: { type: "SANTE_PROJETS" } });
    expect(jobs).toHaveLength(1);
    expect(await traiterSanteProjets(jobs[0], LUNDI)).toMatchObject({ alertes: 1, resume: true });
    expect(alertes()).toEqual([`🔴 Pavé Santé : fin prévue dépassée de 5 jours. https://crm.test/projets/${projectId}`]);
    expect(resumes()).toHaveLength(1);
    expect(resumes()[0]).toMatch(/^Chantiers : 1 en chantier\. 🔴 Pavé Santé \(fin prévue dépassée de 5 jours\)\./);
    // Relancé (nouvel essai du job) : ni deuxième alerte, ni deuxième résumé.
    expect(await traiterSanteProjets(jobs[0], LUNDI)).toMatchObject({ alertes: 0, resume: false });
    expect(textos).toHaveLength(2);
  });

  it("une NOUVELLE raison rouge (dépôt en retard) : un texto, pour elle seulement ; pas de résumé le mardi", async () => {
    await t.db.projectStart.update({ where: { projectId }, data: { acompteRecuLe: null } });
    expect(await traiterSanteProjets({ payload: { jour: "2030-06-11" } }, MARDI)).toMatchObject({ alertes: 1, resume: false });
    expect(alertes()).toHaveLength(2);
    expect(alertes()[1]).toMatch(/^🔴 Pavé Santé : dépôt non reçu, en retard de \d+ jours\. /);
    expect(await traiterSanteProjets({ payload: { jour: "2030-06-11" } }, MARDI)).toMatchObject({ alertes: 0 });
    expect(textos).toHaveLength(3);
    const etat = JSON.parse((await t.db.appSetting.findFirst({ where: { key: `projets:sante:${projectId}` } }))!.value);
    expect(etat).toMatchObject({ niveau: "rouge", alertees: ["FIN_DEPASSEE", "DEPOT_EN_RETARD"] });
  });

  it("résumé coupé par le réglage : rien le lundi suivant", async () => {
    await ecrireReglagesSante({ resumeHebdo: false });
    const lundi = new Date("2030-06-17T13:00:00Z");
    expect(await traiterSanteProjets({ payload: { jour: "2030-06-17" } }, lundi)).toMatchObject({ resume: false });
    expect(resumes()).toHaveLength(1);
  });
});
