/**
 * Fiches de mesures — correspondance base ↔ saisie (SERVEUR seulement).
 * Une « ref » de la saisie EST l'id de la ligne en base (murs et éléments
 * chargés) ou un UUID choisi par le navigateur (nouveaux). Enregistrer =
 * synchroniser dans UNE transaction en conservant les identifiants.
 */

import { randomUUID } from "node:crypto";
import type { ElementPiece, Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId, organisationDuClient } from "@/lib/organisation/contexte";
import type { ControleSaisie, ElementSaisie, FicheSaisie, Mesure, MurSaisie } from "./types";

const m = (mm: number | null, etat: Mesure["etat"]): Mesure => ({ mm, etat: mm === null ? "NON_MESUREE" : etat });

export interface FicheChargee {
  id: string;
  saisie: FicheSaisie;
  clientId: string | null;
  clientNom: string | null;
  leadId: string | null;
  leadTitre: string | null;
  mesureLe: Date | null;
  mesureParNom: string | null;
  updatedAt: Date;
}

export async function chargerFiche(id: string): Promise<FicheChargee | null> {
  const f = await (await prismaOrg()).db.fichePiece.findUnique({
    where: { id },
    include: {
      murs: { orderBy: { ordre: "asc" } },
      controles: { orderBy: { createdAt: "asc" } },
      // Éléments de la PIÈCE seulement : ceux d'une variante (varianteId) ne s'éditent pas ici.
      elements: { where: { varianteId: null }, orderBy: { id: "asc" } },
      client: { select: { name: true } },
      lead: { select: { title: true } },
      mesurePar: { select: { name: true, email: true } },
    },
  });
  if (!f) return null;
  const refMur = new Map(f.murs.map((x) => [x.id, x.id]));
  const murs: MurSaisie[] = f.murs.map((x) => ({
    ref: x.id,
    direction: x.direction,
    longueur: m(x.longueurMm, x.longueurEtat),
    nom: x.nom,
    note: x.note,
    ...(x.capDeg !== null ? { cap: x.capDeg, capFixe: x.capFixe } : {}),
    ...(x.genre !== "PLEIN" ? { genre: x.genre } : {}),
    ...(x.statut !== "EXISTANT" ? { statut: x.statut } : {}),
    ...(x.hauteurMm !== null ? { hauteur: m(x.hauteurMm, x.hauteurEtat) } : {}),
    ...(x.epaisseurMm !== null ? { epaisseur: m(x.epaisseurMm, "CONFIRMEE") } : {}),
    ...(x.nature ? { nature: x.nature } : {}),
    ...(x.aplombMm !== null ? { aplombMm: x.aplombMm } : {}),
    ...(x.flecheMm !== null ? { flecheMm: x.flecheMm } : {}),
    ...(x.rampantMm !== null ? { rampantMm: x.rampantMm } : {}),
  }));
  const controles: ControleSaisie[] = f.controles.map((c) => ({ ref: c.id, deMurRef: c.deMurId, aMurRef: c.aMurId, longueur: m(c.longueurMm, c.longueurEtat), note: c.note }));
  const elements: ElementSaisie[] = f.elements.map((e) => elementDepuisLigne(e, refMur));
  return {
    id: f.id,
    saisie: {
      type: f.type,
      nom: f.nom,
      hauteurPlafond: m(f.hauteurPlafondMm, f.hauteurPlafondEtat),
      notes: f.notes,
      murs,
      elements,
      ...(controles.length ? { controles } : {}),
      ...(f.plancherEcartMm !== null ? { plancherEcartMm: f.plancherEcartMm } : {}),
      ...(f.plafondForme !== "PLAT" ? { plafond: { forme: f.plafondForme, bas: m(f.plafondBasMm, f.plafondBasEtat) } } : {}),
    },
    clientId: f.clientId,
    clientNom: f.client?.name ?? null,
    leadId: f.leadId,
    leadTitre: f.lead?.title ?? null,
    mesureLe: f.mesureLe,
    mesureParNom: f.mesurePar?.name ?? f.mesurePar?.email ?? null,
    updatedAt: f.updatedAt,
  };
}

