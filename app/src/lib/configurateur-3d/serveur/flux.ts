/**
 * Flux client du configurateur : préparation et envoi du lien (après approbation de l'admin), ouverture de la page
 * (vues), réception des choix, application des choix (planche, variante de fiche), rendu IA, relances.
 */

import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { stockage, nouvelleCle } from "@/lib/storage";
import { texterAdmin, lienCrm } from "@/lib/notify-admin";
import { ignorerErreur, journal } from "@/lib/journal";
import { contientUnPrix } from "@/lib/marketing/publication";
import { reglagesDe } from "@/lib/reglages";
import { envoyerCourrielLead, envoyerTexteLead } from "@/lib/conversations/envoi-lead";
import { normaliserElements, type ElementPlanche } from "@/lib/materiaux/elements";
import { configSceneSchema, type Choix, type ConfigScene, type RoleFini } from "../scene/schema";
import { detailsSurface, mursClient, texteAmenagementsArmoires, texteArmoires, texteChoix, verifierChoixClient, zonesClient } from "../scene/client";
import { texteEquipements } from "../scene/equipements";
import {
  catalogueOrg, chargerConfigurateur, choixDeLigne, ErreurConfigurateur, estJpeg, estPng, lienClient, lienEditeur, MAX_CAPTURE, partageActif, partager,
} from "./service";
import { STYLES, type CleStyle } from "../scene/styles";
import { texteMobilier } from "../scene/mobilier";
import { choixSdb, valeurSdb } from "../scene/salle-de-bain";
import { eclairageArmoires, texteEclairageArmoires } from "../scene/eclairage-armoires";
import { texteMoulures } from "../scene/moulures";
import { textePlancheGadgets } from "../scene/gadgets";
import { modulesActifs } from "../build";
import { libellesPieces } from "../scene/menu-client";
import { fusionnerSuivi } from "../suivi";
import { gabaritsMessages, pieceDe, prenomDe, remplir } from "./messages";
import { MAX_IMAGE_GALERIE, MAX_IMAGES_GALERIE, MAX_NOTES_PAR_LIEN, NotesInvalides, pluriel, verifierNotesClient, type NoteClient } from "../notes-client";

// ------------------------------------------------------------------ envoi

export interface MessagesPrepares {
  lien: string;
  token: string;
  destinataire: { nom: string | null; courriel: string | null; telephone: string | null };
  courriel: { objet: string; texte: string };
  texto: string;
}

/** Prépare (sans rien envoyer) le courriel et le texto ; crée un lien client s'il n'y en a pas de valide. */
export async function preparerEnvoi(id: string, opts: { relance?: boolean } = {}): Promise<MessagesPrepares> {
  const c = await chargerConfigurateur(id);
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  if (!c.leadId || !c.lead) throw new ErreurConfigurateur("Ce configurateur n'est rattaché à aucun lead : impossible d'envoyer le lien (rattacher un lead d'abord).");
  const p = partageActif(c.partages);
  const token = p?.token ?? (await partager(id)).token;
  const identite = await getIdentite();
  const g = await gabaritsMessages();
  const contact = c.lead.contacts[0];
  const lien = lienClient(token);
  const vars = {
    prenom: prenomDe(contact?.nom ?? c.lead.title), piece: pieceDe(c.scene.client.titre), lien,
    contact_nom: identite.representant ?? identite.nom, contact_tel: identite.telephoneSoumissions ?? identite.telephone ?? "",
    signature: identite.signature,
  };
  let texto = remplir(g.texto, vars);
  if (opts.relance) {
    const { db } = await prismaOrg();
    const pp = await db.configurateurPartage.findUnique({ where: { token } });
    texto = remplir((pp?.vues ?? 0) > 0 ? g.relanceOuverte : g.relance, vars);
  }
  return {
    lien, token,
    destinataire: { nom: contact?.nom ?? c.lead.title, courriel: contact?.email ?? null, telephone: c.lead.phone ?? contact?.telephone ?? null },
    courriel: { objet: remplir(g.objet, vars), texte: remplir(g.courriel, vars) },
    texto,
  };
}

export type Canal = "courriel" | "texto" | "les_deux";

/**
 * ENVOIE le lien au client (courriel et/ou texto). Appelé seulement après l'approbation de l'admin (pont MCP,
 * catégorie « sortant ») ou depuis l'éditeur par un humain. Refuse tout montant et tout texte sans le lien.
 */
