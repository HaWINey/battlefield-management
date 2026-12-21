/**
 * Données de la page « Ventes & partenaires » : les 4 tables de contacts d'affaires
 * converties en ContactAffaires (lib/ventes/contacts.ts). Lecture seule.
 */
import type { LeadEntreprise, PermisSignal, Prisma, Referrer, Role, SousTraitant, Vendor } from "@prisma/client";
import { libelleTypeFournisseur } from "@/lib/fournisseurs/types";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { signalParCle } from "@/lib/scrapers/permis-signaux";
import { metiersPourCodes } from "@/lib/scrapers/rbq-metiers";
import { ETAPES_PARTENAIRE } from "@/lib/partenaires/gabarits";
import { TYPE_JOB_PARTENAIRE } from "@/lib/actions/partenaire-followup";
import { etapeDe, type ContactAffaires } from "@/lib/ventes/contacts";

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

// Vitesse (passe 2) : seules les colonnes utiles à la liste sont lues (avant : 5 tables entières). Les fiches complètes
// des formulaires de modification sont lues à part, pour les seules rangées affichées (fichesVisibles).
const CHAMPS_RBQ = { id: true, companyName: true, aiSegment: true, rbqSubcategories: true, phone: true, email: true, city: true, status: true, aiScore: true, createdAt: true, aiNotes: true } satisfies Prisma.LeadEntrepriseSelect;
const CHAMPS_PERMIS = { id: true, signal: true, latitude: true, longitude: true, adresse: true, codePostal: true, arrondissement: true, statut: true, dateDelivrance: true, leadId: true, raison: true, numero: true, notes: true } satisfies Prisma.PermisSignalSelect;
const CHAMPS_PARTENAIRE = { id: true, nom: true, type: true, agence: true, phone: true, email: true, ville: true, statut: true, rappelContactAt: true, dernierContactAt: true, createdAt: true, emailOptOut: true, notes: true, interesseMessage: true } satisfies Prisma.ReferrerSelect;
const CHAMPS_SOUS_TRAITANT = { id: true, nom: true, specialite: true, contactNom: true, phone: true, email: true, ville: true, statut: true, rappelContactAt: true, dernierContactAt: true, createdAt: true, emailOptOut: true, tarifs: true, notes: true } satisfies Prisma.SousTraitantSelect;
const CHAMPS_FOURNISSEUR = { id: true, nom: true, actif: true, source: true, typeFournisseur: true, telephone: true, courriel: true, ville: true, createdAt: true, notes: true } satisfies Prisma.VendorSelect;
type LigneRbq = Pick<LeadEntreprise, keyof typeof CHAMPS_RBQ>;
type LignePermis = Pick<PermisSignal, keyof typeof CHAMPS_PERMIS>;
type LignePartenaire = Pick<Referrer, keyof typeof CHAMPS_PARTENAIRE>;
type LigneSousTraitant = Pick<SousTraitant, keyof typeof CHAMPS_SOUS_TRAITANT>;
type LigneFournisseur = Pick<Vendor, keyof typeof CHAMPS_FOURNISSEUR>;

export function contactDeRbq(r: LigneRbq): ContactAffaires {
  const metiers = metiersPourCodes(r.rbqSubcategories);
  return {
    cle: `rbq:${r.id}`, type: "rbq", id: r.id, nom: r.companyName,
    detail: [r.aiSegment, metiers.slice(0, 2).join(", ")].filter(Boolean).join(" · ") || null,
    telephone: r.phone, courriel: r.email, ville: r.city, statut: r.status, etape: etapeDe("rbq", r.status),
    score: r.aiScore, relanceAt: null, dernierContactAt: null, depuis: r.createdAt.toISOString(),
    campagnable: !!r.email && r.status !== "REJECTED",
    href: `/admin/leads/${r.id}`, carte: null, suivi: null, notes: r.aiNotes,
  };
}

