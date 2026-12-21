/**
 * L9-10 (vague 22) — carte « Avant de commencer » (composant serveur) : lit les conditions du projet et les passe à la
 * carte interactive. Échec de lecture = carte masquée (journalisé), la fiche reste lisible.
 */
import { ignorerErreur } from "@/lib/journal";
import { lireConditionsDebut } from "@/lib/projects/conditions-debut-serveur";
import { ConditionsDebut } from "./conditions-debut";

export async function CarteConditionsDebut({ projectId, peutModifier }: { projectId: string; peutModifier: boolean }) {
  const d = await lireConditionsDebut(projectId).catch((e: unknown) => {
    ignorerErreur("conditions-debut")(e);
    return null;
  });
  if (!d) return null;
  return <ConditionsDebut projectId={projectId} conditions={d.conditions} resume={d.resume} suggerees={d.suggerees} documents={d.documents} peutModifier={peutModifier} />;
}