export async function envoyerLien(id: string, e: { canal: Canal; objet?: string | null; courriel?: string | null; texto?: string | null; relance?: boolean }): Promise<{ envoyes: string[]; erreurs: string[] }> {
  const prep = await preparerEnvoi(id, { relance: e.relance });
  const objet = (e.objet ?? prep.courriel.objet).trim();
  const corps = (e.courriel ?? prep.courriel.texte).trim();
  const texto = (e.texto ?? prep.texto).trim();
  const aCourriel = e.canal !== "texto", aTexto = e.canal !== "courriel";
  for (const [quoi, t] of [["courriel", `${objet}\n${corps}`], ["texto", texto]] as const) {
    if ((quoi === "courriel" ? aCourriel : aTexto) && contientUnPrix(t)) throw new ErreurConfigurateur(`Le ${quoi} contient un montant : jamais de prix dans un message au client.`);
  }
  if (aCourriel && !corps.includes(prep.lien)) throw new ErreurConfigurateur("Le courriel doit contenir le lien du configurateur.");
  if (aTexto && !texto.includes(prep.lien)) throw new ErreurConfigurateur("Le texto doit contenir le lien du configurateur.");
  if (aTexto && texto.length > 320) throw new ErreurConfigurateur(`Texto trop long (${texto.length} caractères, 320 au plus).`);
  const c = (await chargerConfigurateur(id))!;
  const envoyes: string[] = [], erreurs: string[] = [];
  if (aCourriel) {
    const r = await envoyerCourrielLead(c.leadId!, objet, corps);
    if (r.ok) envoyes.push("courriel"); else erreurs.push(`Courriel : ${r.error}`);
  }
  if (aTexto) {
    const r = await envoyerTexteLead(c.leadId!, texto);
    if (r.ok) envoyes.push("texto"); else erreurs.push(`Texto : ${r.error}`);
  }
  if (envoyes.length) {
    const { db, orgId } = await prismaOrg();
    if (!e.relance && (c.statut === "BROUILLON" || c.statut === "COQUILLE_VALIDEE" || c.statut === "PRET")) await db.configurateur.update({ where: { id }, data: { statut: "ENVOYE" } });
    if (c.plancheId) await db.plancheMateriaux.update({ where: { id: c.plancheId }, data: { avisEnvoyeAt: new Date() } }).catch(ignorerErreur("configurateur"));
    await db.activity.create({ data: { organizationId: orgId, type: e.canal === "texto" ? "AUTRE" : "COURRIEL", contenu: `${e.relance ? "Relance" : "Lien"} du configurateur 3D « ${c.titre} » envoyé (${envoyes.join(" + ")})`, leadId: c.leadId, clientId: c.leadId ? null : c.clientId } });
    if (!e.relance) {
      const { mettreProposition3D } = await import("@/lib/leads/etape-proposition");
      await mettreProposition3D(c.leadId, "configurateur 3D envoyé");
    }
  }
  return { envoyes, erreurs };
}

// ------------------------------------------------------------------ page publique

/** Partage valide d'un jeton (organisation déjà posée par la ligne). null = lien invalide, expiré ou révoqué. */
export async function resoudreToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  const { db } = await prismaOrg();
  const p = await db.configurateurPartage.findUnique({ where: { token }, include: { configurateur: { select: { id: true, titre: true, statut: true, leadId: true, clientId: true, projectId: true, plancheId: true, lead: { select: { title: true, assignedToId: true } }, client: { select: { name: true } } } } } });
  if (!p || p.revoqueLe || (p.expireLe && p.expireLe < new Date()) || p.configurateur.statut === "ARCHIVE") return null;
  const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: p.configurateurId, version: p.versionFigee } } });
  if (!v) return null;
  return { partage: p, scene: configSceneSchema.parse(v.scene) };
}

/**
 * Autres pièces du même client dans un lien (cuisine + salle de bain…) : configurateurs du même lead ou client qui ont
 * un partage ACTIF (non révoqué, non expiré, non archivé). Un configurateur jamais partagé n'est jamais montré.
 * Organisation déjà posée par la ligne. Liste vide : une seule pièce (pas de sélecteur).
 */
export async function piecesDuLien(r: NonNullable<Awaited<ReturnType<typeof resoudreToken>>>): Promise<{ token: string; nom: string; courante: boolean }[]> {
  const c = r.partage.configurateur;
  const proprietaire = [...(c.leadId ? [{ leadId: c.leadId }] : []), ...(c.clientId ? [{ clientId: c.clientId }] : [])];
  if (!proprietaire.length) return [];
  const { db } = await prismaOrg();
  const maintenant = new Date();
  const autres = await db.configurateur.findMany({
    where: { id: { not: c.id }, statut: { not: "ARCHIVE" }, OR: proprietaire },
    orderBy: { createdAt: "asc" }, take: 8,
    select: { id: true, createdAt: true, partages: { where: { revoqueLe: null, OR: [{ expireLe: null }, { expireLe: { gt: maintenant } }] }, orderBy: { createdAt: "desc" }, take: 1, select: { token: true, versionFigee: true } } },
  });
  const soeurs: { token: string; scene: ConfigScene; createdAt: Date }[] = [];
  for (const a of autres) {
    const p = a.partages[0];
    if (!p) continue;
    const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: a.id, version: p.versionFigee } }, select: { scene: true } });
    const sc = v ? configSceneSchema.safeParse(v.scene) : null;
    if (sc?.success) soeurs.push({ token: p.token, scene: sc.data, createdAt: a.createdAt });
  }
  if (!soeurs.length) return [];
  const courante = await db.configurateur.findUnique({ where: { id: c.id }, select: { createdAt: true } });
  const toutes = [...soeurs.map((x) => ({ ...x, courante: false })), { token: r.partage.token, scene: r.scene, createdAt: courante?.createdAt ?? maintenant, courante: true }]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const noms = libellesPieces(toutes.map((x) => x.scene));
  return toutes.map((x, i) => ({ token: x.token, nom: noms[i], courante: x.courante }));
}

