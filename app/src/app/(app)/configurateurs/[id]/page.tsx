import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { catalogueOrg, chargerConfigurateur, choixDeLigne, historique, lienClient, notesOuvertes, partageActif } from "@/lib/configurateur-3d/serveur/service";
import { texteChoix } from "@/lib/configurateur-3d/scene/client";
import { configSceneSchema } from "@/lib/configurateur-3d/scene/schema";
import { resumeSuivi } from "@/lib/configurateur-3d/suivi";
import { signatureDeConfigurateur } from "@/lib/configurateur-3d/serveur/signature";
import { pertesOrg } from "@/lib/configurateur-3d/serveur/estimation";
import { liensPrixOrg } from "@/lib/configurateur-3d/serveur/couts";
import { changementsApresSignature } from "@/lib/configurateur-3d/serveur/avenant";
import { texteEcart } from "@/lib/configurateur-3d/avenant";
import { etatBrouillon } from "@/lib/configurateur-3d/serveur/brouillon";
import { Editeur } from "./editeur";

export const dynamic = "force-dynamic";

/** Éditeur interne d'un configurateur 3D : 3D, notes, options, historique, lien client, choix reçus. */
export default async function ConfigurateurPage({ params }: { params: { id: string } }) {
  await exigerFonctionActive("fiches");
  await requireRole("ADMIN", "OFFICE");
  const c = await chargerConfigurateur(params.id);
  if (!c) notFound();
  const { db } = await prismaOrg();
  const [notes, versions, catalogue, choixBruts, signee, pertes, liensPrix] = await Promise.all([
    notesOuvertes(c.id),
    historique(c.id),
    catalogueOrg(),
    db.configurateurChoix.findMany({ where: { configurateurId: c.id }, orderBy: { createdAt: "desc" }, include: { partage: { select: { versionFigee: true } } } }),
    signatureDeConfigurateur(c.id).catch(() => null),
    pertesOrg(),
    // G4 : prix internes (page réservée au bureau, jamais la page client)
    liensPrixOrg().catch(() => undefined),
  ]);
  // I6 : changements depuis la version signée (rien si jamais signée)
  const apres = signee ? await changementsApresSignature(c.id).catch(() => null) : null;
  const scenesFigees = new Map<number, ReturnType<typeof configSceneSchema.parse>>();
  for (const v of new Set(choixBruts.map((x) => x.partage.versionFigee))) {
    const ver = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: c.id, version: v } } });
    if (ver) scenesFigees.set(v, configSceneSchema.parse(ver.scene));
  }
  const choix = choixBruts.map((l) => {
    const scene = scenesFigees.get(l.partage.versionFigee) ?? c.scene;
    return { id: l.id, libelle: l.libelle, le: l.createdAt.toISOString(), traite: !!l.traiteLe, lignes: texteChoix(scene, catalogue, choixDeLigne(scene, l)), message: l.message, imageDocumentId: l.imageDocumentId, galerieDocumentIds: l.galerieDocumentIds ?? [] };
  });
  const p = partageActif(c.partages);
  const captures = Object.entries((c.captures ?? {}) as Record<string, { version: number }>).filter(([, x]) => x.version === c.version).map(([vue]) => vue);
  return (
    <Editeur
      id={c.id}
      titre={c.titre}
      statut={c.statut}
      version={c.version}
      scene={c.scene}
      catalogue={catalogue}
      notes={notes.map((n) => ({ id: n.id, numero: n.numero, x: n.x, y: n.y, z: n.z, texte: n.texte, statut: n.statut, reponse: n.reponse, auteur: n.auteurNom, version: n.version, zone: n.zoneId, source: n.source, choixId: n.choixId }))}
      versions={versions.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() }))}
      lien={p ? { url: lienClient(p.token), versionFigee: p.versionFigee, vues: p.vues, partageId: p.id, expireLe: p.expireLe?.toISOString() ?? null, suivi: resumeSuivi(scenesFigees.get(p.versionFigee) ?? c.scene, catalogue, p.suivi), brouillon: etatBrouillon(p) } : null}
      choix={choix}
      capturesFaites={captures}
      dossier={c.lead ? { type: "lead", id: c.lead.id, nom: c.lead.title } : c.client ? { type: "client", id: c.client.id, nom: c.client.name } : null}
      aLead={!!c.leadId}
      signee={signee ? { version: signee.version, numero: signee.numero, lien: signee.lien } : null}
      pertes={pertes}
      liensPrix={liensPrix}
      apresSignature={apres ? {
        versionSignee: apres.versionSignee, reference: apres.reference.numero ? `${apres.reference.avenant ? "avenant" : "soumission"} ${apres.reference.numero}` : null,
        choixClient: apres.choixCourants.genre === "client", scene: apres.changements.scene, choix: apres.changements.choix, metre: apres.changements.metre.map(texteEcart),
        aucun: apres.changements.aucun, projet: !!apres.projectId, avenants: apres.avenants.map((a) => ({ id: a.id, numero: a.numero, statut: a.statut, version: a.version })),
        projectId: apres.projectId,
      } : null}
    />
  );
}
