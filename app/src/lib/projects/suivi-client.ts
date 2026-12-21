/**
 * Lot 7.1 — page de SUIVI du projet pour le client (/suivi/<projet>/<sig>, publique, lecture seule) et ce qui la sert.
 *
 * Ce que le client voit, et RIEN d'autre : l'étape en mots simples, la frise des jalons (sans « matériel » ni « facturé »),
 * les dates prévues et l'heure d'arrivée, le déroulement (libellés montrés au client), les photos cochées « visibles au
 * client », « ce que vous devez préparer » (mêmes textes que le courriel de confirmation), le dépôt de la soumission
 * signée (montant et reçu / attendu) et le lien vers la soumission signée. Jamais de coût interne, d'heures, de marge,
 * de budget, de nom de fournisseur ni de sous-traitant.
 *
 * Accès : jeton HMAC du PROJET (lib/public-link.ts, clé dérivée propre aux suivis). Projet inconnu ou jeton invalide →
 * `null` dans les deux cas (la page répond le même 404). Lectures par prismaOrg() : l'appelant public se place dans
 * l'organisation de la LIGNE (dansOrgDeLigne("Project", …)).
 */
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { publicSignUrl, publicSuiviUrl, verifyProjectToken } from "@/lib/public-link";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { jourQuebec, versJour, type Jour } from "./calendrier";
import { jalonsProjet, type Jalon } from "./jalons";
import { deroulementProjet } from "./lecture";
import { calendrierOrg } from "./start";
import { GABARIT_DEFAUT, dateLongue, lireGabaritConfirmation } from "./courriel-confirmation";

export interface JalonClient {
  cle: Jalon["cle"];
  libelle: string;
  etat: Jalon["etat"];
  date: Jour | null;
  detail: string | null;
}

export interface EtapeDeroulement {
  libelle: string;
  debut: Jour;
  fin: Jour;
  etat: "fait" | "en_cours" | "a_venir";
}

export interface DonneesSuivi {
  nomProjet: string;
  prenom: string;
  statut: string;
  etape: { titre: string; detail: string | null };
  jalons: JalonClient[];
  dates: { debut: Jour | null; fin: Jour | null; debutAConfirmer: boolean; heureArrivee: string | null };
  deroulement: EtapeDeroulement[];
  photos: { id: string; date: Jour }[];
  preparer: string[];
  /** Dépôt de la soumission SIGNÉE seulement (jamais la marge ni le budget). */
  depot: { montant: number; recu: boolean; recuLe: Jour | null } | null;
  soumission: { numero: string; lien: string } | null;
  /**
   * Conception 3D de référence (I5) : version signée du configurateur (lecture seule), ses choix en mots. Jamais de
   * prix. null = aucune version signée (la page ne montre rien de nouveau).
   */
  conception?: { libelle: string; version: number; lien: string; recap: string[] } | null;
}

/** Jalons montrés au client : ni « matériel » (comptes d'achats) ni « facturé ». Le prochain à franchir est recalculé. PUR. */
export function jalonsPourClient(jalons: Jalon[]): JalonClient[] {
  const gardes = jalons.filter((j) => j.cle !== "materiel" && j.cle !== "facture");
  const prochain = gardes.findIndex((j) => j.etat !== "fait");
  return gardes.map((j, i) => ({
    cle: j.cle,
    libelle: j.libelle,
    etat: j.etat === "fait" ? "fait" : i === prochain ? "en_cours" : "a_venir",
    date: j.date,
    // « prévue, dépassée » est un repère interne : le client lit « prévue ».
    detail: j.detail === "prévue, dépassée" ? "prévue" : j.detail,
  }));
}

/** Étape en mots simples. PUR. */
export function etapeClient(e: { statut: string; paye: boolean; depotAttendu: boolean; debut: Jour | null; fin: Jour | null; debutAConfirmer: boolean }, aujourdhui: Jour): { titre: string; detail: string | null } {
  const le = (j: Jour) => dateLongue(j);
  if (e.statut === "ANNULE") return { titre: "Projet annulé", detail: null };
  if (e.statut === "EN_PAUSE") return { titre: "Travaux en pause", detail: "Nous vous tenons au courant de la reprise." };
  if (e.statut === "TERMINE") return { titre: "Travaux terminés", detail: e.paye ? "Merci de votre confiance !" : null };
  // Projet PLANIFIÉ dont le dépôt n'est pas reçu : « en attente du dépôt » même si la date de début est passée (L2B-12 ;
  // avant, une date passée affichait « Travaux en cours » alors que rien n'avait commencé).
  if (e.statut !== "EN_COURS" && e.depotAttendu) return { titre: "En attente de votre dépôt", detail: "Le dépôt réserve votre date de début." };
  if (e.statut === "EN_COURS" || (e.debut && e.debut <= aujourdhui)) return { titre: "Travaux en cours", detail: e.fin ? `Fin prévue le ${le(e.fin)}.` : null };
  if (e.debut && e.debutAConfirmer) return { titre: "Date de début à confirmer", detail: `Date visée : ${le(e.debut)}. Nous vous appelons pour la confirmer.` };
  if (e.debut) return { titre: "Travaux planifiés", detail: `Début prévu le ${le(e.debut)}.` };
  return { titre: "Préparation de votre projet", detail: "Nous vous appelons pour fixer la date de début." };
}