/** Compte une ouverture de la page (robots et équipe exclus en amont) ; la première crée une activité. */
export async function compterVueConfigurateur(token: string): Promise<void> {
  const r = await resoudreToken(token);
  if (!r) return;
  const { db, orgId } = await prismaOrg();
  const premiere = r.partage.vues === 0;
  // une ouverture par 30 minutes suffit (rechargements)
  if (r.partage.derniereVueLe && Date.now() - r.partage.derniereVueLe.getTime() < 30 * 60_000) {
    await db.configurateurPartage.update({ where: { id: r.partage.id }, data: { derniereVueLe: new Date() } });
    return;
  }
  await db.configurateurPartage.update({ where: { id: r.partage.id }, data: { vues: { increment: 1 }, derniereVueLe: new Date() } });
  if (premiere) {
    const c = r.partage.configurateur;
    await db.activity.create({ data: { organizationId: orgId, type: "NOTE", contenu: `Le client a ouvert son configurateur 3D « ${c.titre} » pour la première fois`, leadId: c.leadId, clientId: c.leadId ? null : c.clientId } });
  }
}

/** Suivi anonyme envoyé par la page client (organisation déjà posée par la ligne). */
export async function enregistrerSuivi(token: string, recu: unknown): Promise<void> {
  const r = await resoudreToken(token);
  if (!r) return;
  const { db } = await prismaOrg();
  const p = await db.configurateurPartage.findUnique({ where: { id: r.partage.id }, select: { suivi: true } });
  await db.configurateurPartage.update({ where: { id: r.partage.id }, data: { suivi: fusionnerSuivi(p?.suivi, recu) as unknown as Prisma.InputJsonValue } });
}

const ENVOIS_PAR_HEURE = 10;

export interface OptionRecue { libelle?: string | null; choix: unknown; image?: Buffer | null }
export interface ChoixRecu {
  choix?: unknown; image?: Buffer | null; options?: OptionRecue[]; message?: string | null; appareil?: string | null;
  /** Notes posées par le client dans la 3D (A1), vérifiées par verifierNotesClient. */
  notes?: unknown;
  /** Images de sa galerie « Mes images » (A2) : JPEG ou PNG, MAX_IMAGES_GALERIE au plus. */
  galerie?: Buffer[];
}

/** Choix rangés en base : finis + couleur par mur (« __murs ») + styles (« __styles ») + aménagements (« __amenagements »). */
function finisPourBase(choix: Choix): Prisma.InputJsonValue {
  return {
    ...choix.finis,
    ...(choix.murs && Object.keys(choix.murs).length ? { __murs: choix.murs } : {}),
    ...(choix.styles && Object.keys(choix.styles).length ? { __styles: choix.styles } : {}),
    ...(choix.amenagements && Object.keys(choix.amenagements).length ? { __amenagements: choix.amenagements } : {}),
  } as Prisma.InputJsonValue;
}

/**
 * Réception des choix du client (page publique) : une combinaison, ou jusqu'à 3 (« Option A, B, C ») envoyées
 * ensemble. Une ligne par combinaison ; une seule activité, une seule tâche et un seul texto pour l'équipe.
 */
