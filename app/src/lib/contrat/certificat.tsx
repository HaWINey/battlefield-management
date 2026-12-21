/**
 * Plan 22 — après la signature : PDF figé relu, document rattaché au projet, et CERTIFICAT DE GARANTIE DATÉ quand le
 * projet passe à « terminé » (dates de début et d'expiration de chaque garantie). Le contrat signé n'est JAMAIS
 * touché : seule la page Certificat est régénérée, ajoutée au dossier du projet, puis envoyée au client après
 * l'approbation de l'admin (courriel transactionnel, sans montant).
 */
import * as React from "react";
import { randomUUID } from "node:crypto";
import { renderToBuffer } from "@react-pdf/renderer";
import type { ProjectStatus } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { logosPdf } from "@/lib/marque/serveur";
import { cleTeleversement, nouvelleCle, stockage } from "@/lib/storage";
import { journal } from "@/lib/journal";
import { dateHeureQuebec } from "@/lib/soumission-copie-signee";
import { auditSansCompte } from "./audit";
import { lignesCertificat } from "./garantie";
import { CERTIFICAT } from "./garantie-textes";
import { CertificatGarantiePdf } from "./pdf";
import type { ContratDonnees, LigneGarantie } from "./types";

type Element = Parameters<typeof renderToBuffer>[0];
const lignesDe = (v: unknown): LigneGarantie[] => (Array.isArray(v) ? (v as LigneGarantie[]) : []);
const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dateLongue = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(d);

