/**
 * Pont MCP — module Prospection : Ventes & partenaires (app/(app)/ventes/actions.ts), entreprises RBQ / web
 * (app/(app)/admin/leads/actions.ts) et permis de construction (app/(app)/admin/permis/actions.ts). Voir modules/leads.ts.
 * Les noms d'action() « admin.leads.x » / « admin.permis.x » ont deux points : les entrées s'appellent « prospection.x »
 * (action() revérifie la fonction et le rôle avec son propre nom). Rien ici n'écrit à un contact.
 */
import { actionLotContacts, changerStatutContact, contactFaitContact } from "@/app/(app)/ventes/actions";
import {
  convertirEnProspect,
  convertirEnSousTraitants,
  getScrapeProgress,
  importerLeadsParSite,
  lancerEnrichWebsites,
  lancerScrapeRbq,
  relancerEnrichissement,
  setLeadsCategorie,
  setLeadsStatut,
} from "@/app/(app)/admin/leads/actions";
import { changerStatutPermis, creerProspectDepuisPermis, importerPermisMaintenant, noterPermis } from "@/app/(app)/admin/permis/actions";
import { prismaOrg } from "@/lib/organisation/db";
import type { LeadEntrepriseStatus, PermisStatut } from "@prisma/client";
import { S, exigerRole, liste, nombre, str, strOu, type ActionMcp } from "../types";

const TYPES = ["rbq", "permis", "partenaire", "soustraitant", "fournisseur"] as const;
const ETAPES = ["nouveau", "a_contacter", "contacte", "discussion", "actif", "ecarte"] as const;
const STATUTS_RBQ = ["NEW", "ENRICHED", "QUALIFIED", "CONTACTED", "REJECTED"] as const;
const STATUTS_PERMIS = ["NOUVEAU", "A_VISITER", "CONTACTE", "IGNORE"] as const;
const exigerFonctionActive = async (cle: "scraping_entreprises_rbq" | "scraping_permis") => (await import("@/lib/acces/droits")).exigerFonctionActive(cle);
const borne = (v: unknown, defaut: number) => Math.min(Math.max(Math.round(nombre(v) ?? defaut), 1), 50);

