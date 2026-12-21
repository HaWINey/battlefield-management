import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { envoiAvenantPermis, presentationSurPlacePermise, vueAvenantClient } from "./avenant-client";
import { contientMontant } from "@/lib/courriel/transactionnels";

const base = { id: "a1", numero: "AV-001", description: "Refaire la plomberie du mur nord", montant: 1000, impactEcheancierJours: 2, envoyeLe: new Date("2026-12-01T15:00:00Z"), signedAt: null, signedName: null };

describe("avenant vu du client", () => {
  it("taxes du Québec sur le montant avant taxes, état « à signer » tant qu'il est envoyé", () => {
    const v = vueAvenantClient({ ...base, status: "ENVOYE" });
    expect(v).toMatchObject({ ht: 1000, tps: 50, tvq: 99.75, total: 1149.75, etat: "a_signer", impactJours: 2, envoyeLe: "2026-12-01", signeLe: null });
  });
  it("signé : nom et jour (heure de Québec) ; refusé : état refusé", () => {
    const v = vueAvenantClient({ ...base, status: "ACCEPTE", signedAt: new Date("2026-12-03T02:30:00Z"), signedName: "Anne Tremblay" });
    expect(v).toMatchObject({ etat: "signe", signeLe: "2026-12-02", signePar: "Anne Tremblay" });
    expect(vueAvenantClient({ ...base, status: "REFUSE" }).etat).toBe("refuse");
  });
  it("jamais de donnée interne dans ce que voit le client", () => {
    expect(Object.keys(vueAvenantClient({ ...base, status: "ENVOYE" })).sort()).toEqual(["description", "envoyeLe", "etat", "ht", "id", "impactJours", "numero", "signeLe", "signePar", "total", "tps", "tvq"]);
  });
});

describe("envoi permis", () => {
  it("refusé pour un avenant signé, accepté ou sans description ; permis pour un brouillon, un envoyé ou un refusé", () => {
    expect(envoiAvenantPermis({ status: "ACCEPTE", signedAt: new Date(), description: "x" })).toMatch(/déjà signé/);
    expect(envoiAvenantPermis({ status: "ACCEPTE", signedAt: null, description: "x" })).toMatch(/déjà accepté/);
    expect(envoiAvenantPermis({ status: "BROUILLON", signedAt: null, description: "  " })).toMatch(/Décris/);
    for (const status of ["BROUILLON", "ENVOYE", "REFUSE"]) expect(envoiAvenantPermis({ status, signedAt: null, description: "x" })).toBeNull();
  });
});

