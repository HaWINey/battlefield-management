import { describe, expect, it } from "vitest";
import { fusionnerDevis, liensApresModification, liensContradictoires } from "./devis-liens";

describe("liensApresModification — le formulaire n'efface jamais le lien qu'il ne montre pas", () => {
  it("cas SOU-2026-0042 : devis client + lead, destinataire = client → le lead est conservé", () => {
    expect(liensApresModification({ clientId: "C", leadId: "L" }, { clientId: "C", leadId: null })).toEqual({ clientId: "C", leadId: "L" });
  });
  it("destinataire = lead → le client est conservé", () => {
    expect(liensApresModification({ clientId: "C", leadId: "L" }, { clientId: null, leadId: "L" })).toEqual({ clientId: "C", leadId: "L" });
  });
  it("changer de client garde le lead (la contradiction est vérifiée à part)", () => {
    expect(liensApresModification({ clientId: "C", leadId: "L" }, { clientId: "C2", leadId: null })).toEqual({ clientId: "C2", leadId: "L" });
  });
  it("devis avec un seul lien : inchangé", () => {
    expect(liensApresModification({ clientId: null, leadId: "L" }, { clientId: null, leadId: "L" })).toEqual({ clientId: null, leadId: "L" });
    expect(liensApresModification({ clientId: "C", leadId: null }, { clientId: "C", leadId: null })).toEqual({ clientId: "C", leadId: null });
  });
});

describe("liensContradictoires", () => {
  it("client du lead ≠ client du devis → contradiction", () => expect(liensContradictoires("C", "C2")).toBe(true));
  it("même client, ou lead sans client, ou devis sans client → pas de contradiction", () => {
    expect(liensContradictoires("C", "C")).toBe(false);
    expect(liensContradictoires("C", null)).toBe(false);
    expect(liensContradictoires(null, "C")).toBe(false);
  });
});

describe("fusionnerDevis", () => {
  it("sans doublon, du plus récent au plus ancien", () => {
    const a = { id: "37", createdAt: new Date("2026-10-08") };
    const b = { id: "42", createdAt: new Date("2026-10-15") };
    const c = { id: "43", createdAt: new Date("2026-10-16") };
    expect(fusionnerDevis([a], [a, b, c]).map((q) => q.id)).toEqual(["43", "42", "37"]);
  });
});
