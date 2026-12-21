/**
 * Pont MCP (plan 18) : identité, exécution, approbation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionMcp } from "./types";

const h = vi.hoisted(() => ({
  auth: vi.fn(),
  refusee: vi.fn(),
  etat: vi.fn(),
  catalogue: [] as ActionMcp[],
}));

vi.mock("@/auth", () => ({ auth: h.auth, authBrut: h.auth }));
vi.mock("@/lib/acces/garde", () => ({ fonctionRefuseePourAction: h.refusee, etatFonction: h.etat }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("./catalogue", () => ({
  get CATALOGUE() {
    return h.catalogue;
  },
  get CATALOGUE_PAR_NOM() {
    return new Map(h.catalogue.map((a) => [a.nom, a]));
  },
}));

import { avecActeurMcp, acteurMcp } from "@/lib/mcp/acteur";
import { currentUser } from "@/lib/session";
import { executerAction } from "./executer";
import { actionDeLAppel, decouvrir, outilsDedies } from "@/lib/mcp/outils-pont";
import { redirect } from "next/navigation";
import { MARQUE_HEURE_QUEBEC, S, fd, schemaPublic } from "./types";

const ACTEUR = { id: "u1", name: "L'admin", email: "m@x", role: "ADMIN" as const, orgId: "org1" };

const entree = (p: Partial<ActionMcp>): ActionMcp => ({
  nom: "test.faire",
  module: "test",
  description: "Fait un test",
  categorie: "interne",
  schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  appeler: vi.fn().mockResolvedValue({ ok: true }),
  ...p,
});

beforeEach(() => {
  h.auth.mockReset().mockResolvedValue(null);
  h.refusee.mockReset().mockResolvedValue(null);
  h.etat.mockReset().mockResolvedValue("permis");
  h.catalogue = [];
});

describe("acteur MCP", () => {
  it("currentUser renvoie l'acteur du connecteur pendant l'appel, sans lire la session", async () => {
    const u = await avecActeurMcp(ACTEUR, () => currentUser());
    expect(u).toMatchObject({ id: "u1", role: "ADMIN", orgId: "org1" });
    expect(h.auth).not.toHaveBeenCalled();
  });
  it("hors d'un appel du pont : aucun acteur, la session normale est lue", async () => {
    expect(acteurMcp()).toBeUndefined();
    expect(await currentUser()).toBeUndefined();
    expect(h.auth).toHaveBeenCalled();
  });
  it("l'acteur est figé (un appel ne peut pas changer son rôle)", async () => {
    await avecActeurMcp(ACTEUR, async () => {
      expect(() => Object.assign(acteurMcp()!, { role: "SUPERADMIN" })).toThrow();
    });
  });
});

describe("exécution", () => {
  it("arguments obligatoires manquants : rien n'est appelé", async () => {
    const a = entree({});
    expect(await executerAction(a, {})).toMatchObject({ ok: false });
    expect(a.appeler).not.toHaveBeenCalled();
  });
  it("fonction du module non incluse dans le forfait : refus (par le nom OU par la page du module)", async () => {
    h.etat.mockResolvedValue("refuse");
    for (const a of [entree({ nom: "campagnes.lancer", module: "campagnes" }), entree({ nom: "sous_traitants.liste", module: "sous_traitants", categorie: "lecture" })]) {
      expect(await executerAction(a, { id: "x" })).toMatchObject({ ok: false });
      expect(a.appeler).not.toHaveBeenCalled();
    }
  });
  it("fonction en lecture seule (R7, pages seulement) : au connecteur, lectures ET écritures refusées", async () => {
    h.etat.mockResolvedValue("lecture");
    const lire = entree({ nom: "projets.lister", module: "projets", categorie: "lecture" });
    const ecrire = entree({ nom: "projets.creer", module: "projets" });
    expect(await executerAction(lire, { id: "x" })).toMatchObject({ ok: false, error: expect.stringMatching(/non incluse/i) });
    expect(await executerAction(ecrire, { id: "x" })).toMatchObject({ ok: false });
    expect(lire.appeler).not.toHaveBeenCalled();
    expect(ecrire.appeler).not.toHaveBeenCalled();
  });
  it("redirection vers /dashboard ou /login (rôle refusé) = accès refusé", async () => {
    for (const url of ["/dashboard", "/login"]) {
      const a = entree({ appeler: async () => redirect(url) });
      expect(await executerAction(a, { id: "x" })).toEqual({ ok: false, error: expect.stringContaining("Accès refusé") });
    }
  });
  it("redirection vers une fiche = succès avec l'adresse", async () => {
    const a = entree({ appeler: async () => redirect("/projets/p1") });
    expect(await executerAction(a, { id: "x" })).toEqual({ ok: true, redirection: "/projets/p1" });
  });
  it("exception : message d'erreur, jamais d'exception vers le modèle", async () => {
    const a = entree({ appeler: async () => { throw new Error("boum"); } });
    expect(await executerAction(a, { id: "x" })).toEqual({ ok: false, error: "Erreur : boum" });
  });
});

describe("approbation des actions du pont", () => {
  it("sortant / argent / suppression = soumis ; interne / lecture / inconnu = non", async () => {
    vi.doMock("@/lib/notify-admin", () => ({ texterAdminSeulement: vi.fn() }));
    vi.doMock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn() }));
    const { soumisAApprobation } = await import("@/lib/ai/actions-en-attente");
    h.catalogue = [
      entree({ nom: "a.sortant", categorie: "sortant" }),
      entree({ nom: "a.argent", categorie: "argent" }),
      entree({ nom: "a.suppression", categorie: "suppression" }),
      entree({ nom: "a.interne", categorie: "interne" }),
      entree({ nom: "a.lecture", categorie: "lecture" }),
    ];
    for (const n of ["a.sortant", "a.argent", "a.suppression"]) expect(await soumisAApprobation(`action:${n}`), n).toBe(true);
    for (const n of ["a.interne", "a.lecture", "a.inconnue"]) expect(await soumisAApprobation(`action:${n}`), n).toBe(false);
    expect(await soumisAApprobation("send_quote")).toBe(true);
    expect(await soumisAApprobation("list_leads")).toBe(false);
  });
});

describe("heure de Québec des arguments S.dateHeure (L1-08)", () => {
  const avecDate = () => entree({ schema: { type: "object", properties: { id: S.id(), quand: S.dateHeure(), note: S.texte("Note") }, required: ["id"] } });
  const recu = async (quand: unknown, note?: string) => {
    const a = avecDate();
    expect(await executerAction(a, { id: "x", quand, note })).toEqual({ ok: true });
    return (a.appeler as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>;
  };
  it("14 h en janvier (heure normale, UTC-5) → 19:00Z", async () => {
    expect((await recu("2026-01-20T14:00")).quand).toBe("2026-01-20T19:00:00.000Z");
    expect((await recu("2026-12-20T14:00")).quand).toBe("2026-12-20T19:00:00.000Z");
  });
  it("14 h en juillet (heure avancée, UTC-4) → 18:00Z", async () => {
    expect((await recu("2026-07-20T14:00")).quand).toBe("2026-07-20T18:00:00.000Z");
  });
  it("une date avec Z ou un décalage explicite passe telle quelle", async () => {
    expect((await recu("2026-07-20T14:00:00.000Z")).quand).toBe("2026-07-20T14:00:00.000Z");
    expect((await recu("2026-07-20T14:00-04:00")).quand).toBe("2026-07-20T14:00-04:00");
  });
  it("une date seule, une valeur vide ou absente passent telles quelles ; les autres champs ne sont pas touchés", async () => {
    expect((await recu("2026-07-20")).quand).toBe("2026-07-20");
    expect((await recu("")).quand).toBe("");
    expect((await recu(undefined)).quand).toBeUndefined();
    expect((await recu("2026-07-20T14:00", "2026-07-20T14:00")).note).toBe("2026-07-20T14:00");
  });
  it("le schéma de S.dateHeure porte la marque", () => {
    expect(S.dateHeure()).toMatchObject({ type: "string", [MARQUE_HEURE_QUEBEC]: true });
    expect(S.date()).not.toHaveProperty(MARQUE_HEURE_QUEBEC);
    const pub = schemaPublic({ type: "object" as const, properties: { quand: S.dateHeure(), nom: S.texte("Nom") } });
    expect(pub.properties.quand).toEqual({ type: "string", description: S.dateHeure().description });
    expect(pub.properties.nom).toEqual(S.texte("Nom"));
  });
});

describe("outils du pont", () => {
  it("executer_action_crm : arguments en objet ou en texte JSON", async () => {
    h.catalogue = [entree({})];
    expect(await actionDeLAppel("executer_action_crm", { action: "test.faire", arguments: { id: "1" } })).toMatchObject({ arguments: { id: "1" } });
    expect(await actionDeLAppel("executer_action_crm", { action: "test.faire", arguments: '{"id":"2"}' })).toMatchObject({ arguments: { id: "2" } });
    expect((await actionDeLAppel("executer_action_crm", { action: "nexistepas" }))?.action).toBeUndefined();
    expect(await actionDeLAppel("list_leads", {})).toBeNull();
  });
  it("outil dédié : appelé par son nom, avec la note d'approbation si sensible", async () => {
    h.catalogue = [entree({ outil: "test_dedie", categorie: "sortant" })];
    expect((await actionDeLAppel("test_dedie", { id: "1" }))?.action?.nom).toBe("test.faire");
    expect((await outilsDedies())[0].description).toContain("APPROBATION");
  });
  it("actions_crm : modules sans argument, détail par module", async () => {
    h.catalogue = [entree({}), entree({ nom: "test.lire", categorie: "lecture" })];
    expect(await decouvrir({})).toMatchObject({ total: 2, modules: { test: ["test.faire", "test.lire"] } });
    const d = (await decouvrir({ module: "test", recherche: "test" })) as { actions: { action: string; approbation: boolean }[] };
    expect(d.actions.map((x) => x.action)).toEqual(["test.faire", "test.lire"]);
  });
});

describe("fd", () => {
  it("booléen vrai = « on », faux / null / undefined = absent, tableau = valeurs répétées, objet = JSON", () => {
    const f = fd({ a: true, b: false, c: null, d: undefined, e: ["x", "y"], g: { k: 1 }, h: 3 });
    expect(f.get("a")).toBe("on");
    expect(f.has("b") || f.has("c") || f.has("d")).toBe(false);
    expect(f.getAll("e")).toEqual(["x", "y"]);
    expect(f.get("g")).toBe('{"k":1}');
    expect(f.get("h")).toBe("3");
  });
});

describe("isolation : seulement l'entreprise du jeton", () => {
  it("dans le pont, l'entreprise active est celle imposée par le jeton, quel que soit l'acteur", async () => {
    const { avecOrganisation, getOrgId } = await import("@/lib/organisation/contexte");
    const org = await avecOrganisation("org-du-jeton", () => avecActeurMcp({ ...ACTEUR, orgId: "autre" }, () => getOrgId()));
    expect(org).toBe("org-du-jeton");
  });
  it("action réservée à l'opératrice : invisible et refusée pour une autre entreprise", async () => {
    const { ORG_OPERATEUR_ID } = await import("@/lib/organisation/parametres");
    const { avecOrganisation } = await import("@/lib/organisation/contexte");
    const a = entree({ nom: "operatrice.seulement", operateurSeulement: true });
    h.catalogue = [a, entree({ nom: "tous.faire" })];
    expect((await decouvrir({ module: "test" }, "org-b")) as { nombre: number }).toMatchObject({ nombre: 1 });
    expect((await actionDeLAppel("executer_action_crm", { action: "operatrice.seulement" }, "org-b"))?.action).toBeUndefined();
    expect((await actionDeLAppel("executer_action_crm", { action: "operatrice.seulement" }, ORG_OPERATEUR_ID))?.action?.nom).toBe("operatrice.seulement");
    // Même appelée directement (approbation), elle est refusée hors de l'opératrice.
    expect(await avecOrganisation("org-b", () => executerAction(a, { id: "x" }))).toMatchObject({ ok: false });
    expect(a.appeler).not.toHaveBeenCalled();
  });
});
