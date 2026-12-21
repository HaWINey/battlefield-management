/**
 * Génération d'une soumission (DOCX + PDF + devis BROUILLON) — code partagé par l'écran du devis IA
 * (app/(app)/devis/ia/actions.ts), l'estimateur V2 et le connecteur Claude (outil MCP generer_soumission).
 * Module SANS "use server" : ces fonctions reçoivent l'utilisateur déjà vérifié par l'appelant (action() ou MCP)
 * et ne doivent jamais être exportées d'un fichier "use server" (elles y deviendraient appelables sans contrôle).
 */
import { plageDuBrouillon } from "@/lib/soumissions/montants";
import { chargerRendusSoumission } from "@/lib/soumission-rendus";
import { createElement } from "react";
import { randomUUID } from "node:crypto";
import { renderToBuffer } from "@react-pdf/renderer";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { journal } from "@/lib/journal";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { nouvelleCle, stockage } from "@/lib/storage";
import { buildCourriel, type SoumissionDraft } from "@/lib/soumission-ai";
import type { EstimationDetail } from "@/lib/soumission-estimate";
import { MARKUP } from "@/lib/soumission-pricing";
import { publicSignUrl } from "@/lib/public-link";
import { avisGoogle } from "@/lib/avis-google";
import { generateSoumissionDocx } from "@/lib/soumission-docx";
import { getIdentite } from "@/lib/organisation/parametres";
import { SoumissionPdf } from "@/lib/pdf/soumission-pdf";
import { logosPdf } from "@/lib/marque/serveur";
import { estTypeSoumission, verifierListeClient, type TypeSoumissionValeur } from "@/lib/soumission-types";
import { dureesOptions, erreurDebutProbable } from "@/lib/soumission-echeancier";
import { MESSAGE_ECHEC_REGENERATION, avecNumeroDevis, messageEchecCreationDevis, numeroSuivant, prefixeDevis } from "@/lib/devis-numero";
import { erreurForfait, forfaitValide, lignesDevis, taxesSur, totauxDevis } from "@/lib/soumission-choix";
import { versementsValides } from "@/lib/soumission-versements";
import { MAX_TITRE_OPTION, noteInterne, typeDouteux } from "@/lib/soumission-controles";
import { contenuVide, erreurContenu, lireContenu, rolesDepuisContenu } from "@/lib/soumissions/contenu-pdf";

/** Id de devis au format cuid (« c » + 24 caractères), attribué avant la création (même id pour le PDF et le devis). */
export function nouvelIdDevis(): string {
  return `c${randomUUID().replace(/-/g, "").slice(0, 24)}`;
}

export const D = (v: number) => new Prisma.Decimal(Math.round(v * 100) / 100);

/** « 2 juillet 2026 » (« 1er » pour le premier du mois). */
export function dateFR(d = new Date()): string {
  const jour = d.getDate();
  const mois = new Intl.DateTimeFormat("fr-CA", { month: "long" }).format(d);
  return `${jour === 1 ? "1er" : jour} ${mois} ${d.getFullYear()}`;
}

/** Complète les infos client du brouillon depuis la fiche du lead rattaché. */
export async function fusionnerLead(draft: SoumissionDraft, leadId?: string | null): Promise<void> {
  if (!leadId) return;
  const lead = await (await prismaOrg()).db.lead.findUnique({
    where: { id: leadId },
    include: { contacts: { orderBy: { ordre: "asc" }, take: 1 }, client: true },
  });
  if (!lead) return;
  const contact = lead.contacts[0];
  if (!draft.client.nom) draft.client.nom = contact?.nom ?? lead.client?.name ?? lead.title;
  if (!draft.client.adresse) {
    const adr = [lead.address, lead.city, lead.postalCode].filter(Boolean).join(", ");
    draft.client.adresse = adr || lead.client?.address || null;
  }
  if (!draft.client.telephone) {
    draft.client.telephone = lead.phone ?? contact?.telephone ?? lead.client?.phone ?? null;
  }
  if (!draft.client.courriel) {
    draft.client.courriel = contact?.email ?? lead.client?.email ?? null;
  }
}

