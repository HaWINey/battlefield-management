/**
 * Pont MCP — module 16, démarrage de projet (app/(app)/projets/demarrage-actions.ts). Voir modules/leads.ts pour le modèle.
 * À la signature d'une soumission, le CRM génère le plan du projet (tâches datées, liste d'achat, équipement, tâches
 * administratives, dépôt, courriel de confirmation). Les tâches du Gantt se pilotent par les outils existants
 * (tache_creer, tache_statut, gantt_taches, gantt_deplacer_tache, gantt_avancement).
 * Envois au client : entrées `sortant` (approbation de l'admin automatique) ; les noms demarrage-projet.envoyerConfirmation,
 * .aviserDateDebut et .rappelerDepot sont aussi ceux des demandes créées par l'interface (lib/projects/envoi-confirmation.ts,
 * ACTION_ENVOI) : ne pas les renommer.
 */
import {
  ajouterAchat,
  ajouterEquipement,
  ajouterSoumissionAuPlanProjet,
  aviserDateDebutClient,
  changerDateDebutProjet,
  creerBonCommande,
  demanderEnvoiClient,
  demarrerProjet,
  enregistrerGabarit,
  envoyerConfirmationClient,
  fixerDateProposee,
  lierAchat,
  marquerDepot,
  modifierAchat,
  modifierEquipement,
  rappelerDepotClient,
  regenererPlan,
  reglerDemarrage,
  statutAchats,
  type ChampsAchat,
  type ChampsEquipement,
} from "@/app/(app)/projets/demarrage-actions";
import { equipementsProjet, lirePlanProjet, listeAchats, tableauDemarrage, MODES_ACHAT, MODES_EQUIPEMENT, STATUTS_ACHAT, STATUTS_EQUIPEMENT } from "@/lib/projects/lecture";
import { apercuConfirmation } from "@/lib/projects/envoi-confirmation";
import { GABARITS_DEPART } from "@/lib/projects/gabarits";
import { prismaOrg } from "@/lib/organisation/db";
import { exigerProjetVisible, projetVisible } from "@/lib/securite/acces-projet";
import { rolesPour } from "@/lib/securite/permissions";
import { S, choisir, exigerRole, liste, nombre, str, strOu, type ActionMcp } from "../types";

const nombres = (description: string) => ({ type: "array", items: { type: "number" }, description });
const options = (v: unknown): number[] | null => (Array.isArray(v) ? v.map((x) => nombre(x)).filter((x): x is number => x != null) : null);
const faux = (v: unknown) => v === false || v === "false" || v === 0 || v === "0";
/** `null` explicite = effacer ; absent = ne pas toucher. */
const ouNul = (v: unknown) => (v === null ? null : strOu(v));

const CHAMPS_ACHAT = {
  description: S.texte("Description de l'article (ou materialId : le nom du matériau est repris)"),
  quantite: S.nombre("Quantité (plus grande que 0)"),
  unite: S.texte("Unité (ex. pi², sac, unité)"),
  materialId: S.id("Matériau du catalogue (optionnel)"),
  vendorId: S.id("Fournisseur (Vendor, optionnel)"),
  prixUnitaireEstime: S.nombre("Prix unitaire estimé ($, usage interne)"),
  dateRequise: S.date("Date où l'article doit être sur le chantier"),
  dateCommandeAuPlusTard: S.date("Commander au plus tard (défaut : date requise)"),
  mode: S.choix(MODES_ACHAT, "Mode d'approvisionnement (défaut RAMASSAGE)"),
  note: S.texte("Note"),
};
const CLES_ACHAT = Object.keys(CHAMPS_ACHAT);

const champsAchat = (a: Record<string, unknown>): ChampsAchat => {
  const c = choisir(a, CLES_ACHAT) as ChampsAchat;
  // null explicite = effacer (fournisseur, prix, dates, note).
  for (const k of ["vendorId", "prixUnitaireEstime", "dateRequise", "dateCommandeAuPlusTard", "note"] as const) if (a[k] === null) (c as Record<string, unknown>)[k] = null;
  return c;
};

