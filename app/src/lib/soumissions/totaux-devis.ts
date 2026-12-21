/**
 * Plan 24 : total STOCKÉ d'une soumission non signée = configuration recommandée (jamais la somme de toutes les
 * options), pour que listes, pipeline, statistiques et contrat lisent le bon montant. Signée : rien ne change (le
 * montant signé est déjà en place). Devis simple, une seule ligne ou forfait : rien ne change non plus.
 */
import { contexteOptions, avecChoixParRoles } from "./selection-publique";
import { calculerMontants } from "./montants";

type DbDevis = {
  quote: {
    findUnique: (a: { where: { id: string }; select: Record<string, unknown> }) => Promise<unknown>;
    update: (a: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
  };
};

interface QuoteLue {
  signedAt: Date | null;
  aiDraft: unknown;
  lignes: { id: string; description: string; montant: unknown; role: "BASE" | "CHOIX" | "AJOUT" | null; groupe: string | null; requiert: number[]; parDefaut: boolean }[];
}

/** Recalcule et écrit le total stocké ; renvoie les totaux écrits (null = rien à changer). */
export async function recalculerTotauxDevis(db: DbDevis, quoteId: string): Promise<{ sousTotal: number; tps: number; tvq: number; total: number } | null> {
  const q = (await db.quote.findUnique({
    where: { id: quoteId },
    select: { signedAt: true, aiDraft: true, lignes: { orderBy: { ordre: "asc" }, select: { id: true, description: true, montant: true, role: true, groupe: true, requiert: true, parDefaut: true } } },
  })) as QuoteLue | null;
  if (!q || q.signedAt) return null;
  const c = contexteOptions(q.lignes, q.aiDraft);
  if (!avecChoixParRoles(c)) return null;
  const r = calculerMontants(c.lignes, { structure: c.structure, recommandee: c.recommandee, versements: c.versements, rabais: c.rabais }).recommande;
  const t = { sousTotal: r.ht, tps: r.tps, tvq: r.tvq, total: r.ttc };
  await db.quote.update({ where: { id: quoteId }, data: t });
  return t;
}

/** Numéro « Option N » d'une description (null sinon). */
export const numeroOption = (description: string): number | null => {
  const m = /^option\s*(\d+)\b/i.exec(description);
  return m ? Number(m[1]) : null;
};
