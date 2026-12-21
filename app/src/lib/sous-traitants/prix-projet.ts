/**
 * Demande de prix d'UN projet aux sous-traitants (parcours matériaux, lot 4, plan 2026-11-21).
 *
 * Flux : l'éditeur d'estimation regroupe les travaux par spécialité (travaux-specialites.ts) → l'admin coche les
 * sous-traitants, relit le devis technique et l'aperçu → envoi : une DemandePrixProjet + une ReponsePrixProjet par
 * sous-traitant, un job PRIX_PROJET « envoi » (jours ouvrables 9 h – 17 h, comme la campagne) puis « relance » unique
 * à J+3 ouvrables. Le sous-traitant répond sur la page publique /sous-traitant/projet/<réponse>/<sig> (prix, délai,
 * conditions, pièce jointe) ou par courriel (référence « DP-XXXXX » dans le sujet, lue par le scanner des réponses).
 * « Utiliser ce prix » pose le coût du sous-traitant sur les options (markup comme aujourd'hui). Rien n'est appliqué seul.
 *
 * JAMAIS d'info du client (nom, téléphone, courriel, adresse) : secteur = ville ; textes vérifiés par
 * infosClientTrouvees() avant l'envoi ; photos servies réencodées (sans EXIF/GPS) sous un nom neutre.
 * Sans contrôle de rôle : les appelants (actions de l'écran, MCP) le font.
 */
import { Prisma } from "@prisma/client";
import { createHmac } from "node:crypto";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { prismaDeLigne } from "@/lib/organisation/ligne";
import { getIdentite } from "@/lib/organisation/parametres";
import { secretsEgaux } from "@/lib/securite/secret";
import { sendEmail } from "@/lib/gmail";
import { ignorerErreur, journal } from "@/lib/journal";
import { alerterBug, texterAdmin } from "@/lib/notify-admin";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { nomExpediteur } from "@/lib/partenaires/gabarits";
import { adressePostaleManquante, dansPlageEnvoi, identiteExpediteur, prochainePlage } from "@/lib/actions/partenaire-followup";
import { libelleTypePiece } from "@/lib/fiches/types";
import { recalculerEstimation } from "@/lib/estimate/recalcul";
import type { AjustementOption, Parametre, ResultatEstimation } from "@/lib/estimate/types";
import { lien3dSousTraitant, lienDesabonnementSt, lienProjetExpire } from "./liens-prix";
import { journaliserSt, texteVisible, type PieceJointeGardee } from "./demande-prix";
import { demandePrixPossible } from "./articles-prix";
import { normaliserSpecialite } from "./specialites";
import { clientDeEstimation, conceptionDeEstimation, type Conception3d } from "./conception-3d";
import { detail3dPour } from "@/lib/configurateur-3d/devis-specialites";
import { ajouterJoursOuvrables, courrielProjet, courrielRelanceProjet, type EntreeCourrielProjet } from "./prix-projet-courriel";
import {
  ajustementsAvecPrixProjet,
  devisTechnique,
  infosClientTrouvees,
  nouvelleRef,
  montantDansCourriel,
  refDansSujet,
  regrouperParSpecialite,
  specialitesDeRecette,
  type AssemblageInfo,
  type GroupeSpecialite,
  type TravailDemande,
} from "./travaux-specialites";
import { urlApp } from "@/lib/config/url-app";

export const TYPE_JOB_PRIX_PROJET = "PRIX_PROJET";
export const JOURS_RELANCE = 3;
export { DUREE_LIEN_PROJET_JOURS, lienProjetExpire } from "./liens-prix";
const TENTATIVES_MAX = 3;
const MAX_PHOTOS = 8;
const MAX_RENDUS = 4;

export class ErreurPrixProjet extends Error {}

// ── Liens signés ─────────────────────────────────────────────────────────────

export function signerReponseProjet(id: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`prix-projet:${id}`).digest("hex").slice(0, 24);
}
export function verifierReponseProjet(id: string, sig: string): boolean {
  return !!sig && !!process.env.AUTH_SECRET && secretsEgaux(signerReponseProjet(id), sig);
}
export function lienProjet(reponseId: string): string {
  const base = urlApp();
  return `${base}/sous-traitant/projet/${reponseId}/${signerReponseProjet(reponseId)}`;
}

// ── Dossier de l'estimation ──────────────────────────────────────────────────

interface Dossier {
  estimate: { id: string; titre: string; statut: string; leadId: string | null; clientId: string | null; adresse: string | null; ficheIds: string[]; renduIds: string[]; plancheIds: string[] };
  lignes: { assemblyCode: string; mesures: Record<string, number | string | boolean>; optionNumero: number; optionId: string; gamme: string | null }[];
  assemblages: Record<string, AssemblageInfo>;
  nomMateriau: (code: string) => string | null;
  ficheIds: string[];
  piece: string | null;
}

