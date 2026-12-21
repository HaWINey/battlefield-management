/**
 * A1 + A2 : notes posées par le client dans la 3D et images de sa galerie, reçues AVEC « Envoyer mes choix »
 * (sans base : prismaOrg simulé en mémoire). Vérifie les limites et que rien n'est écrit quand l'envoi est refusé.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import demoCuisine from "../fixtures/demo-cuisine.json";

const h = vi.hoisted(() => ({
  notes: [] as Record<string, unknown>[],
  choix: [] as Record<string, unknown>[],
  documents: [] as Record<string, unknown>[],
  activites: [] as string[],
  taches: [] as { titre: string; description: string }[],
  textos: [] as string[],
  stockes: 0,
  scene: null as unknown,
}));

const TOKEN = "jeton-de-test-0123456789abcdef";

vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    orgId: "org_test",
    db: {
      configurateurPartage: {
        findUnique: async () => ({
          id: "p1", configurateurId: "cfg1", versionFigee: 3, revoqueLe: null, expireLe: null,
          configurateur: { id: "cfg1", titre: "Cuisine Essai", statut: "ENVOYE", leadId: "lead1", clientId: null, projectId: null, plancheId: null, lead: { title: "France Essai", assignedToId: null }, client: null },
        }),
      },
      configurateurVersion: { findUnique: async () => ({ scene: h.scene }) },
      configurateurChoix: {
        count: async () => 0,
        create: async ({ data }: { data: Record<string, unknown> }) => { const l = { id: `ch${h.choix.length + 1}`, ...data }; h.choix.push(l); return l; },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => { const l = h.choix.find((x) => x.id === where.id)!; Object.assign(l, data); return l; },
      },
      configurateurNote: {
        count: async ({ where }: { where: { source?: string } }) => h.notes.filter((n) => !where.source || n.source === where.source).length,
        findFirst: async () => (h.notes.length ? { numero: Math.max(...h.notes.map((n) => n.numero as number)) } : { numero: 4 }),
        create: async ({ data }: { data: Record<string, unknown> }) => { h.notes.push(data); return data; },
      },
      configurateur: { update: async () => ({}) },
      activity: { create: async ({ data }: { data: { contenu: string } }) => { h.activites.push(data.contenu); return {}; } },
      plancheMateriaux: { update: async () => ({}) },
      todo: { create: async ({ data }: { data: { titre: string; description: string } }) => { h.taches.push(data); return {}; } },
      document: { create: async ({ data }: { data: Record<string, unknown> }) => { const d = { id: `doc${h.documents.length + 1}`, ...data }; h.documents.push(d); return d; } },
      folder: { findFirst: async () => ({ id: "dossier3d" }), create: async () => ({ id: "dossier3d" }) },
    },
  }),
}));
vi.mock("@/lib/storage", () => ({ stockage: () => ({ put: async () => { h.stockes++; } }), nouvelleCle: async (n: string) => `cles/${n}` }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: async (t: string) => { h.textos.push(t); }, lienCrm: (c: string) => `https://crm${c}` }));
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
import { recevoirChoix } from "./flux";
import { MAX_NOTES_CLIENT, MAX_TEXTE_NOTE_CLIENT, verifierNotesClient } from "../notes-client";

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const note = (texte: string, extra: Record<string, unknown> = {}) => ({ x: 120.04, y: 33, z: 40, texte, zoneId: "ilot", elementId: "mod-3", ...extra });

beforeEach(() => {
  h.notes.length = 0; h.choix.length = 0; h.documents.length = 0; h.activites.length = 0; h.taches.length = 0; h.textos.length = 0; h.stockes = 0;
  h.scene = configSceneSchema.parse(demoCuisine);
});

describe("verifierNotesClient", () => {
  it("vide ou absent = aucune note ; position arrondie ; identifiants douteux ignorés", () => {
    expect(verifierNotesClient(undefined)).toEqual([]);
    const [n] = verifierNotesClient([note(" ici une tablette ouverte ", { elementId: "<script>" })]);
    expect(n).toEqual({ x: 120, y: 33, z: 40, texte: "ici une tablette ouverte", zoneId: "ilot", elementId: null });
  });
  it("refuse : texte vide, trop long, trop de notes, position invalide, pas une liste", () => {
    expect(() => verifierNotesClient([note("  ")])).toThrow(/vide/);
    expect(() => verifierNotesClient([note("x".repeat(MAX_TEXTE_NOTE_CLIENT + 1))])).toThrow(/trop longue/);
    expect(() => verifierNotesClient(Array.from({ length: MAX_NOTES_CLIENT + 1 }, () => note("a")))).toThrow(/au plus/);
    expect(() => verifierNotesClient([note("a", { x: "12" })])).toThrow(/Position/);
    expect(() => verifierNotesClient([note("a", { y: 1e9 })])).toThrow(/Position/);
    expect(() => verifierNotesClient({ texte: "a" })).toThrow(/illisibles/);
  });
});

describe("recevoirChoix avec notes et images du client", () => {
  const choix = () => choixParDefaut(h.scene as never);

  it("notes enregistrées comme notes du configurateur (source CLIENT), numérotées à la suite, sur la version vue", async () => {
    await recevoirChoix(TOKEN, { choix: choix(), notes: [note("Ici je voudrais une tablette ouverte"), note("Prise de courant ?", { zoneId: null })], galerie: [JPEG, JPEG] });
    expect(h.choix).toHaveLength(1);
    expect(h.notes).toHaveLength(2);
    expect(h.notes[0]).toMatchObject({ source: "CLIENT", choixId: "ch1", version: 3, numero: 5, texte: "Ici je voudrais une tablette ouverte", configurateurId: "cfg1", auteurNom: "Client : France Essai" });
    expect(h.notes[1]).toMatchObject({ numero: 6, zoneId: null });
    // images de la galerie : au dossier (JPEG), rattachées à l'envoi
    expect(h.documents).toHaveLength(2);
    expect(h.documents[0]).toMatchObject({ type: "image/jpeg", folderId: "dossier3d", leadId: "lead1" });
    expect(h.choix[0].galerieDocumentIds).toEqual(["doc1", "doc2"]);
    // activité, tâche et texto mentionnent le nombre de notes et d'images
    expect(h.activites[0]).toContain("avec 2 notes dans la 3D et 2 images enregistrées");
    expect(h.activites[0]).toContain("5. « Ici je voudrais une tablette ouverte »");
    expect(h.taches[0].titre).toContain("2 notes dans la 3D");
    expect(h.taches[0].description).toContain("Notes du client dans la 3D (2)");
    expect(h.textos[0]).toContain("2 notes dans la 3D");
  });

  it("sans notes ni images : comme avant (aucune mention, aucune note)", async () => {
    await recevoirChoix(TOKEN, { choix: choix() });
    expect(h.notes).toHaveLength(0);
    expect(h.documents).toHaveLength(0);
    expect(h.activites[0]).not.toContain("note");
    expect(h.taches[0].titre).toBe("Choix reçus : Cuisine Essai");
  });

  it("refus AVANT toute écriture : note trop longue, trop d'images, image qui n'est pas une image ou trop lourde", async () => {
    await expect(recevoirChoix(TOKEN, { choix: choix(), notes: [note("x".repeat(501))] })).rejects.toThrow(/trop longue/);
    await expect(recevoirChoix(TOKEN, { choix: choix(), galerie: Array.from({ length: 7 }, () => JPEG) })).rejects.toThrow(/6 images au plus/);
    await expect(recevoirChoix(TOKEN, { choix: choix(), galerie: [Buffer.from("<html>pas une image</html>")] })).rejects.toThrow(/Image invalide/);
    await expect(recevoirChoix(TOKEN, { choix: choix(), galerie: [Buffer.concat([JPEG, Buffer.alloc(1_600_000)])] })).rejects.toThrow(/Image invalide/);
    expect(h.choix).toHaveLength(0);
    expect(h.notes).toHaveLength(0);
    expect(h.documents).toHaveLength(0);
    expect(h.stockes).toBe(0);
  });

  it("100 notes du client au plus par lien", async () => {
    for (let i = 0; i < 95; i++) h.notes.push({ numero: i + 1, source: "CLIENT" });
    await expect(recevoirChoix(TOKEN, { choix: choix(), notes: Array.from({ length: 6 }, () => note("a")) })).rejects.toThrow(/Trop de notes/);
    expect(h.choix).toHaveLength(0);
  });
});
