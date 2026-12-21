import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/session";
import { listerModeles } from "@/lib/modeles-rendu";
import { etatBudgetRendus } from "@/lib/rendu-budget";
import { RenduForm, type CibleRendu } from "./rendu-form";
import { planchesPourRendu } from "@/lib/materiaux/donnees";

/**
 * Étape ③ du dossier (Mesures → Matériaux → Rendu IA → Soumission) : le rendu IA ouvert DEPUIS une fiche lead ou client.
 * Même formulaire que /rendus ; le rendu s'enregistre directement dans la fiche (aucun lead à choisir).
 */
export async function PageRenduCible({ cible, pieceDefaut, plancheInitiale }: { cible: CibleRendu; pieceDefaut?: string; plancheInitiale?: string }) {
  const user = await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  // Solde OpenRouter = information financière d'un tiers : SUPERADMIN/ADMIN seulement (comme /rendus).
  const voirSolde = user.role === "SUPERADMIN" || user.role === "ADMIN";
  const [budget, planches] = await Promise.all([etatBudgetRendus(voirSolde), planchesPourRendu(cible.type === "lead" ? { leadId: cible.id } : { clientId: cible.id })]);
  return (
    <div className="space-y-4">
      <Link href={cible.retour} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> {cible.libelleRetour.replace(/^←\s*/, "")}
      </Link>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Étape 3 · Rendu IA</p>
        <h1 className="text-2xl font-bold tracking-tight">Rendu IA — {cible.nom}</h1>
        <p className="text-sm text-muted-foreground">Prends une photo de la pièce et génère un rendu réaliste à présenter au client. Il s&apos;enregistre dans sa fiche.</p>
      </div>
      <RenduForm modeles={listerModeles()} budget={budget} cible={cible} pieceDefaut={pieceDefaut} planches={planches} plancheInitiale={plancheInitiale} />
    </div>
  );
}