/** Complète les infos client du brouillon depuis la fiche CLIENT (estimation faite depuis la fiche d'un client sans lead). */
export async function fusionnerClient(draft: SoumissionDraft, clientId?: string | null): Promise<void> {
  if (!clientId) return;
  const c = await (await prismaOrg()).db.client.findUnique({ where: { id: clientId }, include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } } });
  if (!c) return;
  const contact = c.contacts[0];
  if (!draft.client.nom) draft.client.nom = contact?.nom ?? c.name;
  if (!draft.client.adresse) draft.client.adresse = [c.address, c.city].filter(Boolean).join(", ") || null;
  if (!draft.client.telephone) draft.client.telephone = c.phone ?? contact?.telephone ?? null;
  if (!draft.client.courriel) draft.client.courriel = c.email ?? contact?.email ?? null;
}

export interface GenerationResult {
  ok: boolean;
  error?: string;
  /** Points non bloquants (ex. un montant « $ » dans une exclusion). */
  avertissements?: string[];
  quoteId?: string;
  numero?: string;
  pdfDocId?: string;
  docxDocId?: string;
  courriel?: string;
}

/**
 * Taxes et totaux selon la RÈGLE DE LA SIGNATURE (lib/soumission-choix.ts) : TPS et TVQ
 * calculées une fois sur le montant avant taxes du choix, arrondies au cent. Le document
 * affiche donc exactement ce que le client signera (avant : somme des taxes de chaque
 * option, jusqu'à 1 ¢ d'écart). Totaux du devis = le forfait s'il existe, sinon toutes
 * les options. Un forfait invalide est retiré (la vérification l'a déjà refusé).
 */
function normaliserTotaux(draft: SoumissionDraft): void {
  // Modalités de paiement : l'acompte (lu partout) = 1er versement.
  if (versementsValides(draft.versements)) draft.acomptePct = draft.versements[0];
  for (const o of draft.options) Object.assign(o, taxesSur(o.ht));
  // Plan 25 : contenu du PDF détaillé lu tel quel ; ajouts (parent) = AJOUT qui requiert sa partie (lignes et page de signature).
  const contenu = lireContenu(draft.contenu ?? null);
  if (contenu) { draft.contenu = contenu; draft.options = rolesDepuisContenu(draft.options, contenu); } else delete draft.contenu;
  draft.forfait = forfaitValide(draft);
  draft.totaux = totauxDevis(draft);
  // Plan 24 : plusieurs options sans forfait → le devis vaut la configuration RECOMMANDÉE (jamais la somme de toutes
  // les options) ; à la signature, il prendra le montant signé.
  if (draft.options.length > 1 && !draft.forfait) {
    const r = plageDuBrouillon(draft).recommande;
    draft.totaux = { ht: r.ht, tps: r.tps, tvq: r.tvq, ttc: r.ttc, acompte: r.acompte, solde: Math.round((r.ttc - r.acompte) * 100) / 100 };
  }
}

/**
 * Vérifie le type et les listes visibles par le client (hypothèses, exclusions).
 * Ne modifie pas le brouillon : bloque (erreur) ou avertit seulement.
 */
