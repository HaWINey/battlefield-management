import { describe, expect, it } from "vitest";
import { navForRole, pagesDeSection, retourSection } from "./nav";

const hrefs = (l: { href: string }[]) => l.map((i) => i.href);

describe("menu fusionné", () => {
  it("une seule entrée par section, à la place des pages fusionnées", () => {
    const m = hrefs(navForRole("ADMIN"));
    expect(m).toContain("/ventes");
    expect(m).toContain("/marketing-analyse");
    for (const h of ["/referencement", "/sous-traitants", "/fournisseurs", "/catalogue", "/campagnes", "/admin/leads", "/admin/permis", "/marketing", "/site-web", "/analytique"]) expect(m).not.toContain(h);
    expect(m.filter((h) => h === "/ventes")).toHaveLength(1);
  });
  it("l'entrée de section est active sur la page fusionnée et ses pages détaillées", () => {
    const v = navForRole("ADMIN").find((i) => i.href === "/ventes")!;
    expect(v.actifPour).toEqual(["/ventes", "/admin/leads", "/admin/permis", "/devis/a-signer", "/referencement", "/sous-traitants", "/fournisseurs", "/catalogue", "/estimations/bibliotheque", "/terrassement/calculateur", "/campagnes"]);
    const vo = navForRole("OFFICE").find((i) => i.href === "/ventes")!;
    expect(vo.actifPour).toEqual(["/ventes", "/devis/a-signer", "/referencement", "/sous-traitants", "/fournisseurs", "/catalogue", "/estimations/bibliotheque", "/terrassement/calculateur", "/campagnes"]);
  });
  it("le terrain n'a aucune des deux sections", () => {
    const m = hrefs(navForRole("FIELD"));
    expect(m).not.toContain("/ventes");
    expect(m).not.toContain("/marketing-analyse");
    expect(pagesDeSection("FIELD", "ventes")).toEqual([]);
  });
  it("les pages d'un même groupe se suivent (un seul intertitre)", () => {
    const groupes = navForRole("SUPERADMIN").map((i) => i.group ?? "");
    const vus = new Set<string>();
    groupes.forEach((g, n) => { if (g && g !== groupes[n - 1]) { expect(vus.has(g)).toBe(false); vus.add(g); } });
  });
});

describe("réglages derrière l'engrenage", () => {
  it("plus de groupe « Administration » ni de ses pages au menu, pour aucun rôle", () => {
    const anciennes = ["/admin/journal", "/admin/utilisateurs", "/admin/entreprise", "/securite", "/admin/gmail", "/securite/approbations", "/terminal"];
    for (const role of ["SUPERADMIN", "ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET", "COMPTABLE", "VENDEUR_PAP"] as const) {
      const m = navForRole(role);
      expect(m.some((i) => i.group === "Administration")).toBe(false);
      for (const h of anciennes) expect(hrefs(m)).not.toContain(h);
    }
  });
  it("Prospection et Permis restent dans Ventes", () => {
    expect(hrefs(pagesDeSection("ADMIN", "ventes"))).toEqual(expect.arrayContaining(["/admin/leads", "/admin/permis"]));
  });
});

describe("Clients unifiés (2026-11-21)", () => {
  it("Estimations et Rendus IA ne sont plus au menu ; la bibliothèque est dans Ventes, à côté de Fournisseurs et Catalogue", () => {
    for (const role of ["SUPERADMIN", "ADMIN", "OFFICE"] as const) {
      const m = hrefs(navForRole(role));
      expect(m).not.toContain("/estimations");
      expect(m).not.toContain("/rendus");
      expect(m).not.toContain("/estimations/bibliotheque");
    }
    const ventes = hrefs(pagesDeSection("ADMIN", "ventes"));
    expect(ventes.indexOf("/estimations/bibliotheque")).toBe(ventes.indexOf("/catalogue") + 1);
    expect(retourSection("OFFICE", "/estimations/bibliotheque")).toEqual({ label: "Ventes & partenaires", href: "/ventes" });
    expect(retourSection("OFFICE", "/estimations/abc")).toBeNull();
  });
});

