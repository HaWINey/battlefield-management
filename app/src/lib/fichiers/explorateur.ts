import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import type { SessionUser } from "@/lib/session";
import { genreOffice } from "./apercu-office";
import { estModifiableDansLeCrm } from "./edition";
import { CATEGORIES, LIBELLE_CATEGORIE, depotPour, ecrireEmplacement, type Categorie, type Emplacement } from "./emplacements";

/**
 * Navigateur de fichiers — ce qu'on voit à un emplacement (dossiers + fichiers), calculé côté
 * serveur. Les dossiers « Clients » / « Prospects » sont VIRTUELS : un fichier appartient au client
 * de son lien direct (Document.clientId), sinon de son projet, sinon de son lead ; les soumissions
 * du CRM y apparaissent comme des fichiers (PDF fabriqué à l'ouverture, rien de stocké en double).
 *
 * Accès : bureau (SUPERADMIN/ADMIN/OFFICE) → tout ; terrain → seulement les dossiers partagés avec
 * lui (ou créés par lui) et ses propres téléversements — les vues virtuelles lui sont refusées.
 *
 * Dossiers d'un client / projet / prospect (Folder.clientId / projectId / leadId, posés quand on
 * envoie un dossier sur sa fiche) : affichés sur la fiche du client (Clients › Nom), pas dans
 * « Mes dossiers » ; visibles par tout le bureau.
 */

// Modèles du lot 4 (Document, Folder, Project) : organisation active (étape 7).
const dbOrg = async () => (await prismaOrg()).db;

export type Icone = "client" | "lead" | "dossier" | "categorie" | "recents" | "non-classes" | "clients" | "prospects" | "dossiers";

export interface ElementDossier {
  genre: "dossier";
  cle: string; // emplacement
  nom: string;
  detail: string;
  icone: Icone;
  categorie?: Categorie;
  /** On peut y déposer des fichiers (glisser-déposer). */
  depot: boolean;
  /** Dossier libre (table Folder) : gestion possible. */
  libre?: { id: string; partages: string[]; partageIds: string[]; gerable: boolean };
}
export type Apercu = "image" | "pdf" | "video" | "audio" | "texte" | "office" | null;
export interface ElementFichier {
  genre: "fichier";
  id: string;
  nom: string;
  mime: string | null;
  taille: number | null;
  categorie: Categorie;
  date: string;
  ajoutePar: string | null;
  origine: string | null;
  apercu: Apercu;
  url: string;
  /** Renommer / classer / supprimer : bureau, ou la personne qui l'a ajouté. */
  modifiable: boolean;
  /** Créé dans le CRM (texte / tableau) : s'ouvre dans l'éditeur. */
  editable: boolean;
}
export interface ElementSoumission {
  genre: "soumission";
  id: string;
  nom: string;
  statut: string;
  total: number;
  date: string;
  origine: string | null;
  url: string;
  fiche: string;
}
export type Element = ElementDossier | ElementFichier | ElementSoumission;

export interface VueEmplacement {
  cle: string;
  titre: string;
  fil: { nom: string; cle: string }[];
  elements: Element[];
  /** Peut-on déposer / téléverser ici ? */
  depot: boolean;
  /** Peut-on créer un dossier libre ici ? (dossiers libres seulement) */
  creerDossier: boolean;
  tronque: boolean;
}

export const estBureau = (u: SessionUser) => u.role === "SUPERADMIN" || u.role === "ADMIN" || u.role === "OFFICE";
const estAdmin = (u: SessionUser) => u.role === "SUPERADMIN" || u.role === "ADMIN";
const MAX = 2000;

export function apercuDe(mime: string | null, nom: string): Apercu {
  const m = (mime ?? "").toLowerCase();
  const n = nom.toLowerCase();
  if (m.startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif)$/.test(n)) return "image";
  if (m === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (m.startsWith("video/") || /\.(mp4|m4v|mov|webm|ogv)$/.test(n)) return "video";
  if (m.startsWith("audio/") || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/.test(n)) return "audio";
  if (m.startsWith("text/") || /\.(md|txt|csv|json|log)$/.test(n)) return "texte";
  if (genreOffice(mime, nom)) return "office";
  return null;
}

