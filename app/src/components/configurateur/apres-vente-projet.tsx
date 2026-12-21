import { signaturesDeProjet } from "@/lib/configurateur-3d/serveur/signature";
import { lireInstalle } from "@/lib/configurateur-3d/serveur/installe";
import { portfolioDeProjet } from "@/lib/configurateur-3d/serveur/portfolio";
import { prismaOrg } from "@/lib/organisation/db";
import { FicheInstalleCarte, PortfolioEquipe } from "./apres-vente-projet-client";

/**
 * Fiche projet, après-vente (équipe seulement) : fiche « installé » (J1) et portfolio (J3). Rien d'affiché sans
 * conception 3D signée ni fiche. `peutModifier` : figer, compléter les postes, noter la permission, préparer le lot.
 */
export async function ApresVenteProjet({ projectId, peutModifier = false }: { projectId: string; peutModifier?: boolean }) {
  const [refs, fiche, portfolio] = await Promise.all([
    signaturesDeProjet(projectId).catch(() => []),
    lireInstalle(projectId).catch(() => null),
    portfolioDeProjet(projectId).catch(() => null),
  ]);
  if (!refs.length && !fiche) return null;
  const { db } = await prismaOrg();
  const docs = portfolio?.lot?.documentIds.length
    ? await db.document.findMany({ where: { id: { in: portfolio.lot.documentIds } }, select: { id: true, nom: true } })
    : [];
  return (
    <div className="space-y-4" data-apres-vente-projet>
      <FicheInstalleCarte projectId={projectId} fiche={fiche} peutModifier={peutModifier} />
      {portfolio && <PortfolioEquipe projectId={projectId} portfolio={portfolio} documents={docs} peutModifier={peutModifier} />}
    </div>
  );
}
