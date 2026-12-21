/**
 * Lectures du registre de santé-sécurité (étape d) : pages du téléphone et du bureau, pont MCP, exports.
 * Toujours par prismaOrg() (organisation de la session ou du jeton) et toujours filtrées par peutLire.
 */
import type { Prisma, RegistreSst, SstType } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { prisma } from "@/lib/prisma";
import { membreDe } from "@/lib/organisation/membres";
import { jourQuebec } from "@/lib/projects/calendrier";
import type { SessionUser } from "@/lib/session";
import {
  CAS_GRAVES, LIBELLE_CAS_GRAVE, LIBELLE_SUITE_SST, LIBELLE_TYPE_SST, TYPES_SST, correctifEnRetard, estAccidentGrave, estResponsableSst,
  lireCorrectifs, peutLire, voitDetailsSanteMcp, type CasGrave, type SuiteSst, type TypeSst,
} from "./regles";
import { dateDuJour } from "./registre";

/** Jour (AAAA-MM-JJ, Québec) d'une entrée. */
export const jourDe = (d: Date) => jourQuebec(d);
/** Date lisible en français, heure de Québec. */
export const dateLisible = (d: Date | null | undefined) =>
  d ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "long", year: "numeric" }).format(d) : "";
export const dateHeureLisible = (d: Date | null | undefined) =>
  d ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d) : "";

/** Entrées du travailleur (les siennes ou celles qu'il a créées), plus récentes d'abord. */
export async function mesEntrees(user: SessionUser, take = 100) {
  const { db } = await prismaOrg();
  return db.registreSst.findMany({
    where: { OR: [{ travailleurUserId: user.id }, { creeParId: user.id }] },
    orderBy: [{ date: "desc" }, { numero: "desc" }],
    take,
    select: { id: true, numero: true, type: true, date: true, travailleurNom: true, signedAt: true, casGraves: true },
  });
}

export interface FiltresRegistre {
  /** AAAA-MM-JJ */
  du?: string | null;
  au?: string | null;
  type?: string | null;
}

