/** Valeurs de départ du formulaire du registre (nouvelle entrée, depuis un accident de véhicule, modification). */
import type { RegistreSst } from "@prisma/client";
import type { ValeursSst } from "@/app/(app)/m/sst/formulaire";
import { prismaOrg } from "@/lib/organisation/db";
import { filtreProjetsVisibles } from "@/lib/securite/permissions";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { jourQuebec } from "@/lib/projects/calendrier";
import type { SessionUser } from "@/lib/session";
import { membres } from "./lecture";
import { estResponsableSst } from "./regles";

export const valeursVides = (): ValeursSst => ({
  type: "",
  date: jourQuebec(new Date()),
  heure: "",
  pourAutre: false,
  travailleurUserId: "",
  travailleurNom: "",
  poste: "",
  projectId: "",
  lieu: "",
  description: "",
  blessure: "",
  premiersSecours: "",
  secouristeNom: "",
  suite: "",
  transportPar: "",
  temoin: "",
  arretTravail: false,
  casGraves: [],
  accidentId: "",
});

/** Préremplit depuis un accident de véhicule (étape c) : date, heure, lieu, conducteur, blessés. */
export async function valeursDepuisAccident(user: SessionUser, accidentId: string): Promise<ValeursSst> {
  const v = valeursVides();
  const { db } = await prismaOrg();
  const a = await db.vehicleAccident.findUnique({ where: { id: accidentId } });
  if (!a) return v;
  // Un employé ne préremplit que depuis SON accident (conducteur ou auteur du rapport).
  if (!estResponsableSst(user.role) && a.conducteurId !== user.id && a.creeParId !== user.id) return v;
  const autre = !!a.conducteurId && a.conducteurId !== user.id ? true : !a.conducteurId && !!a.conducteurNom;
  return {
    ...v,
    type: a.blesses ? "ACCIDENT" : "INCIDENT",
    date: a.date ? jourQuebec(a.date) : v.date,
    heure: a.heure ?? "",
    lieu: a.lieu ?? "",
    pourAutre: autre,
    travailleurUserId: autre && a.conducteurId ? a.conducteurId : "",
    travailleurNom: autre && !a.conducteurId ? a.conducteurNom ?? "" : "",
    description: ["Accident de véhicule.", a.description ?? ""].filter(Boolean).join(" "),
    blessure: a.blessesDetail ?? "",
    accidentId: a.id,
  };
}

export function valeursDepuisEntree(e: RegistreSst, user: SessionUser): ValeursSst {
  const autre = e.travailleurUserId !== user.id;
  return {
    type: e.type,
    date: jourQuebec(e.date),
    heure: e.heure ?? "",
    pourAutre: autre,
    travailleurUserId: autre ? e.travailleurUserId ?? "" : "",
    travailleurNom: autre && !e.travailleurUserId ? e.travailleurNom : "",
    poste: e.poste ?? "",
    projectId: e.projectId ?? "",
    lieu: e.lieu ?? "",
    description: e.description,
    blessure: e.blessure ?? "",
    premiersSecours: e.premiersSecours ?? "",
    secouristeNom: e.secouristeNom ?? "",
    suite: e.suite ?? "",
    transportPar: e.transportPar ?? "",
    temoin: e.temoin ?? "",
    arretTravail: e.arretTravail,
    casGraves: e.casGraves,
    accidentId: e.accidentId ?? "",
  };
}

/** Listes et réglages dont le formulaire a besoin. */
export async function donneesFormulaire(user: SessionUser) {
  const { db, orgId } = await prismaOrg();
  const [liste, projets, reglages] = await Promise.all([
    membres(),
    db.project.findMany({ where: filtreProjetsVisibles(user), select: { id: true, name: true }, orderBy: { updatedAt: "desc" }, take: 200 }),
    lireReglagesFlotte(orgId),
  ]);
  return { membres: liste, projets, contacts: reglages.contactsUrgence, seuilDommages: reglages.seuilDommagesCnesst };
}