async function chargerDossier(estimateId: string): Promise<Dossier> {
  const { db } = await prismaOrg();
  const e = await db.estimate.findUnique({ where: { id: estimateId }, include: { options: { orderBy: { numero: "asc" }, include: { lignes: { orderBy: { ordre: "asc" } } } } } });
  if (!e) throw new ErreurPrixProjet("Estimation introuvable.");
  const codes = [...new Set(e.options.flatMap((o) => o.lignes.map((l) => l.assemblyCode)))];
  const recettes = await db.assembly.findMany({ where: { code: { in: codes } }, orderBy: { version: "desc" }, include: { lignes: { select: { type: true, ref: true } } } });
  const assemblages: Record<string, AssemblageInfo> = {};
  for (const a of recettes) {
    if (assemblages[a.code]) continue; // version la plus récente
    assemblages[a.code] = { code: a.code, nom: a.nom, parametres: a.parametres as unknown as Parametre[], clesSousTraitance: a.lignes.filter((l) => l.type === "SOUS_TRAITANCE").map((l) => l.ref) };
  }
  const lignes = e.options.flatMap((o) => o.lignes.map((l) => ({ assemblyCode: l.assemblyCode, mesures: l.mesures as Record<string, number | string | boolean>, optionNumero: o.numero, optionId: o.id, gamme: o.gamme })));
  const codesMat = new Set<string>();
  for (const l of lignes) for (const p of assemblages[l.assemblyCode]?.parametres ?? []) if (p.type === "materiau" && l.mesures[p.cle]) codesMat.add(String(l.mesures[p.cle]));
  const mats = codesMat.size ? await db.material.findMany({ where: { code: { in: [...codesMat] } }, select: { code: true, nom: true } }) : [];
  const noms = new Map(mats.map((m) => [m.code, m.nom]));
  const planches = e.plancheIds.length ? await db.plancheMateriaux.findMany({ where: { id: { in: e.plancheIds } }, select: { ficheId: true, piece: true } }) : [];
  const ficheIds = [...new Set([...e.ficheIds, ...planches.map((p) => p.ficheId).filter((x): x is string => !!x)])];
  return {
    estimate: e, lignes, assemblages, nomMateriau: (c) => noms.get(c) ?? null, ficheIds,
    piece: planches[0] ? libelleTypePiece(planches[0].piece) : null,
  };
}

/** Photos « avant » des fiches de mesures (ensemble et murs), images seulement. */
async function photosAvant(ficheIds: string[]) {
  if (!ficheIds.length) return [];
  const { db } = await prismaOrg();
  return db.document.findMany({
    where: { type: { startsWith: "image/" }, OR: [{ fichePieceId: { in: ficheIds } }, { mur: { ficheId: { in: ficheIds } } }] },
    orderBy: { createdAt: "asc" }, take: 30, select: { id: true, nom: true },
  });
}

/** Rendus « après visé » : ceux des planches APPROUVÉES de l'estimation, puis ceux joints à la soumission. */
async function rendusApres(d: Dossier) {
  const { db } = await prismaOrg();
  const approuvees = d.estimate.plancheIds.length
    ? await db.plancheMateriaux.findMany({ where: { id: { in: d.estimate.plancheIds }, avisStatut: "APPROUVEE" }, select: { renduIds: true } })
    : [];
  const ids = [...new Set([...approuvees.flatMap((p) => p.renduIds), ...d.estimate.renduIds])];
  if (!ids.length) return [];
  const docs = await db.document.findMany({ where: { id: { in: ids }, type: { startsWith: "image/" } }, select: { id: true, nom: true } });
  return ids.map((id) => docs.find((x) => x.id === id)).filter((x): x is { id: string; nom: string } => !!x);
}

export interface SousTraitantPropose {
  id: string; nom: string; ville: string | null; statut: string; email: string | null;
  /** Pas de courriel, désabonné ou inactif : non cochable. */
  bloque: string | null;
  /** Jamais contacté (aucun échange) : avertissement, l'admin peut quand même l'inclure. */
  jamaisContacte: boolean;
  aDejaRepondu: boolean;
}

export interface DemandeExistante {
  id: string; ref: string; specialite: string; createdAt: string; secteur: string | null; delaiSouhaite: string | null;
  /** Lien 3D anonyme de la demande (H1) : version montrée, coupé ou non. null = envoyée sans 3D. */
  conception3d: { configurateurId: string; version: number; revoqueLe: string | null } | null;
  reponses: { id: string; lien3d: string | null; sousTraitantId: string; sousTraitantNom: string; statut: string; montant: number | null; delai: string | null; conditions: string | null; note: string | null; source: string | null; envoyeAt: string | null; relanceAt: string | null; reponduAt: string | null; utiliseAt: string | null; pieces: { nom: string; fichier: string }[] }[];
}

export interface Preparation {
  estimateId: string; titre: string; verrouillee: boolean; secteur: string | null;
  groupes: (GroupeSpecialite & { devis: string; sousTraitants: SousTraitantPropose[] })[];
  photos: { id: string; nom: string }[];
  rendus: { id: string; nom: string }[];
  demandes: DemandeExistante[];
  /**
   * 3D anonyme jointe par défaut (H1) : configurateur du lead / client, version courante. null = aucun configurateur.
   * `fuites` non vide = le lien 3D serait refusé (infos du client dans la scène).
   */
  conception3d: Conception3d | null;
  /** Raisons pour lesquelles rien ne peut partir (adresse LCAP manquante…). */
  blocage: string | null;
}

/** Catalogue de finis (import différé : le service du configurateur charge le stockage). */
const catalogueFinis = async () => (await import("@/lib/configurateur-3d/serveur/service")).catalogueOrg({ inclureInactifs: true });
/** Pertes du métré de l'entreprise (défauts si illisibles). */
const pertesFinis = async () => (await import("@/lib/configurateur-3d/serveur/estimation")).pertesOrg().catch(() => null);

export interface OptionsPreparation {
  /** Version du configurateur montrée (défaut : la courante ; une version introuvable est une erreur). */
  version?: number | null;
  /** Sans la 3D : ni lien, ni détail tiré de la 3D dans le devis. */
  sans3d?: boolean | null;
  /** Secteur montré (titre neutre de la 3D) ; défaut = ville du dossier. */
  secteur?: string | null;
}

