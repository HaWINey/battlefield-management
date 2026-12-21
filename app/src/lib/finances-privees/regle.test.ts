import { describe, expect, it } from "vitest";
import { configFinances, estResponsable, peutVoirBanque } from "./regle";

const OP = "org_principale";
const ADMIN = "cmutilisateurdemo00000000";
const ASSISTANT = "cms4vd8wi006brwdmul4y4b0a";
const c = configFinances({ COMPTA_CHROME_ORG_ID: OP, COMPTA_CHROME_USER_ID: ADMIN }, OP);

describe("finances privées (plan 20)", () => {
  it("L'admin dans Exemple : responsable et banque visible", () => {
    expect(estResponsable({ id: ADMIN, orgId: OP }, c, OP)).toBe(true);
    expect(peutVoirBanque({ id: ADMIN, orgId: OP }, c, OP)).toBe(true);
    expect(peutVoirBanque({ id: ADMIN }, c, OP)).toBe(true); // jeton sans orgId = opératrice
  });

  it("Jean (SUPERADMIN de Exemple) : ni banque ni services", () => {
    expect(estResponsable({ id: ASSISTANT, orgId: OP }, c, OP)).toBe(false);
    expect(peutVoirBanque({ id: ASSISTANT, orgId: OP }, c, OP)).toBe(false);
  });

  it("session support ou plateforme avec l'identité de l'admin : refusée", () => {
    expect(peutVoirBanque({ id: ADMIN, orgId: OP, support: { par: "x" } }, c, OP)).toBe(false);
    expect(estResponsable({ id: ADMIN, orgId: OP, plateforme: true }, c, OP)).toBe(false);
  });

  it("autre entreprise : banque normale, aucun service du poste local (même l'admin)", () => {
    expect(peutVoirBanque({ id: "u_b", orgId: "org_b" }, c, OP)).toBe(true);
    expect(estResponsable({ id: ADMIN, orgId: "org_b" }, c, OP)).toBe(false);
  });

  it("sans COMPTA_CHROME_USER_ID : fermé pour tout Exemple", () => {
    const vide = configFinances({}, OP);
    expect(vide.orgId).toBe(OP);
    expect(peutVoirBanque({ id: ADMIN, orgId: OP }, vide, OP)).toBe(false);
    expect(estResponsable({ id: ADMIN, orgId: OP }, vide, OP)).toBe(false);
  });

  it("aucun utilisateur : refus", () => {
    expect(peutVoirBanque(null, c, OP)).toBe(false);
    expect(estResponsable(undefined, c, OP)).toBe(false);
  });
});
