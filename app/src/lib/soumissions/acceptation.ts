/**
 * L2A-26 — UN seul service « soumission acceptée ». La signature en ligne (route publique) et « Signée sur papier »
 * (action devis.marquerSigneeSurPapier) font exactement la même chose après la transaction qui pose `signedAt` :
 * estimation verrouillée, relances arrêtées, soumission du lead acceptée, lead « Gagné » (étape du tableau ET
 * engagement), conversion Meta, commission du porte-à-porte, tâche « 🎉 signée », texto à l'équipe, projet et plan
 * générés (startProject, idempotent : DEJA_GENERE), contrat rattaché au projet, conception 3D figée, courriel de
 * confirmation (ou de remerciement avec la copie signée).
 *
 * Chaque étape est « au mieux » : la signature est déjà enregistrée, rien ici ne doit la faire échouer.
 * Module SANS "use server" (l'appelant a vérifié l'accès : lien HMAC ou action()).
 */
import { randomUUID, createHash } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { publicSignUrl } from "@/lib/public-link";
import { sendEmail } from "@/lib/gmail";
import { texterAdmin, lienCrm } from "@/lib/notify-admin";
import { journal, ignorerErreur } from "@/lib/journal";
import { getIdentite } from "@/lib/organisation/parametres";
import { signataireSoumission } from "@/lib/organisation/voix";
import { courrielRemerciement } from "@/lib/soumission-courriel";
import { copieSignee } from "@/lib/soumission-copie-signee";
import { phraseVersements, versementsDe } from "@/lib/soumission-versements";
import { annulerSuivisRestants } from "@/lib/actions/soumission-followup";
import { signalerClientGagne } from "@/lib/marketing/meta-conversions";
import { startProject } from "@/lib/projects/start";
import { ajouterSoumissionAuPlan } from "@/lib/projects/ajout-soumission";
import { declencherConfirmation } from "@/lib/projects/envoi-confirmation";
import { demarrageActif } from "@/lib/projects/sans-soumission";
import { nouvelleCle, stockage } from "@/lib/storage";
import { getQuotePdfBuffer } from "@/lib/pdf/render-quote";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { instantSignaturePapier, notePhotoContratPapier, optionsAcceptees, type OptionRetenue, type Totaux4 } from "./acceptation-regles";
import { etatSignable } from "./signable";
import { contexteOptions, reglesPubliques } from "./selection-publique";
import { modeSignature } from "@/lib/soumission-choix";

export interface Acceptation {
  quoteId: string;
  numero: string;
  mode: "en_ligne" | "papier";
  /** Nom du signataire. */
  nom: string;
  leadId: string | null;
  leadTitre: string | null;
  /** Nombre de lignes du devis (détail « options retenues x/y »). */
  nbLignes: number;
  optionsRetenues: OptionRetenue[] | null;
  /** Totaux retenus (options, rabais) ; null = devis signé en entier, au total stocké. */
  totauxChoisis: Totaux4 | null;
  /** Total signé, taxes incluses. */
  totalSigne: number;
  rabaisHt: number;
  /** Adresse du client (fiche client, sinon 1er contact du lead) ; null = aucun courriel possible. */
  courriel: string | null;
  destNom: string;
  /** Courriel de confirmation / remerciement au client. En ligne : toujours ; papier : case cochée. */
  envoyerCourriel: boolean;
}

/**
 * Effets de l'acceptation, APRÈS la transaction qui a posé `signedAt`. Les effets immédiats sont attendus ; la suite
 * (texto, projet, courriel) est renvoyée dans `suite` : la route la laisse tourner après sa réponse, l'action l'attend.
 */