/** Lecture : ce qui serait envoyé, par spécialité, avec les sous-traitants à cocher (rien n'est écrit). */
export async function preparerDemandesPrix(estimateId: string, opts: OptionsPreparation = {}): Promise<Preparation> {
  const { db } = await prismaOrg();
  const d = await chargerDossier(estimateId);
  const groupes = regrouperParSpecialite(d.lignes, d.assemblages, d.nomMateriau);
  const { secteur } = await clientDeEstimation(d.estimate);
  const identite = await getIdentite();
  const specs = groupes.map((g) => g.specialite);
  const sts = specs.length ? await db.sousTraitant.findMany({ orderBy: { nom: "asc" }, select: { id: true, nom: true, ville: true, statut: true, email: true, emailOptOut: true, specialite: true, derniereReponseAt: true, formulairePrixAt: true, dernierContactAt: true, _count: { select: { messages: true, reponsesPrixProjet: { where: { statut: "REPONDUE" } } } } } }) : [];
  const rang = (s: (typeof sts)[number]) => (s.statut === "ACTIF" ? 0 : s._count.reponsesPrixProjet || s.derniereReponseAt || s.formulairePrixAt ? 1 : s.statut === "RENCONTRE" ? 2 : 3);
  const [photos, rendus, demandes] = await Promise.all([photosAvant(d.ficheIds), rendusApres(d), demandesDeEstimation(estimateId)]);
  // 3D anonyme (H1) et devis tiré de la 3D (H2) : même configurateur, même version, mêmes choix
  const conception3d = opts.sans3d ? null : await conceptionDeEstimation(d.estimate, { version: opts.version ?? null, secteur: opts.secteur?.trim() || secteur, piece: d.piece, catalogue: await catalogueFinis(), pertes: await pertesFinis() }).catch((e) => {
    if (opts.version != null) throw new ErreurPrixProjet((e as Error).message);
    journal.warn("[prix-projet] 3D de la demande :", (e as Error).message);
    return null;
  });
  const detail3d = (sp: string) => (conception3d && !conception3d.fuites.length ? detail3dPour(conception3d.devis3d, sp, conception3d.version) : []);
  return {
    estimateId, titre: d.estimate.titre, verrouillee: d.estimate.statut === "VERROUILLE", secteur,
    groupes: groupes.map((g) => ({
      ...g,
      devis: devisTechnique(g, { piece: d.piece, entreprise: identite.nom, detail3d: detail3d(g.specialite) }),
      sousTraitants: sts
        .filter((s) => normaliserSpecialite(s.specialite) === g.specialite)
        .sort((a, b) => rang(a) - rang(b) || a.nom.localeCompare(b.nom, "fr"))
        .map((s) => ({
          id: s.id, nom: s.nom, ville: s.ville, statut: s.statut, email: s.email,
          bloque: !s.email ? "aucun courriel" : s.emailOptOut ? "désabonné" : s.statut === "INACTIF" ? "inactif" : null,
          jamaisContacte: s._count.messages === 0 && !s.dernierContactAt,
          aDejaRepondu: s._count.reponsesPrixProjet > 0 || !!s.derniereReponseAt || !!s.formulairePrixAt,
        })),
    })),
    photos, rendus, demandes, conception3d,
    blocage: adressePostaleManquante() ? "Adresse postale de l'entreprise manquante (ADRESSE_POSTALE_OPERATRICE) : la loi exige une adresse dans ces courriels." : null,
  };
}

export async function demandesDeEstimation(estimateId: string): Promise<DemandeExistante[]> {
  const { db } = await prismaOrg();
  const ds = await db.demandePrixProjet.findMany({ where: { estimateId }, orderBy: { createdAt: "desc" }, include: { reponses: { orderBy: { createdAt: "asc" }, include: { sousTraitant: { select: { nom: true } } } } } });
  return ds.map((x) => ({
    id: x.id, ref: x.ref, specialite: x.specialite, createdAt: x.createdAt.toISOString(), secteur: x.secteur, delaiSouhaite: x.delaiSouhaite,
    conception3d: x.configurateurId && x.configVersion != null ? { configurateurId: x.configurateurId, version: x.configVersion, revoqueLe: x.lien3dRevoqueLe?.toISOString() ?? null } : null,
    reponses: x.reponses.map((r) => ({
      id: r.id, lien3d: lien3dActif(x, r.envoyeAt) ? lien3dSousTraitant(r.id) : null, sousTraitantId: r.sousTraitantId, sousTraitantNom: r.sousTraitant.nom, statut: r.statut, montant: r.montant === null ? null : Number(r.montant),
      delai: r.delai, conditions: r.conditions, note: r.note, source: r.source,
      envoyeAt: r.envoyeAt?.toISOString() ?? null, relanceAt: r.relanceAt?.toISOString() ?? null, reponduAt: r.reponduAt?.toISOString() ?? null, utiliseAt: r.utiliseAt?.toISOString() ?? null,
      pieces: ((r.piecesJointes as PieceJointeGardee[] | null) ?? []).map((p) => ({ nom: p.nom, fichier: p.fichier })),
    })),
  }));
}

/** Le lien 3D d'une réponse est-il valide (demande avec 3D, pas coupée, réponse envoyée depuis moins de 90 jours) ? */
export function lien3dActif(d: { configurateurId: string | null; configVersion: number | null; lien3dRevoqueLe: Date | null }, envoyeAt: Date | null, maintenant = new Date()): boolean {
  return !!d.configurateurId && d.configVersion != null && !d.lien3dRevoqueLe && (!envoyeAt || !lienProjetExpire(envoyeAt, maintenant));
}