export async function recevoirChoix(token: string, recu: ChoixRecu): Promise<{ ok: true }> {
  const r = await resoudreToken(token);
  if (!r) throw new ErreurConfigurateur("Ce lien n'est plus valide.");
  const { db, orgId } = await prismaOrg();
  const options: OptionRecue[] = recu.options?.length ? recu.options.slice(0, 3) : [{ choix: recu.choix, image: recu.image ?? null }];
  const depuis = new Date(Date.now() - 3_600_000);
  const recents = await db.configurateurChoix.count({ where: { partageId: r.partage.id, createdAt: { gte: depuis } } });
  if (recents + options.length > ENVOIS_PAR_HEURE) throw new ErreurConfigurateur("Trop d'envois en peu de temps : réessayez dans une heure.");
  const catalogue = await catalogueOrg();
  const verifiees = options.map((o) => ({ ...o, libelle: (o.libelle ?? "").trim().slice(0, 40) || null, choix: verifierChoixClient(r.scene, catalogue, o.choix) }));
  if (verifiees.some((o) => !o.choix)) throw new ErreurConfigurateur("Choix invalides : rechargez la page.");
  for (const o of verifiees) if (o.image && o.image.length && (!estPng(o.image) || o.image.length > MAX_CAPTURE)) throw new ErreurConfigurateur("Image invalide (PNG de 5 Mo au plus).");
  // notes et images du client : tout est vérifié AVANT la moindre écriture
  let notes: NoteClient[];
  try { notes = verifierNotesClient(recu.notes); } catch (e) { if (e instanceof NotesInvalides) throw new ErreurConfigurateur(e.message); throw e; }
  if (notes.length) {
    const deja = await db.configurateurNote.count({ where: { configurateurId: r.partage.configurateurId, source: "CLIENT", choix: { partageId: r.partage.id } } });
    if (deja + notes.length > MAX_NOTES_PAR_LIEN) throw new ErreurConfigurateur("Trop de notes envoyées par ce lien : écrivez plutôt votre commentaire dans le message.");
  }
  const galerie = (recu.galerie ?? []).filter((b) => b && b.length);
  if (galerie.length > MAX_IMAGES_GALERIE) throw new ErreurConfigurateur(`${MAX_IMAGES_GALERIE} images au plus par envoi.`);
  for (const b of galerie) if ((!estJpeg(b) && !estPng(b)) || b.length > MAX_IMAGE_GALERIE) throw new ErreurConfigurateur("Image invalide (JPEG ou PNG de 1,5 Mo au plus).");
  const message = (recu.message ?? "").trim().slice(0, 2000) || null;
  const c = r.partage.configurateur;

  const ids: string[] = [];
  const blocs: string[] = [];
  for (const o of verifiees) {
    const imageDocumentId = o.image && o.image.length ? await enregistrerImageClient(o.image, c, `Choix du client${o.libelle ? ` (${o.libelle})` : ""} — ${c.titre}.png`) : null;
    const ligne = await db.configurateurChoix.create({
      data: { organizationId: orgId, configurateurId: c.id, partageId: r.partage.id, variantes: o.choix!.variantes as Prisma.InputJsonValue, finis: finisPourBase(o.choix!), message, libelle: o.libelle, imageDocumentId, appareil: recu.appareil?.slice(0, 80) ?? null },
    });
    ids.push(ligne.id);
    const lignes = texteChoix(r.scene, catalogue, o.choix!);
    blocs.push(`${verifiees.length > 1 ? `${o.libelle ?? "Option"} :\n` : ""}- ${lignes.join("\n- ")}`);
  }
  const qui = c.client?.name ?? c.lead?.title ?? "Le client";
  // galerie « Mes images » : au dossier du client, rattachée à la première ligne de l'envoi
  const galerieIds: string[] = [];
  for (const [i, b] of galerie.entries()) {
    galerieIds.push(await enregistrerImageClient(b, c, `Image du client ${i + 1} — ${c.titre}.${estPng(b) ? "png" : "jpg"}`));
  }
  if (galerieIds.length) await db.configurateurChoix.update({ where: { id: ids[0] }, data: { galerieDocumentIds: galerieIds } });
  // notes du client : notes du configurateur (source CLIENT), numérotées à la suite, sur la version qu'il a vue
  const notesTexte: string[] = [];
  if (notes.length) {
    const derniere = await db.configurateurNote.findFirst({ where: { configurateurId: c.id }, orderBy: { numero: "desc" }, select: { numero: true } });
    let numero = derniere?.numero ?? 0;
    for (const n of notes) {
      numero++;
      await db.configurateurNote.create({
        data: { organizationId: orgId, configurateurId: c.id, version: r.partage.versionFigee, numero, x: n.x, y: n.y, z: n.z, texte: n.texte, zoneId: n.zoneId ?? null, elementId: n.elementId ?? null, auteurNom: `Client : ${qui}`.slice(0, 120), source: "CLIENT", choixId: ids[0] },
      });
      const zone = n.zoneId ? r.scene.zones.find((z) => z.id === n.zoneId)?.titre : undefined;
      notesTexte.push(`${numero}. « ${n.texte} »${zone ? ` (${zone})` : ""}`);
    }
  }
  await db.configurateur.update({ where: { id: c.id }, data: { statut: "CHOIX_RECUS" } });
  const plusieurs = verifiees.length > 1 ? ` (${verifiees.length} combinaisons à comparer)` : "";
  const extras = [notes.length ? pluriel(notes.length, "note") + " dans la 3D" : "", galerieIds.length ? pluriel(galerieIds.length, "image") + " enregistrée" + (galerieIds.length > 1 ? "s" : "") : ""].filter(Boolean);
  const avecExtras = extras.length ? ` avec ${extras.join(" et ")}` : "";
  const blocNotes = notes.length ? `\nNotes du client dans la 3D (${notes.length}) :\n${notesTexte.join("\n")}` : "";
  const blocImages = galerieIds.length ? `\n${pluriel(galerieIds.length, "image")} de sa galerie jointe${galerieIds.length > 1 ? "s" : ""} au dossier (Configurateur 3D).` : "";
  await db.activity.create({
    data: { organizationId: orgId, type: "NOTE", contenu: `${qui} a envoyé ses choix${plusieurs}${avecExtras} (configurateur 3D « ${c.titre} ») :\n${blocs.join("\n")}${message ? `\nMessage : « ${message} »` : ""}${blocNotes}${blocImages}`, leadId: c.leadId, clientId: c.leadId ? null : c.clientId },
  });
  if (c.plancheId) {
    await db.plancheMateriaux.update({ where: { id: c.plancheId }, data: { avisReponduAt: new Date(), avisCommentaire: message ?? undefined } }).catch(ignorerErreur("configurateur"));
  }
  // Avis : la personne assignée au lead (pousse + tâche), sinon l'admin.
  const lien = lienCrm(`/configurateurs/${c.id}?choix=${ids[0]}`);
  await db.todo.create({
    data: { organizationId: orgId, titre: `Choix reçus${plusieurs}${avecExtras} : ${c.titre}`.slice(0, 200), description: `${qui} a envoyé ses choix depuis le configurateur 3D${avecExtras}.\n${blocs.join("\n")}${message ? `\n\nMessage : ${message}` : ""}${blocNotes ? `\n${blocNotes}\n(les notes sont dans l'éditeur, couleur « Client »)` : ""}${blocImages}\n\n${lien}`, priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(), leadId: c.leadId, clientId: c.leadId ? null : c.clientId, assignedToId: c.lead?.assignedToId ?? null, origine: "CONFIGURATEUR", sourceRef: ids[0] },
  }).catch(ignorerErreur("configurateur"));
  await texterAdmin(`🧩 ${qui} a envoyé ses choix${plusieurs}${avecExtras} (configurateur 3D « ${c.titre} »)${message ? ` : « ${message.slice(0, 160)} »` : ""} ${lien}`).catch(ignorerErreur("configurateur"));
  return { ok: true };
}

async function enregistrerImageClient(octets: Buffer, c: { id: string; leadId: string | null; clientId: string | null; projectId: string | null }, nom: string): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const png = estPng(octets);
  const type = png ? "image/png" : "image/jpeg";
  const cle = await nouvelleCle(`${randomUUID()}.${png ? "png" : "jpg"}`);
  await stockage().put(cle, octets, type);
  const dossier = await dossierConfigurateur();
  const doc = await db.document.create({
    data: { organizationId: orgId, nom: nom.slice(0, 180), cheminFichier: cle, type, taille: octets.length, categorie: "PHOTO", folderId: dossier, leadId: c.leadId, clientId: c.clientId, projectId: c.projectId, visibleClient: true },
  });
  return doc.id;
}

async function dossierConfigurateur(): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const nom = "Configurateur 3D";
  const f = await db.folder.findFirst({ where: { nom, parentId: null } });
  if (f) return f.id;
  return (await db.folder.create({ data: { organizationId: orgId, nom, parentId: null } })).id;
}

