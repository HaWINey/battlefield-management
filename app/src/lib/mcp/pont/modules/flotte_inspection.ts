/**
 * Module Camions et santé-sécurité, étape b — vérification hebdomadaire (2026-12-11). Aucun outil ne renvoie emplacementTraceur.
 * Sources : app/(app)/m/camion/verification-actions.ts (flotte.inspection.etat / .enregistrer) et
 * app/(app)/equipe/vehicules/reglages/actions.ts (flotte.reglages.inspection). Noms d'action() à deux points → entrées
 * renommées « flotte.x_y » (format du catalogue) ; action() garde son nom pour le contrôle de fonction et le journal.
 * Lectures par prismaOrg (lib/flotte/rappel-inspection.ts).
 */
import { enregistrerVerificationHebdo, etatVerificationHebdo } from "@/app/(app)/m/camion/verification-actions";
import { enregistrerReglagesInspection } from "@/app/(app)/equipe/vehicules/reglages/actions";
import { lireEtatSemaine, lireHistoriqueVerifications } from "@/lib/flotte/rappel-inspection";
import { lundiDe } from "@/lib/flotte/dates";
import { getOrgId } from "@/lib/organisation/contexte";
import { lireReglagesFlotte } from "@/lib/flotte/reglages";
import { S, booleen, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";

const BUREAU = ["ADMIN", "OFFICE"] as const;

export const ACTIONS_FLOTTE_INSPECTION: ActionMcp[] = [
  {
    nom: "flotte.inspection_etat",
    module: "flotte",
    categorie: "lecture",
    description:
      "Vérification hebdomadaire d'UN camion : points à vérifier cette semaine (le point mensuel, ex. pneu de secours, seulement la 1re semaine du mois) et vérification déjà faite (par qui, quand, problèmes, odomètre).",
    schema: { type: "object", properties: { vehicleId: S.id("Véhicule") }, required: ["vehicleId"] },
    appeler: (a) => etatVerificationHebdo(str(a.vehicleId)),
  },
  {
    nom: "flotte.inspection_enregistrer",
    module: "flotte",
    categorie: "interne",
    description:
      "Enregistre la vérification hebdomadaire d'un camion pour la semaine en cours. Une réponse par point de flotte.inspection_etat (ok true/false) ; un problème (ok false) EXIGE une note. Met l'odomètre du camion à jour s'il est plus élevé. Un problème crée une tâche HAUTE pour le responsable et l'avertit tout de suite (alerte interne, jamais un client).",
    schema: {
      type: "object",
      properties: {
        vehicleId: S.id("Véhicule"),
        odometre: S.nombre("Odomètre (km)"),
        points: {
          type: "array",
          description: "Réponses : [{ cle, ok, note? }] (cle = celle du point dans flotte.inspection_etat)",
          items: { type: "object", properties: { cle: { type: "string" }, ok: { type: "boolean" }, note: { type: "string" } }, required: ["cle", "ok"] },
        },
        documentIds: S.liste("Photos déjà téléversées (identifiants de Document)"),
      },
      required: ["vehicleId", "points"],
    },
    exemple: { vehicleId: "cm…", odometre: 84250, points: [{ cle: "huile", ok: true }, { cle: "pneus", ok: false, note: "Pneu avant gauche usé" }] },
    appeler: (a) =>
      enregistrerVerificationHebdo({
        vehicleId: str(a.vehicleId),
        odometre: nombre(a.odometre) ?? null,
        points: (Array.isArray(a.points) ? a.points : []).map((p) => {
          const o = (p ?? {}) as Record<string, unknown>;
          return { cle: str(o.cle), ok: booleen(o.ok), note: strOu(o.note) ?? null };
        }),
        documentIds: Array.isArray(a.documentIds) ? a.documentIds.map(str).filter(Boolean) : [],
      }),
  },
  {
    nom: "flotte.inspections_hebdo_etat",
    module: "flotte",
    categorie: "lecture",
    description:
      "Vérifications hebdomadaires de TOUS les camions actifs pour une semaine (défaut : la semaine en cours) : qui a fait sa vérification (par qui, quand, problème signalé) et quels camions ne l'ont pas faite (avec le conducteur habituel).",
    schema: { type: "object", properties: { semaine: S.date("Lundi de la semaine AAAA-MM-JJ (défaut : cette semaine)") } },
    appeler: async (a) => {
      await exigerRole(...BUREAU);
      const semaine = strOu(a.semaine) && /^\d{4}-\d{2}-\d{2}$/.test(str(a.semaine)) ? lundiDe(new Date(`${str(a.semaine)}T12:00:00Z`)) : lundiDe();
      const r = await lireEtatSemaine(semaine);
      return {
        semaine: r.semaine,
        faites: r.camions.filter((c) => c.faite),
        manquantes: r.camions.filter((c) => !c.faite).map(({ vehicleId, camion, conducteur }) => ({ vehicleId, camion, conducteur })),
      };
    },
  },
  {
    nom: "flotte.inspections_historique",
    module: "flotte",
    categorie: "lecture",
    description: "Historique des vérifications hebdomadaires d'un véhicule (fiche bureau) : semaine, date, par qui, odomètre, problèmes et notes, nombre de photos.",
    schema: { type: "object", properties: { vehicleId: S.id("Véhicule"), limite: S.nombre("Nombre de vérifications (défaut 12, max 100)") }, required: ["vehicleId"] },
    appeler: async (a) => {
      await exigerRole(...BUREAU);
      return lireHistoriqueVerifications(str(a.vehicleId), nombre(a.limite) ?? 12);
    },
  },
  {
    nom: "flotte.reglages_inspection",
    module: "flotte",
    categorie: "lecture",
    description: "Réglages de la vérification hebdomadaire : points du gabarit (cle, libelle, mensuel) et jour / heure du texto de rappel au conducteur habituel (1 = lundi, heure de Québec).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("ADMIN");
      const r = await lireReglagesFlotte(await getOrgId());
      return { gabaritInspection: r.gabaritInspection, rappelInspection: r.rappelInspection };
    },
  },
  {
    nom: "flotte.reglages_inspection_modifier",
    module: "flotte",
    categorie: "interne",
    description:
      "Modifie les réglages de la vérification hebdomadaire (ADMIN) : gabaritInspection remplace TOUTE la liste des points (relire flotte.reglages_inspection et fusionner), rappelInspection { jour 1-7, heure 0-23 }. Un champ absent reste inchangé.",
    schema: {
      type: "object",
      properties: {
        gabaritInspection: {
          type: "array",
          description: "Liste COMPLÈTE des points : [{ cle?, libelle, mensuel? }] (garder la cle des points existants)",
          items: { type: "object", properties: { cle: { type: "string" }, libelle: { type: "string" }, mensuel: { type: "boolean" } }, required: ["libelle"] },
        },
        rappelInspection: { type: "object", description: "{ jour: 1 (lundi) à 7 (dimanche), heure: 0 à 23 }", properties: { jour: { type: "number" }, heure: { type: "number" } } },
      },
    },
    exemple: { rappelInspection: { jour: 1, heure: 7 } },
    appeler: (a) => {
      const g = Array.isArray(a.gabaritInspection)
        ? a.gabaritInspection.map((p) => {
            const o = (p ?? {}) as Record<string, unknown>;
            return { cle: strOu(o.cle) ?? null, libelle: str(o.libelle), mensuel: booleen(o.mensuel) };
          })
        : undefined;
      const r = a.rappelInspection && typeof a.rappelInspection === "object" ? (a.rappelInspection as Record<string, unknown>) : null;
      return enregistrerReglagesInspection({
        ...(g ? { gabaritInspection: g } : {}),
        ...(r ? { rappelInspection: { jour: nombre(r.jour) ?? NaN, heure: nombre(r.heure) ?? NaN } } : {}),
      });
    },
  },
];