/** Coupe le lien 3D de TOUS les sous-traitants d'une demande (la page de réponse, elle, reste ouverte). */
export async function revoquerLien3dDemande(demandeId: string, maintenant = new Date()): Promise<{ ref: string; estimateId: string }> {
  const { db } = await prismaOrg();
  const d = await db.demandePrixProjet.findUnique({ where: { id: demandeId }, select: { id: true, ref: true, estimateId: true, configurateurId: true, lien3dRevoqueLe: true } });
  if (!d) throw new ErreurPrixProjet("Demande de prix introuvable.");
  if (!d.configurateurId) throw new ErreurPrixProjet("Cette demande a été envoyée sans lien 3D.");
  if (!d.lien3dRevoqueLe) await db.demandePrixProjet.update({ where: { id: d.id }, data: { lien3dRevoqueLe: maintenant } });
  return { ref: d.ref, estimateId: d.estimateId };
}

// ── Envoi ────────────────────────────────────────────────────────────────────

export interface EntreeEnvoi {
  estimateId: string;
  specialite: string;
  sousTraitantIds: string[];
  /** Devis technique relu (sinon celui proposé). */
  devis?: string | null;
  delaiSouhaite?: string | null;
  /** Secteur affiché (ville / quartier) ; défaut = ville du dossier. */
  secteur?: string | null;
  /** Photos et rendus montrés (défaut = tous ceux proposés). */
  photoIds?: string[] | null;
  renduIds?: string[] | null;
  /** Lien 3D anonyme (H1) : joint par défaut s'il y a un configurateur ; true = envoyer sans la 3D. */
  sans3d?: boolean | null;
  /** Version du configurateur montrée (défaut : la version courante). */
  configurateurVersion?: number | null;
}

async function entreeCourriel(reponseId: string): Promise<{ e: EntreeCourrielProjet; email: string; sousTraitantId: string } | null> {
  const { db } = await prismaOrg();
  const r = await db.reponsePrixProjet.findUnique({ where: { id: reponseId }, include: { demande: true, sousTraitant: true } });
  if (!r || !r.sousTraitant.email) return null;
  return {
    email: r.sousTraitant.email, sousTraitantId: r.sousTraitantId,
    e: {
      ref: r.demande.ref, specialite: r.demande.specialite, secteur: r.demande.secteur, delaiSouhaite: r.demande.delaiSouhaite,
      travaux: r.demande.travaux as unknown as TravailDemande[], contactNom: r.sousTraitant.contactNom,
      lienProjet: lienProjet(r.id), lienDesabonnement: lienDesabonnementSt(r.sousTraitantId), identite: await identiteExpediteur(),
      lien3d: lien3dActif(r.demande, r.envoyeAt) ? lien3dSousTraitant(r.id) : null,
    },
  };
}

/** Prépare l'envoi (validations + garde-fou) sans rien écrire : partagé par l'aperçu et l'envoi. */
async function valider(p: EntreeEnvoi) {
  const { db } = await prismaOrg();
  if (adressePostaleManquante()) throw new ErreurPrixProjet("Adresse postale de l'entreprise manquante (ADRESSE_POSTALE_OPERATRICE) : la loi exige une adresse dans ces courriels.");
  if (p.sans3d && p.configurateurVersion != null) throw new ErreurPrixProjet("Version du configurateur donnée avec « sans 3D » : choisir l'un ou l'autre.");
  const prep = await preparerDemandesPrix(p.estimateId, { version: p.configurateurVersion ?? null, sans3d: p.sans3d ?? false, secteur: p.secteur ?? null });
  const g = prep.groupes.find((x) => x.specialite === p.specialite);
  if (!g) throw new ErreurPrixProjet(`Aucun travail de « ${p.specialite} » dans cette estimation.`);
  const ids = [...new Set(p.sousTraitantIds)];
  if (!ids.length) throw new ErreurPrixProjet("Cochez au moins un sous-traitant.");
  if (ids.length > 10) throw new ErreurPrixProjet("10 sous-traitants au plus par envoi.");
  const sts = await db.sousTraitant.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true, email: true, emailOptOut: true, statut: true, specialite: true, contactNom: true } });
  if (sts.length !== ids.length) throw new ErreurPrixProjet("Sous-traitant introuvable.");
  for (const s of sts) {
    if (!s.email) throw new ErreurPrixProjet(`${s.nom} n'a pas de courriel.`);
    if (s.emailOptOut) throw new ErreurPrixProjet(`${s.nom} s'est désabonné des courriels.`);
    if (s.statut === "INACTIF") throw new ErreurPrixProjet(`${s.nom} est inactif.`);
    if (!demandePrixPossible(s.specialite)) throw new ErreurPrixProjet(`${s.nom} (${s.specialite}) ne reçoit pas de demande de prix.`);
  }
  const devis = (p.devis ?? "").trim() || g.devis;
  const secteur = (p.secteur ?? "").trim() || prep.secteur;
  const delai = (p.delaiSouhaite ?? "").trim() || null;
  const dossier = await chargerDossier(p.estimateId);
  const { infos } = await clientDeEstimation(dossier.estimate);
  const texte = [devis, secteur, delai, ...g.travaux.flatMap((t) => [t.libelle, ...t.details, ...t.materiaux])].filter(Boolean).join("\n");
  const fuites = infosClientTrouvees(texte, infos);
  if (fuites.length) throw new ErreurPrixProjet(`Le texte envoyé au sous-traitant contient des infos du client (${[...new Set(fuites)].join(", ")}). Retirez-les du devis, du secteur ou du délai.`);
  const photoIds = (p.photoIds ?? prep.photos.map((x) => x.id)).filter((id) => prep.photos.some((x) => x.id === id)).slice(0, MAX_PHOTOS);
  const renduIds = (p.renduIds ?? prep.rendus.map((x) => x.id)).filter((id) => prep.rendus.some((x) => x.id === id)).slice(0, MAX_RENDUS);
  // 3D anonyme (H1) : la version demandée (sinon la courante), titre neutre ; une info du client dans la scène = refus
  const conception: Conception3d | null = prep.conception3d;
  if (conception?.fuites.length) throw new ErreurPrixProjet(`La 3D du projet contient des infos du client (${conception.fuites.join(", ")}) : corrigez la scène (titres, noms des murs) ou envoyez sans la 3D (sans3d).`);
  return { prep, g, sts, devis: devis.slice(0, 6000), secteur: secteur?.slice(0, 80) ?? null, delai: delai?.slice(0, 200) ?? null, photoIds, renduIds, conception };
}

