import { TPS_RATE, TVQ_RATE } from "@/lib/taxes";
import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { publicSignUrl } from "@/lib/public-link";
import { buildCourriel, type SoumissionDraft } from "@/lib/soumission-ai";
import { getIdentite } from "@/lib/organisation/parametres";
import { getOrgId } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import { MARKUP, type EstimationDetail } from "@/lib/soumission-pricing";
import { typeEffectif } from "@/lib/soumission-types";
import { SoumissionIaForm, type ExistingQuoteForIa } from "../../ia/ia-form";
import { TitreDevis } from "../../titre-devis";
import { libelleDevis } from "@/lib/devis-titre";

export const dynamic = "force-dynamic";

const r2 = (v: number) => Math.round(v * 100) / 100;

type QuoteWithRels = Prisma.QuoteGetPayload<{
  include: {
    lignes: true;
    client: true;
    lead: { include: { contacts: true } };
  };
}>;

/**
 * Soumission créée avant la sauvegarde du brouillon IA (ou à la main) :
 * on reconstruit un brouillon depuis les lignes du devis. Les étapes
 * détaillées manquantes seront regénérées par l'IA à la première modification.
 */
function reconstruireDraft(quote: QuoteWithRels): SoumissionDraft {
  const contact = quote.lead?.contacts[0];
  const options = quote.lignes.map((l, i) => {
    const ht = r2(Number(l.montant));
    const tps = r2(ht * TPS_RATE);
    const tvq = r2(ht * TVQ_RATE);
    return {
      numero: i + 1,
      titre: l.description.replace(/^Option\s+\d+\s+—\s+/, ""),
      description: "",
      etapes: [],
      ht,
      tps,
      tvq,
      ttc: r2(ht + tps + tvq),
    };
  });
  const ht = r2(Number(quote.sousTotal));
  const tps = r2(Number(quote.tps));
  const tvq = r2(Number(quote.tvq));
  const ttc = r2(Number(quote.total));
  const acompte = r2(ttc * 0.2);
  return {
    client: {
      nom: quote.client?.name ?? contact?.nom ?? quote.lead?.title ?? "",
      adresse:
        quote.client?.address ??
        (quote.lead ? [quote.lead.address, quote.lead.city, quote.lead.postalCode].filter(Boolean).join(", ") || null : null),
      telephone: quote.client?.phone ?? quote.lead?.phone ?? contact?.telephone ?? null,
      courriel: quote.client?.email ?? contact?.email ?? null,
    },
    projet: quote.notes?.replace(/^\[Soumission IA\]\s*/, "").split("—")[0]?.trim() || `Soumission ${quote.numero}`,
    validite: "30 jours",
    structure: options.length > 1 ? "A_LA_CARTE" : "SIMPLE",
    reglesCombinaison: null,
    garantie2ans: false,
    signatureOperatrice: true,
    acomptePct: 20,
    options,
    inclusions: ["Main-d'œuvre", "Équipement et machinerie", "Matériaux", "Transport et livraison", "Nettoyage du site"],
    exclusions: [],
    notes: [],
    avertissements: [
      "Brouillon reconstruit depuis les lignes du devis (pas de brouillon IA sauvegardé) — les étapes détaillées seront regénérées par l'IA quand tu demandes une modification.",
    ],
    totaux: { ht, tps, tvq, ttc, acompte, solde: r2(ttc - acompte) },
  };
}

export default async function ModifierDevisIaPage({ params }: { params: { id: string } }) {
  await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  const identite = await getIdentite();

  const quote = await (await prismaOrg()).db.quote.findUnique({
    where: { id: params.id },
    include: {
      lignes: { orderBy: { ordre: "asc" } },
      client: true,
      lead: { include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } } },
    },
  });
  if (!quote) notFound();
  // Déjà signée : le document fait foi — pas de régénération possible.
  if (quote.signedAt) redirect(`/devis/${quote.id}`);

  const saved = quote.aiDraft as { draft?: SoumissionDraft; details?: EstimationDetail[]; markup?: number } | null;
  const draft = saved?.draft ?? reconstruireDraft(quote);
  const details = saved?.details ?? [];
  const markup = saved?.markup ?? MARKUP;

  const existing: ExistingQuoteForIa = {
    quoteId: quote.id,
    numero: libelleDevis(quote.numero, quote.titre),
    leadId: quote.leadId,
    hasProject: Boolean(quote.projectId),
    canSend: Boolean(quote.clientId || quote.leadId),
    draft,
    details,
    markup,
    typeSoumission: typeEffectif(quote.typeSoumission),
  };

  return (
    <div>
      <PageHeader
        title={`Modifier ${libelleDevis(quote.numero, quote.titre)} avec l'IA`}
        description="Ajuste le brouillon (prix, options, quantités) ou demande une modification à l'IA, puis régénère — même numéro, même lien de signature"
      />
      <div className="mb-4">
        <TitreDevis quoteId={quote.id} titre={quote.titre} />
      </div>
      <SoumissionIaForm
        leads={[]}
        existing={existing}
        initialCourriel={buildCourriel(identite, draft, publicSignUrl(quote.id))}
        operatrice={identite.marque.operatrice}
        textosActifs={!!(await integrationDe(await getOrgId(), "twilio"))}
      />
    </div>
  );
}
