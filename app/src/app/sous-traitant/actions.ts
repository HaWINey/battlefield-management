"use server";

import { prismaDeLigne } from "@/lib/organisation/ligne";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { organisationDisponible, resultatIndisponible } from "@/lib/organisation/statut";
import { verifierSousTraitant } from "@/lib/sous-traitants/liens-prix";
import { annulerDemandePrix, journaliserSt } from "@/lib/sous-traitants/demande-prix";

/**
 * Désabonnement (LCAP) depuis le lien signé du courriel.
 * Audit 2e organisation (C2) : tout se fait dans la compagnie de la fiche (relances annulées et journal de CETTE
 * compagnie), jamais dans l'organisation implicite. Fiche inconnue : « lien invalide », sans repli.
 */
export async function desabonnerSousTraitant(id: string, sig: string): Promise<{ ok: boolean; error?: string }> {
  if (!verifierSousTraitant(id, sig)) return { ok: false, error: "Lien invalide." };
  const ligne = await prismaDeLigne("SousTraitant", "id", id); // organisation de la fiche du lien signé
  if (!ligne) return { ok: false, error: "Lien invalide." };
  const { db, orgId } = ligne;
  if (!(await organisationDisponible(orgId))) return resultatIndisponible(); // module 13 R15/R17
  return avecOrganisation(orgId, async () => {
    const st = await db.sousTraitant.findUnique({ where: { id }, select: { id: true, emailOptOut: true } });
    if (!st) return { ok: false, error: "Lien invalide." };
    if (!st.emailOptOut) {
      await db.sousTraitant.update({ where: { id }, data: { emailOptOut: true } });
      const n = await annulerDemandePrix(id);
      await journaliserSt(id, `Désabonnement par le lien du courriel${n ? ` — ${n} relance(s) arrêtée(s)` : ""}`);
    }
    return { ok: true };
  });
}
