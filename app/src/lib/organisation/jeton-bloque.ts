import { createHash } from "node:crypto";
import { orgDeLigne } from "./ligne";
import { organisationDisponible } from "./statut";

/**
 * Lien à usage unique (invitation, activation du portail) d'une entreprise SUSPENDUE ou FERMÉE (module 13 R15/R17) :
 * la page affiche « temporairement indisponible ». Jeton mal formé ou inconnu : false (la page dit « lien invalide »).
 */
export async function jetonDEntrepriseBloquee(jeton: string): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{30,64}$/.test(jeton)) return false;
  const org = await orgDeLigne("JetonActivation", "empreinte", createHash("sha256").update(jeton, "utf8").digest("hex"));
  return !!org && !(await organisationDisponible(org));
}
