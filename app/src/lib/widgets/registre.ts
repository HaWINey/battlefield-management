/**
 * Widgets (vague 18) — REGISTRE : assemble les catalogues par catégorie et dit quels widgets un rôle peut poser.
 * Module sans accès à la base (les chargeurs, eux, lisent par `ctx.db` quand on les appelle).
 */
import type { Role } from "@prisma/client";
import { estCleFonction, type Droits } from "@/lib/acces/fonctions";
import type { DefinitionWidget } from "./types";
export { LIBELLES_CATEGORIES } from "./aides";
import { WIDGETS_TERRAIN } from "./catalogue/terrain";
import { WIDGETS_VENTES } from "./catalogue/ventes";
import { WIDGETS_PROJETS } from "./catalogue/projets";
import { WIDGETS_ARGENT } from "./catalogue/argent";
import { WIDGETS_DIVERS } from "./catalogue/divers";

export const WIDGETS: readonly DefinitionWidget[] = [...WIDGETS_TERRAIN, ...WIDGETS_VENTES, ...WIDGETS_PROJETS, ...WIDGETS_ARGENT, ...WIDGETS_DIVERS];

const PAR_ID: ReadonlyMap<string, DefinitionWidget> = new Map(WIDGETS.map((w) => [w.id, w]));

export function widgetParId(id: string): DefinitionWidget | undefined {
  return PAR_ID.get(id);
}

/** Rôles qui n'ont JAMAIS de widget (portail du sous-traitant, appli du vendeur porte-à-porte). */
export const ROLES_SANS_WIDGET: readonly Role[] = ["SOUS_TRAITANT", "VENDEUR_PAP"];

/**
 * Le rôle peut-il poser / lire ce widget, avec ces droits du forfait ? SUPERADMIN a ce qu'ADMIN a (comme requireRole).
 * Fonction du forfait : doit être INCLUSE (une clé inconnue = refus, fermé par défaut).
 */
export function widgetPermis(w: DefinitionWidget, role: Role, droits: Pick<Droits, "features"> | null): boolean {
  if (ROLES_SANS_WIDGET.includes(role)) return false;
  const roleOk = w.roles.includes(role) || (role === "SUPERADMIN" && w.roles.includes("ADMIN"));
  if (!roleOk) return false;
  // Jamais d'argent pour le terrain, même si un catalogue se trompe de rôles.
  if (w.categorie === "argent" && role === "FIELD") return false;
  if (w.fonction) {
    if (!estCleFonction(w.fonction)) return false;
    if (!droits || droits.features[w.fonction] !== true) return false;
  }
  return true;
}

/** Widgets que le rôle peut poser (ordre du registre). */
export function widgetsPermis(role: Role, droits: Pick<Droits, "features"> | null): DefinitionWidget[] {
  return WIDGETS.filter((w) => widgetPermis(w, role, droits));
}
