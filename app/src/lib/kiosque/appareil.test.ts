/**
 * L5-08 — tablette de pointage appairée : jeton et code hachés, usage unique, révocation, limite d'essais (employé et
 * appareil), périmètre (prénoms seulement, employé d'une autre organisation introuvable, travail dans l'organisation
 * de l'appareil).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

// Compteurs EN MÉMOIRE fidèles à lib/securite/limite-base : l'incrément se fait au moment de l'appel (atomique en JS),
// comme INSERT … ON CONFLICT … RETURNING en base. Le décrément passe par prisma.limiteCompteur.updateMany.
const h = vi.hoisted(() => {
  const compteurs = new Map<string, number>();
  const inc = (cle: string) => {
    const c = (compteurs.get(cle) ?? 0) + 1;
    compteurs.set(cle, c);
    return c;
  };
  return { orgs: [] as string[], compteurs, inc, supprimes: [] as unknown[] };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    limiteCompteur: {
      updateMany: async ({ where }: { where: { cle: string } }) => {
        const c = h.compteurs.get(where.cle) ?? 0;
        if (c > 0) h.compteurs.set(where.cle, c - 1);
        return { count: c > 0 ? 1 : 0 };
      },
      findMany: async ({ where }: { where: { cle: { in: string[] } } }) =>
        where.cle.in.filter((c) => h.compteurs.has(c)).map((cle) => ({ cle, compte: h.compteurs.get(cle) })),
      deleteMany: async (a: unknown) => {
        h.supprimes.push(a);
        return { count: 0 };
      },
    },
  },
}));
vi.mock("@/lib/notifications/cloche", () => ({ notifier: vi.fn(async () => 1) }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, ignorerErreur: () => () => undefined }));
vi.mock("@/lib/organisation/ligne", () => ({ orgDeLigne: vi.fn() }));
vi.mock("@/lib/organisation/statut", () => ({ organisationDisponible: vi.fn() }));
vi.mock("@/lib/acces/garde", () => ({ etatFonction: vi.fn() }));
vi.mock("@/lib/securite/limite-base", () => ({
  fenetreFixe: (fenetreMs: number, maintenant = Date.now()) => ({ suffixe: String(Math.floor(maintenant / fenetreMs)), expireAt: new Date(0) }),
  limiteParFenetre: vi.fn(async (cle: string, max: number, fenetreMs: number, maintenant = Date.now()) => {
    const c = h.inc(`${cle}|${Math.floor(maintenant / fenetreMs)}`);
    return { ok: c <= max, compte: c };
  }),
  compterTentative: vi.fn(async (cle: string, max: number) => {
    const c = h.inc(cle);
    return { ok: c <= max, compte: c };
  }),
}));
vi.mock("@/app/api/terrain/pointage/enregistrer", () => ({ enregistrerGeste: vi.fn() }));

const db = {
  appareilKiosque: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn(), create: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
  resource: { findFirst: vi.fn(), findMany: vi.fn() },
  timeClockEntry: { findFirst: vi.fn() },
};
vi.mock("@/lib/organisation/contexte", () => ({
  prismaPourOrg: vi.fn((_p: unknown, org: string) => {
    h.orgs.push(org);
    return db;
  }),
  avecOrganisation: vi.fn((org: string, fn: () => Promise<unknown>) => {
    h.orgs.push(`avec:${org}`);
    return fn();
  }),
}));

import { orgDeLigne } from "@/lib/organisation/ligne";
import { organisationDisponible } from "@/lib/organisation/statut";
import { etatFonction } from "@/lib/acces/garde";
import { notifier } from "@/lib/notifications/cloche";
import { enregistrerGeste } from "@/app/api/terrain/pointage/enregistrer";
import { MESSAGE_DEJA_POINTE } from "@/lib/timeclock/gestes";
import {
  creerAppareil, echangerCode, empreinte, employesDuKiosque, genererCode, genererJetonAppareil, jetonBienForme, jetonDuTemoin,
  debloquerAppareil, listerAppareils, MESSAGE_APPAREIL_BLOQUE, MESSAGE_APPAREIL_BLOQUE_JOUR, MESSAGE_EMPLOYE, MESSAGE_NIP, MESSAGE_TROP_ESSAIS,
  normaliserCode, pointerAuKiosque, prenomsAffiches, revoquerAppareil, validerDemande, verifierAppareil,
} from "./appareil";

const APPAREIL = { id: "app1", nom: "Roulotte", organizationId: "orgA" };
const MAINTENANT = new Date("2026-12-22T13:00:00Z");
const ID_CLIENT = "3f1c2b9a-1111-4222-8333-444455556666";

beforeEach(() => {
  vi.clearAllMocks();
  h.orgs = [];
  vi.mocked(organisationDisponible).mockResolvedValue(true);
  vi.mocked(etatFonction).mockResolvedValue("permis");
  h.compteurs.clear();
  h.supprimes = [];
});

describe("jeton et code : hachage, forme", () => {
  it("jeton de 32 octets base64url ; empreinte SHA-256 qui ne contient pas le jeton", () => {
    const j = genererJetonAppareil();
    expect(jetonBienForme(j)).toBe(true);
    expect(j).not.toBe(genererJetonAppareil());
    expect(empreinte(j)).toMatch(/^[0-9a-f]{64}$/);
    expect(empreinte(j)).not.toContain(j);
  });
  it("code de 8 caractères sans 0/O/1/I/L ; saisie tolérante (minuscules, tiret, espaces)", () => {
    for (let i = 0; i < 50; i++) expect(genererCode()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{8}$/);
    expect(normaliserCode("abcd-efgh")).toBe("ABCDEFGH");
    expect(normaliserCode(" ABCD EFGH ")).toBe("ABCDEFGH");
    for (const x of ["ABCD-EFG0", "ABCDEFG", "ABCDEFGHJ", "abcd-efgI", null, 42]) expect(normaliserCode(x)).toBeNull();
  });
  it("témoin : seul bm_kiosque bien formé est lu", () => {
    const j = genererJetonAppareil();
    expect(jetonDuTemoin(`a=1; bm_kiosque=${j}; b=2`)).toBe(j);
    expect(jetonDuTemoin("bm_kiosque=pas-un-jeton")).toBeNull();
    expect(jetonDuTemoin(null)).toBeNull();
  });
});

describe("création et révocation (bureau)", () => {
  it("garde l'empreinte du code, jamais le code en clair ; expire dans 10 min", async () => {
    db.appareilKiosque.count.mockResolvedValue(0);
    db.appareilKiosque.create.mockResolvedValue({ id: "app1" });
    const r = await creerAppareil(db as never, { organizationId: "orgA", nom: "Roulotte", creeParId: "u1" }, MAINTENANT);
    const data = db.appareilKiosque.create.mock.calls[0][0].data;
    expect(data.codeHash).toBe(empreinte(r.code));
    expect(JSON.stringify(data)).not.toContain(r.code);
    expect(data.organizationId).toBe("orgA");
    expect(r.expireLe.getTime() - MAINTENANT.getTime()).toBe(10 * 60_000);
  });
  it("révocation : seulement dans l'organisation, appareil non révoqué ; code en attente effacé", async () => {
    db.appareilKiosque.updateMany.mockResolvedValue({ count: 1 });
    expect(await revoquerAppareil(db as never, "orgA", "app1", MAINTENANT)).toBe(true);
    const arg = db.appareilKiosque.updateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "app1", organizationId: "orgA", revoqueLe: null });
    expect(arg.data).toEqual({ revoqueLe: MAINTENANT, codeHash: null, codeExpireLe: null });
    db.appareilKiosque.updateMany.mockResolvedValue({ count: 0 });
    expect(await revoquerAppareil(db as never, "orgA", "app1", MAINTENANT)).toBe(false);
  });
});

describe("appairage (tablette, sans session)", () => {
  it("code valide : jeton rendu, seule son empreinte est écrite, le code est effacé (usage unique)", async () => {
    vi.mocked(orgDeLigne).mockResolvedValue("orgA");
    db.appareilKiosque.findFirst.mockResolvedValue({ id: "app1", nom: "Roulotte", codeHash: empreinte("ABCDEFGH"), codeExpireLe: new Date(MAINTENANT.getTime() + 60_000), revoqueLe: null });
    db.appareilKiosque.updateMany.mockResolvedValue({ count: 1 });
    const r = await echangerCode("abcd-efgh", MAINTENANT);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const arg = db.appareilKiosque.updateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "app1", codeHash: empreinte("ABCDEFGH"), revoqueLe: null });
    expect(arg.data.jetonHash).toBe(empreinte(r.jeton));
    expect(arg.data.codeHash).toBeNull();
    expect(JSON.stringify(arg)).not.toContain(r.jeton);
    expect(vi.mocked(orgDeLigne).mock.calls[0]).toEqual(["AppareilKiosque", "codeHash", empreinte("ABCDEFGH")]);
    expect(h.orgs).toContain("avec:orgA");
  });
  it("code expiré, révoqué ou déjà pris : « inconnu »", async () => {
    vi.mocked(orgDeLigne).mockResolvedValue("orgA");
    const base = { id: "app1", nom: "R", codeHash: empreinte("ABCDEFGH"), codeExpireLe: new Date(MAINTENANT.getTime() + 60_000), revoqueLe: null };
    db.appareilKiosque.findFirst.mockResolvedValueOnce({ ...base, codeExpireLe: new Date(MAINTENANT.getTime() - 1) });
    expect(await echangerCode("ABCDEFGH", MAINTENANT)).toEqual({ ok: false, raison: "inconnu" });
    db.appareilKiosque.findFirst.mockResolvedValueOnce({ ...base, revoqueLe: MAINTENANT });
    expect(await echangerCode("ABCDEFGH", MAINTENANT)).toEqual({ ok: false, raison: "inconnu" });
    db.appareilKiosque.findFirst.mockResolvedValueOnce(base);
    db.appareilKiosque.updateMany.mockResolvedValueOnce({ count: 0 }); // une autre tablette l'a pris entre-temps
    expect(await echangerCode("ABCDEFGH", MAINTENANT)).toEqual({ ok: false, raison: "inconnu" });
  });
  it("code mal formé : aucune recherche en base", async () => {
    expect(await echangerCode("0000", MAINTENANT)).toEqual({ ok: false, raison: "inconnu" });
    expect(orgDeLigne).not.toHaveBeenCalled();
  });
});

describe("vérification de l'appareil", () => {
  const jeton = genererJetonAppareil();
  it("révoqué : refusé (« revoque »)", async () => {
    vi.mocked(orgDeLigne).mockResolvedValue("orgA");
    db.appareilKiosque.findFirst.mockResolvedValue({ id: "app1", nom: "R", jetonHash: empreinte(jeton), revoqueLe: MAINTENANT, derniereUtilisation: null });
    expect(await verifierAppareil(jeton, MAINTENANT)).toEqual({ ok: false, raison: "revoque" });
  });
  it("jeton inconnu, entreprise suspendue, pointage hors forfait : refusé", async () => {
    vi.mocked(orgDeLigne).mockResolvedValueOnce(null);
    expect(await verifierAppareil(jeton, MAINTENANT)).toEqual({ ok: false, raison: "inconnu" });
    vi.mocked(orgDeLigne).mockResolvedValue("orgA");
    vi.mocked(organisationDisponible).mockResolvedValueOnce(false);
    expect(await verifierAppareil(jeton, MAINTENANT)).toEqual({ ok: false, raison: "indisponible" });
    db.appareilKiosque.findFirst.mockResolvedValue({ id: "app1", nom: "R", jetonHash: empreinte(jeton), revoqueLe: null, derniereUtilisation: MAINTENANT });
    vi.mocked(etatFonction).mockResolvedValueOnce("lecture");
    expect(await verifierAppareil(jeton, MAINTENANT)).toEqual({ ok: false, raison: "fonction" });
  });
  it("valide : l'organisation vient de la ligne de l'appareil", async () => {
    vi.mocked(orgDeLigne).mockResolvedValue("orgA");
    db.appareilKiosque.findFirst.mockResolvedValue({ id: "app1", nom: "R", jetonHash: empreinte(jeton), revoqueLe: null, derniereUtilisation: MAINTENANT });
    expect(await verifierAppareil(jeton, MAINTENANT)).toEqual({ ok: true, appareil: { id: "app1", nom: "R", organizationId: "orgA" } });
    expect(vi.mocked(orgDeLigne).mock.calls[0]).toEqual(["AppareilKiosque", "jetonHash", empreinte(jeton)]);
  });
});

describe("périmètre : prénoms seulement", () => {
  it("prénoms (initiale si doublon), jamais le nom complet", () => {
    expect(prenomsAffiches([{ id: "1", nom: "Marc Fictif" }, { id: "2", nom: "Marc Tremblay" }, { id: "3", nom: "Julie Roy" }])).toEqual([
      { id: "3", prenom: "Julie" },
      { id: "1", prenom: "Marc F." },
      { id: "2", prenom: "Marc T." },
    ]);
  });
  it("employés actifs à NIP de l'organisation de l'appareil ; rien d'autre n'est lu", async () => {
    db.resource.findMany.mockResolvedValue([{ id: "e1", nom: "Julie Roy" }]);
    expect(await employesDuKiosque(APPAREIL)).toEqual([{ id: "e1", prenom: "Julie" }]);
    const arg = db.resource.findMany.mock.calls[0][0];
    expect(arg.where).toEqual({ type: "EMPLOYE", actif: true, pinHash: { not: null } });
    expect(arg.select).toEqual({ id: true, nom: true });
    expect(h.orgs).toEqual(["avec:orgA", "orgA"]);
  });
  it("validerDemande : type explicite, NIP de 4 à 8 chiffres, idClient requis", () => {
    expect(validerDemande({ resourceId: "e1", nip: "1234", type: "ENTREE", idClient: ID_CLIENT }).ok).toBe(true);
    expect(validerDemande({ resourceId: "e1", nip: "1234", type: "BASCULE", idClient: ID_CLIENT }).ok).toBe(false);
    expect(validerDemande({ resourceId: "e1", nip: "12a4", type: "ENTREE", idClient: ID_CLIENT }).ok).toBe(false);
    expect(validerDemande({ resourceId: "e1", nip: "1234", type: "SORTIE" }).ok).toBe(false);
    expect(validerDemande({ resourceId: "../x", nip: "1234", type: "SORTIE", idClient: ID_CLIENT }).ok).toBe(false);
  });
});

describe("pointage avec NIP : essais réservés avant bcrypt", () => {
  const demande = { resourceId: "e1", nip: "4321", type: "ENTREE" as const, idClient: ID_CLIENT };
  const faux = { ...demande, nip: "0000" };
  const cleNip = `kiosque:nip:e1|${Math.floor(MAINTENANT.getTime() / 900_000)}`;
  const cleJour = "kiosque:appareil-jour:app1|2026-12-22";
  let pinHash = "";
  beforeEach(async () => {
    if (!pinHash) pinHash = await bcrypt.hash("4321", 4);
    db.resource.findFirst.mockResolvedValue({ id: "e1", nom: "Julie Roy", pinHash });
    vi.mocked(enregistrerGeste).mockResolvedValue({ idClient: ID_CLIENT, ok: true, deja: false, entreeId: "t1", heure: MAINTENANT.toISOString(), horsLigne: false, aConfirmer: false });
  });

  it("employé absent de la liste servie (autre organisation, sans NIP) : « Employé invalide », RIEN compté", async () => {
    db.resource.findFirst.mockResolvedValue(null);
    expect(await pointerAuKiosque(APPAREIL, demande, MAINTENANT)).toEqual({ ok: false, error: MESSAGE_EMPLOYE });
    expect(db.resource.findFirst.mock.calls[0][0].where).toEqual({ id: "e1", type: "EMPLOYE", actif: true, pinHash: { not: null } });
    expect(h.orgs).toEqual(["avec:orgA", "orgA"]);
    expect(h.compteurs.size).toBe(0);
    expect(enregistrerGeste).not.toHaveBeenCalled();
  });

  it("course : 30 NIP faux envoyés EN MÊME TEMPS → 5 comparés au plus, les autres refusés sans test", async () => {
    const compare = vi.spyOn(bcrypt, "compare");
    const r = await Promise.all(Array.from({ length: 30 }, () => pointerAuKiosque(APPAREIL, faux, MAINTENANT)));
    expect(r.filter((x) => !x.ok && x.error === MESSAGE_NIP)).toHaveLength(5);
    // Les 25 autres : refusés AVANT bcrypt (limite de l'employé, puis de l'appareil).
    expect(r.filter((x) => !x.ok && (x.error === MESSAGE_TROP_ESSAIS || x.error === MESSAGE_APPAREIL_BLOQUE))).toHaveLength(25);
    expect(compare).toHaveBeenCalledTimes(5);
    compare.mockRestore();
    // Le bon NIP est refusé aussi tant que la fenêtre court.
    expect((await pointerAuKiosque(APPAREIL, demande, MAINTENANT)).ok).toBe(false);
    expect(enregistrerGeste).not.toHaveBeenCalled();
  });

  it("un succès rend son essai : 4 ratés + bon NIP n'empêchent pas le 5e essai", async () => {
    for (let i = 0; i < 4; i++) expect(await pointerAuKiosque(APPAREIL, faux, MAINTENANT)).toEqual({ ok: false, error: MESSAGE_NIP });
    expect((await pointerAuKiosque(APPAREIL, demande, MAINTENANT)).ok).toBe(true);
    expect(h.compteurs.get(cleNip)).toBe(4);
    expect(await pointerAuKiosque(APPAREIL, faux, MAINTENANT)).toEqual({ ok: false, error: MESSAGE_NIP });
    expect(await pointerAuKiosque(APPAREIL, faux, MAINTENANT)).toEqual({ ok: false, error: MESSAGE_TROP_ESSAIS });
  });

  it("15 échecs / 15 min sur l'appareil (employés différents) : appareil bloqué", async () => {
    h.compteurs.set(`kiosque:appareil:app1|${Math.floor(MAINTENANT.getTime() / 900_000)}`, 15);
    expect(await pointerAuKiosque(APPAREIL, demande, MAINTENANT)).toEqual({ ok: false, error: MESSAGE_APPAREIL_BLOQUE });
    expect(h.compteurs.get(cleNip)).toBe(0); // réservation de l'employé rendue : rien n'a été testé
  });

  it("50e échec du jour : avis interne aux ADMIN, une seule fois ; tablette bloquée même avec le bon NIP", async () => {
    h.compteurs.set(cleJour, 49);
    expect(await pointerAuKiosque(APPAREIL, faux, MAINTENANT)).toEqual({ ok: false, error: MESSAGE_NIP });
    expect(notifier).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notifier).mock.calls[0][0]).toMatchObject({ pour: "admins", type: "alerte", href: "/equipe/kiosques" });
    expect(await pointerAuKiosque(APPAREIL, demande, MAINTENANT)).toEqual({ ok: false, error: MESSAGE_APPAREIL_BLOQUE_JOUR });
    expect(await pointerAuKiosque(APPAREIL, faux, MAINTENANT)).toEqual({ ok: false, error: MESSAGE_APPAREIL_BLOQUE_JOUR });
    expect(notifier).toHaveBeenCalledTimes(1);
    expect(enregistrerGeste).not.toHaveBeenCalled();
  });

  it("liste : tablette bloquée signalée ; déblocage dans l'organisation seulement", async () => {
    h.compteurs.set(cleJour, 50);
    db.appareilKiosque.findMany.mockResolvedValue([{ id: "app1", nom: "R", jetonHash: "x", appaireLe: MAINTENANT, derniereUtilisation: null, codeExpireLe: null, revoqueLe: null, createdAt: MAINTENANT, appaireIp: "1.2.3.4", appaireAgent: "Safari" }]);
    const [a] = await listerAppareils(db as never, "orgA", MAINTENANT);
    expect(a).toMatchObject({ bloque: true, appaireIp: "1.2.3.4", appaireAgent: "Safari" });
    db.appareilKiosque.findFirst.mockResolvedValueOnce(null);
    expect(await debloquerAppareil(db as never, "orgB", "app1")).toBe(false);
    expect(h.supprimes).toHaveLength(0);
    db.appareilKiosque.findFirst.mockResolvedValueOnce({ id: "app1" });
    expect(await debloquerAppareil(db as never, "orgA", "app1")).toBe(true);
    expect(db.appareilKiosque.findFirst.mock.calls.at(-1)?.[0].where).toEqual({ id: "app1", organizationId: "orgA", revoqueLe: null });
    expect(JSON.stringify(h.supprimes[0])).toContain("kiosque:appareil-jour:app1|");
  });

  it("bon NIP : geste KIOSK dans l'organisation de l'appareil, appareil noté, idClient gardé", async () => {
    expect(await pointerAuKiosque(APPAREIL, demande, MAINTENANT)).toEqual({ ok: true, type: "ENTREE", prenom: "Julie", heure: MAINTENANT.toISOString(), deja: false });
    const [org, emp, geste, , source] = vi.mocked(enregistrerGeste).mock.calls[0];
    expect(org).toBe("orgA");
    expect(emp).toBe("e1");
    expect(geste).toMatchObject({ idClient: ID_CLIENT, type: "ENTREE", projectId: null });
    expect(source).toEqual({ methode: "KIOSK", appareilKiosqueId: "app1" });
    expect([...h.compteurs.values()].every((c) => c === 0)).toBe(true);
  });

  it("entrée alors que déjà pointé : l'état est dit APRÈS le NIP (« depuis… choisis Sortie »)", async () => {
    vi.mocked(enregistrerGeste).mockResolvedValue({ idClient: ID_CLIENT, ok: false, raison: MESSAGE_DEJA_POINTE });
    db.timeClockEntry.findFirst.mockResolvedValue({ clockIn: new Date("2026-12-22T12:02:00Z") });
    const r = await pointerAuKiosque(APPAREIL, demande, MAINTENANT);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Julie, tu es déjà pointé depuis le 22 déc\. 7 h 02 : choisis « Sortie »/);
  });
});
