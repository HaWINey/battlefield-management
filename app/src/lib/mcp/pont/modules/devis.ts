/**
 * Pont MCP — module devis (plan 18) : app/(app)/devis/actions.ts et app/(app)/devis/ia/actions.ts.
 * Voir modules/leads.ts pour le modèle.
 *
 * - updateQuote remplace TOUS les champs et TOUTES les lignes : on relit le devis et on fusionne (devis.modifierLigne /
 *   devis.ajouterLigne : une seule ligne, fusion pure dans lib/devis-lignes.ts).
 * - setQuoteStatus vers ENVOYE démarre les suivis automatiques du lead (textos J+2/5/10) : entrée « sortant » à part.
 * - L'envoi au client (lib/actions/send-quote.ts, sendQuoteToClient) : même effet que l'outil MCP send_quote (même
 *   signature quoteId, viaEmail, viaSms) ; catalogué pour la couverture, par l'action de l'interface (rôle + audit).
 * - Brouillons IA (SoumissionDraft) : objets JSON renvoyés par devis.iaAnalyserSoumission / iaEstimerSoumission et à
 *   repasser tels quels (draft, details, markup) aux entrées suivantes.
 */
import { lireAffichagePrix } from "@/lib/soumission-affichage-prix";
import { annulerBrouillon, annulerSoumissionSignee, createQuote, deleteQuote, marquerSigneeSurPapier, modifierAffichagePrixDevis, modifierNotesDevis, modifierTitreDevis, reglerRabaisSignatureDevis, regenererSoumissionDevis, setQuoteStatus, updateQuote, type QuoteLineInput } from "@/app/(app)/devis/actions";
import { CONCEPTION, GARANTIE, choixMcp } from "@/lib/mcp/choix-soumission";
import { configurerOptionsDevis } from "@/app/(app)/devis/options-actions";
import { fusionnerLignesDevis, refusModificationLignes, type OperationLigneDevis } from "@/lib/devis-lignes";
import {
  analyserSoumission,
  creerProjetGantt,
  estimerSoumissionAction,
  genererSoumission,
  getLeadsForSoumission,
  modifierSoumissionAction,
  regenererSoumission,
} from "@/app/(app)/devis/ia/actions";
import { sendQuoteToClient } from "@/lib/actions/send-quote";
import { resumeVuesSoumission } from "@/lib/soumission-vues";
import { prismaOrg } from "@/lib/organisation/db";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import type { EstimationDetail } from "@/lib/soumission-estimate";
import type { QuoteStatus } from "@prisma/client";
import { S, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";

const TYPES = ["EXTERIEUR", "RENOVATION_INTERIEURE"] as const;
const type = (v: unknown): (typeof TYPES)[number] => (str(v) === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : "EXTERIEUR");

const LIGNES = {
  type: "array",
  description: "Lignes du devis (REMPLACE la liste). Chaque ligne : { description, quantite, prixUnitaire } (prix avant taxes ; TPS/TVQ calculées).",
  items: { type: "object", properties: { description: { type: "string" }, quantite: { type: "number" }, prixUnitaire: { type: "number" } }, required: ["description"] },
};

const lignesDe = (v: unknown): QuoteLineInput[] =>
  Array.isArray(v)
    ? v.map((l: Record<string, unknown>) => ({ description: str(l.description), quantite: nombre(l.quantite) ?? 1, prixUnitaire: nombre(l.prixUnitaire) ?? 0 })).filter((l) => l.description)
    : [];

const BROUILLON = S.objet("Brouillon de soumission (SoumissionDraft) tel que renvoyé par devis.iaAnalyserSoumission / devis.iaEstimerSoumission / devis.lireBrouillonIa (client, projet, validite, structure, options[], inclusions, exclusions, hypotheses, echeancier, debutProbable, forfait, notes, avertissements, totaux ; choix avant de générer : garantie2ans, versements = modalités de paiement en % [20,80] / [30,30,40]…, recommandee = numéro de l'option mise de l'avant)");
const DETAILS = { type: "array", items: { type: "object" }, description: "Détails d'estimation (EstimationDetail[]) renvoyés avec le brouillon (mode estimation) ; vide ou absent sinon" };
const objet = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const detailsDe = (v: unknown): EstimationDetail[] | null => (v == null || v === "" ? null : objet<EstimationDetail[]>(v));

/** Saisie de « Signée sur papier » depuis les arguments MCP. */
const saisiePapier = (a: Record<string, unknown>, envoyerCourriel: boolean) => ({
  nom: str(a.nom),
  date: strOu(a.date),
  photoDocumentId: strOu(a.photoDocumentId),
  optionIds: Array.isArray(a.optionIds) ? a.optionIds.map(String) : null,
  envoyerCourriel,
});

const AFFICHAGE_PRIX = { type: "string", enum: ["AVANT_TAXES", "TAXES_INCLUSES", "LES_DEUX", ""], description: "Prix de chaque option sur la page de signature : AVANT_TAXES, TAXES_INCLUSES ou LES_DEUX ; vide = réglage de l'entreprise" };

/** Relit les lignes, applique les opérations (fusion pure), puis réécrit le devis par son action (verrou : BROUILLON). */
async function changerLignes(quoteId: string, ops: OperationLigneDevis[]) {
  await exigerRole("ADMIN", "OFFICE");
  const { db } = await prismaOrg();
  const q = await db.quote.findUnique({ where: { id: quoteId }, include: { lignes: { orderBy: { ordre: "asc" } } } });
  if (!q) return { ok: false, error: "Devis introuvable." };
  const refus = refusModificationLignes(q);
  if (refus) return { ok: false, error: refus };
  const f = fusionnerLignesDevis(q.lignes.map((l) => ({ id: l.id, description: l.description, quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire) })), ops);
  if ("erreur" in f) return { ok: false, error: f.erreur };
  const r = await updateQuote(quoteId, {
    clientId: q.clientId,
    leadId: q.leadId,
    projectId: q.projectId,
    dateValidite: q.dateValidite ? q.dateValidite.toISOString().slice(0, 10) : null,
    notes: q.notes,
    status: q.status,
    lines: f.lignes,
  });
  if (!r.ok) return r;
  // Les lignes sont réécrites : leurs ids changent. On renvoie les nouvelles (ids, montants) et les totaux.
  const apres = await db.quote.findUnique({ where: { id: quoteId }, select: { sousTotal: true, tps: true, tvq: true, total: true, lignes: { orderBy: { ordre: "asc" }, select: { id: true, description: true, quantite: true, prixUnitaire: true, montant: true } } } });
  return {
    ok: true,
    id: quoteId,
    totaux: apres ? { sousTotal: Number(apres.sousTotal), tps: Number(apres.tps), tvq: Number(apres.tvq), total: Number(apres.total) } : null,
    lignes: apres?.lignes.map((l) => ({ id: l.id, description: l.description, quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire), montant: Number(l.montant) })) ?? [],
    note:
      ((await db.estimate.count({ where: { quoteId } })) > 0 ? "Soumission tirée d'une estimation : une regénération refera ces lignes depuis l'estimation (changer l'estimation : estimations.modifierEtRegenerer). " : "") +
      "Le PDF n'est pas refait ici.",
  };
}