/** Ligne ElementPiece → saisie. Partagé par la Pièce et les variantes (même lecture). */
export function elementDepuisLigne(e: ElementPiece, murs: ReadonlyMap<string, string> | ReadonlySet<string>): ElementSaisie {
  return {
    ref: e.id,
    type: e.type,
    nom: e.nom,
    murRef: e.murId && murs.has(e.murId) ? e.murId : null,
    position: m(e.positionMm, e.positionEtat),
    coin: e.coin,
    relation: e.relation,
    referenceRef: e.referenceId,
    // x/y seulement pour un élément libre (îlot) — sinon absents.
    x: e.xMm !== null || e.yMm !== null ? m(e.xMm, e.xyEtat) : undefined,
    y: e.xMm !== null || e.yMm !== null ? m(e.yMm, e.xyEtat) : undefined,
    rotation: (e.rotation as 0 | 90 | 180 | 270 | null) ?? null,
    largeur: m(e.largeurMm, e.largeurEtat),
    profondeur: m(e.profondeurMm, e.profondeurEtat),
    hauteur: m(e.hauteurMm, e.hauteurEtat),
    hauteurSol: m(e.hauteurSolMm, e.hauteurSolEtat),
    ...(e.nbMarches !== null ? { nbMarches: e.nbMarches } : {}),
    ...(e.echappeeMm !== null ? { echappee: m(e.echappeeMm, e.echappeeEtat) } : {}),
    note: e.note,
  };
}

/** Saisie → colonnes d'une ligne ElementPiece (SANS le lien relatif, posé à part). Partagé Pièce/variantes. */
function donneesElement(e: ElementSaisie, murId: string | null) {
  const xy = e.x?.mm != null && e.y?.mm != null;
  return {
    type: e.type,
    nom: e.nom?.trim() || null,
    murId,
    positionMm: e.position.mm,
    positionEtat: e.position.etat,
    coin: e.coin ?? null,
    relation: e.relation ?? null,
    referenceId: null,
    xMm: xy ? e.x!.mm : null,
    yMm: xy ? e.y!.mm : null,
    xyEtat: xy ? etatXY(e) : ("NON_MESUREE" as const),
    rotation: e.rotation ?? null,
    largeurMm: e.largeur.mm,
    largeurEtat: e.largeur.etat,
    profondeurMm: e.profondeur.mm,
    profondeurEtat: e.profondeur.etat,
    hauteurMm: e.hauteur.mm,
    hauteurEtat: e.hauteur.etat,
    hauteurSolMm: e.hauteurSol.mm,
    hauteurSolEtat: e.hauteurSol.etat,
    nbMarches: e.type === "ESCALIER" ? e.nbMarches ?? null : null,
    echappeeMm: e.type === "ESCALIER" ? e.echappee?.mm ?? null : null,
    echappeeEtat: e.type === "ESCALIER" && e.echappee && e.echappee.mm !== null ? e.echappee.etat : ("NON_MESUREE" as const),
    note: e.note?.trim() || null,
  };
}

/** État commun des x/y d'un élément libre : le moins sûr des deux. */
function etatXY(e: ElementSaisie): Mesure["etat"] {
  const etats = [e.x?.etat, e.y?.etat];
  if (etats.includes("NON_MESUREE") || etats.includes(undefined)) return "NON_MESUREE";
  return etats.includes("ESTIMEE") ? "ESTIMEE" : "CONFIRMEE";
}

/** Identifiant généré par le navigateur pour un mur ou un élément NOUVEAU (UUID v4). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ref connue → même id ; UUID libre → cet id ; sinon id neuf, noté dans `idsAttribues`. */
async function attribuerId(
  ref: string, connus: Set<string>, existeAilleurs: (id: string) => Promise<boolean>, idsAttribues: Record<string, string>,
): Promise<string> {
  if (connus.has(ref)) return ref;
  if (UUID.test(ref) && !(await existeAilleurs(ref))) return ref;
  const id = randomUUID();
  idsAttribues[ref] = id;
  return id;
}

/**
 * Synchronise murs et éléments d'une fiche avec la saisie (déjà validée par l'appelant),
 * en CONSERVANT les identifiants — les variantes pointeront sur ces lignes.
 *
 *   ref = id d'une ligne de CETTE fiche  → mise à jour de la ligne (même id)
 *   ref = UUID inconnu partout           → création AVEC cet id (généré par le navigateur)
 *   autre ref (ancien format local, id d'une autre fiche, collision) → création avec un id
 *                                          neuf, renvoyé dans `idsAttribues` pour que
 *                                          l'éditeur le reprenne
 *   ligne de la fiche absente de la saisie → supprimée (l'utilisateur l'a retirée)
 *
 * On ne touche JAMAIS une ligne d'une autre fiche : un id qui ne lui appartient pas est
 * traité comme une création.
 */