export async function apresAcceptation(a: Acceptation): Promise<{ suite: Promise<void> }> {
  const auMieux = (etape: string) => ignorerErreur(`signature-soumission:${etape}`);
  // Signée : l'estimation d'origine se verrouille.
  await import("@/lib/estimate/verrou").then((m) => m.verrouillerEstimationsDuDevis(a.quoteId)).catch(auMieux("verrou-estimation"));

  if (a.leadId) {
    const leadId = a.leadId;
    await annulerSuivisRestants(leadId, a.quoteId).catch(auMieux("relances")); // les relances d'une autre soumission du lead continuent
    await (await prismaOrg()).db.soumission.updateMany({
      where: { quoteId: a.quoteId },
      data: { statut: "ACCEPTEE", ...(a.totauxChoisis ? { montant: a.totauxChoisis.total } : {}) },
    }).catch(auMieux("soumission-lead"));
    await (await prismaOrg()).db.lead.update({
      where: { id: leadId },
      data: { engagementStatus: "GAGNE", stage: "GAGNE" },
    }).catch(auMieux("lead"));
    // Meta Conversions API : Purchase avec la valeur signée (fire-and-forget).
    void signalerClientGagne({ leadId, value: a.totalSigne, eventKey: a.quoteId });
  }

  // Porte-à-porte (plan 18 §7 règle 3) : commission calculée à la signature si le lead vient d'un vendeur (au mieux).
  await import("@/lib/pap/commissions").then((m) => m.surStatutSoumission(a.quoteId, "ACCEPTE")).catch((e) => journal.error("[signature] commission PAP", e));

  // Avertir l'équipe (tableau de bord / tâches)
  const detailOptions = a.optionsRetenues
    ? `\nOptions retenues (${a.optionsRetenues.length}/${a.nbLignes}) :\n` +
      a.optionsRetenues.map((o) => `• ${o.description} — ${o.montant.toFixed(2)} $ HT`).join("\n") +
      `\nTotal retenu : ${a.totalSigne.toFixed(2)} $ TTC`
    : "";
  const detailRabais = a.rabaisHt > 0 ? `\nRabais de signature rapide accordé : ${a.rabaisHt.toFixed(2)} $ avant taxes (total signé : ${a.totalSigne.toFixed(2)} $ TTC).` : "";
  await (async () => (await prismaOrg()).db.todo.create({
    data: {
      organizationId: await getOrgId(),
      titre: `🎉 Soumission ${a.numero} SIGNÉE par ${a.nom}`,
      description: `${a.mode === "papier" ? "Signée sur papier" : "Acceptée en ligne"}${a.leadTitre ? ` — lead : ${a.leadTitre}` : ""}.${detailOptions}${detailRabais}\nProchaine étape : versement à la signature (modalités de la soumission) + planification des travaux.`,
      priorite: "HAUTE",
      statut: "A_FAIRE",
      ...(a.leadId ? { leadId: a.leadId } : {}),
    },
  }))().catch(auMieux("tache"));

  const suite = apresSignature(a).catch(ignorerErreur("signature-soumission"));
  return { suite };
}

