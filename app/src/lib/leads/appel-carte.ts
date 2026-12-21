/**
 * L4-02 (reste) — Bouton « Appeler » sur les CARTES du tableau des leads : ce que la fenêtre « Résultat de l'appel »
 * (components/leads/resultat-appel.tsx, la même que sur la fiche et dans la file du jour) doit savoir de chaque lead.
 * Mêmes champs que la fiche (`leads/[id]/page.tsx`) et la file (`file/donnees.ts`), lus en une seule requête de plus
 * pour tout le tableau (dernier texto parti par lead).
 *
 * Pas de bouton (null) : aucun numéro, ou lead signé / en chantier / fini / perdu (plus rien à appeler pour vendre).
 */
import type { LeadStage } from "@prisma/client";
import type { LeadAppel } from "@/components/leads/resultat-appel";
import { prismaOrg } from "@/lib/organisation/db";
import { prenomDe } from "./modeles-texto";
import { ETAPES_SANS_PROCHAIN_PAS } from "./prochain-pas";

/** Ce que la page du tableau a déjà lu de chaque lead. */
export interface LeadPourCarte {
  id: string;
  title: string;
  phone: string | null;
  stage: LeadStage;
  optOut: boolean;
  address: string | null;
  city: string | null;
  /** Contacts du lead, le principal en premier (le tableau n'en lit qu'un). */
  contacts: { nom: string | null; email: string | null }[];
  categorieTravaux: { libelle: string } | null;
}

/** Infos de la fenêtre « Résultat de l'appel » pour une carte (code pur) ; null = pas de bouton Appeler. */
export function infoAppelCarte(
  l: LeadPourCarte,
  o: { appelsSansReponse: number; signature: string; dernierTextoSortant: string | null },
): LeadAppel | null {
  if (!l.phone?.trim() || ETAPES_SANS_PROCHAIN_PAS.includes(l.stage)) return null;
  return {
    id: l.id,
    nom: l.title,
    telephone: l.phone,
    etape: l.stage,
    appelsSansReponse: o.appelsSansReponse,
    prenom: prenomDe(l.contacts[0]?.nom),
    typeTravaux: l.categorieTravaux?.libelle ?? null,
    signature: o.signature,
    optOut: l.optOut,
    dernierTextoSortant: o.dernierTextoSortant,
    hasEmail: l.contacts.some((c) => !!c.email),
    defaultEndroit: [l.address, l.city].filter(Boolean).join(", "),
  };
}

/** Dernier texto parti par lead (ISO) : pas de nouveau texto proposé dans les 24 h (règle de la fenêtre). */
export async function derniersTextosSortants(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { db } = await prismaOrg();
  // GROUP BY en base (tout le tableau d'un coup), pas un `distinct` Prisma qui ramènerait chaque texto.
  const textos = await db.leadMessage.groupBy({
    by: ["leadId"],
    where: { leadId: { in: ids }, direction: "OUTBOUND", channel: { not: "EMAIL" } },
    _max: { createdAt: true },
  });
  const res = new Map<string, string>();
  for (const t of textos) if (t._max.createdAt) res.set(t.leadId, t._max.createdAt.toISOString());
  return res;
}
