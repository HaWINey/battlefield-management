import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const tx = { contact: { deleteMany: vi.fn(), createMany: vi.fn() } };
  return { tx, transaction: vi.fn(async (f: (t: typeof tx) => Promise<unknown>) => f(tx)) };
});
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: { $transaction: h.transaction }, orgId: "org_principale" }) }));

import { chatGuidPourNumero, parseContacts, syncContacts, telephoneDuLead } from "./contacts";

const form = (contacts: unknown[]) => {
  const f = new FormData();
  f.set("contactsJson", JSON.stringify(contacts));
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("telephoneDuLead (L2A-01)", () => {
  it("premier téléphone valide, dans l'ordre de la liste, en E.164", () => {
    expect(telephoneDuLead([{ telephone: null }, { telephone: "418 555-1234" }, { telephone: "581-555-0000" }])).toBe("+14185551234");
  });
  it("numéro invalide ignoré", () => {
    expect(telephoneDuLead([{ telephone: "555-12" }, { telephone: "1 (418) 555-9999" }])).toBe("+14185559999");
  });
  it("aucun numéro : null", () => {
    expect(telephoneDuLead([])).toBeNull();
    expect(telephoneDuLead([{ telephone: "" }, { telephone: "abc" }])).toBeNull();
  });
});

describe("chatGuidPourNumero (L2A-01)", () => {
  it("conversation texto : suit le nouveau numéro", () => expect(chatGuidPourNumero("SMS;-;+14185551234", "+15815550000")).toBe("SMS;-;+15815550000"));
  it("autre identifiant (Messenger) : jamais écrasé", () => expect(chatGuidPourNumero("messenger:123", "+15815550000")).toBe("messenger:123"));
  it("aucun : reste aucun", () => expect(chatGuidPourNumero(null, "+15815550000")).toBeNull());
});

describe("parseContacts (L2A-09)", () => {
  it("contact courriel seul (sans nom) : conservé sous « Contact »", () => {
    expect(parseContacts(form([{ nom: "", email: "jean@exemple.ca" }]))).toEqual([{ nom: "Contact", lien: "PRINCIPAL", email: "jean@exemple.ca", telephone: null }]);
  });
  it("ligne entièrement vide : ignorée", () => {
    expect(parseContacts(form([{ nom: " ", email: "", telephone: "" }]))).toEqual([]);
  });
});

describe("syncContacts (L2A-09)", () => {
  it("efface et recrée dans UNE transaction", async () => {
    await syncContacts({ leadId: "L1" }, [{ nom: "Jean", lien: "PRINCIPAL", email: null, telephone: "4185551234" }]);
    expect(h.transaction).toHaveBeenCalledTimes(1);
    expect(h.tx.contact.deleteMany).toHaveBeenCalledWith({ where: { leadId: "L1" } });
    expect(h.tx.contact.createMany.mock.calls[0][0].data[0]).toMatchObject({ organizationId: "org_principale", leadId: "L1", nom: "Jean", isPrimary: true, ordre: 0 });
  });
});
