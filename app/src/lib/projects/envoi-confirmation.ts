/**
 * Module 16 (R15–R21) — envois au client liés au démarrage : courriel de confirmation de la signature (+ texto sans
 * montant), courriel de changement de date, rappel du dépôt.
 *
 * R15 : à la signature, selon OrganizationSettings.courrielConfirmationMode — AUTO (envoyé tout de suite : courriel
 * transactionnel déclenché par l'action du client), APPROBATION (ActionEnAttente), DESACTIVE.
 * R16 : tout autre envoi (renvoi, changement de date, rappel de dépôt) passe TOUJOURS par l'approbation.
 * R20 : envoi journalisé (ProjectStart, Activity, copie du courriel rendu) ; échec → job COURRIEL_CONFIRMATION
 * (réessais du répartiteur, puis alerte).
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { getIdentite } from "@/lib/organisation/parametres";
import { publicSignUrl, publicSuiviUrl } from "@/lib/public-link";
import type { ResultatEstimation } from "@/lib/estimate/types";
import { textoSansMontant } from "@/lib/courriel/transactionnels";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { calendrierOrg, type DonneesDemarrage } from "./start";
import { versJour } from "./calendrier";
import { courrielConfirmation, dateLongue, lireGabaritConfirmation, textoConfirmation, type DonneesConfirmation } from "./courriel-confirmation";

/** Action du pont exécutée à l'approbation (lib/mcp/pont/modules/demarrage_projet.ts). */
export const ACTION_ENVOI = {
  confirmation: "demarrage-projet.envoyerConfirmation",
  date: "demarrage-projet.aviserDateDebut",
  depot: "demarrage-projet.rappelerDepot",
} as const;
export type TypeEnvoi = keyof typeof ACTION_ENVOI;

export interface Apercu {
  a: string | null;
  sujet: string;
  html: string;
  /** Texto d'accompagnement (null : pas de téléphone, pas de lead ou désabonné). */
  texto: string | null;
  pieceJointe: boolean;
}

async function soumissionPour(quoteId: string) {
  const { db } = await prismaOrg();
  return db.quote.findUnique({
    where: { id: quoteId },
    select: {
      id: true, numero: true, sousTotal: true, tps: true, tvq: true, total: true, signedAt: true, signedOptions: true, typeSoumission: true, leadId: true,
      client: { select: { name: true, email: true, phone: true } },
      lead: { select: { id: true, title: true, optOut: true, contacts: { select: { nom: true, email: true, telephone: true }, orderBy: { ordre: "asc" }, take: 1 } } },
      lignes: { select: { description: true }, orderBy: { ordre: "asc" } },
    },
  });
}
type Soumission = NonNullable<Awaited<ReturnType<typeof soumissionPour>>>;

const destinataire = (q: Soumission) => {
  const c = q.lead?.contacts[0];
  const nom = q.client?.name ?? c?.nom ?? q.lead?.title ?? "";
  return { courriel: q.client?.email ?? c?.email ?? null, nom, prenom: nom.trim().split(/\s+/)[0] || "bonjour", telephone: c?.telephone ?? q.client?.phone ?? null };
};

async function rendre(q: Soumission, p: Pick<DonneesConfirmation, "nomProjet" | "options" | "depot" | "dateDebut" | "dateDebutStatut" | "dureeJoursOuvrables" | "dateFin" | "deroulement" | "typeSoumission" | "lienSuivi">): Promise<Apercu> {
  const { db } = await prismaOrg();
  const identite = await getIdentite();
  const { reglages } = await calendrierOrg(db);
  const d = destinataire(q);
  // Un projet qui porte seulement le nom du client (« Robert Essai ») se dit « votre projet » dans le courriel.
  const sansAccent = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const nomProjet = !p.nomProjet.trim() || sansAccent(p.nomProjet) === sansAccent(d.nom) ? (p.options.length === 1 ? `votre projet « ${p.options[0]} »` : "votre projet") : `votre projet « ${p.nomProjet} »`;
  const donnees: DonneesConfirmation = {
    ...p,
    nomProjet,
    prenom: d.prenom,
    numero: q.numero,
    sousTotal: Number(q.sousTotal), tps: Number(q.tps), tvq: Number(q.tvq), total: Number(q.total),
    paiement: { interacCourriel: identite.interacCourriel ?? identite.courriel, interacQuestion: identite.interacQuestion, interacReponse: identite.interacReponse, chequeOrdre: identite.raisonSociale || identite.nom, adresse: identite.adresseComplete },
    lienSoumission: publicSignUrl(q.id),
    pieceJointe: !!q.signedAt,
  };
  const { sujet, html } = courrielConfirmation(identite, donnees, lireGabaritConfirmation(reglages.gabaritCourriel));
  const texto = q.lead && !q.lead.optOut && d.telephone ? textoConfirmation(identite, d.prenom) : null;
  return { a: d.courriel, sujet, html, texto, pieceJointe: donnees.pieceJointe };
}

