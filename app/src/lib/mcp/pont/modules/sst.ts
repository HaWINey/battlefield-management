/**
 * Module Camions et santé-sécurité, étape d — registre SST, accident grave, enquêtes (2026-12-11). Aucun outil ne renvoie emplacementTraceur.
 * Source : app/(app)/m/sst/actions.ts (employé) et app/(app)/sante-securite/actions.ts (bureau).
 *  - AUCUNE entrée de suppression : le registre ne se supprime jamais ; une entrée signée se corrige par une note.
 *  - Données de santé (blessure, description, premiers secours…) : renvoyées SEULEMENT à SUPERADMIN / ADMIN.
 *  - sst.modifier remplace tous les champs → relecture de l'entrée et fusion.
 */
import { sstAlerteGrave, sstDeclarer, sstModifier, sstNoteAjouter, sstSigner } from "@/app/(app)/m/sst/actions";
import { sstEnqueteCreer, sstEnqueteModifier, sstEnqueteSigner, sstSuiviCocher } from "@/app/(app)/sante-securite/actions";
import { entreeLisible } from "@/lib/sst/registre";
import { compteurs, correctifsEnRetard, csvRegistre, entreeComplete, jourDe, ligneRegistre, mesEntrees, registre, resumeRegistreMcp } from "@/lib/sst/lecture";
import { lireEnquete, listerEnquetes, type ModifEnquete } from "@/lib/sst/enquete";
import { CAS_GRAVES, SUITES_SST, TYPES_SST, voitDetailsSanteMcp } from "@/lib/sst/regles";
import { S, booleen, exigerRole, liste, str, strOu, type ActionMcp } from "../types";

const MEMBRES = ["ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET", "COMPTABLE"] as const;
const membre = () => exigerRole(...MEMBRES);
const responsable = () => exigerRole("ADMIN", "OFFICE");

const CHAMPS_ENTREE = {
  type: S.choix(TYPES_SST, "ACCIDENT (blessure), INCIDENT (sans blessure, passé proche) ou MALAISE"),
  travailleurUserId: S.id("Compte du travailleur (défaut : toi-même ; un autre membre de l'entreprise si c'est lui)"),
  travailleurNom: S.texte("Nom du travailleur (obligatoire s'il n'a pas de compte)"),
  poste: S.texte("Poste ou métier du travailleur"),
  date: S.date("Date de l'événement AAAA-MM-JJ (défaut : aujourd'hui, heure de Québec)"),
  heure: S.texte("Heure HH:MM"),
  projectId: S.id("Projet (chantier) où c'est arrivé"),
  lieu: S.texte("Lieu précis"),
  description: S.texte("Ce qui s'est passé"),
  blessure: S.texte("Nature et siège de la blessure"),
  premiersSecours: S.texte("Premiers secours donnés"),
  suite: S.choix(SUITES_SST, "Suite : retour au travail, clinique ou hôpital, maison"),
  transportPar: S.texte("Transporté par"),
  secouristeNom: S.texte("Secouriste"),
  temoin: S.texte("Témoin(s)"),
  arretTravail: S.bool("Arrêt de travail"),
  casGraves: { type: "array", items: { type: "string", enum: [...CAS_GRAVES] }, description: "Cas d'accident grave (déclaration immédiate à la CNESST, 1 844 838-0808)" },
  accidentId: S.id("Accident de véhicule lié (VehicleAccident)"),
};
const CLES_ENTREE = Object.keys(CHAMPS_ENTREE);

function champs(a: Record<string, unknown>): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const k of CLES_ENTREE) if (a[k] !== undefined && a[k] !== null) o[k] = a[k];
  if (a.casGraves !== undefined) o.casGraves = liste(a.casGraves);
  if (a.arretTravail !== undefined) o.arretTravail = booleen(a.arretTravail);
  // Nom donné sans compte : c'est quelqu'un d'autre (sinon l'entrée serait reliée au compte de l'appelant).
  if (strOu(a.travailleurNom) && !strOu(a.travailleurUserId)) o.pourAutre = true;
  return o;
}

