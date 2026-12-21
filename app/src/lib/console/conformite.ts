import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { verifierSecondFacteur } from "@/lib/securite/deux-facteurs";
import { formatCAD, formatDateTime } from "@/lib/utils";
import { etatPlateforme } from "./garde";
import { journaliserPlateforme, journaliserPlateformeAuMieux } from "./journal";
import { DUREE_CONFORMITE_MS, motifValide, peutOuvrirConformite, sessionValide } from "./acces";

/**
 * Mode Conformité (module 13 R5, T13.6) : le SUPER_ADMIN de la plateforme (jamais SUPPORT, jamais un utilisateur d'une
 * entreprise) consulte EN LECTURE SEULE les données d'une entreprise choisie, pour vérifier le respect de la loi et des
 * conditions. Code 2FA redemandé à l'ouverture ; session de 30 min (PlatformSession CONFORMITE, id dans un témoin
 * httpOnly) ; CHAQUE consultation → PlatformAccessLog (immuable) AVANT de servir les données ; téléchargement et export
 * exigent un motif. Les lectures passent par prismaPourOrg(prisma, organisation choisie) : aucune écriture n'existe ici.
 */

export const COOKIE_CONFORMITE = "bf_conformite";

export class ConformiteRefusee extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConformiteRefusee";
  }
}

type Admin = { id: string; name?: string | null; email?: string | null };

/** Ouverture : SUPER_ADMIN + code 2FA juste (TOTP ou code de secours) + motif. Renvoie l'id de la session. */
export async function ouvrirConformite(admin: Admin, code: string, motifBrut: unknown, maintenant = new Date()): Promise<{ sessionId: string; expireLe: Date }> {
  const { platformRole } = await etatPlateforme(admin.id);
  if (!peutOuvrirConformite(platformRole)) {
    await journaliserPlateformeAuMieux({ admin, ressource: "conformite", action: "CONFORMITE_REFUS", details: `Rôle de plateforme : ${platformRole ?? "aucun"}` });
    throw new ConformiteRefusee("Mode Conformité réservé à l'administrateur de la plateforme.");
  }
  const motif = motifValide(motifBrut);
  if (!motif) throw new ConformiteRefusee("Motif obligatoire (quelques mots).");
  const deux = await verifierSecondFacteur(admin.id, code, maintenant.getTime());
  if (deux !== "ok") {
    await journaliserPlateformeAuMieux({ admin, ressource: "conformite", action: "CONFORMITE_REFUS", details: `Code 2FA : ${deux}` });
    throw new ConformiteRefusee(deux === "non_inscrit" ? "La 2FA doit être active." : "Code de vérification invalide.");
  }
  const expireLe = new Date(maintenant.getTime() + DUREE_CONFORMITE_MS);
  const s = await prisma.platformSession.create({ data: { type: "CONFORMITE", adminUserId: admin.id, motif, lectureSeule: true, expireLe }, select: { id: true } });
  await journaliserPlateforme({ admin, ressource: "conformite", ressourceId: s.id, action: "CONFORMITE_OUVERTURE", motif });
  return { sessionId: s.id, expireLe };
}

/** Session Conformité valide de cet administrateur (et toujours SUPER_ADMIN), sinon null. */
export async function sessionConformite(adminId: string, sessionId: string | null | undefined, maintenant = new Date()) {
  if (!sessionId) return null;
  const s = await prisma.platformSession.findUnique({ where: { id: sessionId } });
  if (!s || s.type !== "CONFORMITE" || s.adminUserId !== adminId || !sessionValide(s, maintenant)) return null;
  if (!peutOuvrirConformite((await etatPlateforme(adminId)).platformRole)) return null;
  return s;
}

export async function fermerConformite(admin: Admin, sessionId: string): Promise<void> {
  const n = await prisma.platformSession.updateMany({ where: { id: sessionId, adminUserId: admin.id, type: "CONFORMITE", finLe: null }, data: { finLe: new Date() } });
  if (n.count) await journaliserPlateformeAuMieux({ admin, ressource: "conformite", ressourceId: sessionId, action: "CONFORMITE_FIN" });
}

