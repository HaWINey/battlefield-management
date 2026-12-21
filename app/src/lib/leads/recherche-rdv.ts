/**
 * L2A-14 — recherche d'un lead pour la création rapide d'un RDV au calendrier : par nom, adresse, contact, courriel ou
 * téléphone (n'importe quel format : on compare les chiffres). Avant, la fenêtre ne proposait que les 100 leads modifiés
 * le plus récemment. Leads de l'organisation active, non archivés ; 20 résultats, les plus récents d'abord.
 */
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";

export interface LeadTrouve {
  id: string;
  title: string;
  /** Ligne de détail : téléphone · ville · étape. */
  detail: string;
}

export const MAX_RESULTATS_RECHERCHE = 20;

/** Filtre Prisma de la recherche (fonction pure). null = requête trop courte. */
export function filtreRechercheLead(requete: string): Prisma.LeadWhereInput | null {
  const q = requete.trim();
  if (q.length < 2) return null;
  const texte = { contains: q, mode: "insensitive" as const };
  const ou: Prisma.LeadWhereInput[] = [
    { title: texte },
    { address: texte },
    { city: texte },
    { contacts: { some: { OR: [{ nom: texte }, { email: texte }] } } },
  ];
  // Téléphone : les 10 derniers chiffres (« 418 555-1234 », « +1 418… » et « 4185551234 » se retrouvent).
  const chiffres = q.replace(/\D/g, "");
  if (chiffres.length >= 4) {
    const fin = chiffres.slice(-10);
    // Lead.phone est en E.164 ; le téléphone d'un contact est gardé tel que saisi (on cherche aussi le texte tapé).
    ou.push({ phone: { contains: fin } }, { contacts: { some: { OR: [{ telephone: { contains: fin } }, { telephone: texte }] } } });
  }
  return { archivedAt: null, OR: ou };
}

export async function chercherLeadsPourRdv(requete: string): Promise<LeadTrouve[]> {
  const where = filtreRechercheLead(requete);
  if (!where) return [];
  const { db } = await prismaOrg();
  const leads = await db.lead.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: MAX_RESULTATS_RECHERCHE,
    select: { id: true, title: true, phone: true, city: true, stage: true },
  });
  return leads.map((l) => ({ id: l.id, title: l.title, detail: [l.phone, l.city, l.stage].filter(Boolean).join(" · ") }));
}
