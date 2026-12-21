/**
 * « Générer la soumission client » de l'estimateur V2 (R27/R29), partagé par l'écran (app/(app)/estimations/actions.ts)
 * et le connecteur Claude (outils MCP generer_soumission / regenerer_soumission). Même PDF, même page de signature, même forfait.
 * Module SANS "use server" : l'appelant a déjà vérifié l'utilisateur (action() ou MCP).
 *
 * Verrouillage (2026-11-25) : l'estimation n'est PLUS verrouillée à la génération, seulement quand la soumission part chez
 * le client (ENVOYE) ou est acceptée / signée (lib/estimate/verrou.ts). Tant que la soumission est un BROUILLON jamais
 * ouvert par le client, on modifie l'estimation puis on RÉGÉNÈRE (même numéro SOU, même lien de signature).
 */
import { filtreRendu } from "@/lib/rendus/lister";
import { legendeRendu } from "@/lib/rendus/piece";
import { idsAvecFinal } from "@/lib/rendus/regles";
import { MAX_RENDUS_SOUMISSION } from "@/lib/soumission-rendus-texte";
import { revalidatePath } from "next/cache";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { recordAudit, type AuditUser } from "@/lib/audit";
import type { ResultatAction } from "@/server/action";
import { fusionnerClient, genererSoumissionPour, regenererSoumissionPour } from "@/lib/soumission-generation";
import { versementsValides } from "@/lib/soumission-versements";
import { garantieChoisie, garantieValide, type GarantieSoumission } from "@/lib/soumission-garantie";
import { dateLongueIso, dateValiditeValide } from "@/lib/soumission-validite";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import type { ResultatEstimation } from "./types";
import { contenuApresRegeneration, contenuDeLEstimation, erreurContenu } from "@/lib/soumissions/contenu-pdf";
import { avecVerrouGeneration, cleVerrouGeneration } from "@/lib/soumissions/verrou-generation";
import { lireChoixProjet } from "@/lib/soumissions/ajout-projet-regles";

export interface ChoixAvantGeneration {
  /** Modalités de paiement en % ([20, 80], [30, 30, 40]…). Absent : acompte de la politique de prix. */
  versements?: number[] | null;
  /** Ancien choix : garantie de 2 ans imprimée (true = 24 mois). `garantie` a priorité. */
  garantie2ans?: boolean | null;
  /** Garantie : { active, dureeMois, texte? }. Absent : défaut de l'entreprise (Réglages → Entreprise), sinon habitude. */
  garantie?: GarantieSoumission | null;
  /** Option mise en avant (options au choix). */
  recommandee?: number | null;
  /** Date de validité AAAA-MM-JJ imprimée « Prix garanti jusqu'au … » (et posée sur le devis). Absent : validité habituelle. */
  dateValidite?: string | null;
  /**
   * Soumission illustrée (G3) : section « Votre conception » (vues 3D, image réaliste, récapitulatif des choix) quand un
   * configurateur 3D est lié (celui de l'estimation, sinon du lead, sinon du client). Absent : oui à la 1re génération,
   * le choix précédent à la régénération ; false = jamais.
   */
  conception?: boolean | null;
  /**
   * Plan 25 : gabarit du PDF. « detaille » (format détaillé) ou « simple » (gabarit d'avant). Absent : détaillé pour la
   * rénovation intérieure, simple pour les travaux extérieurs ; à la régénération, celui de la génération précédente.
   */
  format?: "detaille" | "simple" | null;
  /**
   * Passe 22 — « Ajout au projet » : projet ACTIF du client auquel la soumission s'ajoutera à la signature (au lieu
   * d'ouvrir un nouveau projet). Vérifié dans l'organisation et chez le client (lib/soumissions/ajout-projet.ts).
   * Génération seulement (ignoré à la régénération).
   */
  projetId?: string | null;
  /** Choix explicite « Nouveau projet » (comportement par défaut ; il retire seulement l'avis « projet actif »). */
  nouveauProjet?: boolean | null;
}

