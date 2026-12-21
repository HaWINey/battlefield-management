"use server";

import type { Prisma } from "@prisma/client";
import { action, type ResultatAction } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { verifierLimite } from "@/lib/rate-limit";
import { creerPartage, DUREES, listerPartages, revoquerPartage, urlPartage, type LienPartage } from "@/lib/fichiers/partage";
import { moveLeadStage } from "@/app/(app)/leads/actions";
import { calculerQuantites, type QuantitesFiche } from "@/lib/fiches/aval/quantites";
import { optimiserCoupes, type ResultatCoupe } from "@/lib/fiches/aval/liste-coupe";
import { controlerInstallation, type ResultatControle } from "@/lib/fiches/aval/controle-installation";
import { etapeApresReleve } from "@/lib/fiches/aval/etape-lead";
import { lireMesuresControle, lireOptionsCoupe, lireOptionsQuantites } from "@/lib/fiches/aval/options";
import { TABLES_EXPORT, type TableExport } from "@/lib/fiches/sorties/tableur";
import {
  chargerContexte, chargerJournal, enregistrerFichier, fichierDxf, fichierPdf, fichierTableur, livrerFichier, prefixePartage, protegerSortie,
  releveDeReference, type SortieFichier,
} from "@/lib/fiches/sorties/serveur";

/**
 * Sorties et aval d'un relevé (plan mesures-reekon §§ 10 et 12, lot H) : exports DXF / CSV / Excel / PDF, quantités
 * pour l'estimation, liste de coupe, contrôle à l'installation, lien de partage SANS infos du client, relevé terminé
 * (→ étape du lead). Rôles de Exemple seulement. Jamais de prix ni d'infos du client dans ce qui se partage.
 */
const ROLES = ["ADMIN", "OFFICE"] as const;
const ID = /^[\w-]{1,64}$/;

type Sortie = SortieFichier;

function idValide(id: unknown): id is string {
  return typeof id === "string" && ID.test(id);
}

// ── Exports ──────────────────────────────────────────────────────────────────

export const exporterDxfFiche = action({ nom: "fiches.sorties.dxf", roles: [...ROLES] }, () => async (
  user, ficheId: string, opts: { sansClient?: boolean; enregistrer?: boolean } = {},
): Promise<Sortie> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  return protegerSortie(async () => {
    const ctx = await chargerContexte(ficheId);
    return livrerFichier(user, ficheId, await fichierDxf(ctx, opts.sansClient === true), opts.enregistrer === true, "plan DXF");
  });
});

export const exporterTableurFiche = action({ nom: "fiches.sorties.tableur", roles: [...ROLES] }, () => async (
  user, ficheId: string, opts: { format?: "csv" | "xlsx"; table?: TableExport; sansClient?: boolean; enregistrer?: boolean; quantites?: unknown } = {},
): Promise<Sortie> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  const format = opts.format ?? "xlsx";
  if (format !== "csv" && format !== "xlsx") return { ok: false, error: "Format : csv ou xlsx." };
  if (opts.table !== undefined && !TABLES_EXPORT.includes(opts.table)) return { ok: false, error: `Table : ${TABLES_EXPORT.join(", ")}.` };
  return protegerSortie(async () => {
    const ctx = await chargerContexte(ficheId);
    const f = await fichierTableur(ctx, format, opts.table ?? null, opts.sansClient === true, lireOptionsQuantites(opts.quantites));
    return livrerFichier(user, ficheId, f, opts.enregistrer === true, format === "csv" ? "export CSV" : "classeur Excel");
  });
});

export const exporterPdfReleve = action({ nom: "fiches.sorties.pdf", roles: [...ROLES] }, () => async (
  user, ficheId: string, opts: { unite?: "cm" | "po"; sansClient?: boolean; enregistrer?: boolean; avecQuantites?: boolean; quantites?: unknown } = {},
): Promise<Sortie> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  if (opts.unite !== undefined && opts.unite !== "cm" && opts.unite !== "po") return { ok: false, error: "Unité : cm ou po." };
  if (!verifierLimite(`releve:pdf:${user.id}`, 60, 3600_000).ok) return { ok: false, error: "Trop de PDF en peu de temps. Réessayez dans quelques minutes." };
  return protegerSortie(async () => {
    const ctx = await chargerContexte(ficheId);
    const f = await fichierPdf(ctx, { unite: opts.unite ?? "cm", sansClient: opts.sansClient === true, avecQuantites: opts.avecQuantites !== false, optionsQuantites: lireOptionsQuantites(opts.quantites) });
    return livrerFichier(user, ficheId, f, opts.enregistrer === true, opts.sansClient ? "PDF du relevé sans client" : "PDF du relevé");
  });
});

// ── Aval : quantités et liste de coupe ───────────────────────────────────────

export const lireQuantitesFiche = action({ nom: "fiches.sorties.quantites", roles: [...ROLES] }, () => async (
  _u, ficheId: string, options?: unknown,
): Promise<ResultatAction & { quantites?: QuantitesFiche }> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  return protegerSortie(async () => {
    const ctx = await chargerContexte(ficheId);
    return { ok: true, quantites: calculerQuantites(ctx.fiche.saisie, lireOptionsQuantites(options)) };
  });
});

