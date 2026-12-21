/**
 * Pont MCP — santé des projets (lots 5.1, 5.2, 5.3, 8.2, 9.1, 10.1). Voir modules/leads.ts pour le modèle.
 * Sources : lib/projects/sante.ts, cloture.ts, bilan.ts, charge.ts ; app/(app)/projets/sante-actions.ts.
 * Aucun outil dédié : le plafond de 80 outils dédiés (catalogue.test.ts) est atteint ; tout passe par executer_action_crm.
 * Les montants (coûts, projection, marge) ne sont rendus qu'aux rôles des finances.
 */
import { reglagesSanteProjets } from "@/app/(app)/projets/sante-actions";
import { santesProjets } from "@/lib/projects/sante";
import { listeCloture } from "@/lib/projects/cloture";
import { bilanProjet } from "@/lib/projects/bilan";
import { chargeEquipe } from "@/lib/projects/charge";
import { lireReglagesSante } from "@/lib/projects/sante-taches";
import { prismaOrg } from "@/lib/organisation/db";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { filtreProjetsVisibles, rolesPour } from "@/lib/securite/permissions";
import { S, booleen, exigerRole, nombre, str, type ActionMcp } from "../types";

const FINANCE = ["SUPERADMIN", "ADMIN", "OFFICE"];

export const ACTIONS_SANTE_PROJETS: ActionMcp[] = [
  {
    nom: "sante-projets.lire",
    module: "projets",
    categorie: "lecture",
    description:
      "Santé de chaque projet actif (planifié ou en cours, non archivé) : niveau vert / jaune / rouge et raisons (rouge : fin prévue dépassée, coût prévu dépassé, dépôt en retard de plus de 3 jours, heures pointées au-delà des heures prévues de plus de 15 % ; jaune : achat ou tâche en retard, ça coûte plus vite que ça avance, date à confirmer à moins de 5 jours du début, coût final projeté > coût prévu de plus de 10 %), étape, avancée, et prévision de fin d'après le rythme réel des heures pointées (fin probable, écart en jours ouvrables avec la fin prévue). Rôles des finances : aussi coût réel, coût réel comparé (coutReelCompare : avec un budget interne partiel, seulement les postes budgétés, à postes égaux avec le coût prévu ; c'est lui qui décide de « coût prévu dépassé »), coût prévu, projection et marge projetée. Une avancée estimée d'après les dates (aucune tâche avancée) ne sert ni à la projection ni à la prévision de fin. Réglage du résumé du lundi inclus.",
    schema: { type: "object", properties: { niveau: S.choix(["vert", "jaune", "rouge"], "Ne montrer que ce niveau") } },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const { db } = await prismaOrg();
      const visibles = await db.project.findMany({ where: { ...filtreProjetsVisibles(user), archivedAt: null, status: { in: ["PLANIFIE", "EN_COURS"] } }, select: { id: true }, take: 60 });
      const sante = await santesProjets(visibles.map((p) => p.id));
      const finance = FINANCE.includes(user.role);
      const niveau = str(a.niveau);
      const projets = [...sante.values()].filter((s) => !niveau || s.niveau === niveau).map((s) => ({
        id: s.projectId, nom: s.nom, statut: s.status, niveau: s.niveau, raisons: s.raisons, etape: s.etapeLibelle, avancee: s.avancee,
        previsionFin: s.prevision,
        heures: s.couts ? { pointees: s.couts.heures, prevues: s.couts.heuresPrevues } : null,
        ...(finance && s.couts ? { couts: { coutReel: s.couts.coutReel, coutReelCompare: s.couts.coutReelCompare, coutPrevu: s.couts.coutPrevu, consommePct: s.couts.consommePct, projection: s.couts.projection, margeProjetee: s.couts.margeProjetee } } : {}),
      }));
      return { projets, reglages: await lireReglagesSante() };
    },
  },
  {
    nom: "sante-projets.cloture",
    module: "projets",
    categorie: "lecture",
    description:
      "Liste de clôture d'un projet, chaque étape cochée d'après les données : tâches de l'échéancier terminées, déficiences corrigées, photos « après », facture finale, paiement reçu, demande d'avis, quantités réalisées notées (calibration des soumissions). Pour terminer le projet ensuite : projets.changerStatut (TERMINE).",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const id = str(a.projectId);
      await exigerProjetVisible(user, id);
      return (await listeCloture(id)) ?? { ok: false, error: "Projet introuvable." };
    },
  },
  {
    nom: "sante-projets.bilan",
    module: "projets",
    categorie: "lecture",
    description:
      "Bilan de fin d'un projet : prévu de la soumission, budget interne et réel par poste, heures vendues / réelles, durée prévue / réelle (jours travaillés), marge prévue / réelle, et 3 à 5 constats écrits par des règles (ex. « Main-d'œuvre : +32 % d'heures (31 h pour 23 h vendues). »). Rôles des finances.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("factures", "lire"));
      const id = str(a.projectId);
      await exigerProjetVisible(user, id);
      return (await bilanProjet(id)) ?? { ok: false, error: "Projet introuvable." };
    },
  },
  {
    nom: "sante-projets.charge",
    module: "projets",
    categorie: "lecture",
    description:
      "Charge de l'équipe pour les prochains jours (14 par défaut, 31 au plus) : par personne (employés et sous-traitants), les chantiers de chaque jour, les CONFLITS (une personne sur 2 chantiers le même jour), les jours ouvrables libres de chaque employé et les jours ouvrables où personne n'a de chantier.",
    schema: { type: "object", properties: { jours: S.nombre("Nombre de jours (défaut 14)"), compact: S.bool("true = seulement les conflits et les jours vides") } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const c = await chargeEquipe({ nbJours: nombre(a.jours) ?? 14 });
      if (booleen(a.compact)) return { conflits: c.conflits, joursVides: c.joursVides };
      return {
        ...c,
        personnes: c.personnes.map((p) => ({ nom: p.nom, type: p.type, conflits: p.conflits, joursLibres: p.joursLibres, jours: p.cases.filter((x) => x.chantiers.length).map((x) => ({ jour: x.jour, chantiers: x.chantiers.map((y) => y.projet), conflit: x.conflit })) })),
      };
    },
  },
  {
    nom: "sante-projets.reglages",
    module: "projets",
    categorie: "interne",
    description: "Réglage de la santé des projets : résumé hebdomadaire des chantiers par texto à l'admin le lundi matin (resumeHebdo, actif par défaut). Sans argument : lit le réglage.",
    schema: { type: "object", properties: { resumeHebdo: S.bool("true = envoyer le résumé du lundi ; false = le couper") } },
    appeler: async (a) => reglagesSanteProjets(typeof a.resumeHebdo === "boolean" || a.resumeHebdo === "true" || a.resumeHebdo === "false" ? { resumeHebdo: booleen(a.resumeHebdo) } : {}),
  },
];