const selDoc = {
  id: true, nom: true, type: true, taille: true, categorie: true, createdAt: true, prisLe: true, uploadedById: true, cheminFichier: true,
  uploadedBy: { select: { name: true } },
  client: { select: { name: true } },
  lead: { select: { title: true, client: { select: { name: true } } } },
  project: { select: { name: true, client: { select: { name: true } } } },
} satisfies Prisma.DocumentSelect;
type DocSel = Prisma.DocumentGetPayload<{ select: typeof selDoc }>;

function versFichier(d: DocSel, user: SessionUser): ElementFichier {
  const origine = d.client?.name ?? d.project?.client?.name ?? d.lead?.client?.name ?? d.lead?.title ?? d.project?.name ?? null;
  return {
    genre: "fichier",
    id: d.id,
    nom: d.nom,
    mime: d.type,
    taille: d.taille,
    categorie: d.categorie as Categorie,
    date: d.createdAt.toISOString(),
    ajoutePar: d.uploadedBy?.name ?? null,
    origine,
    apercu: apercuDe(d.type, d.nom),
    url: `/api/files/${d.id}`,
    modifiable: estBureau(user) || d.uploadedById === user.id,
    editable: (estBureau(user) || d.uploadedById === user.id) && estModifiableDansLeCrm(d.cheminFichier),
  };
}

const selQuote = {
  id: true, numero: true, titre: true, status: true, total: true, createdAt: true,
  client: { select: { name: true } }, lead: { select: { title: true, client: { select: { name: true } } } },
} satisfies Prisma.QuoteSelect;
type QuoteSel = Prisma.QuoteGetPayload<{ select: typeof selQuote }>;
function versSoumission(q: QuoteSel): ElementSoumission {
  return {
    genre: "soumission",
    id: q.id,
    nom: `${q.numero}${q.titre ? ` — ${q.titre}` : ""}.pdf`,
    statut: q.status,
    total: Number(q.total),
    date: q.createdAt.toISOString(),
    origine: q.client?.name ?? q.lead?.client?.name ?? q.lead?.title ?? null,
    url: `/api/fichiers/soumission/${q.id}`,
    fiche: `/devis/${q.id}`,
  };
}

/** Un fichier appartient à ce client : lien direct, par son projet ou par son lead. */
const docsDuClient = (id: string): Prisma.DocumentWhereInput => ({ OR: [{ clientId: id }, { project: { clientId: id } }, { lead: { clientId: id } }] });
const quotesDuClient = (id: string): Prisma.QuoteWhereInput => ({ OR: [{ clientId: id }, { lead: { clientId: id } }, { project: { clientId: id } }] });
/** Fichiers sans aucun rangement. */
const NON_CLASSE: Prisma.DocumentWhereInput = { clientId: null, leadId: null, projectId: null, folderId: null };
/** Pièces jointes des MESSAGES PRIVÉS du chat : visibles seulement dans la conversation, jamais dans Fichiers. */
const HORS_CHAT_PRIVE: Prisma.DocumentWhereInput = { chatPiecesJointes: { none: { message: { canal: { type: "PRIVE" } } } } };
/** Prospect = lead pas (encore) rattaché à un client. */
const PROSPECT: Prisma.LeadWhereInput = { clientId: null };

const aProprietaire = (f: { clientId: string | null; projectId: string | null; leadId: string | null }) =>
  Boolean(f.clientId || f.projectId || f.leadId);

/**
 * Dossiers accessibles (admin : tous ; bureau : aussi ceux des clients ; sinon créés par moi /
 * partagés, et leurs descendants).
 */