/** Déroulement vu du client : fait / en cours / à venir. PUR. */
export function etatsDeroulement(etapes: { libelle: string; debut: Jour; fin: Jour; terminee: boolean }[], aujourdhui: Jour): EtapeDeroulement[] {
  return etapes.map((t) => ({ libelle: t.libelle, debut: t.debut, fin: t.fin, etat: t.terminee || t.fin < aujourdhui ? "fait" : t.debut <= aujourdhui ? "en_cours" : "a_venir" }));
}

/** « Ce que vous devez préparer » : gabarit de l'organisation, sinon textes par défaut (comme le courriel de confirmation). PUR. */
export function textesAPreparer(gabarit: unknown, typeSoumission: string | null): string[] {
  const g = lireGabaritConfirmation(gabarit);
  const type = typeSoumission ?? "EXTERIEUR";
  return g.preparer?.[type] ?? GABARIT_DEFAUT.preparer[type] ?? [];
}

/** Données de la page de suivi (sans contrôle de jeton : aperçu du CRM et page publique). null = projet inconnu. */
export async function lireSuiviClient(projectId: string, maintenant = new Date()): Promise<DonneesSuivi | null> {
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, status: true, paye: true, dateDebut: true, dateFin: true, heureArrivee: true, client: { select: { name: true } } },
  });
  if (!p) return null;
  const aujourdhui = jourQuebec(maintenant);
  const [ps, q, jalons, deroulement, photos, { reglages }] = await Promise.all([
    db.projectStart.findUnique({ where: { projectId }, select: { quoteId: true, dateDebutPrevue: true, dateFinPrevue: true, dateDebutStatut: true, acompteMontant: true, acompteRecuLe: true } }),
    db.quote.findFirst({ where: { projectId, status: "ACCEPTE" }, orderBy: [{ signedAt: "desc" }, { createdAt: "desc" }], select: { id: true, numero: true, typeSoumission: true } }),
    jalonsProjet(projectId, maintenant),
    deroulementProjet(projectId),
    db.document.findMany({
      where: { projectId, visibleClient: true, type: { startsWith: "image/" } },
      orderBy: [{ prisLe: "desc" }, { createdAt: "desc" }],
      select: { id: true, prisLe: true, createdAt: true },
      take: 60,
    }),
    calendrierOrg(db),
  ]);
  const j = (d: Date | null | undefined) => (d ? versJour(d) : null);
  const debut = j(p.dateDebut) ?? j(ps?.dateDebutPrevue);
  const fin = j(p.dateFin) ?? j(ps?.dateFinPrevue);
  const debutAConfirmer = ps?.dateDebutStatut === "A_CONFIRMER" && p.status === "PLANIFIE";
  const ref = await import("@/lib/configurateur-3d/serveur/signature").then((m) => m.signaturesDeProjet(projectId)).then((l) => l[0] ?? null).catch(() => null);
  const depot = ps?.acompteMontant != null ? { montant: Number(ps.acompteMontant), recu: !!ps.acompteRecuLe, recuLe: ps.acompteRecuLe ? jourQuebec(ps.acompteRecuLe) : null } : null;
  return {
    nomProjet: p.name,
    prenom: p.client.name.trim().split(/\s+/)[0] ?? "",
    statut: p.status,
    etape: etapeClient({ statut: p.status, paye: p.paye, depotAttendu: !!depot && !depot.recu, debut, fin, debutAConfirmer }, aujourdhui),
    jalons: jalonsPourClient(jalons),
    dates: { debut, fin, debutAConfirmer, heureArrivee: p.heureArrivee || null },
    deroulement: etatsDeroulement(deroulement, aujourdhui),
    photos: photos.map((d) => ({ id: d.id, date: jourQuebec(d.prisLe ?? d.createdAt) })),
    preparer: textesAPreparer(reglages.gabaritCourriel, q?.typeSoumission ?? null),
    depot,
    soumission: q ? { numero: q.numero, lien: publicSignUrl(q.id) } : null,
    conception: ref ? { libelle: ref.libelle, version: ref.version, lien: ref.lien, recap: ref.recapitulatif ? ref.recapitulatif.split("\n") : [] } : null,
  };
}

/** Page publique : jeton du PROJET exigé. Projet inconnu et jeton invalide donnent le même null (même 404). */
export async function ouvrirSuiviPublic(projectId: string, sig: string, maintenant = new Date()): Promise<DonneesSuivi | null> {
  if (!verifyProjectToken(projectId, sig)) return null;
  return lireSuiviClient(projectId, maintenant);
}

/**
 * Photo servie par la route publique : jeton du projet ET document de CE projet, image, cochée « visible au client ».
 * null sinon (même réponse pour toutes les causes).
 */
