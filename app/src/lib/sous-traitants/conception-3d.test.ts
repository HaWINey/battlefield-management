/**
 * H1 : lien 3D anonyme pour sous-traitant. Anonymisation de la scène (titre neutre, aucun nom, intro ni contact du
 * client), garde-fou infosClientTrouvees, jeton propre, expiration avec la demande, révocation (sans base : prismaOrg
 * simulé en mémoire).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import demoCuisine from "@/lib/configurateur-3d/fixtures/demo-cuisine.json";
import { configSceneSchema } from "@/lib/configurateur-3d/scene/schema";
import { CATALOGUE_PILOTE } from "@/lib/configurateur-3d/materials/catalogue";

const h = vi.hoisted(() => ({
  reponse: null as null | Record<string, unknown>,
  configurateur: null as null | Record<string, unknown>,
  scene: null as unknown,
  signature: null as null | { choix: unknown },
}));

vi.mock("@/lib/organisation/db", () => ({
  prismaOrg: async () => ({
    orgId: "org_test",
    db: {
      reponsePrixProjet: { findUnique: async () => h.reponse },
      configurateur: { findUnique: async () => h.configurateur, findFirst: async () => h.configurateur },
      configurateurVersion: { findUnique: async () => (h.scene ? { scene: h.scene } : null) },
      configurateurSignature: { findFirst: async () => h.signature },
      fichePiece: { findUnique: async () => ({ type: "CUISINE" }), findFirst: async () => ({ type: "CUISINE" }) },
      lead: { findUnique: async () => ({ title: "Cuisine Démo", phone: "418 555-1234", address: "123 rue des Érables, Lévis", city: "Lévis", clientId: "cl1", contacts: [{ nom: "Annie Exemple", email: "annie@exemple.ca", telephone: "418 555-1234" }] }) },
      client: { findUnique: async () => ({ name: "Annie Exemple", email: "annie@exemple.ca", phone: "418 555-1234", address: "123 rue des Érables, Lévis", city: "Lévis" }) },
    },
  }),
}));
vi.mock("@/lib/configurateur-3d/serveur/service", () => ({
  catalogueOrg: async () => CATALOGUE_PILOTE.map((f) => ({ ...f, imageUrl: `/api/files/doc-${f.cle}` })),
}));

import { catalogueAnonyme, chargerConception3dSt, fuitesConception, sceneAnonyme, textesDe, titreAnonyme } from "./conception-3d";
import { lien3dSousTraitant, lienProjetExpire, signerLien3d, signerSousTraitant, verifierLien3d } from "./liens-prix";
import { createHmac } from "node:crypto";

/** Signature de la page de réponse (prix-projet.ts), recalculée ici pour ne pas charger tout le module. */
const signerReponseProjet = (id: string) => createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`prix-projet:${id}`).digest("hex").slice(0, 24);

const INFOS = { noms: ["Annie Exemple"], telephones: ["418 555-1234"], courriels: ["annie@exemple.ca"], adresses: ["123 rue des Érables, Lévis"] };
const SCENE = configSceneSchema.parse(demoCuisine);
const JOUR = 86_400_000;

beforeEach(() => {
  process.env.AUTH_SECRET = "secret-de-test";
  h.scene = demoCuisine;
  h.signature = null;
  h.configurateur = { id: "cfg1", ficheId: "f1", statut: "ENVOYE" };
  h.reponse = {
    envoyeAt: new Date(Date.now() - 2 * JOUR),
    demande: { ref: "DP-ABCDE", specialite: "Ébénisterie", secteur: "Lévis", configurateurId: "cfg1", configVersion: 3, lien3dRevoqueLe: null, ficheIds: ["f1"], estimate: { id: "e1", leadId: "l1", clientId: "cl1", adresse: null } },
  };
});

describe("anonymisation de la scène", () => {
  it("titre neutre « Cuisine, secteur <ville> »", () => {
    expect(titreAnonyme("Cuisine", "Lévis")).toBe("Cuisine, secteur Lévis");
    expect(titreAnonyme(null, "Lévis")).toBe("Projet, secteur Lévis");
    expect(titreAnonyme("Salle de bain", null)).toBe("Salle de bain");
  });

  it("remplace titre, sous-titre, intro et contact du client ; rien d'autre ne change", () => {
    const a = sceneAnonyme(SCENE, "Cuisine, secteur Lévis");
    expect(a.client).toEqual({ titre: "Cuisine, secteur Lévis", sousTitre: "Demande de prix" });
    expect(JSON.stringify(a)).not.toMatch(/Exemple|Annie|418 209/);
    expect(a.murs).toBe(SCENE.murs);
    expect(a.zones).toBe(SCENE.zones);
  });

  it("le garde-fou trouve le nom du client dans la scène brute, rien dans la scène anonyme", () => {
    expect(fuitesConception(SCENE, [], INFOS)).toEqual(["nom du client"]);
    expect(fuitesConception(sceneAnonyme(SCENE, "Cuisine, secteur Lévis"), ["Comptoir : Quartz blanc"], INFOS)).toEqual([]);
  });

  it("le garde-fou lit TOUTES les chaînes (nom d'un mur, titre d'une zone, récapitulatif)", () => {
    const s = sceneAnonyme(SCENE, "Cuisine");
    const mur = { ...s, murs: s.murs.map((m, i) => (i === 0 ? { ...m, nom: "Mur chez Exemple" } : m)) };
    expect(fuitesConception(mur, [], INFOS)).toEqual(["nom du client"]);
    expect(fuitesConception(s, ["Livraison au 123 rue des Érables"], INFOS)).toEqual(["adresse du client"]);
    expect(fuitesConception(s, ["Appeler le 418 555-1234"], INFOS)).toEqual(["téléphone du client"]);
    expect(textesDe({ a: ["x", { b: "y" }], n: 3 })).toEqual(["x", "y"]);
  });

  it("le catalogue ne sert aucune image d'échantillon", () => {
    const cat = catalogueAnonyme(SCENE, CATALOGUE_PILOTE.map((f) => ({ ...f, imageUrl: "/api/files/x" })));
    expect(cat.length).toBeGreaterThan(0);
    expect(cat.every((f) => f.imageUrl === null)).toBe(true);
  });
});

