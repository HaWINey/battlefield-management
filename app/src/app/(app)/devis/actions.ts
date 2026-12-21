"use server";

import { numeroOption, recalculerTotauxDevis } from "@/lib/soumissions/totaux-devis";
import { action } from "@/server/action";
import { journal } from "@/lib/journal";

import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { premierIntrouvable } from "@/lib/organisation/exiger";
import { computeTotals, lineMontant } from "@/lib/taxes";
import { recordAudit } from "@/lib/audit";
import { quoteStatusLabel } from "@/lib/labels";
import { liensApresModification, liensContradictoires } from "@/lib/devis-liens";
import { avecNumeroDevis, messageEchecCreationDevis } from "@/lib/devis-numero";
import { normaliserTitre } from "@/lib/devis-titre";
import { effacerFichiersOrphelins } from "@/lib/fichiers/effacement";
import { MESSAGE_SOUMISSION_SIGNEE, refusModificationSignee, refusSiSignee, refusSiSigneeDe } from "@/lib/soumissions/gel";
import { appliquerStatutDevis as appliquerStatut } from "@/lib/soumissions/appliquer-statut";
import type { QuoteStatus } from "@prisma/client";
import type { ChoixAvantGeneration } from "@/lib/estimate/generer-soumission";
import type { ResultatPapier, SaisiePapier } from "@/lib/soumissions/acceptation";

export interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

export interface QuoteLineInput {
  description: string;
  quantite: number;
  prixUnitaire: number;
}

export interface QuotePayload {
  clientId?: string | null;
  leadId?: string | null;
  projectId?: string | null;
  dateValidite?: string | null;
  notes?: string | null;
  status?: QuoteStatus;
  lines: QuoteLineInput[];
}

function cleanLines(lines: QuoteLineInput[]): QuoteLineInput[] {
  return lines
    .filter((l) => l.description.trim().length > 0)
    .map((l) => ({
      description: l.description.trim(),
      quantite: Number(l.quantite) || 0,
      prixUnitaire: Number(l.prixUnitaire) || 0,
    }));
}

export const createQuote = action({ nom: "devis.createQuote", roles: ["ADMIN", "OFFICE"] }, () => async (user, payload: QuotePayload): Promise<ActionResult> => {
  if (!payload.clientId && !payload.leadId) {
    return { ok: false, error: "Un client ou un lead est requis" };
  }
  // Audit 2e organisation (M1) : client, lead et projet reçus vérifiés dans l'organisation avant l'écriture.
  const introuvable = await premierIntrouvable((await prismaOrg()).db, [
    ["client", payload.clientId, "Client"],
    ["lead", payload.leadId, "Lead"],
    ["project", payload.projectId, "Projet"],
  ]);
  if (introuvable) return { ok: false, error: introuvable };

  const lines = cleanLines(payload.lines);
  const totals = computeTotals(lines);

  // Numéro (plus grand de l'année + 1) et insertion dans la même transaction, sous verrou.
  let quote;
  try {
    quote = await avecNumeroDevis((tx, numero, organizationId) => tx.quote.create({
    data: {
      organizationId,
      numero,
      clientId: payload.clientId || null,
      leadId: payload.leadId || null,
      projectId: payload.projectId || null,
      status: payload.status ?? "BROUILLON",
      dateValidite: payload.dateValidite ? new Date(payload.dateValidite) : null,
      notes: payload.notes || null,
      sousTotal: totals.sousTotal,
      tps: totals.tps,
      tvq: totals.tvq,
      total: totals.total,
      lignes: {
        create: lines.map((l, i) => ({
          organizationId,
          description: l.description,
          quantite: l.quantite,
          prixUnitaire: l.prixUnitaire,
          montant: lineMontant(l),
          ordre: i,
        })),
      },
    },
    }));
  } catch (e) {
    journal.error("[devis] création manuelle échouée :", e);
    return { ok: false, error: messageEchecCreationDevis(e) };
  }

  await recordAudit({
    entityType: "QUOTE",
    entityId: quote.id,
    action: "CREATE",
    user,
    summary: `Devis ${quote.numero} créé (${totals.total.toFixed(2)} $)`,
  });
  revalidatePath("/devis");
  return { ok: true, id: quote.id };
});

