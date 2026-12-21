/**
 * Audit « 2e organisation » — L5-08 (vague 22) : TABLETTE DE POINTAGE appairée, entrée SANS session.
 * Le jeton d'une tablette de A ne donne que les prénoms des employés à NIP de A et le pointage d'un employé de A :
 * un employé de B (même avec son vrai NIP) est introuvable, rien n'est écrit chez B ; B ne voit ni ne révoque l'appareil
 * de A ; seul le haché du jeton est en base ; un appareil révoqué ne pointe plus.
 * Base JETABLE seulement : RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { empreinte } from "@/lib/kiosque/pur";
import { creerAppareilKiosque, listerAppareilsKiosque, revoquerAppareilKiosque } from "@/app/(app)/equipe/kiosques/actions";
import { preparerBanc } from "./banc";
import { appelerAction, appelerRoute } from "./aides";

const banc = preparerBanc();

const NIP = "2468";
const x = { empA: "", empB: "", appareilA: "", jeton: "" };
// Même origine que la tablette (anti-CSRF des POST : Origin = hôte du CRM) ; IP propre au fichier (limite par IP).
const BASE = new URL(process.env.AUTH_URL ?? "https://crm.example.com");
const ip = {
  "cf-connecting-ip": `10.22.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
  origin: BASE.origin,
  "x-forwarded-host": BASE.host,
  "user-agent": "Tablette-test",
};
const temoin = () => ({ ...ip, cookie: `bm_kiosque=${x.jeton}` });
const idClient = () => crypto.randomUUID();

beforeAll(async () => {
  const b = banc();
  const pinHash = await bcrypt.hash(NIP, 4);
  x.empA = (await prismaPourOrg(prisma, b.A.id).resource.create({ data: { organizationId: b.A.id, nom: `Julie ${b.A.marqueur}`, type: "EMPLOYE", actif: true, pinHash }, select: { id: true } })).id;
  x.empB = (await prismaPourOrg(prisma, b.B.id).resource.create({ data: { organizationId: b.B.id, nom: `Bruno ${b.B.marqueur}`, type: "EMPLOYE", actif: true, pinHash }, select: { id: true } })).id;
});

afterAll(async () => {
  const b = banc();
  for (const org of [b.A.id, b.B.id]) {
    const db = prismaPourOrg(prisma, org);
    await db.timeClockEntry.deleteMany({ where: { resourceId: { in: [x.empA, x.empB] } } }).catch(() => undefined);
    await db.resource.deleteMany({ where: { id: { in: [x.empA, x.empB] } } }).catch(() => undefined);
    await db.appareilKiosque.deleteMany({}).catch(() => undefined);
  }
});

describe("tablette de pointage (L5-08)", () => {
  it("l'ADMIN de A appaire une tablette : seul le haché du jeton est en base", async () => {
    const b = banc();
    const r = await appelerAction(b.A.utilisateurs.proprietaire, b.A.id, creerAppareilKiosque, "Tablette A");
    expect(r.ok && r.valeur.ok).toBe(true);
    if (!r.ok || !r.valeur.ok) return;
    x.appareilA = r.valeur.id;
    const rep = await appelerRoute("POST", "/api/kiosque/appairer", { corps: { code: r.valeur.code }, entetes: ip });
    expect(rep.status).toBe(200);
    x.jeton = /bm_kiosque=([^;]+)/.exec(rep.entetes.get("set-cookie") ?? "")?.[1] ?? "";
    expect(x.jeton).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const ligne = await prismaPourOrg(prisma, b.A.id).appareilKiosque.findFirst({ where: { id: x.appareilA } });
    expect(ligne?.jetonHash).toBe(empreinte(x.jeton));
    expect(JSON.stringify(ligne)).not.toContain(x.jeton);
    expect(ligne?.codeHash).toBeNull();
    expect(ligne?.appaireIp).toBe(ip["cf-connecting-ip"]);
    expect(ligne?.appaireAgent).toBe("Tablette-test");
    // Anti-CSRF : un autre site ne peut pas appairer (403 avant tout).
    expect((await appelerRoute("POST", "/api/kiosque/appairer", { corps: { code: r.valeur.code }, entetes: { ...ip, origin: "https://pirate.exemple.com" } })).status).toBe(403);
    // Usage unique : le même code ne sert pas deux fois.
    expect((await appelerRoute("POST", "/api/kiosque/appairer", { corps: { code: r.valeur.code }, entetes: ip })).status).toBe(404);
  });

  it("prénoms des employés de A seulement, rien de B", async () => {
    const rep = await appelerRoute("GET", "/api/kiosque/employes", { entetes: temoin() });
    expect(rep.status).toBe(200);
    const ids = ((rep.json as { employes: { id: string; prenom: string }[] }).employes ?? []).map((e) => e.id);
    expect(ids).toContain(x.empA);
    expect(ids).not.toContain(x.empB);
    expect(rep.texte).not.toContain(banc().A.marqueur); // prénom seulement, jamais le nom complet
  });

  it("employé de B avec son vrai NIP : introuvable, rien écrit chez B", async () => {
    const b = banc();
    const rep = await appelerRoute("POST", "/api/kiosque/pointage", { corps: { resourceId: x.empB, nip: NIP, type: "ENTREE", idClient: idClient() }, entetes: temoin() });
    expect(rep.status).toBe(200);
    expect(rep.json).toEqual({ ok: false, error: "Employé invalide" });
    expect(await prismaPourOrg(prisma, b.B.id).timeClockEntry.count({ where: { resourceId: x.empB } })).toBe(0);
  });

  it("employé de A : entrée KIOSK chez A, appareil noté ; un réessai (même idClient) ne crée rien de plus", async () => {
    const b = banc();
    const corps = { resourceId: x.empA, nip: NIP, type: "ENTREE", idClient: idClient() };
    const r1 = await appelerRoute("POST", "/api/kiosque/pointage", { corps, entetes: temoin() });
    expect((r1.json as { ok: boolean }).ok).toBe(true);
    const r2 = await appelerRoute("POST", "/api/kiosque/pointage", { corps, entetes: temoin() });
    expect(r2.json).toMatchObject({ ok: true, deja: true });
    const entrees = await prismaPourOrg(prisma, b.A.id).timeClockEntry.findMany({ where: { resourceId: x.empA } });
    expect(entrees).toHaveLength(1);
    expect(entrees[0]).toMatchObject({ method: "KIOSK", appareilKiosqueId: x.appareilA, clockOut: null });
  });

  it("B ne voit ni ne révoque l'appareil de A", async () => {
    const b = banc();
    const l = await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, listerAppareilsKiosque);
    expect(JSON.stringify(l.ok ? l.valeur : null)).not.toContain(x.appareilA);
    const r = await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, revoquerAppareilKiosque, x.appareilA);
    expect(r.ok && r.valeur.ok).toBe(false);
    expect((await appelerRoute("GET", "/api/kiosque/employes", { entetes: temoin() })).status).toBe(200);
  });

  it("révoqué par A : 401 « révoqué », plus aucun pointage", async () => {
    const b = banc();
    const r = await appelerAction(b.A.utilisateurs.proprietaire, b.A.id, revoquerAppareilKiosque, x.appareilA);
    expect(r.ok && r.valeur.ok).toBe(true);
    const rep = await appelerRoute("POST", "/api/kiosque/pointage", { corps: { resourceId: x.empA, nip: NIP, type: "SORTIE", idClient: idClient() }, entetes: temoin() });
    expect(rep.status).toBe(401);
    expect((rep.json as { raison: string }).raison).toBe("revoque");
    const ouverte = await prismaPourOrg(prisma, b.A.id).timeClockEntry.findFirst({ where: { resourceId: x.empA } });
    expect(ouverte?.clockOut).toBeNull();
  });
});
