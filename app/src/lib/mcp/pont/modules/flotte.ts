/**
 * Pont MCP — module Camions et santé-sécurité, étape a (2026-12-11) : carnet d'entretien, équipement standard, entretiens
 * dus, fiche technique en lecture. Voir modules/leads.ts pour le modèle.
 * Sources : app/(app)/m/camion/entretien-actions.ts, equipement-actions.ts (fiche technique : modules/equipe.ts).
 *  - AUCUN outil ne renvoie ni n'écrit `emplacementTraceur` (ficheVisible(..., { mcp: true })).
 *  - Le coût d'un entretien (et le lien dépense / facture) passe par des entrées « argent » à part.
 *  - modifier remplace les champs communs → relecture de l'entrée et fusion.
 * Noms : « flotte.x » (un seul point) ; action() garde ses noms « flotte.entretien.x » pour la fonction et le journal.
 */
import type { VehicleMaintenanceType } from "@prisma/client";
import { ajouterEntretien, modifierEntretien, supprimerEntretien, type EntretienPayload } from "@/app/(app)/m/camion/entretien-actions";
import { changerEtatEquipement, modifierEquipement } from "@/app/(app)/m/camion/equipement-actions";
import { ajouterReleveCompteur, reglerMachine } from "@/app/(app)/equipe/vehicules/compteur-actions";
import { fermerBonTravail, inspecterAvantUsage, preparerJetonQr, signalerBris } from "@/app/(app)/m/machine/actions";
import { lireEtatMachine } from "@/lib/flotte/machine-etat";
import { SOURCES_RELEVE, type SourceReleve } from "@/lib/flotte/releve-compteur";
import { prismaOrg } from "@/lib/organisation/db";
import { entretienVisible, ficheVisible } from "@/lib/flotte/acces";
import { echeancesFlotte } from "@/lib/flotte/donnees";
import { equipementDuVehicule, ETATS_EQUIPEMENT, type EtatEquipement } from "@/lib/flotte/equipement";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { S, booleen, exigerRole, liste, nombre, str, strOu, type ActionMcp } from "../types";

const TYPES = ["HUILE", "PNEUS", "ANTIROUILLE", "FREINS", "TRANSMISSION", "LIQUIDES", "REPARATION", "AUTRE"] as const;

const CHAMPS_ENTRETIEN = {
  date: S.date("Date de l'entretien AAAA-MM-JJ (défaut : aujourd'hui)"),
  type: S.choix(TYPES, "Type d'entretien"),
  odometre: S.nombre("Odomètre au moment de l'entretien (km) ; monte l'odomètre du véhicule s'il est plus élevé"),
  heuresMoteur: S.nombre("Machines : heures au compteur au moment de l'entretien (base du prochain entretien aux N heures)"),
  description: S.texte("Ce qui a été fait. Pour un intervalle de type AUTRE (ex. « Pile du traceur »), y mettre son libellé pour refermer l'échéance"),
  garageNom: S.texte("Garage"),
  documentIds: S.liste("Ids de Document (photo de la facture), voir fichier_televerser_preparer"),
  prochainKm: S.nombre("Prochain entretien à (km)"),
  prochaineDate: S.date("Ou prochaine date AAAA-MM-JJ"),
};
const CHAMPS_COUT = {
  cout: S.nombre("Coût ($, avant taxes)"),
  expenseId: S.id("Dépense liée (facultatif)"),
  billId: S.id("Facture fournisseur liée (facultatif)"),
};

const jourQc = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const jour = (v: unknown): string | null => (v instanceof Date ? v.toISOString().slice(0, 10) : strOu(v) ?? null);
const ent = (v: unknown): number | null => {
  const n = nombre(v);
  return n == null ? null : Math.round(n);
};

