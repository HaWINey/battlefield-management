/**
 * L11-13 : « Annuler » au lieu de « Êtes-vous sûr ? » pour une action RÉVERSIBLE. L'action se fait tout de suite ;
 * un avis offre « Annuler » pendant 6 s, qui appelle l'action inverse.
 *
 * Liste FERMÉE des cas (chacun a déjà son action inverse côté serveur) :
 *  - tâche cochée « fait » ↔ remise « à faire » (`setTodoStatus`, components/todos/todo-list.tsx) ;
 *  - compte du portail sous-traitant désactivé ↔ réactivé (`activerComptePortail`, sous-traitants/[id]/portail-carte.tsx).
 * L'argent, les envois et les suppressions définitives gardent `confirmer()`.
 *
 *   await faireAvecAnnuler({
 *     faire: () => setTodoStatus(id, "FAIT"),
 *     defaire: () => setTodoStatus(id, "A_FAIRE"),
 *     message: "Tâche faite",
 *     apres: () => router.refresh(),
 *   });
 */
import { toast } from "sonner";

export interface ResultatSimple {
  ok: boolean;
  error?: string;
}

/** Ce que l'helper utilise de `toast` (remplaçable dans les tests). */
export interface Avis {
  success: (message: string, options?: { duration?: number; action?: { label: string; onClick: () => void } }) => unknown;
  error: (message: string) => unknown;
}

export const DUREE_ANNULER_MS = 6000;

export interface OptionsAnnuler<R extends ResultatSimple> {
  faire: () => Promise<R>;
  defaire: () => Promise<ResultatSimple>;
  /** Avis après l'action (« Tâche faite », « Compte désactivé »). */
  message: string;
  /** Avis après « Annuler » réussi. */
  messageAnnule?: string;
  /** Après l'action réussie ET après l'annulation réussie (ex. router.refresh). */
  apres?: (r: R) => void;
  surAnnule?: () => void;
  duree?: number;
  avis?: Avis;
}

/**
 * Fait l'action ; si elle réussit, avis avec « Annuler ». Échec : avis d'erreur, rien à annuler. Renvoie le résultat
 * de l'action (l'appelant peut lire ses champs propres, ex. `leadSansSuite`). Un seul « Annuler » par avis.
 */
export async function faireAvecAnnuler<R extends ResultatSimple>(o: OptionsAnnuler<R>): Promise<R> {
  const avis = o.avis ?? toast;
  const r = await o.faire();
  if (!r.ok) {
    avis.error(r.error ?? "Impossible.");
    return r;
  }
  let annule = false;
  avis.success(o.message, {
    duration: o.duree ?? DUREE_ANNULER_MS,
    action: {
      label: "Annuler",
      onClick: () => {
        if (annule) return;
        annule = true;
        void o.defaire().then(
          (d) => {
            if (!d.ok) return void avis.error(d.error ?? "Impossible d'annuler.");
            avis.success(o.messageAnnule ?? "Annulé");
            o.surAnnule?.();
          },
          () => avis.error("Impossible d'annuler."),
        );
      },
    },
  });
  o.apres?.(r);
  return r;
}
