import { describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ cbx: vi.fn() }));
vi.mock("@/lib/mcp/outils-chatbot", () => ({ cbx: h.cbx }));
import { aRepondreAutre, extrait, filtrerVue, resumerParPersonne, trierAutres, type FilAutre } from "./commun";
import { canalSocial, filsSociaux, versFilSocial } from "./social";
import type { ConversationApi } from "@/lib/mcp/outils-chatbot";

const t = (iso: string) => new Date(iso);
const fil = (o: Partial<FilAutre> = {}): FilAutre => ({
  canal: "partenaires",
  refId: "r1",
  personne: "Julie",
  detail: null,
  dernier: { entrant: true, auteur: "client", le: t("2026-12-16T15:00:00Z"), extrait: "Bonjour" },
  recuLe: t("2026-12-16T15:00:00Z"),
  traiteLe: null,
  aRepondre: true,
  botActif: null,
  lien: "/referencement",
  ...o,
});

describe("messages hors leads : règles (L7-09)", () => {
  it("à répondre = dernier entrant pas traité depuis ; nouveau message après « traité » = revient", () => {
    expect(aRepondreAutre(true, t("2026-12-16T15:00:00Z"), null)).toBe(true);
    expect(aRepondreAutre(false, t("2026-12-16T15:00:00Z"), null)).toBe(false);
    expect(aRepondreAutre(true, t("2026-12-16T15:00:00Z"), t("2026-12-16T15:00:00Z"))).toBe(false);
    expect(aRepondreAutre(true, t("2026-12-16T16:00:00Z"), t("2026-12-16T15:00:00Z"))).toBe(true);
  });

  it("dernier message et dernier reçu par personne, dans n'importe quel ordre", () => {
    const r = resumerParPersonne(
      [
        { cle: "a", sens: "ENTRANT", texte: "oui", le: t("2026-12-10T15:00:00Z") },
        { cle: "a", sens: "SORTANT", texte: "merci", le: t("2026-12-11T15:00:00Z") },
        { cle: "b", sens: "FORMULAIRE", texte: "tarifs", le: t("2026-12-09T15:00:00Z") },
        { cle: "a", sens: "SORTANT", texte: "bonjour", le: t("2026-12-01T15:00:00Z") },
      ],
      (s) => s === "ENTRANT" || s === "FORMULAIRE",
    );
    expect(r.get("a")?.dernier.texte).toBe("merci");
    expect(r.get("a")?.recuLe).toEqual(t("2026-12-10T15:00:00Z"));
    expect(r.get("b")?.recuLe).toEqual(t("2026-12-09T15:00:00Z"));
  });

  it("tri : dernier reçu d'abord, jamais reçu à la fin", () => {
    const a = fil({ refId: "a", recuLe: t("2026-12-10T15:00:00Z") });
    const b = fil({ refId: "b", recuLe: t("2026-12-12T15:00:00Z") });
    const c = fil({ refId: "c", recuLe: null });
    expect(trierAutres([a, c, b]).map((f) => f.refId)).toEqual(["b", "a", "c"]);
  });

  it("vues : à répondre, bot a la main, fermés, tous", () => {
    const fils = [
      fil({ refId: "repondre" }),
      fil({ refId: "bot", canal: "messenger", aRepondre: false, botActif: true }),
      fil({ refId: "ferme", aRepondre: false, traiteLe: t("2026-12-16T16:00:00Z") }),
    ];
    expect(filtrerVue(fils, "a-repondre").map((f) => f.refId)).toEqual(["repondre"]);
    expect(filtrerVue(fils, "ia").map((f) => f.refId)).toEqual(["bot"]);
    expect(filtrerVue(fils, "fermes").map((f) => f.refId)).toEqual(["ferme"]);
    expect(filtrerVue(fils, "tous")).toHaveLength(3);
  });

  it("extrait : espaces réduits, coupé", () => {
    expect(extrait("  a \n b ")).toBe("a b");
    expect(extrait("x".repeat(300), 10)).toBe(`${"x".repeat(10)}…`);
    expect(extrait(null)).toBe("");
  });
});

