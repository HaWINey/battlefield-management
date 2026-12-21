/**
 * L1-01 — un refus de la garde d'envoi (EnvoiRefuse) est DÉFINITIF : FAILED tout de suite, sans réessai ni alerte de
 * bogue à l'admin. Une autre erreur garde les réessais habituels. Aucune base : réservation et handlers simulés.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  handler: vi.fn(),
  echec: vi.fn(),
  alerterBug: vi.fn(async () => false),
  reserver: vi.fn(),
  activite: vi.fn(async () => ({})),
}));

vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, ignorerErreur: () => () => undefined }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: { activity: { create: h.activite } }, orgId: "org1" }) }));
vi.mock("@/lib/acces/droits", () => ({ exigerFonction: async () => undefined, estFonctionNonIncluse: () => false }));
vi.mock("@/lib/acces/fonctions", () => ({ fonctionDeJob: () => null }));
vi.mock("@/lib/acces/erreurs", () => ({ estQuotaDepasse: () => false }));
vi.mock("@/lib/notify-admin", () => ({ alerterBug: h.alerterBug }));
vi.mock("@/lib/courriel/boite", () => ({ estBoiteAbsente: () => false }));
vi.mock("@/lib/organisation/integrations", () => ({ IntegrationAbsente: class IntegrationAbsente extends Error {} }));
vi.mock("@/lib/organisation/contexte", () => ({ avecOrganisation: (_o: string, fn: () => Promise<unknown>) => fn() }));
vi.mock("@/lib/actions/soumission-followup", () => ({ traiterSuiviSoumission: h.handler }));
vi.mock("@/lib/actions/lead-followup", () => ({ traiterSuiviLead: h.handler }));
vi.mock("@/lib/actions/partenaire-followup", () => ({ traiterSuiviPartenaire: h.handler }));
vi.mock("@/lib/actions/partenaires-web", () => ({ traiterRechercheCourriels: h.handler }));
vi.mock("@/lib/actions/paiement-rappel", () => ({ traiterRappelPaiement: h.handler }));
vi.mock("@/lib/actions/campagne", () => ({ traiterCampagne: h.handler }));
vi.mock("@/lib/actions/scrape-leads", () => ({ traiterScrapeLeads: h.handler, traiterEnrichLeads: h.handler, traiterEnrichWebsites: h.handler }));
vi.mock("./rappels", () => ({ handleNotifChantier: h.handler, handleRappelRdv: h.handler, handleRappelRdvClient: h.handler, handleSendSms: h.handler }));
vi.mock("./reservation", () => ({
  reserverJobsDus: h.reserver,
  recupererJobsBloques: async () => 0,
  terminerJob: vi.fn(async () => undefined),
  reporterJob: vi.fn(async () => undefined),
  echecJob: h.echec,
}));

import { executerJobsDus } from "./executer";
import { EnvoiRefuse } from "@/lib/envoi/erreurs";
import { ErreurTwilioDefinitive } from "@/lib/twilio";

const JOB = { id: "job1", type: "SUIVI_LEAD", organizationId: "org1", payload: {}, attempts: 0 };

beforeEach(() => {
  h.handler.mockReset();
  h.echec.mockReset().mockResolvedValue({ statut: "FAILED", essais: 5 });
  h.alerterBug.mockClear();
  h.activite.mockClear();
  h.reserver.mockResolvedValue([JOB]);
});

describe("executerJobsDus — refus de la garde d'envoi", () => {
  it("EnvoiRefuse → échec DÉFINITIF (aucun réessai), aucune alerte de bogue", async () => {
    h.handler.mockRejectedValue(new EnvoiRefuse("DESABONNE", "SMS"));
    const bilan = await executerJobsDus();
    expect(bilan.echecs).toBe(1);
    expect(h.echec).toHaveBeenCalledTimes(1);
    expect(h.echec.mock.calls[0][3]).toBe(true); // definitif
    expect(h.alerterBug).not.toHaveBeenCalled();
  });

  it("autre erreur au dernier essai → alerte de bogue (comportement inchangé)", async () => {
    h.handler.mockRejectedValue(new Error("Twilio en panne"));
    await executerJobsDus();
    expect(h.echec.mock.calls[0][3]).toBe(false);
    expect(h.alerterBug).toHaveBeenCalledTimes(1);
  });
});

describe("executerJobsDus — refus Twilio définitif (L2B-43)", () => {
  it("20003 (jeton refusé) → FAILED au 1er essai, UNE alerte claire, activité sur la fiche du lead", async () => {
    h.reserver.mockResolvedValue([{ ...JOB, payload: { leadId: "lead1" } }]);
    h.echec.mockResolvedValue({ statut: "FAILED", essais: 1 });
    h.handler.mockRejectedValue(new ErreurTwilioDefinitive("Twilio 401 (code 20003) : identifiants Twilio refusés", 20003, 401));
    await executerJobsDus();
    expect(h.echec.mock.calls[0][3]).toBe(true); // definitif : aucun réessai
    expect(h.alerterBug).toHaveBeenCalledTimes(1);
    expect(h.alerterBug.mock.calls[0]).toEqual([expect.stringContaining("twilio-20003"), expect.stringMatching(/Jeton Twilio refusé/)]);
    expect(h.activite).toHaveBeenCalledWith({ data: expect.objectContaining({ leadId: "lead1", contenu: expect.stringMatching(/^Texto non envoyé : .*20003/) }) });
  });

  it("numéro invalide (21211) → définitif, activité, aucune alerte à l'admin", async () => {
    h.reserver.mockResolvedValue([{ ...JOB, payload: { leadId: "lead1" } }]);
    h.handler.mockRejectedValue(new ErreurTwilioDefinitive("Twilio 400 (code 21211) : numéro de destinataire invalide", 21211, 400));
    await executerJobsDus();
    expect(h.echec.mock.calls[0][3]).toBe(true);
    expect(h.alerterBug).not.toHaveBeenCalled();
    expect(h.activite).toHaveBeenCalledTimes(1);
  });
});
