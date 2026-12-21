/**
 * Identité visuelle de chaque sorte de contact (couleur, icône, rôle en une phrase) —
 * partagée par la page (serveur) et la liste (client). Module neutre.
 */
import { Building2, ClipboardCheck, Handshake, HardHat, Store, type LucideIcon } from "lucide-react";
import type { TypeContact } from "@/lib/ventes/contacts";

export interface ApparenceType {
  icone: LucideIcon;
  /** À quoi sert ce type de contact, en une phrase. */
  role: string;
  /** Pastille d'icône (fond + texte). */
  pastille: string;
  /** Bordure gauche de la rangée. */
  bord: string;
  /** Carte de type sélectionnée. */
  actif: string;
  /** Petit badge texte. */
  badge: string;
}

export const APPARENCE: Record<TypeContact, ApparenceType> = {
  fournisseur: {
    icone: Store,
    role: "Ils vous vendent les matériaux (catalogue et prix)",
    pastille: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200",
    bord: "border-l-emerald-500",
    actif: "border-emerald-500 ring-2 ring-emerald-500/30",
    badge: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200",
  },
  partenaire: {
    icone: Handshake,
    role: "Ils vous réfèrent des clients",
    pastille: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-200",
    bord: "border-l-violet-500",
    actif: "border-violet-500 ring-2 ring-violet-500/30",
    badge: "bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-200",
  },
  soustraitant: {
    icone: HardHat,
    role: "Ils travaillent sur vos chantiers",
    pastille: "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-200",
    bord: "border-l-sky-500",
    actif: "border-sky-500 ring-2 ring-sky-500/30",
    badge: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200",
  },
  rbq: {
    icone: Building2,
    role: "Entreprises de construction à approcher",
    pastille: "bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-200",
    bord: "border-l-orange-500",
    actif: "border-orange-500 ring-2 ring-orange-500/30",
    badge: "bg-orange-100 text-orange-900 dark:bg-orange-900/40 dark:text-orange-200",
  },
  permis: {
    icone: ClipboardCheck,
    role: "Adresses où des travaux s'en viennent",
    pastille: "bg-teal-100 text-teal-700 dark:bg-teal-900/50 dark:text-teal-200",
    bord: "border-l-teal-500",
    actif: "border-teal-500 ring-2 ring-teal-500/30",
    badge: "bg-teal-100 text-teal-900 dark:bg-teal-900/40 dark:text-teal-200",
  },
};
