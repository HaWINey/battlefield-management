import { requireFinance, isOfficeOrAbove } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EXPENSE_CATEGORIES } from "@/lib/receipt-ai";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";
import { journal } from "@/lib/journal";
import type { RecuScanVue } from "@/lib/scan/types";
import { fileScanner, getScanOptions } from "./actions";
import { ScanForm } from "./scan-form";
import { MenageScanner } from "./menage";
import { LeadScanForm } from "./lead-scan-form";
import { getOrgId } from "@/lib/organisation/contexte";
import { getIdentite } from "@/lib/organisation/parametres";
import { integrationDe } from "@/lib/organisation/integrations";

export const dynamic = "force-dynamic";

export default async function ScannerPage({
  searchParams,
}: {
  searchParams?: { tab?: string };
}) {
  // Rôles des finances (le COMPTABLE aussi) ; l'onglet « Nouveau lead » reste au bureau (SUPERADMIN, ADMIN, OFFICE).
  const user = await requireFinance();
  const bureau = isOfficeOrAbove(user.role);
  const options = await getScanOptions();
  let fileInitiale: RecuScanVue[] = [];
  try {
    const r = await fileScanner();
    if (r.ok && Array.isArray(r.recus)) fileInitiale = r.recus;
    else journal.warn(`[scanner] file non lue : ${r.error ?? "réponse inattendue"}`);
  } catch (e) {
    // La page reste utilisable (dépôt de reçus) ; la file se remplit au premier dépôt.
    journal.error("[scanner] lecture de la file impossible", e);
  }
  // Exemple : libellés « Jean » d'origine ; autre organisation : l'assistant IA. Sans Twilio : aucune case d'envoi par texto.
  const orgId = await getOrgId();
  const [identite, twilio] = bureau ? await Promise.all([getIdentite(), integrationDe(orgId, "twilio")]) : [null, null];

  const tab = searchParams?.tab === "lead" && bureau ? "lead" : searchParams?.tab === "menage" ? "menage" : "depense";
  const libelles = new Set(options.categories);
  const categories = EXPENSE_CATEGORIES.filter((c) => libelles.has(c.label)).map((c) => ({ label: c.label, numero: c.numero }));

  return (
    <div>
      <PageHeader
        title="Scanner IA"
        description="Photos, PDF ou texte : l'IA lit vos reçus en arrière-plan, vous validez ensuite"
      />
      <Tabs defaultValue={tab}>
        <TabsList>
          <TabsTrigger value="depense">🧾 Reçus et factures</TabsTrigger>
          <TabsTrigger value="menage">🧹 Ménage</TabsTrigger>
          {bureau && <TabsTrigger value="lead">👤 Nouveau lead</TabsTrigger>}
        </TabsList>
        {/* Toujours monté (caché hors de l'onglet) : un envoi en cours ou un formulaire ouvert survit au passage par « Ménage ». */}
        <TabsContent value="depense" forceMount className="data-[state=inactive]:hidden">
          <ScanForm
            fileInitiale={fileInitiale}
            aujourdhui={aujourdhuiQuebec()}
            options={{ banques: options.banques, projets: options.projets, categories, vehicules: options.vehicules }}
          />
        </TabsContent>
        <TabsContent value="menage">
          <MenageScanner />
        </TabsContent>
        {bureau && identite && (
          <TabsContent value="lead">
            <LeadScanForm operatrice={identite.marque.operatrice} textosActifs={!!twilio} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