/** R10 / R21 — aperçu depuis un plan calculé (dryRun : le projet peut ne pas exister encore). */
export async function apercuDepuisDemarrage(d: DonneesDemarrage): Promise<Apercu | null> {
  const q = await soumissionPour(d.quoteId);
  if (!q) return null;
  const { db } = await prismaOrg();
  const { cal } = await calendrierOrg(db);
  return rendre(q, {
    nomProjet: d.nomProjet, typeSoumission: d.typeSoumission,
    options: d.titresOptions.length ? d.titresOptions : optionsDepuisLignes(q),
    depot: d.acompteMontant != null ? { montant: d.acompteMontant, dateLimite: cal.decaler(cal.prochain(d.dateSignature), 3) } : null,
    dateDebut: d.plan.dateDebut, dateDebutStatut: d.dateDebutStatut, dureeJoursOuvrables: d.plan.joursOuvrables, dateFin: d.plan.dateFin,
    deroulement: d.plan.deroulement.map((e) => e.libelle),
    lienSuivi: d.projectId ? publicSuiviUrl(d.projectId) : null,
  });
}

function optionsDepuisLignes(q: Soumission): string[] {
  const signees = Array.isArray(q.signedOptions) ? (q.signedOptions as { description?: unknown }[]).map((s) => String(s.description ?? "")).filter(Boolean) : [];
  return (signees.length ? signees : q.lignes.map((l) => l.description)).map((x) => x.split("\n")[0].slice(0, 160)).slice(0, 12);
}

/** Aperçu du courriel de confirmation d'un projet dont le plan est généré (état réel de la base). */
export async function apercuConfirmation(projectId: string): Promise<({ ok: true } & Apercu) | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const ps = await db.projectStart.findUnique({ where: { projectId }, include: { project: { select: { name: true } } } });
  if (!ps) return { ok: false, error: "Le plan de ce projet n'est pas encore généré (projet_demarrer)." };
  const q = await soumissionPour(ps.quoteId);
  if (!q) return { ok: false, error: "Soumission du projet introuvable." };
  const { cal } = await calendrierOrg(db);
  const estimation = ps.estimateId ? await db.estimate.findUnique({ where: { id: ps.estimateId }, select: { resultat: true, typeSoumission: true } }) : null;
  const resultat = estimation?.resultat as unknown as ResultatEstimation | null;
  const titres = (resultat?.options ?? []).filter((o) => ps.optionsRetenues.includes(o.numero)).map((o) => o.titre);
  const taches = await db.scheduleTask.findMany({ where: { projectId, visibleClient: true, isMilestone: false }, orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }], select: { nom: true, libelleClient: true } });
  const debut = ps.dateDebutPrevue ? versJour(ps.dateDebutPrevue) : null;
  const fin = ps.dateFinPrevue ? versJour(ps.dateFinPrevue) : null;
  const signature = ps.dateSignature ? versJour(ps.dateSignature) : versJour(ps.genereLe);
  const a = await rendre(q, {
    nomProjet: ps.project.name, typeSoumission: estimation?.typeSoumission ?? q.typeSoumission ?? null,
    options: titres.length ? titres : optionsDepuisLignes(q),
    depot: ps.acompteMontant != null ? { montant: Number(ps.acompteMontant), dateLimite: cal.decaler(cal.prochain(signature), 3) } : null,
    dateDebut: debut, dateDebutStatut: ps.dateDebutStatut === "CONFIRMEE" ? "CONFIRMEE" : "A_CONFIRMER",
    dureeJoursOuvrables: debut && fin ? cal.compter(debut, fin) : null, dateFin: fin,
    deroulement: taches.map((t) => t.libelleClient ?? t.nom.replace(/ \(option \d+\)$/, "")),
    lienSuivi: publicSuiviUrl(projectId),
  });
  return { ok: true, ...a };
}

