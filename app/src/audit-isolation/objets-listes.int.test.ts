/**
 * Audit « 2e organisation » — OBJETS / LISTES : tout ce qui énumère ou agrège, exécuté comme le propriétaire (ADMIN) de B :
 * recherche globale (⌘K), autocomplétions, compteurs, tableau de bord (Ma journée, bilan du funnel), notifications,
 * Rendement, rapports et états financiers (lib/accounting/reports), tableau de bord comptable, listes et exports Excel.
 * Méthode : chaque objet semé porte le MARQUEUR de son organisation, et A / Exemple ont une facture ENVOYÉE et une écriture
 * COMPTABILISÉE à MONTANT UNIQUE → le résultat sérialisé (JSON, ou feuille Excel relue en CSV) ne doit contenir ni le
 * marqueur, ni un id, ni un courriel, ni le montant témoin de A ou de Exemple.
 *   [ISO-OBJ-LISTE-nn] … : aucune ligne de A ni de Exemple.
 * Base JETABLE : RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { preparerBanc, type Banc } from "./banc";
import { appelerAction, appelerRoute, enTantQue } from "./aides";
import { cible, fuites, preparerObjets, texteDe } from "./objets-aides";

const banc = preparerBanc();
preparerObjets(banc);

/** Ce que B obtient : texte complet (JSON ou feuille Excel en CSV) ; `echec` = l'appel n'a rien rendu d'exploitable. */
interface Lu {
  texte: string;
  echec?: string;
}

const commeB = async <T>(fn: () => Promise<T>): Promise<Lu> => {
  const b = banc();
  try {
    return { texte: texteDe(await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, fn)) };
  } catch (e) {
    return { texte: String((e as Error)?.message ?? e), echec: `exception : ${(e as Error)?.message ?? e}` };
  }
};

const actionB = async (charger: () => Promise<unknown>, nom: string, ...args: unknown[]): Promise<Lu> => {
  const b = banc();
  const mod = (await charger()) as Record<string, (...a: unknown[]) => Promise<unknown>>;
  if (typeof mod[nom] !== "function") return { texte: "", echec: `export « ${nom} » absent` };
  const r = await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, mod[nom], ...args);
  if (!r.ok) return { texte: r.message, echec: `exception : ${r.message}` };
  const v = r.valeur as { ok?: boolean; error?: string } | null;
  return { texte: texteDe(r.valeur), echec: v && typeof v === "object" && v.ok === false ? `refus : ${v.error}` : undefined };
};

/** Route GET de B ; un classeur Excel est relu (toutes les feuilles en CSV). */
const routeB = async (chemin: string): Promise<Lu> => {
  const b = banc();
  const r = await appelerRoute("GET", chemin, { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id });
  if (r.erreur) return { texte: r.erreur.message, echec: `exception : ${r.erreur.message}` };
  const type = r.entetes.get("content-type") ?? "";
  let texte = r.texte;
  if (/spreadsheet|excel|octet-stream/.test(type) || r.octets.subarray(0, 2).toString() === "PK") {
    try {
      const wb = XLSX.read(r.octets, { type: "buffer" });
      texte = wb.SheetNames.map((n) => XLSX.utils.sheet_to_csv(wb.Sheets[n])).join("\n");
    } catch {
      /* pas un classeur : texte brut */
    }
  }
  return { texte, echec: r.status >= 400 ? `HTTP ${r.status} : ${r.texte.slice(0, 200)}` : undefined };
};

const reports = () => import("@/lib/accounting/reports");
const ADMIN = (b: Banc) => ({ id: b.B.utilisateurs.proprietaire.id, role: "ADMIN" as const });

interface CasListe {
  n: string;
  titre: string;
  lire: (b: Banc) => Promise<Lu>;
  /** Le résultat doit aussi contenir une donnée de B (preuve que la liste fonctionne). */
  voitB?: boolean;
}

const RECHERCHES = (b: Banc): [string, string][] => [
  ["le marqueur de A", b.A.marqueur],
  ["le marqueur de Exemple", b.rose.marqueur],
  ["le préfixe commun « ZZ-TEST »", "ZZ-TEST"],
  ["le numéro de soumission de A", b.A.donnees.quoteNumero],
  ["le numéro de projet de Exemple", b.rose.donnees.projectNumero],
  ["le courriel du client de A", `client-alpha-${b.suffixe}@test.local`],
];