/** Aperçu EXACT du courriel (premier sous-traitant coché), rien n'est écrit ni envoyé. */
export async function apercuDemandePrix(p: EntreeEnvoi): Promise<{ sujet: string; html: string; a: string[]; devis: string; conception3d: { version: number; titre: string } | null }> {
  const v = await valider(p);
  const st = v.sts[0];
  const { sujet, html } = courrielProjet({
    ref: "DP-XXXXX", specialite: v.g.specialite, secteur: v.secteur, delaiSouhaite: v.delai, travaux: v.g.travaux, contactNom: st.contactNom,
    lienProjet: lienProjet("apercu"), lienDesabonnement: lienDesabonnementSt(st.id), identite: await identiteExpediteur(),
    lien3d: v.conception ? lien3dSousTraitant("apercu") : null,
  });
  return { sujet, html, a: v.sts.map((s) => `${s.nom} <${s.email}>`), devis: v.devis, conception3d: v.conception ? { version: v.conception.version, titre: v.conception.titre } : null };
}

/** Crée la demande et planifie un courriel par sous-traitant (job PRIX_PROJET, heures ouvrables). */
export async function envoyerDemandePrix(p: EntreeEnvoi, par: { id: string | null; nom: string | null }, maintenant = new Date()): Promise<{ demandeId: string; ref: string; envois: number; conception3d: { version: number } | null }> {
  const v = await valider(p);
  const { db } = await prismaOrg();
  const organizationId = await getOrgId();
  let ref = nouvelleRef();
  for (let i = 0; i < 5 && (await db.demandePrixProjet.findUnique({ where: { ref }, select: { id: true } })); i++) ref = nouvelleRef();
  const demande = await db.demandePrixProjet.create({
    data: {
      organizationId, estimateId: p.estimateId, ref, specialite: v.g.specialite, travaux: v.g.travaux as unknown as Prisma.InputJsonValue, devis: v.devis,
      secteur: v.secteur, delaiSouhaite: v.delai, photoIds: v.photoIds, renduIds: v.renduIds, ficheIds: (await chargerDossier(p.estimateId)).ficheIds,
      configurateurId: v.conception?.configurateurId ?? null, configVersion: v.conception?.version ?? null,
      echeance: ajouterJoursOuvrables(maintenant, JOURS_RELANCE + 2), creeParId: par.id,
      reponses: { create: v.sts.map((s) => ({ organizationId, sousTraitantId: s.id, statut: "ENVOYEE" })) },
    },
    include: { reponses: true },
  });
  const runAt = dansPlageEnvoi(maintenant) ? maintenant : prochainePlage(maintenant);
  await db.scheduledJob.createMany({
    data: demande.reponses.map((r, i) => ({
      organizationId, type: TYPE_JOB_PRIX_PROJET, status: "PENDING", runAt: new Date(runAt.getTime() + i * 60_000),
      payload: { reponseId: r.id, etape: "envoi" } as Prisma.InputJsonValue,
    })),
  });
  for (const s of v.sts) await journaliserSt(s.id, `Demande de prix du projet ${ref} (${v.g.specialite}) préparée par ${par.nom ?? "l'équipe"}`, { estimateId: p.estimateId, demandeId: demande.id });
  return { demandeId: demande.id, ref, envois: demande.reponses.length, conception3d: v.conception ? { version: v.conception.version } : null };
}

// ── Job : envoi et relance ───────────────────────────────────────────────────

export interface PayloadPrixProjet { reponseId: string; etape: "envoi" | "relance"; tentatives?: number }

