/**
 * Pont MCP — module Porte-à-porte (plan 18, docs/plan/18-porte-a-porte.md) : server/pap/terrain.ts, gestion.ts,
 * motivation.ts, reglages.ts. Fonction du forfait porte_a_porte (préfixe « pap » des noms ET page /porte-a-porte).
 *  - on appelle l'action EXPORTÉE (rôles, contrôles du vendeur, journal = ceux de l'interface) ;
 *  - formulaires complets (territoire, permis, objectif, compétition) : on relit la fiche et on fusionne ;
 *  - argent (taux de commission, forcer / approuver / payer une commission), envoi (texto de confirmation du RDV),
 *    suppression et désactivation = APPROBATION de l'admin (catégories) ; un réglage qui mêle les deux est coupé en deux entrées ;
 *  - villes (ReglementMunicipal, table de la PLATEFORME) : réservées à l'opératrice (l'action le vérifie aussi).
 * Lectures déjà offertes par les outils MCP pap_stats / pap_territoires / pap_revisites / pap_commissions
 * (lib/mcp/outils-pap.ts) : pas reprises ici.
 * Exclus (exclusions.ts) : commencer / terminer MON quart (poinçon mobile de l'utilisateur lui-même, GPS).
 */
import { creerLeadPorteAction, creneauxRdvAction, deplacerPorteAction, ficheLeadAction, reserverRdvAction, resumeQuartAction } from "@/server/pap/terrain";
import {
  approuverCommissionAction,
  assignerTerritoireAction,
  desactiverTerritoireAction,
  desactiverVendeurAction,
  enregistrerPermisAction,
  enregistrerTerritoireAction,
  forcerCommissionAction,
  modifierProfilVendeurAction,
  modifierStatutAction,
  payerCommissionAction,
  supprimerPermisAction,
} from "@/server/pap/gestion";
import { enregistrerCompetitionAction, enregistrerObjectifAction, supprimerCompetitionAction, supprimerObjectifAction } from "@/server/pap/motivation";
import { ajouterVillePap, bloquerVillePap, confirmerVillePap, enregistrerReglagesPap, enregistrerTauxVendeur, modifierVillePap } from "@/server/pap/reglages";
import { prismaOrg } from "@/lib/organisation/db";
import { listerTerritoires } from "@/lib/pap/territoires";
import { listerVendeurs } from "@/lib/pap/vendeurs";
import { lireReglagesPap, CLES_DUREE_PURGE } from "@/lib/pap/reglages";
import { listerVilles } from "@/lib/pap/villes";
import { statutsDe } from "@/lib/pap/statuts";
import { equipePap, maJournee } from "@/lib/pap/equipe";
import { fichePorte } from "@/lib/pap/portes";
import { soumissionsSansCommission, tableauMotivation, tableauTv } from "@/lib/pap/motivation-donnees";
import { MESURES, PERIODES } from "@/lib/pap/motivation";
import { S, booleen, liste, nombre, str, strOu, exigerRole, type ActionMcp } from "../types";

const GESTION = ["SUPERADMIN", "ADMIN", "OFFICE"] as const;
const jour = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const nulOu = <T>(v: unknown, f: (x: unknown) => T): T | null | undefined => (v === undefined ? undefined : v === null || v === "" ? null : f(v));

const POLYGONE = {
  type: "object",
  description: "Polygone GeoJSON { type: \"Polygon\", coordinates: [[[lng, lat], …]] } (anneau fermé, longitude d'abord)",
};