async function journaliser(projectId: string, statut: "ENVOYE" | "ECHEC" | "EN_ATTENTE_APPROBATION", contenu: string, copie?: Apercu) {
  const { db, orgId } = await prismaOrg();
  await db.projectStart.update({
    where: { projectId },
    data: { courrielConfirmationStatut: statut, ...(statut === "ENVOYE" ? { courrielConfirmationLe: new Date() } : {}), ...(copie ? { courrielConfirmationCopie: { a: copie.a, sujet: copie.sujet, html: copie.html, texto: copie.texto, le: new Date().toISOString() } as Prisma.InputJsonValue } : {}) },
  });
  await db.activity.create({ data: { organizationId: orgId, type: "COURRIEL", contenu, projectId } });
}

/** Texto d'accompagnement : jamais dans les heures de silence (planifié à leur fin). */
async function planifierTexto(leadId: string, body: string) {
  const { db, orgId } = await prismaOrg();
  // L2A-39 : jamais entre 20 h et 8 h (heure de Québec) ni dans les heures de silence du réglage.
  const { prochainEnvoiPermis } = await import("@/lib/heures-silence");
  const runAt = prochainEnvoiPermis(new Date());
  await db.scheduledJob.create({ data: { organizationId: orgId, type: "SEND_SMS", runAt, status: "PENDING", payload: { leadId, body: textoSansMontant(body) } as Prisma.InputJsonValue } });
}

/**
 * Envoie réellement le courriel de confirmation (copie signée jointe) et le texto. Lève une erreur si l'envoi
 * échoue (le job de réessai s'appuie dessus). `texto: false` pour un renvoi.
 */
export async function envoyerConfirmation(projectId: string, o: { texto?: boolean; automatique?: boolean } = {}): Promise<{ ok: true; a: string } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const ps = await db.projectStart.findUnique({ where: { projectId }, select: { quoteId: true } });
  if (!ps) return { ok: false, error: "Plan du projet non généré." };
  const a = await apercuConfirmation(projectId);
  if (!a.ok) return a;
  if (!a.a) {
    await journaliser(projectId, "ECHEC", "Courriel de confirmation non envoyé : le client n'a pas d'adresse courriel.");
    return { ok: false, error: "Le client n'a pas d'adresse courriel." };
  }
  const { sendEmail } = await import("@/lib/gmail");
  const { copieSignee } = await import("@/lib/soumission-copie-signee");
  const copie = await copieSignee(ps.quoteId).catch((e) => { journal.warn("[demarrage] copie signée illisible", (e as Error).message); return null; });
  try {
    await sendEmail({
      to: a.a, subject: a.sujet, html: a.html, ...(copie ? { pdfBuffer: copie.buffer, pdfFilename: copie.filename } : {}),
      envoi: { categorie: "CLIENT_TRANSACTION", gabarit: "confirmation_signature", automatique: o.automatique === true, source: "confirmation de projet" },
    });
  } catch (e) {
    // Refus de la garde d'envoi : définitif (pas de réessai), la raison remonte à l'écran / à l'alerte.
    if (!estEnvoiRefuse(e)) throw e;
    await journaliser(projectId, "ECHEC", `Courriel de confirmation refusé : ${e.message}`);
    return { ok: false, error: e.message };
  }
  await journaliser(projectId, "ENVOYE", `Courriel de confirmation envoyé à ${a.a} (« ${a.sujet} »).`, a);
  if (o.texto !== false && a.texto) {
    const q = await db.quote.findUnique({ where: { id: ps.quoteId }, select: { leadId: true } });
    if (q?.leadId) await planifierTexto(q.leadId, a.texto).catch((e) => journal.warn("[demarrage] texto de confirmation", (e as Error).message));
  }
  journal.info(`[demarrage] courriel de confirmation envoyé (projet ${projectId})`);
  return { ok: true, a: a.a };
}

