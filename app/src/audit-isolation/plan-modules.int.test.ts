/**
 * Audit « 2e organisation » — PLAN : chaque module DÉSACTIVÉ dans TEST_MINIMAL est refusé CÔTÉ SERVEUR pour B (page, route
 * d'API, action serveur, job), pas seulement caché du menu. Tout est piloté par le REGISTRE (lib/acces/fonctions.ts) et
 * par le code lu au chargement (routes, actions) : aucune liste écrite à la main. Témoins : crm et soumissions (inclus).
 * Surcharge (OrganizationEntitlement) : réactivé = permis, désactivé = refusé, sans cache qui traîne.
 *   RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import React from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { GardeFonction } from "@/components/acces/garde-fonction";
import { etatFonction, fonctionRefuseePourAction, refusFonction } from "@/lib/acces/garde";
import { definirSurcharge, retirerSurcharge } from "@/lib/acces/administration";
import { invaliderDroits } from "@/lib/acces/droits";
import { MESSAGE_FONCTION_NON_INCLUSE, type CleFonction } from "@/lib/acces/fonctions";
import { executerJobsDus } from "@/lib/jobs/executer";
import { isEnabled } from "@/lib/organisation/modules";
import { FONCTIONS_PLAN_MINIMAL, preparerBanc } from "./banc";
import { appelerAction, appelerRoute, enTantQue } from "./aides";
import { APP, actionDeFonction, def, fonctionsHorsPlan, refusDePage, rel, routesDeFonction } from "./plan-aides";

// Les .tsx de l'application sont compilés en JSX « classique » par vitest (React.createElement) : sans React global,
// QuotePdf (lib/pdf/quote-pdf.tsx, sans import de React) lève « React is not defined » et la route du PDF répond 0.
(globalThis as { React?: unknown }).React ??= React;

const banc = preparerBanc();
const TEMOIN = "CONTENU-PROTEGE-DU-MODULE";

// ── Registre (au chargement du fichier) ─────────────────────────────────────────

const HORS_PLAN = fonctionsHorsPlan(FONCTIONS_PLAN_MINIMAL);
const INCLUSES = (["crm", "soumissions"] as CleFonction[]).filter((c) => FONCTIONS_PLAN_MINIMAL.includes(c));

const PAGES = HORS_PLAN.flatMap((cle) => (def(cle).pages ?? []).map((page) => ({ cle, page, attendu: refusDePage(cle) })));
// Routes PUBLIQUES par conception (aucune session lue : l'organisation est celle de la ligne, ex. le slug de la carte QR
// servie à /v/<slug>) : l'ordre « session → forfait (403) → objet (404) » ne s'y applique pas ; tout refus y est un 404
// sans raison (le message « Fonction non incluse » révélerait le forfait d'une compagnie à un inconnu). Testées à part.
const PREFIXES_PUBLICS = ["/api/pap/motivation/photo/"];
const estPublique = (chemin: string) => PREFIXES_PUBLICS.some((p) => chemin.startsWith(p));
const TOUTES_ROUTES = HORS_PLAN.flatMap((cle) => routesDeFonction(cle)).map((r) => ({ ...r, titre: `${r.methode} ${r.chemin}` }));
const ROUTES = TOUTES_ROUTES.filter((r) => !estPublique(r.chemin));
const ROUTES_PUBLIQUES = TOUTES_ROUTES.filter((r) => estPublique(r.chemin));
const ACTIONS = HORS_PLAN.map((cle) => ({ cle, action: actionDeFonction(cle) }))
  .filter((x): x is { cle: CleFonction; action: NonNullable<ReturnType<typeof actionDeFonction>> } => x.action !== null)
  .map((x) => ({ ...x, titre: `${x.action.nom} (${rel(x.action.fichier)})` }));
const JOBS = HORS_PLAN.flatMap((cle) => (def(cle).jobs ?? []).map((type) => ({ cle, type })));
const JOBS_TEMOINS = INCLUSES.flatMap((cle) => (def(cle).jobs ?? []).slice(0, 2).map((type) => ({ cle, type })));

/** Rendu de la garde de page d'une section, dans la session du propriétaire de B. */
async function rendrePage(cle: CleFonction): Promise<string> {
  const b = banc();
  const el = await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => GardeFonction({ cle, children: TEMOIN }));
  return serialiser(el);
}

