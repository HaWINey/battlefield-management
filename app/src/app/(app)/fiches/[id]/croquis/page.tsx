import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { chargerFiche } from "@/lib/fiches/donnees";
import { TableauBlanc } from "./tableau-blanc";
import { GarderReleve } from "./terrain/garder-releve";

export const dynamic = "force-dynamic";

/** Croquis de mesures (tableau blanc au téléphone) d'une fiche existante. Rôles de Exemple seulement. */
export default async function CroquisPage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");
  await exigerFonctionActive("fiches");
  const f = await chargerFiche(params.id);
  if (!f) notFound();
  const { db } = await prismaOrg();
  const [extra, photos] = await Promise.all([
    db.fichePiece.findUnique({
      where: { id: f.id },
      select: { projectId: true, project: { select: { name: true } }, _count: { select: { variantes: true } } },
    }),
    db.document.findMany({
      where: { OR: [{ murId: { in: f.saisie.murs.map((m) => m.ref) } }, { fichePieceId: f.id }] },
      orderBy: { createdAt: "asc" },
      select: { id: true, murId: true },
    }),
  ]);
  // Pièces de la même visite : même projet, sinon même lead, sinon même client.
  const meme = extra?.projectId ? { projectId: extra.projectId } : f.leadId ? { leadId: f.leadId } : f.clientId ? { clientId: f.clientId } : null;
  const pieces = meme
    ? await db.fichePiece.findMany({
        where: meme,
        orderBy: { createdAt: "asc" },
        take: 40,
        select: { id: true, nom: true, type: true, murs: { select: { longueurMm: true } } },
      })
    : [];
  const retour = extra?.projectId
    ? { href: `/projets/${extra.projectId}`, label: extra.project?.name ?? "Projet" }
    : f.leadId ? { href: `/leads/${f.leadId}`, label: f.leadTitre ?? "Lead" }
    : f.clientId ? { href: `/clients/${f.clientId}`, label: f.clientNom ?? "Client" }
    : null;
  return (
    <>
    <GarderReleve />
    <TableauBlanc
      ficheId={f.id}
      initiale={f.saisie}
      enregistreeLe={f.mesureLe?.toISOString() ?? null}
      photos={photos.map((p) => ({ id: p.id, murId: p.murId ?? "" }))}
      pieces={pieces.map((p) => ({ id: p.id, nom: p.nom, type: p.type, murs: p.murs.length, mesures: p.murs.filter((m) => m.longueurMm !== null).length }))}
      aVariantes={(extra?._count.variantes ?? 0) > 0}
      retour={retour}
      rattachement={{ projectId: extra?.projectId ?? null, leadId: extra?.projectId ? null : f.leadId, clientId: extra?.projectId || f.leadId ? null : f.clientId }}
    />
    </>
  );
}
