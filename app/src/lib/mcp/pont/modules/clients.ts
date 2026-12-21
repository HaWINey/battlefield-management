/**
 * Pont MCP — module Clients (app/(app)/clients/actions.ts). Voir modules/leads.ts pour le modèle.
 *  - updateClient remplace TOUS les champs du formulaire ET TOUS les contacts : on relit la fiche et on fusionne
 *    (comme updateLead), sinon une modification partielle effacerait le reste.
 *  - lecture : historique complet de « Notes et appels » (get_client n'en donne que les 15 dernières).
 */
import {
  addClientActivity,
  apercuSuppressionClient,
  createClient,
  deleteClient,
  setClientAttente,
  setClientPriorite,
  setClientResponsable,
  setClientSuivi,
  updateClient,
  updateClientRdv,
  updateClientStatut,
  nouveauProjetClient,
} from "@/app/(app)/clients/actions";
import { ETAPES_RETOUR_CLIENT } from "@/lib/clients/nouveau-projet";
import { prismaOrg } from "@/lib/organisation/db";
import type { ActivityType } from "@prisma/client";
import { S, exigerRole, fd, nombre, str, strOu, type ActionMcp } from "../types";

const TYPES_CLIENT = ["RESIDENTIEL", "COMMERCIAL", "INSTITUTIONNEL"] as const;
const TYPES_ACTIVITE = ["NOTE", "APPEL", "COURRIEL", "REUNION", "CONVERSION", "AUTRE"] as const;

const CHAMPS_CLIENT = {
  name: S.texte("Nom du client"),
  type: S.choix(TYPES_CLIENT, "Type (défaut RESIDENTIEL)"),
  email: S.texte("Courriel"),
  phone: S.texte("Téléphone"),
  address: S.texte("Adresse"),
  city: S.texte("Ville"),
  postalCode: S.texte("Code postal"),
  notes: S.texte("Notes"),
  contacts: {
    type: "array",
    description: "Contacts (REMPLACE la liste ; le premier = principal). Chaque contact : { nom, lien: PRINCIPAL|CONJOINT|AUTRE, email?, telephone? }",
    items: { type: "object", properties: { nom: { type: "string" }, lien: { type: "string" }, email: { type: "string" }, telephone: { type: "string" } }, required: ["nom"] },
  },
};

type Contact = { nom: string; lien: string; email: string | null; telephone: string | null };

const contactsDe = (v: unknown): Contact[] =>
  Array.isArray(v)
    ? v
        .map((c: Record<string, unknown>) => ({ nom: str(c.nom), lien: str(c.lien) || "PRINCIPAL", email: strOu(c.email) ?? null, telephone: strOu(c.telephone) ?? null }))
        .filter((c) => c.nom)
    : [];

function formulaireClient(v: Record<string, unknown>, contacts: Contact[]): FormData {
  return fd({
    name: str(v.name),
    type: str(v.type) || "RESIDENTIEL",
    email: str(v.email),
    phone: str(v.phone),
    address: str(v.address),
    city: str(v.city),
    postalCode: str(v.postalCode),
    notes: str(v.notes),
    contactsJson: JSON.stringify(contacts),
  });
}