function verifierAvantGeneration(
  draft: SoumissionDraft,
  type: unknown,
): { erreur: string } | { type: TypeSoumissionValeur; avertissements: string[] } {
  if (!estTypeSoumission(type)) return { erreur: "Type de soumission invalide." };
  if (draft.debutProbable != null && typeof draft.debutProbable !== "string") return { erreur: "Début probable : format invalide." };
  const erreurDebut = erreurDebutProbable(draft.debutProbable);
  if (erreurDebut) return { erreur: erreurDebut };
  if (draft.forfait != null) {
    const f = draft.forfait as unknown as Record<string, unknown>;
    if (typeof f !== "object" || !Array.isArray(f.options) || typeof f.ht !== "number" || typeof f.titre !== "string" || (f.texte != null && typeof f.texte !== "string")) {
      return { erreur: "Forfait : format invalide." };
    }
    if (f.titre.length > 80 || (typeof f.texte === "string" && f.texte.length > 1200)) return { erreur: "Forfait : texte trop long." };
  }
  const erreurF = erreurForfait(draft);
  if (erreurF) return { erreur: erreurF };
  // Plan 25 : parents des ajouts et rabais « si on fait tout » (jamais avec un forfait).
  const erreurC = erreurContenu({ options: draft.options, forfait: forfaitValide(draft), contenu: lireContenu(draft.contenu ?? null) });
  if (erreurC) return { erreur: erreurC };
  if (draft.versements != null && !versementsValides(draft.versements)) {
    return { erreur: "Modalités de paiement invalides : 2 à 4 versements de 5 à 95 %, total 100 % (ex. 20/80, 30/30/40)." };
  }
  // Textes imprimés tels quels : jamais une note interne, jamais un paragraphe en guise de titre (constat SOU-2026-0071).
  const interne = noteInterne(draft.projet);
  if (interne) return { erreur: `Le champ « Projet » est imprimé dans la soumission et contient une note interne (« ${interne} »). Gardez un titre court pour le client.` };
  for (const o of draft.options) {
    if ((o.titre ?? "").length > MAX_TITRE_OPTION) return { erreur: `Option ${o.numero} : titre trop long (${o.titre.length} caractères, max ${MAX_TITRE_OPTION}). Mettez le détail dans la description.` };
    const n = noteInterne(o.titre) ?? noteInterne(o.description);
    if (n) return { erreur: `Option ${o.numero} : le texte contient une note interne (« ${n} »), il serait imprimé pour le client.` };
  }
  const mauvaisType = typeDouteux(draft, type);
  const listes: [string, unknown][] = [
    ["Hypothèses", draft.hypotheses ?? []],
    ["Exclusions", draft.exclusions],
    ["Échéancier", draft.echeancier ?? []],
  ];
  const avertissements: string[] = [];
  for (const [nom, liste] of listes) {
    if (!Array.isArray(liste) || liste.some((l) => typeof l !== "string")) {
      return { erreur: `${nom} : format invalide.` };
    }
    const v = verifierListeClient(nom, liste as string[]);
    if (v.erreur) return { erreur: v.erreur };
    avertissements.push(...v.avertissements);
  }
  if (mauvaisType) avertissements.push(mauvaisType);
  return { type, avertissements };
}


/** Génère DOCX + PDF au stockage et archive les deux en Documents. */
interface FichiersSoumission {
  /** Numéro imprimé dans les deux fichiers. */
  numero: string;
  nomFichier: string;
  docxStored: string;
  pdfStored: string;
  docxTaille: number;
  pdfTaille: number;
}

/**
 * Produit le DOCX et le PDF (en mémoire) puis les écrit au stockage — AUCUNE écriture
 * en base ici. Les fiches Document sont créées dans la même transaction que le devis
 * (creerDocuments) : si la transaction échoue, rien n'existe en base et on efface les
 * deux fichiers (effacerFichiers). Plus de Documents orphelins.
 */