/** Crée la demande d'approbation d'un envoi au client (R16). Rien ne part. */
export async function demanderEnvoi(projectId: string, type: TypeEnvoi, qui: { userId?: string | null; nom: string }) {
  const { mettreEnAttente, PREFIXE_APPROBATION } = await import("@/lib/ai/actions-en-attente");
  const r = await mettreEnAttente(`${PREFIXE_APPROBATION}${ACTION_ENVOI[type]}`, { projectId }, { canal: "crm", userId: qui.userId ?? null, nom: qui.nom });
  if (type === "confirmation") {
    const { db } = await prismaOrg();
    await db.projectStart.updateMany({ where: { projectId, courrielConfirmationStatut: { not: "ENVOYE" } }, data: { courrielConfirmationStatut: "EN_ATTENTE_APPROBATION" } });
  }
  return r;
}

/** R15 — à la fin de startProject lors d'une signature. Ne lève jamais (la signature ne doit pas en dépendre). */
export async function declencherConfirmation(projectId: string, numero: string): Promise<"ENVOYE" | "EN_ATTENTE_APPROBATION" | "DESACTIVE" | "ECHEC"> {
  const { db, orgId } = await prismaOrg();
  const { reglages } = await calendrierOrg(db);
  if (reglages.modeCourriel === "DESACTIVE") return "DESACTIVE";
  if (reglages.modeCourriel === "APPROBATION") {
    try {
      await demanderEnvoi(projectId, "confirmation", { nom: `Signature de ${numero}` });
      return "EN_ATTENTE_APPROBATION";
    } catch (e) {
      journal.error("[demarrage] demande d'approbation du courriel de confirmation", e);
      return "ECHEC";
    }
  }
  try {
    const r = await envoyerConfirmation(projectId, { automatique: true });
    if (r.ok) return "ENVOYE";
    const { texterAdmin, lienCrm } = await import("@/lib/notify-admin");
    await texterAdmin(`✉️ ${numero} : courriel de confirmation NON envoyé (${r.error}) ${lienCrm(`/projets/${projectId}`)}`, { cle: `confirmation:${projectId}` }).catch(() => undefined);
    return "ECHEC";
  } catch (e) {
    // R20 — échec d'envoi : réessais par la file de jobs (2/4/8/16 min), puis alerte.
    journal.error(`[demarrage] courriel de confirmation de ${numero} en échec, réessai planifié`, e);
    await journaliser(projectId, "ECHEC", `Courriel de confirmation : échec de l'envoi (${(e as Error).message.slice(0, 160)}). Nouvel essai automatique.`).catch(() => undefined);
    await db.scheduledJob.create({ data: { organizationId: orgId, type: "COURRIEL_CONFIRMATION", runAt: new Date(Date.now() + 120_000), status: "PENDING", payload: { projectId } as Prisma.InputJsonValue } }).catch((x) => journal.error("[demarrage] job de réessai", x));
    return "ECHEC";
  }
}

/** Job COURRIEL_CONFIRMATION : nouvel essai (une exception relance les réessais du répartiteur). */
export async function traiterCourrielConfirmation(job: { payload: unknown }): Promise<void> {
  const projectId = String((job.payload as { projectId?: unknown })?.projectId ?? "");
  const { db } = await prismaOrg();
  const ps = await db.projectStart.findUnique({ where: { projectId }, select: { courrielConfirmationStatut: true } });
  if (!ps || ps.courrielConfirmationStatut === "ENVOYE") return;
  const r = await envoyerConfirmation(projectId, { automatique: true });
  if (!r.ok) journal.warn(`[demarrage] réessai du courriel de confirmation abandonné : ${r.error}`);
}

