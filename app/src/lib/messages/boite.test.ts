import { describe, expect, it } from "vitest";
import {
  PAR_PAGE,
  adresseBoite,
  auteurDernier,
  comparerFils,
  dureeEnMots,
  estARepondre,
  estCanalAutre,
  lireFiltres,
  niveauAttente,
} from "./boite-logique";

const t = (iso: string) => new Date(iso);
const fil = (o: Partial<Parameters<typeof estARepondre>[0]> = {}) => ({
  dernierSens: "INBOUND",
  dernierLe: t("2026-12-16T15:00:00Z"),
  traiteLe: null,
  archive: false,
  desabonne: false,
  ...o,
});

describe("boîte « À répondre » : la règle", () => {
  it("fil dont le dernier message est entrant = à répondre", () => expect(estARepondre(fil())).toBe(true));
  it("dernier message sortant (réponse de l'équipe ou de l'IA) = sorti", () => expect(estARepondre(fil({ dernierSens: "OUTBOUND" }))).toBe(false));
  it("marqué traité APRÈS le dernier message = sorti", () => expect(estARepondre(fil({ traiteLe: t("2026-12-16T15:05:00Z") }))).toBe(false));
  it("marqué traité au même instant = sorti", () => expect(estARepondre(fil({ traiteLe: t("2026-12-16T15:00:00Z") }))).toBe(false));
  it("nouveau message entrant après « traité » = revient", () =>
    expect(estARepondre(fil({ traiteLe: t("2026-12-16T15:05:00Z"), dernierLe: t("2026-12-16T16:00:00Z") }))).toBe(true));
  it("lead archivé ou désabonné = jamais dans la boîte", () => {
    expect(estARepondre(fil({ archive: true }))).toBe(false);
    expect(estARepondre(fil({ desabonne: true }))).toBe(false);
  });
});

describe("ordre de la boîte", () => {
  const a = { engagementStatus: "EN_CONVERSATION", recuLe: t("2026-12-16T15:00:00Z"), dernierLe: t("2026-12-16T15:00:00Z") };
  it("dernier message reçu le plus récent d'abord", () => {
    const b = { ...a, recuLe: t("2026-12-16T16:00:00Z") };
    expect([a, b].sort(comparerFils)[0]).toBe(b);
  });
  it("un lead passé à l'humain (HANDOFF) est en tête, même plus ancien", () => {
    const h = { ...a, engagementStatus: "HANDOFF", recuLe: t("2026-12-01T10:00:00Z") };
    expect([a, h].sort(comparerFils)[0]).toBe(h);
  });
  it("sans message reçu : à la fin", () => {
    const sans = { ...a, recuLe: null, dernierLe: t("2026-12-16T18:00:00Z") };
    expect([sans, a].sort(comparerFils)[1]).toBe(sans);
  });
});

describe("filtres de l'adresse", () => {
  it("défauts : À répondre, tous les canaux, une page", () => expect(lireFiltres({})).toEqual({ vue: "a-repondre", canal: "tous", limite: PAR_PAGE }));
  it("valeurs connues, inconnues ignorées, plafond", () => {
    expect(lireFiltres({ vue: "fermes", canal: "texto", n: "100" })).toEqual({ vue: "fermes", canal: "texto", limite: 100 });
    expect(lireFiltres({ vue: "<script>", canal: "fax", n: "-3" })).toEqual({ vue: "a-repondre", canal: "tous", limite: PAR_PAGE });
    expect(lireFiltres({ n: "99999" }).limite).toBe(500);
  });
  it("adresse : défauts omis", () => {
    expect(adresseBoite({ vue: "a-repondre", canal: "tous", limite: PAR_PAGE })).toBe("/messages");
    expect(adresseBoite({ vue: "tous", canal: "courriel", limite: 100, lead: "abc" })).toBe("/messages?vue=tous&canal=courriel&n=100&lead=abc");
  });
});

describe("attente et aperçu", () => {
  it("couleur selon les minutes ouvrables (8 h – 20 h, Québec)", () => {
    // 16 déc. 2026, 10 h à Québec = 15 h UTC.
    expect(niveauAttente(t("2026-12-16T15:00:00Z"), t("2026-12-16T15:10:00Z"))).toBe("normal");
    expect(niveauAttente(t("2026-12-16T15:00:00Z"), t("2026-12-16T15:40:00Z"))).toBe("orange");
    expect(niveauAttente(t("2026-12-16T15:00:00Z"), t("2026-12-16T17:30:00Z"))).toBe("rouge");
    // Reçu à 23 h, lu à 7 h : aucune minute ouvrable écoulée.
    expect(niveauAttente(t("2026-12-17T04:00:00Z"), t("2026-12-17T12:00:00Z"))).toBe("normal");
  });
  it("durée en mots", () => {
    const d = t("2026-12-16T15:00:00Z");
    expect(dureeEnMots(d, t("2026-12-16T15:00:20Z"))).toBe("moins d'une minute");
    expect(dureeEnMots(d, t("2026-12-16T15:12:00Z"))).toBe("12 min");
    expect(dureeEnMots(d, t("2026-12-16T18:30:00Z"))).toBe("3 h");
    expect(dureeEnMots(d, t("2026-12-19T15:00:00Z"))).toBe("3 j");
  });
  it("qui a écrit en dernier : Client, l'IA ou Toi", () => {
    expect(auteurDernier({ sens: "INBOUND", ia: false }, "Alex")).toBe("Client");
    expect(auteurDernier({ sens: "OUTBOUND", ia: true }, "Alex")).toBe("Alex");
    expect(auteurDernier({ sens: "OUTBOUND", ia: false }, "Alex")).toBe("Toi");
  });
});

describe("canaux hors leads dans l'adresse (L7-09)", () => {
  it("Messenger, Instagram, partenaires, sous-traitants acceptés ; texto et courriel restent des canaux de leads", () => {
    expect(lireFiltres({ canal: "partenaires" }).canal).toBe("partenaires");
    expect(adresseBoite({ canal: "instagram" })).toBe("/messages?canal=instagram");
    expect(["messenger", "instagram", "partenaires", "sous-traitants"].every(estCanalAutre)).toBe(true);
    expect(estCanalAutre("texto") || estCanalAutre("tous")).toBe(false);
  });
});
