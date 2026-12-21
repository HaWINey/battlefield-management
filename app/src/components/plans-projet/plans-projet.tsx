import { prismaOrg } from "@/lib/organisation/db";
import { requireUser } from "@/lib/session";
import { projetVisible } from "@/lib/securite/acces-projet";
import { chargerFiche } from "@/lib/fiches/donnees";
import { rendrePlanSvg } from "@/lib/fiches/plan-svg";
import { estExterieur, libelleTypePiece } from "@/lib/fiches/types";
import { PlansProjetVues, type PlanAffiche } from "./plans-projet-vues";

/**
 * Plans du projet (2D et 3D), intérieurs et extérieurs : les fiches de mesures RATTACHÉES au projet, puis celles du
 * client ou du lead qui ne sont rattachées à aucun projet (faites avant la soumission). Composant serveur ; vide = rien.
 */
export async function PlansProjet({ projectId, peutModifier }: { projectId: string; peutModifier: boolean }) {
  const user = await requireUser();
  if (!(await projetVisible(user, projectId))) return null;
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { clientId: true, leadId: true } });
  if (!p) return null;
  const autres = [...(p.clientId ? [{ clientId: p.clientId }] : []), ...(p.leadId ? [{ leadId: p.leadId }] : [])];
  const lignes = await db.fichePiece.findMany({
    where: { OR: [{ projectId }, ...(autres.length ? [{ projectId: null, OR: autres }] : [])] },
    orderBy: [{ updatedAt: "desc" }],
    take: 12,
    select: { id: true, projectId: true },
  });
  if (lignes.length === 0) {
    return <p className="text-sm text-muted-foreground">Aucun plan pour ce projet. Crée un croquis de mesures (onglet Dossier → Mesures), ou demande à Claude de l&apos;ajouter.</p>;
  }
  const plans: PlanAffiche[] = [];
  for (const l of lignes) {
    const f = await chargerFiche(l.id);
    if (!f) continue;
    const dessine = f.saisie.murs.length > 0;
    plans.push({
      id: f.id,
      nom: f.saisie.nom,
      type: libelleTypePiece(f.saisie.type),
      exterieur: estExterieur(f.saisie.type),
      duProjet: l.projectId === projectId,
      // SVG produit par notre moteur de plan (textes échappés), jamais par un fichier reçu.
      svg: dessine ? rendrePlanSvg(f.saisie, { unite: "cm" }) : null,
      saisie: dessine ? f.saisie : null,
    });
  }
  return <PlansProjetVues projectId={projectId} plans={plans} peutModifier={peutModifier} />;
}