/** Champs communs (sans coût) depuis les arguments JSON. */
function charge(a: Record<string, unknown>): Omit<EntretienPayload, "vehicleId"> {
  return {
    date: jour(a.date) ?? jourQc(),
    type: (str(a.type) || "AUTRE") as VehicleMaintenanceType,
    odometre: ent(a.odometre),
    ...(a.heuresMoteur !== undefined ? { heuresMoteur: nombre(a.heuresMoteur) ?? null } : {}),
    description: strOu(a.description) ?? null,
    garageNom: strOu(a.garageNom) ?? null,
    ...(a.documentIds !== undefined ? { documentIds: liste(a.documentIds) } : {}),
    prochainKm: ent(a.prochainKm),
    prochaineDate: jour(a.prochaineDate),
  };
}

function chargeCout(a: Record<string, unknown>): Pick<EntretienPayload, "cout" | "expenseId" | "billId"> {
  const o: Pick<EntretienPayload, "cout" | "expenseId" | "billId"> = {};
  if (a.cout !== undefined) o.cout = nombre(a.cout) ?? null;
  if (a.expenseId !== undefined) o.expenseId = strOu(a.expenseId) ?? null;
  if (a.billId !== undefined) o.billId = strOu(a.billId) ?? null;
  return o;
}

/** Relit l'entrée et fusionne les arguments fournis (les autres champs sont gardés). */
async function fusionner(a: Record<string, unknown>): Promise<{ id: string; p: Omit<EntretienPayload, "vehicleId"> } | null> {
  const id = str(a.id);
  const { db } = await prismaOrg();
  const e = await db.vehicleMaintenance.findUnique({ where: { id } });
  if (!e) return null;
  const base: Record<string, unknown> = {
    date: e.date.toISOString().slice(0, 10),
    type: e.type,
    odometre: e.odometre,
    heuresMoteur: e.heuresMoteur == null ? null : Number(e.heuresMoteur),
    description: e.description,
    garageNom: e.garageNom,
    documentIds: e.documentIds,
    prochainKm: e.prochainKm,
    prochaineDate: e.prochaineDate ? e.prochaineDate.toISOString().slice(0, 10) : null,
  };
  for (const k of Object.keys(CHAMPS_ENTRETIEN)) if (a[k] !== undefined) base[k] = a[k];
  return { id, p: charge(base) };
}

