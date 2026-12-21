/**
 * A3 : progression du client gardée sur le serveur (sans base : prismaOrg simulé en mémoire). Fusion entre deux appareils,
 * images du brouillon, et SURTOUT : rien n'est envoyé à l'équipe (ni activité, ni tâche, ni texto, ni Document).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import demoCuisine from "../fixtures/demo-cuisine.json";

const h = vi.hoisted(() => ({
  partage: { brouillon: null as unknown, brouillonLe: null as Date | null },
  scene: null as unknown,
  stockes: new Map<string, Buffer>(),
  effaces: [] as string[],
  ecritures: 0,
  activites: 0,
  taches: 0,
  textos: 0,
  documents: 0,
  conflit: 0,
}));

vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    orgId: "org_test",
    db: {
      configurateurPartage: {
        findUnique: async ({ select }: { select?: Record<string, boolean> }) => (select
          ? { brouillon: h.partage.brouillon, brouillonLe: h.partage.brouillonLe }
          : {
            id: "p1", token: "jeton-de-test-0123456789abcdef", configurateurId: "cfg1", versionFigee: 3, revoqueLe: null, expireLe: null, vues: 1, derniereVueLe: null,
            brouillon: h.partage.brouillon, brouillonLe: h.partage.brouillonLe,
            configurateur: { id: "cfg1", titre: "Cuisine", statut: "ENVOYE", leadId: "lead1", clientId: null, projectId: null, plancheId: null, lead: { title: "France", assignedToId: null }, client: null },
          }),
        updateMany: async ({ where, data }: { where: { brouillonLe: Date | null }; data: { brouillon: unknown; brouillonLe: Date } }) => {
          // écriture concurrente simulée : la 1re tentative trouve une date changée
          if (h.conflit > 0) { h.conflit--; return { count: 0 }; }
          if ((where.brouillonLe?.getTime() ?? null) !== (h.partage.brouillonLe?.getTime() ?? null)) return { count: 0 };
          h.partage.brouillon = JSON.parse(JSON.stringify(data.brouillon));
          h.partage.brouillonLe = new Date(Date.now() + h.ecritures++);
          return { count: 1 };
        },
      },
      configurateurVersion: { findUnique: async () => ({ scene: h.scene }) },
      activity: { create: async () => { h.activites++; return {}; } },
      todo: { create: async () => { h.taches++; return {}; } },
      document: { create: async () => { h.documents++; return {}; } },
    },
  }),
}));
vi.mock("@/lib/storage", () => ({
  stockage: () => ({
    put: async (cle: string, b: Buffer) => { h.stockes.set(cle, b); },
    get: async (cle: string) => { const b = h.stockes.get(cle); if (!b) throw new Error("ENOENT"); return b; },
    delete: async (cle: string) => { h.effaces.push(cle); h.stockes.delete(cle); },
  }),
  nouvelleCle: async (n: string) => `cles/${n}`,
}));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: async () => { h.textos++; }, lienCrm: (c: string) => c }));
vi.mock("@/lib/conversations/envoi-lead", () => ({ envoyerCourrielLead: async () => ({ ok: true }), envoyerTexteLead: async () => ({ ok: true }) }));
vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: async () => ({}) }));
vi.mock("@/lib/reglages", () => ({ reglagesDe: () => ({ lire: async () => null, ecrire: async () => undefined }) }));
vi.mock("@/lib/fiches/donnees", () => ({ chargerFiche: async () => null }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("./service", async (orig) => {
  const vrai = await orig<typeof import("./service")>();
  const { CATALOGUE_PILOTE } = await import("../materials/catalogue");
  return { ...vrai, catalogueOrg: async () => CATALOGUE_PILOTE };
});

import { configSceneSchema, choixParDefaut } from "../scene/schema";
import { ajouterImageBrouillon, brouillonPourPage, etatBrouillon, imageBrouillon, sauverBrouillon } from "./brouillon";

const TOKEN = "jeton-de-test-0123456789abcdef";
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

beforeEach(() => {
  h.partage = { brouillon: null, brouillonLe: null };
  h.scene = configSceneSchema.parse(demoCuisine);
  h.stockes.clear(); h.effaces.length = 0; h.ecritures = 0; h.activites = 0; h.taches = 0; h.textos = 0; h.documents = 0; h.conflit = 0;
});

describe("progression gardée sur le serveur (A3)", () => {
  it("téléphone puis tablette : fusion par élément, rien envoyé à l'équipe", async () => {
    const choix = choixParDefaut(h.scene as never);
    const t = Date.now();
    await sauverBrouillon(TOKEN, { choix: { valeur: choix, le: t - 5000 }, notes: { n1: { point: [1, 2, 3], texte: "Plus de tiroirs ici", le: t - 5000 } } });
    const r = await sauverBrouillon(TOKEN, { notes: { n2: { point: [4, 5, 6], texte: "Hotte plus haute", le: t - 1000 } }, favoris: { "Option A": { choix, vignette: "", le: t - 1000 } } });
    expect(Object.keys(r.brouillon.notes).sort()).toEqual(["n1", "n2"]);
    expect(r.brouillon.choix?.le).toBe(t - 5000);
    expect(Object.keys(r.brouillon.favoris)).toEqual(["Option A"]);
    expect(h.activites + h.taches + h.textos + h.documents).toBe(0);
    // l'éditeur voit seulement « il a commencé »
    expect(etatBrouillon(h.partage)).toMatchObject({ favoris: 1, notesNonEnvoyees: 2, imagesNonEnvoyees: 0, choixEnCours: true });
  });

  it("un choix qui ne colle pas à la scène est écarté ; une note supprimée ailleurs ne revient pas", async () => {
    const t = Date.now();
    await sauverBrouillon(TOKEN, { choix: { valeur: { variantes: { "zone-inconnue": "x" }, finis: {} }, le: t }, notes: { n1: { point: [0, 0, 0], texte: "x", le: t - 10_000 } } });
    expect((h.partage.brouillon as { choix: unknown }).choix).toBeNull();
    const r = await sauverBrouillon(TOKEN, { notes: { n1: { le: t - 1000, supprime: true } } });
    expect(r.brouillon.notes.n1).toEqual({ le: t - 1000, supprime: true });
    // l'ancien appareil renvoie sa vieille note : la suppression plus récente gagne
    const r2 = await sauverBrouillon(TOKEN, { notes: { n1: { point: [0, 0, 0], texte: "x", le: t - 10_000 } } });
    expect(r2.brouillon.notes.n1.supprime).toBe(true);
  });

  it("équipe connectée : on montre, on n'enregistre rien", async () => {
    await sauverBrouillon(TOKEN, { notes: { n1: { point: [0, 0, 0], texte: "x", le: Date.now() } } }, { lectureSeule: true });
    expect(h.partage.brouillon).toBeNull();
  });

  it("images : téléversée, montrée « en ligne » sans clé, lisible, 6 au plus, effacée du stockage quand retirée", async () => {
    const t = Date.now();
    await sauverBrouillon(TOKEN, { images: { i1: { source: "vue", le: t - 3000 } } });
    await ajouterImageBrouillon(TOKEN, "i1", { source: "vue", le: t - 3000 }, JPEG);
    const p = await brouillonPourPage(TOKEN);
    expect(p?.brouillon.images.i1).toEqual({ source: "vue", le: t - 3000, enLigne: true });
    expect(JSON.stringify(p)).not.toContain("cles/");
    expect((await imageBrouillon(TOKEN, "i1"))?.octets.equals(JPEG)).toBe(true);
    // la page ne peut pas poser de clé de stockage
    await sauverBrouillon(TOKEN, { images: { i9: { source: "vue", le: t, cle: "autre-org/secret.jpg" } } });
    expect(await imageBrouillon(TOKEN, "i9")).toBeNull();
    // limite de 6 images actives (i9, annoncée par la page sans être téléversée, compte aussi)
    for (let i = 2; i <= 5; i++) await ajouterImageBrouillon(TOKEN, `j${i}`, { le: t }, JPEG);
    await expect(ajouterImageBrouillon(TOKEN, "j6", { le: t }, JPEG)).rejects.toThrow(/6 images/);
    // retirée sur un appareil : effacée du stockage
    const cle = (h.partage.brouillon as { images: Record<string, { cle?: string }> }).images.i1.cle!;
    await sauverBrouillon(TOKEN, { images: { i1: { le: Date.now(), supprime: true } } });
    expect(h.effaces).toContain(cle);
    expect(await imageBrouillon(TOKEN, "i1")).toBeNull();
    expect(h.documents).toBe(0);
  });

  it("refuse une image qui n'est ni JPEG ni PNG", async () => {
    await expect(ajouterImageBrouillon(TOKEN, "i1", {}, Buffer.from("<svg/>"))).rejects.toThrow(/JPEG ou PNG/);
  });

  it("écriture concurrente : réessaie sans écraser", async () => {
    h.conflit = 1;
    const r = await sauverBrouillon(TOKEN, { notes: { n1: { point: [0, 0, 0], texte: "x", le: Date.now() } } });
    expect(Object.keys(r.brouillon.notes)).toEqual(["n1"]);
  });
});
