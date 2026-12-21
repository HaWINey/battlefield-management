/**
 * Prix manquants de l'estimateur V2 : recherche sur le web par Claude Code sur le poste local (service `prix-web`,
 * service prix-web du poste local, PRIX_WEB_URL + PRIX_WEB_API_KEY). Partie pure et règles : lib/estimate/prix-web.ts.
 *
 * Déroulement : chaque recalcul d'une estimation qui garde des éléments sans prix planifie UN job PRIX_WEB
 * (pas de doublon ; un élément déjà cherché il y a moins de 7 jours n'est pas recherché, sauf demande explicite).
 * Le job envoie la consigne au poste local (réponse immédiate : un numéro), puis repasse toutes les 45 s jusqu'au résultat.
 * Résultat :
 *  - matériau, produit trouvé en magasin → VendorPrice WEB_PUBLIC (rang 4, lien) : sert à TOUTES les soumissions ;
 *  - matériau sans produit → VendorPrice ESTIME_IA (rang 6, 60 jours, jamais retenu s'il existe un vrai prix) ;
 *  - équipement, tarif vu chez un loueur → tarif de location de l'équipement (si aucun tarif n'existait) ;
 *  - sous-traitance / équipement sans tarif → coût de l'option fixé « Estimé par l'IA » (gardé 60 jours en
 *    AppSetting pour les prochaines estimations).
 * Un message résume tout dans le chat de l'estimation. Les prix estimés ne bloquent pas l'envoi (décision de l'admin).
 */
import { getIdentite, ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import type { ScheduledJob } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal, ignorerErreur } from "@/lib/journal";
import { RANG_SOURCE } from "@/lib/estimate/charger";
import { recalculerEstimation } from "@/lib/estimate/recalcul";
import type { AjustementOption, ResultatEstimation } from "@/lib/estimate/types";
import { consignePrixWeb, elementsManquants, formatPrix, lireReponsePrixWeb, MAGASINS, type ElementManquant, type Estimation, type ResultatElement } from "@/lib/estimate/prix-web";

const TYPE_JOB = "PRIX_WEB";
const CLE_ESSAIS = "prixweb:essais";
const CLE_ESTIME = (cle: string) => `prixweb:estime:${cle}`;
const JOUR_MS = 86_400_000;
const DELAI_REESSAI_MS = 7 * JOUR_MS;
const VALIDITE_ESTIME_MS = 60 * JOUR_MS;
const MAX_ELEMENTS = 8;
const ATTENTE_MAX_MS = 30 * 60_000;
const INTERVALLE_MS = 45_000;
/** Un coût estimé plus élevé n'est jamais appliqué tout seul (erreur d'unité probable) : il reste à entrer à la main. */
const COUT_MAX_AUTO = 50_000;

interface Charge {
  estimateId: string;
  force?: boolean;
  tacheId?: string | null;
  elements?: ElementManquant[];
  debut?: string | null;
  relances?: number;
}

interface EstimeGarde extends Estimation { unite: string; le: string }

/**
 * Réservée à l'organisation OPÉRATRICE (audit 2e organisation, E6) : la recherche tourne sur Claude Code du poste local
 * (abonnement de l'opératrice), sans compteur par compagnie. Autre compagnie : refus clair, AUCUN appel au poste.
 */
export const MESSAGE_PRIX_WEB_HORS_FORFAIT = "Recherche de prix sur le web non disponible dans votre forfait.";
const estOperatrice = (orgId: string | null | undefined) => orgId === ORG_OPERATEUR_ID;

function configuration(): { url: string; cle: string } | null {
  const url = process.env.PRIX_WEB_URL?.replace(/\/+$/, "");
  const cle = process.env.PRIX_WEB_API_KEY;
  return url && cle ? { url, cle } : null;
}

async function lireJson<T>(key: string): Promise<T | null> {
  const r = await (await reglagesOrg()).lire(key);
  if (r === null) return null;
  try { return JSON.parse(r) as T; } catch { return null; }
}
async function ecrireJson(key: string, v: unknown) {
  await (await reglagesOrg()).ecrire(key, JSON.stringify(v));
}