async function dossiersLibres(user: SessionUser) {
  const tous = await (await dbOrg()).folder.findMany({
    include: { shares: { include: { user: { select: { id: true, name: true } } } }, _count: { select: { documents: true, children: true } } },
    orderBy: { nom: "asc" },
  });
  const accessibles = new Set<string>();
  if (estAdmin(user)) tous.forEach((f) => accessibles.add(f.id));
  else {
    const file = tous
      .filter((f) => f.createdById === user.id || f.shares.some((s) => s.userId === user.id) || (estBureau(user) && aProprietaire(f)))
      .map((f) => f.id);
    while (file.length) {
      const id = file.pop()!;
      if (accessibles.has(id)) continue;
      accessibles.add(id);
      for (const f of tous) if (f.parentId === id) file.push(f.id);
    }
  }
  return { tous, accessibles, parId: new Map(tous.map((f) => [f.id, f])) };
}

function dossierLibre(user: SessionUser, f: Awaited<ReturnType<typeof dossiersLibres>>["tous"][number]): ElementDossier {
  const n = f._count;
  return {
    genre: "dossier",
    cle: `dossier:${f.id}`,
    nom: f.nom,
    detail: [n.children ? `${n.children} dossier${n.children > 1 ? "s" : ""}` : "", `${n.documents} fichier${n.documents > 1 ? "s" : ""}`, f.shares.length ? `partagé (${f.shares.map((s) => s.user.name).join(", ")})` : ""].filter(Boolean).join(" · "),
    icone: "dossier",
    depot: true,
    libre: { id: f.id, partages: f.shares.map((s) => s.user.name), partageIds: f.shares.map((s) => s.userId), gerable: estAdmin(user) || f.createdById === user.id || (estBureau(user) && aProprietaire(f)) },
  };
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** Compte, par client, ses fichiers (tous liens confondus) et ses soumissions. */
async function comptesParClient() {
  const [docs, quotes] = await Promise.all([
    (await dbOrg()).document.findMany({ where: { OR: [{ clientId: { not: null } }, { projectId: { not: null } }, { lead: { clientId: { not: null } } }] }, select: { clientId: true, categorie: true, project: { select: { clientId: true } }, lead: { select: { clientId: true } } } }),
    (await prismaOrg()).db.quote.findMany({ select: { clientId: true, lead: { select: { clientId: true } }, project: { select: { clientId: true } } } }),
  ]);
  const c = new Map<string, Record<Categorie, number>>();
  const ajouter = (id: string | null | undefined, cat: Categorie) => {
    if (!id) return;
    const r = c.get(id) ?? { SOUMISSION: 0, PHOTO: 0, FACTURE: 0, RAPPORT: 0, AUTRE: 0 };
    r[cat]++;
    c.set(id, r);
  };
  for (const d of docs) ajouter(d.clientId ?? d.project?.clientId ?? d.lead?.clientId, d.categorie as Categorie);
  for (const q of quotes) ajouter(q.clientId ?? q.lead?.clientId ?? q.project?.clientId, "SOUMISSION");
  return c;
}
async function comptesParLead() {
  const [docs, quotes] = await Promise.all([
    (await dbOrg()).document.groupBy({ by: ["leadId", "categorie"], where: { leadId: { not: null }, lead: PROSPECT }, _count: { _all: true } }),
    (await prismaOrg()).db.quote.groupBy({ by: ["leadId"], where: { leadId: { not: null }, clientId: null, lead: PROSPECT }, _count: { _all: true } }),
  ]);
  const c = new Map<string, Record<Categorie, number>>();
  const r = (id: string) => c.get(id) ?? (c.set(id, { SOUMISSION: 0, PHOTO: 0, FACTURE: 0, RAPPORT: 0, AUTRE: 0 }), c.get(id)!);
  for (const d of docs) r(d.leadId!)[d.categorie as Categorie] += d._count._all;
  for (const q of quotes) r(q.leadId!).SOUMISSION += q._count._all;
  return c;
}
const total = (r: Record<Categorie, number> | undefined) => (r ? CATEGORIES.reduce((s, k) => s + r[k], 0) : 0);

function sousDossiersCategories(prefixe: "client" | "lead", id: string, comptes: Record<Categorie, number> | undefined): ElementDossier[] {
  return CATEGORIES.map((cat) => ({
    genre: "dossier",
    cle: `${prefixe}:${id}:${cat}`,
    nom: LIBELLE_CATEGORIE[cat],
    detail: comptes?.[cat] ? pluriel(comptes[cat], "élément") : "vide",
    icone: "categorie",
    categorie: cat,
    depot: true,
  }));
}

export class AccesRefuse extends Error {}

/** Ce qu'il y a à un emplacement. `recherche` (non vide) = résultats dans TOUT ce qui est accessible. */
export async function vueEmplacement(user: SessionUser, e: Emplacement, recherche: string): Promise<VueEmplacement> {
  const bureau = estBureau(user);
  const q = recherche.trim();
  const cle = ecrireEmplacement(e);
  const base = { cle, depot: !!depotPour(e) && (bureau || e.type === "dossier"), creerDossier: e.type === "dossier" || e.type === "dossiers", tronque: false };
  const libres = await dossiersLibres(user);
  const filDossier = async (id: string) => {
    const fil: { nom: string; cle: string }[] = [];
    let c: string | null = id;
    for (let i = 0; c && i < 20; i++) {
      const f = libres.parId.get(c);
      if (!f) break;
      fil.unshift({ nom: f.nom, cle: `dossier:${f.id}` });
      c = f.parentId;
    }
    // Dossier d'un client / projet / prospect : le fil part de sa fiche.
    const d = libres.parId.get(id);
    if (d && aProprietaire(d) && bureau) {
      if (d.leadId) {
        const l = await (await prismaOrg()).db.lead.findUnique({ where: { id: d.leadId }, select: { id: true, title: true, clientId: true, client: { select: { name: true } } } });
        if (l?.clientId && l.client) return [{ nom: "Clients", cle: "clients" }, { nom: l.client.name, cle: `client:${l.clientId}` }, ...fil];
        if (l) return [{ nom: "Prospects", cle: "prospects" }, { nom: l.title, cle: `lead:${l.id}` }, ...fil];
      }
      const clientId = d.clientId ?? (d.projectId ? (await (await dbOrg()).project.findUnique({ where: { id: d.projectId }, select: { clientId: true } }))?.clientId : null);
      const client = clientId ? await (await prismaOrg()).db.client.findUnique({ where: { id: clientId }, select: { id: true, name: true } }) : null;
      if (client) return [{ nom: "Clients", cle: "clients" }, { nom: client.name, cle: `client:${client.id}` }, ...fil];
    }
    return [{ nom: "Mes dossiers", cle: "dossiers" }, ...fil];
  };
  /** Dossiers de premier niveau rattachés à une fiche (les sous-dossiers suivent). */
  const dossiersDeFiche = async (where: Prisma.FolderWhereInput) => {
    const ids = new Set((await (await dbOrg()).folder.findMany({ where: { AND: [where, { parentId: null }] }, select: { id: true } })).map((f) => f.id));
    return libres.tous.filter((f) => ids.has(f.id) && libres.accessibles.has(f.id)).map((f) => dossierLibre(user, f));
  };
  // Terrain : fichiers visibles = ses téléversements ou ceux des dossiers accessibles.
  const visiblesTerrain: Prisma.DocumentWhereInput = { OR: [{ uploadedById: user.id }, { folderId: { in: [...libres.accessibles] } }] };
  const docs = async (where: Prisma.DocumentWhereInput) => {
    const r = await (await dbOrg()).document.findMany({ where: { AND: bureau ? [where, HORS_CHAT_PRIVE] : [where, visiblesTerrain, HORS_CHAT_PRIVE] }, select: selDoc, orderBy: { createdAt: "desc" }, take: MAX + 1 });
    if (r.length > MAX) base.tronque = true;
    return r.slice(0, MAX).map((d) => versFichier(d, user));
  };

  if (q) {
    const mot = { contains: q, mode: "insensitive" as const };
    const [fichiers, soum, clients, leads] = await Promise.all([
      docs({ nom: mot }),
      bureau ? (await prismaOrg()).db.quote.findMany({ where: { OR: [{ numero: mot }, { titre: mot }, { client: { name: mot } }] }, select: selQuote, orderBy: { createdAt: "desc" }, take: 50 }) : [],
      bureau ? (await prismaOrg()).db.client.findMany({ where: { name: mot }, select: { id: true, name: true, city: true }, take: 30, orderBy: { name: "asc" } }) : [],
      bureau ? (await prismaOrg()).db.lead.findMany({ where: { AND: [PROSPECT, { title: mot }] }, select: { id: true, title: true }, take: 30 }) : [],
    ]);
    const dossiers = libres.tous.filter((f) => libres.accessibles.has(f.id) && f.nom.toLowerCase().includes(q.toLowerCase())).map((f) => dossierLibre(user, f));
    return {
      ...base,
      depot: false,
      creerDossier: false,
      titre: `Résultats pour « ${q} »`,
      fil: [{ nom: `Recherche : ${q}`, cle }],
      elements: [
        ...clients.map((c): ElementDossier => ({ genre: "dossier", cle: `client:${c.id}`, nom: c.name, detail: c.city ?? "Client", icone: "client", depot: true })),
        ...leads.map((l): ElementDossier => ({ genre: "dossier", cle: `lead:${l.id}`, nom: l.title, detail: "Prospect", icone: "lead", depot: true })),
        ...dossiers,
        ...soum.map(versSoumission),
        ...fichiers,
      ],
    };
  }

  switch (e.type) {
    case "accueil": {
      if (!bureau) {
        return { ...base, titre: "Fichiers", fil: [], elements: [
          { genre: "dossier", cle: "recents", nom: "Mes fichiers récents", detail: "Ce que vous avez ajouté", icone: "recents", depot: false },
          { genre: "dossier", cle: "dossiers", nom: "Dossiers partagés avec moi", detail: pluriel(libres.accessibles.size, "dossier"), icone: "dossiers", depot: false },
        ] };
      }
      const [nbClients, nbProspects, nbNonClasses, parCat, nbQuotes] = await Promise.all([
        (await prismaOrg()).db.client.count(),
        (await prismaOrg()).db.lead.count({ where: { AND: [PROSPECT, { OR: [{ documents: { some: {} } }, { quotes: { some: {} } }] }] } }),
        (await dbOrg()).document.count({ where: { AND: [NON_CLASSE, HORS_CHAT_PRIVE] } }),
        (await dbOrg()).document.groupBy({ by: ["categorie"], where: HORS_CHAT_PRIVE, _count: { _all: true } }),
        (await prismaOrg()).db.quote.count(),
      ]);
      const nCat = new Map(parCat.map((c) => [c.categorie as Categorie, c._count._all]));
      return { ...base, titre: "Fichiers", fil: [], elements: [
        { genre: "dossier", cle: "clients", nom: "Clients", detail: pluriel(nbClients, "client"), icone: "clients", depot: false },
        { genre: "dossier", cle: "prospects", nom: "Prospects", detail: `${pluriel(nbProspects, "prospect")} avec des fichiers`, icone: "prospects", depot: false },
        { genre: "dossier", cle: "dossiers", nom: "Mes dossiers", detail: pluriel(libres.tous.filter((f) => !f.parentId && !aProprietaire(f) && libres.accessibles.has(f.id)).length, "dossier"), icone: "dossiers", depot: false },
        { genre: "dossier", cle: "recents", nom: "Récents", detail: "Les derniers ajouts", icone: "recents", depot: false },
        { genre: "dossier", cle: "non-classes", nom: "Non classés", detail: `${pluriel(nbNonClasses, "fichier")} à ranger`, icone: "non-classes", depot: false },
        ...CATEGORIES.map((cat): ElementDossier => ({
          genre: "dossier", cle: `cat:${cat}`, nom: LIBELLE_CATEGORIE[cat], icone: "categorie", categorie: cat, depot: true,
          detail: `${pluriel((nCat.get(cat) ?? 0) + (cat === "SOUMISSION" ? nbQuotes : 0), "élément")}, tous clients`,
        })),
      ] };
    }
    case "recents":
      return { ...base, titre: "Récents", fil: [{ nom: "Récents", cle }], elements: (await docs({})).slice(0, 80) };
    case "non-classes":
      if (!bureau) throw new AccesRefuse();
      return { ...base, titre: "Non classés", fil: [{ nom: "Non classés", cle }], elements: await docs(NON_CLASSE) };
    case "dossiers":
      return { ...base, titre: "Mes dossiers", fil: [{ nom: "Mes dossiers", cle }], elements: libres.tous.filter((f) => !f.parentId && !aProprietaire(f) && libres.accessibles.has(f.id)).map((f) => dossierLibre(user, f)) };
    case "dossier": {
      if (!libres.accessibles.has(e.id)) throw new AccesRefuse();
      const f = libres.parId.get(e.id)!;
      return {
        ...base,
        titre: f.nom,
        fil: await filDossier(e.id),
        elements: [...libres.tous.filter((x) => x.parentId === e.id && libres.accessibles.has(x.id)).map((x) => dossierLibre(user, x)), ...(await docs({ folderId: e.id }))],
      };
    }
    case "cat": {
      if (!bureau) throw new AccesRefuse();
      const [fichiers, soum] = await Promise.all([
        docs({ categorie: e.cat }),
        e.cat === "SOUMISSION" ? (await prismaOrg()).db.quote.findMany({ select: selQuote, orderBy: { createdAt: "desc" } }) : [],
      ]);
      return { ...base, titre: LIBELLE_CATEGORIE[e.cat], fil: [{ nom: `${LIBELLE_CATEGORIE[e.cat]} (tous clients)`, cle }], elements: [...soum.map(versSoumission), ...fichiers] };
    }
    case "clients": {
      if (!bureau) throw new AccesRefuse();
      const [clients, comptes] = await Promise.all([(await prismaOrg()).db.client.findMany({ select: { id: true, name: true, city: true }, orderBy: { name: "asc" } }), comptesParClient()]);
      return { ...base, titre: "Clients", fil: [{ nom: "Clients", cle }], elements: clients.map((c): ElementDossier => {
        const n = total(comptes.get(c.id));
        return { genre: "dossier", cle: `client:${c.id}`, nom: c.name, detail: [c.city, n ? pluriel(n, "élément") : "vide"].filter(Boolean).join(" · "), icone: "client", depot: true };
      }) };
    }
    case "prospects": {
      if (!bureau) throw new AccesRefuse();
      const [leads, comptes] = await Promise.all([
        (await prismaOrg()).db.lead.findMany({ where: { AND: [PROSPECT, { OR: [{ archivedAt: null }, { documents: { some: {} } }, { quotes: { some: {} } }] }] }, select: { id: true, title: true, stage: true }, orderBy: { updatedAt: "desc" } }),
        comptesParLead(),
      ]);
      return { ...base, titre: "Prospects", fil: [{ nom: "Prospects", cle }], elements: leads.map((l): ElementDossier => {
        const n = total(comptes.get(l.id));
        return { genre: "dossier", cle: `lead:${l.id}`, nom: l.title, detail: n ? pluriel(n, "élément") : "vide", icone: "lead", depot: true };
      }) };
    }
    case "client": {
      if (!bureau) throw new AccesRefuse();
      const client = await (await prismaOrg()).db.client.findUnique({ where: { id: e.id }, select: { id: true, name: true } });
      if (!client) throw new AccesRefuse();
      const fil = [{ nom: "Clients", cle: "clients" }, { nom: client.name, cle: `client:${client.id}` }];
      if (!e.cat) {
        const [dossiers, comptes] = await Promise.all([
          dossiersDeFiche({ OR: [{ clientId: client.id }, { project: { clientId: client.id } }, { lead: { clientId: client.id } }] }),
          comptesParClient(),
        ]);
        return { ...base, titre: client.name, fil, elements: [...dossiers, ...sousDossiersCategories("client", client.id, comptes.get(client.id))] };
      }
      const [fichiers, soum] = await Promise.all([
        docs({ AND: [docsDuClient(client.id), { categorie: e.cat }] }),
        e.cat === "SOUMISSION" ? (await prismaOrg()).db.quote.findMany({ where: quotesDuClient(client.id), select: selQuote, orderBy: { createdAt: "desc" } }) : [],
      ]);
      return { ...base, titre: `${client.name} — ${LIBELLE_CATEGORIE[e.cat]}`, fil: [...fil, { nom: LIBELLE_CATEGORIE[e.cat], cle }], elements: [...soum.map(versSoumission), ...fichiers] };
    }
    case "lead": {
      if (!bureau) throw new AccesRefuse();
      const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: e.id }, select: { id: true, title: true, clientId: true } });
      if (!lead) throw new AccesRefuse();
      const fil = [{ nom: "Prospects", cle: "prospects" }, { nom: lead.title, cle: `lead:${lead.id}` }];
      if (!e.cat) {
        const [dossiers, comptes] = await Promise.all([dossiersDeFiche({ leadId: lead.id }), comptesParLead()]);
        return { ...base, titre: lead.title, fil, elements: [...dossiers, ...sousDossiersCategories("lead", lead.id, comptes.get(lead.id))] };
      }
      const [fichiers, soum] = await Promise.all([
        docs({ leadId: lead.id, categorie: e.cat }),
        e.cat === "SOUMISSION" ? (await prismaOrg()).db.quote.findMany({ where: { leadId: lead.id }, select: selQuote, orderBy: { createdAt: "desc" } }) : [],
      ]);
      return { ...base, titre: `${lead.title} — ${LIBELLE_CATEGORIE[e.cat]}`, fil: [...fil, { nom: LIBELLE_CATEGORIE[e.cat], cle }], elements: [...soum.map(versSoumission), ...fichiers] };
    }
  }
}

