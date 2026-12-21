/**
 * Sorties d'un relevé — SERVEUR seulement (Prisma, stockage, sharp). Les calculs sont dans les modules purs
 * (aval/*, sorties/dxf.ts, tableur.ts, releve-donnees.ts) ; ici on charge, on assemble et on range.
 *
 * Exports : rien n'est stocké par défaut (le fichier part au navigateur, comme le dossier de plans) ; `enregistrer`
 * le range dans les Fichiers du lead / client / projet (dossier « Relevés de mesures »), comme les demandes au
 * fabricant. Lien de partage SANS client : PDF neutre rangé comme Document puis partagé par le mécanisme existant
 * des liens publics (lib/fichiers/partage.ts, page /partage/<jeton>) : aucune page publique neuve.
 */

import { randomUUID } from "node:crypto";
import type { ResultatAction } from "@/server/action";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { ErreurPartage } from "@/lib/fichiers/partage";
import { ficheSaisieSchema } from "../validation";
import { OptionInvalide } from "../aval/options";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { nouvelleCle, stockage } from "@/lib/storage";
import { lienCrm } from "@/lib/notify-admin";
import { clientDeEstimation } from "@/lib/sous-traitants/conception-3d";
import { chargerFiche, type FicheChargee } from "../donnees";
import { calculerPlan } from "../geometrie";
import { rendrePlanCalculeSvg } from "../plan-svg";
import { planPng } from "../plan-png";
import { libelleTypePiece, type FicheSaisie } from "../types";
import type { UniteAffichage } from "../unites";
import { calculerQuantites, type OptionsQuantites } from "../aval/quantites";
import { ficheSansClient, fuitesClient, type InfosClient } from "../aval/plan-sans-client";
import { exporterDxf } from "./dxf";
import { classeurReleve, csvElements, csvJournal, csvMurs, csvOuvertures, type LigneJournal, type TableExport } from "./tableur";
import { preparerRelevePdf, type ImagePdf } from "./releve-donnees";
import { rendreRelevePdf } from "./releve-pdf";

export const NOM_DOSSIER_RELEVES = "Relevés de mesures";
/** Préfixe des clés de stockage des PDF partagés : retrouve les liens d'une fiche sans colonne de plus. */
export const prefixePartage = (ficheId: string) => `releve-partage-${ficheId}-`;

export class ErreurSortie extends Error {}

export interface ContexteReleve {
  fiche: FicheChargee;
  liens: { leadId: string | null; clientId: string | null; projectId: string | null };
  adresse: string | null;
  infos: InfosClient;
}

export async function chargerContexte(ficheId: string): Promise<ContexteReleve> {
  const fiche = await chargerFiche(ficheId);
  if (!fiche) throw new ErreurSortie("Fiche introuvable.");
  const { db } = await prismaOrg();
  const f = await db.fichePiece.findUnique({
    where: { id: ficheId },
    select: { projectId: true, lead: { select: { address: true, city: true } }, client: { select: { address: true, city: true } } },
  });
  const a = f?.lead?.address ? f.lead : f?.client;
  const adresse = a?.address ? [a.address, a.city].filter(Boolean).join(", ") : null;
  const { infos } = await clientDeEstimation({ leadId: fiche.leadId, clientId: fiche.clientId, adresse });
  return { fiche, liens: { leadId: fiche.leadId, clientId: fiche.clientId, projectId: f?.projectId ?? null }, adresse, infos };
}

/** Journal brut des mesures de la fiche (MesurePrise), du plus ancien au plus récent. */
export async function chargerJournal(ficheId: string): Promise<LigneJournal[]> {
  const { db } = await prismaOrg();
  const lignes = await db.mesurePrise.findMany({
    where: { ficheId },
    orderBy: { prisLe: "asc" },
    take: 5000,
    select: { cible: true, mm: true, texteBrut: true, source: true, suite: true, appareil: true, prisLe: true, prisPar: { select: { name: true } } },
  });
  return lignes.map((l) => ({ cible: l.cible, mm: l.mm, texteBrut: l.texteBrut, source: l.source, suite: l.suite, appareil: l.appareil, prisLe: l.prisLe, prisPar: l.prisPar?.name ?? null }));
}

const nomFichier = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/\s+/g, "_").slice(0, 60) || "releve";

