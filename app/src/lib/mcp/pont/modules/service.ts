/**
 * Pont MCP — après-vente (2026-12-02) : demandes de service (app/(app)/service/actions.ts), garanties qui expirent,
 * historique des étapes des leads et entonnoir. Voir modules/leads.ts pour le modèle.
 *  - on appelle l'action EXPORTÉE (rôles, rafraîchissement = ceux de la page Service) ;
 *  - rien n'est envoyé au client par ces entrées (visite planifiée = tâche interne) : catégorie « interne » ;
 *  - lectures par lib/service et lib/leads/historique-etapes (prismaOrg : entreprise du jeton seulement).
 */
import type { DemandeServiceStatut } from "@prisma/client";
import { serviceCreer, serviceModifier } from "@/app/(app)/service/actions";
import { LIBELLE_GARANTIE, LIBELLE_STATUT_SERVICE, SOURCES_SERVICE, STATUTS_SERVICE, listerDemandes, lireDemande } from "@/lib/service/service";
import { garantiesQuiExpirent } from "@/lib/service/rappels";
import { entonnoirLeads, historiqueEtapes } from "@/lib/leads/historique-etapes";
import { S, booleen, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";

const ROLES = ["ADMIN", "OFFICE"] as const;
const jour = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export const ACTIONS_SERVICE: ActionMcp[] = [
  // ── Lectures ────────────────────────────────────────────────────────────────
  {
    nom: "service.lister",
    module: "service",
    categorie: "lecture",
    outil: "service_demandes",
    description:
      "Service après-vente (page /service) : demandes de service des clients (numéro SAV-, client, projet, statut NOUVELLE / PLANIFIEE / RESOLUE / REFUSEE, garantie détectée SOUS_GARANTIE / HORS_GARANTIE / A_EVALUER, visite planifiée) et garanties qui expirent dans les 60 prochains jours (pour savoir si un appel sera couvert ; aucune relance automatique). Par défaut : demandes ouvertes seulement ; toutes: true = aussi les fermées. Filtre possible par clientId ou projectId.",
    schema: { type: "object", properties: { toutes: S.bool("true = inclure les demandes résolues et refusées"), clientId: S.id("Client"), projectId: S.id("Projet") } },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      const [demandes, expirent] = await Promise.all([
        listerDemandes({ ouvertes: !booleen(a.toutes), clientId: strOu(a.clientId) ?? null, projectId: strOu(a.projectId) ?? null }),
        garantiesQuiExpirent(60),
      ]);
      return {
        demandes: demandes.map((d) => ({
          id: d.id, numero: d.numero, titre: d.titre, statut: d.statut, statutLibelle: LIBELLE_STATUT_SERVICE[d.statut],
          garantie: d.garantie, garantieLibelle: LIBELLE_GARANTIE[d.garantie] ?? d.garantie, garantieLigne: d.garantieLigne, garantieExpireLe: jour(d.garantieExpireLe),
          couverte: d.couverte, visiteLe: d.visiteLe?.toISOString() ?? null, source: d.source, recueLe: d.createdAt.toISOString(),
          client: { id: d.client.id, nom: d.client.name, telephone: d.client.phone }, projet: d.project ? { id: d.project.id, nom: d.project.name } : null, soumission: d.quote?.numero ?? null,
        })),
        garantiesQuiExpirent: expirent,
      };
    },
  },
  {
    nom: "service.lire",
    module: "service",
    categorie: "lecture",
    outil: "service_demande_lire",
    description: "Une demande de service au complet (page /service/[id]) : description, statut, visite, couverture décidée, résolution, endroit touché par le client dans sa 3D et photos jointes (source PAGE_SUIVI ; fiche « installé » du poste : configurateur.installeLire), garantie AUJOURD'HUI (explication, lignes du contrat signé, visites incluses déjà utilisées), coordonnées du client et adresse du projet.",
    schema: { type: "object", properties: { id: S.id("Demande de service") }, required: ["id"] },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      const d = await lireDemande(str(a.id));
      if (!d) return { ok: false, error: "Demande introuvable." };
      const g = d.garantieActuelle;
      return {
        id: d.id, numero: d.numero, titre: d.titre, description: d.description, source: d.source, statut: d.statut, statutLibelle: LIBELLE_STATUT_SERVICE[d.statut],
        garantieALaCreation: d.garantie, garantieAujourdhui: { verdict: g.verdict, explication: g.explication, ligne: g.ligne, expireLe: g.expireLe, visitesIncluses: g.visitesMax, lignes: g.lignes },
        visitesDejaCouvertes: d.visitesDejaCouvertes, couverte: d.couverte, visiteLe: d.visiteLe?.toISOString() ?? null, resolution: d.resolution, resolueLe: d.resolueLe?.toISOString() ?? null,
        client: d.client, projet: d.project, soumission: d.quote, creeParNom: d.creeParNom, recueLe: d.createdAt.toISOString(),
        // J2 : endroit touché par le client dans sa 3D (page de suivi) et photos jointes (documents du projet)
        endroitTouche: d.element ?? null, photoIds: d.photoIds ?? [],
      };
    },
  },
  // ── Écritures (internes : rien ne part chez le client) ─────────────────────
  {
    nom: "service.creer",
    module: "service",
    categorie: "interne",
    outil: "service_demande_creer",
    description: "Crée une demande de service pour un client (appel de service après les travaux). La garantie est vérifiée automatiquement d'après ses contrats signés et figée sur la demande ; la réponse donne le verdict et l'explication. projectId facultatif (sinon déduit du contrat). Rien n'est envoyé au client.",
    schema: {
      type: "object",
      properties: {
        clientId: S.id("Client"),
        projectId: S.id("Projet concerné (facultatif)"),
        titre: S.texte("Le problème en quelques mots"),
        description: S.texte("Détails (facultatif)"),
        source: S.choix(SOURCES_SERVICE, "Reçue par (défaut TELEPHONE)"),
      },
      required: ["clientId", "titre"],
    },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      return serviceCreer({ clientId: str(a.clientId), projectId: strOu(a.projectId) ?? null, titre: str(a.titre), description: strOu(a.description) ?? "", source: strOu(a.source) ?? null });
    },
  },
  {
    nom: "service.modifier",
    module: "service",
    categorie: "interne",
    outil: "service_demande_modifier",
    description: "Suivi d'une demande de service : visiteLe (date-heure de Québec ; crée ou déplace la tâche « Visite de service » et passe la demande à PLANIFIEE ; null = retirer la visite), couverte (OUI = sans frais par la garantie, NON = facturable, A_DECIDER), statut (RESOLUE / REFUSEE ferment la demande et la tâche de visite ; NOUVELLE / PLANIFIEE la rouvrent), resolution (notes), titre, description. Seuls les champs fournis changent. Rien n'est envoyé au client.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Demande de service"),
        statut: S.choix(STATUTS_SERVICE, "Nouveau statut"),
        visiteLe: S.dateHeure("Date et heure de la visite (vide ou null = retirer)"),
        couverte: S.choix(["OUI", "NON", "A_DECIDER"], "Couverte par la garantie ? OUI = sans frais, NON = facturable, A_DECIDER = remettre à décider"),
        resolution: S.texte("Notes de résolution"),
        titre: S.texte("Titre"),
        description: S.texte("Description"),
      },
      required: ["id"],
    },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      const m: Parameters<typeof serviceModifier>[1] = {};
      if (a.statut !== undefined) m.statut = str(a.statut) as DemandeServiceStatut;
      if (a.visiteLe !== undefined) {
        const v = strOu(a.visiteLe);
        // Déjà lue en heure de Québec par le pont (S.dateHeure, executer.ts).
        m.visiteLe = v ?? null;
      }
      if (a.couverte !== undefined && a.couverte !== null) {
        const c = str(a.couverte).toUpperCase();
        m.couverte = c === "OUI" || c === "TRUE" ? true : c === "NON" || c === "FALSE" ? false : null;
      }
      if (a.resolution !== undefined) m.resolution = strOu(a.resolution) ?? null;
      if (a.titre !== undefined) m.titre = str(a.titre);
      if (a.description !== undefined) m.description = str(a.description);
      return serviceModifier(str(a.id), m);
    },
  },
  // ── Leads : historique des étapes et entonnoir ─────────────────────────────
  {
    nom: "leads.historiqueEtapes",
    module: "leads",
    categorie: "lecture",
    outil: "lead_historique_etapes",
    description: "Parcours d'un lead (carte « Parcours » de la fiche) : chaque étape, depuis quand et combien de jours il y est resté. Historique gardé depuis le 2026-12-02 ; une ligne debutHistorique = étape où il était à ce moment.",
    schema: { type: "object", properties: { leadId: S.id("Lead") }, required: ["leadId"] },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      return { passages: await historiqueEtapes(str(a.leadId)) };
    },
  },
  {
    nom: "leads.entonnoir",
    module: "leads",
    categorie: "lecture",
    outil: "leads_entonnoir",
    description: "Entonnoir des leads (page /leads/entonnoir, onglet Étapes de /rendement) reçus dans les N derniers jours (défaut 90), leads VALIDES seulement (même définition que la page Rendement : leads bidon, prospection et leads supprimés de la liste exclus ; `exclus` = combien ont été écartés ; un lead perdu ou fini archivé automatiquement reste compté) : combien se rendent à chaque marche (reçus, contactés, RDV, soumission, gagnés) avec les pourcentages, temps médian et moyen dans chaque étape, raisons de perte, conversion par source.",
    schema: { type: "object", properties: { jours: S.nombre("Période en jours (défaut 90, max 730)") } },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      const jours = Math.min(730, Math.max(1, Math.round(nombre(a.jours) ?? 90)));
      return { jours, ...(await entonnoirLeads(new Date(Date.now() - jours * 86_400_000))) };
    },
  },
];