// ── Ressources consultables ──────────────────────────────────────────────────────────────────────────────────────

export interface Tableau {
  entetes: string[];
  lignes: { id: string; cellules: string[]; documentId?: string }[];
}

const contient = (q: string | undefined) => (q ? { contains: q, mode: "insensitive" as const } : undefined);
const d = (v: Date | null | undefined) => (v ? formatDateTime(v) : "—");
const t = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

export const RESSOURCES_CONFORMITE = {
  clients: {
    libelle: "Clients",
    async lister(db: PrismaClient, q?: string, take = 200): Promise<Tableau> {
      const r = await db.client.findMany({
        where: q ? { OR: [{ name: contient(q) }, { email: contient(q) }, { phone: contient(q) }] } : {},
        orderBy: { createdAt: "desc" }, take,
        select: { id: true, name: true, email: true, phone: true, city: true, createdAt: true },
      });
      return { entetes: ["Nom", "Courriel", "Téléphone", "Ville", "Créé le"], lignes: r.map((c) => ({ id: c.id, cellules: [c.name, t(c.email), t(c.phone), t(c.city), d(c.createdAt)] })) };
    },
  },
  leads: {
    libelle: "Leads",
    async lister(db: PrismaClient, q?: string, take = 200): Promise<Tableau> {
      const r = await db.lead.findMany({
        where: q ? { OR: [{ title: contient(q) }, { description: contient(q) }] } : {},
        orderBy: { createdAt: "desc" }, take,
        select: { id: true, title: true, stage: true, source: true, city: true, createdAt: true },
      });
      return { entetes: ["Titre", "Étape", "Source", "Ville", "Créé le"], lignes: r.map((l) => ({ id: l.id, cellules: [l.title, l.stage, t(l.source), t(l.city), d(l.createdAt)] })) };
    },
  },
  soumissions: {
    libelle: "Soumissions",
    async lister(db: PrismaClient, q?: string, take = 200): Promise<Tableau> {
      const r = await db.quote.findMany({
        where: q ? { OR: [{ numero: contient(q) }, { titre: contient(q) }, { notes: contient(q) }] } : {},
        orderBy: { createdAt: "desc" }, take,
        select: { id: true, numero: true, titre: true, status: true, total: true, createdAt: true },
      });
      return { entetes: ["Numéro", "Titre", "Statut", "Total", "Créée le"], lignes: r.map((x) => ({ id: x.id, cellules: [x.numero, t(x.titre), x.status, formatCAD(Number(x.total)), d(x.createdAt)] })) };
    },
  },
  projets: {
    libelle: "Projets",
    async lister(db: PrismaClient, q?: string, take = 200): Promise<Tableau> {
      const r = await db.project.findMany({
        where: q ? { OR: [{ name: contient(q) }, { numero: contient(q) }, { description: contient(q) }] } : {},
        orderBy: { createdAt: "desc" }, take,
        select: { id: true, numero: true, name: true, status: true, city: true, createdAt: true },
      });
      return { entetes: ["Numéro", "Nom", "Statut", "Ville", "Créé le"], lignes: r.map((p) => ({ id: p.id, cellules: [t(p.numero), p.name, p.status, t(p.city), d(p.createdAt)] })) };
    },
  },
  factures: {
    libelle: "Factures",
    async lister(db: PrismaClient, q?: string, take = 200): Promise<Tableau> {
      const r = await db.invoice.findMany({
        where: q ? { OR: [{ numero: contient(q) }, { notes: contient(q) }] } : {},
        orderBy: { date: "desc" }, take,
        select: { id: true, numero: true, statut: true, total: true, date: true },
      });
      return { entetes: ["Numéro", "Statut", "Total", "Date"], lignes: r.map((f) => ({ id: f.id, cellules: [f.numero, f.statut, formatCAD(Number(f.total)), d(f.date)] })) };
    },
  },
  documents: {
    libelle: "Documents",
    async lister(db: PrismaClient, q?: string, take = 200): Promise<Tableau> {
      const r = await db.document.findMany({
        where: q ? { nom: contient(q) } : {},
        orderBy: { createdAt: "desc" }, take,
        select: { id: true, nom: true, type: true, taille: true, categorie: true, createdAt: true },
      });
      return {
        entetes: ["Nom", "Catégorie", "Type", "Taille (ko)", "Ajouté le"],
        lignes: r.map((x) => ({ id: x.id, documentId: x.id, cellules: [x.nom, x.categorie, t(x.type), x.taille ? String(Math.round(x.taille / 1024)) : "—", d(x.createdAt)] })),
      };
    },
  },
  messages: {
    libelle: "Messages",
    async lister(db: PrismaClient, q?: string, take = 200): Promise<Tableau> {
      const [leads, chat, st] = await Promise.all([
        db.leadMessage.findMany({ where: q ? { body: contient(q) } : {}, orderBy: { createdAt: "desc" }, take, select: { id: true, channel: true, direction: true, body: true, createdAt: true } }),
        db.chatMessage.findMany({ where: q ? { texte: contient(q) } : {}, orderBy: { createdAt: "desc" }, take, select: { id: true, texte: true, createdAt: true } }),
        db.sousTraitantMessage.findMany({ where: q ? { OR: [{ corps: contient(q) }, { sujet: contient(q) }] } : {}, orderBy: { createdAt: "desc" }, take, select: { id: true, sens: true, sujet: true, corps: true, createdAt: true } }),
      ]);
      const lignes = [
        ...leads.map((m) => ({ id: m.id, a: m.createdAt, cellules: [`Lead (${m.channel}, ${m.direction})`, m.body.slice(0, 400), d(m.createdAt)] })),
        ...chat.map((m) => ({ id: m.id, a: m.createdAt, cellules: ["Chat interne", m.texte.slice(0, 400), d(m.createdAt)] })),
        ...st.map((m) => ({ id: m.id, a: m.createdAt, cellules: [`Sous-traitant (${m.sens})`, `${m.sujet ? `${m.sujet} — ` : ""}${m.corps}`.slice(0, 400), d(m.createdAt)] })),
      ].sort((x, y) => y.a.getTime() - x.a.getTime()).slice(0, take);
      return { entetes: ["Canal", "Texte", "Date"], lignes: lignes.map(({ id, cellules }) => ({ id, cellules })) };
    },
  },
} as const;