export const ACTIONS_PAP: ActionMcp[] = [
  // ── Appli terrain (lecture) ─────────────────────────────────────────────────
  {
    nom: "pap.ficheLead",
    module: "pap",
    categorie: "lecture",
    description: "Fiche d'un lead du porte-à-porte telle que l'appli terrain la montre (titre, étape, téléphone, adresse, type de travaux, RDV), sans aucun montant. La consultation est inscrite au journal d'accès.",
    schema: { type: "object", properties: { leadId: S.id("Lead") }, required: ["leadId"] },
    appeler: (a) => ficheLeadAction(str(a.leadId)),
  },
  {
    nom: "pap.creneauxRdv",
    module: "pap",
    categorie: "lecture",
    description: "Créneaux d'estimation libres pour un lead du porte-à-porte (estimateurs réglés dans Réglages → Porte-à-porte, jamais le jour même, fin max 20 h). Ne réserve rien : pap.reserverRdv.",
    schema: { type: "object", properties: { leadId: S.id("Lead"), nombre: S.nombre("Nombre de créneaux (défaut 6, max 20)"), aPartirDe: S.date("Première date acceptable") }, required: ["leadId"] },
    appeler: (a) => creneauxRdvAction(str(a.leadId), { nombre: nombre(a.nombre), aPartirDe: strOu(a.aPartirDe) ?? null }),
  },
  {
    nom: "pap.resumeQuart",
    module: "pap",
    categorie: "lecture",
    description: "Résumé d'un quart de porte-à-porte (durée, portes, cognages par type, leads).",
    schema: { type: "object", properties: { quartId: S.id("Quart") }, required: ["quartId"] },
    appeler: (a) => resumeQuartAction(str(a.quartId)),
  },
  {
    nom: "pap.journeeVendeur",
    module: "pap",
    categorie: "lecture",
    description: "La journée d'un vendeur comme sur son appli /terrain : quart en cours, territoires, portes à revisiter aujourd'hui, permis, alertes (villes fermées, permis échus). Portes résumées (nombre), pas la carte entière.",
    schema: { type: "object", properties: { vendeurId: S.id("Vendeur (utilisateur VENDEUR_PAP)") }, required: ["vendeurId"] },
    appeler: async (a) => {
      await exigerRole(...GESTION);
      const { orgId } = await prismaOrg();
      const j = await maJournee(orgId, { id: str(a.vendeurId) });
      return {
        genereLe: j.genereLe,
        vendeur: j.vendeur,
        quart: j.quart,
        territoires: j.territoires.map((t) => ({ id: t.id, nom: t.nom, actif: t.actif, debut: t.debut, fin: t.fin, portes: t.nbPortes, cognees: t.nbCognees })),
        portes: j.portes.length,
        revisitesAujourdhui: j.revisites.length,
        permis: j.permis,
        villes: j.villes,
        alertes: j.alertes,
      };
    },
  },
  {
    nom: "pap.fichePorte",
    module: "pap",
    categorie: "lecture",
    description: "Fiche d'une porte (id de porte ou « ref:<id RQA> ») : adresse, statut, historique des cognages, données du rôle d'évaluation, permis à proximité, garde (ville ouverte, heures, permis), lead relié.",
    schema: { type: "object", properties: { porte: S.id("Id de la porte ou « ref:<id RQA> »") }, required: ["porte"] },
    appeler: async (a) => {
      const u = await exigerRole(...GESTION);
      const { orgId } = await prismaOrg();
      return (await fichePorte(orgId, { userId: u.id, vendeur: false }, str(a.porte))) ?? { ok: false, error: "Porte introuvable." };
    },
  },
  // ── Appli terrain (écriture) ────────────────────────────────────────────────
  {
    nom: "pap.deplacerPorte",
    module: "pap",
    categorie: "interne",
    description: "Corrige la position d'une porte mal placée sur la carte (au plus 150 m de sa position actuelle ; marquée « position corrigée »). Pour une adresse manquante, cogner une nouvelle porte à la place.",
    schema: { type: "object", properties: { porteId: S.id("Porte"), lat: S.nombre("Latitude"), lng: S.nombre("Longitude") }, required: ["porteId", "lat", "lng"] },
    appeler: (a) => deplacerPorteAction(str(a.porteId), Number(a.lat), Number(a.lng)),
  },
  {
    nom: "pap.creerLeadPorte",
    module: "pap",
    categorie: "interne",
    description:
      "Fiche lead rapide prise à une porte (comme l'appli terrain) : doublons cherchés (téléphone, courriel, adresse) et rattachés, porte marquée, lead attribué à l'acteur comme vendeur. consentementLe = heure RÉELLE où l'avis de la Loi 25 a été lu au client et accepté (obligatoire, jamais inventé). N'envoie aucun texto.",
    schema: {
      type: "object",
      properties: {
        porteId: S.id("Porte"),
        nom: S.texte("Nom du client"),
        prenom: S.texte("Prénom"),
        telephone: S.texte("Téléphone"),
        courriel: S.texte("Courriel"),
        categorieCode: S.texte("Code du type de travaux (défaut TERRASSEMENT ; voir leads.categories)"),
        qualification: {
          type: "object",
          description: "Qualification : { proprietaire?: booléen, projet?, echeance?, budget? (fourchette, jamais envoyée au client), photoDocumentIds?: [ids] }",
          properties: { proprietaire: { type: "boolean" }, projet: { type: "string" }, echeance: { type: "string" }, budget: { type: "string" }, photoDocumentIds: { type: "array", items: { type: "string" } } },
        },
        note: S.texte("Note"),
        consentementLe: S.dateHeure("Heure ISO où l'avis de la Loi 25 a été lu et accepté"),
      },
      required: ["porteId", "nom", "consentementLe"],
    },
    appeler: (a) => {
      const q = a.qualification && typeof a.qualification === "object" ? (a.qualification as Record<string, unknown>) : null;
      return creerLeadPorteAction({
        porteId: str(a.porteId),
        nom: str(a.nom),
        prenom: strOu(a.prenom) ?? null,
        telephone: strOu(a.telephone) ?? null,
        courriel: strOu(a.courriel) ?? null,
        categorieCode: strOu(a.categorieCode) ?? null,
        qualification: q
          ? {
              proprietaire: q.proprietaire === undefined || q.proprietaire === null ? null : booleen(q.proprietaire),
              projet: strOu(q.projet) ?? null,
              echeance: strOu(q.echeance) ?? null,
              budget: strOu(q.budget) ?? null,
              photoDocumentIds: q.photoDocumentIds === undefined ? null : liste(q.photoDocumentIds),
            }
          : null,
        note: strOu(a.note) ?? null,
        consentementLe: str(a.consentementLe),
      });
    },
  },
  {
    nom: "pap.reserverRdv",
    module: "pap",
    categorie: "sortant",
    description:
      "Réserve le RDV d'estimation d'un lead du porte-à-porte sur un créneau de pap.creneauxRdv (revérifié), crée l'événement d'agenda et les rappels, passe le lead à RDV booké, et ENVOIE le texto de confirmation au client (reporté hors des heures permises).",
    schema: {
      type: "object",
      properties: {
        leadId: S.id("Lead"),
        debut: S.dateHeure("Début ISO, tel que proposé par pap.creneauxRdv"),
        estimateurId: S.id("Estimateur du créneau (pap.creneauxRdv)"),
        dureeMin: S.nombre("Durée en minutes (défaut 60)"),
        porteId: S.id("Porte où le RDV a été pris (statut RDV)"),
      },
      required: ["leadId", "debut", "estimateurId"],
    },
    appeler: (a) => reserverRdvAction({ leadId: str(a.leadId), debut: str(a.debut), estimateurId: str(a.estimateurId), dureeMin: nombre(a.dureeMin), porteId: strOu(a.porteId) ?? null }),
  },
  // ── Gestion : lecture ───────────────────────────────────────────────────────
  {
    nom: "pap.equipe",
    module: "pap",
    categorie: "lecture",
    description: "Équipe sur le terrain en ce moment : vendeurs en quart, dernière position, chiffres du jour, alertes (immobile, hors secteur) et activité récente.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...GESTION);
      return equipePap((await prismaOrg()).orgId);
    },
  },
  {
    nom: "pap.vendeurs",
    module: "pap",
    categorie: "lecture",
    description: "Vendeurs du porte-à-porte : actif, identifiant public de la carte /v/<slug>, taux propre (FRACTION, null = taux de l'entreprise) et permis de sollicitation.",
    schema: { type: "object", properties: { actifsSeulement: S.bool("Seulement les vendeurs actifs") } },
    appeler: async (a) => {
      await exigerRole(...GESTION);
      return { vendeurs: await listerVendeurs((await prismaOrg()).orgId, { actifsSeulement: booleen(a.actifsSeulement) }) };
    },
  },
  {
    nom: "pap.statuts",
    module: "pap",
    categorie: "lecture",
    description: "Statuts de porte (code, libellé, type, couleur, pictogramme, ordre, gros bouton, actif, automatique, blocage en jours).",
    schema: { type: "object", properties: { actifsSeulement: S.bool("Seulement les statuts actifs") } },
    appeler: async (a) => {
      await exigerRole(...GESTION);
      return { statuts: await statutsDe((await prismaOrg()).orgId, booleen(a.actifsSeulement)) };
    },
  },
  {
    nom: "pap.classements",
    module: "pap",
    categorie: "lecture",
    description: "Page Classements : classements du jour, de la semaine et du mois (portes, contacts, RDV, ventes), objectifs avec progression, compétitions, badges et victoires récentes.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...GESTION);
      return tableauMotivation((await prismaOrg()).orgId);
    },
  },
  {
    nom: "pap.tableauTv",
    module: "pap",
    categorie: "lecture",
    description: "Mode télé du porte-à-porte : classements du jour et de la semaine, compétitions en cours, victoires.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...GESTION);
      return tableauTv((await prismaOrg()).orgId);
    },
  },
  {
    nom: "pap.soumissionsSansCommission",
    module: "pap",
    categorie: "lecture",
    description: "Soumissions signées de leads du porte-à-porte SANS commission (lead ou soumission antérieure pour l'adresse) : candidates à pap.forcerCommission. Liste des commissions : outil pap_commissions.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...GESTION);
      return { soumissions: await soumissionsSansCommission((await prismaOrg()).orgId) };
    },
  },
  {
    nom: "pap.reglages",
    module: "pap",
    categorie: "lecture",
    description: "Réglages du porte-à-porte : taux par défaut (en %), estimateurs des RDV, aide-mémoire, durées de conservation (Loi 25), et règles des villes (état, jours, heures, permis).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("ADMIN");
      const [r, villes] = await Promise.all([lireReglagesPap((await prismaOrg()).orgId), listerVilles()]);
      return { tauxPourcent: Math.round(r.taux * 1_000_000) / 10_000, estimateurs: r.estimateurs, aideMemoire: r.aideMemoire, purge: r.purge, villes };
    },
  },
  // ── Gestion : territoires ───────────────────────────────────────────────────
  {
    nom: "pap.enregistrerTerritoire",
    module: "pap",
    categorie: "interne",
    description:
      "Crée (sans id) ou modifie un territoire : seuls les champs fournis changent (les autres sont relus). Les portes résidentielles du polygone sont recensées. Pour désactiver : pap.desactiverTerritoire.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Territoire à modifier (absent = nouveau)"),
        nom: S.texte("Nom"),
        couleur: S.texte("Couleur #rrggbb"),
        polygone: POLYGONE,
        debut: S.date("Début (optionnel)"),
        fin: S.date("Fin (optionnel)"),
        actif: S.bool("true = réactiver un territoire désactivé"),
      },
    },
    appeler: async (a) => {
      if (a.actif === false || a.actif === "false") return { ok: false, error: "Pour désactiver un territoire : pap.desactiverTerritoire." };
      const id = strOu(a.id) ?? null;
      let base: Record<string, unknown> = {};
      if (id) {
        const t = (await listerTerritoires((await prismaOrg()).orgId, { inclureInactifs: true })).find((x) => x.id === id);
        if (!t) return { ok: false, error: "Territoire introuvable." };
        base = { nom: t.nom, couleur: t.couleur, polygone: t.polygone, debut: t.debut, fin: t.fin, actif: t.actif };
      }
      const v = { ...base };
      for (const k of ["nom", "couleur", "polygone", "debut", "fin"]) if (a[k] !== undefined) v[k] = a[k];
      if (a.actif !== undefined) v.actif = booleen(a.actif);
      return enregistrerTerritoireAction(id, {
        nom: str(v.nom),
        couleur: strOu(v.couleur) ?? null,
        polygone: v.polygone as never,
        debut: strOu(v.debut) ?? null,
        fin: strOu(v.fin) ?? null,
        ...(v.actif !== undefined ? { actif: v.actif === true } : {}),
      });
    },
  },
  {
    nom: "pap.desactiverTerritoire",
    module: "pap",
    categorie: "suppression",
    description: "Désactive un territoire : ses vendeurs ne le voient plus sur le terrain.",
    schema: { type: "object", properties: { id: S.id("Territoire") }, required: ["id"] },
    appeler: (a) => desactiverTerritoireAction(str(a.id)),
  },
  {
    nom: "pap.assignerTerritoire",
    module: "pap",
    categorie: "interne",
    description: "Assigne des vendeurs à un territoire : la liste REMPLACE les vendeurs actuels (liste vide = plus personne).",
    schema: { type: "object", properties: { territoireId: S.id("Territoire"), vendeurIds: S.liste("Vendeurs (utilisateurs VENDEUR_PAP)") }, required: ["territoireId"] },
    appeler: (a) => assignerTerritoireAction(str(a.territoireId), liste(a.vendeurIds)),
  },
  // ── Gestion : vendeurs ──────────────────────────────────────────────────────
  {
    nom: "pap.modifierProfilVendeur",
    module: "pap",
    categorie: "interne",
    description: "Profil public d'un vendeur (carte d'affaires /v/<slug>) : seuls les champs fournis changent. Le taux de commission se règle par pap.tauxVendeur.",
    schema: {
      type: "object",
      properties: {
        vendeurId: S.id("Vendeur"),
        slug: S.texte("Identifiant public (minuscules, chiffres, tirets ; 3 à 40)"),
        presentation: S.texte("Présentation (vide = aucune)"),
        telephone: S.texte("Téléphone affiché (vide = aucun)"),
        photoDocumentId: S.id("Document de la photo (vide = aucune)"),
      },
      required: ["vendeurId"],
    },
    appeler: (a) =>
      modifierProfilVendeurAction(str(a.vendeurId), {
        ...(a.slug !== undefined ? { slug: str(a.slug) } : {}),
        ...(a.presentation !== undefined ? { presentation: nulOu(a.presentation, str) ?? null } : {}),
        ...(a.telephone !== undefined ? { telephone: nulOu(a.telephone, str) ?? null } : {}),
        ...(a.photoDocumentId !== undefined ? { photoDocumentId: nulOu(a.photoDocumentId, str) ?? null } : {}),
      }),
  },
  {
    nom: "pap.enregistrerPermis",
    module: "pap",
    categorie: "interne",
    description: "Crée (sans id) ou modifie un permis de sollicitation d'un vendeur pour une ville (code MAMH) : en modification, seuls les champs fournis changent.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Permis à modifier (absent = nouveau)"),
        vendeurId: S.id("Vendeur"),
        codeMunicipalite: S.texte("Code géographique de la ville (5 chiffres)"),
        numero: S.texte("Numéro du permis"),
        debut: S.date("Début"),
        fin: S.date("Fin (obligatoire)"),
        documentId: S.id("Document du permis numérisé"),
      },
    },
    appeler: async (a) => {
      const id = strOu(a.id) ?? null;
      let base: Record<string, unknown> = {};
      if (id) {
        const p = await (await prismaOrg()).db.permisVendeur.findFirst({ where: { id } });
        if (!p) return { ok: false, error: "Permis introuvable." };
        base = { vendeurId: p.vendeurId, codeMunicipalite: p.codeMunicipalite, numero: p.numero, debut: jour(p.debut), fin: jour(p.fin), documentId: p.documentId };
      }
      const v = { ...base };
      for (const k of ["vendeurId", "codeMunicipalite", "numero", "debut", "fin", "documentId"]) if (a[k] !== undefined) v[k] = a[k];
      if (!str(v.vendeurId) || !str(v.codeMunicipalite) || !str(v.fin)) return { ok: false, error: "vendeurId, codeMunicipalite et fin sont obligatoires." };
      return enregistrerPermisAction(
        { vendeurId: str(v.vendeurId), codeMunicipalite: str(v.codeMunicipalite), numero: strOu(v.numero) ?? null, debut: strOu(v.debut) ?? null, fin: str(v.fin), documentId: strOu(v.documentId) ?? null },
        id,
      );
    },
  },
  {
    nom: "pap.supprimerPermis",
    module: "pap",
    categorie: "suppression",
    description: "Supprime un permis de sollicitation d'un vendeur.",
    schema: { type: "object", properties: { id: S.id("Permis") }, required: ["id"] },
    appeler: (a) => supprimerPermisAction(str(a.id)),
  },
  {
    nom: "pap.desactiverVendeur",
    module: "pap",
    categorie: "suppression",
    description: "Départ d'un vendeur (ADMIN) : compte désactivé, session coupée, ses territoires et ses leads passent au remplaçant (s'il est donné).",
    schema: { type: "object", properties: { vendeurId: S.id("Vendeur qui part"), remplacantId: S.id("Vendeur remplaçant (optionnel)") }, required: ["vendeurId"] },
    appeler: (a) => desactiverVendeurAction(str(a.vendeurId), strOu(a.remplacantId) ?? null),
  },
  // ── Argent : taux et commissions ────────────────────────────────────────────
  {
    nom: "pap.tauxVendeur",
    module: "pap",
    categorie: "argent",
    description: "Taux de commission propre d'un vendeur, EN POURCENT (5 = 5 %) ; null = taux de l'entreprise.",
    schema: { type: "object", properties: { vendeurId: S.id("Vendeur"), tauxPourcent: { type: ["number", "null"], description: "Taux en % (0 à 100), null = taux de l'entreprise" } }, required: ["vendeurId"] },
    appeler: (a) => enregistrerTauxVendeur(str(a.vendeurId), a.tauxPourcent === null || a.tauxPourcent === undefined || a.tauxPourcent === "" ? null : (nombre(a.tauxPourcent) ?? NaN)),
  },
  {
    nom: "pap.tauxParDefaut",
    module: "pap",
    categorie: "argent",
    description: "Taux de commission par défaut de l'entreprise, EN POURCENT (5 = 5 %).",
    schema: { type: "object", properties: { tauxPourcent: S.nombre("Taux en % (0 à 100)") }, required: ["tauxPourcent"] },
    appeler: (a) => enregistrerReglagesPap({ tauxPourcent: nombre(a.tauxPourcent) ?? NaN }),
  },
  {
    nom: "pap.forcerCommission",
    module: "pap",
    categorie: "argent",
    description: "Calcule la commission d'une soumission signée MALGRÉ un lead ou une soumission antérieure pour l'adresse (décision de l'admin). Candidates : pap.soumissionsSansCommission.",
    schema: { type: "object", properties: { quoteId: S.id("Soumission") }, required: ["quoteId"] },
    appeler: (a) => forcerCommissionAction(str(a.quoteId)),
  },
  {
    nom: "pap.approuverCommission",
    module: "pap",
    categorie: "argent",
    description: "Approuve une commission DUE (contrat payé au complet).",
    schema: { type: "object", properties: { id: S.id("Commission") }, required: ["id"] },
    appeler: (a) => approuverCommissionAction(str(a.id)),
  },
  {
    nom: "pap.payerCommission",
    module: "pap",
    categorie: "argent",
    description: "Marque une commission due ou approuvée comme PAYÉE, avec la période de paie si donnée.",
    schema: { type: "object", properties: { id: S.id("Commission"), periodeDebut: S.date("Début de la paie"), periodeFin: S.date("Fin de la paie") }, required: ["id"] },
    appeler: (a) => payerCommissionAction(str(a.id), strOu(a.periodeDebut) && strOu(a.periodeFin) ? { debut: str(a.periodeDebut), fin: str(a.periodeFin) } : null),
  },
  // ── Statuts de porte ────────────────────────────────────────────────────────
  {
    nom: "pap.modifierStatut",
    module: "pap",
    categorie: "interne",
    description: "Règle un statut de porte (ADMIN) : seuls les champs fournis changent ; trois gros boutons au plus ; blocageJours -1 = sans fin, null = aucun. actif: true réactive. Pour désactiver : pap.desactiverStatut.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Statut (pap.statuts)"),
        libelle: S.texte("Libellé"),
        couleur: S.texte("Couleur #rrggbb"),
        icone: S.texte("Pictogramme (vide = aucun)"),
        ordre: S.nombre("Ordre"),
        grosBouton: S.bool("Gros bouton de l'appli"),
        blocageJours: { type: ["number", "null"], description: "Jours de blocage après ce statut (-1 = sans fin, null = aucun)" },
        actif: S.bool("true = réactiver"),
      },
      required: ["id"],
    },
    appeler: (a) => {
      if (a.actif === false || a.actif === "false") return Promise.resolve({ ok: false, error: "Pour désactiver un statut : pap.desactiverStatut." });
      return modifierStatutAction(str(a.id), {
        ...(a.libelle !== undefined ? { libelle: str(a.libelle) } : {}),
        ...(a.couleur !== undefined ? { couleur: str(a.couleur) } : {}),
        ...(a.icone !== undefined ? { icone: nulOu(a.icone, str) ?? null } : {}),
        ...(a.ordre !== undefined ? { ordre: nombre(a.ordre) ?? 0 } : {}),
        ...(a.grosBouton !== undefined ? { grosBouton: booleen(a.grosBouton) } : {}),
        ...(a.blocageJours !== undefined ? { blocageJours: nulOu(a.blocageJours, (x) => nombre(x) ?? NaN) ?? null } : {}),
        ...(a.actif !== undefined ? { actif: true } : {}),
      });
    },
  },
  {
    nom: "pap.desactiverStatut",
    module: "pap",
    categorie: "suppression",
    description: "Désactive un statut de porte (ADMIN) : il disparaît de l'appli terrain (jamais supprimé, l'historique le garde).",
    schema: { type: "object", properties: { id: S.id("Statut") }, required: ["id"] },
    appeler: (a) => modifierStatutAction(str(a.id), { actif: false }),
  },
  // ── Motivation ──────────────────────────────────────────────────────────────
  {
    nom: "pap.enregistrerObjectif",
    module: "pap",
    categorie: "interne",
    description: `Crée (sans id) ou modifie un objectif (ADMIN) : en modification, seuls les champs fournis changent. vendeurId vide = objectif de l'équipe. Mesures : ${MESURES.join(", ")} ; périodes : ${PERIODES.join(", ")}.`,
    schema: {
      type: "object",
      properties: {
        id: S.id("Objectif à modifier (absent = nouveau)"),
        vendeurId: S.id("Vendeur (vide = équipe)"),
        mesure: S.choix(MESURES, "Mesure"),
        periode: S.choix(PERIODES, "Période"),
        cible: S.nombre("Cible (entier)"),
        actif: S.bool("Actif"),
      },
    },
    appeler: async (a) => {
      const id = strOu(a.id) ?? null;
      let base: Record<string, unknown> = {};
      if (id) {
        const o = await (await prismaOrg()).db.objectifPap.findFirst({ where: { id } });
        if (!o) return { ok: false, error: "Objectif introuvable." };
        base = { vendeurId: o.vendeurId, mesure: o.mesure, periode: o.periode, cible: o.cible, actif: o.actif };
      }
      const v = { ...base };
      for (const k of ["vendeurId", "mesure", "periode", "cible", "actif"]) if (a[k] !== undefined) v[k] = a[k];
      return enregistrerObjectifAction(id, {
        vendeurId: strOu(v.vendeurId) ?? null,
        mesure: str(v.mesure),
        periode: str(v.periode),
        cible: nombre(v.cible) ?? NaN,
        ...(v.actif !== undefined ? { actif: booleen(v.actif) } : {}),
      });
    },
  },
  {
    nom: "pap.supprimerObjectif",
    module: "pap",
    categorie: "suppression",
    description: "Supprime un objectif (ADMIN).",
    schema: { type: "object", properties: { id: S.id("Objectif") }, required: ["id"] },
    appeler: (a) => supprimerObjectifAction(str(a.id)),
  },
  {
    nom: "pap.enregistrerCompetition",
    module: "pap",
    categorie: "interne",
    description: `Crée (sans id) ou modifie une compétition entre vendeurs (ADMIN ; dates AAAA-MM-JJ, fin incluse ; prix = texte, ex. « souper pour deux ») : en modification, seuls les champs fournis changent. Mesures : ${MESURES.join(", ")}.`,
    schema: {
      type: "object",
      properties: {
        id: S.id("Compétition à modifier (absent = nouvelle)"),
        nom: S.texte("Nom"),
        mesure: S.choix(MESURES, "Mesure"),
        debut: S.date("Début"),
        fin: S.date("Fin (incluse)"),
        prix: S.texte("Prix à gagner (texte)"),
        actif: S.bool("Active"),
      },
    },
    appeler: async (a) => {
      const id = strOu(a.id) ?? null;
      let base: Record<string, unknown> = {};
      if (id) {
        const c = await (await prismaOrg()).db.competitionPap.findFirst({ where: { id } });
        if (!c) return { ok: false, error: "Compétition introuvable." };
        base = { nom: c.nom, mesure: c.mesure, debut: jour(c.debut), fin: jour(c.fin), prix: c.prix, actif: c.actif };
      }
      const v = { ...base };
      for (const k of ["nom", "mesure", "debut", "fin", "prix", "actif"]) if (a[k] !== undefined) v[k] = a[k];
      return enregistrerCompetitionAction(id, {
        nom: str(v.nom),
        mesure: str(v.mesure),
        debut: str(v.debut),
        fin: str(v.fin),
        prix: strOu(v.prix) ?? null,
        ...(v.actif !== undefined ? { actif: booleen(v.actif) } : {}),
      });
    },
  },
  {
    nom: "pap.supprimerCompetition",
    module: "pap",
    categorie: "suppression",
    description: "Supprime une compétition (ADMIN).",
    schema: { type: "object", properties: { id: S.id("Compétition") }, required: ["id"] },
    appeler: (a) => supprimerCompetitionAction(str(a.id)),
  },
  // ── Réglages ────────────────────────────────────────────────────────────────
  {
    nom: "pap.enregistrerReglages",
    module: "pap",
    categorie: "interne",
    description: `Réglages du porte-à-porte (ADMIN) : seuls les champs fournis changent. estimateurs = utilisateurs qui reçoivent les RDV (REMPLACE la liste) ; aideMemoire = texte de l'appli ; purge = durées de conservation en jours (${CLES_DUREE_PURGE.join(", ")}). Le taux par défaut : pap.tauxParDefaut.`,
    schema: {
      type: "object",
      properties: {
        estimateurs: S.liste("Utilisateurs estimateurs (REMPLACE la liste)"),
        aideMemoire: S.texte("Aide-mémoire du vendeur"),
        purge: { type: "object", description: "Durées en jours, par clé", properties: Object.fromEntries(CLES_DUREE_PURGE.map((c) => [c, { type: "number" }])) },
      },
    },
    appeler: (a) => {
      const p = a.purge && typeof a.purge === "object" ? (a.purge as Record<string, unknown>) : null;
      const purge: Record<string, number> = {};
      if (p) for (const c of CLES_DUREE_PURGE) if (nombre(p[c]) !== undefined) purge[c] = nombre(p[c])!;
      return enregistrerReglagesPap({
        ...(a.estimateurs !== undefined ? { estimateurs: liste(a.estimateurs) } : {}),
        ...(a.aideMemoire !== undefined ? { aideMemoire: str(a.aideMemoire) } : {}),
        ...(Object.keys(purge).length ? { purge } : {}),
      });
    },
  },
  // ── Villes (table de la plateforme : opératrice seulement) ──────────────────
  {
    nom: "pap.ajouterVille",
    operateurSeulement: true,
    module: "pap",
    categorie: "interne",
    description: "Ajoute une ville aux règles de sollicitation (commune à toute la plateforme), à l'état « à vérifier » (fermée aux vendeurs).",
    schema: { type: "object", properties: { code: S.texte("Code géographique MAMH (5 chiffres)"), ville: S.texte("Nom de la ville") }, required: ["code", "ville"] },
    appeler: (a) => ajouterVillePap(str(a.code), str(a.ville)),
  },
  {
    nom: "pap.modifierVille",
    operateurSeulement: true,
    module: "pap",
    categorie: "interne",
    description: "Modifie les règles de sollicitation d'une ville (seuls les champs fournis changent) ; la ville redevient « à vérifier » (fermée) jusqu'à la confirmation.",
    schema: {
      type: "object",
      properties: {
        code: S.texte("Code géographique"),
        ville: S.texte("Nom"),
        permisRequis: S.bool("Permis de sollicitation requis"),
        dureePermisJours: { type: ["number", "null"], description: "Durée du permis en jours" },
        jours: { type: "array", items: { type: "number" }, description: "Jours permis (0 = dimanche … 6 = samedi)" },
        heureDebut: S.texte("Début HH:MM"),
        heureFin: S.texte("Fin HH:MM"),
        lienRole: S.texte("Lien du rôle d'évaluation (https://)"),
        lienRoleDirect: S.bool("Le lien du rôle mène directement à la fiche"),
        lienReglement: S.texte("Lien du règlement (https://)"),
        notes: S.texte("Notes"),
      },
      required: ["code"],
    },
    appeler: (a) =>
      modifierVillePap(str(a.code), {
        ...(a.ville !== undefined ? { ville: str(a.ville) } : {}),
        ...(a.permisRequis !== undefined ? { permisRequis: booleen(a.permisRequis) } : {}),
        ...(a.dureePermisJours !== undefined ? { dureePermisJours: nulOu(a.dureePermisJours, (x) => nombre(x) ?? NaN) ?? null } : {}),
        ...(a.jours !== undefined ? { jours: (Array.isArray(a.jours) ? a.jours : []).map((x) => nombre(x) ?? -1) } : {}),
        ...(a.heureDebut !== undefined ? { heureDebut: str(a.heureDebut) } : {}),
        ...(a.heureFin !== undefined ? { heureFin: str(a.heureFin) } : {}),
        ...(a.lienRole !== undefined ? { lienRole: nulOu(a.lienRole, str) ?? null } : {}),
        ...(a.lienRoleDirect !== undefined ? { lienRoleDirect: booleen(a.lienRoleDirect) } : {}),
        ...(a.lienReglement !== undefined ? { lienReglement: nulOu(a.lienReglement, str) ?? null } : {}),
        ...(a.notes !== undefined ? { notes: nulOu(a.notes, str) ?? null } : {}),
      }),
  },
  {
    nom: "pap.confirmerVille",
    operateurSeulement: true,
    module: "pap",
    categorie: "interne",
    // Ouvre une ville aux vendeurs (conformité municipale) : L'admin approuve lui-même.
    approbation: true,
    description: "Confirme les règles de sollicitation d'une ville (vérifiées dans son règlement) : la ville devient OUVERTE aux vendeurs de toutes les entreprises. Ne confirmer que des règles réellement vérifiées.",
    schema: { type: "object", properties: { code: S.texte("Code géographique") }, required: ["code"] },
    appeler: (a) => confirmerVillePap(str(a.code)),
  },
  {
    nom: "pap.bloquerVille",
    operateurSeulement: true,
    module: "pap",
    categorie: "interne",
    description: "Remet une ville « à vérifier » : elle est aussitôt FERMÉE aux vendeurs.",
    schema: { type: "object", properties: { code: S.texte("Code géographique") }, required: ["code"] },
    appeler: (a) => bloquerVillePap(str(a.code)),
  },
];
