import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { FicheSaisie } from "@/lib/fiches/types";

/**
 * Route d'analyse de photos : AUCUN appel payant (réponse du modèle enregistrée), et une base
 * « espion » qui trace chaque opération — la route ne doit RIEN écrire hormis l'entrée du compteur.
 */
const REPONSE = readFileSync(path.join(__dirname, "../../../../../lib/fiches/analyse-photos/__fixtures__/reponse-enregistree.json"), "utf8");

const etat = vi.hoisted(() => ({
  session: null as unknown,
  appelsDuJour: 0,
  operations: [] as string[],
  docs: [] as { id: string; nom: string; type: string; cheminFichier: string }[],
  fiche: null as unknown,
}));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => etat.session) }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale" };
});
vi.mock("@/lib/prisma", () => {
  // Chaque appel prisma.<modèle>.<opération> est tracé ; seules ces lectures et ce compteur répondent.
  const reponses: Record<string, (a: { where?: { id?: { in?: string[] } } }) => unknown> = {
    "document.findMany": (a) => etat.docs.filter((d) => a.where?.id?.in?.includes(d.id)),
    "auditLog.count": () => etat.appelsDuJour,
    "auditLog.create": () => { etat.appelsDuJour += 1; return {}; },
  };
  const modele = (nom: string) => new Proxy({}, {
    get: (_c, op: string) => async (a: never) => {
      etat.operations.push(`${nom}.${op}`);
      const r = reponses[`${nom}.${op}`];
      if (!r) throw new Error(`opération inattendue : ${nom}.${op}`);
      return r(a);
    },
  });
  return { prisma: new Proxy({}, { get: (_c, nom: string) => (nom.startsWith("$") ? async () => { etat.operations.push(nom); throw new Error(`inattendu : ${nom}`); } : modele(nom)) }) };
});
vi.mock("@/lib/fiches/donnees", () => ({ chargerFiche: vi.fn(async () => etat.fiche) }));
vi.mock("@/lib/fiches/analyse-photos/images", async (original) => ({
  ...(await original<typeof import("@/lib/fiches/analyse-photos/images")>()),
  preparerImages: vi.fn(async (photos: unknown[], plan: unknown) => [
    ...photos.map((_, i) => ({ numero: i + 1, plan: false, jpegBase64: "AAAA" })),
    ...(plan ? [{ numero: photos.length + 1, plan: true, jpegBase64: "BBBB" }] : []),
  ]),
}));
vi.mock("@/lib/fiches/analyse-photos/modele", () => ({ appelerModeleVision: vi.fn(async () => REPONSE) }));

import { POST } from "./route";
import { appelerModeleVision } from "@/lib/fiches/analyse-photos/modele";

const C = (mm: number) => ({ mm, etat: "CONFIRMEE" as const });
const SAISIE: FicheSaisie = {
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: { mm: null, etat: "NON_MESUREE" }, notes: null,
  murs: (["E", "S", "O", "N"] as const).map((d, i) => ({ ref: `m${i + 1}`, direction: d, longueur: C(i % 2 ? 3970 : 3210), nom: null, note: null })),
  elements: [],
};
const appel = (corps: unknown) => POST(new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) }), { params: { id: "fiche000001" } });
const ECRITURES = /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)$|^\$/;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.OPENROUTER_API_KEY = "factice-pour-les-tests";
  etat.session = { user: { id: "u1", role: "OFFICE", name: "Jean" } };
  etat.appelsDuJour = 0;
  etat.operations = [];
  etat.docs = [{ id: "photo000001", nom: "cuisine.jpg", type: "image/jpeg", cheminFichier: "a.jpg" }, { id: "plan0000001", nom: "plan.pdf", type: "application/pdf", cheminFichier: "b.pdf" }];
  etat.fiche = { id: "fiche000001", saisie: structuredClone(SAISIE), leadId: "lead0000001", clientId: null };
});

