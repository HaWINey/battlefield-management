/**
 * Choix du prix des options sur la page de signature pour UNE soumission (null = réglage de l'entreprise).
 * Sans session : appelé par l'action du CRM et par les outils du connecteur (generer / regenerer_soumission).
 * Ne touche QU'À `affichagePrixOptions` : ni statut, ni lien, ni lignes, ni PDF.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { LIBELLE_AFFICHAGE_PRIX, lireAffichagePrix, type AffichagePrix } from "@/lib/soumission-affichage-prix";

const nom = (v: AffichagePrix | null) => (v ? LIBELLE_AFFICHAGE_PRIX[v] : "réglage de l'entreprise");

export async function fixerAffichagePrixDevis(
  user: { id: string; name?: string | null },
  quoteId: string,
  saisie: unknown,
): Promise<{ ok: true; id: string; affichagePrixOptions: AffichagePrix | null; leadId: string | null } | { ok: false; error: string }> {
  const lu = lireAffichagePrix(saisie);
  if ("erreur" in lu) return { ok: false, error: lu.erreur };
  const { db } = await prismaOrg();
  const avant = await db.quote.findUnique({ where: { id: quoteId }, select: { numero: true, affichagePrixOptions: true, leadId: true } });
  if (!avant) return { ok: false, error: "Devis introuvable." };
  if ((avant.affichagePrixOptions ?? null) !== lu.valeur) {
    await db.quote.update({ where: { id: quoteId }, data: { affichagePrixOptions: lu.valeur } });
    await recordAudit({
      entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user,
      summary: `Prix des options sur la page de signature de ${avant.numero} : ${nom(avant.affichagePrixOptions)} → ${nom(lu.valeur)}`,
      changes: { affichagePrixOptions: { from: avant.affichagePrixOptions ?? "—", to: lu.valeur ?? "—" } },
    });
  }
  return { ok: true, id: quoteId, affichagePrixOptions: lu.valeur, leadId: avant.leadId };
}
