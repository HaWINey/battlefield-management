/** Vidéothèque (serveur) : une seule fois par projet, jamais pour un projet annulé / archivé, jamais le soir. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const envois: { id: string; cleAuto: string | null; statut: string; projectId: string | null; leadId?: string | null; moment?: string; typeProjet?: string }[] = [];
type Projet = { id: string; status: string; archivedAt: Date | null; leadId: string | null; dateDebut: Date | null; dateFin: Date | null; updatedAt: Date; secteur: string | null; termineLe?: Date | null; videosAuto?: boolean; typeVideoForce?: string | null };
const projets: Record<string, Projet> = {};
const leads: Record<string, { id: string; title: string; videosAuto: boolean; optOut: boolean; typeVideoForce: string | null; code: string | null }> = {};
const todos: { sourceRef: string; titre: string }[] = [];
const deficiences: Record<string, number> = {};
const reglages: Record<string, string> = {};
const startChat = vi.fn(async () => ({ chatGuid: "x", providerId: "y" }));

const db = {
  envoiVideo: {
    create: vi.fn(async ({ data }: { data: { cleAuto: string | null; projectId: string | null; leadId?: string | null; moment: string; typeProjet: string } }) => {
      if (data.cleAuto && envois.some((e) => e.cleAuto === data.cleAuto)) throw new Prisma.PrismaClientKnownRequestError("doublon", { code: "P2002", clientVersion: "test" });
      const e = { id: `E${envois.length + 1}`, cleAuto: data.cleAuto ?? null, statut: "EN_COURS", projectId: data.projectId ?? null, leadId: data.leadId ?? null, moment: data.moment, typeProjet: data.typeProjet };
      envois.push(e);
      return { id: e.id };
    }),
    findFirst: vi.fn(async ({ where }: { where: { cleAuto: string; statut?: { in: string[] } } }) => envois.find((e) => e.cleAuto === where.cleAuto && (!where.statut || where.statut.in.includes(e.statut))) ?? null),
    updateMany: vi.fn(async () => ({ count: 0 })),
    findUnique: vi.fn(async () => null),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: { statut?: string } }) => {
      const e = envois.find((x) => x.id === where.id);
      if (e && data.statut) e.statut = data.statut;
      return e;
    }),
  },
  project: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const p = projets[where.id];
      return p ? { ...p, client: { name: "Julie Tremblay", phone: "+15815550000", email: null, emailOptOut: false, videosAuto: p.videosAuto ?? true, contacts: [] }, lead: null } : null;
    }),
    findMany: vi.fn(async ({ where }: { where: { status: string } }) => Object.values(projets).filter((p) => p.status === where.status && !p.archivedAt)),
  },
  projectStart: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null) },
  lead: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
      const l = leads[where.id];
      return l ? { ...l, categorieTravaux: l.code ? { code: l.code } : null, client: null } : null;
    }),
  },
  todo: {
    findFirst: vi.fn(async ({ where }: { where: { sourceRef: string } }) => todos.find((t) => t.sourceRef === where.sourceRef) ?? null),
    create: vi.fn(async ({ data }: { data: { sourceRef: string; titre: string } }) => void todos.push(data)),
  },
  punchListItem: { count: vi.fn(async ({ where }: { where: { projectId: string } }) => deficiences[where.projectId] ?? 0) },
  quote: { findMany: vi.fn(async () => []) },
  estimate: { findMany: vi.fn(async () => []) },
  document: { findUnique: vi.fn(async () => ({ id: "doc", cheminFichier: "x.mp4", type: "video/mp4", nom: "x.mp4" })) },
  activity: { create: vi.fn(async () => ({})) },
  leadMessage: { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})) },
  scheduledJob: { create: vi.fn(async () => ({})), findFirst: vi.fn(async () => null) },
};

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db, orgId: "org1" }) }));
vi.mock("@/lib/reglages", () => ({ reglagesOrg: async () => ({ lire: async (k: string) => reglages[k] ?? null, ecrire: async (k: string, v: string) => void (reglages[k] = v) }) }));
vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: async () => ({ nom: "Exemple Construction", signature: "Exemple" }) }));
vi.mock("@/lib/sms", () => ({ startChat }));
vi.mock("@/lib/orchestrator", () => ({ sendSms: vi.fn() }));
vi.mock("@/lib/gmail", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/projects/start", async () => {
  const { Calendrier } = await import("@/lib/projects/calendrier");
  return { calendrierOrg: async () => ({ cal: new Calendrier() }) };
});

import { envoyerVideo, preparerVideoRappel, traiterVideosProjets } from "./serveur";
import { CLE_VIDEOTHEQUE, cleAutoProjet, remplacerCase, type Videotheque } from "./modele";

// Lundi 7 décembre 2026, 10 h à Québec.
const LUNDI_10H = new Date("2026-12-07T15:00:00Z");

function regler() {
  let vt: Videotheque = { cases: {}, joursAvantDebut: 3, joursApresFin: 1 };
  vt = remplacerCase(vt, "AVANT_TRAVAUX", "INTERIEUR", { documentId: "doc", url: null, posterId: null, titre: "Préparer vos travaux", actif: true }, new Date("2026-12-01T12:00:00Z"));
  vt = remplacerCase(vt, "APRES_TRAVAUX", "INTERIEUR", { documentId: "doc", url: null, posterId: null, titre: "Merci", actif: true }, new Date("2026-12-01T12:00:00Z"));
  reglages[CLE_VIDEOTHEQUE] = JSON.stringify(vt);
}

beforeEach(() => {
  process.env.AUTH_SECRET = "secret-de-test";
  delete process.env.QUIET_HOURS;
  envois.length = 0;
  todos.length = 0;
  for (const k of Object.keys(projets)) delete projets[k];
  for (const k of Object.keys(leads)) delete leads[k];
  for (const k of Object.keys(deficiences)) delete deficiences[k];
  for (const k of Object.keys(reglages)) delete reglages[k];
  startChat.mockClear();
  regler();
});

describe("vidéos de projet : une seule fois", () => {
  it("avant les travaux : envoyée une fois même si le passage revient", async () => {
    projets.P1 = { id: "P1", status: "PLANIFIE", archivedAt: null, leadId: null, dateDebut: new Date("2026-12-09T00:00:00Z"), dateFin: null, updatedAt: LUNDI_10H, secteur: null };
    expect((await traiterVideosProjets(LUNDI_10H)).avantTravaux).toBe(1);
    expect((await traiterVideosProjets(LUNDI_10H)).avantTravaux).toBe(0);
    expect(startChat).toHaveBeenCalledTimes(1);
    const [, texte] = startChat.mock.calls[0] as unknown as [string, string];
    expect(texte).toContain("/rencontre/v/E1/");
    expect(texte).not.toMatch(/\$/);
  });
  it("même clé envoyée deux fois : la 2e est refusée (doublon), rien ne repart", async () => {
    projets.P1 = { id: "P1", status: "PLANIFIE", archivedAt: null, leadId: null, dateDebut: new Date("2026-12-09T00:00:00Z"), dateFin: null, updatedAt: LUNDI_10H, secteur: null };
    const cle = cleAutoProjet("P1", "AVANT_TRAVAUX");
    expect((await envoyerVideo({ moment: "AVANT_TRAVAUX", projectId: "P1", origine: "AUTO", cleAuto: cle })).ok).toBe(true);
    expect(await envoyerVideo({ moment: "AVANT_TRAVAUX", projectId: "P1", origine: "AUTO", cleAuto: cle })).toMatchObject({ ok: false, deja: true });
    expect(startChat).toHaveBeenCalledTimes(1);
  });
  it("trop tôt (début dans 2 semaines) : rien", async () => {
    projets.P1 = { id: "P1", status: "PLANIFIE", archivedAt: null, leadId: null, dateDebut: new Date("2026-12-21T00:00:00Z"), dateFin: null, updatedAt: LUNDI_10H, secteur: null };
    expect((await traiterVideosProjets(LUNDI_10H)).avantTravaux).toBe(0);
    expect(startChat).not.toHaveBeenCalled();
  });
  it("après les travaux : terminé (termineLe) après l'activation, un jour ouvrable plus tard, une fois", async () => {
    projets.P2 = { id: "P2", status: "TERMINE", archivedAt: null, leadId: null, dateDebut: null, dateFin: null, updatedAt: LUNDI_10H, secteur: null, termineLe: new Date("2026-12-04T20:00:00Z") };
    // Terminé avant la migration (termineLe vide) : jamais.
    projets.P3 = { id: "P3", status: "TERMINE", archivedAt: null, leadId: null, dateDebut: null, dateFin: null, updatedAt: LUNDI_10H, secteur: null, termineLe: null };
    expect((await traiterVideosProjets(LUNDI_10H)).apresTravaux).toBe(1);
    expect((await traiterVideosProjets(LUNDI_10H)).apresTravaux).toBe(0);
    expect(startChat).toHaveBeenCalledTimes(1);
  });
  it("Terminé → En cours → Terminé : la vidéo ne part qu'une fois", async () => {
    projets.P2 = { id: "P2", status: "TERMINE", archivedAt: null, leadId: null, dateDebut: null, dateFin: null, updatedAt: LUNDI_10H, secteur: null, termineLe: new Date("2026-12-03T20:00:00Z") };
    expect((await traiterVideosProjets(LUNDI_10H)).apresTravaux).toBe(1);
    projets.P2 = { ...projets.P2, status: "EN_COURS", termineLe: null };
    expect((await traiterVideosProjets(LUNDI_10H)).apresTravaux).toBe(0);
    projets.P2 = { ...projets.P2, status: "TERMINE", termineLe: new Date("2026-12-04T20:00:00Z") };
    expect((await traiterVideosProjets(new Date("2026-12-08T15:00:00Z"))).apresTravaux).toBe(0);
    expect(startChat).toHaveBeenCalledTimes(1);
  });
  it("après les travaux : attend que les déficiences soient fermées, tâche après 14 jours", async () => {
    // Dates hors du congé des fêtes de la construction (jours non ouvrables du calendrier).
    projets.P2 = { id: "P2", status: "TERMINE", archivedAt: null, leadId: null, dateDebut: null, dateFin: null, updatedAt: LUNDI_10H, secteur: null, termineLe: new Date("2026-12-01T20:00:00Z") };
    deficiences.P2 = 2;
    expect((await traiterVideosProjets(LUNDI_10H)).apresTravaux).toBe(0);
    expect(todos).toHaveLength(0);
    expect((await traiterVideosProjets(new Date("2026-12-16T15:00:00Z"))).apresTravaux).toBe(0);
    expect(todos.map((t) => t.sourceRef)).toEqual(["apres-attente:P2"]);
    deficiences.P2 = 0;
    expect((await traiterVideosProjets(new Date("2026-12-17T15:00:00Z"))).apresTravaux).toBe(1);
  });
});

describe("type de projet et réglage par client (phase 3 VID)", () => {
  it("projet de terrassement : vidéo EXTERIEUR", async () => {
    let vt: Videotheque = JSON.parse(reglages[CLE_VIDEOTHEQUE]);
    vt = remplacerCase(vt, "AVANT_TRAVAUX", "EXTERIEUR", { documentId: "doc", url: null, posterId: null, titre: "Avant vos travaux extérieurs", actif: true }, new Date("2026-12-01T12:00:00Z"));
    reglages[CLE_VIDEOTHEQUE] = JSON.stringify(vt);
    projets.P1 = { id: "P1", status: "PLANIFIE", archivedAt: null, leadId: null, dateDebut: new Date("2026-12-09T00:00:00Z"), dateFin: null, updatedAt: LUNDI_10H, secteur: "EXCAVATION" };
    expect((await traiterVideosProjets(LUNDI_10H)).avantTravaux).toBe(1);
    expect(envois[0].typeProjet).toBe("EXTERIEUR");
    expect(todos).toHaveLength(0);
  });
  it("projet sans aucune source : INTERIEUR et une seule tâche « Type de projet inconnu »", async () => {
    projets.P1 = { id: "P1", status: "PLANIFIE", archivedAt: null, leadId: null, dateDebut: new Date("2026-12-09T00:00:00Z"), dateFin: null, updatedAt: LUNDI_10H, secteur: null };
    expect((await traiterVideosProjets(LUNDI_10H)).avantTravaux).toBe(1);
    expect(envois[0].typeProjet).toBe("INTERIEUR");
    expect(todos.map((t) => t.titre)).toEqual(["Type de projet inconnu, vérifier avant l'envoi"]);
  });
  it("type imposé sur la fiche : il passe avant tout", async () => {
    projets.P1 = { id: "P1", status: "PLANIFIE", archivedAt: null, leadId: null, dateDebut: new Date("2026-12-09T00:00:00Z"), dateFin: null, updatedAt: LUNDI_10H, secteur: "EXCAVATION", typeVideoForce: "INTERIEUR" };
    expect((await traiterVideosProjets(LUNDI_10H)).avantTravaux).toBe(1);
    expect(envois[0].typeProjet).toBe("INTERIEUR");
  });
  it("client à « pas de vidéos automatiques » : rien sur les 3 moments ; l'envoi manuel reste possible", async () => {
    projets.P1 = { id: "P1", status: "PLANIFIE", archivedAt: null, leadId: null, dateDebut: new Date("2026-12-09T00:00:00Z"), dateFin: null, updatedAt: LUNDI_10H, secteur: null, videosAuto: false };
    projets.P2 = { id: "P2", status: "TERMINE", archivedAt: null, leadId: null, dateDebut: null, dateFin: null, updatedAt: LUNDI_10H, secteur: null, termineLe: new Date("2026-12-04T20:00:00Z"), videosAuto: false };
    const bilan = await traiterVideosProjets(LUNDI_10H);
    expect(bilan).toMatchObject({ avantTravaux: 0, apresTravaux: 0, echecs: 0 });
    leads.L1 = { id: "L1", title: "Julie Tremblay", videosAuto: false, optOut: false, typeVideoForce: null, code: "CUISINE" };
    let vt: Videotheque = JSON.parse(reglages[CLE_VIDEOTHEQUE]);
    vt = remplacerCase(vt, "AVANT_RENCONTRE", "INTERIEUR", { documentId: "doc", url: null, posterId: null, titre: "Préparer notre rencontre", actif: true });
    reglages[CLE_VIDEOTHEQUE] = JSON.stringify(vt);
    expect(await preparerVideoRappel("L1", null, "SMS", "+15815550000")).toBeNull();
    expect(startChat).not.toHaveBeenCalled();
    expect((await envoyerVideo({ moment: "AVANT_TRAVAUX", projectId: "P1", origine: "MANUEL" })).ok).toBe(true);
  });
  it("avant la rencontre : une seule vidéo par lead (un RDV déplacé ne la renvoie pas)", async () => {
    leads.L1 = { id: "L1", title: "Julie Tremblay", videosAuto: true, optOut: false, typeVideoForce: null, code: "CUISINE" };
    let vt: Videotheque = JSON.parse(reglages[CLE_VIDEOTHEQUE]);
    vt = remplacerCase(vt, "AVANT_RENCONTRE", "INTERIEUR", { documentId: "doc", url: null, posterId: null, titre: "Préparer notre rencontre", actif: true });
    reglages[CLE_VIDEOTHEQUE] = JSON.stringify(vt);
    expect(await preparerVideoRappel("L1", "A1", "SMS", "+15815550000")).not.toBeNull();
    envois[0].statut = "ENVOYE";
    expect(await preparerVideoRappel("L1", "A2", "SMS", "+15815550000")).toBeNull();
  });
});

describe("jamais quand il ne faut pas", () => {
  it("projet annulé ou archivé : refusé, rien n'est envoyé", async () => {
    projets.A = { id: "A", status: "ANNULE", archivedAt: null, leadId: null, dateDebut: null, dateFin: null, updatedAt: LUNDI_10H, secteur: null };
    projets.B = { id: "B", status: "PLANIFIE", archivedAt: new Date(), leadId: null, dateDebut: new Date("2026-12-09T00:00:00Z"), dateFin: null, updatedAt: LUNDI_10H, secteur: null };
    expect(await envoyerVideo({ moment: "AVANT_TRAVAUX", projectId: "A", origine: "MANUEL" })).toMatchObject({ ok: false });
    expect(await envoyerVideo({ moment: "AVANT_TRAVAUX", projectId: "B", origine: "MANUEL" })).toMatchObject({ ok: false });
    expect(startChat).not.toHaveBeenCalled();
  });
  it("après 20 h ou la fin de semaine : le passage n'envoie rien", async () => {
    projets.P1 = { id: "P1", status: "PLANIFIE", archivedAt: null, leadId: null, dateDebut: new Date("2026-12-09T00:00:00Z"), dateFin: null, updatedAt: LUNDI_10H, secteur: null };
    expect((await traiterVideosProjets(new Date("2026-12-08T02:00:00Z"))).avantTravaux).toBe(0); // lundi 21 h
    expect((await traiterVideosProjets(new Date("2026-12-05T15:00:00Z"))).avantTravaux).toBe(0); // samedi 10 h
    expect(startChat).not.toHaveBeenCalled();
  });
  it("case vide pour ce type : rien (terrassement non réglé)", async () => {
    projets.P1 = { id: "P1", status: "PLANIFIE", archivedAt: null, leadId: null, dateDebut: new Date("2026-12-09T00:00:00Z"), dateFin: null, updatedAt: LUNDI_10H, secteur: "EXCAVATION" };
    expect((await traiterVideosProjets(LUNDI_10H)).avantTravaux).toBe(0);
    expect(startChat).not.toHaveBeenCalled();
  });
});