const conv = (o: Partial<ConversationApi> = {}): ConversationApi => ({
  id: "42",
  createdAt: "2026-12-15T15:00:00Z",
  lastActivityAt: "2026-12-16T15:00:00Z",
  botEnabled: false,
  contactId: "c1",
  contact: { id: "c1", fullName: "Marc Roy" },
  contactInboxes: [{ id: "ci1", inboxId: "7", channel: "messenger", inbox: { name: "Exemple Construction" } }],
  messages: [{ id: "m1", conversationId: "42", createdAt: "2026-12-16T15:00:00Z", messageType: "incoming", senderType: "contact", text: "Avez-vous des places en janvier ?" }],
  ...o,
});

describe("Messenger / Instagram : une conversation ChatbotX → une ligne (L7-09)", () => {
  it("canal : Messenger, Instagram, sinon ignoré", () => {
    expect(canalSocial("messenger")).toBe("messenger");
    expect(canalSocial("instagram")).toBe("instagram");
    expect(canalSocial("whatsapp")).toBeNull();
  });

  it("bot coupé et client qui a écrit en dernier = à répondre, lien vers le cadre ChatbotX", () => {
    expect(versFilSocial(conv())).toMatchObject({
      canal: "messenger", refId: "42", personne: "Marc Roy", detail: "Exemple Construction", aRepondre: true, botActif: false, lien: "/publier?vue=chatbot",
      dernier: { entrant: true, auteur: "client", extrait: "Avez-vous des places en janvier ?" },
    });
  });

  it("bot actif : pas à répondre, sauf s'il attend un humain", () => {
    expect(versFilSocial(conv({ botEnabled: true }))?.aRepondre).toBe(false);
    expect(versFilSocial(conv({ botEnabled: true, awaitingHumanReplySince: "2026-12-16T15:01:00Z" }))?.aRepondre).toBe(true);
  });

  it("le bot a répondu en dernier : auteur « bot », pas à répondre", () => {
    const r = versFilSocial(conv({ messages: [{ id: "m2", conversationId: "42", createdAt: "2026-12-16T15:02:00Z", messageType: "outgoing", senderType: "bot", text: "Bonjour !" }] }));
    expect(r).toMatchObject({ aRepondre: false, dernier: { entrant: false, auteur: "bot" } });
  });

  it("vue compacte sans messages : sens déduit des dates de réponse", () => {
    const r = versFilSocial(conv({ messages: [], contactRepliedAt: "2026-12-16T15:00:00Z", adminRepliedAt: "2026-12-15T15:00:00Z" }));
    expect(r).toMatchObject({ aRepondre: true, dernier: { entrant: true } });
  });

  it("archivée ou autre canal : aucune ligne", () => {
    expect(versFilSocial(conv({ archivedAt: "2026-12-16T16:00:00Z" }))).toBeNull();
    expect(versFilSocial(conv({ contactInboxes: [{ id: "ci", inboxId: "1", channel: "whatsapp" }] }))).toBeNull();
  });
});

describe("lecture ChatbotX au plus 4 s (L7-09)", () => {
  it("une page de conversations → lignes Messenger / Instagram", async () => {
    h.cbx.mockResolvedValueOnce({ data: [conv(), conv({ id: "43", archivedAt: "2026-12-16T16:00:00Z" })] });
    const r = await filsSociaux(1000);
    expect(r.map((f) => f.refId)).toEqual(["42"]);
  });
  it("ChatbotX trop lent : lève (la boîte affiche le bandeau)", async () => {
    h.cbx.mockReturnValueOnce(new Promise(() => {}));
    await expect(filsSociaux(20)).rejects.toThrow(/n'a pas répondu/);
  });
});
