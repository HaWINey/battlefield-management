import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: {} }) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_test" }));

import { MARQUEUR_APPEL, MARQUEUR_MAUVAIS_NUMERO, MARQUEUR_REJOINT, planifierResultatAppel, resumerAppels } from "./appels";

const t = (iso: string) => new Date(iso);

describe("compteur des appels sans réponse (L4-02)", () => {
  it("compte les appels sans réponse et garde le dernier", () => {
    const r = resumerAppels(
      [
        { leadId: "a", createdAt: t("2026-12-10T14:00:00Z") },
        { leadId: "a", createdAt: t("2026-12-12T14:00:00Z") },
        { leadId: "a", createdAt: t("2026-12-11T14:00:00Z") },
      ],
      new Map(),
    );
    expect(r.get("a")).toEqual({ n: 3, dernier: "2026-12-12T14:00:00.000Z" });
  });

  it("remis à zéro après un appel où le client a été rejoint", () => {
    const r = resumerAppels(
      [
        { leadId: "a", createdAt: t("2026-12-10T14:00:00Z") },
        { leadId: "a", createdAt: t("2026-12-11T14:00:00Z") },
      ],
      new Map([["a", t("2026-12-11T15:00:00Z")]]),
    );
    expect(r.has("a")).toBe(false);
  });

  it("seuls les appels sans réponse APRÈS le dernier appel rejoint comptent", () => {
    const r = resumerAppels(
      [
        { leadId: "a", createdAt: t("2026-12-10T14:00:00Z") },
        { leadId: "a", createdAt: t("2026-12-13T14:00:00Z") },
        { leadId: "b", createdAt: t("2026-12-09T14:00:00Z") },
      ],
      new Map([["a", t("2026-12-12T15:00:00Z")]]),
    );
    expect(r.get("a")).toEqual({ n: 1, dernier: "2026-12-13T14:00:00.000Z" });
    expect(r.get("b")?.n).toBe(1);
  });

  it("les marqueurs ne se confondent pas (rejoint et mauvais numéro ne comptent pas comme sans réponse)", () => {
    expect(MARQUEUR_REJOINT.startsWith(MARQUEUR_APPEL)).toBe(false);
    expect(MARQUEUR_MAUVAIS_NUMERO.startsWith(MARQUEUR_APPEL)).toBe(false);
    expect(MARQUEUR_MAUVAIS_NUMERO.startsWith(MARQUEUR_REJOINT)).toBe(false);
  });
});

describe("résultat de l'appel : chaque issue (L4-02)", () => {
  const maintenant = new Date("2026-12-10T18:00:00Z"); // 13 h à Québec

  it("pas répondu : « Appelé, pas répondu » depuis Nouveau / Contacté seulement ; message vocal noté", () => {
    const a = planifierResultatAppel("SANS_REPONSE", "NOUVEAU", { vocal: true, note: "boîte pleine" }, maintenant);
    expect(a).toMatchObject({ ok: true, etape: "APPEL_SANS_REPONSE", contenu: `${MARQUEUR_APPEL} (message vocal laissé) : boîte pleine` });
    expect(planifierResultatAppel("SANS_REPONSE", "SOUMISSION", {}, maintenant)).toMatchObject({ ok: true, etape: null, contenu: MARQUEUR_APPEL });
  });

  it("RDV pris : date à venir exigée, étape « RDV booké », appel marqué rejoint", () => {
    expect(planifierResultatAppel("RDV", "NOUVEAU", {}, maintenant).ok).toBe(false);
    expect(planifierResultatAppel("RDV", "NOUVEAU", { rdv: { quand: "2026-12-10T09:00" } }, maintenant).ok).toBe(false); // ce matin
    const r = planifierResultatAppel("RDV", "NOUVEAU", { rdv: { quand: "2026-12-12T14:00", type: "Appel" } }, maintenant);
    expect(r).toMatchObject({ ok: true, etape: "RDV_BOOKE" });
    expect(r.ok && r.contenu.startsWith(MARQUEUR_REJOINT)).toBe(true);
  });

  it("soumission à faire", () => {
    expect(planifierResultatAppel("SOUMISSION_A_FAIRE", "CONTACTE", {}, maintenant)).toMatchObject({ ok: true, etape: "SOUMISSION_A_FAIRE" });
  });

  it("à rappeler : jour exigé ; 14 jours ou moins = « À relancer », plus loin = « Plus tard »", () => {
    expect(planifierResultatAppel("RAPPEL", "NOUVEAU", {}, maintenant).ok).toBe(false);
    expect(planifierResultatAppel("RAPPEL", "NOUVEAU", { rappelLe: "2026-12-11" }, maintenant)).toMatchObject({ ok: true, etape: "A_RELANCER" });
    expect(planifierResultatAppel("RAPPEL", "NOUVEAU", { rappelLe: "2027-02-01" }, maintenant)).toMatchObject({ ok: true, etape: "PLUS_TARD" });
  });

  it("pas intéressé : raison ET note obligatoires", () => {
    expect(planifierResultatAppel("PERDU", "NOUVEAU", { perdu: { raison: "Budget insuffisant" } }, maintenant).ok).toBe(false);
    expect(planifierResultatAppel("PERDU", "NOUVEAU", { perdu: { note: "pas le budget cette année" } }, maintenant).ok).toBe(false);
    expect(planifierResultatAppel("PERDU", "NOUVEAU", { perdu: { raison: "Budget insuffisant", note: "pas le budget cette année" } }, maintenant)).toMatchObject({
      ok: true,
      etape: "PERDU",
      perte: { raison: "Budget insuffisant", note: "pas le budget cette année" },
    });
  });

  it("mauvais numéro : l'étape ne change pas", () => {
    expect(planifierResultatAppel("MAUVAIS_NUMERO", "NOUVEAU", {}, maintenant)).toMatchObject({ ok: true, etape: null, contenu: MARQUEUR_MAUVAIS_NUMERO });
  });

  it("note coupée à 300 caractères ; issue inconnue refusée", () => {
    const r = planifierResultatAppel("MAUVAIS_NUMERO", "NOUVEAU", { note: "x".repeat(400) }, maintenant);
    expect(r.ok && r.contenu.length).toBe(MARQUEUR_MAUVAIS_NUMERO.length + 3 + 300);
    expect(planifierResultatAppel("AUTRE" as never, "NOUVEAU", {}, maintenant).ok).toBe(false);
  });
});