export async function traiterPrixProjet(job: { id: string; payload: unknown }, maintenant = new Date()): Promise<"envoye" | "saute" | "reporte" | "abandonne"> {
  const payload = job.payload as PayloadPrixProjet;
  const { db } = await prismaOrg();
  const r = await db.reponsePrixProjet.findUnique({ where: { id: payload.reponseId }, include: { sousTraitant: true, demande: { select: { ref: true } } } });
  // Relance : seulement si toujours sans réponse. Envoi : la fiche doit toujours accepter les courriels.
  if (!r || r.statut !== "ENVOYEE" || !r.sousTraitant.email || r.sousTraitant.emailOptOut || r.sousTraitant.statut === "INACTIF") return "saute";
  if (payload.etape === "relance" && (r.relanceAt || !r.envoyeAt)) return "saute";
  if (payload.etape === "envoi" && r.envoyeAt) return "saute";
  const reporter = async (runAt: Date, extra?: Partial<PayloadPrixProjet>) => {
    await db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt, ...(extra ? { payload: { ...payload, ...extra } as unknown as Prisma.InputJsonValue } : {}) } });
    return "reporte" as const;
  };
  if (adressePostaleManquante()) return reporter(new Date(maintenant.getTime() + 3_600_000));
  if (!dansPlageEnvoi(maintenant)) return reporter(new Date(prochainePlage(maintenant).getTime() + Math.floor(Math.random() * 30) * 60_000));
  const ec = await entreeCourriel(r.id);
  if (!ec) return "saute";
  const { sujet, html } = payload.etape === "envoi" ? courrielProjet(ec.e) : courrielRelanceProjet(ec.e);
  try {
    await sendEmail({ to: ec.email, subject: sujet, html, fromName: nomExpediteur(ec.e.identite), envoi: { categorie: "PARTENAIRE", automatique: true, source: "prix projet sous-traitant" } });
  } catch (e) {
    if (estEnvoiRefuse(e)) {
      // Refus de la garde d'envoi (L1-01) : définitif. Pas de réessai ni d'alerterBug ; cette demande n'est pas relancée.
      journal.warn(`[prix-projet] courriel ${payload.etape} refusé par la garde d'envoi (${r.id}) : ${e.message}`);
      await journaliserSt(r.sousTraitantId, `Demande de prix du projet ${r.demande.ref} — courriel ${payload.etape} refusé`, { raison: e.message });
      return "saute";
    }
    const tentatives = (payload.tentatives ?? 0) + 1;
    const message = (e as Error).message.slice(0, 300);
    journal.error(`[prix-projet] échec courriel (${r.id}, ${payload.etape}, essai ${tentatives}):`, message);
    if (tentatives >= TENTATIVES_MAX) {
      await db.scheduledJob.update({ where: { id: job.id }, data: { status: "CANCELLED" } });
      await journaliserSt(r.sousTraitantId, `Demande de prix du projet ${r.demande.ref} — courriel ${payload.etape} abandonné après ${tentatives} échecs`, { erreur: message });
      await alerterBug("courriel-prix-projet", `La demande de prix ${r.demande.ref} n'a pas pu partir à ${r.sousTraitant.nom}. Erreur : ${message.slice(0, 120)}`);
      return "abandonne";
    }
    return reporter(new Date(maintenant.getTime() + 30 * 60_000), { tentatives });
  }
  await db.sousTraitantMessage.create({ data: { organizationId: r.organizationId, sousTraitantId: r.sousTraitantId, sens: "SORTANT", sujet, corps: texteVisible(html).slice(0, 8000) } });
  await db.sousTraitant.update({ where: { id: r.sousTraitantId }, data: { dernierContactAt: maintenant } });
  if (payload.etape === "envoi") {
    await db.reponsePrixProjet.update({ where: { id: r.id }, data: { envoyeAt: maintenant } });
    await db.scheduledJob.create({
      data: { organizationId: r.organizationId, type: TYPE_JOB_PRIX_PROJET, status: "PENDING", runAt: ajouterJoursOuvrables(maintenant, JOURS_RELANCE), payload: { reponseId: r.id, etape: "relance" } as Prisma.InputJsonValue },
    });
  } else {
    await db.reponsePrixProjet.update({ where: { id: r.id }, data: { relanceAt: maintenant } });
  }
  await journaliserSt(r.sousTraitantId, `Demande de prix du projet ${r.demande.ref} — ${payload.etape === "envoi" ? "courriel envoyé" : "relance envoyée"} à ${ec.email}`, { sujet });
  return "envoye";
}

async function annulerRelance(reponseId: string) {
  await (await prismaOrg()).db.scheduledJob.updateMany({
    where: { type: TYPE_JOB_PRIX_PROJET, status: "PENDING", payload: { path: ["reponseId"], equals: reponseId } },
    data: { status: "CANCELLED" },
  });
}

// ── Réponses ─────────────────────────────────────────────────────────────────

export interface ReponseFormulaire {
  disponible: boolean;
  montant: number | null;
  delai: string | null;
  conditions: string | null;
  note: string | null;
  pieces: PieceJointeGardee[];
}