export function contactDePermis(p: LignePermis): ContactAffaires {
  const s = signalParCle(p.signal);
  const q = p.latitude && p.longitude ? `${p.latitude},${p.longitude}` : encodeURIComponent(`${p.adresse} ${p.codePostal ?? ""}`);
  return {
    cle: `permis:${p.id}`, type: "permis", id: p.id, nom: p.adresse.replace(/, Québec$/, ""),
    detail: [s?.libelle ?? p.signal, s ? `à offrir : ${s.services}` : null].filter(Boolean).join(" · "),
    telephone: null, courriel: null, ville: [p.arrondissement, p.codePostal].filter(Boolean).join(" · ") || "Québec",
    statut: p.statut, etape: etapeDe("permis", p.statut), score: s?.score ?? null,
    relanceAt: null, dernierContactAt: null, depuis: p.dateDelivrance.toISOString(), campagnable: false,
    href: p.leadId ? `/leads/${p.leadId}` : null,
    carte: `https://www.google.com/maps/search/?api=1&query=${q}`, suivi: null,
    notes: [p.raison, `permis ${p.numero}`, p.notes].filter(Boolean).join(" · "),
  };
}

export function contactDePartenaire(r: LignePartenaire, suivi: string | null, entente: ContactAffaires["entente"] = null): ContactAffaires {
  return {
    cle: `partenaire:${r.id}`, type: "partenaire", id: r.id, nom: r.nom,
    detail: [r.type, r.agence].filter(Boolean).join(" · ") || null,
    telephone: r.phone, courriel: r.email, ville: r.ville, statut: r.statut, etape: etapeDe("partenaire", r.statut),
    score: null, relanceAt: iso(r.rappelContactAt), dernierContactAt: iso(r.dernierContactAt), depuis: r.createdAt.toISOString(),
    campagnable: !!r.email && !r.emailOptOut && r.statut !== "INACTIF",
    href: null, carte: null, suivi, notes: [r.notes, r.interesseMessage].filter(Boolean).join(" · ") || null,
    refus: r.emailOptOut ? "stop" : r.statut === "INACTIF" ? "pas_interesse" : null,
    entente,
  };
}

export function contactDeSousTraitant(r: LigneSousTraitant): ContactAffaires {
  return {
    cle: `soustraitant:${r.id}`, type: "soustraitant", id: r.id, nom: r.nom,
    detail: [r.specialite, r.contactNom].filter(Boolean).join(" · ") || null,
    telephone: r.phone, courriel: r.email, ville: r.ville, statut: r.statut, etape: etapeDe("soustraitant", r.statut),
    score: null, relanceAt: iso(r.rappelContactAt), dernierContactAt: iso(r.dernierContactAt), depuis: r.createdAt.toISOString(),
    campagnable: !!r.email && !r.emailOptOut && r.statut !== "INACTIF",
    // Clic sur le nom → fiche du sous-traitant (infos, prix, documents, échanges) — L'admin, 2026-11-08.
    href: `/sous-traitants/${r.id}`, carte: null, suivi: null, notes: [r.tarifs, r.notes].filter(Boolean).join(" · ") || null,
  };
}

/** Fournisseur de matériaux (fiche Vendor) : statut dérivé — inactif, trouvé par Google (pas encore utilisé), ou actuel. */
export function contactDeFournisseur(v: LigneFournisseur, nbProduits: number): ContactAffaires {
  const statut = !v.actif ? "INACTIF" : v.source === "GOOGLE" ? "NOUVEAU" : "ACTIF";
  return {
    cle: `fournisseur:${v.id}`, type: "fournisseur", id: v.id, nom: v.nom,
    detail: [libelleTypeFournisseur(v.typeFournisseur), nbProduits ? `${nbProduits} produit${nbProduits > 1 ? "s" : ""} au catalogue` : null].filter(Boolean).join(" · "),
    telephone: v.telephone, courriel: v.courriel, ville: v.ville, statut, etape: etapeDe("fournisseur", statut),
    score: null, relanceAt: null, dernierContactAt: null, depuis: v.createdAt.toISOString(),
    campagnable: false,
    href: `/fournisseurs/${v.id}`, carte: null, suivi: null, notes: v.notes,
  };
}

export interface DonneesVentes {
  contacts: ContactAffaires[];
  typesPartenaires: string[];
  specialites: string[];
}

