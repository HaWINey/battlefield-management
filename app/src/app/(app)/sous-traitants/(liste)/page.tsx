import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { SousTraitantForm } from "../soustraitant-form";
import { SousTraitantsTable } from "../soustraitants-table";
import { statutReferencement } from "@/lib/sous-traitants/specialites";
import { MarquerVu } from "@/components/pastilles";
import { getIdentite } from "@/lib/organisation/parametres";

export default async function SousTraitantsPage() {
  const { db } = await prismaOrg();
  await requireRole("ADMIN", "OFFICE");

  // Vitesse (passe 2) : colonnes du tableau seulement, lectures en parallèle, comptes de prix indexés.
  const [rows, comptes, identite] = await Promise.all([
    db.sousTraitant.findMany({
      orderBy: [{ rappelContactAt: { sort: "asc", nulls: "last" } }, { nom: "asc" }],
      select: {
        id: true, nom: true, contactNom: true, specialite: true, phone: true, email: true, website: true, facebook: true,
        instagram: true, linkedin: true, ville: true, statut: true, tarifs: true, notes: true, gamme: true,
        dernierContactAt: true, rappelContactAt: true, demandePrixAt: true, derniereReponseAt: true, formulairePrixAt: true,
        referrer: {
          select: { statut: true, emailOptOut: true, derniereReponseAt: true, ententes: { select: { statut: true } } },
        },
      },
    }),
    db.prixSousTraitant.groupBy({ by: ["sousTraitantId", "statut"], _count: { _all: true } }),
    getIdentite(),
  ]);
  const parCle = new Map(comptes.map((c) => [`${c.sousTraitantId}:${c.statut}`, c._count._all]));
  const compte = (id: string, statut: string) => parCle.get(`${id}:${statut}`) ?? 0;
  const lignes = rows.map(({ referrer, ...st }) => ({
    ...st,
    referencement: referrer ? statutReferencement(referrer) : null,
    prixCompte: { aValider: compte(st.id, "A_VALIDER"), valides: compte(st.id, "VALIDE") },
  }));

  return (
    <div>
      <MarquerVu cle="ventes" />
      <PageHeader
        title="Sous-traitants"
        description="Vos personnes-ressources par spécialité — prix discutés, statut et relances pour garder le contact."
      >
        <Link href="/sous-traitants/acces" className="inline-flex h-9 items-center rounded-full border px-4 text-sm hover:bg-muted" data-lien-acces>
          Accès au portail
        </Link>
        <SousTraitantForm />
      </PageHeader>
      <SousTraitantsTable rows={lignes} boiteCourriel={identite.courriel} />
    </div>
  );
}
