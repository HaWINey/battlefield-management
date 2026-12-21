/** Client déjà servi qui revient (lot 5a) : correspondance client, lead fermé → nouveau lead, un RDV par client. */
import { describe, expect, it } from "vitest";
import { choisirClient, clesDeRecherche, courrielCle, deciderNouvelleDemande, filtreRdvQuiBloque, leadFerme, rdvBloqueReservation, telephoneCle } from "./correspondance";

const J = (n: number) => new Date(Date.UTC(2026, 10, n, 15));

describe("clés de recherche", () => {
  it("téléphone : 10 derniers chiffres, quel que soit le format ; trop court = rien", () => {
    expect(telephoneCle("+1 (418) 555-1234")).toBe("4185551234");
    expect(telephoneCle("418.555.1234")).toBe("4185551234");
    expect(telephoneCle("555-1234")).toBeNull();
    expect(telephoneCle(null)).toBeNull();
  });
  it("courriel : minuscules, sans espaces ; pas un courriel = rien", () => {
    expect(courrielCle("  Julie.T@Exemple.CA ")).toBe("julie.t@exemple.ca");
    expect(courrielCle("julie")).toBeNull();
    expect(courrielCle("")).toBeNull();
  });
  it("sans doublon, sources vides ignorées", () => {
    expect(clesDeRecherche([{ telephone: "418 555-1234" }, { telephone: "+14185551234", email: "A@b.ca" }, { email: "a@b.ca" }, {}])).toEqual({
      telephones: ["4185551234"],
      courriels: ["a@b.ca"],
    });
  });
});

describe("choisirClient", () => {
  it("aucun candidat → aucun", () => {
    expect(choisirClient([])).toEqual({ type: "aucun" });
  });
  it("une seule fiche (même trouvée deux fois) → elle, téléphone avant courriel", () => {
    expect(choisirClient([{ clientId: "c1", par: "courriel" }, { clientId: "c1", par: "telephone" }])).toEqual({ type: "unique", clientId: "c1", par: "telephone" });
    expect(choisirClient([{ clientId: "c1", par: "courriel" }])).toEqual({ type: "unique", clientId: "c1", par: "courriel" });
  });
  it("deux fiches différentes → doute : on ne relie jamais deux personnes", () => {
    expect(choisirClient([{ clientId: "c2", par: "telephone" }, { clientId: "c1", par: "courriel" }])).toEqual({ type: "doute", clientIds: ["c1", "c2"] });
  });
});

describe("leadFerme", () => {
  it("gagné, en chantier, fini, perdu, ou archivé = fermé", () => {
    for (const stage of ["GAGNE", "EN_COURS", "FINI", "PERDU"]) expect(leadFerme({ stage })).toBe(true);
    expect(leadFerme({ stage: "CONTACTE", archivedAt: J(1) })).toBe(true);
  });
  it("toute autre étape = ouvert", () => {
    for (const stage of ["NOUVEAU", "CONTACTE", "RDV_BOOKE", "SOUMISSION", "EN_ATTENTE", "PLUS_TARD", "PAS_SUR", "A_RELANCER"]) expect(leadFerme({ stage, archivedAt: null })).toBe(false);
  });
});

describe("deciderNouvelleDemande (lead fermé → nouveau lead)", () => {
  it("aucun lead → nouveau", () => {
    expect(deciderNouvelleDemande([])).toEqual({ action: "nouveau", ancienLeadId: null });
  });
  it("lead encore ouvert → la demande y va (comportement d'avant)", () => {
    expect(deciderNouvelleDemande([{ id: "L1", stage: "CONTACTE", createdAt: J(1) }])).toEqual({ action: "existant", leadId: "L1" });
  });
  it("tous fermés → nouveau lead, le plus récent noté", () => {
    expect(deciderNouvelleDemande([{ id: "L1", stage: "FINI", createdAt: J(1) }, { id: "L2", stage: "PERDU", createdAt: J(5) }])).toEqual({ action: "nouveau", ancienLeadId: "L2" });
  });
  it("un fermé récent + un ouvert plus ancien → l'ouvert reçoit la demande", () => {
    expect(deciderNouvelleDemande([{ id: "L2", stage: "GAGNE", createdAt: J(5) }, { id: "L1", stage: "SOUMISSION", createdAt: J(1) }])).toEqual({ action: "existant", leadId: "L1" });
  });
  it("deux ouverts → le plus récent", () => {
    expect(deciderNouvelleDemande([{ id: "L1", stage: "NOUVEAU", createdAt: J(1) }, { id: "L2", stage: "CONTACTE", createdAt: J(3) }])).toEqual({ action: "existant", leadId: "L2" });
  });
});

describe("un RDV par client (agent IA)", () => {
  const maintenant = J(10);
  const rdv = (leadId: string, stage: string, quand = J(12)) => ({ leadId, dateHeure: quand, statut: "CONFIRME", lead: { stage, archivedAt: null } });
  it("même lead avec un RDV à venir → bloque (pas de double réservation)", () => {
    expect(rdvBloqueReservation(rdv("L1", "RDV_BOOKE"), "L1", maintenant)).toBe(true);
  });
  it("RDV passé → ne bloque jamais", () => {
    expect(rdvBloqueReservation(rdv("L1", "RDV_BOOKE", J(9)), "L1", maintenant)).toBe(false);
  });
  it("RDV à venir sur un autre lead FERMÉ (autre projet) → ne bloque pas", () => {
    for (const stage of ["GAGNE", "EN_COURS", "FINI"]) expect(rdvBloqueReservation(rdv("L0", stage), "L1", maintenant)).toBe(false);
    expect(rdvBloqueReservation(rdv("L0", "GAGNE"), null, maintenant)).toBe(false);
  });
  it("RDV à venir sur un autre lead encore ouvert → bloque (doublon probable)", () => {
    expect(rdvBloqueReservation(rdv("L0", "CONTACTE"), "L1", maintenant)).toBe(true);
  });
  it("RDV annulé → ne bloque pas", () => {
    expect(rdvBloqueReservation({ ...rdv("L1", "RDV_BOOKE"), statut: "ANNULE" }, "L1", maintenant)).toBe(false);
  });
  it("filtre Prisma : même règle (lead cible OU lead ouvert, à venir, confirmé, même téléphone)", () => {
    expect(filtreRdvQuiBloque("+14185551234", "L1", maintenant)).toEqual({
      statut: "CONFIRME",
      dateHeure: { gt: maintenant },
      lead: { phone: "+14185551234" },
      OR: [{ leadId: "L1" }, { lead: { archivedAt: null, stage: { notIn: ["GAGNE", "EN_COURS", "FINI", "PERDU"] } } }],
    });
    expect(filtreRdvQuiBloque("+14185551234", null, maintenant).OR).toHaveLength(1);
  });
});