export const lireListeCoupe = action({ nom: "fiches.sorties.listeCoupe", roles: [...ROLES] }, () => async (
  _u, ficheId: string, options?: unknown,
): Promise<ResultatAction & { coupe?: ResultatCoupe }> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  return protegerSortie(async () => {
    const o = lireOptionsCoupe(options);
    const ctx = await chargerContexte(ficheId);
    const q = calculerQuantites(ctx.fiche.saisie, o.largeurCadrageMm !== undefined ? { largeurCadrageMm: o.largeurCadrageMm } : {});
    const pieces = [
      ...q.piecesCoupe.filter((p) => (p.libelle.startsWith("Plinthe") ? o.inclure.includes("plinthes") : o.inclure.includes("cadrages"))),
      ...o.piecesEnPlus,
    ];
    return { ok: true, coupe: optimiserCoupes(pieces, o) };
  });
});

// ── Contrôle à l'installation ────────────────────────────────────────────────

export const lancerControleInstallation = action({ nom: "fiches.controle.lancer", roles: [...ROLES] }, () => async (
  user, ficheId: string, entree: { mesures?: unknown; depuisJournalLe?: string | null; toleranceMm?: number; nom?: string | null; enregistrer?: boolean } = {},
): Promise<ResultatAction & { controle?: ResultatControle; reference?: "FIGEE" | "COURANTE" }> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  const tol = entree.toleranceMm;
  if (tol !== undefined && !(typeof tol === "number" && Number.isFinite(tol) && tol >= 0 && tol <= 100)) return { ok: false, error: "Tolérance : 0 à 100 mm." };
  return protegerSortie(async () => {
    // Mesures données, ou prises au ruban depuis un moment (journal des mesures, valeurs retenues).
    let mesures = entree.mesures !== undefined ? lireMesuresControle(entree.mesures) : [];
    if (!mesures.length && entree.depuisJournalLe) {
      const depuis = new Date(entree.depuisJournalLe);
      if (Number.isNaN(depuis.getTime())) return { ok: false, error: "Date du journal invalide." };
      mesures = (await chargerJournal(ficheId))
        .filter((j) => j.mm !== null && new Date(j.prisLe) >= depuis && (j.suite === "RETENUE" || j.suite === "MOYENNE"))
        .map((j) => ({ cible: j.cible, mm: j.mm! }));
    }
    if (!mesures.length) return { ok: false, error: "Aucune mesure reprise." };
    const ref = await releveDeReference(ficheId);
    if (!ref) return { ok: false, error: "Fiche introuvable." };
    const controle = controlerInstallation(ref.saisie, mesures, tol !== undefined ? { toleranceMm: tol } : {});
    if (entree.enregistrer !== false) {
      const { db, orgId } = await prismaOrg();
      await db.controleInstallation.create({
        data: {
          organizationId: orgId, ficheId, nom: (entree.nom ?? "").trim().slice(0, 120) || null,
          reference: ref.source, toleranceMm: controle.lignes[0]?.toleranceMm ?? Math.round(tol ?? 6),
          mesures: mesures as unknown as Prisma.InputJsonValue, resultat: controle as unknown as Prisma.InputJsonValue,
          verdict: controle.verdict, creeParId: user.id,
        },
      });
      await recordAudit({ entityType: "FICHE_PIECE", entityId: ficheId, action: "UPDATE", user, summary: `Contrôle à l'installation : ${controle.resume}` });
    }
    return { ok: true, controle, reference: ref.source };
  });
});

export const lireControlesInstallation = action({ nom: "fiches.controle.lister", roles: [...ROLES] }, () => async (
  _u, ficheId: string,
): Promise<ResultatAction & { controles?: { id: string; nom: string | null; verdict: string; reference: string; toleranceMm: number; resultat: ResultatControle; creeLe: string; par: string | null }[] }> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  const { db } = await prismaOrg();
  const rows = await db.controleInstallation.findMany({
    where: { ficheId }, orderBy: { createdAt: "desc" }, take: 20,
    select: { id: true, nom: true, verdict: true, reference: true, toleranceMm: true, resultat: true, createdAt: true, creePar: { select: { name: true } } },
  });
  return {
    ok: true,
    controles: rows.map((r) => ({ id: r.id, nom: r.nom, verdict: r.verdict, reference: r.reference, toleranceMm: r.toleranceMm, resultat: r.resultat as unknown as ResultatControle, creeLe: r.createdAt.toISOString(), par: r.creePar?.name ?? null })),
  };
});

// ── Lien de partage sans infos du client (mécanisme existant des liens publics) ──

