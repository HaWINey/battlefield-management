import { describe, it, expect } from "vitest";
import type { LeadStage } from "@prisma/client";
import { comptesLeads, ilYaSeptJours, listesACharger, whereLeadsActifs, whereLeadsNouveaux } from "./chargement";
import { ETAPES_SANS_PROCHAIN_PAS } from "@/lib/leads/prochain-pas";
import { ONGLETS } from "./onglets";

const MAINTENANT = new Date("2026-12-18T15:00:00Z");
const JOUR = 24 * 3600 * 1000;

describe("L10-05 — section Clients : une seule liste lue par onglet", () => {
  it("chaque onglet ne demande que sa propre liste", () => {
    for (const o of ONGLETS) {
      const c = listesACharger(o);
      expect(Object.entries(c).filter(([, v]) => v).map(([k]) => k)).toEqual([o]);
    }
  });

  it("compteurs en mémoire : actifs hors étapes de chantier / perdu, nouveaux = moins de 7 jours", () => {
    const leads: { stage: LeadStage; createdAt: Date }[] = [
      { stage: "NOUVEAU", createdAt: new Date(MAINTENANT.getTime() - JOUR) },
      { stage: "PERDU", createdAt: new Date(MAINTENANT.getTime() - 2 * JOUR) },
      { stage: "EN_COURS", createdAt: new Date(MAINTENANT.getTime() - 30 * JOUR) },
      { stage: "RDV_BOOKE", createdAt: new Date(MAINTENANT.getTime() - 8 * JOUR) },
    ];
    expect(comptesLeads(leads, MAINTENANT)).toEqual({ actifs: 2, nouveaux7j: 2 });
  });

  it("le lead créé pile il y a 7 jours n'est pas « nouveau » (strictement plus récent, comme count())", () => {
    expect(comptesLeads([{ stage: "NOUVEAU", createdAt: ilYaSeptJours(MAINTENANT) }], MAINTENANT).nouveaux7j).toBe(0);
  });

  it("les filtres count() reprennent la même définition", () => {
    expect(whereLeadsActifs()).toEqual({ archivedAt: null, stage: { notIn: ETAPES_SANS_PROCHAIN_PAS } });
    expect(whereLeadsNouveaux(MAINTENANT)).toEqual({ archivedAt: null, createdAt: { gt: new Date(MAINTENANT.getTime() - 7 * JOUR) } });
  });
});
