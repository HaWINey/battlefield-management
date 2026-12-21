import { describe, expect, it } from "vitest";
import demoCuisine from "./fixtures/demo-cuisine.json";
import { CATALOGUE_PILOTE } from "./materials/catalogue";
import { appliquerOperations } from "./scene/operations";
import { choixParDefaut, configSceneSchema, type ConfigScene } from "./scene/schema";
import { sceneClient } from "./scene/client";
import { validerScene } from "./scene/valider";
import {
  apparenceClient, menuClient, reglageSections, sectionDuFlash, sectionsOuvertesAuDepart, SECTIONS_MENU, vueDepartClient,
} from "./scene/menu-client";

const copie = (): ConfigScene => configSceneSchema.parse(JSON.parse(JSON.stringify(demoCuisine)));
const appliquer = (ops: unknown[], s: ConfigScene = copie()) => configSceneSchema.parse(appliquerOperations(s, ops).scene);
const cat = CATALOGUE_PILOTE;

describe("menu de la page client (accordéon)", () => {
  it("scène d'avant (sans réglage) : ordre standard, sections avec du contenu seulement, la première ouverte", () => {
    const s = copie();
    const menu = menuClient(s, cat, choixParDefaut(s));
    const ids = menu.map((x) => x.id);
    expect(ids[0]).toBe("disposition");
    expect(ids).toEqual(SECTIONS_MENU.filter((id) => ids.includes(id))); // ordre standard
    expect(ids).toEqual(expect.arrayContaining(["armoires", "comptoirs", "dosseret", "plancher", "murs", "poignees", "notes", "images", "combinaisons"]));
    expect(ids).not.toContain("details"); // rien à montrer dans « Détails » pour Démo
    expect(sectionsOuvertesAuDepart(menu)).toEqual(["disposition"]);
    // résumé du choix courant à droite de l'en-tête
    expect(menu.find((x) => x.id === "dosseret")!.resume).toMatch(/Zellige/i);
    expect(menu.find((x) => x.id === "disposition")!.resume.length).toBeGreaterThan(0);
  });

  it("une touche dans la 3D ouvre la bonne section", () => {
    expect(sectionDuFlash("zone:cuisson")).toBe("disposition");
    expect(sectionDuFlash("role:armoiresIlot")).toBe("armoires");
    expect(sectionDuFlash("role:comptoir")).toBe("comptoirs");
    expect(sectionDuFlash("role:mursAccent")).toBe("murs");
    expect(sectionDuFlash("mur:m-gauche")).toBe("murs");
    expect(sectionDuFlash("style:formatPlancher")).toBe("plancher");
    expect(sectionDuFlash("style:styleArmoiresHaut")).toBe("armoires");
    expect(sectionDuFlash("ceramique:dosseret")).toBe("dosseret");
    expect(sectionDuFlash(null)).toBeNull();
  });

  it("client.sections : ordre, ouverture et masquage (alias acceptés)", () => {
    const s = appliquer([{ op: "client.sections", sections: [{ id: "ceramique", ouverte: true }, "armoires", { id: "images", masquee: true }] }]);
    expect(s.client.sections).toEqual([{ id: "dosseret", ouverte: true }, { id: "armoires" }, { id: "images", masquee: true }]);
    const menu = menuClient(s, cat, choixParDefaut(s));
    expect(menu.slice(0, 3).map((x) => x.id)).toEqual(["dosseret", "armoires", "disposition"]);
    expect(menu.map((x) => x.id)).not.toContain("images");
    expect(sectionsOuvertesAuDepart(menu)).toEqual(["dosseret"]);
    expect(reglageSections(s)).toHaveLength(SECTIONS_MENU.length);
    expect(validerScene(s).ok).toBe(true);
    // liste vide = retour à l'ordre standard
    expect(appliquer([{ op: "client.sections", sections: [] }], s).client.sections).toBeUndefined();
  });

  it("cellulaire : une seule section ouverte au départ", () => {
    const menu = [{ id: "armoires" as const, ouverte: true }, { id: "murs" as const, ouverte: true }];
    expect(sectionsOuvertesAuDepart(menu)).toEqual(["armoires", "murs"]);
    expect(sectionsOuvertesAuDepart(menu, true)).toEqual(["armoires"]);
  });

  it("section inconnue ou en double : refusée avec la liste des sections", () => {
    expect(() => appliquer([{ op: "client.sections", sections: ["cuisine"] }])).toThrow(/section inconnue « cuisine ».*disposition/);
    expect(() => appliquer([{ op: "client.sections", sections: ["dosseret", "ceramique"] }])).toThrow(/en double/);
  });
});