export async function synchroniserContenu(
  tx: Prisma.TransactionClient,
  ficheId: string,
  s: FicheSaisie,
  userId: string,
): Promise<{ idsAttribues: Record<string, string> }> {
  const organizationId = organisationDuClient(tx) ?? (await getOrgId());
  const idsAttribues: Record<string, string> = {};
  const mursFiche = new Set((await tx.murPiece.findMany({ where: { ficheId }, select: { id: true } })).map((x) => x.id));
  // La saisie de l'onglet Pièce ne contient QUE les éléments de la pièce (varianteId nul) :
  // on ne compare, ne met à jour et ne supprime que ceux-là. Les éléments d'une variante
  // ne sont jamais touchés par une sauvegarde de la Pièce.
  const elementsFiche = new Set((await tx.elementPiece.findMany({ where: { ficheId, varianteId: null }, select: { id: true } })).map((x) => x.id));

  const attribuer = (ref: string, deLaFiche: Set<string>, existeAilleurs: (id: string) => Promise<boolean>) =>
    attribuerId(ref, deLaFiche, existeAilleurs, idsAttribues);
  const idMur = new Map<string, string>();
  for (const m of s.murs) {
    idMur.set(m.ref, await attribuer(m.ref, mursFiche, async (id) => !!(await tx.murPiece.findUnique({ where: { id }, select: { id: true } }))));
  }
  const idElement = new Map<string, string>();
  for (const e of s.elements) {
    idElement.set(e.ref, await attribuer(e.ref, elementsFiche, async (id) => !!(await tx.elementPiece.findUnique({ where: { id }, select: { id: true } }))));
  }

  // 1) Retirés par l'utilisateur : supprimés (éléments d'abord ; un élément qui les visait perd son lien).
  await tx.elementPiece.deleteMany({ where: { ficheId, varianteId: null, id: { notIn: [...idElement.values()] } } });
  await tx.murPiece.deleteMany({ where: { ficheId, id: { notIn: [...idMur.values()] } } });

  // 2) Murs. L'ordre est unique par fiche (ficheId, ordre) : on passe d'abord les murs
  //    conservés sur des ordres négatifs temporaires, sinon un réordonnancement
  //    heurterait la contrainte en cours de route.
  const conserves = s.murs.filter((m) => mursFiche.has(idMur.get(m.ref)!));
  for (const [i, m] of conserves.entries()) {
    await tx.murPiece.update({ where: { id: idMur.get(m.ref)! }, data: { ordre: -(i + 1) } });
  }
  for (const [i, mur] of s.murs.entries()) {
    const id = idMur.get(mur.ref)!;
    const data = {
      ordre: i + 1,
      direction: mur.direction,
      longueurMm: mur.longueur.mm,
      longueurEtat: mur.longueur.etat,
      nom: mur.nom?.trim() || null,
      note: mur.note?.trim() || null,
      // Cap absent de la saisie (ancien écran, appel qui ne le connaît pas) : on n'y touche pas.
      ...(mur.cap !== undefined ? { capDeg: mur.cap, capFixe: mur.cap !== null && !!mur.capFixe } : {}),
      // Propriétés du mur : absentes de la saisie = inchangées (ancien écran, appel qui ne les connaît pas).
      ...(mur.genre !== undefined ? { genre: mur.genre } : {}),
      ...(mur.statut !== undefined ? { statut: mur.statut } : {}),
      ...(mur.hauteur !== undefined ? { hauteurMm: mur.hauteur.mm, hauteurEtat: mur.hauteur.etat } : {}),
      ...(mur.epaisseur !== undefined ? { epaisseurMm: mur.epaisseur.mm } : {}),
      ...(mur.nature !== undefined ? { nature: mur.nature } : {}),
      ...(mur.aplombMm !== undefined ? { aplombMm: mur.aplombMm } : {}),
      ...(mur.flecheMm !== undefined ? { flecheMm: mur.flecheMm || null } : {}),
      ...(mur.rampantMm !== undefined ? { rampantMm: mur.rampantMm || null } : {}),
    };
    if (mursFiche.has(id)) await tx.murPiece.update({ where: { id }, data });
    else await tx.murPiece.create({ data: { organizationId, id, ficheId, ...data } });
  }

  // 2b) Diagonales : seulement si la saisie en parle (absentes = inchangées ; celles d'un mur supprimé
  //     partent avec lui, en cascade). Remplacées en bloc : ce ne sont que des mesures, rien ne les vise.
  if (s.controles !== undefined) {
    await tx.controlePiece.deleteMany({ where: { ficheId } });
    const lignes = s.controles
      .map((c) => ({ de: idMur.get(c.deMurRef), a: idMur.get(c.aMurRef), c }))
      .filter((x): x is { de: string; a: string; c: ControleSaisie } => !!x.de && !!x.a && x.de !== x.a);
    if (lignes.length) await tx.controlePiece.createMany({ data: lignes.map(({ de, a, c }) => ({ organizationId, ficheId, deMurId: de, aMurId: a, longueurMm: c.longueur.mm, longueurEtat: c.longueur.etat, note: c.note?.trim() || null })) });
  }

  // 3) Éléments : création / mise à jour sans le lien relatif, puis les liens
  //    (une référence peut viser un élément créé plus loin dans la liste).
  for (const e of s.elements) {
    const id = idElement.get(e.ref)!;
    const data = donneesElement(e, e.murRef ? idMur.get(e.murRef) ?? null : null);
    if (elementsFiche.has(id)) await tx.elementPiece.update({ where: { id }, data });
    else await tx.elementPiece.create({ data: { organizationId, id, ficheId, ...data } });
  }
  for (const e of s.elements) {
    const ref = e.relation && e.referenceRef ? idElement.get(e.referenceRef) : undefined;
    if (ref) await tx.elementPiece.update({ where: { id: idElement.get(e.ref)! }, data: { referenceId: ref } });
  }

  await tx.fichePiece.update({
    where: { id: ficheId },
    data: {
      type: s.type,
      nom: s.nom.trim(),
      hauteurPlafondMm: s.hauteurPlafond.mm,
      // Forme du plafond : absente de la saisie = inchangée.
      ...(s.plafond !== undefined ? { plafondForme: s.plafond.forme, plafondBasMm: s.plafond.forme === "PLAT" ? null : s.plafond.bas.mm, plafondBasEtat: s.plafond.forme === "PLAT" ? "NON_MESUREE" as const : s.plafond.bas.etat } : {}),
      hauteurPlafondEtat: s.hauteurPlafond.etat,
      ...(s.plancherEcartMm !== undefined ? { plancherEcartMm: s.plancherEcartMm } : {}),
      notes: s.notes?.trim() || null,
      mesureLe: new Date(),
      mesureParId: userId,
    },
  });
  return { idsAttribues };
}

