/**
 * « Signaler un problème » depuis la page de suivi (J2), côté serveur. Appelé par la route publique
 * /api/public/suivi/[id]/[sig]/signalement APRÈS la vérification du jeton du projet et des limites ; organisation de la
 * ligne (dansOrgDeLigne). Crée une demande de service (lib/service/service.ts) avec l'endroit touché, le poste de la
 * fiche « installé » et sa garantie, les photos ; alerte l'équipe (tâche + texto, sans aucun montant).
 */

import { randomUUID } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";
import { stockage, nouvelleCle } from "@/lib/storage";
import { ignorerErreur } from "@/lib/journal";
import { lienCrm, texterAdmin } from "@/lib/notify-admin";
import { creerDemande, SOURCE_PAGE_SUIVI } from "@/lib/service/service";
import { configSceneSchema, type ConfigScene } from "../scene/schema";
import { posteDuRole, texteposte } from "../installe";
import { libelleElement, SignalementInvalide, titreSignalement, verifierElement, verifierTexte, MAX_PHOTOS_SIGNALEMENT, MAX_PHOTO_SIGNALEMENT, type ElementTouche } from "../signalement";
import { estJpeg, estPng } from "./service";
import { signaturesDeProjet } from "./signature";
import { lireInstalle } from "./installe";


export async function recevoirSignalement(projectId: string, recu: { texte: unknown; element: unknown; photos: Buffer[] }): Promise<{ numero: string }> {
  const texte = verifierTexte(recu.texte);
  if (recu.photos.length > MAX_PHOTOS_SIGNALEMENT) throw new SignalementInvalide(`${MAX_PHOTOS_SIGNALEMENT} photos au plus.`);
  for (const b of recu.photos) if ((!estJpeg(b) && !estPng(b)) || b.length > MAX_PHOTO_SIGNALEMENT) throw new SignalementInvalide("Photo invalide (JPEG ou PNG de 1,5 Mo au plus).");
  const { db, orgId } = await prismaOrg();
  const p = await db.project.findFirst({ where: { id: projectId }, select: { id: true, name: true, clientId: true, client: { select: { name: true } } } });
  if (!p) throw new SignalementInvalide("Projet introuvable.");

  // endroit touché : libellé recalculé sur la scène de la conception de référence
  const brut = verifierElement(recu.element);
  let element: ElementTouche | null = null;
  let configurateurId: string | null = null;
  if (brut) {
    let scene: ConfigScene | null = null;
    const [ref] = await signaturesDeProjet(projectId).catch(() => []);
    if (ref) {
      configurateurId = ref.configurateurId;
      const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: ref.configurateurId, version: ref.version } }, select: { scene: true } });
      scene = v ? configSceneSchema.parse(v.scene) : null;
    }
    element = { ...brut, libelle: libelleElement(scene, brut) };
  }
  // poste de la fiche « installé » (produit, lot, garantie du poste)
  const fiche = await lireInstalle(projectId).catch(() => null);
  const trouve = posteDuRole(fiche, element?.role ?? null, configurateurId);
  if (element && trouve) element.poste = texteposte(trouve.poste);

  // photos au dossier du projet (internes)
  const photoIds: string[] = [];
  for (const [i, b] of recu.photos.entries()) {
    const png = estPng(b);
    const cle = await nouvelleCle(`${randomUUID()}.${png ? "png" : "jpg"}`);
    await stockage().put(cle, b, png ? "image/png" : "image/jpeg");
    const d = await db.document.create({ data: { organizationId: orgId, nom: `Problème signalé par le client ${i + 1}.${png ? "png" : "jpg"}`, cheminFichier: cle, type: png ? "image/png" : "image/jpeg", taille: b.length, categorie: "PHOTO", projectId, clientId: p.clientId, visibleClient: false } });
    photoIds.push(d.id);
  }

  const description = [
    `Signalé par le client depuis sa page de suivi${element ? " en touchant l'endroit dans sa 3D" : ""}.`,
    `« ${texte} »`,
    element ? `Endroit : ${element.libelle}` : null,
    element?.poste ? `Fiche « installé » : ${element.poste}` : fiche ? null : "Fiche « installé » pas encore figée pour ce projet.",
    photoIds.length ? `${photoIds.length} photo${photoIds.length > 1 ? "s" : ""} jointe${photoIds.length > 1 ? "s" : ""}.` : null,
  ].filter(Boolean).join("\n");
  const r = await creerDemande({ id: "", name: "Client (page de suivi)" }, {
    clientId: p.clientId, projectId, titre: titreSignalement(texte, element?.libelle ?? null), description, source: SOURCE_PAGE_SUIVI,
    element: (element ?? {}) as unknown as Record<string, unknown>, photoIds, lignePreferee: trouve?.poste.garantie?.travaux ?? null,
  });
  if (!r.ok) throw new SignalementInvalide(r.error);

  // alerte de l'équipe : tâche + texto (jamais de montant)
  await db.todo.create({
    data: {
      organizationId: orgId, titre: `Rappeler ${p.client.name} : problème signalé (${r.numero})`.slice(0, 200),
      description: `${description}\nGarantie : ${r.explication}\nFiche : /service/${r.id}`, priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(),
      clientId: p.clientId, projectId, origine: "SERVICE", sourceRef: r.id,
    },
  });
  await db.activity.create({ data: { organizationId: orgId, type: "NOTE", projectId, clientId: p.clientId, contenu: `Demande de service ${r.numero} créée depuis la page de suivi : ${titreSignalement(texte, element?.libelle ?? null)}` } });
  void texterAdmin(`Problème signalé par ${p.client.name} sur sa page de suivi (${r.numero}) : ${(element?.libelle ? `${element.libelle} : ` : "") + texte.slice(0, 120)}. ${lienCrm(`/service/${r.id}`)}`, { cle: `signalement:${r.id}` }).catch(ignorerErreur("signalement:texto"));
  return { numero: r.numero };
}
