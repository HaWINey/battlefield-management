import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { infoConsentement, verifierLienConsentement } from "@/lib/partenaires/reference";
import { CadrePartenaire } from "../../../cadre";
import { FormulaireConsentement } from "./formulaire";
import { getIdentite } from "@/lib/organisation/parametres";
import { identiteDeLigne, pageDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";

export const dynamic = "force-dynamic";
// Audit M3 : titre au nom de l'organisation de la LIGNE (lien vérifié) ; inconnue → titre neutre (ni 500 ni Exemple).
export async function generateMetadata({ params }: { params: { lid: string; sig: string } }): Promise<Metadata> {
  const identite = await identiteDeLigne("Lead", "id", params.lid, verifierLienConsentement(params.lid, params.sig));
  return { title: identite ? `Votre accord — ${identite.nom}` : "Votre accord", robots: { index: false, follow: false } };
}

/** Page PUBLIQUE : le client référé confirme son consentement (annexe A) avant que Exemple le contacte. */
async function ConsentementPageOrg({ params }: { params: { lid: string; sig: string } }) {
  const identite = await getIdentite();
  if (!verifierLienConsentement(params.lid, params.sig)) notFound();
  const d = await infoConsentement(params.lid);
  if (!d) notFound();
  const qui = `${d.partenaire}${d.agence ? ` (${d.agence})` : ""}`;

  if (d.info.consentement === "SIGNE") {
    return (
      <CadrePartenaire identite={identite}>
        <section className="flex items-start gap-3 rounded-xl border bg-card p-6 shadow-sm">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
          <div>
            <h1 className="text-xl font-bold tracking-tight">Merci, votre accord est confirmé</h1>
            <p className="mt-2 text-sm text-muted-foreground">Nous vous contactons dans les 2 jours ouvrables au sujet de votre projet.</p>
          </div>
        </section>
      </CadrePartenaire>
    );
  }

  return (
    <CadrePartenaire identite={identite}>
      <section className="rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">{qui} vous a référé à {identite.nom}</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {identite.signature} fait la rénovation de cuisines, de salles de bain et le terrassement dans la région de Québec.
          {d.projet ? ` Projet indiqué : ${d.projet}.` : ""} Avant de vous contacter, nous avons besoin de votre accord.
        </p>
      </section>
      <FormulaireConsentement lid={params.lid} sig={params.sig} nomDefaut={d.lead.title} declaration={d.info.declaration ?? ""} />
    </CadrePartenaire>
  );
}

export default async function ConsentementPage(a0: Parameters<typeof ConsentementPageOrg>[0]) {
  return pageDeLigne("Lead", "id", a0.params.lid, () => ConsentementPageOrg(a0), pageIndisponible);
}