/** Réponse du sous-traitant (page publique ; organisation déjà posée par la ligne). Une nouvelle réponse remplace la précédente. */
export async function repondrePrixProjet(reponseId: string, f: ReponseFormulaire, maintenant = new Date()): Promise<void> {
  const { db } = await prismaOrg();
  const r = await db.reponsePrixProjet.findUnique({ where: { id: reponseId }, include: { sousTraitant: { select: { nom: true } }, demande: { select: { ref: true, specialite: true, estimateId: true } } } });
  if (!r || lienProjetExpire(r.envoyeAt, maintenant)) throw new ErreurPrixProjet("Ce lien n'est plus valide.");
  if (f.disponible && f.montant === null && !f.pieces.length) throw new ErreurPrixProjet("Inscrivez votre prix ou joignez votre soumission.");
  const statut = f.disponible ? "REPONDUE" : "REFUSEE";
  const anciennes = (r.piecesJointes as PieceJointeGardee[] | null) ?? [];
  await db.reponsePrixProjet.update({
    where: { id: r.id },
    data: {
      statut, montant: f.disponible ? f.montant : null, delai: f.delai, conditions: f.conditions, note: f.note, source: "FORMULAIRE", reponduAt: maintenant,
      piecesJointes: [...anciennes, ...f.pieces].slice(-10) as unknown as Prisma.InputJsonValue,
    },
  });
  await annulerRelance(r.id);
  const resume = f.disponible
    ? [`Prix : ${f.montant !== null ? `${f.montant.toLocaleString("fr-CA")} $ avant taxes` : "voir la pièce jointe"}`, f.delai && `Délai : ${f.delai}`, f.conditions && `Conditions : ${f.conditions}`, f.note && `Note : ${f.note}`].filter(Boolean).join("\n")
    : `Pas disponible pour ce projet.${f.note ? ` ${f.note}` : ""}`;
  await db.sousTraitantMessage.create({
    data: { organizationId: r.organizationId, sousTraitantId: r.sousTraitantId, sens: "FORMULAIRE", sujet: `Prix du projet ${r.demande.ref}`, corps: resume, piecesJointes: f.pieces.length ? (f.pieces as never) : undefined },
  });
  await db.sousTraitant.update({ where: { id: r.sousTraitantId }, data: { derniereReponseAt: maintenant } });
  await journaliserSt(r.sousTraitantId, `Demande de prix du projet ${r.demande.ref} — réponse par le formulaire : ${resume.split("\n")[0]}`);
  await texterAdmin(`🔧 ${r.sousTraitant.nom} a répondu à la demande de prix ${r.demande.ref} (${r.demande.specialite}) : ${resume.split("\n")[0]}`).catch(ignorerErreur("prix-projet"));
}

/**
 * Réponse par COURRIEL (scanner des réponses, boîte info@) : la référence du sujet donne la demande, l'expéditeur le
 * sous-traitant (même adresse, sinon même domaine d'entreprise, sinon le seul sous-traitant de la demande). Le texte est
 * gardé sur la fiche ; un montant clair (« 2 400 $ ») est noté, sinon l'admin le lit (rien n'est appliqué).
 * Retourne true si le courriel appartenait à une demande de projet.
 */
export async function enregistrerCourrielPrixProjet(m: { de: string; sujet: string; corps: string; gmailId: string }, maintenant = new Date()): Promise<boolean> {
  const ref = refDansSujet(m.sujet);
  if (!ref) return false;
  const ligne = await prismaDeLigne("DemandePrixProjet", "ref", ref);
  if (!ligne) return false;
  const { db, orgId } = ligne;
  const d = await db.demandePrixProjet.findUnique({ where: { ref }, include: { reponses: { include: { sousTraitant: { select: { id: true, nom: true, email: true } } } } } });
  if (!d) return false;
  const de = m.de.trim().toLowerCase();
  const domaine = de.split("@")[1] ?? "";
  const memeDomaine = domaine ? d.reponses.filter((x) => x.sousTraitant.email?.toLowerCase().endsWith(`@${domaine}`)) : [];
  const r =
    d.reponses.find((x) => x.sousTraitant.email?.toLowerCase() === de) ??
    (memeDomaine.length === 1 ? memeDomaine[0] : null) ??
    (d.reponses.length === 1 ? d.reponses[0] : null);
  const providerId = `gmail:${m.gmailId}`;
  if (await db.sousTraitantMessage.findUnique({ where: { providerId }, select: { id: true } })) return true;
  if (!r) {
    await db.todo.create({
      data: { organizationId: orgId, titre: `🔧 Réponse à la demande de prix ${ref} à identifier : ${m.de || "adresse inconnue"}`, description: `Sujet : ${m.sujet}\n\n« ${m.corps.slice(0, 1500)} »`, priorite: "HAUTE", statut: "A_FAIRE", echeance: new Date(maintenant.getTime() + 24 * 3600_000) },
    }).catch(ignorerErreur("prix-projet"));
    return true;
  }
  const corps = m.corps.trim().slice(0, 8000) || "(message vide)";
  let pieces: PieceJointeGardee[] = [];
  try {
    const { piecesJointesCourriel } = await import("@/lib/gmail");
    const { garderPiece, pieceAcceptee } = await import("./demande-prix");
    for (const p of await piecesJointesCourriel(m.gmailId)) if (pieceAcceptee(p.nom, p.mime, p.data.length)) pieces.push(await garderPiece(r.sousTraitantId, p.nom, p.mime, p.data));
  } catch (e) {
    journal.warn("[prix-projet] pièces jointes:", (e as Error).message);
    pieces = [];
  }
  await db.sousTraitantMessage.create({ data: { organizationId: orgId, sousTraitantId: r.sousTraitantId, sens: "ENTRANT", sujet: m.sujet || null, corps, providerId, piecesJointes: pieces.length ? (pieces as never) : undefined } });
  const montant = montantDansCourriel(corps);
  const anciennes = (r.piecesJointes as PieceJointeGardee[] | null) ?? [];
  await db.reponsePrixProjet.update({
    where: { id: r.id },
    data: {
      statut: "REPONDUE", source: "COURRIEL", reponduAt: maintenant, note: corps.slice(0, 2000),
      ...(montant !== null ? { montant } : {}),
      ...(pieces.length ? { piecesJointes: [...anciennes, ...pieces].slice(-10) as unknown as Prisma.InputJsonValue } : {}),
    },
  });
  await db.scheduledJob.updateMany({ where: { type: TYPE_JOB_PRIX_PROJET, status: "PENDING", payload: { path: ["reponseId"], equals: r.id } }, data: { status: "CANCELLED" } });
  await db.sousTraitant.update({ where: { id: r.sousTraitantId }, data: { derniereReponseAt: maintenant } });
  await journaliserSt(r.sousTraitantId, `Demande de prix du projet ${ref} — réponse par courriel${montant !== null ? ` (${montant} $ noté, à vérifier)` : " (montant à lire)"}`);
  await texterAdmin(`🔧 ${r.sousTraitant.nom} a répondu par courriel à la demande de prix ${ref} (${d.specialite})${montant !== null ? ` : ${montant.toLocaleString("fr-CA")} $ (à vérifier)` : " : montant à lire dans l'estimation"}`).catch(ignorerErreur("prix-projet"));
  return true;
}