export const ACTIONS_DEVIS: ActionMcp[] = [
  {
    nom: "devis.optionsConfigurer",
    module: "devis",
    categorie: "interne",
    description:
      "Plan 24 : rôles des options d'une soumission pour la page de signature, le contrat et les totaux. `lignes` : [{ id (get_quote → lignes[].id), role BASE (toujours incluse) | CHOIX (une seule par `groupe`, ex. « disposition ») | AJOUT (au choix), requiert? (numéros d'options dont AU MOINS UNE doit être retenue, ex. niche → [1, 2]), parDefaut? (pré-cochée, une par groupe) }] ; les lignes non mentionnées gardent leur rôle en vigueur. Toujours MONTRER la classification à l'admin avant d'appeler. Refusé si signée, annulée, refusée ou expirée. Aucun prix ne change ; total du devis = configuration recommandée. PDF refait (même numéro, même lien) seulement pour un brouillon jamais ouvert par le client ; sinon la page de signature et le contrat suivent tout de suite. Un contrat déjà validé redevient « à revalider ». N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        quoteId: S.id("Soumission"),
        lignes: {
          type: "array",
          description: "Rôle de chaque option",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "Ligne (get_quote → lignes[].id)" },
              role: { type: "string", enum: ["BASE", "CHOIX", "AJOUT"], description: "Rôle" },
              groupe: { type: "string", description: "CHOIX : groupe des options exclusives" },
              requiert: { type: "array", items: { type: "number" }, description: "AJOUT : numéros d'options dont au moins une est requise" },
              parDefaut: { type: "boolean", description: "Pré-cochée sur la page de signature" },
            },
            required: ["id", "role"],
          },
        },
      },
      required: ["quoteId", "lignes"],
    },
    appeler: (a) => configurerOptionsDevis(str(a.quoteId), (Array.isArray(a.lignes) ? a.lignes : []) as never),
  },
  {
    nom: "devis.createQuote",
    module: "devis",
    categorie: "interne",
    description:
      "Crée un devis manuel (BROUILLON) avec ses lignes, relié à un client ou à un lead (au moins un). Numéro attribué automatiquement, taxes calculées. N'envoie rien. (Équivaut à l'outil create_quote_draft, mais passe par l'action de l'interface.)",
    schema: {
      type: "object",
      properties: {
        clientId: S.id("Client"),
        leadId: S.id("Lead"),
        projectId: S.id("Projet relié (optionnel)"),
        dateValidite: S.date("Date de validité AAAA-MM-JJ"),
        notes: S.texte("Notes du devis"),
        lignes: LIGNES,
      },
      required: ["lignes"],
    },
    appeler: (a) =>
      createQuote({
        clientId: strOu(a.clientId) ?? null,
        leadId: strOu(a.leadId) ?? null,
        projectId: strOu(a.projectId) ?? null,
        dateValidite: strOu(a.dateValidite) ?? null,
        notes: strOu(a.notes) ?? null,
        status: "BROUILLON",
        lines: lignesDe(a.lignes),
      }),
  },
  {
    nom: "devis.updateQuote",
    module: "devis",
    outil: "devis_modifier",
    categorie: "interne",
    description:
      "Modifie un devis : seuls les champs fournis changent (les autres sont relus et gardés). `lignes`, si fourni, REMPLACE toutes les lignes (totaux et taxes recalculés) : pour changer UNE ligne, devis.modifierLigne. `affichagePrixOptions` (AVANT_TAXES / TAXES_INCLUSES / LES_DEUX, vide = réglage de l'entreprise) choisit le prix montré à côté de chaque option sur la page de signature. Le statut ne change pas ici (devis.setQuoteStatus). REFUSÉ sur une soumission signée (gelée : avenant ou nouvelle soumission ; notes internes : devis.modifierNotes). Changer seulement le projet d'une soumission (signée ou non) vers un autre projet du même client : devis.changerProjet. Attention : le PDF officiel n'est PAS refait ici (ex. nouvelle `dateValidite`) : appeler ensuite regenerer_soumission (soumission BROUILLON jamais ouverte par le client : même numéro, même lien). N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Devis"),
        clientId: S.id("Client"),
        leadId: S.id("Lead"),
        projectId: S.id("Projet (vide = aucun)"),
        dateValidite: S.date("Date de validité AAAA-MM-JJ (vide = aucune)"),
        notes: S.texte("Notes"),
        lignes: LIGNES,
        affichagePrixOptions: AFFICHAGE_PRIX,
      },
      required: ["id"],
    },
    appeler: async (a) => {
      const id = str(a.id);
      const { db } = await prismaOrg();
      const q = await db.quote.findUnique({ where: { id }, include: { lignes: { orderBy: { ordre: "asc" } } } });
      if (!q) return { ok: false, error: "Devis introuvable." };
      // Prix des options sur la page de signature : validé d'abord, écrit par son action (ni statut, ni lien, ni PDF).
      if (a.affichagePrixOptions !== undefined) {
        const lu = lireAffichagePrix(a.affichagePrixOptions);
        if ("erreur" in lu) return { ok: false, error: lu.erreur };
        const r = await modifierAffichagePrixDevis(id, lu.valeur);
        if (!r.ok) return r;
        // Seul champ fourni : rien d'autre n'est réécrit.
        if (Object.keys(a).every((k) => k === "id" || k === "affichagePrixOptions" || a[k] === undefined)) return { ok: true, id, affichagePrixOptions: lu.valeur ?? "réglage de l'entreprise" };
      }
      const garde = (k: string, actuel: string | null) => (a[k] !== undefined ? strOu(a[k]) ?? null : actuel);
      return updateQuote(id, {
        clientId: garde("clientId", q.clientId),
        leadId: garde("leadId", q.leadId),
        projectId: garde("projectId", q.projectId),
        dateValidite: garde("dateValidite", q.dateValidite ? q.dateValidite.toISOString().slice(0, 10) : null),
        notes: garde("notes", q.notes),
        status: q.status,
        lines:
          a.lignes !== undefined
            ? lignesDe(a.lignes)
            : q.lignes.map((l) => ({ description: l.description, quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire) })),
      });
    },
  },
  {
    nom: "devis.affichagePrixOptions",
    module: "devis",
    categorie: "interne",
    description: "Choisit le prix montré à côté de chaque option sur la page publique de signature de CE devis : AVANT_TAXES (« 7 900,00 $ avant taxes »), TAXES_INCLUSES (« 9 083,03 $ taxes incl. ») ou LES_DEUX (avant taxes en gros, taxes incluses en petit dessous) ; vide = réglage de l'entreprise (entreprise.lire → affichagePrixOptions). Ne change ni le statut, ni le lien, ni le PDF, ni le total signé. Refusé sur une soumission signée. Même paramètre sur devis_modifier, generer_soumission et regenerer_soumission.",
    schema: { type: "object", properties: { id: S.id("Devis"), affichagePrixOptions: AFFICHAGE_PRIX }, required: ["id"] },
    appeler: (a) => modifierAffichagePrixDevis(str(a.id), a.affichagePrixOptions === undefined || a.affichagePrixOptions === null ? null : String(a.affichagePrixOptions)),
  },
  {
    nom: "devis.rabaisSignatureEtat",
    module: "devis",
    categorie: "lecture",
    description: "Rabais de signature rapide d'un devis : état (AUCUN, A_L_ENVOI = partira à l'envoi, EN_COURS, TERMINE, ACCORDE, NON_ACCORDE), résumé, choix propre au devis, termes en vigueur, réglage de l'entreprise, début et fin du décompte, rabais accordé à la signature ($ avant taxes).",
    schema: { type: "object", properties: { id: S.id("Devis") }, required: ["id"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { etatRabaisDevis } = await import("@/lib/devis-rabais");
      return (await etatRabaisDevis(str(a.id))) ?? { ok: false, error: "Devis introuvable." };
    },
  },
  {
    nom: "devis.rabaisSignature",
    module: "devis",
    categorie: "argent",
    description: "Règle le rabais de signature rapide d'UN devis non signé (décompte flottant sur la page de signature : le client qui signe avant la fin obtient le rabais, déduit de son total ; après, la page dit que l'offre est terminée et le prix régulier s'applique). `actif` : true = offert, false = aucun rabais pour ce devis, null = réglage de l'entreprise (entreprise.enregistrer → rabaisSignatureActif / Heures / Type / Valeur). `valeur` + `type` (POURCENTAGE du prix avant taxes, ou MONTANT en $ avant taxes), `heures` = délai pour signer. Le décompte part à l'ENVOI de la soumission ; devis déjà envoyé : la fin est recalculée, et `relancer: true` repart le décompte de maintenant. Seuls les champs fournis changent. Ne touche ni au statut, ni au lien, ni au PDF ; n'envoie rien au client. Touche au prix signé : approbation requise. Lire l'état : devis.rabaisSignatureEtat.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Devis"),
        actif: { type: ["boolean", "null"], description: "true = offert ; false = aucun rabais ; null = réglage de l'entreprise" },
        valeur: S.nombre("Valeur du rabais (5 = 5 %, ou 250 = 250 $ avant taxes selon le type)"),
        type: S.choix(["POURCENTAGE", "MONTANT"], "POURCENTAGE (défaut) ou MONTANT"),
        heures: S.nombre("Délai pour signer, en heures (ex. 24, 48)"),
        relancer: { type: "boolean", description: "true = le décompte repart de maintenant (devis déjà envoyé)" },
      },
      required: ["id"],
    },
    appeler: (a) =>
      reglerRabaisSignatureDevis(str(a.id), {
        ...(a.actif !== undefined ? { actif: a.actif === null ? null : a.actif === true } : {}),
        ...(a.valeur !== undefined ? { valeur: a.valeur === null ? null : Number(a.valeur) } : {}),
        ...(a.type !== undefined ? { type: a.type === null ? null : String(a.type) } : {}),
        ...(a.heures !== undefined ? { heures: a.heures === null ? null : Number(a.heures) } : {}),
        ...(a.relancer === true ? { relancer: true } : {}),
      }),
  },
  {
    nom: "devis.modifierTitreDevis",
    module: "devis",
    categorie: "interne",
    description: "Change le titre INTERNE d'un devis (repère, ex. « Option A »). Ne touche ni au numéro, ni aux lignes, ni au PDF. Titre vide = retirer.",
    schema: { type: "object", properties: { id: S.id("Devis"), titre: S.texte("Nouveau titre (vide = aucun)") }, required: ["id"] },
    appeler: (a) => modifierTitreDevis(str(a.id), str(a.titre)),
  },
  {
    nom: "devis.setQuoteStatus",
    module: "devis",
    outil: "devis_changer_statut",
    categorie: "interne",
    description:
      "Change le statut d'un devis vers BROUILLON, REFUSE ou EXPIRE, avec les effets de l'interface : REFUSE / EXPIRE arrêtent les relances de soumission du lead et mettent à jour la soumission ; REFUSE marque le lead PERDU. N'envoie rien au client. Pour ENVOYE : devis.setQuoteStatusEnvoye. ACCEPTE est REFUSÉ ici : un contrat signé sur papier passe par devis.marquerSigneeSurPapier (projet, plan, lead Gagné, comme une signature en ligne). REFUSÉ sur une soumission signée (statut figé) : client qui se désiste = devis.annulerSignee.",
    schema: { type: "object", properties: { id: S.id("Devis"), status: S.choix(["BROUILLON", "REFUSE", "EXPIRE"], "Nouveau statut") }, required: ["id", "status"] },
    appeler: async (a) => {
      const s = str(a.status);
      if (s === "ACCEPTE") return { ok: false, error: "ACCEPTE : utilisez devis.marquerSigneeSurPapier (signature sur papier : projet, plan et lead Gagné comme en ligne)." };
      if (!["BROUILLON", "REFUSE", "EXPIRE"].includes(s)) return { ok: false, error: "Statut invalide (ENVOYE : devis.setQuoteStatusEnvoye)." };
      return setQuoteStatus(str(a.id), s as QuoteStatus);
    },
  },
  {
    nom: "devis.marquerSigneeSurPapier",
    module: "devis",
    categorie: "interne",
    description:
      "Le client a signé la soumission SUR PAPIER : pose la signature (nom, date AAAA-MM-JJ, défaut aujourd'hui, jamais future ; options retenues) puis fait exactement ce que fait la signature en ligne : devis ACCEPTE, lead « Gagné », relances arrêtées, tâche « signée », commission porte-à-porte, conversion Meta, projet et plan générés. AUCUN courriel au client (pour envoyer la confirmation : devis.marquerSigneeSurPapierAvecCourriel). Refusé si la soumission est déjà signée, refusée, annulée, ou si son contrat n'est pas validé (contrat_valider). Soumission à options : `optionIds` obligatoire (sinon la réponse liste les choix, `choix[].ids`). `photoDocumentId` : photo du contrat signé déjà téléversée (facultatif), classée « Contrat ».",
    schema: {
      type: "object",
      properties: {
        id: S.id("Devis"),
        nom: S.texte("Nom du signataire, tel qu'écrit sur le contrat"),
        date: S.date("Date de la signature AAAA-MM-JJ (défaut : aujourd'hui)"),
        optionIds: S.liste("Lignes retenues par le client (get_quote → lignes[].id), soumission à options seulement"),
        photoDocumentId: S.id("Document : photo ou scan du contrat signé (facultatif)"),
      },
      required: ["id", "nom"],
    },
    appeler: (a) => marquerSigneeSurPapier(str(a.id), saisiePapier(a, false)),
  },
  {
    nom: "devis.marquerSigneeSurPapierAvecCourriel",
    module: "devis",
    categorie: "sortant",
    description:
      "Comme devis.marquerSigneeSurPapier (signature sur papier, projet et plan, lead Gagné), ET envoie au client le courriel de confirmation de signature (avec montants : courriel transactionnel permis) ou, sans plan de projet, le remerciement avec sa copie signée.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Devis"),
        nom: S.texte("Nom du signataire, tel qu'écrit sur le contrat"),
        date: S.date("Date de la signature AAAA-MM-JJ (défaut : aujourd'hui)"),
        optionIds: S.liste("Lignes retenues par le client (get_quote → lignes[].id), soumission à options seulement"),
        photoDocumentId: S.id("Document : photo ou scan du contrat signé (facultatif)"),
      },
      required: ["id", "nom"],
    },
    appeler: (a) => marquerSigneeSurPapier(str(a.id), saisiePapier(a, true)),
  },
  {
    nom: "devis.setQuoteStatusEnvoye",
    module: "devis",
    categorie: "sortant",
    description:
      "Marque un devis ENVOYE SANS l'envoyer (ex. remis en main propre) : si le devis est lié à un lead, le lead passe à « Soumission » et les SUIVIS AUTOMATIQUES de soumission (textos J+2/5/10) sont planifiés. Pour envoyer réellement le devis au client : outil send_quote. Refusé sans contrat validé (mêmes règles que send_quote : contrat_apercu puis contrat_valider) et sur une soumission signée.",
    schema: { type: "object", properties: { id: S.id("Devis") }, required: ["id"] },
    appeler: (a) => setQuoteStatus(str(a.id), "ENVOYE"),
  },
  {
    nom: "devis.sendQuoteToClient",
    module: "devis",
    categorie: "sortant",
    description:
      "ENVOIE la soumission au client : courriel (avec le lien de signature) et/ou texto, passe le devis à ENVOYE et démarre les suivis automatiques du lead. Même effet que l'outil send_quote.",
    schema: { type: "object", properties: { quoteId: S.id("Devis"), viaEmail: S.bool("Par courriel (défaut vrai)"), viaSms: S.bool("Par texto (défaut vrai)") }, required: ["quoteId"] },
    appeler: (a) => sendQuoteToClient(str(a.quoteId), { viaEmail: a.viaEmail !== false, viaSms: a.viaSms !== false }),
  },
  {
    nom: "devis.deleteQuote",
    module: "devis",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT un devis, ses lignes, et efface du disque son PDF téléversé et sa signature s'ils ne servent plus ailleurs. REFUSÉ sur une soumission signée (preuve du contrat) : client qui se désiste = devis.annulerSignee.",
    schema: { type: "object", properties: { id: S.id("Devis") }, required: ["id"] },
    appeler: (a) => deleteQuote(str(a.id)),
  },
  {
    nom: "devis.annulerSignee",
    module: "devis",
    categorie: "suppression",
    description:
      "Client qui se désiste APRÈS avoir signé : passe la soumission SIGNÉE à « Refusée » avec les effets du statut (relances de cette soumission arrêtées, lead PERDU s'il n'a pas d'autre soumission envoyée ou signée, commission porte-à-porte annulée). `motif` obligatoire (interne, jamais montré au client), inscrit au journal. La signature, le PDF signé, la copie signée et le contrat signé restent au dossier ; le projet déjà créé n'est pas touché (l'archiver à part). SUPERADMIN seulement. N'envoie rien.",
    schema: { type: "object", properties: { id: S.id("Devis signé"), motif: S.texte("Pourquoi la soumission signée est annulée") }, required: ["id", "motif"] },
    appeler: (a) => annulerSoumissionSignee(str(a.id), str(a.motif)),
  },
  {
    nom: "devis.modifierNotes",
    module: "devis",
    categorie: "interne",
    description: "Change les notes INTERNES d'un devis, même signé (seul champ libre encore modifiable sur une soumission signée, avec le titre : devis.modifierTitreDevis). Ne touche ni aux lignes, ni au statut, ni au PDF. Notes vides = retirer.",
    schema: { type: "object", properties: { id: S.id("Devis"), notes: S.texte("Notes internes (vide = aucune)") }, required: ["id"] },
    appeler: (a) => modifierNotesDevis(str(a.id), strOu(a.notes) ?? null),
  },

  {
    nom: "devis.modifierLigne",
    outil: "devis_modifier_ligne",
    module: "devis",
    categorie: "interne",
    description:
      "Change UNE ligne d'un devis BROUILLON par son id (get_quote → lignes[].id) : description, quantite et/ou prixUnitaire (avant taxes) ; `retirer: true` l'enlève. Les autres lignes restent telles quelles ; totaux et taxes recalculés. Renvoie les lignes à jour (leurs ids CHANGENT après chaque écriture). Refusé si la soumission est envoyée, signée ou annulée. Ne refait pas le PDF. N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Devis"),
        ligneId: S.id("Ligne (get_quote → lignes[].id)"),
        description: S.texte("Nouvelle description"),
        quantite: S.nombre("Nouvelle quantité"),
        prixUnitaire: S.nombre("Nouveau prix unitaire avant taxes"),
        retirer: S.bool("true = retirer la ligne"),
      },
      required: ["id", "ligneId"],
    },
    appeler: (a) =>
      changerLignes(
        str(a.id),
        a.retirer === true
          ? [{ op: "retirer", ligneId: str(a.ligneId) }]
          : [{
              op: "modifier",
              ligneId: str(a.ligneId),
              ...(a.description !== undefined ? { description: String(a.description ?? "") } : {}),
              ...(a.quantite !== undefined ? { quantite: nombre(a.quantite) ?? NaN } : {}),
              ...(a.prixUnitaire !== undefined ? { prixUnitaire: nombre(a.prixUnitaire) ?? NaN } : {}),
            }],
      ),
  },
  {
    nom: "devis.ajouterLigne",
    outil: "devis_ajouter_ligne",
    module: "devis",
    categorie: "interne",
    description:
      "Ajoute UNE ligne à un devis BROUILLON (à la fin, ou juste après `apresLigneId`) sans renvoyer les autres ; totaux et taxes recalculés. Renvoie les lignes à jour (nouveaux ids). Refusé si envoyée, signée ou annulée. Ne refait pas le PDF. N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Devis"),
        description: S.texte("Description"),
        quantite: S.nombre("Quantité (défaut 1)"),
        prixUnitaire: S.nombre("Prix unitaire avant taxes (défaut 0 ; négatif = rabais)"),
        apresLigneId: S.id("Insérer après cette ligne (défaut : à la fin)"),
      },
      required: ["id", "description"],
    },
    appeler: (a) =>
      changerLignes(str(a.id), [{
        op: "ajouter",
        description: str(a.description),
        ...(a.quantite !== undefined ? { quantite: nombre(a.quantite) ?? NaN } : {}),
        ...(a.prixUnitaire !== undefined ? { prixUnitaire: nombre(a.prixUnitaire) ?? NaN } : {}),
        apresLigneId: strOu(a.apresLigneId) ?? null,
      }]),
  },
  {
    nom: "devis.apercuEnvoi",
    outil: "soumission_apercu_envoi",
    module: "devis",
    categorie: "lecture",
    description:
      "Aperçu de l'envoi d'une soumission (page « Aperçu du courriel ») : destinataire, objet et texte du courriel, texte du texto, exactement ce que send_quote enverrait (mêmes viaEmail / viaSms). RIEN n'est envoyé. `html: true` ajoute le HTML du courriel.",
    schema: { type: "object", properties: { quoteId: S.id("Devis (id ou numéro SOU-…)"), viaEmail: S.bool("Par courriel (défaut vrai)"), viaSms: S.bool("Par texto (défaut vrai)"), html: S.bool("Joindre le HTML du courriel") }, required: ["quoteId"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { apercuEnvoiSoumission } = await import("@/lib/soumission-envoi-apercu");
      return apercuEnvoiSoumission(str(a.quoteId), { viaEmail: a.viaEmail !== false, viaSms: a.viaSms !== false, html: a.html === true });
    },
  },

  {
    nom: "devis.pretAEnvoyer",
    module: "devis",
    categorie: "lecture",
    description:
      "À lire AVANT send_quote : panneau « Prêt à envoyer » de la fiche du devis (L4-10). Étapes document (PDF à jour), contrat (validé pour la version courante, même règle que l'envoi), garantie, modalités de paiement, destinataires (courriel, texto, désabonnement STOP) et lien de signature, chacune ok / a_faire / bloquant avec sa phrase ; `bloquants` = ce qui fait refuser l'envoi ; `canaux` = courriel / texto cochés d'office. RIEN n'est envoyé. Aperçu du message : devis.apercuEnvoi.",
    schema: { type: "object", properties: { quoteId: S.id("Devis (id ou numéro SOU-…)") }, required: ["quoteId"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { chargerPretEnvoi } = await import("@/lib/soumissions/pret-envoi");
      const r = await chargerPretEnvoi(str(a.quoteId));
      if (!r) return { ok: false, error: "Devis introuvable." };
      return { ok: true, quoteId: r.quoteId, numero: r.numero, statut: r.statut, premierEnvoiLe: r.premierEnvoiLe, ...r.etat, lienSignature: r.entree.lien };
    },
  },
  {
    nom: "devis.regenererBrouillon",
    module: "devis",
    categorie: "interne",
    description:
      "Bouton « Regénérer » du devis (même effet que l'outil regenerer_soumission) : refait le PDF + DOCX d'une soumission BROUILLON jamais ouverte par le client, depuis l'estimation (ou le brouillon IA) et les champs du devis (date de validité), MÊME numéro SOU et MÊME lien de signature. Choix non fournis = ceux de la génération précédente. Refusé si ENVOYE, signée ou déjà ouverte par le client. N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        quoteId: S.id("Devis"),
        versements: { type: "array", items: { type: "number" }, description: "Modalités de paiement en %, ex. [30, 70]" },
        garantie: GARANTIE,
        conception: CONCEPTION,
        garantie2ans: S.bool("Ancien choix : garantie de 2 ans"),
        dateValidite: S.date("Date de validité AAAA-MM-JJ (posée aussi sur le devis)"),
        recommandee: S.nombre("Numéro de l'option mise de l'avant"),
      },
      required: ["quoteId"],
    },
    appeler: (a) => regenererSoumissionDevis(str(a.quoteId), choixMcp(a)),
  },
  {
    nom: "devis.annulerBrouillon",
    module: "devis",
    categorie: "interne",
    description:
      "Annule (archive) une soumission BROUILLON jamais envoyée, ex. un doublon créé par des corrections : le devis passe EXPIRE marqué « brouillon annulé » (hors statistiques), l'estimation est détachée. NE TOUCHE NI à l'étape du lead NI à ses relances (contrairement à devis.setQuoteStatus REFUSE/EXPIRE). Même effet que l'outil devis_annuler_brouillon.",
    schema: { type: "object", properties: { quoteId: S.id("Devis") }, required: ["quoteId"] },
    appeler: (a) => annulerBrouillon(str(a.quoteId)),
  },

  // ── Soumission IA (/devis/ia) ──────────────────────────────────────────────
  {
    nom: "devis.iaAnalyserSoumission",
    module: "devis",
    categorie: "lecture",
    description:
      "Soumission IA, mode « analyse » (IA payante, OpenRouter) : structure un extrait Excel ou une description (client + options + PRIX déjà connus) en brouillon de soumission. N'enregistre RIEN : renvoie `draft` et le texte du courriel proposé (non envoyé). Les infos du lead comblent les champs client manquants. Suite : devis.iaGenererSoumission.",
    schema: {
      type: "object",
      properties: {
        texte: S.texte("Extrait Excel collé ou description (au moins 20 caractères)"),
        directives: S.texte("Consignes supplémentaires pour l'IA"),
        leadId: S.id("Lead rattaché (optionnel)"),
      },
      required: ["texte"],
    },
    appeler: (a) => analyserSoumission(str(a.texte), strOu(a.directives), strOu(a.leadId) ?? null),
  },
  {
    nom: "devis.iaEstimerSoumission",
    module: "devis",
    categorie: "lecture",
    description:
      "Soumission IA, mode « estimation » (ancien estimateur, IA payante) : l'IA monte les prix (coût interne × markup) depuis une description des travaux. N'enregistre RIEN : renvoie `draft`, `details`, `markup`, `questions` et le courriel proposé (non envoyé). Pour une estimation chiffrée par le catalogue, préférer l'Estimateur V2 (outil estimer / module estimateur).",
    schema: {
      type: "object",
      properties: {
        description: S.texte("Description du projet (travaux, dimensions, accès, gamme…)"),
        directives: S.texte("Consignes supplémentaires"),
        leadId: S.id("Lead rattaché (optionnel)"),
        typeSoumission: S.choix(TYPES, "Type de soumission (fixe le taux de frais fixes)"),
      },
      required: ["description"],
    },
    appeler: (a) => estimerSoumissionAction(str(a.description), strOu(a.directives), strOu(a.leadId) ?? null, strOu(a.typeSoumission) ?? null),
  },
  {
    nom: "devis.iaModifierSoumission",
    module: "devis",
    categorie: "lecture",
    description:
      "Soumission IA : fait modifier un brouillon par l'IA (« enlève l'option 2, ajoute du drainage… », IA payante). N'enregistre RIEN : renvoie le nouveau `draft` et ses `details`. Pour une soumission déjà créée, relire son brouillon par devis.lireBrouillonIa puis enregistrer par devis.iaRegenererSoumission.",
    schema: {
      type: "object",
      properties: {
        draft: BROUILLON,
        details: DETAILS,
        instruction: S.texte("Modification voulue"),
        markup: S.nombre("Markup du brouillon (défaut 1.3)"),
        typeSoumission: S.choix(TYPES, "Type de soumission"),
      },
      required: ["draft", "instruction"],
    },
    appeler: (a) => modifierSoumissionAction(objet<SoumissionDraft>(a.draft), detailsDe(a.details) ?? [], str(a.instruction), nombre(a.markup) ?? 1.3, strOu(a.typeSoumission) ?? null),
  },
  {
    nom: "devis.iaGenererSoumission",
    module: "devis",
    categorie: "interne",
    description:
      "Soumission IA : à partir d'un brouillon, génère le PDF et le DOCX (archivés en Documents) et crée le devis CRM en BROUILLON (une ligne par option, forfait). N'envoie RIEN au client : renvoie quoteId, numéro et le texte du courriel avec le lien de signature (à envoyer ensuite par send_quote, avec approbation).",
    schema: {
      type: "object",
      properties: {
        draft: BROUILLON,
        leadId: S.id("Lead rattaché (recommandé : client et coordonnées)"),
        details: DETAILS,
        markup: S.nombre("Markup (défaut 1.3)"),
        typeSoumission: S.choix(TYPES, "Type de soumission (défaut EXTERIEUR)"),
      },
      required: ["draft"],
    },
    appeler: (a) => genererSoumission(objet<SoumissionDraft>(a.draft), strOu(a.leadId) ?? null, detailsDe(a.details), nombre(a.markup), type(a.typeSoumission)),
  },
  {
    nom: "devis.iaRegenererSoumission",
    module: "devis",
    categorie: "interne",
    description:
      "Soumission IA : RÉGÉNÈRE une soumission existante après modification (nouveaux PDF + DOCX, lignes et totaux remplacés, MÊME numéro et MÊME lien de signature : le PDF servi au client est remplacé). Refusé si le client a déjà signé. N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        quoteId: S.id("Devis"),
        draft: BROUILLON,
        details: DETAILS,
        markup: S.nombre("Markup (défaut 1.3)"),
        typeSoumission: S.choix(TYPES, "Type de soumission (défaut : celui du devis, sinon EXTERIEUR)"),
      },
      required: ["quoteId", "draft"],
    },
    appeler: async (a) => {
      const quoteId = str(a.quoteId);
      let t = strOu(a.typeSoumission);
      if (!t) t = (await (await prismaOrg()).db.quote.findUnique({ where: { id: quoteId }, select: { typeSoumission: true } }))?.typeSoumission ?? undefined;
      return regenererSoumission(quoteId, objet<SoumissionDraft>(a.draft), detailsDe(a.details), nombre(a.markup), type(t));
    },
  },
  {
    nom: "devis.iaCreerProjetGantt",
    module: "devis",
    categorie: "interne",
    description:
      "Crée le projet et son diagramme de Gantt depuis une soumission (options signées seulement s'il y a une signature) : tâches à partir du prochain lundi ; depuis une estimation V2 : tâches dépendantes, budget, et tâches à faire de commande et de confirmation des sous-traitants. Exige que le lead soit déjà converti en client. N'avise personne.",
    schema: {
      type: "object",
      properties: {
        quoteId: S.id("Devis"),
        taches: { type: "array", description: "Tâches imposées (sinon durées de l'estimation) : { titre, jours }", items: { type: "object", properties: { titre: { type: "string" }, jours: { type: "number" } }, required: ["titre", "jours"] } },
      },
      required: ["quoteId"],
    },
    appeler: (a) =>
      creerProjetGantt(
        str(a.quoteId),
        Array.isArray(a.taches) ? a.taches.map((t: Record<string, unknown>) => ({ titre: str(t.titre), jours: nombre(t.jours) ?? 1 })).filter((t) => t.titre) : undefined,
      ),
  },

  // ── Lectures ───────────────────────────────────────────────────────────────
  {
    nom: "devis.leadsPourSoumission",
    module: "devis",
    categorie: "lecture",
    description: "Leads actifs SANS soumission déjà envoyée (ceux qu'on peut rattacher à une nouvelle soumission) : id et titre.",
    schema: { type: "object", properties: {} },
    appeler: async () => (await getLeadsForSoumission()).slice(0, 50),
  },
  {
    nom: "devis.vuesSoumission",
    module: "devis",
    categorie: "lecture",
    description: "Combien de fois le client a ouvert le lien de sa soumission (page de signature), la 1re et la dernière fois, et sur quel appareil. L'équipe connectée au CRM et les aperçus de liens ne comptent pas ; compté depuis le 2026-11-23.",
    schema: { type: "object", properties: { quoteId: S.id("Devis") }, required: ["quoteId"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const q = await (await prismaOrg()).db.quote.findUnique({ where: { id: str(a.quoteId) }, select: { id: true, numero: true, status: true, signedAt: true } });
      if (!q) return { ok: false, error: "Devis introuvable." };
      return { numero: q.numero, statut: q.status, signee: !!q.signedAt, ...(await resumeVuesSoumission(q.id)) };
    },
  },
  {
    nom: "devis.signatureLire",
    module: "devis",
    categorie: "lecture",
    description:
      "Signature d'une soumission (L4-14) : signée ou non, mode EN_LIGNE (signature tracée sur la page du client) ou PAPIER (devis.marquerSigneeSurPapier), nom du signataire, date, options retenues, et pour le papier la photo du contrat jointe (documentId, null si aucune).",
    schema: { type: "object", properties: { quoteId: S.id("Devis (id ou numéro SOU-…)") }, required: ["quoteId"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { modeSignatureDevis, notePhotoContratPapier } = await import("@/lib/soumissions/acceptation-regles");
      const { db } = await prismaOrg();
      const q = await db.quote.findFirst({
        where: { OR: [{ id: str(a.quoteId) }, { numero: str(a.quoteId) }] },
        select: { id: true, numero: true, status: true, signedAt: true, signedName: true, signaturePath: true, signedOptions: true },
      });
      if (!q) return { ok: false, error: "Devis introuvable." };
      const mode = modeSignatureDevis(q);
      const photo = mode === "papier" ? await db.document.findFirst({ where: { categorie: "CONTRAT", note: notePhotoContratPapier(q.numero) }, orderBy: { createdAt: "desc" }, select: { id: true } }) : null;
      return {
        ok: true,
        numero: q.numero,
        statut: q.status,
        signee: !!q.signedAt,
        mode: mode === "papier" ? "PAPIER" : mode === "en_ligne" ? "EN_LIGNE" : null,
        signataire: q.signedName,
        signeeLe: q.signedAt,
        optionsRetenues: q.signedOptions ?? null,
        ...(mode === "papier" ? { photoContratDocumentId: photo?.id ?? null } : {}),
      };
    },
  },
  {
    nom: "devis.lireBrouillonIa",
    module: "devis",
    categorie: "lecture",
    description:
      "Brouillon IA complet d'une soumission générée (draft, details, markup, type) et son état (statut, signée ou non), pour la re-modifier (devis.iaModifierSoumission) puis la régénérer (devis.iaRegenererSoumission). Les lignes et totaux du devis : outil get_quote.",
    schema: { type: "object", properties: { quoteId: S.id("Devis") }, required: ["quoteId"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const q = await (await prismaOrg()).db.quote.findUnique({
        where: { id: str(a.quoteId) },
        select: { id: true, numero: true, titre: true, status: true, signedAt: true, typeSoumission: true, aiDraft: true, leadId: true, clientId: true, projectId: true, total: true },
      });
      if (!q) return { ok: false, error: "Devis introuvable." };
      return { ...q, total: Number(q.total), signee: !!q.signedAt, aiDraft: q.aiDraft ?? null, note: q.aiDraft ? undefined : "Ce devis n'a pas de brouillon IA (devis manuel ou ancien)." };
    },
  },
];
