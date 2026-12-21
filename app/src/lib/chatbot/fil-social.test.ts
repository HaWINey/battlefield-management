import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ cbx: vi.fn(), org: "org_principale" }));
vi.mock("@/lib/mcp/outils-chatbot", () => ({ cbx: h.cbx }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => h.org }));
vi.mock("@/lib/organisation/parametres", () => ({ ORG_OPERATEUR_ID: "org_principale", getIdentite: async () => ({ nom: "Toitures Test" }) }));
vi.mock("@/lib/journal", () => ({ journal: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
import { grouperParCanal, identifiantsContact, repondreSocial } from "./fil-social";

const msg = (id: string, ci: string, type: "incoming" | "outgoing", t: string, sender = "bot") =>
  ({ id, conversationId: "9", contactInboxId: ci, createdAt: t, messageType: type, senderType: type === "incoming" ? "contact" : sender, text: `m${id}` }) as Record<string, unknown>;

beforeEach(() => {
  h.cbx.mockReset();
  h.org = "org_principale";
});

describe("fil Messenger / Instagram", () => {
  it("identifiants : téléphone E.164 puis courriel", () => {
    expect(identifiantsContact("(581) 555-1469", "A@B.ca")).toEqual(["phone:+15815551469", "email:a@b.ca"]);
    expect(identifiantsContact("123", null)).toEqual([]);
  });

  it("sépare les messages par canal", () => {
    const conv = { botEnabled: false, contactInboxes: [{ id: "1", inboxId: "10", channel: "messenger" }, { id: "2", inboxId: "20", channel: "instagram" }] } as never;
    const c = grouperParCanal("9", conv, [msg("a", "1", "incoming", "2026-11-20T10:00:00Z"), msg("b", "2", "outgoing", "2026-11-20T11:00:00Z")] as never);
    expect(c.map((x) => [x.canal, x.inboxId, x.messages.length, x.botActif])).toEqual([["Messenger", "10", 1, false], ["Instagram", "20", 1, false]]);
    expect(c[0].dernierMessageClient).toBe("2026-11-20T10:00:00Z");
  });

  it("réponse : refuse un prix, signe « Exemple », envoie dans le canal choisi", async () => {
    expect(await repondreSocial("9", "10", "Ce sera 4 500 $")).toMatchObject({ ok: false });
    expect(h.cbx).not.toHaveBeenCalled();
    h.cbx.mockResolvedValue({ data: { id: "m1" } });
    expect(await repondreSocial("9", "10", "Bonjour !")).toEqual({ ok: true });
    expect(h.cbx).toHaveBeenCalledWith("/v1/conversations/9/messages", { method: "POST", body: { text: "Bonjour !\n\nExemple", inboxId: "10" } });
  });

  it("réponse d'une autre entreprise : signée de SON nom, jamais « Exemple »", async () => {
    h.org = "org_b";
    h.cbx.mockResolvedValue({ data: { id: "m1" } });
    expect(await repondreSocial("9", "10", "Bonjour !")).toEqual({ ok: true });
    expect(h.cbx).toHaveBeenCalledWith("/v1/conversations/9/messages", { method: "POST", body: { text: "Bonjour !\n\nToitures Test", inboxId: "10" } });
  });
});