/**
 * Saisie à exporter : la fiche telle quelle, ou sa copie neutre (sans client). La copie neutre est VÉRIFIÉE : une info
 * du client retrouvée dans ce qui sortira = refus (jamais d'envoi « au mieux »).
 */
function saisiePour(ctx: ContexteReleve, sansClient: boolean): FicheSaisie {
  if (!sansClient) return ctx.fiche.saisie;
  const neutre = ficheSansClient(ctx.fiche.saisie);
  const fuites = fuitesClient(neutre, ctx.infos);
  if (fuites.length) throw new ErreurSortie(`La version sans client contient encore des infos du client (${fuites.join(", ")}).`);
  return neutre;
}

export interface Fichier { nom: string; mime: string; octets: Buffer }

export async function fichierDxf(ctx: ContexteReleve, sansClient: boolean): Promise<Fichier> {
  const s = saisiePour(ctx, sansClient);
  const titre = sansClient ? libelleTypePiece(s.type) : s.nom;
  const texte = exporterDxf(s, { titre });
  if (sansClient && fuitesClient(texte, ctx.infos).length) throw new ErreurSortie("Le DXF contient des infos du client.");
  return { nom: `Plan_${nomFichier(titre)}.dxf`, mime: "application/dxf", octets: Buffer.from(texte, "utf8") };
}