// ------------------------------------------------------------------ appliquer les choix

const ELEMENT_DU_ROLE: Record<RoleFini, string> = {
  armoiresHaut: "armoires", armoiresBas: "armoires", comptoir: "comptoir", dosseret: "dosseret", poignees: "poignees", plancher: "plancher", murs: "peinture", mursAccent: "peinture", moulures: "moulures", armoiresIlot: "armoires",
  // salle de bain (C7) : éléments de la planche de salle de bain (lib/materiaux/elements.ts)
  ceramiqueDouche: "murs_douche", plancherDouche: "douche_bain",
};

/** Description des éléments de planche à partir des choix (aucun prix, aucun code produit). */
export function elementsDepuisChoix(scene: ConfigScene, catalogue: Awaited<ReturnType<typeof catalogueOrg>>, choix: Choix, piece: string): ElementPlanche[] {
  const nomDe = (role: RoleFini) => {
    const f = scene.finis[role];
    if (!f) return null;
    return catalogue.find((c) => c.famille === f.catalogue && c.cle === choix.finis[role])?.nom ?? choix.finis[role] ?? null;
  };
  const parCle = new Map<string, string[]>();
  // armoires réglées par zone (B2) : « haut : Blanc pur, portes shaker ; îlot : Vert forêt, portes plates »
  const armoiresZones = texteArmoires(scene, catalogue, choix);
  const cleArmoires = piece === "SALLE_DE_BAIN" ? "vanite" : "armoires";
  if (armoiresZones.length) parCle.set(cleArmoires, armoiresZones.map((z) => `${z.zone === "ilot" ? "îlot" : z.titre.toLowerCase()} : ${z.texte}`));
  for (const role of Object.keys(ELEMENT_DU_ROLE) as RoleFini[]) {
    if (armoiresZones.length && (role === "armoiresHaut" || role === "armoiresBas" || role === "armoiresIlot")) continue;
    const nom = nomDe(role);
    if (!nom) continue;
    let cle = ELEMENT_DU_ROLE[role];
    if (piece === "SALLE_DE_BAIN" && cle === "armoires") cle = "vanite";
    const etiquette = role === "armoiresHaut" ? `haut : ${nom}` : role === "armoiresBas" ? `bas et îlot : ${nom}` : role === "mursAccent" ? `mur d'accent : ${nom}` : nom;
    parCle.set(cle, [...(parCle.get(cle) ?? []), etiquette]);
  }
  for (const m of mursClient(scene, catalogue)) {
    const cle = choix.murs?.[m.id];
    if (!cle) continue;
    parCle.set("peinture", [...(parCle.get("peinture") ?? []), `${m.nom} : ${m.finis.find((f) => f.cle === cle)?.nom ?? cle}`]);
  }
  // styles : finition de la peinture, forme des poignées, style des portes et poses, ajoutés à la description
  const nomStyle = (k: CleStyle) => { const v = choix.styles?.[k] ?? scene.styles?.[k]?.defaut; return v ? STYLES[k].valeurs.find((x) => x.cle === v)?.nom : undefined; };
  const fin = scene.styles?.finitionPeinture ? nomStyle("finitionPeinture") : undefined;
  if (fin && parCle.has("peinture")) parCle.set("peinture", [...parCle.get("peinture")!, `fini ${fin.toLowerCase()}`]);
  const forme = scene.styles?.formePoignees ? nomStyle("formePoignees") : undefined;
  if (forme && parCle.has("poignees")) parCle.set("poignees", [...parCle.get("poignees")!, `forme : ${forme.toLowerCase()}`]);
  const porte = scene.styles?.styleArmoires && !armoiresZones.length ? nomStyle("styleArmoires") : undefined;
  if (porte && parCle.has("armoires")) parCle.set("armoires", [...parCle.get("armoires")!, `portes : ${porte.toLowerCase()}`]);
  // céramique : format, pose effective, joint et hauteur du dosseret (« Zellige blanc cassé, 3x12, pose verticale,
  // joint gris pâle 1/16 po, jusqu'au plafond ») ; les valeurs d'origine ne sont pas répétées
  for (const surface of ["dosseret", "plancher"] as const) {
    const d = detailsSurface(scene, catalogue, choix, surface).texte;
    if (d.length && parCle.has(surface)) parCle.set(surface, [`${parCle.get(surface)!.join(" ; ")}, ${d.join(", ")}`]);
  }
  // aménagements intérieurs par armoire : ajoutés aux armoires (« aménagements : armoire du bas de 15 po : poubelle… »)
  const am = texteAmenagementsArmoires(scene, choix);
  if (am.length) parCle.set(cleArmoires, [...(parCle.get(cleArmoires) ?? []), `aménagements : ${am.map((a) => `${a.armoire} : ${a.texte}`).join(" ; ")}`]);
  // salle de bain (C7) : céramique de la douche, douche ou bain, vanité, miroir et éclairage, robinetterie
  if (piece === "SALLE_DE_BAIN") for (const [k, el] of elementsSdb(scene, catalogue, choix)) parCle.set(k, [...(k === "vanite" || k === "murs_douche" ? parCle.get(k) ?? [] : []), ...el]);
  // éclairage choisi (suspensions, encastrés) : élément « Éclairage » de la planche (pas pour une salle de bain)
  if (piece !== "SALLE_DE_BAIN") {
    const mob = texteMobilier(scene, choix, modulesActifs(scene, choix).map((a) => a.module)).lignes;
    const ecl = [
      ...mob.filter((l) => l.surface === "luminaires").map((l) => l.texte.replace(/^Luminaires : /, "")),
      ...mob.filter((l) => l.surface === "encastres" && /oui/.test(l.texte)).map((l) => `encastrés au plafond (${l.texte.match(/\((\d+)\)/)?.[1] ?? ""})`),
    ];
    // éclairage des armoires (lot 3) : « ruban DEL sous les armoires du haut, plinthe lumineuse, 2700 K chaude »
    const ea = texteEclairageArmoires(eclairageArmoires(scene, choix), scene);
    if (ea) ecl.push(ea.replace(/^Éclairage des armoires : /, "armoires : "));
    if (ecl.length) parCle.set("eclairage", ecl);
    // évier et robinet choisis : élément « Évier et robinet » (« évier à tablier…, granit noir ; robinet commercial… ») ;
    // le fini des électros n'a pas d'élément de planche (il est dans le récapitulatif et le devis)
    const equip = texteEquipements(scene, choix, modulesActifs(scene, choix).map((a) => a.module)).lignes;
    const ev = equip.filter((l) => l.surface !== "electros").map((l) => l.texte.charAt(0).toLowerCase() + l.texte.slice(1).replace(" : ", " "));
    if (ev.length) parCle.set("evier", ev);
    // gadgets de cuisine (scene/gadgets.ts) : plomberie avec l'évier, le reste avec les armoires
    const gad = textePlancheGadgets(scene, choix, modulesActifs(scene, choix).map((a) => a.module));
    if (gad.evier.length) parCle.set("evier", [...(parCle.get("evier") ?? []), ...gad.evier]);
    if (gad.armoires.length) parCle.set("armoires", [...(parCle.get("armoires") ?? []), ...gad.armoires]);
  }
  // moulures choisies (couronne, cache-lumière, plinthes, cadrages, corbeaux…) : élément « moulures » de la planche
  const mou = texteMoulures(scene, choix);
  if (mou.length) parCle.set("moulures", [...(parCle.get("moulures") ?? []), ...mou]);
  return [...parCle.entries()].map(([cle, d]) => ({ cle, description: d.join(" ; ") }));
}