describe("retourSection", () => {
  it("pages détaillées → lien vers la page fusionnée", () => {
    expect(retourSection("ADMIN", "/campagnes/abc")).toEqual({ label: "Ventes & partenaires", href: "/ventes" });
    expect(retourSection("OFFICE", "/site-web")).toEqual({ label: "Marketing & analyse", href: "/marketing-analyse" });
  });
  it("rien sur la page fusionnée, ailleurs, ou sans accès", () => {
    expect(retourSection("ADMIN", "/ventes")).toBeNull();
    expect(retourSection("ADMIN", "/marketing-analyse")).toBeNull();
    expect(retourSection("ADMIN", "/projets")).toBeNull();
    expect(retourSection("OFFICE", "/admin/leads")).toBeNull();
    expect(retourSection("ADMIN", "/campagnesxyz")).toBeNull();
  });
});

describe("porte-à-porte (plan 18, T1.1)", () => {
  it("le vendeur n'a que son appli terrain, aussi en bas d'écran", async () => {
    const { mobileNavForRole } = await import("./nav");
    expect(hrefs(navForRole("VENDEUR_PAP"))).toEqual(["/terrain"]);
    expect(hrefs(mobileNavForRole("VENDEUR_PAP"))).toEqual(["/terrain"]);
  });
  it("la gestion /porte-a-porte est au bureau, jamais au terrain ni au vendeur", () => {
    for (const r of ["SUPERADMIN", "ADMIN", "OFFICE"] as const) expect(hrefs(navForRole(r))).toContain("/porte-a-porte");
    for (const r of ["FIELD", "CHARGE_PROJET", "COMPTABLE", "VENDEUR_PAP"] as const) expect(hrefs(navForRole(r))).not.toContain("/porte-a-porte");
    for (const r of ["SUPERADMIN", "ADMIN", "OFFICE", "FIELD"] as const) expect(hrefs(navForRole(r))).not.toContain("/terrain");
  });
});

import { commandesPalette } from "./nav";

describe("commandes de la palette ⌘K", () => {
  it("le bureau voit ses pages (sections fusionnées comprises), les réglages et les créations ; rien de masqué", () => {
    const c = commandesPalette("OFFICE");
    expect(c.some((x) => x.type === "Créer" && x.href === "/estimations/nouvelle")).toBe(true);
    expect(c.some((x) => x.href === "/sous-traitants")).toBe(true);
    expect(c.some((x) => x.href === "/reglages")).toBe(true);
    expect(c.some((x) => x.href === "/admin/permis")).toBe(false); // ADMIN seulement
    expect(commandesPalette("OFFICE", ["/comptabilite"]).some((x) => x.href === "/comptabilite")).toBe(false);
  });
  it("le terrain et le vendeur n'ont aucune création ni page de bureau", () => {
    for (const role of ["FIELD", "VENDEUR_PAP"] as const) {
      const c = commandesPalette(role);
      expect(c.filter((x) => x.type === "Créer")).toEqual([]);
      expect(c.some((x) => x.href.startsWith("/comptabilite") || x.href === "/reglages")).toBe(false);
    }
  });
});

import { entreeActive, libelleBarreBas, mobileNavForRole, navItems } from "./nav";
import { pagePermise } from "./securite/permissions";

/** Comme app/(app)/layout.tsx : les pages refusées au rôle sont masquées du menu et de la barre du bas. */
const masquesDe = (role: string) => navItems.filter((i) => !pagePermise(role, i.href.split("?")[0])).map((i) => i.href);
const barre = (role: Parameters<typeof mobileNavForRole>[0]) => mobileNavForRole(role, masquesDe(role));