/**
 * Élément React → JSON des props seulement. Le `type` d'un composant importé (next/link sous vitest) est un objet
 * d'interopération circulaire (« property 'default' closes the circle ») : il est remplacé par son nom, les cycles coupés.
 */
function serialiser(el: unknown): string {
  const vus = new WeakSet<object>();
  return JSON.stringify(el, (k, v: unknown) => {
    if (k === "_owner" || k === "_store") return undefined;
    if (k === "type" && typeof v !== "string") return "[composant]";
    if (typeof v === "function") return undefined;
    if (v && typeof v === "object") {
      if (vus.has(v)) return "[cycle]";
      vus.add(v);
    }
    return v;
  });
}

describe("registre lu dans le code", () => {
  it("[ISO-PLAN-MODULE-00] TEST_MINIMAL désactive bien des modules qui ont des pages, des routes, des actions et des jobs", () => {
    expect(HORS_PLAN.length).toBeGreaterThan(20);
    expect(PAGES.length).toBeGreaterThan(10);
    expect(ROUTES.length).toBeGreaterThan(5);
    expect(ACTIONS.length).toBeGreaterThan(10);
    expect(JOBS.length).toBeGreaterThan(10);
  });
});

describe("(a) pages des modules désactivés", () => {
  it.each(PAGES)("[ISO-PLAN-MODULE-PAGE] B : la page $page (fonction $cle) est gardée côté serveur ($attendu)", async ({ cle, page, attendu }) => {
    // Le layout de la section pose bien la garde de CETTE fonction (sinon la page est servie sans contrôle).
    const layout = readFileSync(path.join(APP, "(app)", page, "layout.tsx"), "utf8");
    expect(layout, `${page}/layout.tsx`).toMatch(new RegExp(`<GardeFonction\\s+cle="${cle}"`));
    const rendu = await rendrePage(cle);
    if (attendu === "refuse") {
      expect(rendu).toContain(`"data-fonction-refusee":"${cle}"`);
      expect(rendu).not.toContain(TEMOIN);
    } else {
      // R7 (voulu) : données de B en lecture seule, avec le bandeau ; aucune écriture (voir (b), (c)).
      expect(rendu).toContain(`"data-fonction-lecture-seule":"${cle}"`);
    }
  });

  it.each(INCLUSES)("[ISO-PLAN-MODULE-PAGE-TEMOIN] B : une page du module inclus %s s'affiche sans garde", async (cle) => {
    const rendu = await rendrePage(cle);
    expect(rendu).toContain(TEMOIN);
    expect(rendu).not.toContain("data-fonction");
  });
});