export type RessourceConformite = keyof typeof RESSOURCES_CONFORMITE;
export const estRessource = (r: unknown): r is RessourceConformite => typeof r === "string" && Object.prototype.hasOwnProperty.call(RESSOURCES_CONFORMITE, r);

/** Consultation d'une ressource d'une entreprise : session valide, journalisée AVANT la lecture. */
export async function consulter(
  admin: Admin,
  sessionId: string | null | undefined,
  organizationId: string,
  ressource: RessourceConformite,
  opts: { q?: string; action?: "CONSULTATION" | "EXPORT"; motif?: unknown; take?: number } = {},
): Promise<Tableau> {
  const s = await sessionConformite(admin.id, sessionId);
  if (!s) throw new ConformiteRefusee("Session Conformité absente ou expirée : rouvrez le mode Conformité.");
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } });
  if (!org) throw new ConformiteRefusee("Entreprise introuvable.");
  const action = opts.action ?? "CONSULTATION";
  const motif = action === "EXPORT" ? motifValide(opts.motif) : null;
  if (action === "EXPORT" && !motif) throw new ConformiteRefusee("Un export exige un motif.");
  const q = opts.q?.trim().slice(0, 100) || undefined;
  await journaliserPlateforme({ admin, orgCibleId: org.id, ressource, action, motif, details: `Session ${s.id}${q ? ` ; recherche « ${q} »` : ""}` });
  return RESSOURCES_CONFORMITE[ressource].lister(prismaPourOrg(prisma, org.id), q, opts.take);
}

