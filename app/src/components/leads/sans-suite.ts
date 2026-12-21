/**
 * Tâche d'un lead cochée et plus rien de prévu pour lui (phase 3 des relances, 2026-12-05) : avis avec un bouton
 * « Prévoir la suite » qui ouvre la fiche (carte Plan de suivi : rappel, relances, Plus tard, Perdu).
 */
import { toast } from "sonner";

export function avertirSansSuite(r: { leadSansSuite?: { id: string; titre: string } } | null | undefined, ouvrir: (href: string) => void): void {
  const l = r?.leadSansSuite;
  if (!l) return;
  toast.warning(`${l.titre} n'a plus aucun suivi prévu.`, {
    description: "Choisis la suite : rappel, relances, Plus tard ou Perdu.",
    duration: 15_000,
    action: { label: "Prévoir la suite", onClick: () => ouvrir(`/leads/${l.id}`) },
  });
}