/** Éléments de planche propres à la salle de bain, d'après les choix (rien pour ce qui n'est pas dans le plan). */
function elementsSdb(scene: ConfigScene, catalogue: Awaited<ReturnType<typeof catalogueOrg>>, choix: Choix): [string, string[]][] {
  const mods = modulesActifs(scene, choix).map((a) => a.module);
  const sdb = choixSdb(scene, choix);
  const nom = (k: CleStyle) => (STYLES[k].valeurs.find((x) => x.cle === valeurSdb(scene, choix, k))?.nom ?? "").toLowerCase();
  const nomFini = (role: "ceramiqueDouche" | "plancherDouche") => {
    const f = scene.finis[role];
    return f ? catalogue.find((c) => c.famille === f.catalogue && c.cle === choix.finis[role])?.nom ?? choix.finis[role] ?? null : null;
  };
  const out: [string, string[]][] = [];
  const douche = mods.some((m) => m.type === "douche"), bain = mods.some((m) => m.type === "bain");
  if (douche || bain) {
    const d = detailsSurface(scene, catalogue, choix, "ceramiqueDouche").texte;
    if (d.length) out.push(["murs_douche", [`${d.join(", ")}`]]);
  }
  if (douche) {
    const l = [`douche en céramique ${nom("entreeDouche")}`, nom("porteDouche"), nom("drainDouche")];
    if (sdb.niche !== "aucune") l.push(`${nom("nicheDouche")} (${nom("hauteurNiche")}, ${nom("carrelageNiche")})`);
    if (sdb.banc !== "aucun") l.push(nom("bancDouche"));
    const pd = nomFini("plancherDouche");
    const dp = detailsSurface(scene, catalogue, choix, "plancherDouche").texte;
    if (pd || dp.length) l.push(`plancher de douche : ${[pd, ...dp].filter(Boolean).join(", ")}`);
    out.push(["douche_bain", [l.join(", ")]]);
  } else if (bain) out.push(["douche_bain", [nom("styleBain")]]);
  if (mods.some((m) => m.type === "vanite" && m.meuble)) {
    out.push(["vanite", [`${nom("typeVanite")}${sdb.largeurVanite !== "origine" ? `, ${sdb.largeurVanite} po` : ""}, ${nom("vasqueVanite")}`]]);
    out.push(["miroir", [`${nom("miroirVanite")}, ${nom("luminaireVanite")}`]]);
  }
  const rob = [nom("finiRobinetterie")];
  if (sdb.offert && mods.some((m) => m.type === "toilette")) rob.push(`toilette ${nom("typeToilette")}`);
  if (mods.some((m) => m.type === "accessoiresSdb") && sdb.accessoires !== "aucun") rob.push(nom("accessoiresSdb"));
  if (sdb.offert) out.push(["robinetterie", [rob.join(", ")]]);
  return out;
}