// ── Autres envois au client (toujours après approbation) : aucun montant ──────────────────────────────────────

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function contexteSimple(projectId: string) {
  const { db } = await prismaOrg();
  const ps = await db.projectStart.findUnique({ where: { projectId }, include: { project: { select: { name: true } } } });
  if (!ps) return null;
  const q = await soumissionPour(ps.quoteId);
  if (!q) return null;
  const identite = await getIdentite();
  const tel = telephoneSoumission(identite);
  const pied = `<p>Pour toute question, répondez à ce courriel ou appelez-nous au ${echapper(tel)}.</p><p>${echapper(identite.signature)}<br/><span style="font-size:12px;color:#6b7280">${echapper(identite.nom)}</span></p>`;
  return { ps, q, identite, d: destinataire(q), pied };
}

/** Courriel « votre date de début a changé » (R13). Sans montant. */
export async function courrielDateDebut(projectId: string): Promise<{ ok: true; a: string | null; sujet: string; html: string } | { ok: false; error: string }> {
  const c = await contexteSimple(projectId);
  if (!c) return { ok: false, error: "Plan du projet non généré." };
  if (!c.ps.dateDebutPrevue) return { ok: false, error: "Aucune date de début sur ce projet." };
  const debut = dateLongue(versJour(c.ps.dateDebutPrevue));
  const fin = c.ps.dateFinPrevue ? dateLongue(versJour(c.ps.dateFinPrevue)) : null;
  return {
    ok: true, a: c.d.courriel,
    sujet: `Date de début de vos travaux — ${c.identite.nom}`,
    html: `<p>Bonjour ${echapper(c.d.prenom)},</p><p>Voici la date de début de vos travaux (${echapper(c.ps.project.name)}) : <strong>${debut}</strong>${fin ? `. Fin estimée : ${fin}` : ""}.</p><p>Si cette date ne vous convient pas, dites-le-nous et nous trouverons un autre moment.</p>${c.pied}`,
  };
}

/** Rappel du dépôt au client. Sans montant : il renvoie au courriel de confirmation et à la soumission. */
export async function courrielRappelDepot(projectId: string): Promise<{ ok: true; a: string | null; sujet: string; html: string } | { ok: false; error: string }> {
  const c = await contexteSimple(projectId);
  if (!c) return { ok: false, error: "Plan du projet non généré." };
  if (c.ps.acompteRecuLe) return { ok: false, error: "Le dépôt est déjà reçu." };
  return {
    ok: true, a: c.d.courriel,
    sujet: `Petit rappel : dépôt pour vos travaux — ${c.identite.nom}`,
    html: `<p>Bonjour ${echapper(c.d.prenom)},</p><p>Petit rappel amical : nous n'avons pas encore reçu le dépôt qui réserve votre date de début (${echapper(c.ps.project.name)}). Le montant et la façon de payer se trouvent dans votre courriel de confirmation et sur <a href="${echapper(publicSignUrl(c.q.id))}">la page de votre soumission</a>.</p><p>Si c'est déjà fait, merci — ne tenez pas compte de ce message.</p>${c.pied}`,
  };
}

export async function envoyerCourrielSimple(projectId: string, type: "date" | "depot"): Promise<{ ok: true; a: string } | { ok: false; error: string }> {
  const c = type === "date" ? await courrielDateDebut(projectId) : await courrielRappelDepot(projectId);
  if (!c.ok) return c;
  if (!c.a) return { ok: false, error: "Le client n'a pas d'adresse courriel." };
  const { contientMontant } = await import("@/lib/courriel/transactionnels");
  if (contientMontant(c.html.replace(/<[^>]+>/g, " "))) return { ok: false, error: "Courriel refusé : il contient un montant." };
  const { sendEmail } = await import("@/lib/gmail");
  try {
    await sendEmail({ to: c.a, subject: c.sujet, html: c.html, envoi: { categorie: "CLIENT_TRANSACTION", source: type === "date" ? "date de début des travaux" : "rappel de dépôt" } });
  } catch (e) {
    if (estEnvoiRefuse(e)) return { ok: false, error: e.message };
    throw e;
  }
  const { db, orgId } = await prismaOrg();
  await db.activity.create({ data: { organizationId: orgId, type: "COURRIEL", contenu: `Courriel envoyé à ${c.a} : « ${c.sujet} ».`, projectId } });
  return { ok: true, a: c.a };
}
