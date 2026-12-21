/**
 * Pont MCP — module Rendus IA (lot 2 multi-soumissions) : lancer un rendu depuis une photo déjà au dossier, le retoucher,
 * l'enregistrer, le classer (planche, nom, ordre), le retirer, choisir le « rendu final » d'une estimation ou d'un projet,
 * et VOIR les images (clé `_images`, envoyée en blocs image par le serveur MCP : 4 au plus, 1024 px, JPEG q80).
 * Actions : app/(app)/rendus/actions.ts (logique dans lib/rendus/). Liens : adresses INTERNES du CRM (session requise).
 */
import {
  choisirRenduFinalAction,
  enregistrerRenduIa,
  lancerRenduPhoto,
  rattacherRenduPlanche,
  renommerRendu,
  reordonnerRendusPlanche,
  retirerRendu,
  retoucherRenduIa,
} from "@/app/(app)/rendus/actions";
import { choisirRendus } from "@/app/(app)/estimations/actions";
import { prismaOrg } from "@/lib/organisation/db";
import { rendusDuClient, rendusDuDossier, rendusDuLead, type RenduDossier } from "@/lib/rendus/lister";
import { rendusDuProjet } from "@/lib/rendus/final";
import { ordreAvecFinal } from "@/lib/rendus/regles";
import { imageRenduTemporaire, lienDocument, lienPdfSoumission, lienRenduTemporaire, voirDocuments, voirPagesSoumission } from "@/lib/rendus/voir";
import { MODELES } from "@/lib/modeles-rendu";
import { S, exigerRole, liste, str, strOu, type ActionMcp } from "../types";

const TACHES = Object.keys(MODELES);
const ROLES_LECTURE = ["ADMIN", "OFFICE"] as const;

/** Résultat d'un rendu (lancé ou retouché) + l'image elle-même pour que Claude la voie. */
async function avecImage(r: unknown) {
  const x = r as { ok?: boolean; rendu?: string };
  if (!x?.ok || !x.rendu) return r;
  const img = await imageRenduTemporaire(x.rendu, "Rendu IA (temporaire)").catch(() => null);
  return { ...x, lien: lienRenduTemporaire(x.rendu), aEnregistrer: "Rendu TEMPORAIRE (7 jours) : rendus.enregistrer pour le garder au dossier.", ...(img ? { _images: [img] } : {}) };
}

const sortie = (r: RenduDossier, finals: Map<string, string[]>) => ({
  id: r.id, nom: r.nom, createdAt: r.createdAt, leadId: r.leadId, clientId: r.clientId, lien: lienDocument(r.id),
  ...(finals.has(r.id) ? { renduFinalDe: finals.get(r.id) } : {}),
});