describe("garde-fous de source", () => {
  const SRC = path.resolve(__dirname, "../..");
  const lib = readFileSync(path.join(SRC, "lib/projects/avenant-client.ts"), "utf8");
  const routes = ["signer", "refuser"].map((r) => readFileSync(path.join(SRC, `app/api/public/suivi/[id]/[sig]/avenant/[avId]/${r}/route.ts`), "utf8"));
  it("routes publiques : jeton du projet vérifié AVANT l'organisation de la ligne, réponses sans cache", () => {
    for (const r of routes) {
      expect(r.indexOf("verifyProjectToken(a1.params.id, a1.params.sig)")).toBeGreaterThan(0);
      expect(r.indexOf("verifyProjectToken(a1.params.id, a1.params.sig)")).toBeLessThan(r.indexOf("return dansOrgDeLigne"));
      expect(r).toMatch(/"Cache-Control": "no-store"/);
    }
  });
  it("le client ne voit que ses avenants envoyés ou signés en ligne ; signature et refus réservés une seule fois, dans SON projet", () => {
    expect(lib).toMatch(/status: "ENVOYE", envoyeLe: \{ not: null \}/);
    expect(lib).toMatch(/status: "ACCEPTE", signedAt: \{ not: null \}/);
    expect(lib.match(/where: \{ id: a\.id, projectId, status: "ENVOYE", signedAt: null \}/g)?.length).toBe(2);
    expect(lib.match(/findFirst\(\{\s*where: \{ id: avenantId, projectId \}/g)?.length).toBe(2);
  });
  it("le courriel d'envoi ne contient aucun montant, et l'envoi le revérifie", () => {
    const gabarit = lib.slice(lib.indexOf("export async function courrielAvenant"), lib.indexOf("export async function envoyerAvenant"));
    expect(gabarit).not.toMatch(/\$\{[^}]*(montant|total|ttc)|formatCAD|taxesSur|av\.montant/i);
    expect(contientMontant("Une modification s'ajoute à votre projet. Le détail et le montant sont sur votre page de suivi.")).toBe(false);
    expect(lib).toMatch(/contientMontant\(c\.html/);
  });
});

describe("L6-06 — signature sur place (téléphone de l'équipe)", () => {
  const av = { status: "BROUILLON", signedAt: null, description: "Solive à remplacer", montant: 850 };
  it("permise pour un avenant chiffré en brouillon, envoyé ou refusé ; refusée s'il est signé, accepté ou sans description", () => {
    for (const status of ["BROUILLON", "ENVOYE", "REFUSE"]) expect(presentationSurPlacePermise({ ...av, status }, { sansFrais: false })).toBeNull();
    expect(presentationSurPlacePermise({ ...av, status: "ACCEPTE", signedAt: new Date() }, { sansFrais: false })).toMatch(/déjà signé/);
    expect(presentationSurPlacePermise({ ...av, status: "ACCEPTE" }, { sansFrais: false })).toMatch(/déjà accepté/);
    expect(presentationSurPlacePermise({ ...av, description: " " }, { sansFrais: false })).toMatch(/Décris/);
  });
  it("un avenant à 0 $ (imprévu pas encore chiffré) ne se signe que si l'on confirme « sans frais »", () => {
    expect(presentationSurPlacePermise({ ...av, montant: 0 }, { sansFrais: false })).toMatch(/Chiffre l'avenant/);
    expect(presentationSurPlacePermise({ ...av, montant: 0 }, { sansFrais: true })).toBeNull();
    expect(presentationSurPlacePermise({ ...av, montant: -5 }, { sansFrais: true })).toMatch(/invalide/);
    expect(presentationSurPlacePermise({ ...av, montant: NaN }, { sansFrais: true })).toMatch(/invalide/);
  });
  const SRC = path.resolve(__dirname, "../..");
  const lib = readFileSync(path.join(SRC, "lib/projects/avenant-client.ts"), "utf8");
  const presenter = lib.slice(lib.indexOf("export async function presenterAvenantSurPlace"), lib.indexOf("export async function avenantPourSignatureSurPlace"));
  const page = readFileSync(path.join(SRC, "app/(app)/m/avenant/[id]/page.tsx"), "utf8");
  const actions = readFileSync(path.join(SRC, "app/(app)/projets/terrain-actions.ts"), "utf8");
  it("présenter sur place n'envoie RIEN au client et ne reprend jamais un avenant signé", () => {
    expect(presenter).not.toMatch(/sendEmail|gmail|sms|texter|envoyerSms/i);
    expect(presenter).toMatch(/where: \{ id: a\.id, signedAt: null, status: \{ not: "ACCEPTE" \} \}/);
  });
  it("action et écran réservés aux rôles des finances (le terrain ne voit pas les montants), projet visible exigé", () => {
    expect(actions).toMatch(/nom: "terrain-projet\.avenantPresenterSurPlace", roles: "finance"/);
    expect(page).toMatch(/!canEditFinance\(user\.role\)\) notFound\(\)/);
    expect(page).toMatch(/filtreProjetsVisibles\(user\)/);
    // Même route publique que la page de suivi (jeton du projet, réservation atomique) : aucune signature réécrite.
    expect(page).toMatch(/\/api\/public\/suivi\/.*signProjectToken\(av\.projectId\)/);
  });
});