/**
 * Synchronise les éléments PROPRES à une variante (varianteId = cette variante), mêmes règles
 * d'identifiants que la Pièce. On ne lit, ne met à jour et ne supprime QUE les éléments de
 * cette variante : jamais un élément de la pièce, ni d'une autre variante.
 *
 * Placement : mur = un mur de CETTE fiche (sinon non placé) ; référence = un élément de la
 * PIÈCE de cette fiche ou un élément de cette même variante (sinon lien retiré). L'inverse —
 * un élément de la pièce placé par rapport à un élément de variante — est impossible : la
 * sauvegarde de la Pièce ne connaît que les éléments de la pièce.
 */
export async function synchroniserElementsVariante(
  tx: Prisma.TransactionClient,
  ficheId: string,
  varianteId: string,
  elements: ElementSaisie[],
): Promise<{ idsAttribues: Record<string, string> }> {
  const organizationId = organisationDuClient(tx) ?? (await getOrgId());
  const idsAttribues: Record<string, string> = {};
  const mursFiche = new Set((await tx.murPiece.findMany({ where: { ficheId }, select: { id: true } })).map((x) => x.id));
  const elementsPiece = new Set((await tx.elementPiece.findMany({ where: { ficheId, varianteId: null }, select: { id: true } })).map((x) => x.id));
  const elementsVariante = new Set((await tx.elementPiece.findMany({ where: { ficheId, varianteId }, select: { id: true } })).map((x) => x.id));

  const idElement = new Map<string, string>();
  for (const e of elements) {
    idElement.set(e.ref, await attribuerId(e.ref, elementsVariante, async (id) => !!(await tx.elementPiece.findUnique({ where: { id }, select: { id: true } })), idsAttribues));
  }
  await tx.elementPiece.deleteMany({ where: { ficheId, varianteId, id: { notIn: [...idElement.values()] } } });
  for (const e of elements) {
    const id = idElement.get(e.ref)!;
    const data = donneesElement(e, e.murRef && mursFiche.has(e.murRef) ? e.murRef : null);
    if (elementsVariante.has(id)) await tx.elementPiece.update({ where: { id }, data });
    else await tx.elementPiece.create({ data: { organizationId, id, ficheId, varianteId, ...data } });
  }
  for (const e of elements) {
    if (!e.relation || !e.referenceRef) continue;
    const ref = idElement.get(e.referenceRef) ?? (elementsPiece.has(e.referenceRef) ? e.referenceRef : undefined);
    if (ref) await tx.elementPiece.update({ where: { id: idElement.get(e.ref)! }, data: { referenceId: ref } });
  }
  return { idsAttribues };
}