describe("route /api/fiches/[id]/analyse-photos", () => {
  it("renvoie une proposition validée (réponse ENREGISTRÉE, aucun appel payant)", async () => {
    const r = await appel({ photos: ["photo000001"], plan: "plan0000001" });
    expect(r.status).toBe(200);
    const { proposition: p, images } = await r.json();
    expect(images).toBe(2);
    expect(p.murs).toEqual([]);
    expect(p.elements.map((e: { type: string }) => e.type)).toEqual(["FENETRE", "EVIER", "ARMOIRE_BASSE", "ARMOIRE_HAUTE", "LAVE_VAISSELLE"]);
    expect(p.rejetes.map((x: { raison: string }) => x.raison)).toEqual([
      "Type inconnu : « COMPTOIR ».",
      expect.stringMatching(/^Dépasse le mur 3 : 2[\s ]800 \+ 900 = 3[\s ]700 mm > 3[\s ]210 mm\.$/),
      "Mur 7 inexistant (la fiche a 4 murs).",
    ]);
    expect(p.notes.join(" ")).toMatch(/Mur 1 : le plan indique 3[\s ]050 mm, la fiche dit 3[\s ]210 mm/);
    // L'armoire « CONFIRMEE » du modèle ressort estimée.
    expect(p.elements[2].largeur).toEqual({ mm: 1500, etat: "ESTIMEE" });
  });

  it("N'ÉCRIT RIEN : une seule écriture en base, l'entrée du compteur ; aucune dans la fiche", async () => {
    const avant = structuredClone(etat.fiche);
    expect((await appel({ photos: ["photo000001"], plan: null })).status).toBe(200);
    const ecritures = etat.operations.filter((o) => ECRITURES.test(o));
    expect(ecritures).toEqual(["auditLog.create"]);
    expect(etat.operations.filter((o) => /^(fichePiece|murPiece|elementPiece|variantePiece|document)\./.test(o) && ECRITURES.test(o))).toEqual([]);
    expect(etat.fiche).toEqual(avant);
  });

  it("le 151ᵉ appel de la journée est REFUSÉ (429, en français), sans appel au modèle", async () => {
    for (let i = 0; i < 150; i++) expect((await appel({ photos: ["photo000001"], plan: null })).status).toBe(200);
    expect(appelerModeleVision).toHaveBeenCalledTimes(150);
    const r = await appel({ photos: ["photo000001"], plan: null });
    expect(r.status).toBe(429);
    expect((await r.json()).error).toMatch(/^Limite quotidienne atteinte : 150 analyses IA par utilisateur et par jour/);
    expect(appelerModeleVision).toHaveBeenCalledTimes(150);
  });

  it("session et rôle bureau exigés ; pièce autre que cuisine refusée ; Documents d'un autre dossier refusés", async () => {
    etat.session = null;
    expect((await appel({ photos: ["photo000001"] })).status).toBe(401);
    etat.session = { user: { id: "u2", role: "FIELD" } };
    expect((await appel({ photos: ["photo000001"] })).status).toBe(403);
    etat.session = { user: { id: "u1", role: "OFFICE" } };
    (etat.fiche as { saisie: FicheSaisie }).saisie.type = "SALLE_DE_BAIN";
    expect((await appel({ photos: ["photo000001"] })).status).toBe(422);
    (etat.fiche as { saisie: FicheSaisie }).saisie.type = "CUISINE";
    expect((await appel({ photos: ["autre000001"] })).status).toBe(404);
    expect((await appel({ photos: [] })).status).toBe(400);
    expect(appelerModeleVision).not.toHaveBeenCalled();
    expect(etat.operations.filter((o) => ECRITURES.test(o))).toEqual([]); // aucun appel compté pour un refus
  });

  it("photos étiquetées par mur : l'étiquette arrive dans la consigne ; un mur hors de la fiche est refusé (400)", async () => {
    expect((await appel({ photos: [{ id: "photo000001", mur: 2 }], plan: null })).status).toBe(200);
    const [, utilisateur] = vi.mocked(appelerModeleVision).mock.calls[0];
    expect(utilisateur).toMatch(/Image 1 : photo qui montre le mur 2 \(parcouru vers le sud, 3970 mm\)/);
    expect((await appel({ photos: [{ id: "photo000001", mur: 5 }] })).status).toBe(400);
    expect((await appel({ photos: [{ id: "photo000001", mur: 0 }] })).status).toBe(400);
    expect((await appel({ photos: [{ id: "photo000001", mur: "deux" }] })).status).toBe(400);
    expect(appelerModeleVision).toHaveBeenCalledTimes(1);
  });

  it("fiche NEUVE (4 murs vides) + plan : longueurs proposées en estimée, sans rien écrire", async () => {
    (etat.fiche as { saisie: FicheSaisie }).saisie.murs.forEach((m) => { m.longueur = { mm: null, etat: "NON_MESUREE" }; });
    vi.mocked(appelerModeleVision).mockResolvedValueOnce(JSON.stringify({ murs_lus_sur_le_plan: [{ numero: 1, longueur_mm: 3210 }, { numero: 2, longueur_mm: 3970 }], elements: [] }));
    const r = await appel({ photos: [], plan: "plan0000001" });
    const { proposition } = await r.json();
    expect(proposition.longueursMurs.map((l: { numero: number; longueur: unknown }) => [l.numero, l.longueur])).toEqual([[1, { mm: 3210, etat: "ESTIMEE" }], [2, { mm: 3970, etat: "ESTIMEE" }]]);
    expect(etat.operations.filter((o) => ECRITURES.test(o))).toEqual(["auditLog.create"]);
  });
});