export const ACTIONS_CLIENTS: ActionMcp[] = [
  {
    nom: "clients.createClient",
    module: "clients",
    categorie: "interne",
    description: "Crée un client (coordonnées, notes, contacts). N'envoie rien.",
    schema: { type: "object", properties: CHAMPS_CLIENT, required: ["name"] },
    appeler: (a) => createClient(formulaireClient(a, contactsDe(a.contacts))),
  },
  {
    nom: "clients.updateClient",
    module: "clients",
    categorie: "interne",
    description: "Modifie un client : seuls les champs fournis changent (les autres sont relus et gardés). `contacts`, s'il est fourni, remplace la liste ; sinon les contacts actuels sont gardés.",
    schema: { type: "object", properties: { id: S.id("Client"), ...CHAMPS_CLIENT }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const c = await (await prismaOrg()).db.client.findUnique({ where: { id }, include: { contacts: { orderBy: { ordre: "asc" } } } });
      if (!c) return { ok: false, error: "Client introuvable." };
      const fusion: Record<string, unknown> = { name: c.name, type: c.type, email: c.email, phone: c.phone, address: c.address, city: c.city, postalCode: c.postalCode, notes: c.notes };
      for (const k of Object.keys(CHAMPS_CLIENT)) if (k !== "contacts" && a[k] !== undefined) fusion[k] = a[k];
      const contacts = a.contacts !== undefined ? contactsDe(a.contacts) : c.contacts.map((x) => ({ nom: x.nom, lien: x.lien, email: x.email, telephone: x.telephone }));
      return updateClient(id, formulaireClient(fusion, contacts));
    },
  },
  {
    nom: "clients.apercuSuppressionClient",
    module: "clients",
    categorie: "lecture",
    description: "Ce que la suppression d'un client emporterait (projets, devis, documents, tâches… supprimés en cascade ; leads détachés) et ce qui la bloque (factures). À consulter AVANT clients.deleteClient.",
    schema: { type: "object", properties: { id: S.id("Client") }, required: ["id"] },
    appeler: async (a) => (await apercuSuppressionClient(str(a.id))) ?? { ok: false, error: "Client introuvable." },
  },
  {
    nom: "clients.deleteClient",
    outil: "client_supprimer",
    module: "clients",
    categorie: "suppression",
    description:
      "Supprime DÉFINITIVEMENT un client ET en cascade ses projets, devis, documents et photos (fichiers effacés du disque), activités, contacts, tâches, fiches de mesures… ; ses leads sont détachés. Refusé s'il a des factures. Voir clients.apercuSuppressionClient avant.",
    schema: { type: "object", properties: { id: S.id("Client") }, required: ["id"] },
    appeler: (a) => deleteClient(str(a.id)),
  },
  {
    nom: "clients.updateClientRdv",
    module: "clients",
    categorie: "interne",
    description: "Fixe, déplace ou retire (rdvAt vide) le RDV saisi sur la fiche du client. Les rappels automatiques au client (24 h et 2 h avant) sont replanifiés ou annulés ; aucun message n'est envoyé tout de suite.",
    schema: { type: "object", properties: { id: S.id("Client"), rdvAt: S.dateHeure("Date et heure du RDV ; vide = aucun") }, required: ["id"] },
    appeler: (a) => updateClientRdv(str(a.id), strOu(a.rdvAt) ?? null),
  },
  {
    nom: "clients.updateClientStatut",
    module: "clients",
    categorie: "interne",
    description: "Change le statut du client.",
    schema: { type: "object", properties: { id: S.id("Client"), statut: S.choix(["PROSPECT", "SOUMISSION_A_FAIRE", "ACTIF", "INACTIF", "PERDU"], "Statut") }, required: ["id", "statut"] },
    appeler: (a) => updateClientStatut(str(a.id), str(a.statut)),
  },
  {
    nom: "clients.nouveauProjetClient",
    module: "clients",
    categorie: "interne",
    description: "Ancien client, nouveau projet : remet le client dans le tableau des leads (nouveau lead relié à sa fiche, nom, téléphone, adresse et contacts repris) pour une nouvelle soumission ; sa signature ouvrira un nouveau projet. Refusé s'il a déjà un lead ouvert (l'id de ce lead est renvoyé). N'envoie rien au client.",
    schema: { type: "object", properties: { id: S.id("Client"), description: S.texte("Le nouveau projet en quelques mots (facultatif)"), stage: S.choix(ETAPES_RETOUR_CLIENT, "Colonne de départ (défaut SOUMISSION_A_FAIRE)") }, required: ["id"] },
    appeler: (a) => nouveauProjetClient(str(a.id), { description: strOu(a.description) ?? null, stage: strOu(a.stage) ?? null }),
  },
  {
    nom: "clients.addClientActivity",
    module: "clients",
    categorie: "interne",
    description: "Ajoute une entrée au fil « Notes et appels » du client (NOTE, APPEL, COURRIEL, REUNION…). N'envoie rien.",
    schema: { type: "object", properties: { id: S.id("Client"), contenu: S.texte("Contenu"), type: S.choix(TYPES_ACTIVITE, "Type (défaut NOTE)") }, required: ["id", "contenu"] },
    appeler: (a) => addClientActivity(str(a.id), fd({ contenu: str(a.contenu), type: str(a.type) || "NOTE" })),
  },
  {
    nom: "clients.setClientResponsable",
    module: "clients",
    categorie: "interne",
    description: "Change le responsable du client (userId vide = personne) ; la tâche de suivi ouverte le suit. Laisse une ligne dans « Notes et appels ».",
    schema: { type: "object", properties: { id: S.id("Client"), userId: S.id("Membre de l'équipe ; vide = personne") }, required: ["id"] },
    appeler: (a) => setClientResponsable(str(a.id), strOu(a.userId) ?? null),
  },
  {
    nom: "clients.setClientAttente",
    module: "clients",
    categorie: "interne",
    description: "Marque le client « en attente de » CLIENT, FOURNISSEUR ou NOUS (avec une note courte), ou retire l'attente (de vide). Laisse une ligne dans « Notes et appels ».",
    schema: { type: "object", properties: { id: S.id("Client"), de: S.choix(["CLIENT", "FOURNISSEUR", "NOUS", ""], "Qui on attend ; vide = plus d'attente"), note: S.texte("Note (300 caractères max)") }, required: ["id"] },
    appeler: (a) => setClientAttente(str(a.id), (str(a.de) || null) as "CLIENT" | "FOURNISSEUR" | "NOUS" | null, strOu(a.note) ?? null),
  },
  {
    nom: "clients.setClientPriorite",
    module: "clients",
    categorie: "interne",
    description: "Change la priorité du client (NORMALE, HAUTE, CHAUD). Laisse une ligne dans « Notes et appels ».",
    schema: { type: "object", properties: { id: S.id("Client"), priorite: S.choix(["NORMALE", "HAUTE", "CHAUD"], "Priorité") }, required: ["id", "priorite"] },
    appeler: (a) => setClientPriorite(str(a.id), str(a.priorite) as "NORMALE" | "HAUTE" | "CHAUD"),
  },
  {
    nom: "clients.setClientSuivi",
    module: "clients",
    categorie: "interne",
    description: "Fixe le prochain suivi du client (« rappeler le… ») : crée ou déplace la tâche « 📞 Suivi client » du responsable ; le vide = suivi retiré (tâche marquée faite). N'envoie rien au client.",
    schema: { type: "object", properties: { id: S.id("Client"), le: S.dateHeure("Date du suivi ; vide = retirer"), note: S.texte("Note") }, required: ["id"] },
    appeler: (a) => setClientSuivi(str(a.id), strOu(a.le) ?? null, strOu(a.note) ?? null),
  },

  // ── Lecture ───────────────────────────────────────────────────────────────
  {
    nom: "clients.historique",
    module: "clients",
    categorie: "lecture",
    description:
      "Historique « Notes et appels » d'un client, plus long que get_client (15 dernières) : type, contenu, auteur, date, avec les activités de ses projets en option. Pagination par `avant` (date de la plus ancienne entrée reçue).",
    schema: {
      type: "object",
      properties: {
        id: S.id("Client"),
        type: S.choix(TYPES_ACTIVITE, "Seulement ce type"),
        avecProjets: S.bool("Inclure les activités des projets du client"),
        avant: S.dateHeure("Entrées plus anciennes que cette date (pagination)"),
        limite: S.nombre("Nombre max (défaut 50, max 50)"),
      },
      required: ["id"],
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const id = str(a.id);
      const { db } = await prismaOrg();
      const client = await db.client.findUnique({ where: { id }, select: { id: true, name: true } });
      if (!client) return { ok: false, error: "Client introuvable." };
      const avant = strOu(a.avant) ? new Date(str(a.avant)) : null;
      const activites = await db.activity.findMany({
        where: {
          ...(a.avecProjets === true ? { OR: [{ clientId: id }, { project: { clientId: id } }] } : { clientId: id }),
          ...(strOu(a.type) ? { type: str(a.type) as ActivityType } : {}),
          ...(avant && !Number.isNaN(avant.getTime()) ? { createdAt: { lt: avant } } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: Math.min(50, Math.max(1, nombre(a.limite) ?? 50)),
        select: { id: true, type: true, contenu: true, createdAt: true, user: { select: { name: true } }, project: { select: { id: true, name: true } } },
      });
      return {
        client,
        activites: activites.map((x) => ({ id: x.id, type: x.type, le: x.createdAt, auteur: x.user?.name ?? null, projet: x.project, contenu: x.contenu.slice(0, 2000) })),
      };
    },
  },
];
