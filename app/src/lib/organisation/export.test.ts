import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { ORG_SCOPED_MODELS } from "./modeles";
import { champsExportes, fichierExportable, jetonExport, nettoyerLigne, valeurExport, verifierJetonExport } from "./export";
import { courrielExport } from "./export-courriel";

describe("export d'une entreprise (module 13 R17)", () => {
  it("chaque table de ORG_SCOPED_MODELS a des colonnes exportées (dont organizationId)", () => {
    for (const m of ORG_SCOPED_MODELS) expect(champsExportes(m)).toContain("organizationId");
  });
  it("lien du propriétaire : signé, lié à l'export ET au compte, expirant", () => {
    process.env.AUTH_SECRET = "secret-de-test";
    const exp = Date.now() + 7 * 86_400_000;
    const j = jetonExport("exp1", "user1", exp);
    expect(verifierJetonExport("exp1", j)).toEqual({ userId: "user1", exp });
    expect(verifierJetonExport("exp2", j)).toBeNull();
    expect(verifierJetonExport("exp1", j.replace("user1", "user2"))).toBeNull();
    expect(verifierJetonExport("exp1", jetonExport("exp1", "user1", Date.now() - 1))).toBeNull();
    expect(verifierJetonExport("exp1", "n'importe quoi")).toBeNull();
  });
  it("secrets retirés ; valeurs sérialisables", () => {
    expect(nettoyerLigne("AppSetting", { organizationId: "o", key: "gmail:boite", value: "chiffre" }).value).toBe("[retiré]");
    expect(nettoyerLigne("AppSetting", { organizationId: "o", key: "seq:facture", value: "12" }).value).toBe("12");
    expect(nettoyerLigne("JetonActivation", { id: "j", empreinte: "abc", organizationId: "o" }).empreinte).toBe("[retiré]");
    expect(valeurExport(new Date("2026-11-17T00:00:00Z"))).toBe("2026-11-17T00:00:00.000Z");
    expect(valeurExport(10n)).toBe("10");
    expect(valeurExport(new Prisma.Decimal("1.50"))).toBe("1.5");
  });
  it("fichiers : seulement l'espace de l'entreprise, sans caches ni exports", () => {
    expect(fichierExportable("cabc", "cabc/doc.pdf")).toBe(true);
    expect(fichierExportable("cabc", "cabc/.thumbs/doc.jpg")).toBe(false);
    expect(fichierExportable("cabc", "cabc/.exports/x.zip")).toBe(false);
    expect(fichierExportable("cabc", "cxyz/doc.pdf")).toBe(false);
    expect(fichierExportable("cabc", "doc.pdf")).toBe(false);
  });
  it("courriel : au nom de la plateforme, lien inclus, aucune mention de Exemple", () => {
    const c = courrielExport({ nom: "Jean", organisation: "Toitures X", lien: "https://exemple.invalid/export/1/j", expireLe: new Date("2026-11-24T12:00:00Z") });
    expect(c.text).toContain("https://exemple.invalid/export/1/j");
    expect(`${c.subject}${c.text}${c.html}`).not.toMatch(/Exemple/);
  });
});