export const updateQuote = action({ nom: "devis.updateQuote", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, payload: QuotePayload): Promise<ActionResult> => {
  const lines = cleanLines(payload.lines);
  const totals = computeTotals(lines);
  const before = await (await prismaOrg()).db.quote.findUnique({ where: { id }, include: { lignes: { select: { description: true, quantite: true, prixUnitaire: true, ordre: true, role: true, groupe: true, requiert: true, parDefaut: true } } } });
  if (!before) return { ok: false, error: "Devis introuvable." };
  // Lot 1 (L1-03) : une soumission signée ne se réécrit plus (lignes, totaux, statut, liens). Seul le projet change :
  // le message renvoie à devis.changerProjet.
  const gel = refusModificationSignee(before, payload);
  if (gel) return { ok: false, error: gel };
  // Plan 24 : les lignes sont réécrites ; leurs rôles (BASE / CHOIX / AJOUT) suivent le numéro « Option N ».
  const rolesParNumero = new Map(before.lignes.filter((l) => l.role && numeroOption(l.description) != null).map((l) => [numeroOption(l.description)!, l]));

  // Le formulaire ne montre qu'un destinataire : le lien qu'il ne montre pas est conservé.
  const liens = liensApresModification(
    { clientId: before.clientId, leadId: before.leadId },
    { clientId: payload.clientId ?? null, leadId: payload.leadId ?? null },
  );
  // Audit 2e organisation (M1) : un lien CHANGÉ est vérifié dans l'organisation (les liens déjà en place restent).
  const introuvable = await premierIntrouvable((await prismaOrg()).db, [
    ["client", liens.clientId !== before.clientId ? liens.clientId : null, "Client"],
    ["lead", liens.leadId !== before.leadId ? liens.leadId : null, "Lead"],
    ["project", (payload.projectId || null) !== before.projectId ? payload.projectId : null, "Projet"],
  ]);
  if (introuvable) return { ok: false, error: introuvable };
  if (liens.clientId && liens.leadId) {
    const lead = await (await prismaOrg()).db.lead.findUnique({
      where: { id: liens.leadId },
      select: { title: true, client: { select: { id: true, name: true } } },
    });
    if (lead && liensContradictoires(liens.clientId, lead.client?.id ?? null)) {
      const client = await (await prismaOrg()).db.client.findUnique({ where: { id: liens.clientId }, select: { name: true } });
      return {
        ok: false,
        error: `Rien n'a été enregistré : ce devis est lié au lead « ${lead.title} », rattaché au client « ${lead.client?.name} », mais son client serait « ${client?.name ?? "inconnu"} ». Corrigez d'abord le client du lead (fiche du lead) ou choisissez le bon client.`,
      };
    }
  }

  const { db, orgId } = await prismaOrg();
  await db.$transaction([
    db.quoteLineItem.deleteMany({ where: { quoteId: id } }),
    db.quote.update({
      where: { id },
      data: {
        clientId: liens.clientId,
        leadId: liens.leadId,
        projectId: payload.projectId || null,
        status: payload.status,
        dateValidite: payload.dateValidite ? new Date(payload.dateValidite) : null,
        notes: payload.notes || null,
        sousTotal: totals.sousTotal,
        tps: totals.tps,
        tvq: totals.tvq,
        total: totals.total,
        lignes: {
          create: lines.map((l, i) => ({
            organizationId: orgId,
            description: l.description,
            quantite: l.quantite,
            prixUnitaire: l.prixUnitaire,
            montant: lineMontant(l),
            ordre: i,
            ...(() => {
              const r = rolesParNumero.get(numeroOption(l.description) ?? -1);
              return r ? { role: r.role, groupe: r.groupe, requiert: r.requiert, parDefaut: r.parDefaut } : {};
            })(),
          })),
        },
      },
    }),
  ]);
  await recalculerTotauxDevis(db, id);

  const statusChanged = before && payload.status && before.status !== payload.status;
  await recordAudit({
    entityType: "QUOTE",
    entityId: id,
    action: "UPDATE",
    user,
    summary: statusChanged
      ? `Statut : ${quoteStatusLabel[before!.status]} → ${quoteStatusLabel[payload.status!]}`
      : `Devis ${before?.numero ?? ""} modifié (total ${totals.total.toFixed(2)} $)`,
  });
  revalidatePath("/devis");
  revalidatePath(`/devis/${id}`);
  return { ok: true, id };
});

/**
 * Titre libre INTERNE du devis (repère, ex. « Option A »). Ne touche QU'À `titre` :
 * ni numéro, ni liens lead/client, ni lignes, ni PDF (aucune régénération).
 */
export const modifierTitreDevis = action({ nom: "devis.modifierTitreDevis", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, saisie: string): Promise<ActionResult> => {
  const n = normaliserTitre(saisie);
  if ("erreur" in n) return { ok: false, error: n.erreur };
  const avant = await (await prismaOrg()).db.quote.findUnique({ where: { id }, select: { numero: true, titre: true, leadId: true, clientId: true } });
  if (!avant) return { ok: false, error: "Devis introuvable." };
  if ((avant.titre ?? null) === n.titre) return { ok: true, id };

  await (await prismaOrg()).db.quote.update({ where: { id }, data: { titre: n.titre } });
  await recordAudit({
    entityType: "QUOTE",
    entityId: id,
    action: "UPDATE",
    user,
    summary: `Titre du devis ${avant.numero} : « ${avant.titre ?? "—"} » → « ${n.titre ?? "—"} »`,
    changes: { titre: { from: avant.titre ?? "—", to: n.titre ?? "—" } },
  });
  revalidatePath("/devis");
  revalidatePath(`/devis/${id}`);
  revalidatePath("/clients");
  if (avant.leadId) revalidatePath(`/leads/${avant.leadId}`);
  if (avant.clientId) revalidatePath(`/clients/${avant.clientId}`);
  return { ok: true, id };
});