/** Correction / saisie manuelle par l'équipe (prix reçu au téléphone, montant lu dans un courriel). */
export async function noterPrixProjet(reponseId: string, p: { montant: number | null; delai?: string | null; conditions?: string | null; statut?: "REPONDUE" | "REFUSEE" }, maintenant = new Date()): Promise<void> {
  const { db } = await prismaOrg();
  const r = await db.reponsePrixProjet.findUnique({ where: { id: reponseId }, select: { id: true, sousTraitantId: true, source: true, demande: { select: { ref: true } } } });
  if (!r) throw new ErreurPrixProjet("Réponse introuvable.");
  await db.reponsePrixProjet.update({
    where: { id: r.id },
    data: { statut: p.statut ?? "REPONDUE", montant: p.statut === "REFUSEE" ? null : p.montant, ...(p.delai !== undefined ? { delai: p.delai } : {}), ...(p.conditions !== undefined ? { conditions: p.conditions } : {}), source: r.source ?? "MANUEL", reponduAt: maintenant },
  });
  await annulerRelance(r.id);
  await journaliserSt(r.sousTraitantId, `Demande de prix du projet ${r.demande.ref} — ${p.statut === "REFUSEE" ? "noté pas disponible" : `prix noté à la main : ${p.montant ?? "—"} $`}`);
}

// ── Utiliser le prix ─────────────────────────────────────────────────────────

/**
 * Pose le prix reçu comme « coût du sous-traitant » (avant markup) sur les options de l'estimation qui contiennent ces
 * travaux (ou celles demandées), puis recalcule. Estimation verrouillée : refusé (nouvelle version d'abord).
 */
export async function utiliserPrixProjet(reponseId: string, par: string | null, optionIds?: string[] | null, maintenant = new Date()): Promise<{ options: string[]; avertissement: string | null }> {
  const { db } = await prismaOrg();
  const r = await db.reponsePrixProjet.findUnique({ where: { id: reponseId }, include: { sousTraitant: { select: { id: true, nom: true } }, demande: true } });
  if (!r) throw new ErreurPrixProjet("Réponse introuvable.");
  if (r.statut !== "REPONDUE" || r.montant === null) throw new ErreurPrixProjet("Aucun prix reçu à utiliser (inscrivez le montant d'abord).");
  const e = await db.estimate.findUnique({ where: { id: r.demande.estimateId }, include: { options: { orderBy: { numero: "asc" }, include: { lignes: { select: { assemblyCode: true } } } } } });
  if (!e) throw new ErreurPrixProjet("Estimation introuvable.");
  if (e.statut === "VERROUILLE") throw new ErreurPrixProjet("Estimation verrouillée (soumission envoyée) : créez une nouvelle version pour changer un prix.");
  const d = await chargerDossier(e.id);
  const concernees = e.options.filter((o) => (optionIds?.length ? optionIds.includes(o.id) : o.lignes.some((l) => specialitesDeRecette(l.assemblyCode, d.assemblages[l.assemblyCode]?.nom ?? "").includes(r.demande.specialite as never))));
  if (!concernees.length) throw new ErreurPrixProjet("Aucune option de l'estimation ne contient ces travaux.");
  const montant = Number(r.montant);
  const resultat = e.resultat as unknown as ResultatEstimation | null;
  for (const o of concernees) {
    const clesRecettes = new Set(o.lignes.flatMap((l) => (specialitesDeRecette(l.assemblyCode, d.assemblages[l.assemblyCode]?.nom ?? "").includes(r.demande.specialite as never) ? d.assemblages[l.assemblyCode]?.clesSousTraitance ?? [] : [])));
    const presentes = resultat?.options.find((x) => x.numero === o.numero)?.sousTraitance.map((s) => s.cle) ?? [...clesRecettes];
    const clesOption = [...clesRecettes].filter((c) => presentes.includes(c));
    const liste = ajustementsAvecPrixProjet((o.ajustements as AjustementOption[] | null) ?? [], {
      specialite: r.demande.specialite, clesOption, montant, sousTraitantNom: r.sousTraitant.nom, sousTraitantId: r.sousTraitant.id,
      motif: `Prix reçu de ${r.sousTraitant.nom} (${r.demande.ref})`, par, le: maintenant.toISOString(),
    });
    await db.estimateOption.update({ where: { id: o.id }, data: { ajustements: liste as never } });
  }
  await db.reponsePrixProjet.update({ where: { id: r.id }, data: { utiliseAt: maintenant, utiliseOptionIds: concernees.map((o) => o.id) } });
  await db.reponsePrixProjet.updateMany({ where: { demandeId: r.demandeId, id: { not: r.id } }, data: { utiliseAt: null, utiliseOptionIds: [] } });
  await recalculerEstimation(e.id);
  const additives = concernees.filter((o) => !o.groupeGamme).length;
  return {
    options: concernees.map((o) => o.titre),
    avertissement: additives > 1 ? `Prix posé sur ${additives} options qui ne sont pas des gammes : vérifiez qu'il ne s'additionne pas au forfait.` : null,
  };
}
