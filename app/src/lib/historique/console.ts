/**
 * Console de la plateforme — fiche entreprise, onglet « Historique » (lot H7) : état de la fonction import_historique,
 * pages et $ consommés sur l'enveloppe, lots en pause, et « Recharger l'enveloppe » (+ pages, + $ US).
 *
 * Une recharge relève les limites cumulatives de l'entreprise (surcharge `historiquePages` / `historiqueBudgetUsd`,
 * journalisée dans le journal de l'entreprise par definirSurcharge) puis relance le plus ancien lot en pause (un seul
 * lot en analyse à la fois) : le job revérifie l'enveloppe lui-même. Réservé à la plateforme (actions « plateforme »).
 */
import { prisma } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { droitsDe } from "@/lib/acces/droits";
import { etatFonction } from "@/lib/acces/garde";
import { enveloppesHistorique } from "@/lib/acces/quotas";
import { AdministrationAccesRefusee, definirSurcharge, type Auteur } from "@/lib/acces/administration";
import { planifierExtraction } from "./extraction";

export const MAX_RECHARGE_PAGES = 100_000;
export const MAX_RECHARGE_USD = 1_000;

export interface Recharge { pages: number; usd: number; motif?: string | null }

/** Nouvelles limites après une recharge (fonction PURE) ; refus lisible si la recharge est invalide. */
export function limitesApresRecharge(actuelles: { pages: number | null; usd: number | null }, r: Recharge): { pages: number | null; usd: number | null } {
  const pages = Number(r.pages) || 0, usd = Number(r.usd) || 0;
  if (!Number.isInteger(pages) || pages < 0 || pages > MAX_RECHARGE_PAGES) throw new AdministrationAccesRefusee(`Pages : un entier entre 0 et ${MAX_RECHARGE_PAGES}.`);
  if (!Number.isFinite(usd) || usd < 0 || usd > MAX_RECHARGE_USD) throw new AdministrationAccesRefusee(`Montant : entre 0 et ${MAX_RECHARGE_USD} $ US.`);
  if (pages === 0 && usd === 0) throw new AdministrationAccesRefusee("Indiquez des pages ou un montant à ajouter.");
  if (pages > 0 && actuelles.pages === null) throw new AdministrationAccesRefusee("Pages : cette entreprise n'a aucune limite de pages, rien à recharger.");
  if (usd > 0 && actuelles.usd === null) throw new AdministrationAccesRefusee("Montant : cette entreprise n'a aucune limite d'enveloppe IA, rien à recharger.");
  return {
    pages: actuelles.pages === null ? null : actuelles.pages + pages,
    usd: actuelles.usd === null ? null : Math.round((actuelles.usd + usd) * 100) / 100,
  };
}

/** État de la fonction et de l'enveloppe d'une entreprise pour la console. */
export async function etatHistoriqueConsole(orgId: string) {
  const d = prismaPourOrg(prisma, orgId);
  const [etat, env, lots, documents, acceptees, aRevoir, surcharge] = await Promise.all([
    etatFonction("import_historique", orgId),
    enveloppesHistorique(orgId),
    d.importHistorique.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" }, select: { id: true, nom: true, statut: true, raisonPause: true, coutReelUsd: true, createdAt: true } }),
    d.documentHistorique.count({ where: { organizationId: orgId } }),
    d.propositionHistorique.count({ where: { organizationId: orgId, statut: "ACCEPTEE" } }),
    d.propositionHistorique.count({ where: { organizationId: orgId, statut: "A_REVOIR" } }),
    d.organizationEntitlement.findUnique({ where: { organizationId_cle: { organizationId: orgId, cle: "import_historique" } }, select: { valeur: true, motif: true } }),
  ]);
  const parStatut: Record<string, number> = {};
  for (const l of lots) parStatut[l.statut] = (parStatut[l.statut] ?? 0) + 1;
  const pct = (u: number, l: number | null) => (l === null || l <= 0 ? null : Math.round((u / l) * 1000) / 10);
  return {
    etat, activeParSurcharge: surcharge ? surcharge.valeur === true : null, motifSurcharge: surcharge?.motif ?? null,
    enveloppe: { ...env, pagesPct: pct(env.pagesUtilisees, env.pagesLimite), coutPct: pct(env.coutUtiliseUsd, env.budgetUsd) },
    lots: lots.length, parStatut, enPause: lots.filter((l) => l.statut === "EN_PAUSE").map((l) => ({ id: l.id, nom: l.nom, raison: l.raisonPause })),
    documents, acceptees, aRevoir,
  };
}

/**
 * Recharge l'enveloppe (pages et/ou $ US) : nouvelles limites en surcharge (journalisées avec le motif), puis reprise
 * du plus ancien lot en pause s'il n'y a pas déjà un lot en analyse. Renvoie les nouvelles limites et le lot repris.
 */
export async function rechargerEnveloppe(orgId: string, r: Recharge, par: Auteur): Promise<{ pages: number | null; usd: number | null; lotRepris: string | null }> {
  const lim = (await droitsDe(orgId)).limites;
  const apres = limitesApresRecharge({ pages: lim.historiquePages, usd: lim.historiqueBudgetUsd }, r);
  const motif = [`Recharge de l'enveloppe d'import :${r.pages ? ` +${r.pages} pages` : ""}${r.usd ? ` +${r.usd} $ US` : ""}`, r.motif?.trim()].filter(Boolean).join(" — ").slice(0, 300);
  if (r.pages) await definirSurcharge(orgId, "historiquePages", apres.pages, motif, par);
  if (r.usd) await definirSurcharge(orgId, "historiqueBudgetUsd", apres.usd, motif, par);
  const d = prismaPourOrg(prisma, orgId);
  let lotRepris: string | null = null;
  const actif = await d.importHistorique.count({ where: { organizationId: orgId, statut: { in: ["EN_ATTENTE", "EN_ANALYSE"] } } });
  if (!actif) {
    const lot = await d.importHistorique.findFirst({ where: { organizationId: orgId, statut: "EN_PAUSE" }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (lot && (await planifierExtraction(orgId, lot.id)).enAttente > 0) lotRepris = lot.id;
  }
  journal.info("[historique] enveloppe rechargée", { orgId, pages: r.pages, usd: r.usd, apres, lotRepris, par: par.id });
  return { ...apres, lotRepris };
}