/** Format retenu : demandé, sinon celui d'avant (régénération), sinon selon le type (intérieur = détaillé). */
export function formatRetenu(o: { demande?: unknown; precedent?: unknown; type: string; contenuDetaille?: boolean; regeneration?: boolean }): "detaille" | "simple" {
  if (o.demande === "detaille" || o.demande === "simple") return o.demande;
  if (o.precedent === "detaille" || o.precedent === "simple") return o.precedent;
  // Brouillon d'avant la phase 3 : on ne change pas son gabarit sous les yeux de l'admin, sauf s'il a du contenu détaillé.
  if (o.regeneration) return o.contenuDetaille ? "detaille" : "simple";
  return o.type === "RENOVATION_INTERIEURE" ? "detaille" : "simple";
}

export type ResultatGenerationEstimation = ResultatAction & {
  quoteId?: string; numero?: string; courriel?: string; avertissements?: string[];
  /** Passe 22 : projet auquel la soumission s'ajoutera à la signature (choix « Ajout au projet »). */
  ajoutAuProjet?: { id: string; nom: string } | null;
};

/** Travaux sans recette notés sur l'estimation (même réglage que l'écran). */
async function lireSansRecette(id: string): Promise<string[]> {
  const r = await (await reglagesOrg()).lire(`estimation-sans-recette:${id}`);
  if (r === null) return [];
  try { const v = JSON.parse(r); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
}

/** Vérifie les choix venus de l'écran ou du connecteur ; message d'erreur ou null. */
export function erreurChoix(c: ChoixAvantGeneration): string | null {
  if (c.versements && !versementsValides(c.versements)) return "versements invalides : 2 à 4 entiers de 5 à 95, total 100 (ex. [20, 80] ou [30, 30, 40]).";
  if (c.garantie != null && !garantieValide(c.garantie)) return "garantie invalide : { active: true|false, dureeMois: 1 à 240, texte? }.";
  if (c.dateValidite && !dateValiditeValide(c.dateValidite)) return "dateValidite invalide : AAAA-MM-JJ (ex. 2027-04-30).";
  if (c.format != null && c.format !== "detaille" && c.format !== "simple") return "format invalide : « detaille » ou « simple ».";
  const projet = lireChoixProjet({ projetId: c.projetId, nouveauProjet: c.nouveauProjet });
  if (!projet.ok) return projet.erreur;
  return null;
}

type Preparation =
  | { ok: false; error: string }
  | { ok: true; draft: SoumissionDraft; resultat: ResultatEstimation; numerosEnvoyes: number[]; markup: number; type: "EXTERIEUR" | "RENOVATION_INTERIEURE"; leadId: string | null; clientId: string | null; titre: string; version: number };

/**
 * Recalcule l'estimation et produit le brouillon client (sans rien écrire), choix appliqués. `ancien` = brouillon de la
 * génération précédente (régénération) : son contenu du PDF détaillé et ses rôles sont gardés si l'estimation n'en a pas.
 */
async function preparerBrouillon(id: string, gammesEnvoyees: number[] | undefined, choix: ChoixAvantGeneration, ancien: SoumissionDraft | null = null): Promise<Preparation> {
  const erreur = erreurChoix(choix);
  if (erreur) return { ok: false, error: erreur };
  const { db, orgId } = await prismaOrg();
  const e = await db.estimate.findUniqueOrThrow({ where: { id }, include: { options: { orderBy: { numero: "asc" }, include: { lignes: { orderBy: { ordre: "asc" } } } } } });
  // 3 gammes : on envoie les options ordinaires + les gammes cochées (toutes par défaut).
  const avecGamme = e.options.filter((o) => o.groupeGamme);
  const cochees = avecGamme.filter((o) => !gammesEnvoyees || gammesEnvoyees.includes(o.numero));
  if (avecGamme.length && !cochees.length) return { ok: false, error: "Cochez au moins une gamme à envoyer." };
  const groupes = new Set(avecGamme.map((o) => o.groupeGamme));
  for (const g of groupes) if (!cochees.some((o) => o.groupeGamme === g)) return { ok: false, error: "Chaque groupe de gammes doit avoir au moins une gamme envoyée." };
  const plusieursParGroupe = [...groupes].some((g) => cochees.filter((o) => o.groupeGamme === g).length > 1);
  if (plusieursParGroupe && (groupes.size > 1 || e.options.some((o) => !o.groupeGamme))) {
    return { ok: false, error: "Pour proposer plusieurs gammes au choix, la soumission doit contenir seulement ce groupe de gammes. Envoyez une seule gamme, ou mettez les autres travaux dans une autre estimation." };
  }
  const numerosEnvoyes = e.options.filter((o) => !o.groupeGamme || cochees.some((c) => c.id === o.id)).map((o) => o.numero);
  if (e.statut === "VERROUILLE") return { ok: false, error: "Estimation verrouillée (soumission envoyée au client) : créez une nouvelle version pour modifier." };
  // Un lead OU un client fournit le nom et les coordonnées (estimation partie de la fiche d'un client sans lead).
  if (!e.leadId && !e.clientId) return { ok: false, error: "Rattachez d'abord l'estimation à un lead ou à un client (nom et coordonnées du client)." };
  const { recalculerEstimation } = await import("@/lib/estimate/recalcul");
  const calc = await recalculerEstimation(id);
  if (!calc.ok) return { ok: false, error: calc.error };
  const r = calc.resultat;
  const sansRecette = await lireSansRecette(id);
  const bloquants = [...sansRecette.map((t) => `Travail sans recette, pas dans le prix : ${t}`), ...r.options.filter((o) => numerosEnvoyes.includes(o.numero)).flatMap((o) => o.bloquants)];
  if (bloquants.length) return { ok: false, error: `À compléter avant d'envoyer : ${bloquants.slice(0, 3).join(" · ")}` };
  const [assemblages, materiaux, politique, gabarit, reglages] = await Promise.all([
    db.assembly.findMany({ where: { code: { in: e.options.flatMap((o) => o.lignes.map((l) => l.assemblyCode)) } }, orderBy: { version: "desc" } }),
    db.material.findMany({ select: { code: true, nom: true } }),
    db.pricingPolicy.findFirst({ where: { typeSoumission: e.typeSoumission, actif: true }, orderBy: { valideDu: "desc" } }),
    // Gabarit propre à l'organisation (accepté depuis son historique) : textes habituels, validité, garantie.
    db.gabaritSoumissionOrganisation.findFirst({ where: { typeSoumission: e.typeSoumission } }),
    db.organizationSettings.findUnique({ where: { organizationId: orgId }, select: { garantieMoisDefaut: true, garantieTexteDefaut: true } }),
  ]);
  const { habitudesDepuis } = await import("@/lib/soumission-habitudes");
  const { brouillonDepuisEstimation } = await import("@/lib/estimate/soumission-client");
  const parCode: Record<string, { nom: string; description: string | null; defauts: Record<string, number | string | boolean | undefined> }> = {};
  for (const a of assemblages) if (!parCode[a.code]) parCode[a.code] = { nom: a.nom, description: a.description, defauts: Object.fromEntries(((a.parametres as { cle: string; defaut?: number | string | boolean }[]) ?? []).map((p) => [p.cle, p.defaut])) };
  const draft = brouillonDepuisEstimation(r, {
    projet: e.titre, client: { nom: "", adresse: e.adresse, telephone: null, courriel: null }, acomptePct: Number(politique?.acomptePct ?? 20),
    options: e.options.map((o) => ({ numero: o.numero, titre: o.titre, description: o.description, etapesClientPerso: o.etapesClientPerso, lignes: o.lignes.map((l) => ({ assemblyCode: l.assemblyCode, mesures: l.mesures as Record<string, number | string | boolean> })) })),
    assemblages: parCode, nomsMateriaux: Object.fromEntries(materiaux.map((m) => [m.code, m.nom])),
    numerosEnvoyes,
    habitudes: habitudesDepuis(gabarit),
  });
  // Choix faits avant de générer (constructeur ou connecteur) : modalités de paiement, garantie, option recommandée, validité.
  if (choix.versements && versementsValides(choix.versements)) Object.assign(draft, { versements: choix.versements, acomptePct: choix.versements[0] });
  const garantie = garantieChoisie({ garantie: choix.garantie, garantie2ans: choix.garantie2ans, defautMois: reglages?.garantieMoisDefaut, defautTexte: reglages?.garantieTexteDefaut });
  if (garantie) poserGarantie(draft, garantie);
  // Plan 22 : durée DEMANDÉE (écran ou connecteur) = elle pré-remplit toutes les lignes de garantie du contrat ;
  // durée d'habitude ou par défaut = simple repli derrière les valeurs suggérées par type de travaux.
  if (choix.garantie != null || typeof choix.garantie2ans === "boolean") (draft as SoumissionDraft & { garantieExplicite?: boolean }).garantieExplicite = true;
  if (choix.recommandee != null) draft.recommandee = choix.recommandee;
  if (choix.dateValidite) draft.validite = dateLongueIso(choix.dateValidite);
  // Rendus IA choisis dans l'estimateur → page « Votre projet en images » (ordre de la sélection, rendus du dossier seulement).
  // Le « rendu final » de l'estimation passe EN PREMIER (ajouté s'il n'était pas coché), 4 au plus.
  const renduIds = idsAvecFinal(e.renduIds, e.renduFinalId);
  if (renduIds.length) {
    const docs = await db.document.findMany({ where: { ...filtreRendu, id: { in: renduIds } }, select: { id: true, nom: true, cheminFichier: true } });
    const rendus = renduIds.map((rid) => docs.find((d) => d.id === rid)).filter((d): d is NonNullable<typeof d> => !!d).slice(0, MAX_RENDUS_SOUMISSION);
    draft.rendus = rendus.map((d) => ({ cle: d.cheminFichier, legende: legendeRendu(d.nom) }));
  }
  // Planches de matériaux reprises → « Vos choix de matériaux » (noms en mots, jamais de quantité ni de prix).
  if (e.plancheIds.length) {
    const { choixPourSoumission } = await import("@/lib/materiaux/soumission");
    const planches = await db.plancheMateriaux.findMany({ where: { id: { in: e.plancheIds } }, select: { id: true, nom: true, piece: true, style: true, elements: true } });
    const choixM = choixPourSoumission(e.plancheIds.map((pid) => planches.find((p) => p.id === pid)).filter((p): p is NonNullable<typeof p> => !!p));
    if (choixM.length) draft.choixMateriaux = choixM;
  }
  // Plan 25 : contenu du PDF détaillé (estimation, sinon brouillon précédent) et rôles des parties / ajouts. Un rabais
  // « si on fait tout » REMPLACE le forfait calculé par l'estimation (jamais les deux sur une soumission).
  const suite = contenuApresRegeneration(draft, contenuDeLEstimation(e), ancien);
  draft.options = suite.options;
  if (suite.contenu) draft.contenu = suite.contenu; else delete draft.contenu;
  if (suite.contenu?.soumission?.rabaisEnsemble) {
    draft.forfait = null;
    if (draft.structure === "RABAIS") draft.structure = "A_LA_CARTE";
  }
  const erreurC = erreurContenu(draft);
  if (erreurC) return { ok: false, error: erreurC };
  draft.format = formatRetenu({ demande: choix.format, precedent: ancien?.format, type: e.typeSoumission, contenuDetaille: !!suite.contenu, regeneration: !!ancien });
  // G3 : « Votre conception » si un configurateur est lié (au mieux : sans elle, la soumission se génère quand même)
  if (choix.conception === false) draft.sansConception = true;
  else {
    const { conceptionPourSoumission } = await import("@/lib/configurateur-3d/serveur/conception-soumission");
    const conception = await conceptionPourSoumission({ estimateId: id, leadId: e.leadId, clientId: e.clientId }, draft.options.map((o) => ({ numero: o.numero, titre: o.titre }))).catch(() => null);
    if (conception) draft.conception = conception;
  }
  return {
    ok: true, draft, resultat: r, numerosEnvoyes, markup: Number(politique?.markupMainOeuvre ?? 1.3),
    type: e.typeSoumission as "EXTERIEUR" | "RENOVATION_INTERIEURE", leadId: e.leadId, clientId: e.clientId, titre: e.titre, version: e.version,
  };
}

/** Pose la garantie sur le brouillon (et l'ancien booléen, lu par les anciens écrans : vrai seulement pour 2 ans). */
function poserGarantie(draft: SoumissionDraft, g: GarantieSoumission): void {
  draft.garantie = g;
  draft.garantie2ans = g.active && g.dureeMois === 24 && !g.texte;
}

const detailsEstimation = (r: ResultatEstimation, numeros: number[]) =>
  r.options.filter((o) => numeros.includes(o.numero)).map((o) => ({ titre: `Option ${o.numero} — ${o.titre}`, jours: Math.max(0.5, o.planification.jours) }));

const dateDevis = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

export async function genererSoumissionDepuisEstimation(user: AuditUser, id: string, gammesEnvoyees?: number[], choix: ChoixAvantGeneration = {}): Promise<ResultatGenerationEstimation> {
  // L2A-25 : un double clic (ou deux appels MCP) ne crée qu'une soumission.
  return avecVerrouGeneration(cleVerrouGeneration("estimation", id), () => genererSansVerrou(user, id, gammesEnvoyees, choix));
}

async function genererSansVerrou(user: AuditUser, id: string, gammesEnvoyees: number[] | undefined, choix: ChoixAvantGeneration): Promise<ResultatGenerationEstimation> {
  const { db } = await prismaOrg();
  const existante = await db.estimate.findUnique({ where: { id }, select: { quoteId: true } });
  if (existante?.quoteId) {
    const q = await db.quote.findUnique({ where: { id: existante.quoteId }, select: { numero: true, status: true, brouillonAnnuleLe: true } });
    if (q && !q.brouillonAnnuleLe && q.status === "BROUILLON") {
      return { ok: false, error: `La soumission ${q.numero} (brouillon) existe déjà pour cette estimation : régénérez-la (bouton « Regénérer » ou outil regenerer_soumission) pour garder le même numéro et le même lien.` };
    }
  }
  const p = await preparerBrouillon(id, gammesEnvoyees, choix);
  if (!p.ok) return { ok: false, error: p.error };
  // Passe 22 — « Ajout au projet » : projet vérifié (organisation, client, actif) AVANT toute écriture ; sans choix
  // explicite, un avis si le client a déjà un projet actif (rien ne change : nouveau projet à la signature).
  const ajoutProjet = await import("@/lib/soumissions/ajout-projet");
  const choixProjet = lireChoixProjet({ projetId: choix.projetId, nouveauProjet: choix.nouveauProjet });
  const clientDossier = await ajoutProjet.clientDeLEstimation({ clientId: p.clientId, leadId: p.leadId });
  let projetChoisi: { id: string; nom: string } | null = null;
  let avisProjet: string | null = null;
  if (choixProjet.ok && choixProjet.projetId) {
    const v = await ajoutProjet.verifierProjetChoisi(choixProjet.projetId, clientDossier);
    if (!v.ok) {
      if (p.draft.conception) await (await import("@/lib/configurateur-3d/serveur/conception-soumission")).effacerConception(p.draft.conception, null).catch(() => undefined);
      return { ok: false, error: v.error };
    }
    projetChoisi = { id: v.projet.id, nom: v.projet.nom };
  } else if (choixProjet.ok && !choixProjet.nouveauProjet) {
    avisProjet = await ajoutProjet.avisSansChoix(clientDossier).catch(() => null);
  }
  const g = await genererSoumissionPour(user, p.draft, p.leadId, null, p.markup, p.type, p.clientId);
  if (!g.ok || !("quoteId" in g) || !g.quoteId) {
    if (p.draft.conception) await (await import("@/lib/configurateur-3d/serveur/conception-soumission")).effacerConception(p.draft.conception, null).catch(() => undefined);
    return { ok: false, error: ("error" in g && g.error) || "Génération de la soumission impossible." };
  }
  await db.quote.update({ where: { id: g.quoteId }, data: { estimationDetails: detailsEstimation(p.resultat, p.numerosEnvoyes) as never, ...(choix.dateValidite ? { dateValidite: dateDevis(choix.dateValidite) } : {}) } });
  // L'estimation reste MODIFIABLE (CALCULE) : elle se verrouille à l'envoi au client (lib/estimate/verrou.ts).
  await db.estimate.update({ where: { id }, data: { quoteId: g.quoteId, statut: "CALCULE", resultat: p.resultat as never, calculeLe: new Date() } });
  if (projetChoisi) await ajoutProjet.memoriserChoixProjet(g.quoteId, projetChoisi.id);
  await recordAudit({ entityType: "QUOTE", entityId: g.quoteId, action: "CREATE", user, summary: `Soumission ${g.numero} générée depuis l'estimation V2 « ${p.titre} » (v${p.version})${projetChoisi ? ` — ajout au projet « ${projetChoisi.nom} » à la signature` : ""}` });
  revalidatePath(`/estimations/${id}`);
  revalidatePath("/estimations");
  const avertissements = [...(g.avertissements ?? []), ...(avisProjet ? [avisProjet] : [])];
  return { ok: true, id, quoteId: g.quoteId, numero: g.numero, courriel: "courriel" in g ? g.courriel : undefined, avertissements, ajoutAuProjet: projetChoisi };
}

/** Raison qui empêche de régénérer un devis (null = permis) — code PUR, testé. */
export function refusRegeneration(q: { status: string; signedAt: Date | null; brouillonAnnuleLe: Date | null; vues: number }): string | null {
  if (q.brouillonAnnuleLe) return "Ce brouillon a été annulé : générez une nouvelle soumission.";
  if (q.signedAt) return "Soumission déjà signée par le client : créez plutôt une nouvelle soumission (ou un avenant).";
  if (q.status !== "BROUILLON") return "Seule une soumission en BROUILLON se régénère (celle-ci a été envoyée ou réglée) : créez une nouvelle version de l'estimation.";
  if (q.vues > 0) return `Le client a déjà ouvert le lien de cette soumission (${q.vues} fois) : on ne change plus le document sous ses yeux. Créez une nouvelle soumission.`;
  return null;
}

/**
 * RÉGÉNÈRE une soumission BROUILLON jamais ouverte par le client : PDF + DOCX refaits depuis l'estimation (ou, sans
 * estimation, depuis le brouillon IA enregistré) et les champs du devis (date de validité), MÊME numéro SOU et MÊME
 * lien de signature. Les choix non fournis reprennent ceux de la génération précédente. N'envoie rien.
 */
export async function regenererSoumissionBrouillon(user: AuditUser, quoteId: string, choix: ChoixAvantGeneration = {}): Promise<ResultatGenerationEstimation> {
  // L2A-25 : deux régénérations simultanées du même devis s'écraseraient (PDF, documents, conception).
  return avecVerrouGeneration(cleVerrouGeneration("devis", quoteId), () => regenererSansVerrou(user, quoteId, choix));
}

async function regenererSansVerrou(user: AuditUser, quoteId: string, choix: ChoixAvantGeneration): Promise<ResultatGenerationEstimation> {
  const erreur = erreurChoix(choix);
  if (erreur) return { ok: false, error: erreur };
  const { db } = await prismaOrg();
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: { id: true, numero: true, status: true, signedAt: true, brouillonAnnuleLe: true, dateValidite: true, aiDraft: true, leadId: true, clientId: true, typeSoumission: true, _count: { select: { vues: true } } } });
  if (!q) return { ok: false, error: "Soumission introuvable." };
  const refus = refusRegeneration({ ...q, vues: q._count.vues });
  if (refus) return { ok: false, error: refus };

  const ai = (q.aiDraft ?? null) as { draft?: SoumissionDraft; details?: unknown[]; markup?: number } | null;
  const ancien = ai?.draft ?? null;
  const dateValidite = choix.dateValidite ?? (q.dateValidite ? q.dateValidite.toISOString().slice(0, 10) : null);
  const garantieAncienne = ancien ? (garantieValide(ancien.garantie) ?? { active: !!ancien.garantie2ans, dureeMois: 24, texte: null }) : null;
  const fusion: ChoixAvantGeneration = {
    versements: choix.versements ?? ancien?.versements ?? null,
    garantie: choix.garantie ?? (typeof choix.garantie2ans === "boolean" ? { active: choix.garantie2ans, dureeMois: 24, texte: null } : garantieAncienne),
    recommandee: choix.recommandee !== undefined ? choix.recommandee : ancien?.recommandee ?? null,
    dateValidite,
    conception: typeof choix.conception === "boolean" ? choix.conception : ancien?.sansConception ? false : null,
    format: choix.format ?? null,
  };

  const estimation = await db.estimate.findFirst({ where: { quoteId }, select: { id: true } });
  let g;
  let numeros: number[] = [];
  let resultat: ResultatEstimation | null = null;
  let nouvelleConception: SoumissionDraft["conception"] = null;
  if (estimation) {
    // Mêmes options envoyées que la dernière fois (gammes cochées).
    const p = await preparerBrouillon(estimation.id, ancien?.options?.map((o) => o.numero), fusion, ancien);
    if (!p.ok) return { ok: false, error: p.error };
    if (!q.leadId) await fusionnerClient(p.draft, q.clientId);
    g = await regenererSoumissionPour(user, quoteId, p.draft, null, p.markup, p.type);
    numeros = p.numerosEnvoyes;
    resultat = p.resultat;
    nouvelleConception = p.draft.conception ?? null;
  } else {
    if (!ancien?.options?.length) return { ok: false, error: "Cette soumission n'a ni estimation ni brouillon IA : impossible de refaire le PDF (modifiez-la dans l'écran du devis)." };
    const draft = structuredClone(ancien);
    if (fusion.versements && versementsValides(fusion.versements)) Object.assign(draft, { versements: fusion.versements, acomptePct: fusion.versements[0] });
    if (fusion.garantie) poserGarantie(draft, fusion.garantie);
    if (choix.garantie != null || typeof choix.garantie2ans === "boolean") (draft as SoumissionDraft & { garantieExplicite?: boolean }).garantieExplicite = true;
    if (fusion.recommandee != null) draft.recommandee = fusion.recommandee;
    if (dateValidite) draft.validite = dateLongueIso(dateValidite);
    draft.format = formatRetenu({ demande: choix.format, precedent: ancien.format, type: q.typeSoumission ?? "EXTERIEUR", contenuDetaille: !!draft.contenu, regeneration: true });
    // G3 : conception écartée, ou (re)demandée explicitement ; sinon celle de la génération précédente est gardée
    if (fusion.conception === false) { draft.conception = null; draft.sansConception = true; }
    else if (choix.conception === true) {
      delete draft.sansConception;
      const { conceptionPourSoumission } = await import("@/lib/configurateur-3d/serveur/conception-soumission");
      draft.conception = await conceptionPourSoumission({ leadId: q.leadId, clientId: q.clientId }, draft.options.map((o) => ({ numero: o.numero, titre: o.titre }))).catch(() => null);
    }
    nouvelleConception = draft.conception ?? null;
    if (!q.leadId) await fusionnerClient(draft, q.clientId);
    g = await regenererSoumissionPour(user, quoteId, draft, (ai?.details ?? null) as never, ai?.markup, q.typeSoumission ?? "EXTERIEUR");
  }
  if (!g.ok) {
    // les images de conception préparées pour cette tentative ne servent à rien
    if (nouvelleConception) await (await import("@/lib/configurateur-3d/serveur/conception-soumission")).effacerConception(nouvelleConception, ancien?.conception).catch(() => undefined);
    return { ok: false, error: ("error" in g && g.error) || "Régénération impossible." };
  }
  // anciennes copies d'images de conception remplacées (au mieux)
  await (await import("@/lib/configurateur-3d/serveur/conception-soumission")).effacerConception(ancien?.conception, nouvelleConception).catch(() => undefined);
  await db.quote.update({
    where: { id: quoteId },
    data: { ...(resultat ? { estimationDetails: detailsEstimation(resultat, numeros) as never } : {}), ...(dateValidite ? { dateValidite: dateDevis(dateValidite) } : {}) },
  });
  if (estimation && resultat) await db.estimate.update({ where: { id: estimation.id }, data: { resultat: resultat as never, calculeLe: new Date() } });
  // Plan 22 — une seule source de vérité : une garantie demandée ici met à jour les lignes de garantie du contrat.
  const demandee = choix.garantie ?? (typeof choix.garantie2ans === "boolean" ? { active: choix.garantie2ans, dureeMois: 24, texte: null } : null);
  if (demandee) await (await import("@/lib/contrat/service")).appliquerGarantieDeLaSoumission(quoteId, demandee);
  await recordAudit({ entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user, summary: `Soumission ${q.numero} régénérée (brouillon : nouveau PDF, même numéro et même lien)${dateValidite ? `, valide jusqu'au ${dateLongueIso(dateValidite)}` : ""}` });
  revalidatePath(`/devis/${quoteId}`);
  if (estimation) revalidatePath(`/estimations/${estimation.id}`);
  return { ok: true, id: quoteId, quoteId, numero: q.numero, courriel: g.courriel, avertissements: g.avertissements };
}
