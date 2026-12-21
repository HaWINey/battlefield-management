/**
 * Niveau « dossier » (lot 5b, item 5.3) : un client qui a plusieurs projets (ou un projet fini et une nouvelle demande)
 * voit la barre d'étapes Mesures → Matériaux → Rendu → Soumission PAR DOSSIER au lieu d'un mélange.
 *
 * Pivot = le PROJET (avant la signature : la DEMANDE, c.-à-d. le lead sans projet). Choix qui demande le moins de
 * changements : FichePiece, Document et Quote portent déjà `projectId`, l'estimation le tient de sa soumission
 * (Estimate.quoteId → Quote.projectId) et liste déjà ses fiches, planches et rendus (ficheIds / plancheIds / renduIds) ;
 * seule la planche de matériaux reçoit une clé (`PlancheMateriaux.projectId`, nullable). Les rendus ne reçoivent pas de
 * clé : Document.projectId est en suppression EN CASCADE avec le projet (et range le fichier dans les documents du
 * projet) ; un rendu suit donc sa planche ou l'estimation qui l'a joint.
 *
 * Dossier d'un élément, du plus sûr au plus large (rien n'est deviné au-delà) :
 *   1. sa clé projet ; 2. l'estimation qui le liste, si sa soumission a un projet ; 3. sa fiche (planche) ou sa planche
 *   (rendu) ; 4. son lead : un seul projet → ce projet, aucun projet → la demande du lead ; 5. sinon « à rattacher ».
 * `dossiersDe` est PUR (testé). Un seul dossier → null : la barre reste identique à avant.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { filtreRendu } from "@/lib/rendus/lister";

export type CleDossier = string; // « projet:<id> » | « lead:<id> » | « aucun »
const AUCUN = "aucun";

export interface NombresDossier { mesures: number; materiaux: number; rendus: number; soumissions: number }
export interface Dossier { cle: CleDossier; titre: string; projectId: string | null; nombres: NombresDossier }

export interface EntreeDossiers {
  projets: { id: string; nom: string; leadId: string | null }[];
  leads: { id: string; titre: string }[];
  fiches: { id: string; projectId: string | null; leadId: string | null }[];
  planches: { id: string; projectId: string | null; leadId: string | null; ficheId: string | null; renduIds: string[] }[];
  rendus: { id: string; leadId: string | null }[];
  /** Estimations (avec ou sans soumission) ; `projectId` = celui de leur soumission. */
  estimations: { id: string; leadId: string | null; quoteId: string | null; projectId: string | null; ficheIds: string[]; plancheIds: string[]; renduIds: string[] }[];
  devis: { id: string; leadId: string | null; projectId: string | null }[];
}

/** Dossiers d'un client (ou d'un lead) ; null = un seul dossier (affichage d'avant). PURE. */
export function dossiersDe(e: EntreeDossiers): Dossier[] | null {
  const projetsDuLead = new Map<string, string[]>();
  for (const p of e.projets) if (p.leadId) projetsDuLead.set(p.leadId, [...(projetsDuLead.get(p.leadId) ?? []), p.id]);
  const projetsConnus = new Set(e.projets.map((p) => p.id));
  const parLead = (leadId: string | null): CleDossier => {
    if (!leadId) return AUCUN;
    const ps = projetsDuLead.get(leadId) ?? [];
    return ps.length === 1 ? `projet:${ps[0]}` : ps.length === 0 ? `lead:${leadId}` : AUCUN;
  };
  const projet = (id: string | null | undefined): CleDossier | null => (id && projetsConnus.has(id) ? `projet:${id}` : null);
  // Estimation → projet de sa soumission (lien évident).
  const viaEstimation = (champ: "ficheIds" | "plancheIds" | "renduIds", id: string): CleDossier | null => {
    for (const x of e.estimations) if (x.projectId && x[champ].includes(id)) { const c = projet(x.projectId); if (c) return c; }
    return null;
  };
  const cleFiche = new Map(e.fiches.map((f) => [f.id, projet(f.projectId) ?? viaEstimation("ficheIds", f.id) ?? parLead(f.leadId)]));
  const clePlanche = new Map(e.planches.map((p) => [p.id, projet(p.projectId) ?? viaEstimation("plancheIds", p.id) ?? (p.ficheId && cleFiche.get(p.ficheId) !== AUCUN ? cleFiche.get(p.ficheId) : undefined) ?? parLead(p.leadId)]));
  const plancheDuRendu = new Map<string, string>();
  for (const p of e.planches) for (const r of p.renduIds) if (!plancheDuRendu.has(r)) plancheDuRendu.set(r, p.id);
  const cleRendu = (r: EntreeDossiers["rendus"][number]): CleDossier => {
    const viaPlanche = plancheDuRendu.has(r.id) ? clePlanche.get(plancheDuRendu.get(r.id)!) : undefined;
    return viaEstimation("renduIds", r.id) ?? (viaPlanche && viaPlanche !== AUCUN ? viaPlanche : null) ?? parLead(r.leadId);
  };

  const nombres = new Map<CleDossier, NombresDossier>();
  const compter = (cle: CleDossier, k: keyof NombresDossier) => {
    const n = nombres.get(cle) ?? { mesures: 0, materiaux: 0, rendus: 0, soumissions: 0 };
    n[k]++;
    nombres.set(cle, n);
  };
  for (const f of e.fiches) compter(cleFiche.get(f.id)!, "mesures");
  for (const p of e.planches) compter(clePlanche.get(p.id)!, "materiaux");
  for (const r of e.rendus) compter(cleRendu(r), "rendus");
  for (const q of e.devis) compter(projet(q.projectId) ?? parLead(q.leadId), "soumissions");
  // Estimations en cours (sans soumission) : comptées comme aujourd'hui avec les soumissions.
  for (const x of e.estimations) if (!x.quoteId) compter(parLead(x.leadId), "soumissions");

  const cles = [...nombres.keys()].filter((c) => c !== AUCUN);
  if (cles.length <= 1) return null;
  const titre = (cle: CleDossier) => {
    const [type, id] = [cle.slice(0, cle.indexOf(":")), cle.slice(cle.indexOf(":") + 1)];
    if (type === "projet") return `Projet : ${e.projets.find((p) => p.id === id)?.nom ?? "?"}`;
    return `Demande : ${e.leads.find((l) => l.id === id)?.titre ?? "?"}`;
  };
  // Projets dans l'ordre reçu (le plus récent d'abord), puis demandes, puis « à rattacher ».
  const ordre = (c: CleDossier) => (c.startsWith("projet:") ? e.projets.findIndex((p) => `projet:${p.id}` === c) : 1000 + e.leads.findIndex((l) => `lead:${l.id}` === c));
  const out: Dossier[] = cles.sort((a, b) => ordre(a) - ordre(b)).map((c) => ({ cle: c, titre: titre(c), projectId: c.startsWith("projet:") ? c.slice(7) : null, nombres: nombres.get(c)! }));
  const reste = nombres.get(AUCUN);
  if (reste) out.push({ cle: AUCUN, titre: "À rattacher à un dossier", projectId: null, nombres: reste });
  return out;
}

