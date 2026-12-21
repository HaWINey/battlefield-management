"use server";

import { revalidatePath } from "next/cache";
import { action, type ResultatAction } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { verifierLimite } from "@/lib/rate-limit";
import { nouvelleCle, stockage } from "@/lib/storage";
import { ficheSaisieSchema, validerFiche, type Probleme } from "@/lib/fiches/validation";
import { synchroniserContenu } from "@/lib/fiches/donnees";
import { preparerPhoto, TAILLE_MAX_PHOTO } from "@/lib/portail/photos";
import { CATALOGUE_ELEMENTS, elementPermis, LIBELLE_TYPE_PIECE, TYPES_PIECE, type FicheSaisie, type TypePiece } from "@/lib/fiches/types";

/**
 * Croquis de mesures (tableau blanc au téléphone) : une autre façon de REMPLIR les fiches de
 * mesures existantes (FichePiece / MurPiece), plus des photos rattachées à un mur.
 * Rôles de Exemple seulement (SUPERADMIN toujours admis) ; un compte SOUS_TRAITANT est refusé.
 */
const ROLES = ["ADMIN", "OFFICE"] as const;
/** Une entrée d'audit « modifiée » par fiche au plus toutes les 15 min (enregistrement à mesure). */
const AUDIT_FENETRE_MS = 15 * 60 * 1000;
const CLE_ENVOI = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Nouvelle fiche VIDE (sans murs : c'est le croquis qui les donne), rattachée à un projet, un lead ou un client. */
export const creerCroquis = action({ nom: "fiches.croquis.creer", roles: [...ROLES] }, () => async (
  user,
  input: { type: TypePiece; nom?: string | null; leadId?: string | null; clientId?: string | null; projectId?: string | null },
): Promise<ResultatAction & { id?: string }> => {
  await exigerFonctionActive("fiches");
  if (!TYPES_PIECE.includes(input.type)) return { ok: false, error: "Type de pièce invalide." };
  const { db } = await prismaOrg();
  let clientId = input.clientId || null;
  let leadId = input.leadId || null;
  const projectId = input.projectId || null;
  if (projectId) {
    const p = await db.project.findUnique({ where: { id: projectId }, select: { clientId: true, leadId: true } });
    if (!p) return { ok: false, error: "Projet introuvable." };
    clientId = p.clientId;
    leadId = p.leadId;
  } else if (leadId) {
    const l = await db.lead.findUnique({ where: { id: leadId }, select: { clientId: true } });
    if (!l) return { ok: false, error: "Lead introuvable." };
    clientId = clientId ?? l.clientId;
  }
  if (!projectId && !leadId && !clientId) return { ok: false, error: "Une fiche doit être rattachée à un projet, un lead ou un client." };
  if (clientId && !projectId && !(await db.client.findUnique({ where: { id: clientId }, select: { id: true } }))) return { ok: false, error: "Client introuvable." };

  const nom = (input.nom ?? "").trim().slice(0, 120) || LIBELLE_TYPE_PIECE[input.type];
  const fiche = await db.fichePiece.create({
    data: { organizationId: await getOrgId(), type: input.type, nom, clientId, leadId, projectId },
    select: { id: true },
  });
  await recordAudit({ entityType: "FICHE_PIECE", entityId: fiche.id, action: "CREATE", user, summary: `Fiche « ${nom} » créée (croquis de mesures)` });
  if (projectId) revalidatePath(`/projets/${projectId}`);
  if (leadId) revalidatePath(`/leads/${leadId}`);
  if (clientId) revalidatePath(`/clients/${clientId}`);
  return { ok: true, id: fiche.id };
});

/**
 * Enregistrement À MESURE de toute la saisie du croquis (mêmes règles que l'éditeur : forme vérifiée,
 * incohérences enregistrées quand même et renvoyées). Une fiche qui a des VARIANTES ne change pas de
 * forme ici (ses variantes retirent des murs précis) : seulement les mesures, noms et notes.
 */
export const enregistrerCroquis = action({ nom: "fiches.croquis.enregistrer", roles: [...ROLES] }, () => async (
  user,
  id: string,
  saisie: FicheSaisie,
): Promise<ResultatAction & { erreurs?: Probleme[]; enregistreLe?: string; idsAttribues?: Record<string, string> }> => {
  await exigerFonctionActive("fiches");
  const forme = ficheSaisieSchema.safeParse(saisie);
  if (!forme.success) return { ok: false, error: "Saisie invalide : " + forme.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} — ${i.message}`).join(" ; ") };
  const d = forme.data as FicheSaisie;
  const enDouble = (refs: string[]) => refs.length !== new Set(refs).size;
  if (enDouble(d.murs.map((m) => m.ref)) || enDouble(d.elements.map((e) => e.ref))) return { ok: false, error: "Saisie invalide : identifiant de mur ou d'élément en double." };
  const horsType = d.elements.find((e) => !elementPermis(e.type, d.type));
  if (horsType) return { ok: false, error: `« ${CATALOGUE_ELEMENTS[horsType.type].libelle} » n'est pas prévu pour une pièce de type « ${LIBELLE_TYPE_PIECE[d.type]} » : retirez-le ou changez le type.` };

  const { db } = await prismaOrg();
  const avant = await db.fichePiece.findUnique({
    where: { id },
    select: { id: true, clientId: true, leadId: true, projectId: true, murs: { select: { id: true, direction: true }, orderBy: { ordre: "asc" } }, _count: { select: { variantes: true } } },
  });
  if (!avant) return { ok: false, error: "Fiche introuvable." };
  if (avant._count.variantes > 0) {
    const memeForme = avant.murs.length === d.murs.length && avant.murs.every((m, i) => m.id === d.murs[i].ref && m.direction === d.murs[i].direction);
    if (!memeForme) return { ok: false, error: "Cette fiche a des variantes : changez la forme dans l'éditeur de la fiche (les mesures, noms et notes se changent ici)." };
  }
  const { erreurs } = validerFiche(d);
  const { idsAttribues } = await db.$transaction((tx) => synchroniserContenu(tx, id, d, user.id));

  const recent = await db.auditLog.findFirst({
    where: { entityType: "FICHE_PIECE", entityId: id, action: "UPDATE", createdAt: { gte: new Date(Date.now() - AUDIT_FENETRE_MS) } },
    select: { id: true },
  });
  if (!recent) {
    const mesures = d.murs.filter((m) => m.longueur.mm !== null).length;
    await recordAudit({ entityType: "FICHE_PIECE", entityId: id, action: "UPDATE", user, summary: `Fiche « ${d.nom} » modifiée au croquis — ${d.murs.length} murs (${mesures} mesurés)` });
  }
  if (avant.projectId) revalidatePath(`/projets/${avant.projectId}`);
  if (avant.clientId) revalidatePath(`/clients/${avant.clientId}`);
  if (avant.leadId) revalidatePath(`/leads/${avant.leadId}`);
  return { ok: true, erreurs, enregistreLe: new Date().toISOString(), idsAttribues };
});

/**
 * Une photo d'un mur — ou, avec `murId` null, une photo d'ENSEMBLE de la pièce (UNE par appel). Type reconnu au CONTENU et photo ré-encodée en JPEG (mêmes règles
 * que les envois du portail : 15 Mo au plus, métadonnées retirées sauf la date de prise de vue).
 * `cle` (UUID choisi par l'appareil) rend l'envoi IDEMPOTENT : un renvoi après une coupure ne crée pas
 * de doublon. La photo va dans les Fichiers : du projet si la fiche en a un, sinon du lead, sinon du client.
 */
export const ajouterPhotoMur = action({ nom: "fiches.croquis.photo", roles: [...ROLES] }, () => async (
  user,
  ficheId: string,
  murId: string | null,
  cle: string,
  envoi: FormData,
): Promise<ResultatAction & { documentId?: string; deja?: boolean; murInconnu?: boolean }> => {
  await exigerFonctionActive("fiches");
  if (!CLE_ENVOI.test(cle)) return { ok: false, error: "Envoi invalide." };
  const { db } = await prismaOrg();
  const fiche = await db.fichePiece.findUnique({ where: { id: ficheId }, select: { id: true, nom: true, projectId: true, leadId: true, clientId: true } });
  if (!fiche) return { ok: false, error: "Fiche introuvable." };
  if (murId !== null && typeof murId !== "string") return { ok: false, error: "Envoi invalide." };
  const mur = murId ? await db.murPiece.findFirst({ where: { id: murId, ficheId }, select: { id: true, ordre: true, nom: true } }) : null;
  // Mur pas encore enregistré (appareil hors ligne) : l'appareil réessaiera après l'enregistrement de la fiche.
  if (murId && !mur) return { ok: false, murInconnu: true, error: "Ce mur n'est pas encore enregistré." };

  const nomCle = `croquis-${cle}.jpg`;
  const deja = await db.document.findFirst({ where: { cheminFichier: { endsWith: nomCle }, ...(mur ? { murId: mur.id } : { fichePieceId: fiche.id }) }, select: { id: true } });
  if (deja) return { ok: true, documentId: deja.id, deja: true };
  if (!verifierLimite(`croquis:photos:${user.id}`, 120, 3600_000).ok) return { ok: false, error: "Trop de photos en peu de temps. Réessayez dans quelques minutes." };

  const fichier = envoi.get("photo");
  if (!(fichier instanceof File) || fichier.size === 0) return { ok: false, error: "Aucune photo reçue." };
  if (fichier.size > TAILLE_MAX_PHOTO) return { ok: false, error: "Photo trop lourde (15 Mo au plus)." };
  const p = await preparerPhoto(Buffer.from(await fichier.arrayBuffer()));
  if (!p.ok) return { ok: false, error: p.erreur };

  const cheminFichier = await nouvelleCle(nomCle);
  await stockage().put(cheminFichier, p.jpeg, "image/jpeg", { sansEcrasement: true });
  const jour = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium" }).format(new Date());
  const doc = await db.document.create({
    data: {
      organizationId: await getOrgId(),
      nom: `${fiche.nom} — ${mur ? `mur ${mur.ordre}${mur.nom ? ` (${mur.nom})` : ""}` : "vue d'ensemble"} — ${jour}.jpg`.slice(0, 200),
      cheminFichier,
      type: "image/jpeg",
      taille: p.jpeg.length,
      categorie: "PHOTO",
      prisLe: p.prisLe,
      murId: mur?.id ?? null,
      fichePieceId: mur ? null : fiche.id,
      projectId: fiche.projectId,
      leadId: fiche.projectId ? null : fiche.leadId,
      clientId: fiche.projectId || fiche.leadId ? null : fiche.clientId,
      uploadedById: user.id,
    },
    select: { id: true },
  });
  if (fiche.projectId) revalidatePath(`/projets/${fiche.projectId}`);
  return { ok: true, documentId: doc.id };
});

/** Rattache une fiche (plan) à un projet du même client ou du même lead ; projectId null = la détacher. */
export const rattacherFicheAuProjet = action({ nom: "fiches.croquis.rattacherProjet", roles: [...ROLES] }, () => async (user, ficheId: string, projectId: string | null): Promise<ResultatAction> => {
  await exigerFonctionActive("fiches");
  const { db } = await prismaOrg();
  const f = await db.fichePiece.findUnique({ where: { id: String(ficheId) }, select: { id: true, nom: true, clientId: true, leadId: true, projectId: true } });
  if (!f) return { ok: false, error: "Fiche introuvable." };
  if (projectId) {
    const p = await db.project.findUnique({ where: { id: String(projectId) }, select: { id: true, clientId: true, leadId: true } });
    if (!p) return { ok: false, error: "Projet introuvable." };
    const meme = (!!f.clientId && f.clientId === p.clientId) || (!!f.leadId && f.leadId === p.leadId);
    if (!meme && (f.clientId || f.leadId)) return { ok: false, error: "Cette fiche appartient à un autre client." };
    await db.fichePiece.update({ where: { id: f.id }, data: { projectId: p.id, clientId: f.clientId ?? p.clientId, leadId: f.leadId ?? p.leadId } });
  } else {
    if (!f.clientId && !f.leadId) return { ok: false, error: "Cette fiche n'a ni client ni lead : elle doit rester rattachée à un projet." };
    await db.fichePiece.update({ where: { id: f.id }, data: { projectId: null } });
  }
  await recordAudit({ entityType: "FICHE_PIECE", entityId: f.id, action: "UPDATE", user, summary: projectId ? `Fiche « ${f.nom} » rattachée au projet` : `Fiche « ${f.nom} » détachée du projet` });
  for (const id of [projectId, f.projectId]) if (id) revalidatePath(`/projets/${id}`);
  return { ok: true };
});
