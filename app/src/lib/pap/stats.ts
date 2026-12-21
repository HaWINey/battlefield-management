/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.5, §11 mesures) — tableau de bord du porte-à-porte, filtres vendeur,
 * territoire, jour et HEURE (heure de Québec).
 * KPI : portes, cognages, portes par heure (heures des quarts), taux de contact, RDV pour 100 portes, présence aux RDV,
 * soumissions envoyées, ventes (nombre et sous-total avant taxes), revenu par porte, coût par RDV
 * (heures du pointage × coût horaire de la ressource + commissions, ÷ RDV), cognages « à distance ».
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { instantQuebec, partiesQuebec } from "@/lib/fuseau-quebec";
import { TYPES_CONTACT } from "./statuts";
import { pointDansPolygone, polygoneValide, type PolygoneGeo } from "./position";

export type Groupement = "total" | "vendeur" | "territoire" | "jour" | "heure";
export const GROUPEMENTS: readonly Groupement[] = ["total", "vendeur", "territoire", "jour", "heure"];

export interface CognageStat { porteId: string; vendeurId: string; faitLe: Date; statutType: string; aDistance: boolean; lat: number; lng: number }
export interface LeadStat { id: string; vendeurId: string; creeLe: Date; lat: number | null; lng: number | null; rdv: { statut: string }[]; soumissionsEnvoyees: number; ventes: { sousTotal: number }[] }