/** Arbre de gauche : raccourcis + dossiers libres de premier niveau. */
export async function arbreLateral(user: SessionUser) {
  const libres = await dossiersLibres(user);
  return {
    bureau: estBureau(user),
    dossiers: libres.tous.filter((f) => !f.parentId && !aProprietaire(f) && libres.accessibles.has(f.id)).map((f) => ({ cle: `dossier:${f.id}`, nom: f.nom })),
  };
}

/** Destinations proposées par « Classer dans… » (recherche par nom). */
export async function destinationsClassement(user: SessionUser, q: string) {
  const mot = { contains: q.trim(), mode: "insensitive" as const };
  const libres = await dossiersLibres(user);
  const dossiers = libres.tous
    .filter((f) => libres.accessibles.has(f.id) && (!q.trim() || f.nom.toLowerCase().includes(q.trim().toLowerCase())))
    .slice(0, 15)
    .map((f) => ({ cle: `dossier:${f.id}`, nom: f.nom, genre: "Dossier" }));
  if (!estBureau(user)) return dossiers;
  const [clients, leads] = await Promise.all([
    (await prismaOrg()).db.client.findMany({ where: q.trim() ? { name: mot } : {}, select: { id: true, name: true, city: true }, orderBy: { name: "asc" }, take: 15 }),
    (await prismaOrg()).db.lead.findMany({ where: { AND: [PROSPECT, q.trim() ? { title: mot } : { archivedAt: null }] }, select: { id: true, title: true }, orderBy: { updatedAt: "desc" }, take: 15 }),
  ]);
  return [
    ...clients.map((c) => ({ cle: `client:${c.id}`, nom: c.name + (c.city ? ` (${c.city})` : ""), genre: "Client" })),
    ...leads.map((l) => ({ cle: `lead:${l.id}`, nom: l.title, genre: "Prospect" })),
    ...dossiers,
  ];
}
