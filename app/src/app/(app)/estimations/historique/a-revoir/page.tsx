import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { modeHistorique } from "@/lib/historique/revision-donnees";
import { valeursARevoir } from "@/lib/historique/suivi";
import { valeurTexteProposition } from "../estimateur/affichage";
import { ListeARevoir } from "./liste";
import type { ValeurARevoirAffichee } from "./types";

export const dynamic = "force-dynamic";

const jour = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Lot H5 — valeurs acceptées au catalogue dont la source a changé (document rejeté, corrigé, supprimé, nouvelle analyse). */
export default async function ValeursARevoirPage() {
  const user = await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const [mode, liste] = await Promise.all([modeHistorique(orgId), valeursARevoir(orgId)]);
  const admin = user.role === "ADMIN" || user.role === "SUPERADMIN";
  const valeurs: ValeurARevoirAffichee[] = liste.map((x) => ({
    id: x.valeur.id, titre: x.valeur.titre ?? x.valeur.cibleType, section: x.valeur.section ?? "AUTRE",
    raison: x.valeur.raisonRevoir ?? "la source a changé", depuis: jour(x.valeur.aRevoirLe), accepteeLe: jour(x.valeur.decideLe),
    valeur: valeurTexteProposition(x.valeur), sourceSupprimee: x.sourceSupprimee,
    remplacante: x.remplacante ? { id: x.remplacante.id, valeur: valeurTexteProposition(x.remplacante), indicative: x.remplacante.indicative } : null,
  }));
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Historique et calibration"
        title="Valeurs à revoir"
        description="Valeurs déjà acceptées dans votre estimateur dont la source a changé. Votre catalogue n'a pas bougé : gardez, remplacez ou retirez chaque valeur."
        stats={[{ label: "À revoir", valeur: valeurs.length, icone: <AlertTriangle />, alerte: valeurs.length > 0 }]}
      >
        <Link href="/estimations/historique/estimateur" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Estimateur proposé</Link>
        <Link href="/estimations/historique" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Historique</Link>
      </PageHeader>
      {valeurs.length === 0
        ? <p className="rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground">Aucune valeur à revoir.</p>
        : <ListeARevoir valeurs={valeurs} propositionCouranteId={liste[0]?.propositionCouranteId ?? null} peutDecider={mode === "permis" && admin} />}
      {mode !== "permis" && <p className="text-xs text-muted-foreground">Fonction retirée : lecture seule.</p>}
    </div>
  );
}