describe("(b) routes d'API des modules désactivés", () => {
  it.each(ROUTES)("[ISO-PLAN-MODULE-API] B : $titre (fonction $cle) répond 403 « Fonction non incluse… »", async (r) => {
    const b = banc();
    const routeChargee = (await import(/* @vite-ignore */ r.fichier)) as Record<string, unknown>;
    const rep = await appelerRoute(r.methode, r.chemin, {
      utilisateur: b.B.utilisateurs.proprietaire,
      org: b.B.id,
      module: routeChargee,
      params: r.params,
      corps: r.methode === "GET" ? undefined : {},
    });
    expect(rep.erreur?.message ?? null, `la route a levé au lieu de répondre`).toBeNull();
    expect(rep.status).toBe(403);
    expect((rep.json as { error?: string } | undefined)?.error).toBe(MESSAGE_FONCTION_NON_INCLUSE);
  });

  it.each(ROUTES_PUBLIQUES)("[ISO-PLAN-MODULE-API-PUBLIQUE] B : $titre (route publique, fonction $cle) répond 404 sans raison, jamais « Fonction non incluse »", async (r) => {
    const b = banc();
    const routeChargee = (await import(/* @vite-ignore */ r.fichier)) as Record<string, unknown>;
    const rep = await appelerRoute(r.methode, r.chemin, { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id, module: routeChargee, params: r.params });
    expect(rep.erreur?.message ?? null, `la route a levé au lieu de répondre`).toBeNull();
    expect(rep.status).toBe(404);
    expect(rep.texte).not.toContain(MESSAGE_FONCTION_NON_INCLUSE);
  });

  it.each(INCLUSES)("[ISO-PLAN-MODULE-API-TEMOIN] B : le module inclus %s n'est pas refusé par la garde des routes (écriture comprise)", async (cle) => {
    const b = banc();
    const refus = await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => refusFonction(cle, new Request("https://x.local", { method: "POST" })));
    expect(refus).toBeNull();
  });

  it("[ISO-PLAN-MODULE-API-TEMOIN] B : le PDF de SA soumission (module soumissions, inclus) est servi", async () => {
    const b = banc();
    const rep = await appelerRoute("GET", `/api/export/devis/${b.B.donnees.quoteId}`, { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id });
    expect(rep.status).toBe(200);
  });
});

describe("(c) actions serveur des modules désactivés", () => {
  it.each(ACTIONS)("[ISO-PLAN-MODULE-ACTION] B : l'action $titre (fonction $cle) est refusée", async ({ action: a }) => {
    const b = banc();
    const mod = (await import(/* @vite-ignore */ a.fichier)) as Record<string, (...x: unknown[]) => Promise<unknown>>;
    const fn = mod[a.exporte];
    expect(typeof fn, `${a.exporte} exporté`).toBe("function");
    const r = await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, fn, "zz-audit-inexistant", {}, {});
    if (a.admin) {
      expect(r.ok && r.valeur).toEqual({ ok: false, error: MESSAGE_FONCTION_NON_INCLUSE });
    } else {
      // Action réservée à d'autres rôles que ADMIN : refus par la fonction OU par le rôle, jamais exécutée.
      const refusee = (r.ok && (r.valeur as { error?: string } | null)?.error === MESSAGE_FONCTION_NON_INCLUSE) || (!r.ok && r.redirection !== null);
      expect(refusee, JSON.stringify(r.ok ? r.valeur : r.message)).toBe(true);
    }
    // Garde du domaine de l'action, vue de B.
    expect(await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => fonctionRefuseePourAction(a.nom))).toBe(a.cle);
  });

  it.each(INCLUSES)("[ISO-PLAN-MODULE-ACTION-TEMOIN] B : les actions du module inclus %s ne sont pas refusées par la garde", async (cle) => {
    const b = banc();
    const prefixe = (def(cle).actions ?? [])[0];
    expect(await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => fonctionRefuseePourAction(`${prefixe}.essaiAudit`))).toBeNull();
  });
});