async function produireFichiers(
  draft: SoumissionDraft,
  type: TypeSoumissionValeur,
  details: EstimationDetail[] | null | undefined,
  numero: string,
  /** Id du devis (connu d'avance). */
  _quoteId: string,
  /** Dossier (configurateurs, photos) : sert au PDF détaillé. */
  src: { leadId?: string | null; clientId?: string | null } = {},
): Promise<FichiersSoumission> {
  const emission = new Date();
  const dateStr = dateFR(emission);
  // Durée par option = jours de chantier de l'estimation ; inconnue → rien d'affiché.
  const durees = dureesOptions(details, draft.options.length);
  const nomFichier = (draft.client.nom || "Client").replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/\s+/g, "_");

  const identite = await getIdentite();
  const logos = await logosPdf(identite.marque); // module 13 : logos de la marque (Exemple : ceux d'origine)
  const [avis, rendus, conception] = await Promise.all([
    avisGoogle().catch(() => null),
    chargerRendusSoumission(draft),
    // G3 : « Votre conception » seulement si la soumission est liée à un configurateur (sinon gabarit inchangé)
    draft.conception && !draft.sansConception
      ? import("@/lib/configurateur-3d/serveur/conception-soumission").then((m) => m.chargerConceptionPdf(draft.conception)).catch(() => null)
      : Promise.resolve(null),
  ]);
  // Plan 25 : un brouillon avec du contenu détaillé (soumission.contenuModifier) → PDF détaillé (format « détaillé ») ;
  // sinon le gabarit d'avant. Le DOCX reste celui du format simple (jamais utilisé, décision de l'admin du 2026-12-10).
  const detaille = draft.format ? draft.format === "detaille" : !contenuVide(lireContenu(draft.contenu ?? null));
  const [docxBuf, pdfBuf] = await Promise.all([
    generateSoumissionDocx(identite, draft, dateStr, type, durees, emission, numero, { avis, rendus }),
    (detaille
      ? pdfDetaille(draft, { identite, durees, emission, numero, avis, src })
      : renderToBuffer(
          createElement(SoumissionPdf, { identite, d: draft, dateStr, type, durees, emission, numero, logos, avis, rendus, ...(conception ? { conception } : {}) }) as unknown as Parameters<typeof renderToBuffer>[0],
        )
    ).then((b) => Buffer.from(b)),
  ]);

  const f: FichiersSoumission = {
    numero,
    nomFichier,
    docxStored: await nouvelleCle(`${randomUUID()}.docx`),
    pdfStored: await nouvelleCle(`${randomUUID()}.pdf`),
    docxTaille: docxBuf.length,
    pdfTaille: pdfBuf.length,
  };
  try {
    await stockage().put(f.docxStored, docxBuf, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    await stockage().put(f.pdfStored, pdfBuf, "application/pdf");
  } catch (e) {
    await effacerFichiers(f);
    throw e;
  }
  return f;
}

/** Plan 25 : PDF détaillé (modèle pur + images du dossier + blocs Matériaux). */
async function pdfDetaille(
  draft: SoumissionDraft,
  o: { identite: Awaited<ReturnType<typeof getIdentite>>; durees: (number | null)[]; emission: Date; numero: string; avis: Awaited<ReturnType<typeof avisGoogle>> | null; src: { leadId?: string | null; clientId?: string | null } },
) {
  const [{ chargerImagesDetaille }, { modeleDetaille }, { SoumissionDetailleePdf }] = await Promise.all([
    import("@/lib/soumissions/images-detaille"), import("@/lib/soumissions/modele-detaille"), import("@/lib/pdf/soumission-detaillee-pdf"),
  ]);
  const { images, photosDossier } = await chargerImagesDetaille(draft, o.src);
  const ids = [...new Set(Object.values(lireContenu(draft.contenu ?? null)?.options ?? {}).map((x) => x.materiauxId).filter((x): x is string => !!x))];
  const blocs = ids.length ? await (await prismaOrg()).db.blocMateriaux.findMany({ where: { id: { in: ids } }, select: { id: true, titre: true, intro: true, tableaux: true, conseils: true } }) : [];
  const m = modeleDetaille({
    d: draft, identite: o.identite, emission: o.emission, numero: o.numero, avis: o.avis, durees: o.durees,
    blocs: Object.fromEntries(blocs.map((b) => [b.id, { titre: b.titre, intro: b.intro, tableaux: b.tableaux as never, conseils: b.conseils }])),
    disponibles: new Set(Object.keys(images)), photosDossier,
  });
  return renderToBuffer(createElement(SoumissionDetailleePdf, { identite: o.identite, m, images }) as unknown as Parameters<typeof renderToBuffer>[0]);
}

/** Fiches Document des deux fichiers — à appeler DANS la transaction du devis. */
async function creerDocuments(tx: Prisma.TransactionClient, f: FichiersSoumission, userId: string) {
  const organizationId = await getOrgId();
  const docxDoc = await tx.document.create({
    data: {
      organizationId,
      nom: `Soumission_${f.nomFichier}.docx`,
      cheminFichier: f.docxStored,
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      taille: f.docxTaille,
      uploadedById: userId,
    },
  });
  const pdfDoc = await tx.document.create({
    data: {
      organizationId,
      nom: `Soumission_${f.nomFichier}.pdf`,
      cheminFichier: f.pdfStored,
      type: "application/pdf",
      taille: f.pdfTaille,
      uploadedById: userId,
    },
  });
  return { docxDoc, pdfDoc };
}

