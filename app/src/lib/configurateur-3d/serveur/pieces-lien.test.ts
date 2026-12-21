/**
 * Plusieurs pièces dans un lien : seulement les configurateurs du même lead / client qui ont un partage ACTIF
 * (prismaOrg simulé en mémoire : la requête doit filtrer les partages révoqués et expirés).
 */
import { describe, expect, it, vi } from "vitest";
import demoCuisine from "../fixtures/demo-cuisine.json";

const h = vi.hoisted(() => ({ where: null as unknown, partagesWhere: null as unknown, autres: [] as Record<string, unknown>[] }));

vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    orgId: "org_test",
    db: {
      configurateur: {
        findMany: async (a: { where: unknown; select: { partages: { where: unknown } } }) => { h.where = a.where; h.partagesWhere = a.select.partages.where; return h.autres; },
        findUnique: async () => ({ createdAt: new Date("2026-11-01") }),
      },
      configurateurVersion: {
        findUnique: async ({ where }: { where: { configurateurId_version: { configurateurId: string } } }) => {
          const id = where.configurateurId_version.configurateurId;
          if (id === "sdb") return { scene: { ...demoCuisine, pieces: [{ id: "sdb", nom: "Salle de bain", polygone: [[0, 0], [60, 0], [60, 60]] }], client: { titre: "Salle de bain d'Annie" } } };
          return null;
        },
      },
    },
  }),
}));
vi.mock("@/lib/storage", () => ({ stockage: () => ({}), nouvelleCle: async () => "x" }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: async () => undefined, lienCrm: (c: string) => c }));
vi.mock("@/lib/conversations/envoi-lead", () => ({ envoyerCourrielLead: async () => ({ ok: true }), envoyerTexteLead: async () => ({ ok: true }) }));
vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: async () => ({}) }));
vi.mock("@/lib/reglages", () => ({ reglagesDe: () => ({ lire: async () => null, ecrire: async () => undefined }) }));
vi.mock("@/lib/fiches/donnees", () => ({ chargerFiche: async () => null }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { configSceneSchema } from "../scene/schema";
import { piecesDuLien } from "./flux";

const r = (leadId: string | null, clientId: string | null) => ({
  partage: { token: "jeton-cuisine-0123456789", configurateur: { id: "cuisine", leadId, clientId } },
  scene: configSceneSchema.parse(demoCuisine),
}) as unknown as Parameters<typeof piecesDuLien>[0];

describe("pièces d'un même client dans un lien", () => {
  it("cuisine + salle de bain partagées : sélecteur dans l'ordre de création, la pièce courante marquée", async () => {
    h.autres = [
      { id: "sdb", createdAt: new Date("2026-11-20"), partages: [{ token: "jeton-sdb-0123456789abcd", versionFigee: 2 }] },
      { id: "sous-sol", createdAt: new Date("2026-11-21"), partages: [] }, // jamais partagé (ou lien révoqué / expiré) : jamais montré
    ];
    const l = await piecesDuLien(r("lead1", "client1"));
    expect(l).toEqual([
      { token: "jeton-cuisine-0123456789", nom: "Cuisine", courante: true },
      { token: "jeton-sdb-0123456789abcd", nom: "Salle de bain", courante: false },
    ]);
    // même lead OU même client, sans la pièce courante ni les archivés ; partages actifs seulement
    expect(h.where).toMatchObject({ id: { not: "cuisine" }, statut: { not: "ARCHIVE" }, OR: [{ leadId: "lead1" }, { clientId: "client1" }] });
    expect(h.partagesWhere).toMatchObject({ revoqueLe: null, OR: [{ expireLe: null }, { expireLe: { gt: expect.any(Date) } }] });
  });

  it("aucune autre pièce partagée, ou configurateur sans lead ni client : pas de sélecteur", async () => {
    h.autres = [{ id: "sous-sol", createdAt: new Date(), partages: [] }];
    expect(await piecesDuLien(r("lead1", null))).toEqual([]);
    h.where = "pas appelé";
    expect(await piecesDuLien(r(null, null))).toEqual([]);
    expect(h.where).toBe("pas appelé");
  });
});
