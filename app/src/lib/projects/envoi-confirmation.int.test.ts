import { afterAll, beforeAll, beforeEach, describe, expect, it as itVitest, vi } from "vitest";

/**
 * Module 16 (R15–R20) — courriel de confirmation sur base JETABLE : mode AUTO (envoi + copie + activité, aucune
 * demande d'approbation), mode APPROBATION (demande, rien n'est envoyé), demandes d'envoi (confirmation, date,
 * dépôt), échec d'envoi (ECHEC + job de réessai), et l'enchaînement de la signature (startProject auto puis
 * declencherConfirmation). L'envoi de courriels est simulé ; aucun texto ne part (job SEND_SMS seulement).
 */
const orgActive = vi.hoisted(() => ({ id: "org_test_demarrage_envoi" }));
const envoi = vi.hoisted(() => ({ sendEmail: vi.fn(async (_m: { to: string; subject: string; html: string; envoi?: { categorie: string; gabarit?: string } }) => ({ id: "msg" })) }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("@/lib/gmail", async (orig) => ({ ...(await orig<typeof import("@/lib/gmail")>()), sendEmail: envoi.sendEmail }));
vi.mock("@/lib/soumission-copie-signee", () => ({ copieSignee: async () => null }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// Le catalogue du pont MCP (approbations) importe l'authentification : aucune session dans ces tests.
vi.mock("@/auth", () => ({ auth: async () => null, authBrut: async () => null, signIn: vi.fn(), signOut: vi.fn(), handlers: {}, majSession: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { contientMontant } from "@/lib/courriel/transactionnels";
import { startProject } from "./start";
import { apercuConfirmation, courrielDateDebut, courrielRappelDepot, declencherConfirmation, demanderEnvoi } from "./envoi-confirmation";
import { creerOrganisationTest, creerSoumission, FOURNISSEUR_SECRET, optionPave, resultat, type OrgTest } from "./fabrique-int-test";

const ORG = orgActive.id;
/** Chaque test tourne dans l'organisation de test (comme une entrée publique : avecOrganisation). */
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;
const normal = (s: string) => s.replace(/[  ]/g, " ");

beforeAll(async () => {
  t = await creerOrganisationTest(ORG, "Envoi test");
}, 60_000);
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(() => envoi.sendEmail.mockClear());

const mode = (m: "AUTO" | "APPROBATION" | "DESACTIVE") => t.db.organizationSettings.update({ where: { organizationId: ORG }, data: { courrielConfirmationMode: m } });

/** Signature : plan généré par startProject (mode auto), comme la route de signature. */
async function signer(o: { email?: string | null } = {}) {
  const s = await creerSoumission(t, resultat([optionPave(1, t.vendorId)]), { email: o.email });
  const r = await startProject(s.quoteId, { mode: "auto" });
  if (!r.ok || r.etat !== "GENERE") throw new Error(JSON.stringify(r));
  return { ...s, projectId: r.projectId! };
}
const etat = (projectId: string) => t.db.projectStart.findUniqueOrThrow({ where: { projectId } });

describe("R15 — à la signature", () => {
  it("mode AUTO : envoyé une fois, statut ENVOYE, copie et activité enregistrées, aucune ActionEnAttente, texto sans montant planifié", async () => {
    await mode("AUTO");
    const s = await signer();
    const attentes = await t.db.actionEnAttente.count();
    expect(await declencherConfirmation(s.projectId, s.numero)).toBe("ENVOYE");
    expect(envoi.sendEmail).toHaveBeenCalledTimes(1);
    const m = envoi.sendEmail.mock.calls[0][0];
    expect(m.to).toMatch(/^julie\d+@client\.test$/);
    expect(normal(m.html)).toContain("1 149,75 $");
    expect(m.envoi).toMatchObject({ categorie: "CLIENT_TRANSACTION", gabarit: "confirmation_signature", automatique: true });
    const ps = await etat(s.projectId);
    expect(ps.courrielConfirmationStatut).toBe("ENVOYE");
    expect(ps.courrielConfirmationLe).not.toBeNull();
    expect((ps.courrielConfirmationCopie as { html: string; a: string }).html).toBe(m.html);
    expect(await t.db.activity.count({ where: { projectId: s.projectId, type: "COURRIEL" } })).toBe(1);
    expect(await t.db.actionEnAttente.count()).toBe(attentes);
    const sms = await t.db.scheduledJob.findFirstOrThrow({ where: { type: "SEND_SMS", payload: { path: ["leadId"], equals: s.leadId } } });
    expect(contientMontant((sms.payload as { body: string }).body)).toBe(false);
  });

  it("mode APPROBATION : ActionEnAttente créée, rien n'est envoyé", async () => {
    await mode("APPROBATION");
    const s = await signer();
    expect(await declencherConfirmation(s.projectId, s.numero)).toBe("EN_ATTENTE_APPROBATION");
    expect(envoi.sendEmail).not.toHaveBeenCalled();
    const a = await t.db.actionEnAttente.findFirstOrThrow({ where: { arguments: { path: ["projectId"], equals: s.projectId } } });
    expect(a.outil).toBe("action:demarrage-projet.envoyerConfirmation");
    expect((await etat(s.projectId)).courrielConfirmationStatut).toBe("EN_ATTENTE_APPROBATION");
  });

  it("mode DESACTIVE : rien", async () => {
    await mode("DESACTIVE");
    const s = await signer();
    expect(await declencherConfirmation(s.projectId, s.numero)).toBe("DESACTIVE");
    expect(envoi.sendEmail).not.toHaveBeenCalled();
    expect((await etat(s.projectId)).courrielConfirmationStatut).toBe("NON_ENVOYE");
  });

  it("R20 — échec de l'envoi en AUTO : statut ECHEC + job COURRIEL_CONFIRMATION", async () => {
    await mode("AUTO");
    const s = await signer();
    envoi.sendEmail.mockRejectedValueOnce(new Error("Gmail indisponible"));
    expect(await declencherConfirmation(s.projectId, s.numero)).toBe("ECHEC");
    expect((await etat(s.projectId)).courrielConfirmationStatut).toBe("ECHEC");
    expect(await t.db.scheduledJob.count({ where: { type: "COURRIEL_CONFIRMATION", status: "PENDING", payload: { path: ["projectId"], equals: s.projectId } } })).toBe(1);
  });

  it("client sans courriel : ECHEC, rien envoyé, pas de job de réessai", async () => {
    await mode("AUTO");
    const s = await signer({ email: null });
    // La fabrique donne le même téléphone à tous les leads : le projet retrouve donc le client d'un test précédent, qui a
    // un courriel. Le cas testé est « AUCUNE adresse » : on vide aussi celle de ce client.
    await t.db.client.updateMany({ where: { projects: { some: { id: s.projectId } } }, data: { email: null } });
    expect(await declencherConfirmation(s.projectId, s.numero)).toBe("ECHEC");
    expect(envoi.sendEmail).not.toHaveBeenCalled();
    expect(await t.db.scheduledJob.count({ where: { type: "COURRIEL_CONFIRMATION", payload: { path: ["projectId"], equals: s.projectId } } })).toBe(0);
  });
});

describe("R16 — tout autre envoi passe par l'approbation", () => {
  for (const [type, outil] of [
    ["confirmation", "action:demarrage-projet.envoyerConfirmation"],
    ["date", "action:demarrage-projet.aviserDateDebut"],
    ["depot", "action:demarrage-projet.rappelerDepot"],
  ] as const) {
    it(`demanderEnvoi(${type}) → ActionEnAttente ${outil}, sendEmail jamais appelé`, async () => {
      await mode("AUTO");
      const s = await signer();
      const r = await demanderEnvoi(s.projectId, type, { nom: "Test" });
      expect(r).toMatchObject({ en_attente: true, outil });
      expect(await t.db.actionEnAttente.count({ where: { outil, arguments: { path: ["projectId"], equals: s.projectId } } })).toBe(1);
      expect(envoi.sendEmail).not.toHaveBeenCalled();
      if (type === "confirmation") expect((await etat(s.projectId)).courrielConfirmationStatut).toBe("EN_ATTENTE_APPROBATION");
    });
  }
});

describe("R17–R19 — contenu réel (base)", () => {
  it("apercuConfirmation : total, taxes, dépôt, façons de payer, date et déroulement ; aucun fournisseur, aucune heure, aucun coût interne", async () => {
    await mode("AUTO");
    const s = await signer();
    const a = await apercuConfirmation(s.projectId);
    if (!a.ok) throw new Error(a.error);
    const txt = normal(a.html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
    for (const x of ["Total 4 599,00 $", "TPS 200,00 $", "TVQ 399,00 $", "Montant du dépôt : 1 149,75 $", "Virement Interac à paiement@exemple.test", "Chèque à l'ordre de Envoi test inc.", "Date de début prévue", "à confirmer : nous vous appelons d'ici 48 h", "Durée prévue : 3 jours ouvrables", "Excavation", "Pose du pavé"]) {
      expect(txt, x).toContain(x);
    }
    expect(txt).not.toContain(FOURNISSEUR_SECRET);
    expect(txt).not.toContain("Arpenteur Secret");
    expect(txt.replace("d'ici 48 h", "")).not.toMatch(/\d+([.,]\d+)?\s?(h|heures?)\b/);
    expect(txt).not.toMatch(/23,17|359,14|37,5|41,25/);
    expect(a.texto && contientMontant(a.texto)).toBe(false);
  });

  it("courriels « date de début » et « rappel du dépôt » : aucun montant", async () => {
    const s = await signer();
    for (const c of [await courrielDateDebut(s.projectId), await courrielRappelDepot(s.projectId)]) {
      if (!c.ok) throw new Error(c.error);
      expect(contientMontant(c.html.replace(/<[^>]+>/g, " "))).toBe(false);
    }
  });
});