export function whereRegistre(f: FiltresRegistre): Prisma.RegistreSstWhereInput {
  const w: Prisma.RegistreSstWhereInput = {};
  const ok = (s?: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (ok(f.du) || ok(f.au)) {
    w.date = {};
    // Entrées stockées à midi (Québec) : bornes du jour entier.
    if (ok(f.du)) w.date.gte = new Date(dateDuJour(f.du!).getTime() - 12 * 3600_000);
    if (ok(f.au)) w.date.lte = new Date(dateDuJour(f.au!).getTime() + 12 * 3600_000);
  }
  if (f.type && (TYPES_SST as readonly string[]).includes(f.type)) w.type = f.type as SstType;
  return w;
}

/** Registre complet (responsables seulement ; sinon ses propres entrées). */
export async function registre(user: SessionUser, f: FiltresRegistre = {}, take = 1000): Promise<RegistreSst[]> {
  const { db } = await prismaOrg();
  const where = whereRegistre(f);
  if (!estResponsableSst(user.role)) where.OR = [{ travailleurUserId: user.id }, { creeParId: user.id }];
  const lignes = await db.registreSst.findMany({ where, orderBy: [{ date: "desc" }, { numero: "desc" }], take });
  return lignes.filter((e) => peutLire(user, e));
}

export function compteurs(lignes: Pick<RegistreSst, "type" | "arretTravail" | "casGraves" | "signedAt">[]) {
  return {
    total: lignes.length,
    accidents: lignes.filter((e) => e.type === "ACCIDENT").length,
    incidents: lignes.filter((e) => e.type === "INCIDENT").length,
    malaises: lignes.filter((e) => e.type === "MALAISE").length,
    arrets: lignes.filter((e) => e.arretTravail).length,
    graves: lignes.filter((e) => estAccidentGrave(e.casGraves)).length,
    nonSignees: lignes.filter((e) => !e.signedAt).length,
  };
}

/** Une entrée avec ses notes (contrôle d'accès compris ; null = absente ou non permise). */
export async function entreeComplete(user: SessionUser, id: string) {
  const { db } = await prismaOrg();
  const e = await db.registreSst.findUnique({
    where: { id },
    include: { notes: { orderBy: { createdAt: "asc" } }, enquetes: { select: { id: true, signedAt: true, createdAt: true } } },
  });
  if (!e || !peutLire(user, e)) return null;
  const ids = [...new Set([e.creeParId, ...e.notes.map((n) => n.creeParId)].filter((x): x is string => !!x))];
  const noms = await nomsUtilisateurs(ids);
  const projet = e.projectId ? await db.project.findUnique({ where: { id: e.projectId }, select: { id: true, name: true } }) : null;
  return { ...e, projet, noms };
}

/** Noms des utilisateurs MEMBRES de l'organisation (User est une table de la plateforme). */
export async function nomsUtilisateurs(ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const { orgId } = await prismaOrg();
  const us = await prisma.user.findMany({ where: { id: { in: ids }, ...membreDe(orgId) }, select: { id: true, name: true, email: true } });
  return Object.fromEntries(us.map((u) => [u.id, u.name ?? u.email ?? "(sans nom)"]));
}

/** Membres actifs (choix du travailleur, du responsable d'un correctif). */
export async function membres(): Promise<{ id: string; nom: string }[]> {
  const { orgId } = await prismaOrg();
  const us = await prisma.user.findMany({ where: { active: true, ...membreDe(orgId) }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" }, take: 500 });
  return us.map((u) => ({ id: u.id, nom: u.name ?? u.email ?? "(sans nom)" }));
}

/** Correctifs d'enquête en retard (échéance passée, pas faits). */
export async function correctifsEnRetard(maintenant = new Date()) {
  const { db } = await prismaOrg();
  const aujourdhui = jourQuebec(maintenant);
  const enquetes = await db.enqueteSst.findMany({ select: { id: true, registreId: true, accidentId: true, correctifs: true }, orderBy: { createdAt: "desc" }, take: 500 });
  const enRetard = enquetes.flatMap((q) => lireCorrectifs(q.correctifs).filter((c) => correctifEnRetard(c, aujourdhui)).map((c) => ({ ...c, enqueteId: q.id })));
  const noms = await nomsUtilisateurs([...new Set(enRetard.map((c) => c.responsableId).filter((x): x is string => !!x))]);
  return enRetard.map((c) => ({ ...c, responsable: c.responsableId ? noms[c.responsableId] ?? null : null }));
}

// ── Résumé pour le MCP et lignes d'export ────────────────────────────────────

export interface LigneRegistre {
  numero: number;
  date: string;
  heure: string | null;
  type: string;
  travailleur: string;
  poste: string | null;
  lieu: string | null;
  arretTravail: boolean;
  suite: string | null;
  casGraves: string[];
  signee: boolean;
  signeePar: string | null;
  signeeLe: string | null;
  /** Données de santé : présentes seulement si permises. */
  description?: string;
  blessure?: string | null;
  premiersSecours?: string | null;
  transportPar?: string | null;
  secouriste?: string | null;
  temoin?: string | null;
}

export function ligneRegistre(e: RegistreSst, details: boolean): LigneRegistre {
  const l: LigneRegistre = {
    numero: e.numero,
    date: jourDe(e.date),
    heure: e.heure,
    type: LIBELLE_TYPE_SST[e.type as TypeSst] ?? e.type,
    travailleur: e.travailleurNom,
    poste: e.poste,
    lieu: e.lieu,
    arretTravail: e.arretTravail,
    suite: e.suite ? LIBELLE_SUITE_SST[e.suite as SuiteSst] ?? e.suite : null,
    casGraves: e.casGraves.filter((c): c is CasGrave => (CAS_GRAVES as readonly string[]).includes(c)).map((c) => LIBELLE_CAS_GRAVE[c]),
    signee: !!e.signedAt,
    signeePar: e.signedName,
    signeeLe: e.signedAt ? e.signedAt.toISOString() : null,
  };
  if (details) {
    l.description = e.description;
    l.blessure = e.blessure;
    l.premiersSecours = e.premiersSecours;
    l.transportPar = e.transportPar;
    l.secouriste = e.secouristeNom;
    l.temoin = e.temoin;
  }
  return l;
}

/**
 * Résumé du registre pour Claude : compteurs + liste. Blessure, description et premiers secours SEULEMENT pour
 * SUPERADMIN / ADMIN (OFFICE voit tout dans l'interface, mais pas à travers le connecteur).
 */
export async function resumeRegistreMcp(user: SessionUser, f: FiltresRegistre = {}) {
  const lignes = await registre(user, f, 500);
  const details = voitDetailsSanteMcp(user.role);
  return {
    periode: { du: f.du ?? null, au: f.au ?? null },
    compteurs: compteurs(lignes),
    detailsSante: details,
    correctifsEnRetard: estResponsableSst(user.role) ? (await correctifsEnRetard()).length : undefined,
    entrees: lignes.map((e) => ({ id: e.id, ...ligneRegistre(e, details) })),
  };
}

const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** CSV (Excel français : « ; » + BOM) du registre, détails compris (export pour un inspecteur). */
export function csvRegistre(lignes: LigneRegistre[]): string {
  const entete = ["N°", "Date", "Heure", "Type", "Travailleur", "Poste", "Lieu", "Description", "Blessure", "Premiers secours", "Suite", "Transport par",
    "Secouriste", "Témoin", "Arrêt de travail", "Accident grave", "Signée par", "Signée le"];
  const rangs = lignes.map((l) =>
    [l.numero, l.date, l.heure, l.type, l.travailleur, l.poste, l.lieu, l.description, l.blessure, l.premiersSecours, l.suite, l.transportPar,
      l.secouriste, l.temoin, l.arretTravail ? "Oui" : "Non", l.casGraves.join(" / "), l.signeePar, l.signeeLe ? dateHeureLisible(new Date(l.signeeLe)) : "Non signée"]
      .map(cell).join(";"));
  return "﻿" + [entete.map(cell).join(";"), ...rangs].join("\r\n") + "\r\n";
}