export const ACTIONS_RENDUS: ActionMcp[] = [
  {
    nom: "rendus.lister",
    outil: "rendus_lister",
    module: "rendus",
    categorie: "lecture",
    description:
      "Rendus IA enregistrés d'un dossier : par clientId (les siens + ceux de ses leads), leadId, estimationId ou projectId. Pour chacun : id, nom, date, lien interne (ouvre l'image avec une session du CRM) et `renduFinalDe` (estimations / projets dont c'est le rendu final). Les rendus finaux viennent en premier. Avec estimationId : aussi renduIds (joints au PDF, dans l'ordre) et renduFinalId ; avec projectId : renduFinalId. Voir les images : rendus.voir.",
    schema: { type: "object", properties: { clientId: S.id("Client"), leadId: S.id("Lead"), estimationId: S.id("Estimation"), projectId: S.id("Projet") } },
    appeler: async (a) => {
      await exigerRole(...ROLES_LECTURE);
      const { db } = await prismaOrg();
      let rendus: RenduDossier[];
      let extra: Record<string, unknown> = {};
      let dossier: { leadId: string | null; clientId: string | null };
      if (strOu(a.estimationId)) {
        const e = await db.estimate.findUnique({ where: { id: str(a.estimationId) }, select: { leadId: true, clientId: true, renduIds: true, renduFinalId: true } });
        if (!e) return { ok: false, error: "Estimation introuvable." };
        const clientId = e.clientId ?? (e.leadId ? (await db.lead.findUnique({ where: { id: e.leadId }, select: { clientId: true } }))?.clientId ?? null : null);
        dossier = { leadId: e.leadId, clientId };
        rendus = await rendusDuDossier(dossier);
        extra = { renduIds: e.renduIds, renduFinalId: e.renduFinalId };
      } else if (strOu(a.projectId)) {
        const p = await db.project.findUnique({ where: { id: str(a.projectId) }, select: { leadId: true, clientId: true, renduFinalId: true } });
        if (!p) return { ok: false, error: "Projet introuvable." };
        dossier = { leadId: p.leadId, clientId: p.clientId };
        rendus = await rendusDuProjet(str(a.projectId));
        extra = { renduFinalId: p.renduFinalId };
      } else if (strOu(a.leadId)) {
        const l = await db.lead.findUnique({ where: { id: str(a.leadId) }, select: { id: true, clientId: true } });
        if (!l) return { ok: false, error: "Lead introuvable." };
        dossier = { leadId: l.id, clientId: null };
        rendus = await rendusDuLead(l.id);
      } else if (strOu(a.clientId)) {
        const c = await db.client.findUnique({ where: { id: str(a.clientId) }, select: { id: true } });
        if (!c) return { ok: false, error: "Client introuvable." };
        dossier = { leadId: null, clientId: c.id };
        rendus = await rendusDuClient(c.id);
      } else return { ok: false, error: "Donner clientId, leadId, estimationId ou projectId." };

      // Rendus finaux des estimations et projets du dossier (client : aussi ceux de ses leads).
      const leadIds = dossier.clientId ? (await db.lead.findMany({ where: { clientId: dossier.clientId }, select: { id: true } })).map((l) => l.id) : [];
      if (dossier.leadId) leadIds.push(dossier.leadId);
      const ou = [...(dossier.clientId ? [{ clientId: dossier.clientId }] : []), ...(leadIds.length ? [{ leadId: { in: leadIds } }] : [])];
      const finals = new Map<string, string[]>();
      if (ou.length) {
        const [est, proj] = await Promise.all([
          db.estimate.findMany({ where: { OR: ou, renduFinalId: { not: null } }, select: { id: true, titre: true, renduFinalId: true } }),
          db.project.findMany({ where: { OR: ou, renduFinalId: { not: null } }, select: { id: true, name: true, renduFinalId: true } }),
        ]);
        for (const x of est) finals.set(x.renduFinalId!, [...(finals.get(x.renduFinalId!) ?? []), `estimation ${x.id} (${x.titre})`]);
        for (const x of proj) finals.set(x.renduFinalId!, [...(finals.get(x.renduFinalId!) ?? []), `projet ${x.id} (${x.name})`]);
      }
      const ordre = ordreAvecFinal(rendus, typeof extra.renduFinalId === "string" ? [extra.renduFinalId] : [...finals.keys()]);
      return { ok: true, nombre: rendus.length, rendus: ordre.slice(0, 60).map((r) => sortie(r, finals)), ...extra };
    },
  },
  {
    nom: "rendus.voir",
    outil: "rendus_voir",
    module: "rendus",
    categorie: "lecture",
    description:
      "VOIR des images du CRM : 1 à 4 documents par id (rendus IA enregistrés OU photos du dossier : leads, clients, projets, fiches de mesures). Les images sont renvoyées réduites (1024 px) pour que tu les regardes, avec le lien interne de chacune. Un rendu temporaire se voit dans la réponse de rendus.lancer / rendus.retoucher.",
    schema: { type: "object", properties: { ids: S.liste("Ids des documents (4 au plus)") }, required: ["ids"] },
    appeler: async (a) => {
      await exigerRole(...ROLES_LECTURE);
      return voirDocuments(liste(a.ids));
    },
  },
  {
    nom: "rendus.voirSoumission",
    outil: "soumission_voir_pages",
    module: "rendus",
    categorie: "lecture",
    description:
      "VOIR les pages du PDF d'une soumission (id ou numéro SOU-…) en images, 4 pages au plus par appel (`pages`, ex. [1,2] ; sans `pages` : les premières). Renvoie aussi le nombre de pages et le lien interne du PDF.",
    schema: { type: "object", properties: { quoteId: S.id("Soumission (id ou numéro)"), pages: { type: "array", items: { type: "number" }, description: "Numéros de pages (1 = première), 4 au plus" } }, required: ["quoteId"] },
    appeler: async (a) => {
      await exigerRole(...ROLES_LECTURE);
      const cle = str(a.quoteId);
      const q = await (await prismaOrg()).db.quote.findFirst({ where: { OR: [{ id: cle }, { numero: cle }] }, select: { id: true } });
      if (!q) return { ok: false, error: `Soumission ${cle} introuvable.` };
      const r = await voirPagesSoumission(q.id, a.pages);
      return r.ok ? r : { ...r, lienPdf: lienPdfSoumission(q.id) };
    },
  },
  {
    nom: "rendus.lancer",
    outil: "rendu_lancer",
    module: "rendus",
    categorie: "interne",
    description:
      `Lance un rendu IA à partir d'une photo DÉJÀ au dossier (photoId = Document image du lead, client ou projet : voir get_client / fichiers ; aucun téléversement). prompt = critères (« armoires shaker blanches, comptoir quartz »). tache : ${TACHES.join(", ")} (défaut renovation) ; qualite « haute » = modèle pro (plus cher). Coûte du crédit IA : mêmes limites par heure, budget mensuel et réserve que l'écran. Le rendu revient en IMAGE (temporaire 7 jours) : le regarder, le retoucher (rendus.retoucher) puis l'enregistrer (rendus.enregistrer).`,
    schema: {
      type: "object",
      properties: { photoId: S.id("Document photo (image) au dossier"), prompt: S.texte("Critères du rendu"), tache: S.choix(TACHES, "Type de rendu"), qualite: S.choix(["normale", "haute"], "Qualité (défaut normale)") },
      required: ["photoId"],
    },
    appeler: async (a) => avecImage(await lancerRenduPhoto({ photoId: str(a.photoId), prompt: str(a.prompt), tache: strOu(a.tache), qualite: strOu(a.qualite) })),
  },
  {
    nom: "rendus.retoucher",
    outil: "rendu_retoucher",
    module: "rendus",
    categorie: "interne",
    description:
      "Retouche un rendu avec une consigne en texte (seulement ce qui change, 3 à 500 caractères : « rends les armoires plus foncées »). `rendu` = nom du rendu TEMPORAIRE (réponse de rendus.lancer / retoucher) : même modèle, photo d'origine gardée ; OU `documentId` = rendu déjà enregistré (il devient la référence). Crée une NOUVELLE version temporaire, renvoyée en image ; rien n'est écrasé. Coûte comme un rendu.",
    schema: { type: "object", properties: { rendu: S.texte("Nom du rendu temporaire (<uuid>.jpg)"), documentId: S.id("OU rendu enregistré (Document)"), consigne: S.texte("Le changement voulu") }, required: ["consigne"] },
    appeler: async (a) => avecImage(await retoucherRenduIa({ rendu: strOu(a.rendu), documentId: strOu(a.documentId), consigne: str(a.consigne) })),
  },
  {
    nom: "rendus.enregistrer",
    outil: "rendu_enregistrer",
    module: "rendus",
    categorie: "interne",
    description:
      "Enregistre un rendu TEMPORAIRE dans le dossier d'UN lead, client OU projet (« Rendus IA › … ») : il devient un document (id renvoyé) qu'on peut joindre à une soumission ou choisir comme rendu final. piece = légende (« Cuisine ») ; plancheId = l'attacher aussi à une planche de matériaux du même dossier.",
    schema: {
      type: "object",
      properties: { rendu: S.texte("Nom du rendu temporaire (<uuid>.jpg)"), leadId: S.id("Lead"), clientId: S.id("Client"), projectId: S.id("Projet"), piece: S.texte("Pièce / légende (60 car.)"), plancheId: S.id("Planche de matériaux (facultatif)") },
      required: ["rendu"],
    },
    appeler: (a) => enregistrerRenduIa({ rendu: str(a.rendu), leadId: strOu(a.leadId), clientId: strOu(a.clientId), projectId: strOu(a.projectId), piece: strOu(a.piece), plancheId: strOu(a.plancheId) }),
  },
  {
    nom: "rendus.rattacherPlanche",
    module: "rendus",
    categorie: "interne",
    description: "Attache un rendu enregistré à une planche de matériaux du même dossier (montré sur la page d'avis du client). Retirer : fiches.retirerRenduPlanche.",
    schema: { type: "object", properties: { documentId: S.id("Rendu (Document)"), plancheId: S.id("Planche") }, required: ["documentId", "plancheId"] },
    appeler: (a) => rattacherRenduPlanche(str(a.documentId), str(a.plancheId)),
  },
  {
    nom: "rendus.renommer",
    module: "rendus",
    categorie: "interne",
    description: "Renomme un rendu enregistré (l'extension est gardée). La légende du rendu dans le PDF de la soumission vient de ce nom (« Rendu Cuisine — date » → « Cuisine »).",
    schema: { type: "object", properties: { documentId: S.id("Rendu (Document)"), nom: S.texte("Nouveau nom") }, required: ["documentId", "nom"] },
    appeler: (a) => renommerRendu(str(a.documentId), str(a.nom)),
  },
  {
    nom: "rendus.reordonner",
    module: "rendus",
    categorie: "interne",
    description:
      "Réordonne des rendus : `estimationId` + ids = rendus joints à la soumission, dans l'ordre du PDF (liste COMPLÈTE, 4 au plus, même règle que estimations.choisirRendus ; le rendu final reste premier à la génération) ; OU `plancheId` + ids = ordre des rendus d'une planche (ids déjà sur la planche).",
    schema: { type: "object", properties: { estimationId: S.id("Estimation"), plancheId: S.id("Planche"), ids: S.liste("Ids des rendus, dans l'ordre voulu") }, required: ["ids"] },
    appeler: async (a) => {
      if (strOu(a.estimationId)) return choisirRendus(str(a.estimationId), liste(a.ids));
      if (strOu(a.plancheId)) return reordonnerRendusPlanche(str(a.plancheId), liste(a.ids));
      return { ok: false, error: "Donner estimationId ou plancheId." };
    },
  },
  {
    nom: "rendus.choisirFinal",
    outil: "rendu_final_choisir",
    module: "rendus",
    categorie: "interne",
    description:
      "Choisit le « rendu final » d'une estimation (estimationId : il passe EN PREMIER dans le PDF de la soumission, ajouté aux rendus joints) ou d'un projet (projectId). documentId vide = l'enlever. Rendus du dossier seulement. À la signature, le rendu final de l'estimation devient celui du projet s'il n'en a pas.",
    schema: { type: "object", properties: { estimationId: S.id("Estimation"), projectId: S.id("Projet"), documentId: S.id("Rendu (Document) ; vide = enlever") } },
    appeler: async (a) => {
      const cible = strOu(a.estimationId) ? { estimationId: str(a.estimationId) } : strOu(a.projectId) ? { projectId: str(a.projectId) } : null;
      if (!cible) return { ok: false, error: "Donner estimationId ou projectId." };
      return choisirRenduFinalAction(cible, strOu(a.documentId) ?? null);
    },
  },
  {
    nom: "rendus.retirer",
    module: "rendus",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT un rendu IA enregistré : retiré des planches, des rendus joints aux soumissions à venir et des rendus finaux, puis le fichier est effacé (un PDF déjà généré ne change pas).",
    schema: { type: "object", properties: { documentId: S.id("Rendu (Document)") }, required: ["documentId"] },
    appeler: (a) => retirerRendu(str(a.documentId)),
  },
];