describe("jeton propre", () => {
  it("signé à part : ni celui de la page de réponse, ni celui des tarifs", () => {
    expect(verifierLien3d("rep1", signerLien3d("rep1"))).toBe(true);
    expect(verifierLien3d("rep2", signerLien3d("rep1"))).toBe(false);
    expect(verifierLien3d("rep1", signerReponseProjet("rep1"))).toBe(false);
    expect(verifierLien3d("rep1", signerSousTraitant("rep1"))).toBe(false);
    expect(verifierLien3d("rep1", "")).toBe(false);
    expect(lien3dSousTraitant("rep1")).toMatch(/\/conception\/st\/rep1\/[0-9a-f]{24}$/);
  });

  it("expire 90 jours après l'envoi", () => {
    const envoi = new Date("2026-12-01T12:00:00Z");
    expect(lienProjetExpire(envoi, new Date(envoi.getTime() + 89 * JOUR))).toBe(false);
    expect(lienProjetExpire(envoi, new Date(envoi.getTime() + 91 * JOUR))).toBe(true);
  });
});

describe("page publique /conception/st", () => {
  const sig = () => signerLien3d("rep1");

  it("montre la scène anonyme (titre neutre, aucune info du client)", async () => {
    const c = await chargerConception3dSt("rep1", sig());
    expect(c).not.toBeNull();
    expect(c!.scene.client.titre).toBe("Cuisine, secteur Lévis");
    expect(c!.version).toBe(3);
    const tout = JSON.stringify(c);
    expect(tout).not.toMatch(/Exemple|Annie|annie@|555-1234|Érables|418 209/);
    expect(c!.catalogue.every((f) => f.imageUrl === null)).toBe(true);
    expect(c!.recap.length).toBeGreaterThan(0);
  });

  it("choix de la version signée quand c'est elle qui est montrée", async () => {
    const zone = SCENE.zones.find((z) => (z.variantes?.length ?? 0) > 1)!;
    const autre = zone.variantes!.find((v) => v.id !== (zone.defaut ?? zone.variantes![0].id))!;
    h.signature = { choix: { variantes: { [zone.id]: autre.id }, finis: {} } };
    const c = await chargerConception3dSt("rep1", sig());
    expect(c!.choix.variantes[zone.id]).toBe(autre.id);
  });

  it("refusée : mauvaise signature, pas encore envoyée, expirée, coupée, sans 3D, configurateur archivé ou supprimé", async () => {
    expect(await chargerConception3dSt("rep1", signerReponseProjet("rep1"))).toBeNull();
    const base = structuredClone(h.reponse) as Record<string, unknown> & { demande: Record<string, unknown> };
    const cas: [string, () => void][] = [
      ["pas envoyée", () => { h.reponse = { ...base, envoyeAt: null }; }],
      ["expirée", () => { h.reponse = { ...base, envoyeAt: new Date(Date.now() - 91 * JOUR) }; }],
      ["coupée", () => { h.reponse = { ...base, demande: { ...base.demande, lien3dRevoqueLe: new Date() } }; }],
      ["sans 3D", () => { h.reponse = { ...base, demande: { ...base.demande, configurateurId: null, configVersion: null } }; }],
      ["archivé", () => { h.configurateur = { id: "cfg1", ficheId: "f1", statut: "ARCHIVE" }; }],
      ["supprimé", () => { h.configurateur = null; }],
      ["version disparue", () => { h.scene = null; }],
    ];
    for (const [nom, preparer] of cas) {
      h.reponse = structuredClone(base);
      h.configurateur = { id: "cfg1", ficheId: "f1", statut: "ENVOYE" };
      h.scene = demoCuisine;
      preparer();
      expect(await chargerConception3dSt("rep1", sig()), nom).toBeNull();
    }
  });

  it("refusée si une info du client reste dans la scène (ex. nom d'un mur)", async () => {
    h.scene = { ...(demoCuisine as object), murs: (demoCuisine as { murs: Record<string, unknown>[] }).murs.map((m, i) => (i === 0 ? { ...m, nom: "Mur de Annie Exemple" } : m)) };
    expect(await chargerConception3dSt("rep1", sig())).toBeNull();
  });
});
