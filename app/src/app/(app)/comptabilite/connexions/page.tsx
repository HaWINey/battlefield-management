import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { requireRole } from "@/lib/session";
import { exigerResponsableFinances } from "@/lib/finances-privees/verrou";
import { SITES, etatService, serviceConfigure, type Site } from "@/lib/compta-chrome/client";
import { formatDateTime } from "@/lib/utils";
import { ComptabiliteNav } from "../comptabilite-nav";
import { BoutonVerifier } from "./bouton-verifier";

export const dynamic = "force-dynamic";

const LIBELLE = { connecte: "Connecté", expiree: "Session expirée", inconnu: "Pas encore vérifié" } as const;

/** Plan 20 : état du service du poste local et des sessions du portail bancaire, du portail de paie et de Revenu Québec (L'admin seulement). */
export default async function ConnexionsPage() {
  await requireRole("SUPERADMIN");
  await exigerResponsableFinances();
  const configure = serviceConfigure();
  const etat = configure ? await etatService() : null;
  const enLigne = !!etat && etat.ok !== false && !("error" in etat && etat.error);
  const sessions = enLigne && "sessions" in etat! ? etat!.sessions ?? {} : {};

  return (
    <div className="space-y-6">
      <PageHeader
        title="Connexions financières"
        description="Portail bancaire, portail de paie et Revenu Québec, ouverts dans le Chrome du poste local. Réservé à toi."
        stats={[{ label: "Sessions ouvertes", valeur: Object.values(sessions).filter((e) => e?.etat === "connecte").length, alerte: !enLigne }]}
      />
      <ComptabiliteNav />
      <p className="text-sm">Service du poste local : <strong>{!configure ? "non configuré" : enLigne ? "en ligne" : "injoignable"}</strong></p>
      {!configure && (
        <p className="text-sm text-muted-foreground">Ajouter COMPTA_CHROME_URL et COMPTA_CHROME_API_KEY dans le .env du CRM (plan 20, phase 1).</p>
      )}
      {configure && !enLigne && (
        <p className="text-sm text-destructive">{etat && "error" in etat ? etat.error : "Service injoignable."}</p>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {(Object.keys(SITES) as Site[]).map((s) => {
          const e = sessions[s];
          const valeur = e?.etat ?? "inconnu";
          return (
            <Card key={s}>
              <CardHeader><CardTitle className="text-base">{SITES[s]}</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Badge variant={valeur === "connecte" ? "default" : valeur === "expiree" ? "destructive" : "secondary"}>{LIBELLE[valeur]}</Badge>
                {e?.verifieLe && <p className="text-xs text-muted-foreground">Vérifié le {formatDateTime(new Date(e.verifieLe))}</p>}
                {e?.detail && <p className="text-xs text-muted-foreground">{e.detail}</p>}
                {valeur === "expiree" && <p className="text-xs">Reconnecte-toi dans le profil Chrome « Exemple-Compta » du poste local (RDP ou Sunshine).</p>}
              </CardContent>
            </Card>
          );
        })}
      </div>
      {enLigne && <BoutonVerifier />}
      <p className="text-xs text-muted-foreground">
        Le CRM ne garde aucun mot de passe. Aucun virement, paiement ni transmission ne se fait sans ton approbation dans Approbations IA.
      </p>
    </div>
  );
}