/** Copie les choix reçus vers la planche de matériaux (et une variante de la fiche) ; marque le choix comme traité. */
export async function appliquerChoix(choixId: string): Promise<{ planche: string | null; variante: string | null; resume: string[] }> {
  const { db, orgId } = await prismaOrg();
  const ligne = await db.configurateurChoix.findUnique({ where: { id: choixId }, include: { partage: true, configurateur: true } });
  if (!ligne) throw new ErreurConfigurateur("Choix introuvable.");
  const c = ligne.configurateur;
  const v = await db.configurateurVersion.findUnique({ where: { configurateurId_version: { configurateurId: c.id, version: ligne.partage.versionFigee } } });
  const scene = configSceneSchema.parse(v?.scene ?? c.scene);
  const choix = choixDeLigne(scene, ligne);
  const catalogue = await catalogueOrg({ inclureInactifs: true });
  const lignes = texteChoix(scene, catalogue, choix);
  const resume: string[] = [];

  // planche : la planche rattachée, sinon une nouvelle (piece d'après la fiche, sinon CUISINE)
  let plancheId = c.plancheId;
  let piece = "CUISINE";
  if (c.ficheId) piece = (await db.fichePiece.findUnique({ where: { id: c.ficheId }, select: { type: true } }))?.type ?? piece;
  const disposition = zonesClient(scene).map((z) => `${z.titre} : ${z.variantes?.find((x) => x.id === choix.variantes[z.id])?.titre ?? "—"}`);
  const notes = `Choix du client (configurateur 3D « ${c.titre} », ${new Date().toLocaleDateString("fr-CA", { timeZone: "America/Toronto" })}) :\n- ${disposition.join("\n- ")}${ligne.message ? `\nMessage : « ${ligne.message} »` : ""}`;
  const nouveaux = elementsDepuisChoix(scene, catalogue, choix, piece);
  if (plancheId) {
    const p = await db.plancheMateriaux.findUnique({ where: { id: plancheId } });
    if (p) {
      const actuels = normaliserElements(p.piece, p.elements);
      const fusion = actuels.map((e) => ({ ...e, description: nouveaux.find((n) => n.cle === e.cle)?.description ?? e.description }));
      for (const n of nouveaux) if (!fusion.some((e) => e.cle === n.cle)) fusion.push(n);
      await db.plancheMateriaux.update({ where: { id: p.id }, data: { elements: fusion as unknown as Prisma.InputJsonValue, notes: [p.notes, notes].filter(Boolean).join("\n\n"), avisStatut: "APPROUVEE", avisReponduAt: ligne.createdAt, renduIds: ligne.imageDocumentId && !p.renduIds.includes(ligne.imageDocumentId) ? [...p.renduIds, ligne.imageDocumentId] : p.renduIds } });
      resume.push(`Planche « ${p.nom} » mise à jour`);
    } else plancheId = null;
  }
  if (!plancheId) {
    const p = await db.plancheMateriaux.create({
      data: { organizationId: orgId, leadId: c.leadId, clientId: c.clientId, ficheId: c.ficheId, projectId: c.projectId, piece: piece as never, nom: `${c.titre} (choix 3D)`, elements: nouveaux as unknown as Prisma.InputJsonValue, notes, avisStatut: "APPROUVEE", avisReponduAt: ligne.createdAt, renduIds: ligne.imageDocumentId ? [ligne.imageDocumentId] : [] },
    });
    plancheId = p.id;
    await db.configurateur.update({ where: { id: c.id }, data: { plancheId } });
    resume.push(`Planche « ${p.nom} » créée`);
  }
  // variante de la fiche : une note avec la disposition choisie (les clés de finis de la fiche sont d'un autre catalogue)
  let varianteId: string | null = null;
  if (c.ficheId) {
    const ordre = ((await db.variantePiece.aggregate({ where: { ficheId: c.ficheId }, _max: { ordre: true } }))._max.ordre ?? 0) + 1;
    const vp = await db.variantePiece.create({ data: { organizationId: orgId, ficheId: c.ficheId, nom: `Choix du client (3D) ${new Date().toLocaleDateString("fr-CA", { timeZone: "America/Toronto" })}`.slice(0, 80), ordre, notes: lignes.join("\n") } });
    varianteId = vp.id;
    resume.push("Variante de la fiche créée");
  }
  if (c.estimateId) {
    const e = await db.estimate.findUnique({ where: { id: c.estimateId }, select: { plancheIds: true, renduIds: true } });
    if (e) {
      const data: { plancheIds?: string[]; renduIds?: string[] } = {};
      if (!e.plancheIds.includes(plancheId)) { data.plancheIds = [...e.plancheIds, plancheId]; resume.push("Planche ajoutée à l'estimation"); }
      // l'image 3D choisie par le client va dans le PDF de soumission (4 images au plus, dans l'ordre)
      if (ligne.imageDocumentId && !e.renduIds.includes(ligne.imageDocumentId) && e.renduIds.length < 4) { data.renduIds = [...e.renduIds, ligne.imageDocumentId]; resume.push("Image 3D du client ajoutée aux images de la soumission"); }
      if (Object.keys(data).length) await db.estimate.update({ where: { id: c.estimateId }, data });
    }
  }
  await db.configurateurChoix.update({ where: { id: choixId }, data: { traiteLe: new Date() } });
  return { planche: plancheId, variante: varianteId, resume };
}