describe("apparence de départ (MCP)", () => {
  it("client.depart : vue et ambiance de départ ; la vue de départ passe en premier pour le client", () => {
    const s = appliquer([{ op: "client.depart", vue: "sam", ambiance: "soir" }]);
    expect(s.client.vueDepart).toBe("sam");
    expect(s.client.ambiance).toBe("soir");
    expect(vueDepartClient(s)?.id).toBe("sam");
    expect(sceneClient(s).vues[0].id).toBe("sam");
    expect(() => appliquer([{ op: "client.depart", vue: "haut" }])).toThrow(/cachée au client/);
    const r = appliquer([{ op: "client.depart", vue: null, ambiance: null }], s);
    expect(r.client.vueDepart).toBeUndefined();
    expect(r.client.ambiance).toBeUndefined();
  });

  it("retirer la vue de départ retire le réglage", () => {
    const s = appliquer([{ op: "client.depart", vue: "sam" }, { op: "vue.retirer", id: "sam" }]);
    expect(s.client.vueDepart).toBeUndefined();
    expect(validerScene(s).ok).toBe(true);
  });

  it("apparence.appliquer règle tout d'un coup depuis un objet lisible", () => {
    const r = appliquerOperations(copie(), [{
      op: "apparence.appliquer",
      variantes: { cuisson: "cuisiniere" },
      finis: { armoiresBas: "marine", comptoir: "quartz-blanc-pur" },
      styles: { styleArmoires: "plat", formatDosseret: "3x12" },
      vue: "cuisine", vues: ["cuisine", "ensemble"], ambiance: "jour",
      sections: [{ id: "armoires", ouverte: true }, "dosseret"],
      textes: { intro: "Votre cuisine, à votre goût." },
    }]);
    const s = configSceneSchema.parse(r.scene);
    expect(s.zones.find((z) => z.id === "cuisson")!.defaut).toBe("cuisiniere");
    expect(s.finis.armoiresBas!.defaut).toBe("marine");
    // style pas encore offert : réglé pour l'apparence, sans choix pour le client
    expect(s.styles?.styleArmoires).toEqual({ defaut: "plat", visibleClient: false });
    expect(s.styles?.formatDosseret).toEqual({ defaut: "3x12", visibleClient: false });
    expect(s.vues.slice(0, 2).map((v) => v.id)).toEqual(["cuisine", "ensemble"]);
    expect(s.client).toMatchObject({ vueDepart: "cuisine", ambiance: "jour", intro: "Votre cuisine, à votre goût.", titre: "Cuisine d'Annie Exemple" });
    expect(s.client.sections).toEqual([{ id: "armoires", ouverte: true }, { id: "dosseret" }]);
    expect(r.resume[0]).toMatch(/^Apparence de base : /);
    expect(r.touche.zones).toContain("cuisson");
    expect(validerScene(s, { catalogue: cat }).ok).toBe(true);
    const d = choixParDefaut(s);
    expect(d.variantes.cuisson).toBe("cuisiniere");
    expect(d.styles?.styleArmoires).toBe("plat");
    // ce que le client verra
    const a = apparenceClient(s, cat);
    expect(a.vueDepart).toMatchObject({ id: "cuisine", reglee: true });
    expect(a.menu[0]).toMatchObject({ id: "armoires", ouverteAuDepart: true });
    expect(a.menu.find((x) => x.id === "armoires")!.resume).toMatch(/Marine/i);
  });

  it("un style déjà offert garde sa visibilité ; un alias de rôle règle tous ses rôles", () => {
    const s0 = appliquer([{ op: "style.offrir", style: "formePoignees", defaut: "barre" }]);
    const s = appliquer([{ op: "apparence.appliquer", styles: { formePoignees: "bouton" }, finis: { armoires: "blanc-pur" } }], s0);
    expect(s.styles?.formePoignees).toEqual({ defaut: "bouton" });
    expect(s.finis.armoiresHaut!.defaut).toBe("blanc-pur");
    expect(s.finis.armoiresBas!.defaut).toBe("blanc-pur");
  });

  it("validation claire : tous les problèmes ensemble, rien d'appliqué", () => {
    let message = "";
    try {
      appliquerOperations(copie(), [{ op: "apparence.appliquer", variantes: { cuisson: "four" }, finis: { quincaillerie: "or" }, styles: { styleArmoires: "baroque", formatDosseret: "3x12", poseDosseret: "chevrons" }, vue: "cuisinee", sections: ["cuisine"] }]);
    } catch (e) { message = (e as Error).message; }
    expect(message).toMatch(/apparence\.appliquer : \d problèmes/);
    expect(message).toMatch(/variantes\.cuisson : variante « four » introuvable \(plaque, cuisiniere\)/);
    expect(message).toMatch(/styles\.styleArmoires : valeur « baroque » inconnue/);
    expect(message).toMatch(/vue : « cuisinee » introuvable/);
    expect(message).toMatch(/section inconnue « cuisine »/);
    expect(message).toMatch(/Rien n'a été appliqué/);
    // un fini hors de la liste offerte
    const s = appliquer([{ op: "fini.offrir", role: "comptoir", cles: ["quartz-blanc-pur"] }]);
    expect(() => appliquer([{ op: "apparence.appliquer", finis: { comptoir: "granit-noir" } }], s)).toThrow(/n'est pas offert pour comptoir/);
    expect(() => appliquer([{ op: "apparence.appliquer" }])).toThrow(/rien à régler/);
    expect(() => appliquerOperations(copie(), [{ op: "apparence.appliquer", couleurs: {} }])).toThrow();
  });

  it("rétrocompatibilité : une scène enregistrée avant reste valide, s'affiche pareil (jour, première vue)", () => {
    const s = copie();
    expect(s.client.sections).toBeUndefined();
    expect(validerScene(s).ok).toBe(true);
    const a = apparenceClient(s, cat);
    expect(a.ambiance).toBe("jour");
    expect(a.vueDepart).toMatchObject({ id: "cuisine", reglee: false });
    expect(sceneClient(s).vues.map((v) => v.id)).toEqual(["cuisine", "frigo", "sam", "ensemble"]);
    expect(a.sectionsReglees).toBe(false);
  });

  it("validation de la scène : vue de départ inconnue ou cachée, section en double", () => {
    const s = copie() as ConfigScene & { client: Record<string, unknown> };
    expect(validerScene({ ...s, client: { ...s.client, vueDepart: "nulle-part" } }).erreurs.join(" ")).toMatch(/Vue de départ du client « nulle-part » introuvable/);
    expect(validerScene({ ...s, client: { ...s.client, vueDepart: "haut" } }).erreurs.join(" ")).toMatch(/cachée au client/);
    expect(validerScene({ ...s, client: { ...s.client, sections: [{ id: "murs" }, { id: "murs" }] } }).erreurs.join(" ")).toMatch(/Section du menu client en double/);
    expect(validerScene({ ...s, client: { ...s.client, ambiance: "nuit" } }).ok).toBe(false);
  });
});

describe("plusieurs pièces et plusieurs plans", () => {
  it("un plan par pièce (hors pièces de contexte) + vue d'ensemble", async () => {
    const { piecesPlan, planSvg } = await import("./plan-svg");
    const s = copie();
    expect(piecesPlan(s)).toEqual([{ id: "cuisine", nom: "Cuisine" }, { id: "sam", nom: "Salle à manger" }]); // la salle de bain est du contexte
    const ensemble = planSvg(s, null, { client: true, catalogue: cat, largeurPx: 1100 });
    const cuisine = planSvg(s, null, { client: true, catalogue: cat, largeurPx: 1100, piece: "cuisine" });
    const vb = (svg: string) => svg.match(/viewBox="([^"]+)"/)![1].split(" ").map(Number);
    expect(vb(cuisine)[2]).toBeLessThan(vb(ensemble)[2]); // cadré sur la pièce : cotes plus grandes à l'écran
    expect(cuisine).toMatch(/Cuisine \(\d+ pi( \d+ po)? × \d+ pi( \d+ po)?\)/);
    expect(cuisine).toMatch(/fill-rule="evenodd"/); // le reste de l'étage estompé
    expect(planSvg(s, null, { client: true, piece: "inconnue" })).toEqual(planSvg(s, null, { client: true })); // pièce inconnue : ensemble
    // le plan suit les choix
    expect(planSvg(s, { finis: { plancher: "noyer" } }, { client: true, catalogue: cat, piece: "cuisine" })).not.toEqual(planSvg(s, null, { client: true, catalogue: cat, piece: "cuisine" }));
  });

  it("noms des pièces d'un lien : nom court, titre de page si deux se répètent", async () => {
    const { libellesPieces, nomDePiece } = await import("./scene/menu-client");
    const s = copie();
    expect(nomDePiece(s)).toBe("Cuisine");
    const sdb = { pieces: [{ id: "sdb", nom: "Salle de bain", polygone: [[0, 0], [1, 0], [1, 1]] as [number, number][] }], client: { titre: "Salle de bain d'Annie" } };
    expect(libellesPieces([s, sdb])).toEqual(["Cuisine", "Salle de bain"]);
    expect(libellesPieces([s, { ...s, client: { titre: "Cuisine du chalet" } }])).toEqual(["Cuisine d'Annie Exemple", "Cuisine du chalet"]);
    expect(nomDePiece({ pieces: [], client: { titre: "Votre projet" } })).toBe("Votre projet");
  });
});
