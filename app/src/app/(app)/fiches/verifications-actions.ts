"use server";

import { action, type ResultatAction } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { chargerFiche } from "@/lib/fiches/donnees";
import { rapportVerifications, type Rapport } from "@/lib/fiches/verifications/rapport";
import {
  DEGAGEMENTS_USUELS, HAUTEUR_PORTE_DEFAUT_MM, objetComptoir, OBJETS_COURANTS, verifierTrajet,
  type EtapeTrajet, type ObjetAPasser, type ResultatTrajet,
} from "@/lib/fiches/verifications/passage";

/**
 * Vérifications intelligentes d'un relevé (plan mesures-reekon § 7, lot F) : lecture du rapport d'une fiche, portes
 * du dossier pour l'outil « Est-ce que ça rentre ? », et vérification d'un trajet. Rien n'est écrit en base.
 * Aucune info client dans les résultats (seulement la pièce et ses mesures).
 */
const ROLES = ["ADMIN", "OFFICE"] as const;
const ID = /^[\w-]{1,60}$/;
const MM_MAX = 100_000;

const entierMm = (v: unknown, min = 0, max = MM_MAX): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;

/** Rapport complet d'une fiche : constats triés par gravité, note, mesures manquantes, lignes proposées (sans prix). */
export const lireRapportVerifications = action({ nom: "fiches.verifications.lire", roles: [...ROLES] }, () => async (
  _u,
  ficheId: string,
  options?: { ventresMm?: Record<string, number> },
): Promise<ResultatAction & { rapport?: Rapport; piece?: { id: string; nom: string; type: string } }> => {
  await exigerFonctionActive("fiches");
  if (typeof ficheId !== "string" || !ID.test(ficheId)) return { ok: false, error: "Fiche invalide." };
  let ventresMm: Record<string, number> | undefined;
  if (options?.ventresMm !== undefined) {
    if (typeof options.ventresMm !== "object" || options.ventresMm === null) return { ok: false, error: "Ventres invalides." };
    const entrees = Object.entries(options.ventresMm);
    if (entrees.length > 100) return { ok: false, error: "Trop de murs." };
    ventresMm = {};
    for (const [ref, v] of entrees) {
      const mm = entierMm(v, 0, 500);
      if (!ID.test(ref) || mm === null) return { ok: false, error: "Ventre invalide (mm entiers de 0 à 500)." };
      ventresMm[ref] = mm;
    }
  }
  const f = await chargerFiche(ficheId);
  if (!f) return { ok: false, error: "Fiche introuvable." };
  return { ok: true, id: f.id, piece: { id: f.id, nom: f.saisie.nom, type: f.saisie.type }, rapport: rapportVerifications(f.saisie, { geometrie: { ventresMm } }) };
});

export interface PorteDuDossier {
  ficheId: string;
  piece: string;
  ref: string;
  nom: string;
  largeurMm: number;
  hauteurMm: number;
  hauteurSupposee: boolean;
}
export interface CouloirDuDossier { ficheId: string; piece: string; largeurMm: number }

/**
 * Portes et ouvertures mesurées de TOUTES les pièces du même dossier (même projet, lead ou client que la fiche),
 * et largeur des corridors relevés (leur plus petit mur) : de quoi bâtir le trajet jusqu'à la pièce.
 */
export const portesDuDossier = action({ nom: "fiches.verifications.portes", roles: [...ROLES] }, () => async (
  _u,
  ficheId: string,
): Promise<ResultatAction & { portes?: PorteDuDossier[]; couloirs?: CouloirDuDossier[] }> => {
  await exigerFonctionActive("fiches");
  if (typeof ficheId !== "string" || !ID.test(ficheId)) return { ok: false, error: "Fiche invalide." };
  const { db } = await prismaOrg();
  const f = await db.fichePiece.findUnique({ where: { id: ficheId }, select: { id: true, projectId: true, leadId: true, clientId: true } });
  if (!f) return { ok: false, error: "Fiche introuvable." };
  const liens = [
    ...(f.projectId ? [{ projectId: f.projectId }] : []),
    ...(f.leadId ? [{ leadId: f.leadId }] : []),
    ...(f.clientId ? [{ clientId: f.clientId }] : []),
  ];
  const fiches = await db.fichePiece.findMany({
    where: liens.length ? { OR: [{ id: f.id }, ...liens] } : { id: f.id },
    orderBy: { updatedAt: "desc" },
    take: 30,
    select: { id: true, nom: true, type: true, murs: { select: { longueurMm: true, genre: true } } },
  });
  const nomFiche = new Map(fiches.map((x) => [x.id, x.nom]));
  const lignes = await db.elementPiece.findMany({
    where: { ficheId: { in: fiches.map((x) => x.id) }, varianteId: null, type: { in: ["PORTE", "OUVERTURE"] }, largeurMm: { not: null } },
    select: { id: true, ficheId: true, type: true, nom: true, largeurMm: true, hauteurMm: true },
    take: 200,
  });
  const portes: PorteDuDossier[] = lignes.map((e) => ({
    ficheId: e.ficheId,
    piece: nomFiche.get(e.ficheId) ?? "Pièce",
    ref: e.id,
    nom: e.nom?.trim() || (e.type === "PORTE" ? "Porte" : "Ouverture"),
    largeurMm: e.largeurMm!,
    hauteurMm: e.hauteurMm ?? HAUTEUR_PORTE_DEFAUT_MM,
    hauteurSupposee: e.hauteurMm === null,
  }));
  const couloirs: CouloirDuDossier[] = fiches
    .filter((x) => x.type === "CORRIDOR_ENTREE")
    .map((x) => ({ ficheId: x.id, piece: x.nom, largeurMm: Math.min(...x.murs.filter((m) => m.genre !== "OUVERT" && m.longueurMm !== null).map((m) => m.longueurMm!)) }))
    .filter((x) => Number.isFinite(x.largeurMm) && x.largeurMm > 0);
  return { ok: true, portes, couloirs };
});