const TYPE_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * L2A-32 — Régénération d'un BROUILLON : les fiches Document de la génération précédente (« Soumission_X.pdf » / « .docx »,
 * sans lien de dossier, créées ensemble) sont REPRISES et pointent vers les nouveaux fichiers, au lieu d'en ajouter deux à
 * chaque fois. Les anciens fichiers restent au stockage (décision Q5 de l'admin en attente : rien n'est effacé) ; leurs clés
 * sont journalisées. Rien trouvé : nouvelles fiches, comme avant. À appeler DANS la transaction du devis.
 */
async function reprendreDocuments(tx: Prisma.TransactionClient, f: FichiersSoumission, userId: string, ancienPdf: string | null) {
  const pdf = ancienPdf
    ? await tx.document.findFirst({
        where: { cheminFichier: ancienPdf, type: "application/pdf", nom: { startsWith: "Soumission_" }, leadId: null, clientId: null, projectId: null },
        select: { id: true, nom: true, createdAt: true },
      })
    : null;
  if (!pdf) return creerDocuments(tx, f, userId);
  const nomDocx = pdf.nom.replace(/\.pdf$/i, ".docx");
  const t = pdf.createdAt.getTime();
  const docx = await tx.document.findFirst({
    where: { nom: nomDocx, type: TYPE_DOCX, leadId: null, clientId: null, projectId: null, createdAt: { gte: new Date(t - 5_000), lte: new Date(t + 5_000) } },
    select: { id: true, cheminFichier: true },
  });
  const pdfDoc = await tx.document.update({ where: { id: pdf.id }, data: { nom: `Soumission_${f.nomFichier}.pdf`, cheminFichier: f.pdfStored, taille: f.pdfTaille, uploadedById: userId } });
  const docxDoc = docx
    ? await tx.document.update({ where: { id: docx.id }, data: { nom: `Soumission_${f.nomFichier}.docx`, cheminFichier: f.docxStored, taille: f.docxTaille, uploadedById: userId } })
    : await tx.document.create({ data: { organizationId: await getOrgId(), nom: `Soumission_${f.nomFichier}.docx`, cheminFichier: f.docxStored, type: TYPE_DOCX, taille: f.docxTaille, uploadedById: userId } });
  journal.info(`[soumission-ia] régénération : fiches Document reprises ; anciens fichiers gardés au stockage : ${ancienPdf}${docx ? `, ${docx.cheminFichier}` : ""}`);
  return { docxDoc, pdfDoc };
}

/** Efface les fichiers d'une génération qui n'a pas abouti (au mieux ; l'échec est journalisé). */
async function effacerFichiers(f: FichiersSoumission): Promise<void> {
  for (const nom of [f.docxStored, f.pdfStored]) {
    await stockage().delete(nom).catch((e: unknown) => {
      journal.error(`[soumission-ia] fichier non effacé : ${nom}`, e);
    });
  }
}

