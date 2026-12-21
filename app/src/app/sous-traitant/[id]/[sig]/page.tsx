import { notFound } from "next/navigation";
import { PageIndisponible } from "@/components/organisation/page-indisponible";
import { organisationDisponible } from "@/lib/organisation/statut";
import { prismaDeLigne } from "@/lib/organisation/ligne";
import { verifierSousTraitant } from "@/lib/sous-traitants/liens-prix";
import { articlesPour } from "@/lib/sous-traitants/articles-prix";
import { gainsSousTraitant, metierPluriel } from "@/lib/sous-traitants/gabarits-prix";
import { CadreSousTraitant } from "../../cadre";
import { TarifsForm } from "./tarifs-form";
import { getIdentite } from "@/lib/organisation/parametres";
import { territoireDe } from "@/lib/organisation/identite";

export const dynamic = "force-dynamic";

/** Page publique « Vos tarifs » (lien signé du courriel de demande de prix). */
export default async function TarifsPage({ params }: { params: { id: string; sig: string } }) {
  if (!verifierSousTraitant(params.id, params.sig)) notFound();
  // Organisation de la fiche du lien signé ; fiche inconnue : introuvable, sans repli sur une organisation par défaut.
  const ligne = await prismaDeLigne("SousTraitant", "id", params.id);
  if (!ligne) notFound();
  const { db, orgId } = ligne;
  if (!(await organisationDisponible(orgId))) return <PageIndisponible />; // module 13 R15/R17
  // Audit 2e organisation (C3) : identité de la compagnie de la fiche, jamais celle de l'opératrice par défaut.
  const identite = await getIdentite(orgId);
  const st = await db.sousTraitant.findUnique({ where: { id: params.id } });
  if (!st) notFound();
  const articles = articlesPour(st.specialite);
  const territoire = territoireDe(identite); // opératrice : Québec et Lévis ; autre : sa ville, sinon aucune mention
  const gains = gainsSousTraitant(st.specialite, identite.signature, territoire).map((g) => /^✓\s+([^:]{2,70}?)\s:\s([\s\S]+)$/.exec(g)).filter(Boolean) as RegExpExecArray[];
  return (
    <CadreSousTraitant identite={identite}>
      <section className="rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">Vos tarifs pour nos chantiers</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {st.nom} — {identite.nom} rénove des cuisines et des salles de bain{territoire ? ` à ${territoire}` : ""}, et cherche des {metierPluriel(st.specialite)} fiables
          avec qui travailler régulièrement. Vos prix sont enregistrés et servent à bâtir nos soumissions : c&apos;est vous qu&apos;on appelle quand un projet correspond.
        </p>
        <ul className="mt-4 space-y-2 text-sm">
          {gains.map((g) => (
            <li key={g[1]}>
              <span className="font-bold text-primary">✓</span> <strong>{g[1]}</strong> : {g[2]}
            </li>
          ))}
        </ul>
      </section>
      <TarifsForm id={st.id} sig={params.sig} articles={articles} dejaRempli={!!st.formulairePrixAt} />
    </CadreSousTraitant>
  );
}