export interface DemandeObjet { cle?: string; libelle?: string; largeurMm?: number; profondeurMm?: number; hauteurMm?: number; peutCoucher?: boolean; comptoirLongueurMm?: number }

function lireObjet(o: DemandeObjet | undefined): ObjetAPasser | string {
  if (!o || typeof o !== "object") return "Objet manquant.";
  if (typeof o.comptoirLongueurMm === "number") {
    const L = entierMm(o.comptoirLongueurMm, 300, 6000);
    return L === null ? "Longueur de comptoir invalide (300 à 6 000 mm)." : objetComptoir(L);
  }
  const base = typeof o.cle === "string" ? OBJETS_COURANTS.find((x) => x.cle === o.cle) : undefined;
  if (typeof o.cle === "string" && !base) return `Objet inconnu : ${o.cle.slice(0, 40)}.`;
  const dim = (v: unknown, defaut: number | undefined) => (v === undefined ? defaut ?? null : entierMm(v, 1, 10_000));
  const largeurMm = dim(o.largeurMm, base?.largeurMm), profondeurMm = dim(o.profondeurMm, base?.profondeurMm), hauteurMm = dim(o.hauteurMm, base?.hauteurMm);
  if (largeurMm === null || profondeurMm === null || hauteurMm === null) return "Dimensions de l'objet invalides (mm entiers).";
  return {
    cle: base?.cle ?? "sur-mesure",
    libelle: typeof o.libelle === "string" && o.libelle.trim() ? o.libelle.trim().slice(0, 80) : base?.libelle ?? "Objet",
    largeurMm, profondeurMm, hauteurMm,
    peutCoucher: typeof o.peutCoucher === "boolean" ? o.peutCoucher : base?.peutCoucher ?? true,
    ...(base?.note ? { note: base.note } : {}),
  };
}

function lireEtape(e: unknown): EtapeTrajet | null {
  if (!e || typeof e !== "object") return null;
  const x = e as Record<string, unknown>;
  const nom = typeof x.nom === "string" ? x.nom.slice(0, 80) : undefined;
  if (x.genre === "porte") {
    const l = entierMm(x.largeurMm, 100), h = x.hauteurMm === undefined ? HAUTEUR_PORTE_DEFAUT_MM : entierMm(x.hauteurMm, 100);
    return l === null || h === null ? null : { genre: "porte", porte: { largeurMm: l, hauteurMm: h, nom }, porteRetiree: x.porteRetiree === true };
  }
  if (x.genre === "couloir") {
    const l = entierMm(x.largeurMm, 100), p = x.plafondMm == null ? null : entierMm(x.plafondMm, 500);
    return l === null || (x.plafondMm != null && p === null) ? null : { genre: "couloir", largeurMm: l, plafondMm: p, nom };
  }
  if (x.genre === "virage") {
    const a = entierMm(x.largeurAvantMm, 100), b = entierMm(x.largeurApresMm, 100), p = x.plafondMm == null ? null : entierMm(x.plafondMm, 500);
    return a === null || b === null || (x.plafondMm != null && p === null) ? null : { genre: "virage", virage: { largeurAvantMm: a, largeurApresMm: b, plafondMm: p, nom } };
  }
  if (x.genre === "emplacement") {
    const l = entierMm(x.largeurMm, 100);
    const p = x.profondeurMm == null ? null : entierMm(x.profondeurMm, 50), h = x.hauteurMm == null ? null : entierMm(x.hauteurMm, 50);
    const d = typeof x.degagements === "string" && x.degagements in DEGAGEMENTS_USUELS ? DEGAGEMENTS_USUELS[x.degagements] : DEGAGEMENTS_USUELS.aucun;
    if (l === null || (x.profondeurMm != null && p === null) || (x.hauteurMm != null && h === null)) return null;
    return { genre: "emplacement", emplacement: { largeurMm: l, profondeurMm: p, hauteurMm: h, nom }, degagements: d };
  }
  return null;
}

/** « Est-ce que ça rentre ? » : un objet (catalogue, sur mesure ou comptoir d'une pièce) le long d'un trajet. */
export const verifierPassage = action({ nom: "fiches.verifications.passage", roles: [...ROLES] }, () => async (
  _u,
  objet: DemandeObjet,
  etapes: unknown[],
): Promise<ResultatAction & { objet?: ObjetAPasser; resultat?: ResultatTrajet }> => {
  await exigerFonctionActive("fiches");
  const o = lireObjet(objet);
  if (typeof o === "string") return { ok: false, error: o };
  if (!Array.isArray(etapes) || etapes.length === 0 || etapes.length > 20) return { ok: false, error: "Donnez de 1 à 20 étapes de trajet." };
  const lues: EtapeTrajet[] = [];
  for (const [i, e] of etapes.entries()) {
    const l = lireEtape(e);
    if (!l) return { ok: false, error: `Étape ${i + 1} invalide.` };
    lues.push(l);
  }
  return { ok: true, objet: o, resultat: verifierTrajet(o, lues) };
});