async function noterEssais(cles: string[], quand: number) {
  const essais = (await lireJson<Record<string, string>>(CLE_ESSAIS)) ?? {};
  const limite = Date.now() - 30 * JOUR_MS;
  for (const [k, v] of Object.entries(essais)) if (Date.parse(v) < limite) delete essais[k];
  for (const c of cles) essais[c] = new Date(quand).toISOString();
  await ecrireJson(CLE_ESSAIS, essais);
}

async function estimeGarde(cle: string): Promise<EstimeGarde | null> {
  const e = await lireJson<EstimeGarde>(CLE_ESTIME(cle));
  return e && Date.now() - Date.parse(e.le) < VALIDITE_ESTIME_MS ? e : null;
}

const jobEnCours = async (estimateId: string) =>
  (await prismaOrg()).db.scheduledJob.findFirst({ where: { type: TYPE_JOB, status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["estimateId"], equals: estimateId } }, select: { id: true, createdAt: true } });

/** État pour l'écran : une recherche est-elle en cours pour cette estimation ? */
export async function etatRecherchePrix(estimateId: string): Promise<{ active: boolean; enCours: boolean; depuis: string | null }> {
  const j = await jobEnCours(estimateId);
  return { active: !!configuration() && estOperatrice(await getOrgId()), enCours: !!j, depuis: j ? j.createdAt.toISOString() : null };
}

/**
 * Planifie la recherche des prix manquants d'une estimation (au mieux, jamais d'exception).
 * `force` (bouton, chat) : recherche même ce qui a déjà été cherché récemment.
 */
export async function planifierRecherchePrix(estimateId: string, opts: { force?: boolean; resultat?: ResultatEstimation | null } = {}): Promise<{ ok: boolean; message: string }> {
  if (!estOperatrice(await getOrgId())) return { ok: false, message: MESSAGE_PRIX_WEB_HORS_FORFAIT };
  if (!configuration()) return { ok: false, message: "Recherche web non configurée (PRIX_WEB_URL / PRIX_WEB_API_KEY)." };
  if (await jobEnCours(estimateId)) return { ok: true, message: "Une recherche de prix est déjà en cours pour cette estimation." };
  let resultat = opts.resultat;
  if (resultat === undefined) {
    const e = await (await prismaOrg()).db.estimate.findUnique({ where: { id: estimateId }, select: { resultat: true, statut: true } });
    if (!e || e.statut === "VERROUILLE") return { ok: false, message: "Estimation introuvable ou verrouillée." };
    resultat = e.resultat as unknown as ResultatEstimation | null;
  }
  const elements = elementsManquants(resultat);
  if (!elements.length) return { ok: true, message: "Aucun prix manquant." };
  const essais = (await lireJson<Record<string, string>>(CLE_ESSAIS)) ?? {};
  const utiles: ElementManquant[] = [];
  for (const el of elements) {
    if (opts.force || (el.type !== "MATERIAU" && (await estimeGarde(el.cle)))) { utiles.push(el); continue; }
    const deja = essais[el.cle];
    if (!deja || Date.now() - Date.parse(deja) > DELAI_REESSAI_MS) utiles.push(el);
  }
  if (!utiles.length) return { ok: true, message: "Ces prix ont déjà été cherchés cette semaine sans succès : entrez-les à la main ou relancez la recherche." };
  await (await prismaOrg()).db.scheduledJob.create({ data: { organizationId: await getOrgId(), type: TYPE_JOB, runAt: new Date(), status: "PENDING", payload: { estimateId, force: !!opts.force } as Prisma.InputJsonValue } });
  return { ok: true, message: `Recherche lancée pour ${utiles.length} prix manquant(s) (environ 2 à 5 minutes).` };
}

async function reporter(job: ScheduledJob, charge: Charge, delaiMs: number) {
  await (await prismaOrg()).db.scheduledJob.update({ where: { id: job.id }, data: { status: "PENDING", runAt: new Date(Date.now() + delaiMs), payload: charge as unknown as Prisma.InputJsonValue } });
  return "reporte";
}