export async function chargerVentes(role: Role): Promise<DonneesVentes> {
  const { db } = await prismaOrg();
  const admin = role === "SUPERADMIN" || role === "ADMIN";
  const [refs, sts, rbq, permis, jobs, vendors, nbProduits] = await Promise.all([
    db.referrer.findMany({ select: CHAMPS_PARTENAIRE }),
    db.sousTraitant.findMany({ select: CHAMPS_SOUS_TRAITANT }),
    admin ? db.leadEntreprise.findMany({ select: CHAMPS_RBQ }) : Promise.resolve([] as LigneRbq[]),
    admin ? db.permisSignal.findMany({ select: CHAMPS_PERMIS }) : Promise.resolve([] as LignePermis[]),
    db.scheduledJob.findMany({
      where: { type: TYPE_JOB_PARTENAIRE, status: "PENDING" },
      orderBy: { runAt: "asc" },
      select: { payload: true },
    }),
    db.vendor.findMany({ select: CHAMPS_FOURNISSEUR }),
    prisma.productListing.groupBy({ by: ["vendorId"], where: { actif: true }, _count: { _all: true } }),
  ]);
  const produitsPar = new Map(nbProduits.map((g) => [g.vendorId, g._count._all]));
  const ententesRows = await db.ententePartenaire.findMany({
    where: { statut: { in: ["ENVOYEE", "SIGNEE"] } },
    orderBy: { createdAt: "desc" },
    select: { referrerId: true, statut: true, envoyeeAt: true, signeeAt: true, createdAt: true },
  });
  const ententes = new Map<string, NonNullable<ContactAffaires["entente"]>>();
  for (const e of ententesRows) {
    const deja = ententes.get(e.referrerId);
    if (deja?.statut === "SIGNEE") continue;
    if (e.statut === "SIGNEE") ententes.set(e.referrerId, { statut: "SIGNEE", le: (e.signeeAt ?? e.createdAt).toISOString() });
    else if (!deja) ententes.set(e.referrerId, { statut: "ENVOYEE", le: (e.envoyeeAt ?? e.createdAt).toISOString() });
  }
  const suivis = new Map<string, string>();
  for (const j of jobs) {
    const p = j.payload as { referrerId?: string; etape?: string };
    if (!p.referrerId || suivis.has(p.referrerId)) continue;
    const rang = ETAPES_PARTENAIRE.indexOf(p.etape as (typeof ETAPES_PARTENAIRE)[number]) + 1;
    suivis.set(p.referrerId, `${rang}/${ETAPES_PARTENAIRE.length}`);
  }
  return {
    contacts: [
      ...refs.map((r) => contactDePartenaire(r, suivis.get(r.id) ?? null, ententes.get(r.id) ?? null)),
      ...sts.map(contactDeSousTraitant),
      ...rbq.map(contactDeRbq),
      ...permis.map(contactDePermis),
      ...vendors.map((v) => contactDeFournisseur(v, produitsPar.get(v.id) ?? 0)),
    ],
    typesPartenaires: Array.from(new Set(refs.map((r) => r.type).filter(Boolean))).sort(),
    specialites: Array.from(new Set(sts.map((r) => r.specialite))).sort(),
  };
}

/** Fiches complètes (formulaires de modification) des partenaires et sous-traitants AFFICHÉS seulement. */
export async function fichesVisibles(visibles: Pick<ContactAffaires, "type" | "id">[]): Promise<{ partenaires: Record<string, Referrer>; sousTraitants: Record<string, SousTraitant> }> {
  const idsP = visibles.filter((c) => c.type === "partenaire").map((c) => c.id);
  const idsS = visibles.filter((c) => c.type === "soustraitant").map((c) => c.id);
  const { db } = await prismaOrg();
  const [refs, sts] = await Promise.all([
    idsP.length ? db.referrer.findMany({ where: { id: { in: idsP } } }) : Promise.resolve([] as Referrer[]),
    idsS.length ? db.sousTraitant.findMany({ where: { id: { in: idsS } } }) : Promise.resolve([] as SousTraitant[]),
  ]);
  return { partenaires: Object.fromEntries(refs.map((r) => [r.id, r])), sousTraitants: Object.fromEntries(sts.map((r) => [r.id, r])) };
}