/** Texto à l'équipe, projet et plan, contrat au dossier, conception 3D, courriel au client (au mieux). */
async function apresSignature(a: Acceptation) {
  const choix = a.optionsRetenues ? a.optionsRetenues.map((o) => o.description).join(" + ") : null;
  await texterAdmin(`🎉 Soumission ${a.numero} SIGNÉE${a.mode === "papier" ? " (sur papier)" : ""} par ${a.nom}${choix ? ` — ${choix.slice(0, 80)}` : ""}. ${lienCrm(`/devis/${a.quoteId}`)}`, { cle: `signature:${a.quoteId}` }).catch(ignorerErreur("signature-soumission:texto"));

  // Module 16 — démarrage de projet : plan généré à la signature (tâches datées, liste d'achat, équipement, tâches
  // administratives), puis courriel de confirmation (dépôt, façon de payer, date prévue) à la place du remerciement
  // simple. Plan impossible (options à préciser, erreur) ou courriel non pris en charge : le remerciement d'avant part.
  // Configurateur 3D (I1) : la version du lead / client est figée comme conception de référence, gardée au dossier du
  // projet (après le démarrage, pour y rattacher ses images). Au mieux : jamais bloquant, le texte du contrat ne change pas.
  const figerConception = () =>
    import("@/lib/configurateur-3d/serveur/signature").then((m) => m.figerVersionSignee(a.quoteId)).catch(ignorerErreur("signature-soumission:conception-3d"));
  // Passe 22 — « Ajout au projet » choisi à la génération : la soumission prend le projet choisi (s'il est encore actif ;
  // sinon nouveau projet + avis à l'admin). Un ajout = remerciement simple, sans nouveau dépôt (décision 2 de l'admin).
  const choixProjet = await import("./ajout-projet")
    .then((m) => m.appliquerChoixALaSignature(a.quoteId, a.numero))
    .catch((e): { ajout: false; projectId: null } => { journal.error(`[signature] ${a.numero} : choix « ajout au projet » non appliqué`, e); return { ajout: false, projectId: null }; });
  const demarrage = await demarrageActif();
  if (!demarrage) await figerConception();
  if (demarrage) {
    const r = await startProject(a.quoteId, { mode: "auto", sansDepot: choixProjet.ajout }).catch((e): { ok: false; error: string } => ({ ok: false, error: (e as Error).message }));
    // Plan 22 : le PDF « Contrat » archivé à la signature rejoint le dossier du projet qui vient d'être créé.
    await import("@/lib/contrat/certificat").then((m) => m.rattacherContratAuProjet(a.quoteId)).catch(ignorerErreur("signature-soumission:contrat-projet"));
    await figerConception();
    if (!r.ok) journal.error(`[signature] plan de projet de ${a.numero} non généré : ${r.error}`);
    else if (r.etat === "GENERE" && r.projectId && choixProjet.ajout) {
      // Passe 22 — ajout à un projet choisi qui n'avait pas encore de plan : plan généré dans ce projet, AUCUN courriel
      // de confirmation (dépôt) ; le remerciement simple part plus bas (si demandé).
      journal.info(`[signature] ${a.numero} : ajoutée au projet choisi (plan généré), remerciement simple`);
      await texterAdmin(`📋 ${a.numero} signée : ajoutée au projet choisi (plan du projet généré, sans nouveau dépôt). ${lienCrm(`/projets/${r.projectId}`)}`, { cle: `signature-ajout:${a.quoteId}` }).catch(ignorerErreur("signature-soumission:ajout"));
    } else if (r.etat === "GENERE" && r.projectId) {
      // Papier sans la case « envoyer la confirmation » : le projet est créé, aucun courriel ne part (envoi possible
      // plus tard depuis le projet).
      if (!a.envoyerCourriel) { journal.info(`[signature] ${a.numero} : plan de projet généré, courriel de confirmation non demandé`); return; }
      const envoi = await declencherConfirmation(r.projectId, a.numero);
      journal.info(`[signature] ${a.numero} : plan de projet généré, courriel de confirmation ${envoi}`);
      if (envoi !== "DESACTIVE") return;
    } else if (r.etat === "DEJA_GENERE") {
      // Plan déjà généré POUR CETTE soumission : la confirmation est déjà partie. Soumission signée dans un projet déjà
      // démarré par une autre : ses tâches, achats et à-faire S'AJOUTENT au plan existant (décision de l'admin, 2026-12-01),
      // et le client reçoit quand même son remerciement (plus bas).
      const plan = await (await prismaOrg()).db.projectStart.findUnique({ where: { projectId: r.projectId }, select: { quoteId: true, project: { select: { name: true } } } });
      if (!plan || plan.quoteId === a.quoteId) return;
      const ajout = await ajouterSoumissionAuPlan(a.quoteId).catch((e): { ok: false; error: string } => ({ ok: false, error: (e as Error).message }));
      const lien = lienCrm(`/projets/${r.projectId}`);
      const texto = !ajout.ok
        ? `📋 ${a.numero} signée dans le projet « ${plan.project.name} » : ajout au plan impossible (${ajout.error.slice(0, 120)}). ${lien}`
        : ajout.etat === "AJOUTE"
          ? `📋 ${a.numero} signée : ajouté au plan du projet « ${plan.project.name} » (${ajout.resume.taches} tâche(s), ${ajout.resume.achats} article(s)). ${lien}`
          : ajout.etat === "OPTIONS_A_PRECISER"
            ? `📋 ${a.numero} signée dans le projet « ${plan.project.name} » : options retenues à préciser avant de l'ajouter au plan. ${lien}`
            : null;
      if (!ajout.ok) journal.error(`[signature] ${a.numero} : ajout au plan du projet ${r.projectId} impossible : ${ajout.error}`);
      if (texto) await texterAdmin(texto, { cle: `signature-ajout:${a.quoteId}` }).catch(ignorerErreur("signature-soumission:ajout"));
    }
  }
  if (!a.courriel || !a.envoyerCourriel) return;
  const identite = await getIdentite();
  const q = await (await prismaOrg()).db.quote.findUnique({ where: { id: a.quoteId }, select: { aiDraft: true } });
  const brouillon = (q?.aiDraft as { draft?: { acomptePct?: number; versements?: number[] | null } } | null)?.draft;
  const paiement = phraseVersements(versementsDe({ acomptePct: Number(brouillon?.acomptePct ?? 20), versements: brouillon?.versements ?? null }));
  const nomContact = signataireSoumission(identite)?.replace(/, pour .*$/, "") ?? null;
  const { sujet, html } = courrielRemerciement(identite, {
    numero: a.numero,
    destNom: a.destNom.split(/\s+/)[0] || a.destNom,
    paiement,
    lienPage: publicSignUrl(a.quoteId),
    contact: nomContact ? `Votre contact : ${nomContact}` : null,
  });
  const copie = await copieSignee(a.quoteId);
  await sendEmail({ to: a.courriel, subject: sujet, html, ...(copie ? { pdfBuffer: copie.buffer, pdfFilename: copie.filename } : {}), envoi: { categorie: "CLIENT_TRANSACTION", gabarit: "confirmation_signature", automatique: true, source: a.mode === "papier" ? "remerciement + copie signée (signée sur papier)" : "remerciement + copie signée" } });
  journal.info(`[signature] courriel de remerciement envoyé pour ${a.numero}`);
}