/** Génère DOCX + PDF, archive en Documents, crée le devis CRM (avec lignes). */
export async function genererSoumissionPour(user: { id: string }, draft: SoumissionDraft, leadId?: string | null, details?: EstimationDetail[] | null, markup?: number, typeSoumission: TypeSoumissionValeur = "EXTERIEUR", clientId: string | null = null): Promise<GenerationResult> {
  if (!draft?.options?.length) return { ok: false, error: "Brouillon invalide." };
  const verif = verifierAvantGeneration(draft, typeSoumission);
  if ("erreur" in verif) return { ok: false, error: verif.erreur };

  // Les infos du lead rattaché comblent tout champ client manquant.
  await fusionnerLead(draft, leadId);
  // Puis la fiche client (estimation partie de la fiche d'un client, avec ou sans lead).
  await fusionnerClient(draft, clientId);
  normaliserTotaux(draft);

  // Id attribué d'avance : le lien de signature (et son code QR) est imprimé dans le PDF.
  const quoteId = nouvelIdDevis();
  let f: FichiersSoumission | null = null;
  try {
    // Le numéro est imprimé dans le PDF. Il n'est attribué que DANS la transaction (sous
    // verrou) : on produit les fichiers avec le numéro probable, et on les refait dans le
    // cas rare où une autre création l'a pris entre-temps (les anciens sont effacés).
    const annee = new Date().getFullYear();
    const existants = await (await prismaOrg()).db.quote.findMany({ where: { numero: { startsWith: prefixeDevis(annee) } }, select: { numero: true } });
    f = await produireFichiers(draft, verif.type, details, numeroSuivant(existants.map((q) => q.numero), annee), quoteId, { leadId, clientId });

    const lead = leadId ? await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId } }) : null;

    // Devis CRM (lignes = options ; le PDF généré devient le PDF officiel).
    // Documents + numéro + devis dans UNE transaction : tout ou rien.
    const { quote, docxDoc, pdfDoc } = await avecNumeroDevis(async (tx, numero, organizationId) => {
      if (f && f.numero !== numero) {
        const anciens = f;
        f = await produireFichiers(draft, verif.type, details, numero, quoteId, { leadId, clientId });
        await effacerFichiers(anciens);
      }
      const fichiers = f!;
      const { docxDoc, pdfDoc } = await creerDocuments(tx, fichiers, user.id);
      const quote = await tx.quote.create({
      data: {
        id: quoteId,
        organizationId,
        numero,
        leadId: lead?.id ?? null,
        clientId: lead?.clientId ?? clientId ?? null,
        status: "BROUILLON",
        notes: `[Soumission IA] ${draft.projet} — validité ${draft.validite}`,
        sousTotal: D(draft.totaux.ht),
        tps: D(draft.totaux.tps),
        tvq: D(draft.totaux.tvq),
        total: D(draft.totaux.ttc),
        pdfCustomPath: fichiers.pdfStored,
        typeSoumission: verif.type,
        // Brouillon IA complet — permet de re-modifier avec l'IA après envoi
        aiDraft: { draft, details: details ?? [], markup: markup ?? MARKUP } as unknown as Prisma.InputJsonValue,
        // Durées estimées par option — pour générer le Gantt plus tard
        ...(details?.length
          ? {
              estimationDetails: draft.options.map((o, i) => ({
                titre: `Option ${o.numero} — ${o.titre}`,
                jours: details[i]?.mainOeuvre.jours ?? 1,
              })) as unknown as Prisma.InputJsonValue,
            }
          : {}),
        lignes: {
          // Une ligne par option (+ ligne négative du forfait) : la page de signature
          // en déduit les choix offerts (lib/soumission-choix.ts).
          create: lignesDevis(draft).map((l, i) => ({
            organizationId,
            description: l.description,
            quantite: new Prisma.Decimal(1),
            prixUnitaire: D(l.montant),
            montant: D(l.montant),
            ordre: i,
            role: l.role,
            groupe: l.groupe,
            requiert: l.requiert,
            parDefaut: l.parDefaut,
          })),
        },
      },
      });
      return { quote, docxDoc, pdfDoc };
    });

    revalidatePath("/devis");
    return {
      ok: true,
      quoteId: quote.id,
      numero: quote.numero,
      pdfDocId: pdfDoc.id,
      docxDocId: docxDoc.id,
      avertissements: verif.avertissements,
      // Le courriel final inclut le lien de consultation + signature en ligne.
      courriel: buildCourriel(await getIdentite(), draft, publicSignUrl(quote.id)),
    };
  } catch (e) {
    if (f) await effacerFichiers(f);
    journal.error("[soumission-ia] création échouée :", e);
    return { ok: false, error: messageEchecCreationDevis(e) };
  }
}

/**
 * RÉGÉNÈRE une soumission existante après modification (manuelle ou IA) :
 * nouveaux DOCX + PDF archivés, lignes et totaux remplacés, MÊME numéro et
 * MÊME lien de signature (le PDF officiel servi au client est remplacé).
 */
