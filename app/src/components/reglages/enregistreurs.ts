import type { Valeurs } from "@/lib/reglages/modifications";
import { enregistrerEntreprise } from "@/app/(app)/admin/entreprise/actions";
import { enregistrerMarque } from "@/app/(app)/parametres/marque/actions";

/**
 * « Enregistrer tout » (lot R3) : pour chaque onglet formulaire, l'action serveur EXISTANTE qui l'enregistre (elle
 * valide, journalise et rafraîchit comme avant). Registre fixe : une section quittée (onglet démonté) ou reprise de
 * l'onglet du navigateur s'enregistre aussi. Nouvel onglet formulaire = une ligne ici + `useValeursSection`.
 */
export type Enregistreur = (valeurs: Valeurs) => Promise<{ ok: boolean; error?: string }>;

function versFormData(v: Valeurs): FormData {
  const fd = new FormData();
  for (const [k, x] of Object.entries(v)) fd.set(k, x);
  return fd;
}

export const ENREGISTREURS: Record<string, Enregistreur> = {
  entreprise: (v) => enregistrerEntreprise(versFormData(v)),
  marque: (v) => enregistrerMarque(versFormData(v)),
};
