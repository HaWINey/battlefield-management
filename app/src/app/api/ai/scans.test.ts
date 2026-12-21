import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Les deux scans existants (reçus, leads) : authentification, base et MODÈLE remplacés par des
 * doublures — AUCUN appel payant. Reçus : la route DÉPOSE dans la file (lib/scan/file.ts, doublée ici ; la lecture est testée
 * par lib/scan/file.int.test.ts ; le compteur d'appels se réserve à la lecture, lib/scan/file.ts). Leads : comportement d'origine et plafond.
 */
const etat = vi.hoisted(() => ({ session: null as unknown, appelsDuJour: 0, journal: [] as unknown[] }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => etat.session) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    document: { create: vi.fn(async () => ({ id: "doc1" })) },
    auditLog: {
      count: vi.fn(async () => etat.appelsDuJour),
      create: vi.fn(async (a: { data: unknown }) => { etat.journal.push(a.data); return a.data; }),
    },
  },
}));
const LEAD = { nom: "Jean Test", telephone: "418-555-0000" };
const VUE = { id: "recu1", statut: "LU" };
vi.mock("@/lib/scan/file", () => ({
  deposerRecu: vi.fn(async () => ({ id: "recu1" })),
  lireRecuScan: vi.fn(async () => undefined),
  vueRecuScan: vi.fn(async () => VUE),
}));
vi.mock("@/lib/finances-privees/verrou", () => ({ accesBanqueCourant: vi.fn(async () => false) }));
vi.mock("@/lib/lead-scan-ai", () => ({
  extractLeadFromImage: vi.fn(async () => LEAD),
  extractLeadFromText: vi.fn(async () => LEAD),
}));

import { POST as scanDepenseBrut } from "./depense-scan/route";
import { POST as scanLead } from "./lead-scan/route";
import { deposerRecu, lireRecuScan } from "@/lib/scan/file";
import { extractLeadFromText } from "@/lib/lead-scan-ai";

// Node ≥ 20 : sharp 0.35 et l'objet File global (absent en Node 18, celui de l'hôte ; la prod est en Node 20).
const nodeRecent = Number(process.versions.node.split(".")[0]) >= 20;
const json = (corps: unknown) => new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
const fichier = (octets: Uint8Array, nom: string, type: string) => {
  const fd = new FormData();
  fd.append("file", new File([octets as unknown as BlobPart], nom, { type }));
  return new Request("http://x/api", { method: "POST", body: fd });
};
const fichiers = (liste: [Uint8Array, string, string][]) => {
  const fd = new FormData();
  for (const [octets, nom, type] of liste) fd.append("file", new File([octets as unknown as BlobPart], nom, { type }));
  return new Request("http://x/api", { method: "POST", body: fd });
};
/** La route rend toujours une réponse ; son type autorise `undefined` (garde de fonction). */
const scanDepense = async (r: Request): Promise<Response> => (await scanDepenseBrut(r)) as Response;
const lire = async (r: Response) => ({ statut: r.status, corps: await r.json() });

beforeAll(async () => {
  process.env.UPLOAD_DIR = await mkdtemp(path.join(os.tmpdir(), "scans-test-"));
  process.env.OPENROUTER_API_KEY = "factice-pour-les-tests";
});
beforeEach(() => {
  vi.clearAllMocks();
  etat.session = { user: { id: "u1", role: "OFFICE", name: "Jean" } };
  etat.appelsDuJour = 0;
  etat.journal.length = 0;
});

describe("scan de reçus — /api/ai/depense-scan (dépôt dans la file)", () => {
  it("texte collé → déposé puis lu tout de suite : { ok, recus, refuses, vue, vues }", async () => {
    const r = await lire(await scanDepense(json({ text: "Facture Quincaillerie total 114,98 $" })));
    expect(r).toEqual({ statut: 200, corps: { ok: true, recus: [{ id: "recu1", documentId: null, nom: null }], refuses: [], vue: VUE, vues: [VUE] } });
    expect(vi.mocked(deposerRecu).mock.calls[0][2]).toMatchObject({ texte: "Facture Quincaillerie total 114,98 $", origine: "BUREAU", soumisParId: "u1", documentId: null });
    expect(lireRecuScan).toHaveBeenCalledTimes(1);
  });

  it("texte trop court → 400 ; sans session → 401 ; rôle terrain → 401 ; le comptable passe", async () => {
    expect(await lire(await scanDepense(json({ text: "court" })))).toEqual({ statut: 400, corps: { error: "Texte trop court." } });
    etat.session = null;
    expect((await scanDepense(json({ text: "Facture assez longue pour passer" }))).status).toBe(401);
    etat.session = { user: { id: "u2", role: "FIELD" } };
    expect((await scanDepense(json({ text: "Facture assez longue pour passer" }))).status).toBe(401);
    expect(deposerRecu).not.toHaveBeenCalled();
    etat.session = { user: { id: "u3", role: "COMPTABLE" } };
    expect((await scanDepense(json({ text: "Facture assez longue pour passer" }))).status).toBe(200);
  });

  it.skipIf(!nodeRecent)("un fichier d'un type refusé seul → 415, listé dans « refuses », rien de déposé", async () => {
    const r = await lire(await scanDepense(fichiers([[new TextEncoder().encode("abc"), "a.txt", "text/plain"]])));
    expect(r.statut).toBe(415);
    expect(r.corps.refuses).toEqual([{ nom: "a.txt", raison: "type non supporté : text/plain (photo ou PDF seulement)" }]);
    expect(deposerRecu).not.toHaveBeenCalled();
  });

  it.skipIf(!nodeRecent)("lot : un fichier refusé n'arrête pas les autres, et la lecture se fait en arrière-plan", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF");
    const r = await lire(await scanDepense(fichiers([[pdf, "a.pdf", "application/pdf"], [new TextEncoder().encode("abc"), "b.txt", "text/plain"], [pdf, "c.pdf", "application/pdf"]])));
    expect(r.statut).toBe(200);
    expect(r.corps.recus.map((x: { nom: string }) => x.nom)).toEqual(["a.pdf", "c.pdf"]);
    expect(r.corps.refuses.map((x: { nom: string }) => x.nom)).toEqual(["b.txt"]);
    expect(r.corps.vue).toBeUndefined();
    expect(lireRecuScan).not.toHaveBeenCalled();
  });
});

describe("scan de leads — /api/ai/lead-scan", () => {
  it("INCHANGÉ : texte collé → { ok, data } ; trop court → 400", async () => {
    expect(await lire(await scanLead(json({ text: "Jean Test 418-555-0000 pavé uni" })))).toEqual({ statut: 200, corps: { ok: true, data: LEAD } });
    expect(await lire(await scanLead(json({ text: "court" })))).toEqual({ statut: 400, corps: { error: "Texte trop court." } });
  });

  it.skipIf(!nodeRecent)("INCHANGÉ : type de fichier non supporté → 415", async () => {
    expect(await lire(await scanLead(fichier(new TextEncoder().encode("abc"), "a.txt", "text/plain")))).toEqual({ statut: 415, corps: { error: "Type non supporté : text/plain" } });
  });

  it("PLAFOND : 429, le modèle n'est PAS appelé", async () => {
    etat.appelsDuJour = 150;
    const r = await lire(await scanLead(json({ text: "Jean Test 418-555-0000 pavé uni" })));
    expect(r.statut).toBe(429);
    expect(r.corps.error).toMatch(/Le compteur repart à minuit/);
    expect(extractLeadFromText).not.toHaveBeenCalled();
  });
});
