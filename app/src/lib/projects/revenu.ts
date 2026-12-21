/**
 * REVENU d'un projet (prix de vente avant taxes). Project.budget n'est JAMAIS un revenu : depuis le budget interne
 * (lib/projects/budget.ts) il vaut le coût prévu. Ordre :
 *   a) factures clients du projet (non annulées, hors brouillons), sous-total HT ;
 *   b) sinon soumissions ACCEPTÉES liées au projet, TOUTES additionnées (sous-total = options signées seulement ;
 *      lib/projects/soumissions-signees.ts) + avenants acceptés ;
 *   c) sinon 0, « aucune soumission acceptée ».
 * Facturation PARTIELLE (ex. facture du dépôt de 20 %) : tant que le projet n'est pas terminé et que les factures ne
 * couvrent pas la soumission, le revenu reste celui de la soumission (sinon la marge s'effondrerait en cours de route).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { ordonnerSignees, sommeAuCent, soumissionsSigneesParProjet } from "./soumissions-signees";

const r2 = (v: number) => Math.round(v * 100) / 100;

export interface RevenuProjet {
  montant: number;
  source: "factures" | "soumission" | "aucune";
  /** « factures », « soumission SOU-2026-0106 », « soumissions SOU-… + SOU-… », « soumission SOU-… + 1 avenant », « aucune soumission acceptée ». */
  libelle: string;
  /** Numéro(s) des soumissions acceptées (« SOU-1 + SOU-2 ») ; null sans soumission acceptée. */
  soumission: string | null;
  /** Sous-total HT des soumissions acceptées (somme) + avenants acceptés (null sans soumission acceptée). */
  vendu: number | null;
  /** Total HT facturé à ce jour. */
  facture: number;
}

export interface EntreeRevenu {
  factures: { sousTotal: number; statut: string }[];
  /** Soumissions du projet (toutes les acceptées sont additionnées). */
  soumissions: { id?: string; numero: string; status: string; sousTotal: number; signedAt?: Date | null; createdAt?: Date | null }[];
  /** Soumission du plan de démarrage (nommée en premier). */
  quoteIdDuPlan?: string | null;
  avenants: { montant: number; status: string }[];
  termine: boolean;
}

/** Fonction PURE (testée). */
export function calculerRevenu(e: EntreeRevenu): RevenuProjet {
  const facture = r2(e.factures.filter((f) => f.statut !== "ANNULEE" && f.statut !== "BROUILLON").reduce((s, f) => s + f.sousTotal, 0));
  const acceptees = ordonnerSignees(
    e.soumissions.filter((q) => q.status === "ACCEPTE").map((q, i) => ({ ...q, id: q.id ?? `#${i}`, signedAt: q.signedAt ?? null, createdAt: q.createdAt ?? null })),
    e.quoteIdDuPlan,
  );
  const avenants = e.avenants.filter((a) => a.status === "ACCEPTE");
  const vendu = acceptees.length ? sommeAuCent([...acceptees.map((q) => r2(q.sousTotal)), ...avenants.map((a) => r2(a.montant))]) : null;
  const numeros = acceptees.length ? acceptees.map((q) => q.numero).join(" + ") : null;
  const base = { soumission: numeros, vendu, facture };
  const libelleSoumission = acceptees.length ? `soumission${acceptees.length > 1 ? "s" : ""} ${numeros}${avenants.length ? ` + ${avenants.length} avenant${avenants.length > 1 ? "s" : ""}` : ""}` : "";
  if (facture > 0 && (vendu == null || e.termine || facture >= vendu - 0.01)) return { ...base, montant: facture, source: "factures", libelle: "factures" };
  if (vendu != null) return { ...base, montant: vendu, source: "soumission", libelle: facture > 0 ? `${libelleSoumission} (facturé à ce jour : partiel)` : libelleSoumission };
  return { ...base, montant: 0, source: "aucune", libelle: "aucune soumission acceptée" };
}

/** Revenu de plusieurs projets (une lecture par table). */
export async function revenusProjets(projectIds: string[]): Promise<Map<string, RevenuProjet>> {
  const out = new Map<string, RevenuProjet>();
  if (!projectIds.length) return out;
  const { db } = await prismaOrg();
  const [projets, factures, signees, avenants] = await Promise.all([
    db.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, status: true } }),
    db.invoice.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, sousTotal: true, statut: true } }),
    soumissionsSigneesParProjet(db, projectIds),
    db.changeOrder.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, montant: true, status: true } }),
  ]);
  for (const p of projets) {
    const l = signees.get(p.id) ?? [];
    out.set(p.id, calculerRevenu({
      factures: factures.filter((f) => f.projectId === p.id).map((f) => ({ sousTotal: Number(f.sousTotal), statut: f.statut })),
      soumissions: l.map((q) => ({ id: q.id, numero: q.numero, status: "ACCEPTE", sousTotal: q.sousTotal, signedAt: q.signedAt, createdAt: q.createdAt })),
      quoteIdDuPlan: l[0]?.id ?? null,
      avenants: avenants.filter((a) => a.projectId === p.id).map((a) => ({ montant: Number(a.montant), status: a.status })),
      termine: p.status === "TERMINE",
    }));
  }
  return out;
}

export async function revenuProjet(projectId: string): Promise<RevenuProjet | null> {
  return (await revenusProjets([projectId])).get(projectId) ?? null;
}