/** Retire les données de santé et l'image de signature d'une entrée selon le rôle. */
function entreeVisible<T extends Record<string, unknown>>(e: T, details: boolean): Record<string, unknown> {
  const { signatureImage: _s, ...reste } = e;
  if (details) return reste;
  const { description: _d, blessure: _b, premiersSecours: _p, transportPar: _t, secouristeNom: _n, secouristeId: _i, temoin: _m, notes: _x, ...sans } = reste;
  return { ...sans, detailsSante: "réservés aux administrateurs" };
}

export const ACTIONS_SST: ActionMcp[] = [
  // ── Lectures ──
  {
    nom: "sst.registre_sst_resume",
    module: "sst",
    categorie: "lecture",
    description:
      "Registre de santé-sécurité (page Santé-sécurité) : compteurs (accidents, incidents, malaises, arrêts, graves, non signées), correctifs en retard et liste des entrées. Blessure, description et premiers secours SEULEMENT pour SUPERADMIN / ADMIN. Un employé ne voit que ses entrées.",
    schema: {
      type: "object",
      properties: { du: S.date("Début de la période AAAA-MM-JJ"), au: S.date("Fin de la période AAAA-MM-JJ"), type: S.choix(TYPES_SST, "Type") },
    },
    appeler: async (a) => resumeRegistreMcp(await membre(), { du: strOu(a.du), au: strOu(a.au), type: strOu(a.type) }),
  },
  {
    nom: "sst.mes_entrees",
    module: "sst",
    categorie: "lecture",
    description: "Mes entrées au registre de santé-sécurité (page téléphone Santé-sécurité) : numéro, type, date, signée ou non.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      const lignes = await mesEntrees(await membre());
      return lignes.map((e) => ({ id: e.id, numero: e.numero, type: e.type, date: jourDe(e.date), travailleur: e.travailleurNom, signee: !!e.signedAt, grave: e.casGraves.length > 0 }));
    },
  },
  {
    nom: "sst.entree",
    module: "sst",
    categorie: "lecture",
    description: "Une entrée du registre : champs, cas graves, signature, suivi CNESST, notes de correction, enquêtes. Données de santé pour SUPERADMIN / ADMIN seulement.",
    schema: { type: "object", properties: { id: S.id("Entrée du registre") }, required: ["id"] },
    appeler: async (a) => {
      const user = await membre();
      const e = await entreeComplete(user, str(a.id));
      if (!e) return { ok: false, error: "Entrée introuvable." };
      return entreeVisible({ ...e, date: jourDe(e.date) }, voitDetailsSanteMcp(user.role));
    },
  },
  {
    nom: "sst.correctifs_en_retard",
    module: "sst",
    categorie: "lecture",
    description: "Correctifs d'enquête dont l'échéance est passée et qui ne sont pas faits (responsable, échéance, enquête).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await responsable();
      return correctifsEnRetard();
    },
  },
  {
    nom: "sst.enquetes",
    module: "sst",
    categorie: "lecture",
    description: "Enquêtes internes de santé-sécurité (page Enquêtes) : entrée ou accident lié, signée ou non, correctifs.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      const qs = await listerEnquetes(await responsable());
      return qs.map(({ signatureImage: _s, ...q }) => q);
    },
  },
  {
    nom: "sst.enquete",
    module: "sst",
    categorie: "lecture",
    description: "Une enquête interne : faits, causes (tâche / outil / matériel), causes (lieu / organisation / formation), correctifs avec responsable, échéance et tâche liée.",
    schema: { type: "object", properties: { id: S.id("Enquête") }, required: ["id"] },
    appeler: async (a) => {
      const q = await lireEnquete(await responsable(), str(a.id));
      if (!q) return { ok: false, error: "Enquête introuvable." };
      const { signatureImage: _s, ...reste } = q;
      return reste;
    },
  },
  {
    nom: "sst.registre_export",
    module: "sst",
    categorie: "lecture",
    description:
      "Registre sur une période en CSV (même contenu que l'export pour un inspecteur, bouton Exporter de la page Santé-sécurité). Détails de santé pour SUPERADMIN / ADMIN seulement.",
    schema: { type: "object", properties: { du: S.date("Début AAAA-MM-JJ"), au: S.date("Fin AAAA-MM-JJ") }, required: ["du", "au"] },
    appeler: async (a) => {
      const user = await responsable();
      const lignes = await registre(user, { du: strOu(a.du), au: strOu(a.au) });
      const details = voitDetailsSanteMcp(user.role);
      return { compteurs: compteurs(lignes), detailsSante: details, csv: csvRegistre(lignes.map((e) => ligneRegistre(e, details))) };
    },
  },
  // ── Écritures (aucune suppression) ──
  {
    nom: "sst.declarer",
    module: "sst",
    categorie: "interne",
    description:
      "Inscrit un événement au registre de santé-sécurité (numéro séquentiel). Avise les responsables par un texte fixe sans détail. Si un cas grave est coché : appeler la CNESST au 1 844 838-0808, rapport écrit dans les 24 heures.",
    schema: { type: "object", properties: CHAMPS_ENTREE, required: ["type", "description"] },
    exemple: { type: "INCIDENT", date: "2026-12-11", heure: "10:30", lieu: "Chantier, escalier du sous-sol", description: "Marche glissante, aucun blessé.", arretTravail: false },
    appeler: (a) => sstDeclarer(champs(a)),
  },
  {
    nom: "sst.modifier",
    module: "sst",
    categorie: "interne",
    description: "Modifie une entrée NON signée : seuls les champs fournis changent (les autres sont relus et gardés). Entrée signée : refus, utiliser sst.noteAjouter.",
    schema: { type: "object", properties: { id: S.id("Entrée du registre"), ...CHAMPS_ENTREE }, required: ["id"] },
    appeler: async (a) => {
      const user = await membre();
      const id = str(a.id);
      const e = await entreeLisible(user, id);
      if (!e) return { ok: false, error: "Entrée introuvable." };
      const actuel: Record<string, unknown> = {
        type: e.type, travailleurUserId: e.travailleurUserId, travailleurNom: e.travailleurNom, poste: e.poste, date: jourDe(e.date), heure: e.heure,
        projectId: e.projectId, resourceId: e.resourceId, lieu: e.lieu, description: e.description, blessure: e.blessure, premiersSecours: e.premiersSecours,
        suite: e.suite, transportPar: e.transportPar, secouristeId: e.secouristeId, secouristeNom: e.secouristeNom, temoin: e.temoin,
        arretTravail: e.arretTravail, casGraves: e.casGraves, accidentId: e.accidentId, pourAutre: e.travailleurUserId !== user.id,
      };
      return sstModifier(id, { ...actuel, ...champs(a) });
    },
  },
  {
    nom: "sst.signer",
    module: "sst",
    categorie: "interne",
    description:
      "Signature du travailleur sur son entrée (nom écrit + image PNG de la signature en data URL). À faire par le travailleur lui-même sur le téléphone ; l'entrée est ensuite figée.",
    schema: { type: "object", properties: { id: S.id("Entrée du registre"), nom: S.texte("Nom du signataire"), image: S.texte("Signature : data:image/png;base64,…") }, required: ["id", "nom", "image"] },
    appeler: (a) => sstSigner(str(a.id), str(a.nom), str(a.image)),
  },
  {
    nom: "sst.noteAjouter",
    module: "sst",
    categorie: "interne",
    description: "Ajoute une note de correction datée à une entrée (seule façon de corriger une entrée signée ; une note ne se modifie ni ne se supprime).",
    schema: { type: "object", properties: { id: S.id("Entrée du registre"), texte: S.texte("Correction") }, required: ["id", "texte"] },
    appeler: (a) => sstNoteAjouter(str(a.id), str(a.texte)),
  },
  {
    nom: "sst.alerteGrave",
    module: "sst",
    categorie: "interne",
    description: "Alerte immédiate aux administrateurs de l'entreprise (texte fixe sans détail) pour un accident grave en cours, avant l'inscription au registre.",
    schema: { type: "object", properties: { casGraves: CHAMPS_ENTREE.casGraves }, required: ["casGraves"] },
    appeler: (a) => sstAlerteGrave(liste(a.casGraves)),
  },
  {
    nom: "sst.suiviCocher",
    module: "sst",
    categorie: "interne",
    description: "Coche (date AAAA-MM-JJ) ou décoche (date vide) un point de la liste de suivi CNESST d'une entrée (clés : Réglages de Santé-sécurité, voir sst.entree).",
    schema: { type: "object", properties: { id: S.id("Entrée du registre"), cle: S.texte("Clé du point de suivi"), date: S.date("Date cochée ; vide = décocher") }, required: ["id", "cle"] },
    appeler: (a) => sstSuiviCocher(str(a.id), str(a.cle), strOu(a.date) ?? null),
  },
  {
    nom: "sst.enqueteCreer",
    module: "sst",
    categorie: "interne",
    description: "Ouvre une enquête interne sur une entrée du registre (registreId) ou un accident de véhicule (accidentId). Responsables seulement.",
    schema: { type: "object", properties: { registreId: S.id("Entrée du registre"), accidentId: S.id("Accident de véhicule") } },
    appeler: (a) => sstEnqueteCreer({ registreId: strOu(a.registreId) ?? null, accidentId: strOu(a.accidentId) ?? null }),
  },
  {
    nom: "sst.enqueteModifier",
    module: "sst",
    categorie: "interne",
    description:
      "Complète une enquête : faits, causes, correctifs. Chaque correctif (description, responsableId = membre, echeance, faitLe) crée ou met à jour une tâche assignée. Correctif existant = donner son id ; sans id = nouveau. Un correctif ne se retire pas. Enquête signée : correctifs seulement.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Enquête"),
        faits: S.texte("Faits"),
        causesTache: S.texte("Causes liées à la tâche, à l'outil ou au matériel"),
        causesOrganisation: S.texte("Causes liées au lieu, à l'organisation ou à la formation"),
        correctifs: {
          type: "array",
          description: "Correctifs",
          items: {
            type: "object",
            properties: { id: S.id("Correctif existant"), description: S.texte("Description"), responsableId: S.id("Responsable (utilisateur)"), echeance: S.date("Échéance"), faitLe: S.date("Fait le") },
          },
        },
      },
      required: ["id"],
    },
    exemple: { id: "…", faits: "…", correctifs: [{ description: "Poser un antidérapant sur les marches", responsableId: "…", echeance: "2026-12-18" }] },
    appeler: (a) => {
      const m: Record<string, unknown> = {};
      for (const k of ["faits", "causesTache", "causesOrganisation"]) if (a[k] !== undefined) m[k] = a[k] === null ? null : str(a[k]);
      if (Array.isArray(a.correctifs)) m.correctifs = a.correctifs;
      return sstEnqueteModifier(str(a.id), m as ModifEnquete);
    },
  },
  {
    nom: "sst.enqueteSigner",
    module: "sst",
    categorie: "interne",
    description: "Signature de l'enquêteur (nom + image PNG en data URL) : fige faits et causes.",
    schema: { type: "object", properties: { id: S.id("Enquête"), nom: S.texte("Nom de l'enquêteur"), image: S.texte("Signature : data:image/png;base64,…") }, required: ["id", "nom", "image"] },
    appeler: (a) => sstEnqueteSigner(str(a.id), str(a.nom), str(a.image)),
  },
];