/** Aujourd'hui à Québec, comme date sans heure. */
export function jourQuebec(d: Date = new Date()): Date {
  return new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(d)}T00:00:00.000Z`);
}

/** PDF combiné figé à la signature (soumission + contrat + certificat de garantie). null = aucun contrat signé. */
export async function pdfContratSigne(quoteId: string): Promise<{ buffer: Buffer; filename: string } | null> {
  const { db } = await prismaOrg();
  const c = await db.contratSigne.findUnique({ where: { quoteId }, select: { documentId: true, quote: { select: { numero: true } } } });
  if (!c?.documentId) return null;
  const doc = await db.document.findUnique({ where: { id: c.documentId }, select: { cheminFichier: true } });
  if (!doc) return null;
  return { buffer: await stockage().get(cleTeleversement(doc.cheminFichier)), filename: `${c.quote.numero}-contrat-signe.pdf` };
}

/** Le projet vient d'être créé pour cette soumission : son document « Contrat » rejoint le dossier du projet. */
export async function rattacherContratAuProjet(quoteId: string): Promise<void> {
  const { db } = await prismaOrg();
  const c = await db.contratSigne.findUnique({ where: { quoteId }, select: { documentId: true, quote: { select: { projectId: true, clientId: true } } } });
  if (!c?.documentId || !c.quote.projectId) return;
  await db.document.updateMany({ where: { id: c.documentId }, data: { projectId: c.quote.projectId, ...(c.quote.clientId ? { clientId: c.quote.clientId } : {}) } });
}

/**
 * Génère (ou regénère) le certificat DATÉ d'un contrat signé : PDF d'une page ajouté au dossier du projet.
 * Renvoie l'id du document. Le contrat signé et son PDF combiné ne changent pas.
 */
export async function genererCertificatDate(quoteId: string, finTravaux: Date): Promise<string | null> {
  const { db, orgId } = await prismaOrg();
  const c = await db.contratSigne.findUnique({ where: { quoteId }, include: { quote: { select: { numero: true, projectId: true, clientId: true, leadId: true, signaturePath: true } } } });
  if (!c) return null;
  const d = c.donneesSnapshot as unknown as ContratDonnees;
  const identite = await getIdentite();
  const image = c.quote.signaturePath ? await stockage().get(cleTeleversement(c.quote.signaturePath)).catch(() => null) : null;
  const quand = dateHeureQuebec(c.signedAt);
  const pdf = Buffer.from(await renderToBuffer(
    <CertificatGarantiePdf h={{ identite, logos: await logosPdf(identite.marque) }} signature={{ nom: c.signedName, quand, ip: c.signedIp, image }}
      certificat={{
        client: d.client.noms, adresseTravaux: d.travaux.adresseComplete, numero: c.quote.numero,
        lignes: lignesCertificat(lignesDe(c.garantiesSnapshot), finTravaux, CERTIFICAT.enAttente), signeLe: quand,
        telephone: d.entreprise.telephone, courriel: d.entreprise.courriel, finTravaux: dateLongue(finTravaux),
      }} /> as unknown as Element,
  ));
  const cle = await nouvelleCle(`certificat-garantie-${randomUUID()}.pdf`);
  await stockage().put(cle, pdf, "application/pdf");
  const doc = await db.document.create({
    data: { organizationId: orgId, nom: `${c.quote.numero}-certificat-garantie.pdf`, cheminFichier: cle, type: "application/pdf", taille: pdf.length, categorie: "CONTRAT", clientId: c.quote.clientId, leadId: c.quote.leadId, projectId: c.quote.projectId },
  });
  await db.contratSigne.update({ where: { quoteId }, data: { garantieDebutLe: finTravaux, certificatDocumentId: doc.id } });
  return doc.id;
}

export const ACTION_ENVOI_CERTIFICAT = "contrat.envoyerCertificat";

/**
 * Changement de statut d'un projet (liste, fiche, connecteur) : point d'accroche UNIQUE. Ne lève jamais.
 * → TERMINE : date de fin posée, certificats datés générés pour chaque contrat signé du projet, et demande
 *   d'approbation de l'envoi au client (rien ne part sans l'admin).
 * TERMINE → autre : date de fin effacée ; les garanties dont le certificat n'est pas encore parti repassent à
 *   « à compter de la fin des travaux ».
 */
export async function surStatutProjet(projectId: string, avant: ProjectStatus, apres: ProjectStatus, qui: { userId?: string | null; nom: string }): Promise<void> {
  if (avant === apres || (avant !== "TERMINE" && apres !== "TERMINE")) return;
  try {
    const { db } = await prismaOrg();
    const contrats = await db.contratSigne.findMany({ where: { quote: { projectId } }, select: { quoteId: true, certificatEnvoyeLe: true, garantieDebutLe: true, quote: { select: { numero: true } } } });
    if (apres !== "TERMINE") {
      // termineLe est vidé par le déclencheur project_termine_le (vidéothèque).
      const aReprendre = contrats.filter((c) => !c.certificatEnvoyeLe && c.garantieDebutLe).map((c) => c.quoteId);
      if (aReprendre.length) await db.contratSigne.updateMany({ where: { quoteId: { in: aReprendre } }, data: { garantieDebutLe: null, certificatDocumentId: null } });
      return;
    }
    // termineLe est posé par le déclencheur project_termine_le (vidéothèque) au passage à TERMINE.
    const p = await db.project.findUnique({ where: { id: projectId }, select: { termineLe: true } });
    const maintenant = p?.termineLe ?? new Date();
    const fin = jourQuebec(maintenant);
    for (const c of contrats) {
      // Certificat déjà envoyé au client : ses dates ne bougent plus.
      if (c.certificatEnvoyeLe) continue;
      const docId = await genererCertificatDate(c.quoteId, fin);
      if (!docId) continue;
      await auditSansCompte("PROJECT", projectId, qui.nom, `Projet terminé : certificat de garantie de ${c.quote.numero} généré (garanties à compter du ${dateLongue(fin)})`);
      const { mettreEnAttente, PREFIXE_APPROBATION } = await import("@/lib/ai/actions-en-attente");
      await mettreEnAttente(`${PREFIXE_APPROBATION}${ACTION_ENVOI_CERTIFICAT}`, { quoteId: c.quoteId }, { canal: "crm", userId: qui.userId ?? null, nom: `Fin du projet (${c.quote.numero})` })
        .catch((e) => journal.error(`[contrat] demande d'approbation du certificat de ${c.quote.numero}`, e));
    }
  } catch (e) {
    journal.error(`[contrat] fin de projet ${projectId} : certificat de garantie non généré`, e);
  }
  // J1 : fiche « installé » figée à la clôture (après les certificats : les garanties ont leur date de début). Au mieux.
  try {
    const { figerInstalle } = await import("@/lib/configurateur-3d/serveur/installe");
    await figerInstalle(projectId, { par: `${qui.nom} (fin du projet)` });
  } catch (e) {
    journal.warn(`[configurateur] fin de projet ${projectId} : fiche « installé » non figée : ${(e as Error).message}`);
  }
}