// ── « Signée sur papier » ─────────────────────────────────────────────────────────────────────────────────────────

export interface SaisiePapier {
  /** Nom du signataire, tel qu'écrit sur le contrat papier. */
  nom: string;
  /** Date de la signature AAAA-MM-JJ (défaut : aujourd'hui). Jamais dans le futur. */
  date?: string | null;
  /** Photo ou scan du contrat signé, déjà téléversé (Document du dossier). Facultatif. */
  photoDocumentId?: string | null;
  /** Envoyer au client le courriel de confirmation (avec montants : courriel transactionnel). Défaut : non (Q3). */
  envoyerCourriel?: boolean;
  /** Soumission à options : lignes retenues par le client (ids). */
  optionIds?: string[] | null;
}

export type ResultatPapier =
  | { ok: true; id: string; numero: string }
  | { ok: false; error: string; choix?: ChoixPapier[]; exclusif?: boolean };

/** Option proposée quand les choix du client manquent : `ids` = lignes à envoyer dans `optionIds` si elle est retenue. */
export interface ChoixPapier { ids: string[]; description: string }

/**
 * « Signée sur papier » : le client a signé le contrat imprimé. Mêmes effets que la signature en ligne (apresAcceptation),
 * sans image de signature ni adresse IP. Refusé si la soumission est signée, refusée, annulée, ou si son contrat
 * (plan 22) n'est pas validé (même règle que la signature en ligne). Une soumission à options exige les options retenues.
 */
