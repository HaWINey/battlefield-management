/**
 * Rapport d'accident de véhicule (module Camions et santé-sécurité, étape c, 2026-12-11) : lectures et avis, CÔTÉ SERVEUR.
 * Toujours par prismaOrg() (entreprise de la session ou du jeton MCP). Règles d'accès : accident-regles.ts.
 * Les actions (enregistrer, soumettre, traiter) sont dans app/(app)/m/sst/accident/actions.ts.
 */
import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { lireReglagesFlotte } from "./reglages";
import {
  categorieDeNote, libelleCamion, texteAvisAccident, whereAccidentsVisibles, peutLireAccident,
  type CategoriePhoto, type DonneesAccident, type Lecteur, type Temoin,
} from "./accident-regles";

const SELECT_VEHICULE = { id: true, nom: true, numeroUnite: true, plaque: true, marque: true, modele: true, annee: true, assureur: true, numeroPolice: true, ligneReclamation: true } as const;

/** Jour AAAA-MM-JJ stocké à midi UTC (même convention que les autres dates « jour » du CRM). */
export const dateDuJour = (j: string | null): Date | null => (j ? new Date(`${j}T12:00:00Z`) : null);
export const jourDeDate = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Liste des rapports visibles par `u` (employé : les siens ; responsable : tous). */
export async function listerAccidents(u: Lecteur, filtre: { statut?: "BROUILLON" | "SOUMIS" | "TRAITE" | "OUVERTS"; take?: number } = {}) {
  const { db } = await prismaOrg();
  const where: Prisma.VehicleAccidentWhereInput = { ...whereAccidentsVisibles(u) };
  if (filtre.statut === "OUVERTS") where.statut = "SOUMIS";
  else if (filtre.statut) where.statut = filtre.statut;
  return db.vehicleAccident.findMany({
    where,
    orderBy: [{ soumisLe: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: Math.min(filtre.take ?? 200, 500),
    select: {
      id: true, statut: true, date: true, heure: true, lieu: true, conducteurId: true, conducteurNom: true, creeParId: true,
      blesses: true, policeSurPlace: true, camionRemorque: true, soumisLe: true, createdAt: true, updatedAt: true,
      vehicle: { select: { id: true, nom: true, numeroUnite: true, plaque: true } },
    },
  });
}

export interface PhotoLue { id: string; nom: string; categorie: CategoriePhoto }

/** Un rapport au complet (null si absent ou non visible par `u`), avec ses photos classées et ses entrées du registre. */
export async function lireAccident(u: Lecteur, id: string) {
  const { db } = await prismaOrg();
  const a = await db.vehicleAccident.findUnique({ where: { id }, include: { vehicle: { select: SELECT_VEHICULE } } });
  if (!a || !peutLireAccident(u, a)) return null;
  const docs = a.documentIds.length
    ? await db.document.findMany({ where: { id: { in: a.documentIds } }, select: { id: true, nom: true, note: true } })
    : [];
  const parId = new Map(docs.map((d) => [d.id, d]));
  const photos: PhotoLue[] = a.documentIds.flatMap((pid) => {
    const d = parId.get(pid);
    return d ? [{ id: d.id, nom: d.nom, categorie: categorieDeNote(d.note) }] : [];
  });
  const registre = await db.registreSst.findMany({ where: { accidentId: a.id }, select: { id: true, numero: true, travailleurNom: true }, orderBy: { numero: "asc" } });
  const ids = [a.creeParId, a.conducteurId].filter((x): x is string => !!x);
  const comptes = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const nomDe = (uid: string | null) => {
    const c = comptes.find((x) => x.id === uid);
    return c ? c.name || c.email : null;
  };
  return {
    ...a,
    temoins: lireTemoins(a.temoins),
    photos,
    registre,
    creeParNom: nomDe(a.creeParId),
    camion: libelleCamion(a.vehicle),
  };
}

export function lireTemoins(v: Prisma.JsonValue | null): Temoin[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((t) => {
    if (!t || typeof t !== "object" || Array.isArray(t)) return [];
    const o = t as Record<string, unknown>;
    return [{ nom: typeof o.nom === "string" ? o.nom : "", telephone: typeof o.telephone === "string" ? o.telephone : "" }];
  });
}

/** Rapport en base → données du formulaire (reprise d'un brouillon). */
export function donneesDe(a: NonNullable<Awaited<ReturnType<typeof lireAccident>>>): DonneesAccident {
  return {
    vehicleId: a.vehicleId, date: jourDeDate(a.date), heure: a.heure, lieu: a.lieu, conducteurNom: a.conducteurNom, passagers: a.passagers,
    meteoChaussee: a.meteoChaussee, remorqueAttelee: a.remorqueAttelee, autreConducteur: a.autreConducteur, autreTelephone: a.autreTelephone,
    autrePermis: a.autrePermis, autreProprietaire: a.autreProprietaire, autreVehicule: a.autreVehicule, autrePlaque: a.autrePlaque,
    autreAssureur: a.autreAssureur, autrePolice: a.autrePolice, policeSurPlace: a.policeSurPlace, numeroEvenement: a.numeroEvenement,
    agent: a.agent, blesses: a.blesses, blessesDetail: a.blessesDetail, temoins: a.temoins, description: a.description, dommages: a.dommages,
    constatRempli: a.constatRempli, camionRemorque: a.camionRemorque, photos: a.photos.map((p) => ({ id: p.id, categorie: p.categorie })),
  };
}

/** Camions actifs que l'employé peut choisir (aucun coût, aucun traceur). */
export async function camionsChoisissables() {
  const { db } = await prismaOrg();
  return db.vehicle.findMany({
    where: { actif: true, statut: "ACTIF" },
    select: { id: true, nom: true, numeroUnite: true, plaque: true, conducteurHabituelId: true },
    orderBy: [{ numeroUnite: "asc" }, { nom: "asc" }],
  });
}

/** Camion habituel de l'utilisateur (Vehicle.conducteurHabituelId = sa Resource), sinon null. */
export async function camionHabituelDe(userId: string): Promise<string | null> {
  const { db } = await prismaOrg();
  const r = await db.resource.findFirst({ where: { userId, actif: true }, select: { id: true } });
  if (!r) return null;
  const v = await db.vehicle.findFirst({ where: { conducteurHabituelId: r.id, actif: true, statut: "ACTIF" }, select: { id: true } });
  return v?.id ?? null;
}

/** Rapports soumis, pas encore traités (bureau). */
export async function accidentsOuverts() {
  const { db } = await prismaOrg();
  return db.vehicleAccident.findMany({
    where: { statut: "SOUMIS" },
    orderBy: { soumisLe: "desc" },
    take: 50,
    select: { id: true, date: true, heure: true, lieu: true, conducteurNom: true, blesses: true, soumisLe: true, vehicle: { select: { nom: true, numeroUnite: true, plaque: true } } },
  });
}

const chiffres = (t: string) => t.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

/**
 * Avis IMMÉDIAT à la soumission : texto à chaque contact d'urgence de l'organisation (réglages) ET alerte aux
 * administrateurs (texterAdmin : chez l'opératrice, cellulaires de l'admin et d'Jean ; ailleurs, courriel aux administrateurs).
 * Texte minimal (texteAvisAccident) : jamais de détail de blessure. Ne lève jamais : renvoie le nombre de textos partis.
 */
export async function aviserAccidentSoumis(accidentId: string, camion: string | null): Promise<{ contacts: number; erreurs: number }> {
  const { orgId } = await prismaOrg();
  const { lienCrm, texterAdmin, estContactInterne } = await import("@/lib/notify-admin");
  const { ORG_OPERATEUR_ID } = await import("@/lib/organisation/parametres");
  const texte = texteAvisAccident(camion, lienCrm(`/sante-securite/accidents/${accidentId}`));
  let contacts = 0;
  let erreurs = 0;
  try {
    const { contactsUrgence } = await lireReglagesFlotte(orgId);
    const vus = new Set<string>();
    const { sendText } = await import("@/lib/sms");
    for (const c of contactsUrgence) {
      const n = chiffres(c.telephone || "");
      if (n.length !== 10 || vus.has(n)) continue;
      vus.add(n);
      // Chez l'opératrice, les cellulaires internes (L'admin, Jean) reçoivent déjà l'alerte des administrateurs : pas de doublon.
      if (orgId === ORG_OPERATEUR_ID && estContactInterne(c.telephone)) continue;
      try {
        await sendText(n, texte, { categorie: "INTERNE", automatique: true, source: "alerte accident (contact d'urgence)" });
        contacts++;
      } catch (e) {
        erreurs++;
        journal.error(`[flotte-accident] texto au contact d'urgence ${c.nom || "?"} impossible :`, (e as Error).message);
      }
    }
  } catch (e) {
    erreurs++;
    journal.error("[flotte-accident] contacts d'urgence illisibles :", (e as Error).message);
  }
  await texterAdmin(texte, { cle: `accident:${accidentId}`, delaiMs: 24 * 3600_000 }).catch((e: unknown) => {
    erreurs++;
    journal.error("[flotte-accident] alerte aux administrateurs impossible :", (e as Error)?.message ?? String(e));
  });
  return { contacts, erreurs };
}