export const ACTIONS_PROSPECTION: ActionMcp[] = [
  // ── Lectures ────────────────────────────────────────────────────────────────
  {
    nom: "ventes.listerContacts",
    module: "prospection",
    outil: "contacts_prospection",
    categorie: "lecture",
    description:
      "Contacts d'affaires de « Ventes & partenaires » (partenaires, sous-traitants, fournisseurs, + entreprises RBQ et permis pour un admin), dans l'ordre de travail (relances dues, en discussion, à contacter, nouveaux par score…). Chaque contact a une `cle` « type:id » utilisée par ventes.changerStatutContact / actionLotContacts / contactFaitContact. Retourne aussi le résumé par type et par étape.",
    schema: {
      type: "object",
      properties: {
        type: S.choix(TYPES, "Sorte de contact"),
        etape: S.choix(ETAPES, "Étape"),
        vue: S.choix(["relance", "campagnable"], "relance = relance due ; campagnable = courriel utilisable"),
        recherche: S.texte("Recherche (nom, détail, ville, courriel, téléphone, notes)"),
        max: S.nombre("Nombre max (défaut 30, max 50)"),
      },
    },
    appeler: async (a) => {
      const user = await exigerRole("ADMIN", "OFFICE");
      const { chargerVentes } = await import("@/server/ventes");
      const { filtrerContacts, resumer, trierContacts } = await import("@/lib/ventes/contacts");
      const d = await chargerVentes(user.role);
      const maintenant = new Date();
      const f = {
        q: str(a.recherche),
        type: (TYPES as readonly string[]).includes(str(a.type)) ? (str(a.type) as (typeof TYPES)[number]) : ("" as const),
        etape: (ETAPES as readonly string[]).includes(str(a.etape)) ? (str(a.etape) as (typeof ETAPES)[number]) : ("" as const),
        vue: str(a.vue) === "relance" || str(a.vue) === "campagnable" ? (str(a.vue) as "relance" | "campagnable") : ("" as const),
      };
      const filtres = trierContacts(filtrerContacts(d.contacts, f, maintenant), maintenant);
      return {
        resume: resumer(d.contacts, maintenant),
        total: filtres.length,
        contacts: filtres.slice(0, borne(a.max, 30)).map((c) => ({ ...c, notes: c.notes?.slice(0, 300) ?? null })),
      };
    },
  },
  {
    nom: "prospection.entreprisesRbq",
    module: "prospection",
    categorie: "lecture",
    description: "Entreprises de prospection (registre RBQ et import web) : coordonnées, licence, sous-catégories, statut, score IA, segment et notes IA. Filtres : statut, score minimal, segment, région, recherche. Admin seulement.",
    schema: {
      type: "object",
      properties: {
        statut: S.choix(STATUTS_RBQ, "Statut"),
        scoreMin: S.nombre("Score IA minimal (0-100)"),
        segment: S.texte("Segment / catégorie (contient)"),
        region: S.texte("Région (contient)"),
        recherche: S.texte("Nom, ville, courriel"),
        max: S.nombre("Nombre max (défaut 30, max 50)"),
      },
    },
    appeler: async (a) => {
      await exigerRole("ADMIN");
      await exigerFonctionActive("scraping_entreprises_rbq");
      const { db } = await prismaOrg();
      const q = str(a.recherche);
      const scoreMin = nombre(a.scoreMin);
      const ci = "insensitive" as const;
      return db.leadEntreprise.findMany({
        where: {
          ...(strOu(a.statut) ? { status: str(a.statut) as LeadEntrepriseStatus } : {}),
          ...(scoreMin != null ? { aiScore: { gte: scoreMin } } : {}),
          ...(strOu(a.segment) ? { aiSegment: { contains: str(a.segment), mode: ci } } : {}),
          ...(strOu(a.region) ? { region: { contains: str(a.region), mode: ci } } : {}),
          ...(q ? { OR: [{ companyName: { contains: q, mode: ci } }, { city: { contains: q, mode: ci } }, { email: { contains: q, mode: ci } }] } : {}),
        },
        orderBy: [{ aiScore: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        take: borne(a.max, 30),
        select: {
          id: true, companyName: true, legalName: true, neq: true, rbqLicense: true, rbqSubcategories: true, phone: true, email: true,
          website: true, city: true, region: true, source: true, status: true, aiScore: true, aiSegment: true, aiNotes: true, createdAt: true,
        },
      });
    },
  },
  {
    nom: "prospection.permisRecents",
    module: "prospection",
    categorie: "lecture",
    description: "Permis de construction récents de la Ville de Québec retenus comme signaux de prospection : numéro, date, adresse, arrondissement, raison, signal, statut, prospect créé, notes. Filtres : statut, signal, arrondissement, jours. Admin seulement.",
    schema: {
      type: "object",
      properties: {
        statut: S.choix(["NOUVEAU", "A_VISITER", "CONTACTE", "LEAD", "IGNORE"], "Statut"),
        signal: S.texte("Clé du signal"),
        arrondissement: S.texte("Arrondissement (contient)"),
        jours: S.nombre("Délivrés depuis N jours (défaut 30)"),
        max: S.nombre("Nombre max (défaut 30, max 50)"),
      },
    },
    appeler: async (a) => {
      await exigerRole("ADMIN");
      await exigerFonctionActive("scraping_permis");
      const { db } = await prismaOrg();
      const jours = Math.min(Math.max(nombre(a.jours) ?? 30, 1), 365);
      return db.permisSignal.findMany({
        where: {
          dateDelivrance: { gte: new Date(Date.now() - jours * 86_400_000) },
          ...(strOu(a.statut) ? { statut: str(a.statut) as PermisStatut } : {}),
          ...(strOu(a.signal) ? { signal: str(a.signal) } : {}),
          ...(strOu(a.arrondissement) ? { arrondissement: { contains: str(a.arrondissement), mode: "insensitive" as const } } : {}),
        },
        orderBy: { dateDelivrance: "desc" },
        take: borne(a.max, 30),
        select: { id: true, numero: true, dateDelivrance: true, adresse: true, codePostal: true, arrondissement: true, domaine: true, typePermis: true, raison: true, signal: true, statut: true, leadId: true, notes: true },
      });
    },
  },
  {
    nom: "prospection.progressionScrape",
    module: "prospection",
    categorie: "lecture",
    description: "Progression du dernier scrape RBQ (statut EN_COURS / TERMINE / ERREUR, compteurs). Admin seulement.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerFonctionActive("scraping_entreprises_rbq");
      return getScrapeProgress();
    },
  },
  // ── Ventes & partenaires (interne) ──────────────────────────────────────────
  {
    nom: "ventes.changerStatutContact",
    module: "prospection",
    categorie: "interne",
    description: "Change le statut propre d'un contact de Ventes & partenaires (cle « type:id » de ventes.listerContacts). Statuts : rbq NEW|ENRICHED|QUALIFIED|CONTACTED|REJECTED ; permis NOUVEAU|A_VISITER|CONTACTE|IGNORE ; partenaire NOUVEAU|CONTACTE|INTERESSE|ACTIF|INACTIF ; sous-traitant selon sa fiche. N'envoie rien.",
    schema: { type: "object", properties: { cle: S.texte("Clé « type:id »"), statut: S.texte("Nouveau statut") }, required: ["cle", "statut"] },
    appeler: (a) => changerStatutContact(str(a.cle), str(a.statut)),
  },
  {
    nom: "ventes.actionLotContacts",
    module: "prospection",
    categorie: "interne",
    description: "Action de lot sur des contacts mêlés (clés « type:id ») : a_contacter, contacte (note aussi le contact fait) ou ecarte ; RBQ et permis réservés aux admins. Ne fait que changer des statuts : n'envoie rien.",
    schema: { type: "object", properties: { cles: S.liste("Clés « type:id »"), action: S.choix(["a_contacter", "contacte", "ecarte"], "Action") }, required: ["cles", "action"] },
    appeler: (a) => actionLotContacts(liste(a.cles), str(a.action) as "a_contacter" | "contacte" | "ecarte"),
  },
  {
    nom: "ventes.contactFaitContact",
    module: "prospection",
    categorie: "interne",
    description: "« Contact fait » pour un partenaire ou un sous-traitant (cle « type:id ») avec relance facultative dans N jours (1 à 365). N'envoie rien.",
    schema: { type: "object", properties: { cle: S.texte("Clé « partenaire:id » ou « soustraitant:id »"), relanceJours: S.nombre("Relance dans N jours") }, required: ["cle"] },
    appeler: (a) => contactFaitContact(str(a.cle), nombre(a.relanceJours)),
  },
  // ── Entreprises RBQ / web (admin) ───────────────────────────────────────────
  {
    nom: "prospection.lancerScrapeRbq",
    module: "prospection",
    categorie: "interne",
    description:
      "Lance en tâche de fond un scrape du registre public de la RBQ (régions, sous-catégories, type d'entrepreneur) qui crée / fusionne des entreprises de prospection, PUIS enchaîne l'enrichissement IA (PAYANT) des nouvelles. Refusé si un scrape est en cours. N'écrit à personne.",
    schema: {
      type: "object",
      properties: {
        regions: S.liste("Régions (ex. Capitale-Nationale, Chaudière-Appalaches ; vide = tout le Québec)"),
        sousCategories: S.liste("Sous-catégories RBQ (vide = toutes)"),
        typeEntrepreneur: S.choix(["GENERALE", "SPECIALISEE"], "Type d'entrepreneur"),
        limit: S.nombre("Nombre max d'entreprises"),
      },
    },
    appeler: (a) =>
      lancerScrapeRbq({
        regions: liste(a.regions),
        sousCategories: liste(a.sousCategories),
        typeEntrepreneur: (strOu(a.typeEntrepreneur) as "GENERALE" | "SPECIALISEE" | undefined) ?? undefined,
        limit: nombre(a.limit),
      }),
  },
  {
    nom: "prospection.setLeadsStatut",
    module: "prospection",
    categorie: "interne",
    description: "Change le statut de plusieurs entreprises de prospection (RBQ / web).",
    schema: { type: "object", properties: { ids: S.liste("Entreprises"), statut: S.choix(STATUTS_RBQ, "Statut") }, required: ["ids", "statut"] },
    appeler: (a) => setLeadsStatut(liste(a.ids), str(a.statut) as LeadEntrepriseStatus),
  },
  {
    nom: "prospection.setLeadsCategorie",
    module: "prospection",
    categorie: "interne",
    description: "Classe plusieurs entreprises de prospection dans une catégorie (segment métier).",
    schema: { type: "object", properties: { ids: S.liste("Entreprises"), categorie: S.texte("Catégorie (ex. Paysagement)") }, required: ["ids", "categorie"] },
    appeler: (a) => setLeadsCategorie(liste(a.ids), str(a.categorie)),
  },
  {
    nom: "prospection.relancerEnrichissement",
    module: "prospection",
    categorie: "interne",
    description: "IA PAYANTE : relance l'enrichissement IA (score de fit 0-100, segment, notes, par lots) de TOUTES les entreprises encore au statut Nouveau.",
    schema: { type: "object", properties: {} },
    appeler: () => relancerEnrichissement(),
  },
  {
    nom: "prospection.lancerEnrichWebsites",
    module: "prospection",
    categorie: "interne",
    description: "Lance en tâche de fond la lecture des sites web des entreprises pas encore enrichies (site, réseaux sociaux, courriel). N'écrit à personne.",
    schema: { type: "object", properties: {} },
    appeler: () => lancerEnrichWebsites(),
  },
  {
    nom: "prospection.importerLeadsParSite",
    module: "prospection",
    categorie: "interne",
    description: "Lit jusqu'à 15 pages web publiques (robots.txt respecté) et crée une entreprise de prospection (source site web) par courriel trouvé, dans la catégorie donnée. Gratuit, n'envoie rien.",
    schema: { type: "object", properties: { urls: S.liste("Adresses des pages (15 max)"), categorie: S.texte("Catégorie (défaut Design intérieur)") }, required: ["urls"] },
    appeler: (a) => importerLeadsParSite(liste(a.urls).join("\n"), str(a.categorie) || "Design intérieur"),
  },
  {
    nom: "prospection.convertirEnSousTraitants",
    module: "prospection",
    categorie: "interne",
    description: "Ajoute des entreprises de prospection au carnet de sous-traitants (dédoublonné par courriel puis nom + ville ; spécialité déduite) et les passe au statut Contacté. N'envoie rien.",
    schema: { type: "object", properties: { ids: S.liste("Entreprises") }, required: ["ids"] },
    appeler: (a) => convertirEnSousTraitants(liste(a.ids)),
  },
  {
    nom: "prospection.convertirEnProspect",
    module: "prospection",
    categorie: "interne",
    description: "Convertit une entreprise de prospection en lead (pipeline commercial, source Autre, contact principal si courriel) et la passe au statut Contacté. N'envoie rien, ne démarre aucun suivi.",
    schema: { type: "object", properties: { id: S.id("Entreprise") }, required: ["id"] },
    appeler: (a) => convertirEnProspect(str(a.id)),
  },
  // ── Permis (admin) ──────────────────────────────────────────────────────────
  {
    nom: "prospection.importerPermisMaintenant",
    module: "prospection",
    categorie: "interne",
    description: "Importe tout de suite les permis récents des données ouvertes de la Ville de Québec et retient les signaux de prospection (nouveaux seulement). Gratuit, n'envoie rien.",
    schema: { type: "object", properties: {} },
    appeler: () => importerPermisMaintenant(),
  },
  {
    nom: "prospection.changerStatutPermis",
    module: "prospection",
    categorie: "interne",
    description: "Change le statut de permis (1000 max) qui n'ont pas encore de prospect créé. Pour créer le prospect : prospection.creerProspectDepuisPermis.",
    schema: { type: "object", properties: { ids: S.liste("Permis"), statut: S.choix(STATUTS_PERMIS, "Statut") }, required: ["ids", "statut"] },
    appeler: (a) => changerStatutPermis(liste(a.ids), str(a.statut) as PermisStatut),
  },
  {
    nom: "prospection.creerProspectDepuisPermis",
    module: "prospection",
    categorie: "interne",
    description: "Crée un lead (prospect) à l'adresse d'un permis (sans nom ni téléphone, à compléter après contact) et passe le permis au statut Prospect créé. N'envoie rien.",
    schema: { type: "object", properties: { id: S.id("Permis") }, required: ["id"] },
    appeler: (a) => creerProspectDepuisPermis(str(a.id)),
  },
  {
    nom: "prospection.noterPermis",
    module: "prospection",
    categorie: "interne",
    description: "Remplace la note d'un permis (vide = efface la note ; 1000 caractères max).",
    schema: { type: "object", properties: { id: S.id("Permis"), notes: S.texte("Note") }, required: ["id"] },
    appeler: (a) => noterPermis(str(a.id), typeof a.notes === "string" ? a.notes : ""),
  },
];