/** Dossiers d'un client (ses leads compris) ou d'un lead. Même périmètre que la barre d'étapes de la fiche. */
export async function dossiersFiche(c: { clientId: string } | { leadId: string }): Promise<Dossier[] | null> {
  const { db } = await prismaOrg();
  const parClient = "clientId" in c;
  const leads = parClient
    ? await db.lead.findMany({ where: { clientId: c.clientId }, select: { id: true, title: true }, orderBy: { createdAt: "desc" } })
    : await db.lead.findMany({ where: { id: c.leadId }, select: { id: true, title: true } });
  const leadIds = leads.map((l) => l.id);
  const ouClient = parClient ? [{ clientId: c.clientId }] : [];
  const ouLeads = leadIds.length ? [{ leadId: { in: leadIds } }] : [];
  const [projets, fiches, planches, rendus, estimations, devis] = await Promise.all([
    db.project.findMany({ where: { OR: [...ouClient, ...ouLeads] }, select: { id: true, name: true, leadId: true }, orderBy: { createdAt: "desc" } }),
    // Périmètres = ceux des cartes et compteurs de la fiche (FichesCarte, planches, rendus, devis, estimations).
    db.fichePiece.findMany({ where: parClient ? { clientId: c.clientId } : { leadId: c.leadId }, select: { id: true, projectId: true, leadId: true } }),
    db.plancheMateriaux.findMany({ where: parClient ? { OR: [{ clientId: c.clientId }, { lead: { clientId: c.clientId } }] } : { leadId: c.leadId }, select: { id: true, projectId: true, leadId: true, ficheId: true, renduIds: true } }),
    db.document.findMany({ where: { ...filtreRendu, ...(parClient ? { OR: [{ clientId: c.clientId }, { lead: { clientId: c.clientId } }] } : { leadId: c.leadId }) }, select: { id: true, leadId: true } }),
    db.estimate.findMany({ where: { OR: [...ouClient, ...ouLeads] }, orderBy: { updatedAt: "desc" }, take: 50, select: { id: true, leadId: true, quoteId: true, ficheIds: true, plancheIds: true, renduIds: true } }),
    db.quote.findMany({ where: parClient ? { OR: [{ clientId: c.clientId }, { lead: { clientId: c.clientId } }] } : { leadId: c.leadId }, select: { id: true, leadId: true, projectId: true } }),
  ]);
  const projetDuDevis = new Map(devis.map((q) => [q.id, q.projectId]));
  const autresDevis = estimations.filter((x) => x.quoteId && !projetDuDevis.has(x.quoteId)).map((x) => x.quoteId!);
  if (autresDevis.length) for (const q of await db.quote.findMany({ where: { id: { in: autresDevis } }, select: { id: true, projectId: true } })) projetDuDevis.set(q.id, q.projectId);
  return dossiersDe({
    projets: projets.map((p) => ({ id: p.id, nom: p.name, leadId: p.leadId })),
    leads: leads.map((l) => ({ id: l.id, titre: l.title })),
    fiches,
    planches,
    rendus,
    estimations: estimations.map((x) => ({ ...x, projectId: x.quoteId ? projetDuDevis.get(x.quoteId) ?? null : null })),
    devis,
  });
}