async function appelPosteLocal(chemin: string, init?: RequestInit): Promise<{ status: number; corps: Record<string, unknown> }> {
  const c = configuration();
  if (!c) throw new Error("PRIX_WEB_URL / PRIX_WEB_API_KEY manquants");
  const r = await fetch(`${c.url}${chemin}`, { ...init, headers: { Authorization: `Bearer ${c.cle}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(15_000) });
  const corps = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: r.status, corps };
}

/** Message dans le chat de l'estimation (même stockage que lib/estimate/chat.ts). */
async function direDansLeChat(estimateId: string, texte: string, actions: string[]) {
  const { lireChat } = await import("@/lib/estimate/chat");
  const messages = await lireChat(estimateId);
  messages.push({ role: "assistant", texte, actions, le: new Date().toISOString() });
  await ecrireJson(`estimation-chat:${estimateId}`, messages.slice(-60));
}

/** Coût d'option fixé par l'IA, sans jamais écraser un coût entré par l'admin. */
async function fixerCoutOption(optionId: string, type: "SOUS_TRAITANCE" | "EQUIPEMENT", ref: string, cout: number, motif: string): Promise<boolean> {
  const o = await (await prismaOrg()).db.estimateOption.findUnique({ where: { id: optionId }, select: { ajustements: true } });
  if (!o) return false;
  const tous = (o.ajustements as AjustementOption[] | null) ?? [];
  if (tous.some((a) => a.type === type && a.ref === ref && (a.champ ?? "cout") === "cout")) return false;
  const nouveau: AjustementOption = { type, ref, champ: "cout", valeur: Math.round(cout * 100) / 100, motif: motif.slice(0, 300), par: "Claude (recherche web)", le: new Date().toISOString() };
  await (await prismaOrg()).db.estimateOption.update({ where: { id: optionId }, data: { ajustements: [...tous, nouveau] as never } });
  return true;
}

async function vendorDuMagasin(nom: string): Promise<string | null> {
  const { db, orgId } = await prismaOrg();
  const exact = await db.vendor.findFirst({ where: { nom: { equals: nom, mode: "insensitive" }, actif: true }, select: { id: true } });
  if (exact) return exact.id;
  const site = MAGASINS.find((m) => m.nom === nom)?.domaines[0];
  const v = await db.vendor.create({ data: { organizationId: orgId, nom, source: "CATALOGUE", typeFournisseur: "QUINCAILLERIE", siteWeb: site ? `https://www.${site}` : null, notes: "Créé par la recherche de prix sur le web (estimateur)." } });
  return v.id;
}

const aujourdhui = () => new Date(new Date().toISOString().slice(0, 10));
const fourchette = (e: Estimation, unite: string) => `${formatPrix(e.bas)} à ${formatPrix(e.haut)} / ${unite}`;

/** Applique les résultats ; retourne les lignes du résumé. */
async function appliquer(estimateId: string, resultats: ResultatElement[], garde: Map<string, EstimeGarde>): Promise<{ actions: string[]; rien: string[] }> {
  const actions: string[] = [];
  const rien: string[] = [];
  // Job sans session : organisation active (Exemple). T7.10 : l'organisation viendra du job.
  const { db, orgId } = await prismaOrg();
  const e = await (await prismaOrg()).db.estimate.findUniqueOrThrow({ where: { id: estimateId }, include: { options: { select: { id: true, numero: true } } } });
  const resultat = e.resultat as unknown as ResultatEstimation | null;
  const idOption = new Map(e.options.map((o) => [o.numero, o.id]));

  const coutParOption = async (el: ElementManquant, unitaire: number, motif: string) => {
    let n = 0;
    for (const o of resultat?.options ?? []) {
      const id = idOption.get(o.numero);
      if (!id) continue;
      if (el.type === "SOUS_TRAITANCE") {
        const s = o.sousTraitance.find((x) => x.cle === el.ref && x.prix === null && !x.ajuste);
        if (s && s.quantite * unitaire > COUT_MAX_AUTO) { journal.warn("[prix-web] coût estimé trop élevé, non appliqué", { ref: el.ref, cout: s.quantite * unitaire }); continue; }
        if (s && (await fixerCoutOption(id, "SOUS_TRAITANCE", el.ref, s.quantite * unitaire, motif))) n++;
      } else {
        const q = o.equipement.find((x) => x.equipmentTypeId === el.ref && x.tarifRetenu === "aucun tarif" && !x.ajuste);
        if (q && Math.max(1, Math.ceil(q.jours)) * unitaire > COUT_MAX_AUTO) continue;
        if (q && (await fixerCoutOption(id, "EQUIPEMENT", el.ref, Math.max(1, Math.ceil(q.jours)) * unitaire, motif))) n++;
      }
    }
    return n;
  };

  for (const [cle, g] of garde) {
    const el = elementsManquants(resultat).find((x) => x.cle === cle);
    if (!el) continue;
    const n = await coutParOption(el, g.retenu, `Estimé par l'IA (recherche web du ${g.le.slice(0, 10)}) : ${fourchette(g, g.unite)}, retenu ${formatPrix(g.retenu)}. ${g.raison}`);
    if (n) actions.push(`${el.nom} : ${formatPrix(g.retenu)} / ${g.unite} (estimé par l'IA, recherche du ${g.le.slice(0, 10)})`);
  }

  for (const r of resultats) {
    const el = r.element;
    if (el.type === "MATERIAU") {
      const mat = await db.material.findUnique({ where: { organizationId_code: { organizationId: orgId, code: el.ref } }, select: { id: true } });
      if (!mat) continue;
      if (r.trouves.length) {
        for (const t of r.trouves) {
          const vendorId = await vendorDuMagasin(t.magasin);
          await db.vendorPrice.create({ data: {
            organizationId: orgId, materialId: mat.id, vendorId, prixUnitaire: t.prixParUnite, source: "WEB_PUBLIC", rangSource: RANG_SOURCE.WEB_PUBLIC, valideDu: aujourdhui(), url: t.url,
            note: `Trouvé sur le web par Claude (poste local) : ${t.produit} — ${formatPrix(t.prixVente)}${t.uniteVente ? ` / ${t.uniteVente}` : ""} ÷ ${t.facteur}`.slice(0, 300),
          } });
        }
        const m = [...r.trouves].sort((a, b) => a.prixParUnite - b.prixParUnite)[0];
        actions.push(`${el.nom} : ${formatPrix(m.prixParUnite)} / ${el.unite} chez ${m.magasin} (${m.produit})${r.trouves.length > 1 ? ` + ${r.trouves.length - 1} autre(s) prix gardé(s)` : ""}`);
      } else if (r.estimation) {
        const s = r.estimation;
        await db.vendorPrice.create({ data: {
          organizationId: orgId, materialId: mat.id, vendorId: null, prixUnitaire: s.retenu, source: "ESTIME_IA", rangSource: RANG_SOURCE.ESTIME_IA, valideDu: aujourdhui(), valideAu: new Date(Date.now() + VALIDITE_ESTIME_MS),
          url: s.sources[0] ?? null, note: `Estimé par l'IA (aucun produit trouvé) : ${fourchette(s, el.unite)}. ${s.raison}`.slice(0, 300),
        } });
        actions.push(`${el.nom} : ${formatPrix(s.retenu)} / ${el.unite} (estimé par l'IA, ${fourchette(s, el.unite)})`);
      } else rien.push(el.nom);
      continue;
    }
    if (el.type === "EQUIPEMENT" && r.location) {
      const l = r.location;
      const eq = await db.equipmentType.findUnique({ where: { organizationId_code: { organizationId: orgId, code: el.ref } } });
      if (eq && eq.locationJour === null && eq.locationSemaine === null && eq.locationMois === null) {
        await db.equipmentType.update({ where: { organizationId_code: { organizationId: orgId, code: el.ref } }, data: { locationJour: l.jour, locationSemaine: l.semaine, locationMois: l.mois } });
        journal.info("[prix-web] tarif de location enregistré", { equipement: el.ref, loueur: l.loueur, url: l.url });
        actions.push(`${el.nom} : location ${[l.jour && `${formatPrix(l.jour)}/jour`, l.semaine && `${formatPrix(l.semaine)}/semaine`, l.mois && `${formatPrix(l.mois)}/mois`].filter(Boolean).join(", ")} chez ${l.loueur} (${l.url})`);
        continue;
      }
    }
    if (r.estimation) {
      const g: EstimeGarde = { ...r.estimation, unite: el.unite, le: new Date().toISOString() };
      await ecrireJson(CLE_ESTIME(el.cle), g);
      const n = await coutParOption(el, g.retenu, `Estimé par l'IA (recherche web) : ${fourchette(g, el.unite)}, retenu ${formatPrix(g.retenu)}. ${g.raison}${g.sources[0] ? ` Source : ${g.sources[0]}` : ""}`);
      if (n) actions.push(`${el.nom} : ${formatPrix(g.retenu)} / ${el.unite} (estimé par l'IA, ${fourchette(g, el.unite)})`);
      else rien.push(`${el.nom} (estimation de ${formatPrix(g.retenu)} / ${el.unite} non appliquée : coût total trop élevé, à vérifier)`);
    } else rien.push(el.nom);
  }
  return { actions, rien };
}

async function terminer(job: ScheduledJob, charge: Charge, resultats: ResultatElement[], garde: Map<string, EstimeGarde>) {
  const { actions, rien } = await appliquer(charge.estimateId, resultats, garde);
  const rejets = resultats.flatMap((r) => r.rejets.map((x) => `${r.element.nom} — ${x}`));
  if (actions.length) await recalculerEstimation(charge.estimateId);
  const texte = [
    actions.length ? `J'ai cherché les prix manquants sur le web : ${actions.length} prix ajouté(s). Les prix « estimé par l'IA » sont marqués comme tels dans l'estimation.` : "J'ai cherché les prix manquants sur le web, sans rien trouver d'utilisable.",
    rien.length ? `Rien trouvé pour : ${rien.join(", ")} (à entrer à la main).` : "",
    rejets.length ? `Écarté par les vérifications : ${rejets.slice(0, 4).join(" ; ")}.` : "",
  ].filter(Boolean).join("\n");
  await direDansLeChat(charge.estimateId, texte, actions).catch(ignorerErreur("prix-web.chat"));
  journal.info("[prix-web] terminé", { estimateId: charge.estimateId, job: job.id, ajoutes: actions.length, rien: rien.length, rejets: rejets.length });
}

/**
 * Sous-traitance : l'unité et le nom viennent de la RECETTE (paramètre de la quantité). Sans unité sûre, Claude
 * pourrait donner un prix « par comptoir » multiplié ensuite par 42 pi² : on lui dit alors que c'est un forfait.
 */
async function preciserSousTraitance(elements: ElementManquant[]): Promise<ElementManquant[]> {
  const { db } = await prismaOrg();
  return Promise.all(elements.map(async (el) => {
    if (el.type !== "SOUS_TRAITANCE") return el;
    const l = await db.assemblyLine.findFirst({ where: { type: "SOUS_TRAITANCE", ref: el.ref }, orderBy: { assembly: { version: "desc" } }, select: { quantiteFormule: true, libelle: true, assembly: { select: { nom: true, parametres: true } } } });
    if (!l) return { ...el, unite: "forfait", quantite: 1 };
    const params = (l.assembly.parametres as { cle: string; unite?: string; libelle?: string }[] | null) ?? [];
    const p = params.find((x) => x.cle === l.quantiteFormule.trim());
    const nom = `${l.libelle || l.assembly.nom} (${el.ref})`;
    if (p?.unite) return { ...el, nom, unite: p.unite };
    // Quantité calculée par une formule : prix total pour la quantité du chantier.
    return { ...el, nom, unite: `${el.quantite} ${p?.libelle ?? "unité(s)"} — donner le prix PAR unité` };
  }));
}

/** Handler du job PRIX_WEB (lib/jobs/executer.ts). */
export async function traiterRecherchePrix(job: ScheduledJob): Promise<string | void> {
  const charge = job.payload as unknown as Charge;
  if (!estOperatrice(job.organizationId ?? (await getOrgId()))) {
    journal.warn("[prix-web] refusé : organisation autre que l'opératrice", { organizationId: job.organizationId });
    await direDansLeChat(charge.estimateId, MESSAGE_PRIX_WEB_HORS_FORFAIT, []).catch(ignorerErreur("prix-web.chat"));
    return;
  }
  const e = await (await prismaOrg()).db.estimate.findUnique({ where: { id: charge.estimateId }, select: { statut: true } });
  if (!e || e.statut === "VERROUILLE") return;

  if (!charge.tacheId) {
    const calc = await recalculerEstimation(charge.estimateId);
    if (!calc.ok) throw new Error(calc.error);
    const elements = elementsManquants(calc.resultat);
    if (!elements.length) return;
    const garde = new Map<string, EstimeGarde>();
    const essais = (await lireJson<Record<string, string>>(CLE_ESSAIS)) ?? {};
    const aChercher: ElementManquant[] = [];
    for (const el of elements) {
      const g = el.type !== "MATERIAU" && !charge.force ? await estimeGarde(el.cle) : null;
      if (g) { garde.set(el.cle, g); continue; }
      const deja = essais[el.cle];
      if (charge.force || !deja || Date.now() - Date.parse(deja) > DELAI_REESSAI_MS) aChercher.push(el);
    }
    if (!aChercher.length) {
      if (garde.size) await terminer(job, charge, [], garde);
      return;
    }
    if (garde.size) await terminer(job, charge, [], garde);
    const lot = await preciserSousTraitance(aChercher.slice(0, MAX_ELEMENTS));
    const r = await appelPosteLocal("/recherches", { method: "POST", body: JSON.stringify({ consigne: consignePrixWeb(await getIdentite(), lot, new Date().toISOString().slice(0, 10)) }) });
    if (r.status !== 202 || typeof r.corps.id !== "string") throw new Error(`poste local prix-web : ${r.status} ${JSON.stringify(r.corps).slice(0, 200)}`);
    await noterEssais(lot.map((x) => x.cle), Date.now());
    journal.info("[prix-web] recherche envoyée", { estimateId: charge.estimateId, elements: lot.map((x) => x.cle) });
    return reporter(job, { ...charge, tacheId: r.corps.id, elements: lot, debut: new Date().toISOString() }, 60_000);
  }

  const elements = charge.elements ?? [];
  const r = await appelPosteLocal(`/recherches/${encodeURIComponent(charge.tacheId)}`);
  if (r.status === 404) {
    // Service redémarré : la recherche est perdue → on la relance une fois.
    if ((charge.relances ?? 0) >= 1) throw new Error("poste local prix-web : recherche perdue deux fois");
    return reporter(job, { ...charge, tacheId: null, force: true, relances: (charge.relances ?? 0) + 1 }, 5_000);
  }
  if (r.status !== 200) throw new Error(`poste local prix-web : ${r.status}`);
  const statut = String(r.corps.statut ?? "");
  if (statut === "EN_ATTENTE" || statut === "EN_COURS") {
    if (Date.now() - Date.parse(charge.debut ?? new Date().toISOString()) > ATTENTE_MAX_MS) {
      await direDansLeChat(charge.estimateId, "La recherche de prix sur le web a pris trop de temps ; je l'ai abandonnée. Relancez-la avec le bouton « Chercher les prix manquants ».", []).catch(ignorerErreur("prix-web.chat"));
      return;
    }
    return reporter(job, charge, INTERVALLE_MS);
  }
  if (statut === "ERREUR") {
    // Réessai permis dès demain (pas une semaine) : l'échec vient souvent de la limite d'utilisation.
    await noterEssais(elements.map((x) => x.cle), Date.now() - DELAI_REESSAI_MS + JOUR_MS);
    journal.warn("[prix-web] erreur du poste local", { estimateId: charge.estimateId, erreur: String(r.corps.erreur ?? "").slice(0, 300) });
    await direDansLeChat(charge.estimateId, "La recherche de prix sur le web a échoué (Claude sur le poste local). Je réessaierai au prochain calcul demain, ou relancez-la avec le bouton.", []).catch(ignorerErreur("prix-web.chat"));
    return;
  }
  const lu = lireReponsePrixWeb(String(r.corps.texte ?? ""), elements);
  if (!lu.ok) {
    journal.warn("[prix-web] réponse illisible", { estimateId: charge.estimateId, erreur: lu.erreur });
    await direDansLeChat(charge.estimateId, `La recherche de prix sur le web a rendu une réponse illisible (${lu.erreur}). Relancez-la avec le bouton.`, []).catch(ignorerErreur("prix-web.chat"));
    return;
  }
  await terminer(job, charge, lu.resultats, new Map());
}