const CHAMPS_EQUIPEMENT = {
  description: S.texte("Description (ou equipmentTypeId : le nom du type est repris)"),
  equipmentTypeId: S.id("Type d'équipement (optionnel)"),
  debut: S.date("Début de la réservation"),
  fin: S.date("Fin de la réservation (défaut : début)"),
  mode: S.choix(MODES_EQUIPEMENT, "POSSEDE, LOCATION (défaut) ou PETIT_OUTIL"),
  statut: S.choix(STATUTS_EQUIPEMENT, "Statut (RESERVE = réservation confirmée chez le loueur)"),
  loueurVendorId: S.id("Loueur (Vendor, location seulement)"),
  coutEstime: S.nombre("Coût estimé ($, usage interne)"),
  note: S.texte("Note"),
};
const champsEquipement = (a: Record<string, unknown>): ChampsEquipement => {
  const c = choisir(a, Object.keys(CHAMPS_EQUIPEMENT)) as ChampsEquipement;
  for (const k of ["loueurVendorId", "coutEstime", "note"] as const) if (a[k] === null) (c as Record<string, unknown>)[k] = null;
  return c;
};

const projet = S.id("Projet");

async function lecteurDuProjet(projectId: string) {
  const user = await exigerRole(...rolesPour("projets", "lire"));
  await exigerProjetVisible(user, projectId);
  return user;
}

