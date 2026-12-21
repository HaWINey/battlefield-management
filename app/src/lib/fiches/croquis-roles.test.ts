/**
 * BLOQUANT — Le croquis de mesures est réservé aux comptes de OPERATRICE (bureau).
 * Ses 3 actions passent par action() avec leurs rôles : sans session → /login ; compte SOUS_TRAITANT →
 * /portail (il n'a jamais de session CRM) ; terrain → refusé. Dans les cas refusés, la base n'est
 * jamais touchée. Bureau, admin, superadmin → admis.
 * Plus : aucune page publique (signature, portail, partage) n'atteint ces actions ni ces fiches.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decisionSousTraitant } from "@/lib/portail/chemins";

const h = vi.hoisted(() => ({
  session: null as null | { user: { id: string; name: string; email: string; role: string } },
  base: vi.fn(),
}));
vi.mock("@/auth", () => ({
  auth: async () => (h.session && h.session.user.role !== "SOUS_TRAITANT" ? h.session : null),
  authBrut: async () => h.session,
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};307;` }); },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/journal", () => ({ journal: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/acces/droits", () => ({ exigerFonctionActive: vi.fn(async () => {}) }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/storage", () => ({ nouvelleCle: vi.fn(), stockage: vi.fn() }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org_test" }));
// Base factice : toute lecture répond « rien trouvé » (et on compte les accès).
vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => {
    h.base();
    const vide = { findUnique: async () => null, findFirst: async () => null, create: vi.fn(), update: vi.fn() };
    return { db: { project: vide, lead: vide, client: vide, fichePiece: vide, murPiece: vide, document: vide, auditLog: vide } };
  },
}));

import { ajouterPhotoMur, creerCroquis, enregistrerCroquis } from "@/app/(app)/fiches/croquis-actions";
import type { FicheSaisie } from "@/lib/fiches/types";

const connecte = (role: string) => { h.session = { user: { id: `u-${role}`, name: role, email: `${role}@x.test`, role } }; };
const redirige = async (p: Promise<unknown>) => {
  try { await p; return null; } catch (e) { return String((e as { digest?: string }).digest ?? e).split(";")[2]; }
};
const saisie: FicheSaisie = {
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: { mm: null, etat: "NON_MESUREE" }, elements: [],
  murs: [{ ref: "m1", direction: "E", longueur: { mm: 3000, etat: "CONFIRMEE" } }],
};
const CLE = "0b9c2d1e-1234-4abc-8def-0123456789ab";
const appels = () => [
  creerCroquis({ type: "CUISINE", projectId: "p1" }),
  enregistrerCroquis("f1", saisie),
  ajouterPhotoMur("f1", "m1", CLE, new FormData()),
  ajouterPhotoMur("f1", null, CLE, new FormData()), // photo d'ensemble de la pièce
];

beforeEach(() => { vi.clearAllMocks(); h.session = null; });

describe("croquis de mesures — rôles", () => {
  it("SANS SESSION : refusé (→ /login), la base n'est jamais lue", async () => {
    for (const p of appels()) expect(await redirige(p)).toBe("/login");
    expect(h.base).not.toHaveBeenCalled();
  });
  it("compte SOUS_TRAITANT : refusé (→ /portail), ni tableau blanc ni mesure ni photo", async () => {
    connecte("SOUS_TRAITANT");
    for (const p of appels()) expect(await redirige(p)).toBe("/portail");
    expect(h.base).not.toHaveBeenCalled();
  });
  it("compte TERRAIN (FIELD) : refusé (→ /m/jour, son accueil)", async () => {
    connecte("FIELD");
    for (const p of appels()) expect(await redirige(p)).toBe("/m/jour");
    expect(h.base).not.toHaveBeenCalled();
  });
  it.each(["OFFICE", "ADMIN", "SUPERADMIN"])("compte de Exemple %s : admis (atteint la base)", async (role) => {
    connecte(role);
    expect(await creerCroquis({ type: "CUISINE", projectId: "p1" })).toEqual({ ok: false, error: "Projet introuvable." });
    expect(await enregistrerCroquis("f1", saisie)).toEqual({ ok: false, error: "Fiche introuvable." });
    expect(await ajouterPhotoMur("f1", "m1", CLE, new FormData())).toEqual({ ok: false, error: "Fiche introuvable." });
    expect(h.base).toHaveBeenCalled();
  });
  it("le tableau blanc (pages /fiches/…) est refusé à un compte SOUS_TRAITANT par le verrou des chemins", () => {
    expect(decisionSousTraitant("/fiches/abc/croquis")).not.toBe("permis");
    expect(decisionSousTraitant("/fiches/abc")).not.toBe("permis");
  });
  it("source : les 3 actions sont dans l'enveloppe action() avec roles ADMIN/OFFICE, sous forme de fabrique, rien d'autre d'exporté", () => {
    const code = readFileSync(path.resolve(__dirname, "../../app/(app)/fiches/croquis-actions.ts"), "utf8");
    expect(code).toMatch(/^"use server";/);
    expect(code).toContain('const ROLES = ["ADMIN", "OFFICE"] as const;');
    expect(code.match(/= action\(\{ nom: "fiches\.croquis\.(creer|enregistrer|photo)", roles: \[\.\.\.ROLES\] \}, \(\) => async \(/g)).toHaveLength(3);
    expect(code).not.toMatch(/SOUS_TRAITANT"|"connecte"|"finance"/);
    expect([...code.matchAll(/^export (?:const|async function|function) (\w+)/gm)].map((m) => m[1])).toEqual(["creerCroquis", "enregistrerCroquis", "ajouterPhotoMur", "rattacherFicheAuProjet"]);
    // Photo : type reconnu au CONTENU et ré-encodée (mêmes règles que les envois du portail).
    expect(code).toContain("preparerPhoto(");
    expect(code).toContain("TAILLE_MAX_PHOTO");
  });
  it("aucune page publique (signature, portail, partage, sous-traitant) n'importe le croquis ni les photos de mur", () => {
    const racine = path.resolve(__dirname, "../../app");
    const fichiers = (d: string): string[] => readdirSync(d).flatMap((n) => {
      const p = path.join(d, n);
      return statSync(p).isDirectory() ? fichiers(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
    });
    const publics = ["soumission", "(portail)", "partage", "sous-traitant", "api/portail", "api/public"].flatMap((d) => {
      try { return fichiers(path.join(racine, d)); } catch { return []; }
    });
    expect(publics.length).toBeGreaterThan(5);
    for (const f of publics) {
      const c = readFileSync(f, "utf8");
      expect(c, f).not.toMatch(/croquis|murId|fiches\/\[id\]/);
    }
  });
});