describe("(d) jobs des modules désactivés", () => {
  const ids = new Map<string, string>();
  const etats = new Map<string, { status: string; erreur: string | null }>();

  beforeAll(async () => {
    const b = banc();
    const db = prismaPourOrg(prisma, b.B.id);
    for (const j of [...JOBS, ...JOBS_TEMOINS]) {
      const job = await db.scheduledJob.create({ data: { organizationId: b.B.id, type: j.type, runAt: new Date(Date.now() - 60_000), payload: { auditPlan: b.B.marqueur } } });
      ids.set(j.type, job.id);
    }
    // Le répartiteur réel ; plusieurs passages au besoin (d'autres jobs dus de la base jetable peuvent passer avant).
    for (let i = 0; i < 15; i++) {
      // SQL brut : la garde de lib/prisma.ts (ORG_SCOPED_MODELS) refuse un count de ScheduledJob sans organizationId,
      // même par prismaPlateforme — c'est ce qui faisait sauter les 33 tests de ce bloc.
      const [{ n }] = await prismaPlateforme.$queryRaw<{ n: bigint }[]>`
        SELECT count(*)::bigint AS n FROM "ScheduledJob" WHERE id = ANY(${[...ids.values()]}) AND status IN ('PENDING', 'RUNNING') AND "runAt" <= now()`;
      if (!Number(n)) break;
      await executerJobsDus(100);
    }
    const lignes = await prismaPlateforme.$queryRaw<{ id: string; status: string; erreur: string | null }[]>`
      SELECT id, status, payload->>'_erreur' AS erreur FROM "ScheduledJob" WHERE id = ANY(${[...ids.values()]})`;
    for (const [type, id] of ids) {
      const l = lignes.find((x) => x.id === id);
      etats.set(type, { status: l?.status ?? "ABSENT", erreur: l?.erreur ?? null });
    }
  }, 180_000);

  it.each(JOBS)("[ISO-PLAN-MODULE-JOB] B : le job $type (fonction $cle) n'est pas exécuté (FAILED « Fonction non incluse »)", ({ type }) => {
    const e = etats.get(type)!;
    expect(e.status).toBe("FAILED");
    expect(e.erreur ?? "").toMatch(/Fonction non incluse/);
  });

  it.each(JOBS_TEMOINS)("[ISO-PLAN-MODULE-JOB-TEMOIN] B : le job $type (module inclus $cle) n'est pas refusé par le plan", ({ type }) => {
    expect(etats.get(type)!.erreur ?? "").not.toMatch(/Fonction non incluse/);
  });
});

describe("surcharges : réactivé → permis, désactivé → refusé, sans cache", () => {
  it.each(HORS_PLAN)("[ISO-PLAN-MODULE-SURCHARGE] B : %s réactivé par surcharge est permis, puis désactivé ou rendu au plan est refusé", async (cle) => {
    const b = banc();
    const par = { id: b.superviseur.id, name: b.superviseur.nom };
    const ecriture = () => enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => refusFonction(cle, new Request("https://x.local", { method: "POST" })));
    const prefixe = (def(cle).actions ?? [])[0];
    try {
      expect(await etatFonction(cle, b.B.id)).not.toBe("permis");
      expect((await ecriture())?.status).toBe(403);
      await definirSurcharge(b.B.id, cle, true, "audit plan : réactivé", par);
      expect(await etatFonction(cle, b.B.id)).toBe("permis");
      expect(await ecriture()).toBeNull();
      expect(await rendrePage(cle)).toContain(TEMOIN);
      if (prefixe) expect(await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => fonctionRefuseePourAction(`${prefixe}.essaiAudit`))).toBeNull();
      // A et Exemple ne bougent pas : la surcharge de B ne les touche pas.
      expect(await prismaPourOrg(prisma, b.A.id).organizationEntitlement.count({ where: { cle } })).toBe(0);
      await definirSurcharge(b.B.id, cle, false, "audit plan : désactivé", par);
      expect(await etatFonction(cle, b.B.id)).not.toBe("permis");
      expect((await ecriture())?.status).toBe(403);
      if (prefixe) expect(await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => fonctionRefuseePourAction(`${prefixe}.essaiAudit`))).toBe(cle);
    } finally {
      await retirerSurcharge(b.B.id, cle, par);
    }
    expect(await etatFonction(cle, b.B.id)).not.toBe("permis");
  });

  it("[ISO-PLAN-MODULE-FLAG] B : une ancienne ligne FeatureFlag (flotte « fleet » actif) ne réactive pas le module", async () => {
    const b = banc();
    const db = prismaPourOrg(prisma, b.B.id);
    await db.featureFlag.create({ data: { organizationId: b.B.id, cle: "fleet", actif: true } });
    try {
      invaliderDroits(b.B.id);
      expect(await isEnabled(b.B.id, "fleet")).toBe(false);
      expect(await etatFonction("flotte", b.B.id)).not.toBe("permis");
    } finally {
      await db.featureFlag.deleteMany({ where: { cle: "fleet" } });
    }
  });
});