export const ACTIONS_FLOTTE: ActionMcp[] = [
  // ── Carnet d'entretien ──────────────────────────────────────────────────────────────────────
  {
    nom: "flotte.entretien_ajouter",
    module: "flotte",
    categorie: "interne",
    description: "Inscrit un entretien au carnet d'un véhicule (sans coût). Pour inscrire aussi le coût ou lier une dépense / facture : flotte.entretien_ajouter_cout.",
    schema: { type: "object", properties: { vehicleId: S.id("Véhicule"), ...CHAMPS_ENTRETIEN }, required: ["vehicleId", "type"] },
    exemple: { vehicleId: "cm…", date: "2026-12-11", type: "HUILE", odometre: 52300, description: "Huile 5W-40 et filtre", garageNom: "Garage du coin", prochainKm: 60300 },
    appeler: (a) => ajouterEntretien({ ...charge(a), vehicleId: str(a.vehicleId) }),
  },
  {
    nom: "flotte.entretien_ajouter_cout",
    module: "flotte",
    categorie: "argent",
    description: "Inscrit un entretien au carnet AVEC son coût et, au besoin, le lien vers une dépense ou une facture fournisseur du véhicule.",
    schema: { type: "object", properties: { vehicleId: S.id("Véhicule"), ...CHAMPS_ENTRETIEN, ...CHAMPS_COUT }, required: ["vehicleId", "type", "cout"] },
    appeler: (a) => ajouterEntretien({ ...charge(a), ...chargeCout(a), vehicleId: str(a.vehicleId) }),
  },
  {
    nom: "flotte.entretien_modifier",
    module: "flotte",
    categorie: "interne",
    description: "Modifie une entrée du carnet : seuls les champs fournis changent (les autres sont relus et gardés). Le coût reste inchangé (flotte.entretien_modifier_cout pour le changer).",
    schema: { type: "object", properties: { id: S.id("Entrée du carnet"), ...CHAMPS_ENTRETIEN }, required: ["id"] },
    appeler: async (a) => {
      const f = await fusionner(a);
      if (!f) return { ok: false, error: "Entrée introuvable." };
      return modifierEntretien(f.id, f.p);
    },
  },
  {
    nom: "flotte.entretien_modifier_cout",
    module: "flotte",
    categorie: "argent",
    description: "Modifie une entrée du carnet, y compris son coût et son lien dépense / facture fournisseur. Champs absents gardés.",
    schema: { type: "object", properties: { id: S.id("Entrée du carnet"), ...CHAMPS_ENTRETIEN, ...CHAMPS_COUT }, required: ["id"] },
    appeler: async (a) => {
      const f = await fusionner(a);
      if (!f) return { ok: false, error: "Entrée introuvable." };
      return modifierEntretien(f.id, { ...f.p, ...chargeCout(a) });
    },
  },
  {
    nom: "flotte.entretien_supprimer",
    module: "flotte",
    categorie: "suppression",
    description: "Retire définitivement une entrée du carnet d'entretien.",
    schema: { type: "object", properties: { id: S.id("Entrée du carnet") }, required: ["id"] },
    appeler: (a) => supprimerEntretien(str(a.id)),
  },
  // ── Équipement standard ─────────────────────────────────────────────────────────────────────
  {
    nom: "flotte.equipement_etat",
    module: "flotte",
    categorie: "interne",
    description: "Change l'état d'un élément d'équipement d'un véhicule (PRESENT, MANQUANT, A_REMPLACER). Clés : voir flotte.vehicule_fiche.",
    schema: { type: "object", properties: { vehicleId: S.id("Véhicule"), cle: S.texte("Clé de l'élément"), etat: S.choix(ETATS_EQUIPEMENT, "État") }, required: ["vehicleId", "cle", "etat"] },
    appeler: (a) => changerEtatEquipement(str(a.vehicleId), str(a.cle), str(a.etat) as EtatEquipement),
  },
  {
    nom: "flotte.equipement_modifier",
    module: "flotte",
    categorie: "interne",
    description: "Remplace la liste d'équipement d'un véhicule (états, notes, éléments propres au véhicule). Les éléments du gabarit de l'entreprise restent toujours listés. Relire flotte.vehicule_fiche avant.",
    schema: {
      type: "object",
      properties: {
        vehicleId: S.id("Véhicule"),
        elements: {
          type: "array",
          description: "Liste complète : { cle?, libelle, etat?: PRESENT|MANQUANT|A_REMPLACER, note? }",
          items: { type: "object", properties: { cle: { type: "string" }, libelle: { type: "string" }, etat: { type: "string" }, note: { type: "string" } }, required: ["libelle"] },
        },
      },
      required: ["vehicleId", "elements"],
    },
    appeler: (a) => {
      const elements = Array.isArray(a.elements)
        ? a.elements.filter((x): x is Record<string, unknown> => !!x && typeof x === "object").map((x) => ({ cle: strOu(x.cle), libelle: str(x.libelle), etat: strOu(x.etat) ?? null, note: strOu(x.note) ?? null }))
        : [];
      return modifierEquipement(str(a.vehicleId), elements);
    },
  },
  // ── Machines : compteur d'heures (L9-04) ────────────────────────────────────────────────────
  {
    nom: "flotte.releve_compteur_ajouter",
    module: "flotte",
    categorie: "interne",
    description:
      "Inscrit un relevé du compteur d'un véhicule ou d'une machine (heures moteur et / ou km). Le plus récent met le compteur à jour. Un relevé qui recule est refusé, sauf administrateur avec `motif` (correction).",
    schema: {
      type: "object",
      properties: {
        vehicleId: S.id("Véhicule ou machine"),
        heures: S.nombre("Heures au compteur (une décimale)"),
        km: S.nombre("Kilométrage"),
        date: S.texte("Date du relevé (ISO ou AAAA-MM-JJ ; défaut : maintenant)"),
        source: S.choix(SOURCES_RELEVE, "Source (défaut MANUEL)"),
        projectId: S.id("Chantier où la machine travaille (facultatif)"),
        motif: S.texte("Administrateur : motif d'une correction à la baisse"),
        litres: S.nombre("Plein (source PLEIN) : litres mis"),
      },
      required: ["vehicleId"],
    },
    exemple: { vehicleId: "cm…", heures: 1243.5 },
    appeler: (a) =>
      ajouterReleveCompteur({
        vehicleId: str(a.vehicleId),
        heures: a.heures === undefined ? null : nombre(a.heures) ?? null,
        km: a.km === undefined ? null : ent(a.km),
        date: strOu(a.date) ?? null,
        source: (strOu(a.source) as SourceReleve | undefined) ?? "MANUEL",
        projectId: strOu(a.projectId) ?? null,
        motif: strOu(a.motif) ?? null,
        litres: a.litres === undefined ? null : nombre(a.litres) ?? null,
      }),
  },
  // ── QR sur chaque machine (L9-05) : inspection avant usage, bris, bons de travail ───────────
  {
    nom: "flotte.machine_inspecter",
    module: "flotte",
    categorie: "interne",
    description:
      "Inscrit une inspection avant usage d'une machine : une réponse par point de flotte.machine_etat (pointsAvantUsage) ; un point échoué (ok false) EXIGE une note et ouvre un bon de travail (machine « en réparation », tâche HAUTE au responsable de la flotte, rien n'est envoyé). Heures au compteur facultatives (relevé source INSPECTION).",
    schema: {
      type: "object",
      properties: {
        vehicleId: S.id("Machine"),
        heures: S.nombre("Heures au compteur (facultatif)"),
        points: {
          type: "array",
          description: "Réponses : [{ cle, ok, note? }]",
          items: { type: "object", properties: { cle: { type: "string" }, ok: { type: "boolean" }, note: { type: "string" } }, required: ["cle", "ok"] },
        },
      },
      required: ["vehicleId", "points"],
    },
    appeler: (a) =>
      inspecterAvantUsage({
        vehicleId: str(a.vehicleId),
        heures: a.heures === undefined ? null : nombre(a.heures) ?? null,
        points: (Array.isArray(a.points) ? a.points : []).map((p) => {
          const o = (p ?? {}) as Record<string, unknown>;
          return { cle: str(o.cle), ok: booleen(o.ok), note: strOu(o.note) ?? null };
        }),
      }),
  },
  {
    nom: "flotte.machine_bris",
    module: "flotte",
    categorie: "interne",
    description: "Déclare un bris sur une machine : ouvre un bon de travail (carnet, statut OUVERT), marque la machine « en réparation » et crée une tâche HAUTE au responsable de la flotte. Rien n'est envoyé.",
    schema: { type: "object", properties: { vehicleId: S.id("Machine"), description: S.texte("Ce qui est brisé") }, required: ["vehicleId", "description"] },
    appeler: (a) => signalerBris({ vehicleId: str(a.vehicleId), description: str(a.description) }),
  },
  {
    nom: "flotte.bon_travail_fermer",
    module: "flotte",
    categorie: "interne",
    description: "Ferme un bon de travail ouvert (id dans flotte.machine_etat → bonsOuverts) ; la machine sort de « en réparation » quand plus aucun bon n'est ouvert, et la tâche liée est cochée.",
    schema: { type: "object", properties: { id: S.id("Bon de travail (entrée du carnet)"), note: S.texte("Ce qui a été réparé (facultatif)") }, required: ["id"] },
    appeler: (a) => fermerBonTravail(str(a.id), strOu(a.note) ?? null),
  },
  {
    nom: "flotte.machine_jeton_qr",
    module: "flotte",
    categorie: "interne",
    description: "Crée le QR d'une machine (lien vers sa page du terrain, connectée) et renvoie le lien ; `remplacer` true en crée un nouveau (l'ancien autocollant ne mène plus nulle part). Étiquette à imprimer : /equipe/vehicules/<id>/etiquette.",
    schema: { type: "object", properties: { vehicleId: S.id("Machine"), remplacer: S.bool("Remplacer le QR existant") }, required: ["vehicleId"] },
    appeler: (a) => preparerJetonQr(str(a.vehicleId), a.remplacer === true || a.remplacer === "true"),
  },
  {
    nom: "flotte.machine_etat",
    module: "flotte",
    categorie: "lecture",
    description: "État d'une machine (page du QR et carte Réparation de la fiche) : en réparation ou non, bons de travail ouverts, 5 dernières inspections avant usage (points échoués), 5 derniers pleins, heures au compteur, lien du QR, points de l'inspection avant usage.",
    schema: { type: "object", properties: { vehicleId: S.id("Machine") }, required: ["vehicleId"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE", "FIELD");
      return (await lireEtatMachine(str(a.vehicleId))) ?? { ok: false, error: "Machine introuvable." };
    },
  },
  {
    nom: "flotte.machine_regler",
    module: "flotte",
    categorie: "interne",
    description:
      "Réglage d'une machine : type d'équipement de l'estimateur (pelle, mini-chargeuse…) et entretien aux N heures moteur (alerte et tâche dès 90 %). Champs absents = inchangés ; intervalleHeures 0 = retiré.",
    schema: {
      type: "object",
      properties: {
        vehicleId: S.id("Machine"),
        equipmentTypeId: S.id("Type d'équipement (EquipmentType) ; chaîne vide = aucun"),
        intervalleHeures: S.nombre("Entretien aux N heures (ex. 250) ; 0 = retirer"),
        libelle: S.texte("Libellé de l'entretien (défaut « Entretien aux N h »)"),
      },
      required: ["vehicleId"],
    },
    appeler: (a) =>
      reglerMachine({
        vehicleId: str(a.vehicleId),
        ...(a.equipmentTypeId !== undefined ? { equipmentTypeId: strOu(a.equipmentTypeId) ?? null } : {}),
        ...(a.intervalleHeures !== undefined ? { intervalleHeures: nombre(a.intervalleHeures) ?? null } : {}),
        ...(a.libelle !== undefined ? { libelle: strOu(a.libelle) ?? null } : {}),
      }),
  },
  // ── Lectures ────────────────────────────────────────────────────────────────────────────────
  {
    nom: "flotte.vehicules_lister",
    module: "flotte",
    categorie: "lecture",
    description: "Flotte : chaque véhicule avec unité, plaque, odomètre, conducteur habituel, entretiens dus et à venir, équipement à corriger.",
    schema: { type: "object", properties: { inclureInactifs: S.bool("Inclure les véhicules vendus ou hors service") } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE", "FIELD");
      const { db, orgId } = await prismaOrg();
      const tous = a.inclureInactifs === true || a.inclureInactifs === "true";
      const [rows, reglages, employes] = await Promise.all([
        db.vehicle.findMany({
          where: tous ? {} : { statut: "ACTIF" },
          orderBy: { nom: "asc" },
          take: 100,
          select: { id: true, nom: true, numeroUnite: true, type: true, statut: true, plaque: true, marque: true, modele: true, annee: true, odometre: true, heuresMoteur: true, heuresMoteurLe: true, conducteurHabituelId: true, equipement: true },
        }),
        lireReglagesFlotte(orgId),
        db.resource.findMany({ where: { type: "EMPLOYE" }, select: { id: true, nom: true } }),
      ]);
      const ech = await echeancesFlotte({ vehicleIds: rows.map((r) => r.id) });
      const noms = new Map(employes.map((e) => [e.id, e.nom]));
      return rows.map(({ equipement, ...r }) => {
        const eq = equipementDuVehicule(equipement, reglages.gabaritEquipement);
        return {
          ...r,
          heuresMoteur: r.heuresMoteur == null ? null : Number(r.heuresMoteur),
          conducteurHabituel: r.conducteurHabituelId ? noms.get(r.conducteurHabituelId) ?? null : null,
          entretiensDus: ech.get(r.id)?.dues.map((d) => ({ cle: d.cle, libelle: d.libelle, raison: d.raison })) ?? [],
          entretiensBientot: ech.get(r.id)?.bientot.map((d) => ({ cle: d.cle, libelle: d.libelle, raison: d.raison })) ?? [],
          equipementACorriger: eq.filter((e) => e.etat === "MANQUANT" || e.etat === "A_REMPLACER").map((e) => ({ cle: e.cle, libelle: e.libelle, etat: e.etat })),
        };
      });
    },
  },
  {
    nom: "flotte.vehicule_fiche",
    module: "flotte",
    categorie: "lecture",
    description: "Fiche complète d'un véhicule : fiche technique (jamais l'emplacement du traceur ; prix d'achat selon le rôle), heures moteur et 20 derniers relevés du compteur (machines), type d'équipement de l'estimateur, équipement avec états, 30 dernières entrées du carnet (coût selon le rôle), entretiens dus et à venir.",
    schema: { type: "object", properties: { vehicleId: S.id("Véhicule") }, required: ["vehicleId"] },
    appeler: async (a) => {
      const user = await exigerRole("ADMIN", "OFFICE", "FIELD");
      const { db, orgId } = await prismaOrg();
      const v = await db.vehicle.findUnique({ where: { id: str(a.vehicleId) } });
      if (!v) return { ok: false, error: "Véhicule introuvable." };
      const [reglages, entretiens, ech, releves, typeEquipement] = await Promise.all([
        lireReglagesFlotte(orgId),
        db.vehicleMaintenance.findMany({ where: { vehicleId: v.id }, orderBy: { date: "desc" }, take: 30 }),
        echeancesFlotte({ vehicleIds: [v.id] }),
        db.releveCompteur.findMany({ where: { vehicleId: v.id }, orderBy: { date: "desc" }, take: 20, select: { id: true, date: true, heures: true, km: true, source: true, projectId: true, note: true } }),
        v.equipmentTypeId ? db.equipmentType.findUnique({ where: { id: v.equipmentTypeId }, select: { id: true, code: true, nom: true } }) : Promise.resolve(null),
      ]);
      const { equipement, ...fiche } = ficheVisible(v, user.role, { mcp: true });
      return {
        ...fiche,
        prixAchat: fiche.prixAchat == null ? fiche.prixAchat : Number(fiche.prixAchat),
        huileQuantiteL: fiche.huileQuantiteL == null ? null : Number(fiche.huileQuantiteL),
        heuresMoteur: fiche.heuresMoteur == null ? null : Number(fiche.heuresMoteur),
        typeEquipement,
        relevesCompteur: releves.map((r) => ({ ...r, heures: r.heures == null ? null : Number(r.heures) })),
        equipement: equipementDuVehicule(equipement, reglages.gabaritEquipement),
        carnet: entretiens.map((e) => entretienVisible({ ...e, cout: e.cout == null ? null : Number(e.cout), heuresMoteur: e.heuresMoteur == null ? null : Number(e.heuresMoteur) }, user.role)),
        entretiensDus: ech.get(v.id)?.dues ?? [],
        entretiensBientot: ech.get(v.id)?.bientot ?? [],
      };
    },
  },
  {
    nom: "flotte.entretien_a_venir",
    module: "flotte",
    categorie: "lecture",
    description: "Entretiens dus maintenant et à venir pour toute la flotte active (horizon réglable : jours et km).",
    schema: { type: "object", properties: { horizonJours: S.nombre("Horizon en jours (défaut 30)"), horizonKm: S.nombre("Horizon en km (défaut 1000)") } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE", "FIELD");
      const { db } = await prismaOrg();
      const ech = await echeancesFlotte({ horizonJours: nombre(a.horizonJours) ?? 30, horizonKm: nombre(a.horizonKm) ?? 1000 });
      const vs = await db.vehicle.findMany({ where: { id: { in: [...ech.keys()] } }, select: { id: true, nom: true, numeroUnite: true, odometre: true } });
      return vs
        .map((v) => ({ ...v, dues: ech.get(v.id)?.dues ?? [], bientot: ech.get(v.id)?.bientot ?? [] }))
        .filter((v) => v.dues.length > 0 || v.bientot.length > 0);
    },
  },
];
