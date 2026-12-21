import { describe, expect, it } from "vitest";
import { commandesAvecCreations, commandesReglages, creationsFenetre, estFenetreCreation } from "./commandes";
import { ongletsVisibles } from "./reglages/onglets";
import { commandesPalette } from "./nav";
import { filtrerCommandes } from "@/components/search-palette-logique";

describe("créations en fenêtre de ⌘K (L3-07)", () => {
  it("le bureau a lead, client, rendez-vous et tâche, chacun avec sa fenêtre", () => {
    for (const role of ["SUPERADMIN", "ADMIN", "OFFICE"] as const) {
      expect(creationsFenetre(role).map((c) => c.fenetre)).toEqual(["lead", "client", "rdv", "tache"]);
      expect(creationsFenetre(role).every((c) => c.type === "Créer" && c.href.startsWith("/"))).toBe(true);
    }
  });
  it("le terrain, le chargé de projet, le comptable et le vendeur n'en ont aucune", () => {
    for (const role of ["FIELD", "CHARGE_PROJET", "COMPTABLE", "VENDEUR_PAP"] as const) {
      expect(creationsFenetre(role)).toEqual([]);
      expect(commandesAvecCreations(role, commandesPalette(role)).some((c) => "fenetre" in c)).toBe(false);
    }
  });
  it("une page masquée retire sa création (Clients masqué → ni lead ni client)", () => {
    expect(creationsFenetre("OFFICE", ["/clients?tab=leads"]).map((c) => c.fenetre)).toEqual(["rdv", "tache"]);
    expect(creationsFenetre("OFFICE", ["/planification"]).map((c) => c.fenetre)).toEqual(["lead", "client", "tache"]);
  });
  it("les créations en fenêtre passent avant les commandes de nav.ts, qui restent toutes", () => {
    const base = commandesPalette("OFFICE");
    const toutes = commandesAvecCreations("OFFICE", base);
    expect(toutes).toHaveLength(base.length + 4);
    expect(toutes[0]).toMatchObject({ label: "Nouveau lead", fenetre: "lead" });
    expect(toutes.slice(4)).toEqual(base);
  });
  it("dans la palette : « devis » et « estimé » trouvent la création de soumission, « rdv » le rendez-vous", () => {
    const toutes = commandesAvecCreations("OFFICE", commandesPalette("OFFICE"));
    expect(filtrerCommandes(toutes, "devis").some((c) => c.label === "Nouvelle soumission")).toBe(true);
    expect(filtrerCommandes(toutes, "estimé").some((c) => c.label === "Nouvelle soumission")).toBe(true);
    expect(filtrerCommandes(toutes, "rdv").map((c) => c.label)).toContain("Nouveau rendez-vous");
    expect(filtrerCommandes(toutes, "nouveau lead").map((c) => c.label)).toEqual(["Nouveau lead"]);
    expect(filtrerCommandes(toutes, "agenda").some((c) => c.label === "Planification")).toBe(true);
  });
  it("estFenetreCreation refuse l'inconnu", () => {
    expect(estFenetreCreation("lead")).toBe(true);
    expect(estFenetreCreation("projet")).toBe(false);
    expect(estFenetreCreation(null)).toBe(false);
  });
});

describe("onglets des Réglages dans ⌘K (L11-14)", () => {
  const visibles = (role: "ADMIN" | "OFFICE" | "FIELD") => ongletsVisibles({ role, operatrice: true }).map((o) => ({ id: o.id, label: o.label }));

  it("« Réglages › … » vers /reglages/<onglet>, seulement les onglets reçus (déjà filtrés par rôle)", () => {
    const c = commandesReglages(visibles("OFFICE"));
    expect(c.find((x) => x.href === "/reglages/disponibilites")?.label).toBe("Réglages › Disponibilités");
    expect(c.some((x) => x.href === "/reglages/utilisateurs")).toBe(false);
    expect(c.every((x) => x.type === "Aller à" && x.label.startsWith("Réglages › "))).toBe(true);
  });
  it("trouvés par leurs mots-clés, sans accents : « heures » → Disponibilités, « mot de passe » → Mon compte", () => {
    const c = commandesAvecCreations("ADMIN", commandesPalette("ADMIN"), [], visibles("ADMIN"));
    expect(filtrerCommandes(c, "heures").map((x) => x.label)).toContain("Réglages › Disponibilités");
    expect(filtrerCommandes(c, "mot de passe").map((x) => x.label)).toContain("Réglages › Mon compte");
    expect(filtrerCommandes(c, "tvq").map((x) => x.label)).toContain("Réglages › Entreprise");
  });
  it("identifiant inconnu ignoré ; sans onglets, la palette est inchangée", () => {
    expect(commandesReglages([{ id: "inconnu" as never, label: "X" }])).toEqual([]);
    expect(commandesAvecCreations("ADMIN", commandesPalette("ADMIN"))).toEqual(commandesAvecCreations("ADMIN", commandesPalette("ADMIN"), [], []));
  });
});