/** Courriel transactionnel du certificat de garantie (aucun montant). */
export function courrielCertificat(identite: { nom: string; signature: string; telephoneSoumissions: string | null; site: string | null }, p: { destNom: string; numero: string }): { sujet: string; html: string } {
  const pied = [identite.nom, identite.telephoneSoumissions, identite.site].filter(Boolean).map((x) => echapper(String(x))).join(" · ");
  return {
    sujet: `Votre certificat de garantie — ${identite.nom}`,
    html:
      `<p>Bonjour ${echapper(p.destNom)},</p>` +
      `<p>Vos travaux sont terminés. Merci encore de votre confiance !</p>` +
      `<p>Vous trouverez ci-joint votre <strong>certificat de garantie</strong> (soumission ${echapper(p.numero)}), avec la date de début et la date d'expiration de chaque garantie. Conservez-le avec votre contrat signé.</p>` +
      `<p>Pour une demande de service sous garantie, répondez simplement à ce courriel${identite.telephoneSoumissions ? ` ou appelez-nous au ${echapper(identite.telephoneSoumissions)}` : ""}.</p>` +
      `<p>Au plaisir,<br/>${echapper(identite.signature)}<br/><span style="font-size:12px;color:#6b7280">${pied}</span></p>`,
  };
}

/** Envoie le certificat daté au client. Lève une erreur si l'envoi échoue. */
export async function envoyerCertificat(quoteId: string): Promise<{ ok: true; a: string } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const c = await db.contratSigne.findUnique({
    where: { quoteId },
    select: { certificatDocumentId: true, garantieDebutLe: true, signedName: true, quote: { select: { numero: true, projectId: true, client: { select: { name: true, email: true } }, lead: { select: { contacts: { select: { nom: true, email: true }, orderBy: { ordre: "asc" }, take: 1 } } } } } },
  });
  if (!c) return { ok: false, error: "Aucun contrat signé pour cette soumission." };
  if (!c.certificatDocumentId || !c.garantieDebutLe) return { ok: false, error: "Le certificat daté n'existe pas encore : il est généré quand le projet passe à « terminé »." };
  const a = c.quote.client?.email ?? c.quote.lead?.contacts[0]?.email ?? null;
  if (!a) return { ok: false, error: "Le client n'a pas d'adresse courriel." };
  const doc = await db.document.findUnique({ where: { id: c.certificatDocumentId }, select: { cheminFichier: true, nom: true } });
  if (!doc) return { ok: false, error: "Fichier du certificat introuvable." };
  const identite = await getIdentite();
  const nom = c.quote.client?.name ?? c.quote.lead?.contacts[0]?.nom ?? c.signedName;
  const { sujet, html } = courrielCertificat(identite, { destNom: nom.split(/\s+/)[0] || nom, numero: c.quote.numero });
  const { sendEmail } = await import("@/lib/gmail");
  try {
    await sendEmail({ to: a, subject: sujet, html, pdfBuffer: await stockage().get(cleTeleversement(doc.cheminFichier)), pdfFilename: doc.nom, envoi: { categorie: "CLIENT_TRANSACTION", source: "certificat de garantie" } });
  } catch (e) {
    const { estEnvoiRefuse } = await import("@/lib/envoi/erreurs");
    if (estEnvoiRefuse(e)) return { ok: false, error: e.message };
    throw e;
  }
  await db.contratSigne.update({ where: { quoteId }, data: { certificatEnvoyeLe: new Date() } });
  return { ok: true, a };
}