export const setQuoteStatus = action({ nom: "devis.setQuoteStatus", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, status: QuoteStatus): Promise<ActionResult> => {
  const before = await (await prismaOrg()).db.quote.findUnique({ where: { id } });
  if (!before) return { ok: false, error: "Devis introuvable." };
  // Lot 1 (L1-03) : statut d'une soumission signée figé (désistement du client : devis.annulerSignee, SUPERADMIN).
  if (before.signedAt) {
    if (before.status === status) return { ok: true };
    return { ok: false, error: `${MESSAGE_SOUMISSION_SIGNEE} Si le client se désiste : « Annuler la soumission signée » (motif obligatoire).` };
  }
  // L2A-26 : « Accepter » à la main = contrat signé sur papier, avec TOUS les effets de la signature en ligne (projet,
  // plan, lead Gagné, tâche, Meta, commission) : il passe par devis.marquerSigneeSurPapier, jamais par un simple statut.
  if (status === "ACCEPTE" && before.status !== "ACCEPTE") {
    return { ok: false, error: "Pour accepter une soumission signée sur papier, utilisez « Signée sur papier » (nom du signataire, date, photo du contrat) : le projet et son plan sont alors créés comme pour une signature en ligne." };
  }
  // Lot 1 (L1-04) : « Marquer envoyé » exige le contrat validé, comme l'envoi par courriel (send-quote-core).
  if (status === "ENVOYE" && before.status !== "ENVOYE") {
    const refusContrat = await (await import("@/lib/contrat/service")).refusEnvoi(id, before.status);
    if (refusContrat) return { ok: false, error: refusContrat };
  }
  const r = await appliquerStatut(user, id, before, status);
  // L4-01 : « Marquer envoyé » (remise en personne, autre courriel) pose aussi la date du premier envoi, jamais réécrite.
  if (r.ok && status === "ENVOYE") await (await import("@/lib/leads/premieres-fois")).noterPremierEnvoi(id);
  return r;
});

/**
 * L2A-26 — « Signée sur papier » : le client a signé le contrat imprimé. Pose la signature (nom, date, options retenues)
 * puis fait exactement ce que fait la signature en ligne (lib/soumissions/acceptation.ts). `envoyerCourriel` (défaut non,
 * décision Q3 de l'admin en attente) : courriel de confirmation au client, avec montants (courriel transactionnel permis).
 * Soumission à options sans `optionIds` : refusée avec la liste des choix (`choix`).
 */
export const marquerSigneeSurPapier = action({ nom: "devis.marquerSigneeSurPapier", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, saisie: SaisiePapier): Promise<ResultatPapier> => {
  const { accepterSurPapier } = await import("@/lib/soumissions/acceptation");
  const r = await accepterSurPapier(user, id, saisie ?? { nom: "" });
  revalidatePath("/devis");
  revalidatePath(`/devis/${id}`);
  return r;
});

/**
 * Lot 1 (L1-03, décision prudente D-L1-b) : le client se désiste APRÈS avoir signé. SUPERADMIN seulement, motif
 * obligatoire (interne, jamais montré au client), audité. Le devis passe à « Refusée » avec les effets du statut (relances,
 * lead, commission PAP) ; la signature, le PDF, la copie signée et le contrat signé restent tels quels (preuve).
 */
export const annulerSoumissionSignee = action({ nom: "devis.annulerSignee", roles: ["SUPERADMIN"] }, () => async (user, id: string, motif: string): Promise<ActionResult> => {
  const m = String(motif ?? "").trim().slice(0, 500);
  if (m.length < 3) return { ok: false, error: "Motif obligatoire : pourquoi la soumission signée est-elle annulée ?" };
  const before = await (await prismaOrg()).db.quote.findUnique({ where: { id }, select: { numero: true, leadId: true, status: true, signedAt: true } });
  if (!before) return { ok: false, error: "Devis introuvable." };
  if (!before.signedAt) return { ok: false, error: `${before.numero} n'est pas signée : changez simplement son statut.` };
  if (before.status === "REFUSE") return { ok: true, id };
  const r = await appliquerStatut(user, id, before, "REFUSE", m);
  return r.ok ? { ok: true, id } : r;
});

/**
 * Notes INTERNES du devis (seul champ libre encore modifiable sur une soumission signée, avec le titre). Ne touche ni aux
 * lignes, ni au statut, ni au PDF.
 */