/** Document d'une entreprise à télécharger (motif obligatoire, journalisé). Renvoie le document (lu dans SON organisation). */
export async function documentPourTelechargement(admin: Admin, sessionId: string | null | undefined, organizationId: string, documentId: string, motifBrut: unknown) {
  const s = await sessionConformite(admin.id, sessionId);
  if (!s) throw new ConformiteRefusee("Session Conformité absente ou expirée : rouvrez le mode Conformité.");
  const motif = motifValide(motifBrut);
  if (!motif) throw new ConformiteRefusee("Un téléchargement exige un motif.");
  const doc = await prismaPourOrg(prisma, organizationId).document.findUnique({ where: { id: documentId }, select: { id: true, nom: true, cheminFichier: true, type: true } });
  if (!doc) throw new ConformiteRefusee("Document introuvable dans cette entreprise.");
  await journaliserPlateforme({ admin, orgCibleId: organizationId, ressource: "documents", ressourceId: doc.id, action: "TELECHARGEMENT", motif, details: `Session ${s.id} ; ${doc.nom}` });
  return doc;
}

export interface ResultatRecherche {
  organizationId: string;
  organisation: string;
  type: "document" | "message";
  id: string;
  texte: string;
  date: Date;
}

/** Recherche transversale (R5) : mot-clé dans les documents et les messages de TOUTES les entreprises, journalisée. */
export async function rechercheTransversale(admin: Admin, sessionId: string | null | undefined, motCleBrut: string, parOrg = 20): Promise<ResultatRecherche[]> {
  const s = await sessionConformite(admin.id, sessionId);
  if (!s) throw new ConformiteRefusee("Session Conformité absente ou expirée : rouvrez le mode Conformité.");
  const motCle = motCleBrut.trim().slice(0, 100);
  if (motCle.length < 3) throw new ConformiteRefusee("Mot-clé de 3 caractères ou plus.");
  await journaliserPlateforme({ admin, ressource: "recherche", action: "RECHERCHE", details: `Session ${s.id} ; « ${motCle} » (toutes les entreprises)` });
  const orgs = await prisma.organization.findMany({ select: { id: true, nom: true }, orderBy: { nom: "asc" } });
  const q = contient(motCle)!;
  const res: ResultatRecherche[] = [];
  for (const o of orgs) {
    const db = prismaPourOrg(prisma, o.id);
    const [docs, lm, cm, sm] = await Promise.all([
      db.document.findMany({ where: { nom: q }, take: parOrg, orderBy: { createdAt: "desc" }, select: { id: true, nom: true, createdAt: true } }),
      db.leadMessage.findMany({ where: { body: q }, take: parOrg, orderBy: { createdAt: "desc" }, select: { id: true, body: true, createdAt: true } }),
      db.chatMessage.findMany({ where: { texte: q }, take: parOrg, orderBy: { createdAt: "desc" }, select: { id: true, texte: true, createdAt: true } }),
      db.sousTraitantMessage.findMany({ where: { corps: q }, take: parOrg, orderBy: { createdAt: "desc" }, select: { id: true, corps: true, createdAt: true } }),
    ]);
    const base = { organizationId: o.id, organisation: o.nom };
    res.push(
      ...docs.map((x) => ({ ...base, type: "document" as const, id: x.id, texte: x.nom, date: x.createdAt })),
      ...lm.map((x) => ({ ...base, type: "message" as const, id: x.id, texte: x.body.slice(0, 300), date: x.createdAt })),
      ...cm.map((x) => ({ ...base, type: "message" as const, id: x.id, texte: x.texte.slice(0, 300), date: x.createdAt })),
      ...sm.map((x) => ({ ...base, type: "message" as const, id: x.id, texte: x.corps.slice(0, 300), date: x.createdAt })),
    );
  }
  return res;
}

/** CSV (séparateur « ; », guillemets doublés) d'un tableau. */
export function versCsv(t: Tableau): string {
  const champ = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return [t.entetes, ...t.lignes.map((l) => l.cellules)].map((r) => r.map(champ).join(";")).join("\r\n");
}
