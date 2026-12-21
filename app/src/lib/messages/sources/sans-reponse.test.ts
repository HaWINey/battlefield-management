import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/mcp/outils-chatbot", () => ({ cbx: vi.fn() }));
import { appliquerTraite, canalTraite, filtrerVue, raisonSansReponse, type FilAutre } from "./commun";
import { versFilSocial } from "./social";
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

describe("passe 17 : messages reçus qui ne demandent aucune réponse", () => {
  it("STOP comme message ENTIER (règle existante du désabonnement) = rien à faire", () => {
    expect(raisonSansReponse({ corps: "STOP" })).toBe("desabonnement");
    expect(raisonSansReponse({ corps: "Stop" })).toBe("desabonnement");
    expect(raisonSansReponse({ corps: "stop." })).toBe("desabonnement");
    expect(raisonSansReponse({ corps: "Arrêtez de m'écrire" })).toBe("desabonnement");
  });

  it("« stop » dans une phrase : une vraie réponse (reste à répondre)", () => {
    expect(raisonSansReponse({ corps: "Il y a un stop au coin de la rue, c'est la 2e maison" })).toBeNull();
    expect(raisonSansReponse({ corps: "Oui, je suis intéressée" })).toBeNull();
  });

  it("simples réactions iMessage / Android = rien à faire", () => {
    expect(raisonSansReponse({ corps: "A aimé « Merci pour votre réponse »" })).toBe("reaction");
    expect(raisonSansReponse({ corps: "a attribué la mention « Adore » à « Bonjour Julie »" })).toBe("reaction");
    expect(raisonSansReponse({ corps: "Loved “Thanks!”" })).toBe("reaction");
  });

  it("réponse automatique d'absence (détection existante) = rien à faire", () => {
    expect(raisonSansReponse({ sujet: "Réponse automatique : Partenariat", corps: "Bonjour" })).toBe("reponse-automatique");
    expect(raisonSansReponse({ corps: "Je suis présentement absente. Je serai de retour le 5 janvier." })).toBe("reponse-automatique");
    expect(raisonSansReponse({ corps: "Je serai de retour demain pour en parler." })).toBeNull();
  });

  it("vue Fermés : les lignes « rien à faire » y vont, jamais dans « à répondre »", () => {
    const fils = [fil({ refId: "stop", aRepondre: false, sansReponse: "desabonnement" }), fil({ refId: "vrai" })];
    expect(filtrerVue(fils, "a-repondre").map((f) => f.refId)).toEqual(["vrai"]);
    expect(filtrerVue(fils, "fermes").map((f) => f.refId)).toEqual(["stop"]);
  });

  it("Messenger : une réaction en dernier n'est pas à répondre", () => {
    const c: ConversationApi = {
      id: "42",
      createdAt: "2026-12-15T15:00:00Z",
      botEnabled: false,
      contactId: "c1",
      contact: { id: "c1", fullName: "Marc Roy" },
      contactInboxes: [{ id: "ci1", inboxId: "7", channel: "messenger" }],
      messages: [{ id: "m1", conversationId: "42", createdAt: "2026-12-16T15:00:00Z", messageType: "incoming", senderType: "contact", text: "STOP" }],
    } as ConversationApi;
    expect(versFilSocial(c)).toMatchObject({ aRepondre: false, sansReponse: "desabonnement" });
  });
});

describe("passe 17 : « Traité » sur les canaux hors leads", () => {
  it("canal de MessageTraite par canal de la boîte", () => {
    expect(canalTraite("partenaires")).toBe("PARTENAIRE");
    expect(canalTraite("sous-traitants")).toBe("SOUS_TRAITANT");
    expect(canalTraite("messenger")).toBe("SOCIAL");
    expect(canalTraite("instagram")).toBe("SOCIAL");
  });

  it("traité après le dernier message = sorti ; nouveau message après = revient", () => {
    expect(appliquerTraite(fil(), t("2026-12-16T15:05:00Z"))).toMatchObject({ aRepondre: false, traiteLe: t("2026-12-16T15:05:00Z") });
    expect(appliquerTraite(fil(), t("2026-12-16T14:00:00Z")).aRepondre).toBe(true);
    expect(appliquerTraite(fil(), null)).toEqual(fil());
  });
});