export async function photoSuiviPublique(projectId: string, sig: string, documentId: string): Promise<{ id: string; cheminFichier: string } | null> {
  if (!verifyProjectToken(projectId, sig) || !documentId) return null;
  const { db } = await prismaOrg();
  return db.document.findFirst({ where: { id: documentId, projectId, visibleClient: true, type: { startsWith: "image/" } }, select: { id: true, cheminFichier: true } });
}

// ── Côté CRM ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Photos du projet (rattachées au projet) avec leur case « visible au client ». */
export async function photosDuProjet(projectId: string) {
  const { db } = await prismaOrg();
  const docs = await db.document.findMany({
    where: { projectId, type: { startsWith: "image/" } },
    orderBy: [{ prisLe: "desc" }, { createdAt: "desc" }],
    select: { id: true, nom: true, prisLe: true, createdAt: true, visibleClient: true },
    take: 300,
  });
  return docs.map((d) => ({ id: d.id, nom: d.nom, date: jourQuebec(d.prisLe ?? d.createdAt), visibleClient: d.visibleClient }));
}

/** Coche / décoche « visible au client ». Seulement une IMAGE rattachée à un projet. Renvoie le projet touché. */
export async function changerPhotoVisible(documentId: string, visible: boolean): Promise<{ ok: true; projectId: string } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const d = await db.document.findUnique({ where: { id: documentId }, select: { projectId: true, type: true } });
  if (!d?.projectId) return { ok: false, error: "Photo introuvable ou non rattachée à un projet." };
  if (!d.type?.startsWith("image/")) return { ok: false, error: "Seules les photos peuvent être montrées au client." };
  await db.document.update({ where: { id: documentId }, data: { visibleClient: visible } });
  return { ok: true, projectId: d.projectId };
}

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Courriel sobre avec le lien de suivi. AUCUN montant (vérifié à l'envoi). */
export async function courrielLienSuivi(projectId: string): Promise<{ ok: true; a: string | null; sujet: string; html: string; lien: string } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { name: true, client: { select: { name: true, email: true } } } });
  if (!p) return { ok: false, error: "Projet introuvable." };
  // Courriel : celui du client, sinon celui du contact du lead de la soumission acceptée.
  const q = p.client.email ? null : await db.quote.findFirst({ where: { projectId, status: "ACCEPTE" }, orderBy: { signedAt: "desc" }, select: { lead: { select: { contacts: { select: { email: true }, orderBy: { ordre: "asc" }, take: 1 } } } } });
  const a = p.client.email ?? q?.lead?.contacts[0]?.email ?? null;
  const identite = await getIdentite();
  const prenom = p.client.name.trim().split(/\s+/)[0] || "bonjour";
  const lien = publicSuiviUrl(projectId);
  const tel = telephoneSoumission(identite);
  return {
    ok: true,
    a,
    lien,
    sujet: `Suivez l'avancement de vos travaux — ${identite.nom}`,
    html:
      `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:620px">` +
      `<p>Bonjour ${echapper(prenom)},</p>` +
      `<p>Voici le lien de votre page de suivi pour ${echapper(p.name)} : l'étape où en sont les travaux, les dates prévues, les photos d'avancement et ce qu'il faut préparer.</p>` +
      `<p><a href="${echapper(lien)}">Voir le suivi de mes travaux</a></p>` +
      `<p>Gardez ce courriel : le lien reste le même pendant tout le projet.</p>` +
      `<p>Pour toute question, répondez à ce courriel ou appelez-nous au ${echapper(tel)}.</p>` +
      `<p>${echapper(identite.signature)}<br/><span style="font-size:12px;color:#6b7280">${echapper(identite.nom)}</span></p></div>`,
  };
}

/** ENVOI RÉEL du lien de suivi (appelé seulement à l'approbation). */
export async function envoyerLienSuivi(projectId: string): Promise<{ ok: true; a: string } | { ok: false; error: string }> {
  const c = await courrielLienSuivi(projectId);
  if (!c.ok) return c;
  if (!c.a) return { ok: false, error: "Le client n'a pas d'adresse courriel." };
  const { contientMontant } = await import("@/lib/courriel/transactionnels");
  if (contientMontant(c.html.replace(/<[^>]+>/g, " "))) return { ok: false, error: "Courriel refusé : il contient un montant." };
  const { sendEmail } = await import("@/lib/gmail");
  try {
    await sendEmail({ to: c.a, subject: c.sujet, html: c.html, envoi: { categorie: "CLIENT_TRANSACTION", source: "lien de suivi de chantier" } });
  } catch (e) {
    const { estEnvoiRefuse } = await import("@/lib/envoi/erreurs");
    if (estEnvoiRefuse(e)) return { ok: false, error: e.message };
    throw e;
  }
  const { db, orgId } = await prismaOrg();
  await db.activity.create({ data: { organizationId: orgId, type: "COURRIEL", contenu: `Lien de suivi envoyé à ${c.a} : « ${c.sujet} ».`, projectId } });
  return { ok: true, a: c.a };
}