export interface Kpi {
  cle: string;
  libelle: string;
  portes: number;
  cognages: number;
  contacts: number;
  rdv: number;
  heures: number | null;
  portesParHeure: number | null;
  tauxContact: number | null;
  rdvPour100Portes: number | null;
  rdvFaits: number;
  rdvAbsents: number;
  presenceRdv: number | null;
  soumissionsEnvoyees: number;
  ventes: number;
  montantVentes: number;
  revenuParPorte: number | null;
  cout: number | null;
  coutParRdv: number | null;
  aDistance: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const div = (a: number, b: number, f = 1) => (b > 0 ? r2((a / b) * f) : null);

export function cleJour(d: Date): string {
  const q = partiesQuebec(d);
  return `${q.annee}-${String(q.mois).padStart(2, "0")}-${String(q.jour).padStart(2, "0")}`;
}
export const cleHeure = (d: Date) => String(partiesQuebec(d).heure).padStart(2, "0");

/** Territoire (1er qui contient le point) ou « hors » (pur). */
export function territoireDe(lat: number, lng: number, ts: { id: string; polygone: PolygoneGeo }[]): string {
  return ts.find((t) => polygoneValide(t.polygone) && pointDansPolygone(lng, lat, t.polygone))?.id ?? "hors";
}

/**
 * Agrégation PURE (testée). `heures` et `cout` : par clé de groupe (vendeur, jour…), fournis par l'appelant (pointage,
 * commissions) ; absents → null (« non disponible »).
 */
export function agreger(
  g: Groupement,
  cognages: CognageStat[],
  leads: LeadStat[],
  opts: { libelle?: (cle: string) => string; territoires?: { id: string; polygone: PolygoneGeo }[]; heures?: Map<string, number>; cout?: Map<string, number> } = {},
): Kpi[] {
  const ts = opts.territoires ?? [];
  const cleC = (c: CognageStat) => (g === "total" ? "total" : g === "vendeur" ? c.vendeurId : g === "jour" ? cleJour(c.faitLe) : g === "heure" ? cleHeure(c.faitLe) : territoireDe(c.lat, c.lng, ts));
  const cleL = (l: LeadStat) => (g === "total" ? "total" : g === "vendeur" ? l.vendeurId : g === "jour" ? cleJour(l.creeLe) : g === "heure" ? cleHeure(l.creeLe) : l.lat != null && l.lng != null ? territoireDe(l.lat, l.lng, ts) : "hors");
  const cles = new Set<string>([...cognages.map(cleC), ...leads.map(cleL)]);
  const out: Kpi[] = [];
  for (const cle of cles) {
    const cs = cognages.filter((c) => cleC(c) === cle);
    const ls = leads.filter((l) => cleL(l) === cle);
    const portes = new Set(cs.map((c) => c.porteId)).size;
    const contacts = cs.filter((c) => (TYPES_CONTACT as readonly string[]).includes(c.statutType)).length;
    const rdvs = ls.flatMap((l) => l.rdv);
    const rdv = rdvs.filter((a) => a.statut !== "ANNULE").length;
    const rdvFaits = rdvs.filter((a) => a.statut === "COMPLETE").length;
    const rdvAbsents = rdvs.filter((a) => a.statut === "NO_SHOW").length;
    const ventes = ls.flatMap((l) => l.ventes);
    const montantVentes = r2(ventes.reduce((s, v) => s + v.sousTotal, 0));
    const heures = opts.heures?.get(cle) ?? null;
    const cout = opts.cout?.get(cle) ?? null;
    out.push({
      cle, libelle: opts.libelle?.(cle) ?? cle, portes, cognages: cs.length, contacts, rdv,
      heures: heures == null ? null : r2(heures), portesParHeure: heures == null ? null : div(portes, heures),
      tauxContact: div(contacts, cs.length), rdvPour100Portes: div(rdv, portes, 100),
      rdvFaits, rdvAbsents, presenceRdv: div(rdvFaits, rdvFaits + rdvAbsents),
      soumissionsEnvoyees: ls.reduce((s, l) => s + l.soumissionsEnvoyees, 0), ventes: ventes.length, montantVentes,
      revenuParPorte: div(montantVentes, portes), cout: cout == null ? null : r2(cout), coutParRdv: cout == null ? null : div(cout, rdv),
      aDistance: cs.filter((c) => c.aDistance).length,
    });
  }
  return out.sort((a, b) => (g === "jour" || g === "heure" ? a.cle.localeCompare(b.cle) : b.cognages - a.cognages));
}

export interface FiltresStats { debut: string; fin: string; vendeurId?: string | null; territoireId?: string | null; groupe: Groupement }

const jourValide = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
export function bornes(f: { debut: string; fin: string }): { de: Date; a: Date } | null {
  if (!jourValide(f.debut) || !jourValide(f.fin) || f.debut > f.fin) return null;
  const [y1, m1, d1] = f.debut.split("-").map(Number);
  const [y2, m2, d2] = f.fin.split("-").map(Number);
  const fin = new Date(Date.UTC(y2, m2 - 1, d2 + 1));
  return { de: instantQuebec(y1, m1, d1, 0), a: instantQuebec(fin.getUTCFullYear(), fin.getUTCMonth() + 1, fin.getUTCDate(), 0) };
}

/** Contrat D → F, G (GET /api/pap/stats) et MCP pap_stats. */
export async function statsPap(orgId: string, f: FiltresStats): Promise<{ periode: { debut: string; fin: string }; groupe: Groupement; lignes: Kpi[]; total: Kpi | null } | null> {
  const b = bornes(f);
  if (!b) return null;
  const db = prismaPourOrg(prisma, orgId);
  const territoires = (await db.territoire.findMany({ select: { id: true, nom: true, polygone: true } })).map((t) => ({ id: t.id, nom: t.nom, polygone: t.polygone as unknown as PolygoneGeo }));
  const filtreT = f.territoireId ? territoires.filter((t) => t.id === f.territoireId) : null;

  const cognagesBruts = await db.cognage.findMany({
    where: { faitLe: { gte: b.de, lt: b.a }, ...(f.vendeurId ? { vendeurId: f.vendeurId } : {}) },
    select: { porteId: true, vendeurId: true, faitLe: true, aDistance: true, statut: { select: { type: true } }, porte: { select: { lat: true, lng: true } } },
  });
  let cognages: CognageStat[] = cognagesBruts.map((c) => ({ porteId: c.porteId, vendeurId: c.vendeurId, faitLe: c.faitLe, statutType: c.statut.type, aDistance: c.aDistance, lat: c.porte.lat, lng: c.porte.lng }));
  const leadsBruts = await db.lead.findMany({
    where: { source: "PORTE_A_PORTE", vendeurPapId: f.vendeurId ? f.vendeurId : { not: null }, createdAt: { gte: b.de, lt: b.a } },
    select: { id: true, vendeurPapId: true, createdAt: true, lat: true, lng: true, appointments: { select: { statut: true } }, quotes: { select: { status: true, sousTotal: true } } },
  });
  let leads: LeadStat[] = leadsBruts.map((l) => ({
    id: l.id, vendeurId: l.vendeurPapId!, creeLe: l.createdAt, lat: l.lat, lng: l.lng, rdv: l.appointments,
    soumissionsEnvoyees: l.quotes.filter((q) => q.status !== "BROUILLON").length,
    ventes: l.quotes.filter((q) => q.status === "ACCEPTE").map((q) => ({ sousTotal: Number(q.sousTotal) })),
  }));
  if (filtreT) {
    cognages = cognages.filter((c) => territoireDe(c.lat, c.lng, filtreT) !== "hors");
    leads = leads.filter((l) => l.lat != null && l.lng != null && territoireDe(l.lat, l.lng, filtreT) !== "hors");
  }

  // Heures (quarts → pointage) et coût (heures × coût horaire + commissions) : par vendeur, par jour, ou au total.
  const vendeurs = [...new Set([...cognages.map((c) => c.vendeurId), ...leads.map((l) => l.vendeurId), ...(f.vendeurId ? [f.vendeurId] : [])])];
  const quarts = await db.quartPap.findMany({ where: { vendeurId: { in: vendeurs }, debut: { gte: b.de, lt: b.a } }, select: { vendeurId: true, debut: true, fin: true, timeClockEntryId: true } });
  const entrees = await db.timeClockEntry.findMany({ where: { id: { in: quarts.map((q) => q.timeClockEntryId).filter((x): x is string => !!x) } }, select: { id: true, heuresTravaillees: true, resource: { select: { coutHoraire: true } } } });
  const commissions = await db.commissionPap.findMany({ where: { vendeurId: { in: vendeurs }, statut: { not: "ANNULEE" }, calculeeLe: { gte: b.de, lt: b.a } }, select: { vendeurId: true, montant: true, calculeeLe: true } });
  const heures = new Map<string, number>();
  const cout = new Map<string, number>();
  let coutConnu = true;
  const cleQ = (vendeurId: string, d: Date) => (f.groupe === "vendeur" ? vendeurId : f.groupe === "jour" ? cleJour(d) : "total");
  for (const q of quarts) {
    const e = entrees.find((x) => x.id === q.timeClockEntryId);
    const h = e?.heuresTravaillees != null ? Number(e.heuresTravaillees) : q.fin ? (q.fin.getTime() - q.debut.getTime()) / 3_600_000 : 0;
    const k = cleQ(q.vendeurId, q.debut);
    heures.set(k, (heures.get(k) ?? 0) + h);
    if (e?.resource.coutHoraire == null) coutConnu = false;
    cout.set(k, (cout.get(k) ?? 0) + h * Number(e?.resource.coutHoraire ?? 0));
  }
  for (const c of commissions) {
    const k = cleQ(c.vendeurId, c.calculeeLe);
    cout.set(k, (cout.get(k) ?? 0) + Number(c.montant));
  }
  const parHeuresUtiles = f.groupe === "total" || f.groupe === "vendeur" || f.groupe === "jour";
  const users = await prisma.user.findMany({ where: { id: { in: vendeurs } }, select: { id: true, name: true, email: true } });
  const libelle = (cle: string) =>
    f.groupe === "vendeur" ? users.find((u) => u.id === cle)?.name ?? users.find((u) => u.id === cle)?.email ?? cle
      : f.groupe === "territoire" ? territoires.find((t) => t.id === cle)?.nom ?? "Hors territoire"
        : f.groupe === "heure" ? `${cle} h` : f.groupe === "total" ? "Total" : cle;
  const opts = { libelle, territoires, ...(parHeuresUtiles && !filtreT ? { heures, ...(coutConnu ? { cout } : {}) } : {}) };
  const lignes = agreger(f.groupe, cognages, leads, opts);
  const total = f.groupe === "total" ? null : agreger("total", cognages, leads, { libelle: () => "Total", ...(!filtreT ? { heures: sommer(heures), ...(coutConnu ? { cout: sommer(cout) } : {}) } : {}) })[0] ?? null;
  return { periode: { debut: f.debut, fin: f.fin }, groupe: f.groupe, lignes, total };
}

function sommer(m: Map<string, number>): Map<string, number> {
  return new Map([["total", [...m.values()].reduce((a, b) => a + b, 0)]]);
}
