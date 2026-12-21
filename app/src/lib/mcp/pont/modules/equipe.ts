/**
 * Pont MCP — module equipe (plan 18). Voir modules/leads.ts pour le modèle.
 * Source : app/(app)/equipe/vehicules/actions.ts (noms d'action() « equipe.vehicules.x » : deux points → entrées
 * renommées « equipe.x » ; action() garde son nom pour le contrôle de fonction et le journal).
 *  - updateVehicle remplace TOUS les champs → relecture et fusion ;
 *  - createVehicle avec amortir crée une immobilisation comptable → entrée « argent » à part.
 */
import { createVehicle, deleteVehicle, updateVehicle, type VehiclePayload } from "@/app/(app)/equipe/vehicules/actions";
import { prismaOrg } from "@/lib/organisation/db";
import { S, booleen, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";

const TYPES = ["AUTO", "CAMION", "REMORQUE", "EQUIPEMENT"] as const;
const STATUTS = ["ACTIF", "VENDU", "HORS_SERVICE"] as const;

const CHAMPS_VEHICULE = {
  nom: S.texte("Nom du véhicule (ex. « F-150 blanc »)"),
  type: S.choix(TYPES, "Type (défaut CAMION)"),
  statut: S.choix(STATUTS, "Statut (défaut ACTIF)"),
  plaque: S.texte("Plaque"),
  annee: S.nombre("Année"),
  marque: S.texte("Marque"),
  modele: S.texte("Modèle"),
  vin: S.texte("NIV (VIN)"),
  odometre: S.nombre("Odomètre (km)"),
  prixAchat: S.nombre("Prix d'achat ($)"),
  dateAchat: S.date("Date d'achat"),
  vendorId: S.id("Fournisseur (vendeur)"),
  notes: S.texte("Notes"),
  // Fiche technique (module Camions et santé-sécurité). L'emplacement du traceur n'est JAMAIS lu ni écrit par le MCP.
  numeroUnite: S.texte("Numéro d'unité, unique dans l'entreprise (ex. « Unité 01 »)"),
  moteur: S.texte("Moteur"),
  transmission: S.texte("Transmission"),
  rouage: S.texte("Rouage (ex. 4x4)"),
  rapportPont: S.texte("Rapport de pont"),
  capaciteRemorquageLb: S.nombre("Capacité de remorquage (lb)"),
  chargeUtileLb: S.nombre("Charge utile (lb)"),
  poidsBouleMaxLb: S.nombre("Poids max. sur la boule (lb)"),
  pneusDimension: S.texte("Dimension des pneus"),
  pneusPressionPsi: S.nombre("Pression des pneus (psi)"),
  coupleEcrousLbPi: S.nombre("Couple des écrous de roue (lb-pi)"),
  huileType: S.texte("Type d'huile"),
  huileQuantiteL: S.nombre("Quantité d'huile (L)"),
  filtreHuile: S.texte("Filtre à huile"),
  liquideRefroidissement: S.texte("Liquide de refroidissement"),
  liquideFreins: S.texte("Liquide de freins"),
  hauteurHorsToutMm: S.nombre("Hauteur hors tout avec protège-cabine (mm)"),
  assureur: S.texte("Assureur"),
  numeroPolice: S.texte("Numéro de police d'assurance"),
  ligneReclamation: S.texte("Ligne de réclamation de l'assureur"),
  garageNom: S.texte("Garage habituel"),
  garageTelephone: S.texte("Téléphone du garage"),
  conducteurHabituelId: S.id("Conducteur habituel (employé actif, voir equipe.employes)"),
  intervallesEntretien: S.objet("Surcharge des intervalles d'entretien de ce véhicule : { cle: { km?, mois?, avant? (MM-JJ) } | null } (clés des réglages de la flotte, ex. huile)"),
};

const TEXTES_FICHE = [
  "numeroUnite", "moteur", "transmission", "rouage", "rapportPont", "pneusDimension", "huileType", "filtreHuile",
  "liquideRefroidissement", "liquideFreins", "assureur", "numeroPolice", "ligneReclamation", "garageNom", "garageTelephone", "conducteurHabituelId",
] as const;
const NOMBRES_FICHE = ["capaciteRemorquageLb", "chargeUtileLb", "poidsBouleMaxLb", "pneusPressionPsi", "coupleEcrousLbPi", "huileQuantiteL", "hauteurHorsToutMm"] as const;

/** Champs de la fiche technique : absent = inchangé (undefined), vide = effacé (null). Jamais le traceur. */
function chargeFiche(v: Record<string, unknown>): Partial<VehiclePayload> {
  const o: Record<string, unknown> = {};
  for (const k of TEXTES_FICHE) if (v[k] !== undefined) o[k] = strOu(v[k]) ?? null;
  for (const k of NOMBRES_FICHE) if (v[k] !== undefined) o[k] = nombre(v[k]) ?? null;
  if (v.intervallesEntretien !== undefined) {
    const iv = v.intervallesEntretien;
    o.intervallesEntretien = iv && typeof iv === "object" && !Array.isArray(iv) ? iv : null;
  }
  return o as Partial<VehiclePayload>;
}

function charge(v: Record<string, unknown>): VehiclePayload {
  const ent = (x: unknown) => {
    const n = nombre(x);
    return n == null ? null : Math.round(n);
  };
  return {
    nom: str(v.nom),
    type: (str(v.type) || "CAMION") as VehiclePayload["type"],
    statut: (str(v.statut) || "ACTIF") as VehiclePayload["statut"],
    plaque: strOu(v.plaque) ?? null,
    annee: ent(v.annee),
    marque: strOu(v.marque) ?? null,
    modele: strOu(v.modele) ?? null,
    vin: strOu(v.vin) ?? null,
    odometre: ent(v.odometre),
    prixAchat: nombre(v.prixAchat) ?? null,
    dateAchat: v.dateAchat instanceof Date ? v.dateAchat.toISOString().slice(0, 10) : strOu(v.dateAchat) ?? null,
    vendorId: strOu(v.vendorId) ?? null,
    notes: strOu(v.notes) ?? null,
    ...chargeFiche(v),
  };
}

export const ACTIONS_EQUIPE: ActionMcp[] = [
  {
    nom: "equipe.createVehicle",
    module: "equipe",
    categorie: "interne",
    description: "Ajoute un véhicule / équipement à la flotte, SANS immobilisation comptable. Pour amortir le prix d'achat : equipe.createVehicleAmorti.",
    schema: { type: "object", properties: CHAMPS_VEHICULE, required: ["nom"] },
    appeler: (a) => createVehicle({ ...charge(a), amortir: false }),
  },
  {
    nom: "equipe.createVehicleAmorti",
    module: "equipe",
    categorie: "argent",
    description:
      "Ajoute un véhicule ET crée son immobilisation comptable (amortissement linéaire du prix d'achat, comptes 1500/1505 ou 1520/1525 et 6500). Exige prixAchat et dateAchat.",
    schema: {
      type: "object",
      properties: { ...CHAMPS_VEHICULE, dureeAmortAns: S.nombre("Durée d'amortissement en années (défaut 5)") },
      required: ["nom", "prixAchat", "dateAchat"],
    },
    appeler: (a) => createVehicle({ ...charge(a), amortir: true, dureeAmortAns: nombre(a.dureeAmortAns) ?? null }),
  },
  {
    nom: "equipe.updateVehicle",
    module: "equipe",
    categorie: "interne",
    description:
      "Modifie un véhicule : seuls les champs fournis changent (les autres sont relus et gardés). Ne touche pas à l'immobilisation comptable déjà créée.",
    schema: { type: "object", properties: { id: S.id("Véhicule"), ...CHAMPS_VEHICULE }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const { db } = await prismaOrg();
      const v = await db.vehicle.findUnique({ where: { id } });
      if (!v) return { ok: false, error: "Véhicule introuvable." };
      const { emplacementTraceur: _traceur, ...sansTraceur } = v;
      const fusion: Record<string, unknown> = {
        ...sansTraceur,
        prixAchat: v.prixAchat == null ? null : Number(v.prixAchat),
        huileQuantiteL: v.huileQuantiteL == null ? null : Number(v.huileQuantiteL),
      };
      for (const k of Object.keys(CHAMPS_VEHICULE)) if (a[k] !== undefined) fusion[k] = a[k];
      return updateVehicle(id, charge(fusion));
    },
  },
  {
    nom: "equipe.deleteVehicle",
    module: "equipe",
    categorie: "suppression",
    description: "Supprime définitivement un véhicule (refusé s'il a des dépenses ou factures liées : le mettre plutôt HORS_SERVICE).",
    schema: { type: "object", properties: { id: S.id("Véhicule") }, required: ["id"] },
    appeler: (a) => deleteVehicle(str(a.id)),
  },
  // ── Lectures ────────────────────────────────────────────────────────────────────────────────
  {
    nom: "equipe.vehicules",
    module: "equipe",
    categorie: "lecture",
    description: "Flotte de véhicules et équipements : type, statut, plaque, année, marque, modèle, odomètre, prix et date d'achat, immobilisation, nombre de dépenses / factures liées.",
    schema: { type: "object", properties: { statut: S.choix(STATUTS, "Filtrer par statut") } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const rows = await db.vehicle.findMany({
        where: strOu(a.statut) ? { statut: str(a.statut) as (typeof STATUTS)[number] } : {},
        orderBy: { nom: "asc" },
        take: 50,
        select: {
          id: true, nom: true, type: true, statut: true, plaque: true, annee: true, marque: true, modele: true, odometre: true,
          prixAchat: true, dateAchat: true, fixedAssetId: true, notes: true, vendor: { select: { id: true, nom: true } },
          _count: { select: { expenses: true, bills: true } },
        },
      });
      return rows.map((r) => ({ ...r, prixAchat: r.prixAchat == null ? null : Number(r.prixAchat), amorti: !!r.fixedAssetId }));
    },
  },
  {
    nom: "equipe.employes",
    module: "equipe",
    categorie: "lecture",
    description: "Employés du registre de pointage : nom, coût horaire, actif, compte CRM lié, NIP de kiosque défini ou non (jamais le NIP), poinçon en cours.",
    schema: { type: "object", properties: { inclureInactifs: S.bool("Inclure les inactifs") } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const rows = await db.resource.findMany({
        where: { type: "EMPLOYE", ...(booleen(a.inclureInactifs) ? {} : { actif: true }) },
        orderBy: { nom: "asc" },
        take: 50,
        select: {
          id: true, nom: true, actif: true, coutHoraire: true, pinHash: true, user: { select: { id: true, name: true } },
          timeClockEntries: { where: { clockOut: null }, take: 1, select: { id: true, clockIn: true, project: { select: { name: true } } } },
        },
      });
      return rows.map(({ pinHash, timeClockEntries, ...r }) => ({
        ...r,
        coutHoraire: r.coutHoraire == null ? null : Number(r.coutHoraire),
        nipDefini: !!pinHash,
        poinconEnCours: timeClockEntries[0] ?? null,
      }));
    },
  },
];