export async function accepterSurPapier(user: AuditUser, quoteId: string, saisie: SaisiePapier): Promise<ResultatPapier> {
  const nom = String(saisie?.nom ?? "").trim().slice(0, 120);
  if (!nom) return { ok: false, error: "Nom du signataire requis (tel qu'écrit sur le contrat papier)." };
  const signedAt = instantSignaturePapier(saisie?.date ?? null);
  if (!signedAt) return { ok: false, error: "Date de signature invalide (AAAA-MM-JJ, jamais dans le futur)." };

  const { db } = await prismaOrg();
  const quote = await db.quote.findUnique({
    where: { id: quoteId },
    include: {
      lead: { select: { id: true, title: true, clientId: true, contacts: { select: { nom: true, email: true }, orderBy: { ordre: "asc" }, take: 1 } } },
      client: { select: { name: true, email: true } },
      lignes: { orderBy: { ordre: "asc" } },
    },
  });
  if (!quote) return { ok: false, error: "Soumission introuvable." };
  if (quote.signedAt) return { ok: false, error: `${quote.numero} est déjà signée.` };
  if (quote.brouillonAnnuleLe) return { ok: false, error: "Ce brouillon a été annulé : il ne peut pas être accepté." };
  if (quote.status === "REFUSE") return { ok: false, error: "Soumission refusée : remettez-la d'abord à « Envoyée » si le client revient." };
  // Même règle de contrat que la signature en ligne (lib/soumissions/signable.ts) : contrat (plan 22) validé pour la
  // version courante ; seule une soumission d'avant le plan 22 signe sans contrat. Statut, validité : la personne qui
  // enregistre le contrat papier décide (une soumission expirée signée sur papier reste acceptable).
  const contrat = await (await import("@/lib/contrat/service")).chargerContrat(quoteId);
  const etat = etatSignable({ status: "ENVOYE", signedAt: null, brouillonAnnuleLe: null, dateValidite: null, createdAt: quote.createdAt }, contrat);
  if (!etat.ok) {
    return {
      ok: false,
      error: etat.raison === "CONTRAT_A_REVALIDER"
        ? "La soumission a changé depuis la validation du contrat (ou il manque des données) : revalidez le contrat (onglet « Contrat », ou contrat_valider), puis recommencez."
        : "Le contrat et la garantie de cette soumission ne sont pas encore validés (onglet « Contrat », ou contrat_apercu puis contrat_valider).",
    };
  }

  // Options retenues : jamais devinées. Sans choix : la liste est renvoyée pour que l'écran (ou Claude) la demande.
  const opt = optionsAcceptees(quote.lignes, quote.aiDraft, saisie?.optionIds ?? undefined);
  if (!opt.ok) {
    const ctx = contexteOptions(quote.lignes, quote.aiDraft);
    const mode = modeSignature(quote.lignes.map((l) => ({ id: l.id, description: l.description, montant: Number(l.montant) })));
    const exclusif = mode.mode === "exclusif";
    const choix: ChoixPapier[] = exclusif
      ? mode.choix.map((c) => ({ ids: c.ids, description: c.libelle }))
      : reglesPubliques(ctx).map((o) => ({ ids: [o.id], description: `${o.description}${o.role === "BASE" ? " (incluse)" : o.role === "CHOIX" ? ` (au choix${o.groupe ? ` : ${o.groupe}` : ""})` : ""}` }));
    return { ok: false, error: `${opt.erreur} Indiquez les options retenues par le client.`, choix, exclusif };
  }

  let photo: { id: string } | null = null;
  if (saisie?.photoDocumentId) {
    photo = await db.document.findUnique({ where: { id: saisie.photoDocumentId }, select: { id: true } });
    if (!photo) return { ok: false, error: "Photo du contrat introuvable : téléversez-la de nouveau." };
  }

  // PDF de la soumission tel qu'imprimé : copié et figé (comme la signature en ligne sans contrat figé). Au mieux.
  let pdfFige: { cle: string; sha256: string } | null = null;
  try {
    const pdf = await getQuotePdfBuffer(quoteId);
    if (pdf) {
      const cle = await nouvelleCle(`soumission-signee-${randomUUID()}.pdf`);
      await stockage().put(cle, pdf.buffer, "application/pdf");
      pdfFige = { cle, sha256: createHash("sha256").update(pdf.buffer).digest("hex") };
    }
  } catch (e) {
    journal.error(`[signature papier] ${quote.numero} : PDF non figé (copie signée = PDF courant)`, e);
  }

  const t = opt.totauxChoisis;
  const maj = await db.quote.updateMany({
    where: { id: quoteId, signedAt: null },
    data: {
      status: "ACCEPTE",
      signedAt,
      signedName: nom,
      ...(opt.optionsRetenues ? { signedOptions: opt.optionsRetenues } : {}),
      ...(pdfFige ? { pdfSigneChemin: pdfFige.cle, pdfSigneSha256: pdfFige.sha256 } : {}),
      ...(t ? { sousTotal: t.sousTotal, tps: t.tps, tvq: t.tvq, total: t.total } : {}),
    },
  });
  if (maj.count !== 1) {
    if (pdfFige) await stockage().delete(pdfFige.cle).catch(ignorerErreur("signature-papier:pdf-fige"));
    return { ok: false, error: `${quote.numero} vient d'être signée (en ligne ?) : rien n'a été changé.` };
  }

  // Photo du contrat signé : rattachée au dossier du client / lead, classée « Contrat » (au mieux).
  if (photo) {
    const clientId = quote.clientId ?? quote.lead?.clientId ?? null;
    await db.document.update({
      where: { id: photo.id },
      data: { categorie: "CONTRAT", ...(clientId ? { clientId } : {}), ...(quote.leadId ? { leadId: quote.leadId } : {}), note: notePhotoContratPapier(quote.numero) },
    }).catch(ignorerErreur("signature-papier:photo"));
  }

  await recordAudit({
    entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user,
    summary: `Soumission ${quote.numero} signée sur papier par ${nom} (le ${signedAt.toISOString().slice(0, 10)})${photo ? ", photo du contrat jointe" : ""}${saisie?.envoyerCourriel ? ", confirmation envoyée au client" : ""}${pdfFige ? ` (PDF figé, SHA-256 ${pdfFige.sha256.slice(0, 16)}…)` : ""}`,
  });

  const { suite } = await apresAcceptation({
    quoteId, numero: quote.numero, mode: "papier", nom,
    leadId: quote.leadId, leadTitre: quote.lead?.title ?? null,
    nbLignes: quote.lignes.length,
    optionsRetenues: opt.optionsRetenues,
    totauxChoisis: t,
    totalSigne: t ? t.total : Number(quote.total),
    rabaisHt: 0,
    courriel: quote.client?.email ?? quote.lead?.contacts[0]?.email ?? null,
    destNom: quote.client?.name ?? quote.lead?.contacts[0]?.nom ?? nom,
    envoyerCourriel: saisie?.envoyerCourriel === true,
  });
  await suite;
  return { ok: true, id: quoteId, numero: quote.numero };
}