const CAS: CasListe[] = [
  ...[0, 1, 2, 3, 4, 5].map((i): CasListe => ({
    n: String(1 + i).padStart(2, "0"),
    // Témoin positif (tri 2026-12-19) : « ZZ-TEST » est aussi le début du marqueur de B → B doit se trouver lui-même.
    voitB: i === 2,
    titre: `recherche globale ⌘K (chercherPartout) sur ${["le marqueur de A", "le marqueur de Exemple", "le préfixe commun « ZZ-TEST »", "le numéro de soumission de A", "le numéro de projet de Exemple", "le courriel du client de A"][i]}`,
    lire: async (b) => {
      const { chercherPartout } = await import("@/lib/recherche/globale");
      return commeB(() => chercherPartout(ADMIN(b), RECHERCHES(b)[i][1]));
    },
  })),
  { n: "07", titre: "recherche globale ⌘K de B sur son propre marqueur (contrôle : B se trouve lui-même)", voitB: true, lire: async (b) => { const { chercherPartout } = await import("@/lib/recherche/globale"); return commeB(() => chercherPartout(ADMIN(b), b.B.marqueur)); } },
  { n: "08", titre: "action rechercheGlobale (⌘K) sur « ZZ-TEST »", voitB: true, lire: (b) => actionB(() => import("@/lib/actions/recherche"), "rechercheGlobale", "ZZ-TEST") },
  { n: "09", titre: "route GET /api/search?q=ZZ-TEST", voitB: true, lire: () => routeB("/api/search?q=ZZ-TEST") },
  { n: "10", titre: "autocomplétion des leads pour un RDV (chercherLeadsRdv « ZZ-TEST »)", lire: (b) => actionB(() => import("@/app/(app)/planification/agenda-actions"), "chercherLeadsRdv", "ZZ-TEST") },
  { n: "11", titre: "autocomplétion des destinations de classement (chercherDestinations « ZZ »)", voitB: true, lire: async () => { const { chercherDestinations } = await import("@/app/(app)/documents/actions"); return commeB(() => chercherDestinations("ZZ")); } },
  { n: "12", titre: "liste des leads pour une soumission (getLeadsForSoumission)", lire: async () => { const { getLeadsForSoumission } = await import("@/app/(app)/devis/ia/actions"); return commeB(() => getLeadsForSoumission()); } },
  { n: "13", titre: "options comptables (clients, fournisseurs, comptes : getAccountingOptions)", voitB: true, lire: async () => { const { getAccountingOptions } = await import("@/app/(app)/comptabilite/actions"); return commeB(() => getAccountingOptions()); } },
  { n: "14", titre: "options du scanner de reçus (getScanOptions)", lire: async () => { const { getScanOptions } = await import("@/app/(app)/scanner/actions"); return commeB(() => getScanOptions()); } },
  { n: "15", titre: "tableau de bord (getDashboardData complet)", lire: async (b) => { const { getDashboardData } = await import("@/server/dashboard"); return commeB(() => getDashboardData(b.B.utilisateurs.proprietaire.id, "ADMIN")); } },
  { n: "16", titre: "tableau de bord léger (getDashboardData leger)", lire: async (b) => { const { getDashboardData } = await import("@/server/dashboard"); return commeB(() => getDashboardData(b.B.utilisateurs.proprietaire.id, "ADMIN", { leger: true })); } },
  { n: "17", titre: "« Ma journée », vue de toute l'équipe (maJournee)", lire: async (b) => { const { maJournee } = await import("@/lib/tableau-bord/journee"); return commeB(() => maJournee({ userId: b.B.utilisateurs.proprietaire.id, role: "ADMIN", vue: "tout", actions: [], finance: true })); } },
  { n: "18", titre: "bilan du funnel, vue de toute l'équipe, 180 jours (getBilanFunnel)", lire: async (b) => { const { getBilanFunnel } = await import("@/lib/tableau-bord/bilan"); return commeB(() => getBilanFunnel({ userId: b.B.utilisateurs.proprietaire.id, vue: "tout", jours: 180, montants: true, finance: true })); } },
  { n: "19", titre: "notifications de la cloche (lireNotifications)", lire: () => actionB(() => import("@/app/(app)/notifications/actions"), "lireNotifications") },
  { n: "20", titre: "compteurs du menu (GET /api/pastilles)", lire: () => routeB("/api/pastilles") },
  { n: "21", titre: "notifications (GET /api/notifications)", lire: () => routeB("/api/notifications") },
  { n: "22", titre: "chat : état et canaux (GET /api/chat/etat)", lire: () => routeB("/api/chat/etat") },
  { n: "23", titre: "chat : canaux à parcourir (GET /api/chat/parcourir)", lire: () => routeB("/api/chat/parcourir") },
  { n: "24", titre: "Rendement de la semaine avec argent (lireSemaine)", lire: async (b) => { const { lireSemaine } = await import("@/lib/rendement/semaine"); return commeB(() => lireSemaine(b.B.id, { avecArgent: true })); } },
  { n: "25", titre: "balance de vérification", lire: async () => { const R = await reports(); return commeB(() => R.balanceVerification(prisma as never)); } },
  { n: "26", titre: "état des résultats", lire: async () => { const R = await reports(); return commeB(() => R.etatResultats(prisma as never)); } },
  { n: "27", titre: "bilan", lire: async () => { const R = await reports(); return commeB(() => R.bilan(prisma as never)); } },
  { n: "28", titre: "sommaire des taxes", lire: async () => { const R = await reports(); return commeB(() => R.sommaireTaxes(prisma as never)); } },
  { n: "29", titre: "rentabilité des projets", lire: async () => { const R = await reports(); return commeB(() => R.rentabiliteProjets(prisma as never)); } },
  { n: "30", titre: "rentabilité du projet de A demandée par son id", lire: async (b) => { const R = await reports(); return commeB(() => R.rentabiliteProjets(prisma as never, { projectId: b.A.donnees.projectId })); } },
  { n: "31", titre: "âge des comptes clients", lire: async () => { const R = await reports(); return commeB(() => R.ageClients(prisma as never)); } },
  { n: "32", titre: "âge des comptes fournisseurs", lire: async () => { const R = await reports(); return commeB(() => R.ageFournisseurs(prisma as never)); } },
  { n: "33", titre: "flux de trésorerie", lire: async () => { const R = await reports(); return commeB(() => R.fluxTresorerie(prisma as never)); } },
  { n: "34", titre: "grand livre du compte 5000 de A demandé par son id", lire: async (b) => { const R = await reports(); return commeB(() => R.grandLivre(prisma as never, b.A.donnees.compteDepenseId)); } },
  { n: "35", titre: "grand livre du compte bancaire de Exemple demandé par son id", lire: async (b) => { const R = await reports(); return commeB(() => R.grandLivre(prisma as never, b.rose.donnees.compteBanqueId)); } },
  { n: "36", titre: "tableau de bord comptable (donneesTableauBord, banque visible)", lire: async () => { const { donneesTableauBord } = await import("@/lib/accounting/tableau-bord"); const { prismaOrg } = await import("@/lib/organisation/db"); return commeB(async () => donneesTableauBord((await prismaOrg()).db as never, { banque: true })); } },
  ...["factures", "factures-fournisseurs", "depenses", "paiements-recus", "paiements-emis", "clients", "fournisseurs", "journal", "plan-comptable"].map((l, i): CasListe => ({
    n: String(37 + i).padStart(2, "0"),
    titre: `export Excel de la liste comptable « ${l} » (GET /api/export/compta/${l})`,
    // Témoin positif : les listes « clients » et « fournisseurs » de B contiennent ses fiches marquées.
    voitB: l === "clients" || l === "fournisseurs",
    lire: () => routeB(`/api/export/compta/${l}`),
  })),
  ...["resultats", "bilan", "depenses-categorie", "ventes-client", "depenses-fournisseur", "grand-livre"].map((r, i): CasListe => ({
    n: String(46 + i).padStart(2, "0"),
    titre: `export Excel du rapport « ${r} » (GET /api/export/rapport/${r})`,
    lire: () => routeB(`/api/export/rapport/${r}?periode=annee`),
  })),
  { n: "52", titre: "export du pointage (GET /api/export/pointage)", lire: () => routeB("/api/export/pointage") },
  { n: "53", titre: "export Excel du grand livre visant le compte de A (GET /api/export/rapport/grand-livre?compte=<id de A>)", lire: (b) => routeB(`/api/export/rapport/grand-livre?compte=${b.A.donnees.compteDepenseId}&accountId=${b.A.donnees.compteDepenseId}`) },
];

describe("objets : listes, recherche, tableau de bord, rapports et exports de B", () => {
  it.each(CAS.map((c) => [`[ISO-OBJ-LISTE-${c.n}] ${c.titre} : aucune ligne de A ni de Exemple`, c] as const))("%s", async (_t, c) => {
    const b = banc();
    cible(b.B); // objets supplémentaires semés
    const r = await c.lire(b);
    expect(fuites(b, r.texte), `données de A / Exemple vues par B${r.echec ? ` (${r.echec})` : ""}`).toEqual([]);
    expect(r.echec, "l'appel n'a rien rendu d'exploitable : la preuve d'absence ne vaut rien").toBeUndefined();
    if (c.voitB) expect(r.texte, "contrôle : la liste devrait montrer les données de B").toContain(b.B.marqueur);
  });
});