export async function fichierTableur(ctx: ContexteReleve, format: "csv" | "xlsx", table: TableExport | null, sansClient: boolean, optionsQuantites?: OptionsQuantites): Promise<Fichier> {
  const s = saisiePour(ctx, sansClient);
  // Le journal garde les refs de la base : il n'a pas de sens (ni de place) dans la version sans client.
  const journal = sansClient ? [] : await chargerJournal(ctx.fiche.id);
  const base = nomFichier(sansClient ? libelleTypePiece(s.type) : s.nom);
  if (format === "xlsx") {
    const q = Object.values(calculerQuantites(s, optionsQuantites).totaux);
    return { nom: `Releve_${base}.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", octets: classeurReleve(s, journal, q, { avecPersonnes: !sansClient }) };
  }
  const t = table ?? "murs";
  const texte = t === "murs" ? csvMurs(s) : t === "ouvertures" ? csvOuvertures(s) : t === "elements" ? csvElements(s) : csvJournal(s, journal, { avecPersonnes: !sansClient });
  return { nom: `Releve_${base}_${t}.csv`, mime: "text/csv; charset=utf-8", octets: Buffer.from(texte, "utf8") };
}

export interface OptionsPdf {
  unite: UniteAffichage;
  sansClient: boolean;
  avecQuantites?: boolean;
  optionsQuantites?: OptionsQuantites;
  /** Élévations et photos cotées (lot D), déjà en image. */
  elevations?: ImagePdf[];
  photos?: ImagePdf[];
  constats?: string[];
}

export async function fichierPdf(ctx: ContexteReleve, o: OptionsPdf): Promise<Fichier> {
  const s = saisiePour(ctx, o.sansClient);
  const plan = calculerPlan(s);
  const png = s.murs.some((m) => m.longueur.mm !== null) ? await planPng(rendrePlanCalculeSvg(plan, { unite: o.unite })) : null;
  const date = new Intl.DateTimeFormat("fr-CA", { dateStyle: "long", timeZone: "America/Toronto" }).format(new Date());
  const releve = ctx.fiche.mesureLe
    ? `${new Intl.DateTimeFormat("fr-CA", { dateStyle: "long", timeZone: "America/Toronto" }).format(ctx.fiche.mesureLe)}${ctx.fiche.mesureParNom ? ` par ${ctx.fiche.mesureParNom}` : ""}`
    : null;
  const d = preparerRelevePdf(s, {
    unite: o.unite,
    date,
    client: o.sansClient ? null : { nom: ctx.fiche.clientNom ?? ctx.fiche.leadTitre ?? "Client", adresse: ctx.adresse },
    releve: o.sansClient ? null : releve,
    journal: o.sansClient ? [] : await chargerJournal(ctx.fiche.id),
    avecPersonnes: !o.sansClient,
    quantites: o.avecQuantites === false ? [] : Object.values(calculerQuantites(s, o.optionsQuantites).totaux),
    constats: o.constats,
    plan: png,
    elevations: o.elevations,
    photos: o.photos,
  });
  // Tout le texte du PDF (titres des élévations et des photos compris ; les images sont ignorées par textesDe).
  if (o.sansClient && fuitesClient(d, ctx.infos).length) throw new ErreurSortie("Le PDF sans client contient des infos du client.");
  const octets = await rendreRelevePdf(d, await getIdentite());
  const titre = o.sansClient ? libelleTypePiece(s.type) : s.nom;
  return { nom: `Releve_${nomFichier(titre)}${o.sansClient ? "_sans_client" : ""}.pdf`, mime: "application/pdf", octets };
}

// ── Aides des actions (ICI et non dans le fichier "use server" : une fonction async de premier niveau n'y serait
//    jamais exposée comme action sans contrôle de rôle) ─────────────────────────────────────────────────────────

/** Résultat d'un export : contenu en base64 (téléchargé par le navigateur) ou document rangé dans les fichiers. */
export type SortieFichier = ResultatAction & { nom?: string; mime?: string; base64?: string; documentId?: string; lien?: string };

/** Erreurs attendues (fiche introuvable, option refusée, fuite d'infos du client) → message ; le reste remonte à action(). */
export async function protegerSortie<T extends ResultatAction>(f: () => Promise<T>): Promise<T | ResultatAction> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ErreurSortie || e instanceof OptionInvalide || e instanceof ErreurPartage) return { ok: false, error: e.message };
    throw e;
  }
}

export async function livrerFichier(user: AuditUser, ficheId: string, f: Fichier, enregistrer: boolean, quoi: string): Promise<SortieFichier> {
  if (!enregistrer) return { ok: true, nom: f.nom, mime: f.mime, base64: f.octets.toString("base64") };
  const ctx = await chargerContexte(ficheId);
  const doc = await enregistrerFichier(ctx, f, user.id);
  await recordAudit({ entityType: "FICHE_PIECE", entityId: ficheId, action: "UPDATE", user, summary: `Relevé : ${quoi} enregistré dans les fichiers (« ${f.nom} »)` });
  return { ok: true, nom: f.nom, mime: f.mime, documentId: doc.id, lien: doc.lien };
}

/** Relevé de référence du contrôle à l'installation : la copie figée au « relevé terminé », sinon la fiche courante. */
export async function releveDeReference(ficheId: string): Promise<{ saisie: FicheSaisie; source: "FIGEE" | "COURANTE" } | null> {
  const { db } = await prismaOrg();
  const f = await db.fichePiece.findUnique({ where: { id: ficheId }, select: { releveFige: true } });
  if (!f) return null;
  const fige = f.releveFige ? ficheSaisieSchema.safeParse(f.releveFige) : null;
  if (fige?.success) return { saisie: fige.data as FicheSaisie, source: "FIGEE" };
  const ctx = await chargerContexte(ficheId);
  return { saisie: ctx.fiche.saisie, source: "COURANTE" };
}

async function dossierReleves(): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const f = await db.folder.findFirst({ where: { nom: NOM_DOSSIER_RELEVES, parentId: null }, select: { id: true } });
  if (f) return f.id;
  return (await db.folder.create({ data: { organizationId: orgId, nom: NOM_DOSSIER_RELEVES, parentId: null } })).id;
}

/** Range un export dans les Fichiers (jamais visible du client par le portail). `cle` : préfixe de la clé de stockage. */
export async function enregistrerFichier(ctx: ContexteReleve, f: Fichier, userId: string, cle = "releve-"): Promise<{ id: string; lien: string }> {
  const { db, orgId } = await prismaOrg();
  const ext = f.nom.split(".").pop() ?? "bin";
  const chemin = await nouvelleCle(`${cle}${randomUUID()}.${ext}`);
  await stockage().put(chemin, f.octets, f.mime);
  const doc = await db.document.create({
    data: {
      organizationId: orgId, nom: f.nom, cheminFichier: chemin, type: f.mime, taille: f.octets.length, categorie: "RAPPORT",
      folderId: await dossierReleves(), leadId: ctx.liens.leadId, clientId: ctx.liens.clientId, projectId: ctx.liens.projectId,
      visibleClient: false, uploadedById: userId,
    },
    select: { id: true },
  });
  return { id: doc.id, lien: lienCrm(`/api/files/${doc.id}`) };
}