export const ACTIONS_DEMARRAGE_PROJET: ActionMcp[] = [
  // ── Plan ──────────────────────────────────────────────────────────────────────────────────────
  {
    nom: "demarrage-projet.demarrer",
    module: "demarrage_projet",
    outil: "projet_demarrer",
    categorie: "interne",
    description:
      "Démarre le projet d'une soumission ACCEPTÉE (normalement fait tout seul à la signature : lire d'abord projet_plan). Par défaut dryRun=true : APERÇU complet sans rien écrire (tâches datées, liste d'achat, équipement, tâches administratives, dépôt, rendu du courriel de confirmation). dryRun=false crée le plan. N'envoie aucun courriel (renvoi : courriel_confirmation_renvoyer).",
    schema: {
      type: "object",
      properties: {
        quoteId: S.id("Soumission acceptée (ou projectId)"),
        projectId: S.id("Projet (sa dernière soumission acceptée est prise)"),
        dateDebut: S.date("Date de début voulue (défaut : délai des réglages / date proposée au client)"),
        options: nombres("Numéros des options retenues (défaut : celles signées par le client)"),
        dryRun: S.bool("true (défaut) = aperçu seulement ; false = crée le plan"),
      },
    },
    appeler: (a) =>
      demarrerProjet({ quoteId: strOu(a.quoteId), projectId: strOu(a.projectId), dateDebut: strOu(a.dateDebut) ?? null, options: options(a.options), dryRun: !faux(a.dryRun) }),
  },
  {
    nom: "demarrage-projet.regenerer",
    module: "demarrage_projet",
    outil: "projet_regenerer",
    categorie: "interne",
    description:
      "Régénère le plan d'un projet depuis sa soumission (après une correction ou un changement d'options). Sans confirmer : APERÇU du diff (ajouts, modifications, retraits ; les lignes modifiées à la main sont gardées). Avec confirmer=true : applique.",
    schema: { type: "object", properties: { projectId: projet, confirmer: S.bool("true = appliquer (défaut : aperçu du diff)"), options: nombres("Numéros des options retenues (défaut : inchangées)") }, required: ["projectId"] },
    appeler: (a) => regenererPlan(str(a.projectId), { confirmer: a.confirmer === true || a.confirmer === "true", options: options(a.options) }),
  },
  {
    nom: "demarrage-projet.ajouterSoumission",
    outil: "projet_ajouter_soumission",
    module: "demarrage_projet",
    categorie: "interne",
    description:
      "Ajoute au plan d'un projet DÉJÀ démarré (par une autre soumission) les tâches, articles de liste d'achat, équipement et à-faire d'une soumission ACCEPTÉE de ce projet, comme un avenant : rien de l'existant n'est modifié, les éléments ajoutés portent l'origine de cette soumission. Fait tout seul à la signature ; sert à rejouer ou pour une soumission acceptée à la main. Par défaut dryRun=true : APERÇU ; dryRun=false écrit. Idempotent (déjà ajoutée = DEJA_AJOUTE). Début par défaut : jour ouvrable après la fin du projet (date à confirmer).",
    schema: {
      type: "object",
      properties: {
        quoteId: S.id("Soumission acceptée à ajouter (rattachée au projet)"),
        dateDebut: S.date("Début des travaux ajoutés (défaut : date proposée sur la soumission, sinon après la fin du projet)"),
        options: nombres("Numéros des options retenues (défaut : celles signées par le client)"),
        dryRun: S.bool("true (défaut) = aperçu seulement ; false = ajoute au plan"),
      },
      required: ["quoteId"],
    },
    appeler: (a) => ajouterSoumissionAuPlanProjet({ quoteId: str(a.quoteId), dateDebut: strOu(a.dateDebut) ?? null, options: options(a.options), dryRun: !faux(a.dryRun) }),
  },
  {
    nom: "demarrage-projet.changerDate",
    module: "demarrage_projet",
    outil: "projet_date_debut",
    categorie: "interne",
    description:
      "Change la date de début du projet (même règle que projets.changerDates et le formulaire du projet) : tant que le projet n'est ni TERMINE ni ANNULE, tout le plan (tâches, achats, équipement, tâches administratives) est décalé en jours ouvrables (sans plan : ce qui n'est pas fait glisse) ; rien n'est envoyé au client. Pour aviser le client, appeler ENSUITE l'action demarrage-projet.aviserDateDebut (executer_action_crm, approbation de l'admin).",
    schema: { type: "object", properties: { projectId: projet, date: S.date("Nouvelle date de début") }, required: ["projectId", "date"] },
    appeler: (a) => changerDateDebutProjet(str(a.projectId), str(a.date), false),
  },
  {
    nom: "demarrage-projet.dateProposee",
    module: "demarrage_projet",
    categorie: "interne",
    description: "Date de début convenue avec le client AVANT la signature, sur la soumission : reprise telle quelle à la génération du plan. null = retirer.",
    schema: { type: "object", properties: { quoteId: S.id("Soumission"), date: S.date("Date de début convenue (null pour retirer)") }, required: ["quoteId"] },
    appeler: (a) => fixerDateProposee(str(a.quoteId), strOu(a.date) ?? null),
  },
  {
    nom: "demarrage-projet.plan",
    module: "demarrage_projet",
    outil: "projet_plan",
    categorie: "lecture",
    description:
      "Plan complet d'un projet démarré : dates (signature, début prévu et statut, fin, jours ouvrables), tâches du Gantt (origine, modifiée à la main), liste d'achat et totaux, équipement, tâches administratives, dépôt (montant, date limite, reçu) et statut du courriel de confirmation. demarrage=null : plan pas encore généré (projet_demarrer).",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: async (a) => {
      const projectId = str(a.projectId);
      await lecteurDuProjet(projectId);
      const p = await lirePlanProjet(projectId);
      if (!p) return { ok: false, error: "Projet introuvable." };
      return p.demarrage ? p : { ...p, note: "Plan pas encore généré : projet_demarrer (aperçu, puis dryRun:false)." };
    },
  },
  {
    nom: "demarrage-projet.tableau",
    module: "demarrage_projet",
    categorie: "lecture",
    description: "Tableau du démarrage, tous projets actifs : articles à commander d'ici 7 jours (retards compris), dépôts attendus, dates de début à confirmer.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const t = await tableauDemarrage();
      const vus = new Map<string, boolean>();
      const visible = async (id: string) => (vus.has(id) ? vus.get(id)! : (vus.set(id, await projetVisible(user, id)), vus.get(id)!));
      const filtrer = async <T extends { projectId: string }>(l: T[]) => { const out: T[] = []; for (const x of l) if (await visible(x.projectId)) out.push(x); return out; };
      return { aCommander: await filtrer(t.aCommander), depotsAttendus: await filtrer(t.depotsAttendus), datesAConfirmer: await filtrer(t.datesAConfirmer) };
    },
  },
  // ── Dépôt et envois au client ─────────────────────────────────────────────────────────────────
  {
    nom: "demarrage-projet.depotRecu",
    module: "demarrage_projet",
    categorie: "interne",
    description: "Marque le dépôt du projet comme reçu (ex. virement Interac encaissé sans facture). Simple marquage interne : aucune écriture comptable, aucun paiement enregistré, rien n'est envoyé au client.",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: (a) => marquerDepot(str(a.projectId)),
  },
  {
    nom: "demarrage-projet.demanderEnvoi",
    module: "demarrage_projet",
    categorie: "interne",
    description:
      "Crée une demande d'approbation d'un envoi au client (confirmation = renvoi du courriel de confirmation, date = avis de la date de début, depot = rappel du dépôt). Rien ne part : L'admin approuve dans le CRM. Équivaut à courriel_confirmation_renvoyer / demarrage-projet.aviserDateDebut / demarrage-projet.rappelerDepot.",
    schema: { type: "object", properties: { projectId: projet, type: S.choix(["confirmation", "date", "depot"], "Envoi demandé") }, required: ["projectId", "type"] },
    appeler: (a) => demanderEnvoiClient(str(a.projectId), str(a.type) as "confirmation" | "date" | "depot"),
  },
  {
    nom: "demarrage-projet.apercuConfirmation",
    module: "demarrage_projet",
    categorie: "lecture",
    description: "Rendu du courriel de confirmation de la signature d'un projet (destinataire, sujet, HTML, texto d'accompagnement sans montant), tel qu'il partirait. N'envoie rien.",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: async (a) => {
      const projectId = str(a.projectId);
      await lecteurDuProjet(projectId);
      return apercuConfirmation(projectId);
    },
  },
  {
    nom: "demarrage-projet.envoyerConfirmation",
    module: "demarrage_projet",
    outil: "courriel_confirmation_renvoyer",
    categorie: "sortant",
    description: "Renvoie au client le courriel de confirmation de la signature (copie signée jointe, sans texto). Voir le rendu d'abord : courriel_confirmation_apercu.",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: (a) => envoyerConfirmationClient(str(a.projectId)),
  },
  {
    nom: "demarrage-projet.aviserDateDebut",
    module: "demarrage_projet",
    categorie: "sortant",
    description: "Envoie au client le courriel qui annonce la date de début du projet (après projet_date_debut).",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: (a) => aviserDateDebutClient(str(a.projectId)),
  },
  {
    nom: "demarrage-projet.rappelerDepot",
    module: "demarrage_projet",
    categorie: "sortant",
    description: "Envoie au client un rappel du dépôt à verser (sans montant dans le courriel).",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: (a) => rappelerDepotClient(str(a.projectId)),
  },
  // ── Liste d'achat ─────────────────────────────────────────────────────────────────────────────
  {
    nom: "demarrage-projet.listeAchat",
    module: "demarrage_projet",
    outil: "liste_achat",
    categorie: "lecture",
    description:
      "Liste d'achat : d'un projet, ou de tous les projets actifs (planifiés / en cours). Filtres : fournisseur, statut, dici = « à commander d'ici X jours » (articles À ACHETER dont la date de commande au plus tard tombe d'ici là, retards compris).",
    schema: {
      type: "object",
      properties: {
        projectId: S.id("Projet (défaut : tous les projets actifs)"),
        vendorId: S.id("Fournisseur"),
        statut: S.choix(STATUTS_ACHAT, "Statut"),
        dici: S.nombre("À commander d'ici X jours"),
      },
    },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const projectId = strOu(a.projectId);
      if (projectId) await exigerProjetVisible(user, projectId);
      const lignes = await listeAchats({ projectId, vendorId: strOu(a.vendorId), statut: strOu(a.statut), dici: nombre(a.dici) });
      if (projectId) return lignes;
      const vus = new Map<string, boolean>();
      const out: typeof lignes = [];
      for (const l of lignes) {
        if (!vus.has(l.projectId)) vus.set(l.projectId, await projetVisible(user, l.projectId));
        if (vus.get(l.projectId)) out.push(l);
      }
      return out;
    },
  },
  {
    nom: "demarrage-projet.achatAjouter",
    module: "demarrage_projet",
    outil: "liste_achat_ajouter",
    categorie: "interne",
    description: "Ajoute un article à la liste d'achat d'un projet (origine MCP, statut À ACHETER). Prix et fournisseurs : usage interne, jamais montrés au client.",
    schema: { type: "object", properties: { projectId: projet, ...CHAMPS_ACHAT }, required: ["projectId", "quantite"] },
    appeler: (a) => ajouterAchat(str(a.projectId), champsAchat(a), "MCP"),
  },
  {
    nom: "demarrage-projet.achatModifier",
    module: "demarrage_projet",
    outil: "liste_achat_modifier",
    categorie: "interne",
    description:
      "Modifie un article de la liste d'achat : seuls les champs fournis changent (null = effacer). L'article est marqué « modifié à la main » (gardé tel quel à la régénération du plan). Statut : liste_achat_statut.",
    schema: { type: "object", properties: { id: S.id("Article de la liste d'achat"), ...CHAMPS_ACHAT }, required: ["id"] },
    appeler: (a) => modifierAchat(str(a.id), champsAchat(a)),
  },
  {
    nom: "demarrage-projet.achatStatut",
    module: "demarrage_projet",
    outil: "liste_achat_statut",
    categorie: "interne",
    description: "Change le statut d'un ou plusieurs articles de la liste d'achat : A_ACHETER, COMMANDE, RECU ou ANNULE (dates de commande / réception posées).",
    schema: { type: "object", properties: { ids: S.liste("Articles (200 au plus)"), statut: S.choix(STATUTS_ACHAT, "Nouveau statut") }, required: ["ids", "statut"] },
    appeler: (a) => statutAchats(liste(a.ids), str(a.statut)),
  },
  {
    nom: "demarrage-projet.bonCommande",
    module: "demarrage_projet",
    categorie: "interne",
    description: "Crée des bons de commande BROUILLON pour des articles d'un même projet (un bon par fournisseur). Rien n'est envoyé au fournisseur.",
    schema: { type: "object", properties: { ids: S.liste("Articles de la liste d'achat (même projet)") }, required: ["ids"] },
    appeler: (a) => creerBonCommande(liste(a.ids)),
  },
  {
    nom: "demarrage-projet.achatLier",
    module: "demarrage_projet",
    categorie: "interne",
    description: "Lie un article de la liste d'achat à une facture fournisseur (billId) ou à une dépense (expenseId) pour le total réel des achats ; null = délier. Ne crée ni ne modifie aucune pièce comptable.",
    schema: { type: "object", properties: { id: S.id("Article"), billId: S.id("Facture fournisseur (null = délier)"), expenseId: S.id("Dépense (null = délier)") }, required: ["id"] },
    appeler: (a) => {
      const lien: { billId?: string | null; expenseId?: string | null } = {};
      if (a.billId !== undefined) lien.billId = ouNul(a.billId) ?? null;
      if (a.expenseId !== undefined) lien.expenseId = ouNul(a.expenseId) ?? null;
      return lierAchat(str(a.id), lien);
    },
  },
  // ── Équipement ────────────────────────────────────────────────────────────────────────────────
  {
    nom: "demarrage-projet.equipements",
    module: "demarrage_projet",
    outil: "equipement_projet",
    categorie: "lecture",
    description:
      "Équipement d'un projet (machinerie, location, petit outil) : dates, mode, statut (A_RESERVER, RESERVE, SUR_CHANTIER, RETOURNE, ANNULE), loueur, coût estimé. Écriture par executer_action_crm : demarrage-projet.equipementAjouter (ajouter) et demarrage-projet.equipementModifier (modifier, dont statut RESERVE pour marquer réservé).",
    schema: { type: "object", properties: { projectId: projet }, required: ["projectId"] },
    appeler: async (a) => {
      const projectId = str(a.projectId);
      await lecteurDuProjet(projectId);
      return equipementsProjet(projectId);
    },
  },
  {
    nom: "demarrage-projet.equipementAjouter",
    module: "demarrage_projet",
    categorie: "interne",
    description: "Ajoute un besoin d'équipement à un projet (origine MCP). Statut par défaut : A_RESERVER pour une location, RESERVE sinon. Ne contacte aucun loueur.",
    schema: { type: "object", properties: { projectId: projet, ...CHAMPS_EQUIPEMENT }, required: ["projectId", "debut"] },
    appeler: (a) => ajouterEquipement(str(a.projectId), champsEquipement(a), "MCP"),
  },
  {
    nom: "demarrage-projet.equipementModifier",
    module: "demarrage_projet",
    categorie: "interne",
    description: "Modifie un équipement du projet : seuls les champs fournis changent. statut=RESERVE marque la réservation faite. Marqué « modifié à la main » (gardé à la régénération).",
    schema: { type: "object", properties: { id: S.id("Équipement du projet"), ...CHAMPS_EQUIPEMENT }, required: ["id"] },
    appeler: (a) => modifierEquipement(str(a.id), champsEquipement(a)),
  },
  // ── Gabarits et réglages ──────────────────────────────────────────────────────────────────────
  {
    nom: "demarrage-projet.gabarits",
    module: "demarrage_projet",
    categorie: "lecture",
    description:
      "Gabarits des tâches administratives de démarrage (par type de soumission / catégorie de travaux, items ancrés à la SIGNATURE, au DEBUT ou à la FIN en jours ouvrables) et réglages du démarrage (délai de début par défaut, marge d'achat, mode et gabarit du courriel de confirmation, calendrier). Écriture : demarrage-projet.gabaritEnregistrer et demarrage-projet.reglages (executer_action_crm).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...rolesPour("projets", "lire"));
      const { db } = await prismaOrg();
      const [gabarits, reglages] = await Promise.all([
        db.projectStartTemplate.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, nom: true, typeSoumission: true, categorieTravauxId: true, actif: true, items: true, updatedAt: true } }),
        db.organizationSettings.findFirst({
          select: { delaiDebutDefautJoursOuvrables: true, margeAchatJoursOuvrables: true, courrielConfirmationMode: true, courrielConfirmationGabarit: true, calendrierVacancesConstruction: true, calendrierFermetures: true },
        }),
      ]);
      return {
        gabarits,
        ...(gabarits.length ? {} : { gabaritsDeDepart: GABARITS_DEPART, note: "Aucun gabarit enregistré : ceux de départ seront créés à la première génération." }),
        reglages,
      };
    },
  },
  {
    nom: "demarrage-projet.gabaritEnregistrer",
    module: "demarrage_projet",
    categorie: "interne",
    description:
      "Crée (sans id : nom et items requis) ou modifie (avec id : seuls les champs fournis) un gabarit de tâches administratives de démarrage. actif=false le désactive. Items : [{ titre, description?, type: TODO|JALON, ancrage: SIGNATURE|DEBUT|FIN, decalageJoursOuvrables, assigneRole?, condition? }] (la liste fournie REMPLACE l'ancienne).",
    schema: {
      type: "object",
      properties: {
        id: S.id("Gabarit à modifier (absent = nouveau)"),
        nom: S.texte("Nom"),
        typeSoumission: S.choix(["EXTERIEUR", "RENOVATION_INTERIEURE"], "Type de soumission (null = tous)"),
        categorieTravauxId: S.id("Catégorie de travaux (optionnel)"),
        actif: S.bool("Actif"),
        items: { type: "array", items: { type: "object" }, description: "Items du gabarit (remplace la liste)" },
      },
    },
    appeler: (a) =>
      enregistrerGabarit({
        id: strOu(a.id),
        nom: strOu(a.nom),
        typeSoumission: a.typeSoumission === undefined ? undefined : ouNul(a.typeSoumission) ?? null,
        categorieTravauxId: a.categorieTravauxId === undefined ? undefined : ouNul(a.categorieTravauxId) ?? null,
        actif: a.actif === undefined ? undefined : a.actif === true || a.actif === "true",
        items: a.items,
      }),
  },
  {
    nom: "demarrage-projet.reglages",
    module: "demarrage_projet",
    categorie: "interne",
    description:
      "Réglages du démarrage de projet (seuls les champs fournis changent) : délai de début par défaut et marge d'achat en jours ouvrables, mode du courriel de confirmation (AUTO, APPROBATION, DESACTIVE), son gabarit (null = celui par défaut), vacances de la construction, fermetures.",
    schema: {
      type: "object",
      properties: {
        delaiDebutDefautJoursOuvrables: S.nombre("Délai entre la signature et le début (0-120)"),
        margeAchatJoursOuvrables: S.nombre("Commander X jours ouvrables avant la date requise (0-30)"),
        courrielConfirmationMode: S.choix(["AUTO", "APPROBATION", "DESACTIVE"], "Courriel de confirmation à la signature"),
        courrielConfirmationGabarit: S.objet("Gabarit du courriel de confirmation (null = défaut)"),
        calendrierVacancesConstruction: S.bool("Exclure les vacances de la construction"),
        calendrierFermetures: { type: "array", items: { type: "object" }, description: "Fermetures de l'entreprise (null = aucune)" },
        programmeEmployesAuto: S.bool("Publier chaque soir le programme du lendemain dans le chat de chaque chantier (défaut : oui)"),
      },
    },
    appeler: (a) => {
      const r: Parameters<typeof reglerDemarrage>[0] = {};
      const d = nombre(a.delaiDebutDefautJoursOuvrables);
      const m = nombre(a.margeAchatJoursOuvrables);
      if (d != null) r.delaiDebutDefautJoursOuvrables = d;
      if (m != null) r.margeAchatJoursOuvrables = m;
      if (a.courrielConfirmationMode !== undefined) r.courrielConfirmationMode = str(a.courrielConfirmationMode);
      if (a.courrielConfirmationGabarit !== undefined) r.courrielConfirmationGabarit = a.courrielConfirmationGabarit;
      if (a.calendrierVacancesConstruction !== undefined) r.calendrierVacancesConstruction = a.calendrierVacancesConstruction === true || a.calendrierVacancesConstruction === "true";
      if (a.calendrierFermetures !== undefined) r.calendrierFermetures = a.calendrierFermetures;
      if (a.programmeEmployesAuto !== undefined) r.programmeEmployesAuto = a.programmeEmployesAuto === true || a.programmeEmployesAuto === "true";
      return reglerDemarrage(r);
    },
  },
];
