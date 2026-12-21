/** Vague 18 — liens de widgets du téléphone : empreinte, format, refus (révoqué, compte désactivé, plus membre, entreprise bloquée). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const userFindUnique = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: (...a: unknown[]) => userFindUnique(...a) } } }));
vi.mock("@/lib/organisation/ligne", () => ({ orgDeLigne: vi.fn() }));
vi.mock("@/lib/organisation/statut", () => ({ organisationDisponible: vi.fn() }));

const db = {
  jetonWidget: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn(), count: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
  resource: { findFirst: vi.fn() },
};
vi.mock("@/lib/organisation/contexte", () => ({ prismaPourOrg: vi.fn(() => db) }));

import { orgDeLigne } from "@/lib/organisation/ligne";
import { organisationDisponible } from "@/lib/organisation/statut";
import {
  creerJetonWidget, empreinteJeton, genererJeton, jetonBienForme, nettoyerPoses, revoquerJetonWidget, verifierJetonWidget,
} from "./jeton";

const POSE = { cle: "a1", widgetId: "terrain.ma-journee", taille: "moyen", options: {} };

describe("jeton de widgets : forme et empreinte", () => {
  it("32 octets en base64url (43 caractères), jamais deux fois le même", () => {
    const a = genererJeton();
    const b = genererJeton();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(jetonBienForme(a)).toBe(true);
  });
  it("empreinte SHA-256 hexadécimale, stable, différente du jeton", () => {
    const j = genererJeton();
    expect(empreinteJeton(j)).toMatch(/^[0-9a-f]{64}$/);
    expect(empreinteJeton(j)).toBe(empreinteJeton(j));
    expect(empreinteJeton(j)).not.toContain(j);
  });
  it("refuse les formes douteuses", () => {
    for (const x of ["", "court", "x".repeat(44), `${"a".repeat(42)}/`, null, 42]) expect(jetonBienForme(x)).toBe(false);
  });
  it("nettoyerPoses : 6 au plus, clés uniques, ids bien formés", () => {
    const poses = Array.from({ length: 9 }, (_, i) => ({ ...POSE, cle: `c${i}` }));
    expect(nettoyerPoses(poses)).toHaveLength(6);
    expect(nettoyerPoses([POSE, POSE])).toHaveLength(1);
    expect(nettoyerPoses([{ ...POSE, widgetId: "../x" }])).toHaveLength(0);
  });
});

describe("création et révocation", () => {
  beforeEach(() => vi.clearAllMocks());
  it("garde l'empreinte, jamais le jeton en clair", async () => {
    db.jetonWidget.count.mockResolvedValue(0);
    db.jetonWidget.create.mockResolvedValue({ id: "j1" });
    const r = await creerJetonWidget(db as never, { organizationId: "o1", userId: "u1", nom: "iPhone", widgets: [POSE] });
    const data = db.jetonWidget.create.mock.calls[0][0].data;
    expect(data.empreinte).toBe(empreinteJeton(r.jeton));
    expect(JSON.stringify(data)).not.toContain(r.jeton);
    expect(data.organizationId).toBe("o1");
  });
  it("refuse au-delà de 10 liens actifs", async () => {
    db.jetonWidget.count.mockResolvedValue(10);
    await expect(creerJetonWidget(db as never, { organizationId: "o1", userId: "u1", nom: "x", widgets: [POSE] })).rejects.toThrow(/révoquez/);
  });
  it("révoque seulement un lien de l'utilisateur, encore actif", async () => {
    db.jetonWidget.updateMany.mockResolvedValue({ count: 1 });
    expect(await revoquerJetonWidget(db as never, "o1", "u1", "j1")).toBe(true);
    expect(db.jetonWidget.updateMany.mock.calls[0][0].where).toEqual({ id: "j1", organizationId: "o1", userId: "u1", revoqueLe: null });
  });
});

describe("verifierJetonWidget", () => {
  const jeton = genererJeton();
  const ligne = (x: Record<string, unknown> = {}) => ({
    id: "j1", nom: "iPhone", userId: "u1", empreinte: empreinteJeton(jeton), widgets: [POSE], revoqueLe: null, dernierUsageLe: null, ...x,
  });
  const membre = (x: Record<string, unknown> = {}) => ({ id: "u1", name: "Marc", active: true, memberships: [{ role: "FIELD" }], ...x });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(orgDeLigne).mockResolvedValue("o1");
    vi.mocked(organisationDisponible).mockResolvedValue(true);
    db.jetonWidget.findFirst.mockResolvedValue(ligne());
    db.jetonWidget.update.mockResolvedValue({});
    db.resource.findFirst.mockResolvedValue({ id: "r1" });
    userFindUnique.mockResolvedValue(membre());
  });

  it("jeton valide : organisation de la LIGNE, rôle du Membership, ressource, poses", async () => {
    const v = await verifierJetonWidget(jeton);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.jeton.organizationId).toBe("o1");
    expect(v.jeton.utilisateur).toEqual({ id: "u1", role: "FIELD", nom: "Marc", resourceId: "r1" });
    expect(v.jeton.widgets).toHaveLength(1);
    expect(vi.mocked(orgDeLigne)).toHaveBeenCalledWith("JetonWidget", "empreinte", empreinteJeton(jeton));
    expect(userFindUnique.mock.calls[0][0].select.memberships.where).toEqual({ organizationId: "o1", actif: true });
  });
  it("jeton mal formé ou inconnu : inconnu, sans requête de compte", async () => {
    expect(await verifierJetonWidget("abc")).toEqual({ ok: false, raison: "inconnu" });
    vi.mocked(orgDeLigne).mockResolvedValue(null);
    expect(await verifierJetonWidget(jeton)).toEqual({ ok: false, raison: "inconnu" });
    expect(userFindUnique).not.toHaveBeenCalled();
  });
  it("révoqué : refusé", async () => {
    db.jetonWidget.findFirst.mockResolvedValue(ligne({ revoqueLe: new Date() }));
    expect(await verifierJetonWidget(jeton)).toEqual({ ok: false, raison: "inconnu" });
  });
  it("compte désactivé : refusé", async () => {
    userFindUnique.mockResolvedValue(membre({ active: false }));
    expect(await verifierJetonWidget(jeton)).toEqual({ ok: false, raison: "inconnu" });
  });
  it("plus membre actif de l'organisation : refusé", async () => {
    userFindUnique.mockResolvedValue(membre({ memberships: [] }));
    expect(await verifierJetonWidget(jeton)).toEqual({ ok: false, raison: "inconnu" });
  });
  it("rôle sans widget (sous-traitant, vendeur porte-à-porte) : refusé", async () => {
    userFindUnique.mockResolvedValue(membre({ memberships: [{ role: "VENDEUR_PAP" }] }));
    expect(await verifierJetonWidget(jeton)).toEqual({ ok: false, raison: "inconnu" });
  });
  it("entreprise suspendue : indisponible, aucune lecture du jeton", async () => {
    vi.mocked(organisationDisponible).mockResolvedValue(false);
    expect(await verifierJetonWidget(jeton)).toEqual({ ok: false, raison: "indisponible" });
    expect(db.jetonWidget.findFirst).not.toHaveBeenCalled();
  });
});