export async function regenererSoumissionPour(user: { id: string }, quoteId: string, draft: SoumissionDraft, details?: EstimationDetail[] | null, markup?: number, typeSoumission: TypeSoumissionValeur = "EXTERIEUR"): Promise<GenerationResult> {
  if (!draft?.options?.length) return { ok: false, error: "Brouillon invalide." };
  const verif = verifierAvantGeneration(draft, typeSoumission);
  if ("erreur" in verif) return { ok: false, error: verif.erreur };

  const quote = await (await prismaOrg()).db.quote.findUnique({ where: { id: quoteId } });
  if (!quote) return { ok: false, error: "Soumission introuvable." };
  if (quote.signedAt) {
    return { ok: false, error: "Cette soumission est déjà SIGNÉE par le client — crée plutôt une nouvelle soumission (ou un avenant)." };
  }

  await fusionnerLead(draft, quote.leadId);
  normaliserTotaux(draft);

  let f: FichiersSoumission | null = null;
  try {
    f = await produireFichiers(draft, verif.type, details, quote.numero, quoteId, { leadId: quote.leadId, clientId: quote.clientId });
    const fichiers = f;

    // Documents + mise à jour du devis dans UNE transaction : tout ou rien.
    const { db, orgId: organizationId } = await prismaOrg();
    const { docxDoc, pdfDoc } = await db.$transaction(async (tx) => {
      // Lot 1 (L1-03, rapport 02 B11) : le client a pu signer pendant la fabrication du PDF. Verrou de la ligne + condition
      // « pas signée » DANS la transaction : sinon on réécrirait une soumission signée. Rien d'écrit si elle l'est.
      const libre = await tx.quote.updateMany({ where: { id: quoteId, signedAt: null }, data: { updatedAt: new Date() } });
      if (libre.count !== 1) throw new SigneePendantRegeneration();
      // L2A-32 : brouillon → les fiches de la génération précédente sont reprises ; version déjà sortie → nouvelles
      // fiches (preuve de ce qui a été envoyé).
      const docs = quote.status === "BROUILLON"
        ? await reprendreDocuments(tx, fichiers, user.id, quote.pdfCustomPath)
        : await creerDocuments(tx, fichiers, user.id);
      await tx.quote.update({
      where: { id: quoteId },
      data: {
        notes: `[Soumission IA] ${draft.projet} — validité ${draft.validite}`,
        sousTotal: D(draft.totaux.ht),
        tps: D(draft.totaux.tps),
        tvq: D(draft.totaux.tvq),
        total: D(draft.totaux.ttc),
        pdfCustomPath: fichiers.pdfStored,
        typeSoumission: verif.type,
        aiDraft: { draft, details: details ?? [], markup: markup ?? MARKUP } as unknown as Prisma.InputJsonValue,
        ...(details?.length
          ? {
              estimationDetails: draft.options.map((o, i) => ({
                titre: `Option ${o.numero} — ${o.titre}`,
                jours: details[i]?.mainOeuvre.jours ?? 1,
              })) as unknown as Prisma.InputJsonValue,
            }
          : {}),
        lignes: {
          deleteMany: {},
          create: lignesDevis(draft).map((l, i) => ({
            organizationId,
            description: l.description,
            quantite: new Prisma.Decimal(1),
            prixUnitaire: D(l.montant),
            montant: D(l.montant),
            ordre: i,
            role: l.role,
            groupe: l.groupe,
            requiert: l.requiert,
            parDefaut: l.parDefaut,
          })),
        },
      },
      });
      return docs;
    });

    revalidatePath("/devis");
    revalidatePath(`/devis/${quoteId}`);
    return {
      ok: true,
      quoteId,
      numero: quote.numero,
      pdfDocId: pdfDoc.id,
      docxDocId: docxDoc.id,
      avertissements: verif.avertissements,
      courriel: buildCourriel(await getIdentite(), draft, publicSignUrl(quoteId)),
    };
  } catch (e) {
    if (f) await effacerFichiers(f);
    if (e instanceof SigneePendantRegeneration) {
      return { ok: false, error: "Le client vient de SIGNER cette soumission : rien n'a été changé. Faites un avenant ou une nouvelle soumission." };
    }
    journal.error("[soumission-ia] régénération échouée :", e);
    return { ok: false, error: MESSAGE_ECHEC_REGENERATION };
  }
}

/** Signature arrivée pendant une régénération (transaction annulée, fichiers neufs effacés). */
class SigneePendantRegeneration extends Error {
  constructor() {
    super("Soumission signée pendant la régénération");
  }
}
