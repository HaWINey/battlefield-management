/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §5, T2.7) — règles de sollicitation par ville (ReglementMunicipal, table de la
 * PLATEFORME). Toute modification des règles remet la ville « A_VERIFIER » (bloquée) : seul un « Confirmer » explicite
 * (qui et quand, journalisé) la rouvre.
 */
import { prisma } from "@/lib/prisma";
import { assurerReglements } from "./gardes";

export interface VilleVue {
  codeMunicipalite: string;
  ville: string;
  etat: string;
  permisRequis: boolean;
  dureePermisJours: number | null;
  jours: number[];
  heureDebut: string;
  heureFin: string;
  lienRole: string | null;
  lienRoleDirect: boolean;
  lienReglement: string | null;
  notes: string | null;
  confirmeParId: string | null;
  confirmeLe: string | null;
}

export interface VilleEntree {
  ville?: string;
  permisRequis?: boolean;
  dureePermisJours?: number | null;
  jours?: number[];
  heureDebut?: string;
  heureFin?: string;
  lienRole?: string | null;
  lienRoleDirect?: boolean;
  lienReglement?: string | null;
  notes?: string | null;
}

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Validation (pure) : message d'erreur ou null. */
export function validerVille(e: VilleEntree): string | null {
  if (e.ville !== undefined && !e.ville.trim()) return "Nom de la ville requis.";
  if (e.jours && (!e.jours.length || e.jours.some((j) => !Number.isInteger(j) || j < 0 || j > 6))) return "Jours invalides (0 = dimanche … 6 = samedi).";
  if (e.heureDebut !== undefined && !HM.test(e.heureDebut)) return "Heure de début invalide (HH:MM).";
  if (e.heureFin !== undefined && !HM.test(e.heureFin)) return "Heure de fin invalide (HH:MM).";
  if (e.heureDebut && e.heureFin && e.heureDebut >= e.heureFin) return "La plage doit finir après son début.";
  for (const u of [e.lienRole, e.lienReglement]) if (u && !/^https:\/\//.test(u)) return "Les liens doivent commencer par https://.";
  if (e.dureePermisJours != null && !(Number.isInteger(e.dureePermisJours) && e.dureePermisJours > 0 && e.dureePermisJours <= 3650)) return "Durée du permis invalide.";
  return null;
}

const vue = (r: Awaited<ReturnType<typeof prisma.reglementMunicipal.findMany>>[number]): VilleVue => ({
  codeMunicipalite: r.codeMunicipalite, ville: r.ville, etat: r.etat, permisRequis: r.permisRequis, dureePermisJours: r.dureePermisJours,
  jours: r.jours, heureDebut: r.heureDebut, heureFin: r.heureFin, lienRole: r.lienRole, lienRoleDirect: r.lienRoleDirect,
  lienReglement: r.lienReglement, notes: r.notes, confirmeParId: r.confirmeParId, confirmeLe: r.confirmeLe?.toISOString() ?? null,
});

export async function listerVilles(): Promise<VilleVue[]> {
  await assurerReglements();
  return (await prisma.reglementMunicipal.findMany({ orderBy: { ville: "asc" } })).map(vue);
}

export async function ajouterVille(code: string, ville: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^\d{5}$/.test(code)) return { ok: false, error: "Code géographique invalide (5 chiffres, MAMH)." };
  if (!ville.trim()) return { ok: false, error: "Nom de la ville requis." };
  const r = await prisma.reglementMunicipal.createMany({ data: [{ codeMunicipalite: code, ville: ville.trim().slice(0, 120), etat: "A_VERIFIER" }], skipDuplicates: true });
  return r.count ? { ok: true } : { ok: false, error: "Cette ville est déjà inscrite." };
}

/** Modifie les règles : la ville redevient « A_VERIFIER » (à reconfirmer). */
export async function modifierVille(code: string, e: VilleEntree): Promise<{ ok: true } | { ok: false; error: string }> {
  const invalide = validerVille(e);
  if (invalide) return { ok: false, error: invalide };
  const avant = await prisma.reglementMunicipal.findUnique({ where: { codeMunicipalite: code } });
  if (!avant) return { ok: false, error: "Ville inconnue." };
  const debut = e.heureDebut ?? avant.heureDebut;
  const fin = e.heureFin ?? avant.heureFin;
  if (debut >= fin) return { ok: false, error: "La plage doit finir après son début." };
  await prisma.reglementMunicipal.update({
    where: { codeMunicipalite: code },
    data: {
      ...(e.ville !== undefined ? { ville: e.ville.trim().slice(0, 120) } : {}),
      ...(e.permisRequis !== undefined ? { permisRequis: e.permisRequis } : {}),
      ...(e.dureePermisJours !== undefined ? { dureePermisJours: e.dureePermisJours } : {}),
      ...(e.jours ? { jours: [...new Set(e.jours)].sort() } : {}),
      heureDebut: debut,
      heureFin: fin,
      ...(e.lienRole !== undefined ? { lienRole: e.lienRole } : {}),
      ...(e.lienRoleDirect !== undefined ? { lienRoleDirect: e.lienRoleDirect } : {}),
      ...(e.lienReglement !== undefined ? { lienReglement: e.lienReglement } : {}),
      ...(e.notes !== undefined ? { notes: e.notes?.slice(0, 2000) ?? null } : {}),
      etat: "A_VERIFIER",
      confirmeParId: null,
      confirmeLe: null,
    },
  });
  return { ok: true };
}

/** Confirme les règles de la ville (porte légale franchie) : la ville est ouverte aux vendeurs. */
export async function confirmerVille(code: string, parId: string, maintenant = new Date()): Promise<{ ok: true; ville: string } | { ok: false; error: string }> {
  const r = await prisma.reglementMunicipal.findUnique({ where: { codeMunicipalite: code }, select: { ville: true } });
  if (!r) return { ok: false, error: "Ville inconnue." };
  await prisma.reglementMunicipal.update({ where: { codeMunicipalite: code }, data: { etat: "CONFIRME", confirmeParId: parId, confirmeLe: maintenant } });
  return { ok: true, ville: r.ville };
}

/** Remet une ville « à vérifier » (bloquée). */
export async function bloquerVille(code: string): Promise<boolean> {
  return (await prisma.reglementMunicipal.updateMany({ where: { codeMunicipalite: code }, data: { etat: "A_VERIFIER", confirmeParId: null, confirmeLe: null } })).count === 1;
}
