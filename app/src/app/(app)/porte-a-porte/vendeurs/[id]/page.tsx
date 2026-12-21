/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.6, §7 règle 5 ; chantier F) — /porte-a-porte/vendeurs/[id] (ADMIN,
 * OFFICE ; désactiver = ADMIN) : fiche du vendeur (profil, taux, permis, quarts, journal « à distance », carte QR).
 */
import { notFound } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { assurerProfilVendeur, listerVendeurs } from "@/lib/pap/vendeurs";
import { lireReglagesPap } from "@/lib/pap/reglages";
import { listerVilles } from "@/lib/pap/villes";
import { FicheVendeur } from "@/components/pap/gestion/fiche-vendeur";

export const metadata = { title: "Vendeur | Porte-à-porte" };
export const dynamic = "force-dynamic";

export default async function PageFicheVendeur({ params }: { params: { id: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const { db } = await prismaOrg();
  const vendeurs = await listerVendeurs(orgId);
  const v = vendeurs.find((x) => x.id === params.id);
  if (!v) notFound();
  const [profil, reglages, villes, quarts, aDistance, membres] = await Promise.all([
    v.actif ? assurerProfilVendeur(orgId, v.id) : db.vendeurPap.findFirst({ where: { userId: v.id } }),
    lireReglagesPap(orgId),
    listerVilles(),
    db.quartPap.findMany({ where: { vendeurId: v.id }, orderBy: { debut: "desc" }, take: 15, select: { id: true, debut: true, fin: true, territoireId: true, timeClockEntryId: true } }),
    db.cognage.findMany({
      where: { vendeurId: v.id, aDistance: true },
      orderBy: { faitLe: "desc" },
      take: 30,
      select: { faitLe: true, distanceM: true, note: true, statut: { select: { libelle: true } }, porte: { select: { adresseManuelle: true, adresseRefId: true } } },
    }),
    prisma.membership.findMany({
      where: { organizationId: orgId, actif: true, user: { active: true }, role: { in: ["VENDEUR_PAP", "SUPERADMIN", "ADMIN", "OFFICE"] }, userId: { not: v.id } },
      select: { role: true, user: { select: { id: true, name: true, email: true } } },
    }),
  ]);
  const [territoires, entrees, refs] = await Promise.all([
    db.territoire.findMany({ where: { id: { in: quarts.map((q) => q.territoireId).filter((x): x is string => !!x) } }, select: { id: true, nom: true } }),
    db.timeClockEntry.findMany({ where: { id: { in: quarts.map((q) => q.timeClockEntryId).filter((x): x is string => !!x) } }, select: { id: true, heuresTravaillees: true } }),
    prisma.adresseRef.findMany({ where: { id: { in: aDistance.map((c) => c.porte.adresseRefId).filter((x): x is string => !!x) } }, select: { id: true, numero: true, unite: true, rue: true } }),
  ]);
  const adresse = (c: (typeof aDistance)[number]) => {
    const a = c.porte.adresseRefId ? refs.find((r) => r.id === c.porte.adresseRefId) : null;
    return a ? `${a.numero}${a.unite ? `-${a.unite}` : ""} ${a.rue}` : c.porte.adresseManuelle;
  };
  const heures = (q: (typeof quarts)[number]) => {
    const e = entrees.find((x) => x.id === q.timeClockEntryId);
    if (e?.heuresTravaillees != null) return Number(e.heuresTravaillees);
    return q.fin ? (q.fin.getTime() - q.debut.getTime()) / 3_600_000 : null;
  };
  return (
    <div>
      <Link href="/porte-a-porte/vendeurs" className="mb-2 inline-flex min-h-[44px] items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> Vendeurs
      </Link>
      <PageHeader eyebrow="Porte-à-porte · vendeur" title={v.nom} description={v.email ?? undefined} />
      <FicheVendeur
        v={{
          id: v.id,
          nom: v.nom,
          email: v.email,
          actif: v.actif,
          slug: profil?.slug ?? v.slug,
          telephone: profil?.telephone ?? null,
          presentation: profil?.presentation ?? null,
          photoDocumentId: profil?.photoDocumentId ?? null,
          tauxCommission: v.tauxCommission,
          tauxDefaut: reglages.taux,
          permis: v.permis,
          quarts: quarts.map((q) => ({ id: q.id, debut: q.debut.toISOString(), fin: q.fin?.toISOString() ?? null, heures: heures(q), territoire: territoires.find((t) => t.id === q.territoireId)?.nom ?? null })),
          aDistance: aDistance.map((c) => ({ faitLe: c.faitLe.toISOString(), adresse: adresse(c), statut: c.statut.libelle, distanceM: c.distanceM, note: c.note })),
          aujourdhui: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date()),
        }}
        villes={villes.map((x) => ({ code: x.codeMunicipalite, ville: x.ville }))}
        remplacants={membres.map((m) => ({ id: m.user.id, nom: `${m.user.name ?? m.user.email ?? "—"}${m.role === "VENDEUR_PAP" ? " (vendeur)" : ""}` }))}
        peutDesactiver={user.role === "SUPERADMIN" || user.role === "ADMIN"}
      />
    </div>
  );
}