describe("barre du bas du téléphone (L3-01)", () => {
  const ROLES = ["SUPERADMIN", "ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET", "COMPTABLE", "VENDEUR_PAP"] as const;
  it("cases par rôle inchangées (vague « rien ne bouge » : le choix des cases attend l'admin)", () => {
    for (const r of ["SUPERADMIN", "ADMIN", "OFFICE"] as const) {
      expect(hrefs(barre(r))).toEqual(["/dashboard", "/chat", "/projets", "/planification", "/m/camion", "/m/urgence"]);
    }
    expect(hrefs(barre("FIELD"))).toEqual(["/chat", "/m/jour", "/pointage", "/m/camion", "/m/sst", "/m/urgence"]);
    expect(hrefs(barre("CHARGE_PROJET"))).toEqual(["/chat", "/projets"]);
    expect(hrefs(barre("COMPTABLE"))).toEqual(["/dashboard", "/projets"]);
    expect(hrefs(barre("VENDEUR_PAP"))).toEqual(["/terrain"]);
  });
  it("aucune case coupée au 1er mot : libellé court pour tout libellé de plus d'un mot", () => {
    for (const r of ROLES) {
      for (const i of mobileNavForRole(r)) {
        if (i.label.trim().includes(" ")) expect(i.libelleCourt, i.href).toBeTruthy();
        expect(["Mon", "Ma", "En", "Mes"]).not.toContain(libelleBarreBas(i));
      }
    }
    expect(barre("ADMIN").map(libelleBarreBas)).toEqual(["Tableau", "Chat", "Projets", "Planification", "Camion", "Urgence"]);
    expect(barre("FIELD").map(libelleBarreBas)).toEqual(["Chat", "Journée", "Pointage", "Camion", "Santé-sécurité", "Urgence"]);
    expect(barre("VENDEUR_PAP").map(libelleBarreBas)).toEqual(["Tournée"]);
  });
  it("les pages masquées restent hors de la barre", () => {
    expect(hrefs(mobileNavForRole("ADMIN", ["/m/camion"]))).not.toContain("/m/camion");
  });
});

describe("entrée de menu allumée (L3-04)", () => {
  const actif = (role: Parameters<typeof navForRole>[0], chemin: string) => entreeActive(navForRole(role), chemin);
  it("les fiches lead, soumission, estimation, mesures, conversation et rendu allument Clients", () => {
    for (const c of ["/clients", "/leads/abc", "/devis/abc", "/estimations/abc", "/fiches/abc", "/conversations/abc", "/rendus/abc"]) {
      expect(actif("ADMIN", c), c).toBe("/clients?tab=leads");
    }
  });
  it("la page la plus précise gagne : sections et autres entrées gardent leurs pages", () => {
    expect(actif("ADMIN", "/devis/a-signer")).toBe("/ventes");
    expect(actif("OFFICE", "/estimations/bibliotheque")).toBe("/ventes");
    expect(actif("ADMIN", "/leads/entonnoir")).toBe("/marketing-analyse");
    expect(actif("ADMIN", "/admin/leads")).toBe("/ventes");
    expect(actif("ADMIN", "/projets/abc")).toBe("/projets");
    expect(actif("ADMIN", "/clientsxyz")).toBeUndefined();
    expect(actif("ADMIN", "/reglages/compte")).toBeUndefined();
  });
  it("une seule entrée allumée dans la barre du bas", () => {
    expect(entreeActive(barre("FIELD"), "/m/jour")).toBe("/m/jour");
    expect(entreeActive(barre("FIELD"), "/pointage/semaine")).toBe("/pointage");
  });
});

describe("boîte « À répondre » (L4-06)", () => {
  it("entrée Messages juste sous Clients, pour le bureau seulement, avec sa pastille", () => {
    for (const r of ["SUPERADMIN", "ADMIN", "OFFICE"] as const) {
      const m = navForRole(r);
      const i = m.findIndex((x) => x.href === "/messages");
      expect(i, r).toBeGreaterThan(0);
      expect(m[i - 1].href).toBe("/clients?tab=leads");
      expect(m[i].pastilles).toEqual(["messages"]);
    }
    for (const r of ["FIELD", "CHARGE_PROJET", "COMPTABLE", "VENDEUR_PAP"] as const) expect(hrefs(navForRole(r))).not.toContain("/messages");
  });
  it("les entrées existantes ne bougent pas : Clients garde ses pastilles et ses pages", () => {
    const c = navForRole("ADMIN").find((x) => x.href === "/clients?tab=leads")!;
    expect(c.pastilles).toEqual(["leads", "conversations", "devis"]);
    expect(entreeActive(navForRole("ADMIN"), "/messages")).toBe("/messages");
    expect(entreeActive(navForRole("ADMIN"), "/leads/abc")).toBe("/clients?tab=leads");
  });
});