export const modifierNotesDevis = action({ nom: "devis.modifierNotes", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, notes: string | null): Promise<ActionResult> => {
  const n = notes == null ? null : String(notes).trim().slice(0, 5000) || null;
  const avant = await (await prismaOrg()).db.quote.findUnique({ where: { id }, select: { numero: true, notes: true } });
  if (!avant) return { ok: false, error: "Devis introuvable." };
  if ((avant.notes ?? null) === n) return { ok: true, id };
  await (await prismaOrg()).db.quote.update({ where: { id }, data: { notes: n } });
  await recordAudit({ entityType: "QUOTE", entityId: id, action: "UPDATE", user, summary: `Notes internes du devis ${avant.numero} modifiées` });
  revalidatePath(`/devis/${id}`);
  return { ok: true, id };
});

export const deleteQuote = action({ nom: "devis.deleteQuote", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ActionResult> => {
  const before = await (await prismaOrg()).db.quote.findUnique({ where: { id } });
  // Lot 1 (L1-03) : une soumission signée ne se supprime plus (preuve du contrat).
  const gel = refusSiSigneeDe(before);
  if (gel) return { ok: false, error: gel };
  await (await prismaOrg()).db.quote.delete({ where: { id } });
  // PDF téléversé et signature : effacés du disque s'ils ne servent plus à rien
  // (le PDF d'une Soumission IA reste s'il est aussi un Document du lead/client).
  await effacerFichiersOrphelins([{ nomInterne: before?.pdfCustomPath }, { nomInterne: before?.signaturePath }]);
  await recordAudit({
    entityType: "QUOTE",
    entityId: id,
    action: "DELETE",
    user,
    summary: `Devis ${before?.numero ?? id} supprimé`,
  });
  revalidatePath("/devis");
  return { ok: true };
});

/**
 * Régénère une soumission BROUILLON jamais ouverte par le client (PDF + DOCX refaits depuis l'estimation ou le brouillon
 * IA, MÊME numéro et MÊME lien de signature). Choix non fournis : ceux de la génération précédente ; date de validité du devis.
 */
export const regenererSoumissionDevis = action({ nom: "devis.regenererBrouillon", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, choix: ChoixAvantGeneration = {}): Promise<ActionResult & { numero?: string; avertissements?: string[] }> => {
  const { regenererSoumissionBrouillon } = await import("@/lib/estimate/generer-soumission");
  const r = await regenererSoumissionBrouillon(user, id, choix ?? {});
  return r.ok ? { ok: true, id, numero: r.numero, avertissements: r.avertissements } : { ok: false, error: r.error };
});

/** Annule un BROUILLON jamais envoyé (doublon) sans toucher au lead ni à ses relances. */
export const annulerBrouillon = action({ nom: "devis.annulerBrouillon", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ActionResult> => {
  const { annulerBrouillonDevis } = await import("@/lib/devis-annuler-brouillon");
  const r = await annulerBrouillonDevis(user, id);
  return r.ok ? { ok: true, id } : { ok: false, error: r.error };
});

/**
 * Prix des options sur la page publique de signature pour CE devis : AVANT_TAXES, TAXES_INCLUSES, LES_DEUX, ou vide =
 * réglage de l'entreprise. Ne touche ni au statut, ni au lien, ni au PDF (aucune régénération).
 */
export const modifierAffichagePrixDevis = action({ nom: "devis.affichagePrixOptions", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, saisie: string | null): Promise<ActionResult> => {
  const gel = await refusSiSignee(id);
  if (gel) return { ok: false, error: gel };
  const { fixerAffichagePrixDevis } = await import("@/lib/devis-affichage-prix");
  const r = await fixerAffichagePrixDevis(user, id, saisie);
  if (!r.ok) return r;
  revalidatePath(`/devis/${id}`);
  return { ok: true, id };
});

/**
 * Rabais de signature rapide de CE devis (décompte sur la page de signature) : `actif` true / false / null (réglage
 * de l'entreprise), délai en heures, type POURCENTAGE ou MONTANT, valeur ; `relancer` repart le décompte de maintenant.
 * Ne touche ni au statut, ni au lien, ni au PDF. Le rabais n'est déduit qu'à la signature, dans le délai.
 */
export const reglerRabaisSignatureDevis = action({ nom: "devis.rabaisSignature", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, saisie: { actif?: boolean | null; heures?: number | null; type?: string | null; valeur?: number | null; relancer?: boolean }): Promise<ActionResult & { resume?: string }> => {
  const { reglerRabaisDevis } = await import("@/lib/devis-rabais");
  const r = await reglerRabaisDevis(user, id, saisie ?? {});
  if (!r.ok) return r;
  revalidatePath(`/devis/${id}`);
  return { ok: true, id, resume: r.etat?.resume };
});