// ------------------------------------------------------------------ relances (jamais d'envoi automatique)

export const JOURS_AVANT_RELANCE = 5;

/** Configurateurs envoyés sans choix depuis N jours : une tâche pour l'admin (une seule par lien). */
export async function relancesConfigurateurs(orgId: string, maintenant = new Date()): Promise<number> {
  // une fois par heure par organisation
  const r = reglagesDe(orgId);
  const heure = maintenant.toISOString().slice(0, 13);
  if ((await r.lire("configurateur:relances")) === heure) return 0;
  await r.ecrire("configurateur:relances", heure);
  const { db } = await prismaOrg();
  const limite = new Date(maintenant.getTime() - JOURS_AVANT_RELANCE * 86_400_000);
  const partages = await db.configurateurPartage.findMany({
    where: { revoqueLe: null, createdAt: { lte: limite }, configurateur: { statut: "ENVOYE" }, choix: { none: {} } },
    include: { configurateur: { select: { id: true, titre: true, leadId: true, clientId: true, lead: { select: { assignedToId: true } } } } },
    take: 50,
  });
  let n = 0;
  for (const p of partages) {
    const deja = await db.todo.findFirst({ where: { origine: "CONFIGURATEUR", sourceRef: `relance:${p.id}` }, select: { id: true } });
    if (deja) continue;
    const c = p.configurateur;
    await db.todo.create({
      data: {
        organizationId: orgId, titre: `Configurateur 3D sans réponse : ${c.titre}`, priorite: "NORMALE", statut: "A_FAIRE", echeance: maintenant,
        description: `${p.vues > 0 ? `Le client a ouvert la page ${p.vues} fois mais n'a rien envoyé : proposer de regarder les options ensemble au téléphone.` : "Le client n'a jamais ouvert la page."}\nRelance préparée (à approuver) : outil configurateur_envoyer avec relance=true.\n${lienEditeur(c.id)}`,
        leadId: c.leadId, clientId: c.leadId ? null : c.clientId, assignedToId: c.lead?.assignedToId ?? null, origine: "CONFIGURATEUR", sourceRef: `relance:${p.id}`,
      },
    });
    n++;
  }
  if (n) journal.info(`[configurateur] ${n} tâche(s) de relance créée(s)`);
  return n;
}

export function empreinte(ua: string): string {
  return createHash("sha256").update(ua).digest("hex").slice(0, 16);
}