export const creerLienReleve = action({ nom: "fiches.partage.creer", roles: [...ROLES] }, () => async (
  user, ficheId: string, opts: { jours?: number | null; unite?: "cm" | "po" } = {},
): Promise<ResultatAction & { url?: string; partageId?: string; documentId?: string }> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  const jours = opts.jours === undefined ? 30 : opts.jours;
  if (!(DUREES as readonly (number | null)[]).includes(jours)) return { ok: false, error: "Durée : 7, 30 ou 90 jours, ou sans fin." };
  if (opts.unite !== undefined && opts.unite !== "cm" && opts.unite !== "po") return { ok: false, error: "Unité : cm ou po." };
  if (!verifierLimite(`releve:partage:${user.id}`, 30, 3600_000).ok) return { ok: false, error: "Trop de liens en peu de temps." };
  return protegerSortie(async () => {
    const ctx = await chargerContexte(ficheId);
    // PDF SANS client (copie neutre vérifiée) ; jamais de prix (le relevé n'en a pas).
    const f = await fichierPdf(ctx, { unite: opts.unite ?? "cm", sansClient: true, avecQuantites: true });
    const doc = await enregistrerFichier(ctx, f, user.id, prefixePartage(ficheId));
    const p = await creerPartage(user, { documentId: doc.id }, { telechargement: true, jours });
    await recordAudit({ entityType: "FICHE_PIECE", entityId: ficheId, action: "UPDATE", user, summary: `Relevé : lien de partage sans infos du client créé (${jours ? `${jours} j` : "sans fin"})` });
    return { ok: true, url: urlPartage(p.jeton), partageId: p.id, documentId: doc.id };
  });
});

/** Liens de partage du relevé encore actifs (PDF neutres rangés sous le préfixe de la fiche). */
export const listerLiensReleve = action({ nom: "fiches.partage.lister", roles: [...ROLES] }, () => async (
  user, ficheId: string,
): Promise<ResultatAction & { liens?: LienPartage[] }> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  const { db } = await prismaOrg();
  // Audit 2e organisation : fiche d'ailleurs = « introuvable » (avant : liste vide, qui confirmait sans rien dire).
  if (!(await db.fichePiece.findFirst({ where: { id: ficheId }, select: { id: true } }))) return { ok: false, error: "Fiche introuvable." };
  const docs = await db.document.findMany({ where: { cheminFichier: { contains: prefixePartage(ficheId) } }, select: { id: true }, take: 50 });
  const liens = (await Promise.all(docs.map((d) => listerPartages(user, { documentId: d.id })))).flat();
  return { ok: true, liens };
});

export const revoquerLienReleve = action({ nom: "fiches.partage.revoquer", roles: [...ROLES] }, () => async (
  user, partageId: string,
): Promise<ResultatAction> => {
  await exigerFonctionActive("fiches");
  if (!idValide(partageId)) return { ok: false, error: "Lien invalide." };
  const { db } = await prismaOrg();
  // Seulement un lien de relevé (pas n'importe quel partage de fichier).
  const p = await db.partageFichier.findUnique({ where: { id: partageId }, select: { document: { select: { cheminFichier: true } } } });
  if (!p?.document?.cheminFichier.includes("releve-partage-")) return { ok: false, error: "Lien de relevé introuvable." };
  return protegerSortie(async () => {
    await revoquerPartage(user, partageId);
    return { ok: true };
  });
});

// ── Relevé terminé → copie figée + étape du lead ─────────────────────────────

export const marquerReleveTermine = action({ nom: "fiches.releve.terminer", roles: [...ROLES] }, () => async (
  user, ficheId: string, termine: boolean = true,
): Promise<ResultatAction & { etapeChangee?: boolean; etape?: string | null }> => {
  await exigerFonctionActive("fiches");
  if (!idValide(ficheId)) return { ok: false, error: "Fiche invalide." };
  if (typeof termine !== "boolean") return { ok: false, error: "Valeur invalide." };
  return protegerSortie(async () => {
    const ctx = await chargerContexte(ficheId);
    const { db } = await prismaOrg();
    await db.fichePiece.update({
      where: { id: ficheId },
      data: termine
        ? { releveTermineLe: new Date(), releveTermineParId: user.id, releveFige: ctx.fiche.saisie as unknown as Prisma.InputJsonValue }
        : { releveTermineLe: null, releveTermineParId: null },
    });
    await recordAudit({ entityType: "FICHE_PIECE", entityId: ficheId, action: "UPDATE", user, summary: termine ? "Relevé marqué terminé (copie de référence figée)" : "Relevé rouvert" });
    if (!termine || !ctx.fiche.leadId) return { ok: true, etapeChangee: false, etape: null };
    const lead = await db.lead.findUnique({ where: { id: ctx.fiche.leadId }, select: { stage: true } });
    const suivante = etapeApresReleve(lead?.stage);
    if (!suivante) return { ok: true, etapeChangee: false, etape: lead?.stage ?? null };
    // L'action d'étape EXISTANTE (journal, suivis, CAPI) : jamais réécrite ici.
    const r = await moveLeadStage(ctx.fiche.leadId, suivante);
    return r.ok ? { ok: true, etapeChangee: true, etape: suivante } : { ok: true, etapeChangee: false, etape: lead?.stage ?? null, error: r.error };
  });
});
