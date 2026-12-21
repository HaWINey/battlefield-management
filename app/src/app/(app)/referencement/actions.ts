"use server";
import { action } from "@/server/action";
import { ignorerErreur } from "@/lib/journal";

import { z } from "zod";
import { courrielFacultatif } from "@/lib/validation-champs";
import { revalidatePath } from "next/cache";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { reglagesOrg } from "@/lib/reglages";
import { requireRole } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { importerCourtiersDepuisSites } from "@/lib/scrapers/courtiers";
import { rechercherPlaces } from "@/lib/scrapers/google-places";
import { toE164 } from "@/lib/scrapers/normalize";
import { reserverAppelPlaces } from "@/lib/places-quota";
import { planifierRechercheCourriels } from "@/lib/actions/partenaires-web";
import {
  adressePostaleManquante,
  annulerSuivisPartenaire,
  planifierSuivisPartenaire,
  suiviEnCours,
} from "@/lib/actions/partenaire-followup";
import { envoyerEntente } from "@/lib/partenaires/entente";
import { MESSAGE_PAUSE, VALEUR_ACTIVE, VALEUR_PAUSE, cleProspection, etatProspection, prospectionEnPause, type DomaineProspection } from "@/lib/prospection/pause";

interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

const STATUTS = ["NOUVEAU", "CONTACTE", "INTERESSE", "ACTIF", "INACTIF"] as const;
type Statut = (typeof STATUTS)[number];

const schema = z.object({
  nom: z.string().trim().min(1, "Le nom est requis"),
  agence: z.string().trim().optional(),
  type: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  email: courrielFacultatif("Courriel invalide"),
  ville: z.string().trim().optional(),
  statut: z.enum(STATUTS),
  commission: z.string().trim().optional(),
  nbReferences: z.coerce.number().int().min(0).optional(),
  notes: z.string().trim().optional(),
  rappelContactAt: z.string().trim().optional(),
});

function n(v: string | undefined): string | null {
  return v && v.length > 0 ? v : null;
}

function parse(formData: FormData) {
  return schema.safeParse({
    nom: formData.get("nom"),
    agence: formData.get("agence") ?? "",
    type: formData.get("type") ?? "",
    phone: formData.get("phone") ?? "",
    email: formData.get("email") ?? "",
    ville: formData.get("ville") ?? "",
    statut: formData.get("statut") ?? "NOUVEAU",
    commission: formData.get("commission") ?? "",
    nbReferences: formData.get("nbReferences") ?? 0,
    notes: formData.get("notes") ?? "",
    rappelContactAt: formData.get("rappelContactAt") ?? "",
  });
}

function payload(d: z.infer<typeof schema>) {
  return {
    nom: d.nom,
    agence: n(d.agence),
    type: d.type?.trim() || "Courtier immobilier",
    phone: n(d.phone),
    email: n(d.email),
    ville: n(d.ville),
    statut: d.statut,
    commission: n(d.commission),
    nbReferences: d.nbReferences ?? 0,
    notes: n(d.notes),
    rappelContactAt: d.rappelContactAt ? new Date(`${d.rappelContactAt}T09:00:00`) : null,
  };
}

export const createReferrer = action({ nom: "referencement.createReferrer", roles: ["ADMIN", "OFFICE"] }, () => async (user, formData: FormData): Promise<ActionResult> => {
  const parsed = parse(formData);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const r = await (await prismaOrg()).db.referrer.create({ data: { organizationId: await getOrgId(), ...payload(parsed.data) } });
  await recordAudit({ entityType: "REFERENCEMENT", entityId: r.id, action: "CREATE", user, summary: `Référenceur « ${r.nom} » (${r.type}) ajouté` });
  revalidatePath("/referencement");
  return { ok: true, id: r.id };
});

export const updateReferrer = action({ nom: "referencement.updateReferrer", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, formData: FormData): Promise<ActionResult> => {
  const parsed = parse(formData);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Données invalides" };
  const r = await (await prismaOrg()).db.referrer.update({ where: { id }, data: payload(parsed.data) });
  if (r.statut === "INTERESSE" || r.statut === "ACTIF" || r.statut === "INACTIF") await annulerSuivisPartenaire(id);
  await recordAudit({ entityType: "REFERENCEMENT", entityId: id, action: "UPDATE", user, summary: `Référenceur « ${r.nom} » mis à jour` });
  revalidatePath("/referencement");
  return { ok: true, id };
});

export const deleteReferrer = action({ nom: "referencement.deleteReferrer", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ActionResult> => {
  const before = await (await prismaOrg()).db.referrer.findUnique({ where: { id } });
  await annulerSuivisPartenaire(id);
  await (await prismaOrg()).db.scheduledJob.updateMany({ where: { type: { in: ["REPONSE_PARTENAIRE", "APRES_APPEL_PARTENAIRE"] }, status: "PENDING", payload: { path: ["referrerId"], equals: id } }, data: { status: "CANCELLED" } });
  await (await reglagesOrg()).supprimer(`partenaire-ia-off:${id}`);
  await (await prismaOrg()).db.referrer.delete({ where: { id } });
  await recordAudit({ entityType: "REFERENCEMENT", entityId: id, action: "DELETE", user, summary: `Référenceur « ${before?.nom ?? id} » supprimé` });
  revalidatePath("/referencement");
  revalidatePath("/ventes");
  return { ok: true };
});

/** « Contact fait » : horodate le dernier contact et repousse (ou efface) la relance. */
export const marquerContactFait = action({ nom: "referencement.marquerContactFait", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string, prochaineRelanceJours?: number): Promise<ActionResult> => {
  const rappel = prochaineRelanceJours ? new Date(Date.now() + prochaineRelanceJours * 86_400_000) : null;
  if (rappel) rappel.setHours(9, 0, 0, 0);
  await (await prismaOrg()).db.referrer.update({ where: { id }, data: { dernierContactAt: new Date(), rappelContactAt: rappel } });
  revalidatePath("/referencement");
  return { ok: true, id };
});

/** Changement de statut rapide depuis la table. */
export const setReferrerStatut = action({ nom: "referencement.setReferrerStatut", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string, statut: Statut): Promise<ActionResult> => {
  if (!STATUTS.includes(statut)) return { ok: false, error: "Statut invalide" };
  await (await prismaOrg()).db.referrer.update({ where: { id }, data: { statut } });
  // Un partenaire passé Intéressé / Actif / Inactif à la main ne reçoit plus de relances.
  if (statut === "INTERESSE" || statut === "ACTIF" || statut === "INACTIF") await annulerSuivisPartenaire(id);
  revalidatePath("/referencement");
  return { ok: true, id };
});

/**
 * Importe des courtiers depuis des URLs de sites de courtage/courtiers (une par
 * ligne). Respecte robots.txt, borne le temps, extrait les courriels (+ tél/
 * réseaux) et crée un Referrer par courriel unique. Dédoublonné par courriel.
 */
export const importerCourtiers = action({ nom: "referencement.importerCourtiers", roles: ["ADMIN", "OFFICE"] }, () => async (user, urlsTexte: string, type: string = "Courtier immobilier"): Promise<{ ok: boolean; error?: string; crees?: number; existants?: number; pages?: number }> => {
  // L2A-41 : nouveaux contacts partenaires en pause (décision de l'admin du 2026-11-20).
  if (await prospectionEnPause("partenaires")) return { ok: false, error: MESSAGE_PAUSE.partenaires };
  const typeFinal = type.trim() || "Courtier immobilier";
  const urls = urlsTexte
    .split(/[\s,]+/)
    .map((u) => u.trim())
    .filter(Boolean)
    .slice(0, 15); // borne : import raisonnable par passage
  if (urls.length === 0) return { ok: false, error: "Collez au moins une adresse de site." };

  let crees = 0;
  let existants = 0;
  const trouves = await importerCourtiersDepuisSites(urls);
  for (const c of trouves) {
    const existant = await (await prismaOrg()).db.referrer.findFirst({ where: { email: { equals: c.email, mode: "insensitive" } } });
    if (existant) { existants++; continue; }
    await (await prismaOrg()).db.referrer.create({
      data: {
        organizationId: await getOrgId(),
        nom: c.nom || c.email.split("@")[0],
        agence: c.agence ?? null,
        type: typeFinal,
        phone: toE164(c.phone) ?? c.phone ?? null,
        email: c.email,
        ville: c.ville ?? null,
        statut: "NOUVEAU",
        notes: `Importé du site ${c.sourceUrl}`,
      },
    });
    crees++;
  }
  await recordAudit({ entityType: "REFERENCEMENT", entityId: user.id, action: "CREATE", user, summary: `${crees} ${typeFinal}(s) importé(s) depuis ${urls.length} site(s)` });
  revalidatePath("/referencement");
  return { ok: true, crees, existants, pages: urls.length };
});

/**
 * Démarre le suivi automatique (4 courriels) pour les partenaires choisis.
 * Admissibles : courriel au dossier, non désabonné, statut Nouveau ou Contacté,
 * aucun suivi déjà en cours. Les premiers courriels sont étalés (3 min d'écart).
 */
export const demarrerSuiviPartenaires = action({ nom: "referencement.demarrerSuiviPartenaires", roles: ["ADMIN", "OFFICE"] }, () => async (user, ids: string[]): Promise<{ ok: boolean; error?: string; demarres?: number; ignores?: number }> => {
  // L2A-41 : démarrer le suivi = premier contact d'un partenaire → refusé en pause.
  if (await prospectionEnPause("partenaires")) return { ok: false, error: MESSAGE_PAUSE.partenaires };
  if (adressePostaleManquante()) {
    return {
      ok: false,
      error: "Adresse postale de Exemple manquante (ADRESSE_POSTALE_OPERATRICE) : la loi anti-pourriel l'exige dans chaque courriel.",
    };
  }
  const uniques = Array.from(new Set(ids)).slice(0, 200);
  const rows = await (await prismaOrg()).db.referrer.findMany({ where: { id: { in: uniques } } });
  let demarres = 0;
  let ignores = 0;
  for (const r of rows) {
    const admissible =
      !!(r.email || r.phone) && !r.emailOptOut && !r.derniereReponseAt && (r.statut === "NOUVEAU" || r.statut === "CONTACTE") && !(await suiviEnCours(r.id));
    if (!admissible) { ignores++; continue; }
    await planifierSuivisPartenaire(r.id, demarres);
    demarres++;
  }
  ignores += uniques.length - rows.length;
  if (demarres > 0) {
    await recordAudit({ entityType: "REFERENCEMENT", entityId: user.id, action: "UPDATE", user, summary: `Suivi automatique démarré pour ${demarres} partenaire(s)` });
  }
  revalidatePath("/referencement");
  return { ok: true, demarres, ignores };
});

/**
 * « Arrêter les suivis » : annule les relances automatiques (courriels + textos) et la réponse
 * IA en attente ; `ia` = coupe aussi l'IA pour ce partenaire (ses réponses arrivent alors à l'admin
 * par texto + tâche, comme quand PARTENAIRE_IA=false). Réversible : reprendreIaPartenaire.
 */
export const arreterSuiviPartenaire = action({ nom: "referencement.arreterSuiviPartenaire", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, opts: { ia?: boolean } = {}): Promise<ActionResult> => {
  const n = await annulerSuivisPartenaire(id);
  const ia = await (await prismaOrg()).db.scheduledJob.updateMany({
    where: { type: { in: ["REPONSE_PARTENAIRE", "APRES_APPEL_PARTENAIRE"] }, status: "PENDING", payload: { path: ["referrerId"], equals: id } },
    data: { status: "CANCELLED" },
  });
  if (opts.ia) {
    const { cleIaCoupee } = await import("@/lib/partenaires/agent");
    await (await reglagesOrg()).ecrire(cleIaCoupee(id), new Date().toISOString());
  }
  if (n > 0 || ia.count > 0 || opts.ia) {
    await recordAudit({ entityType: "REFERENCEMENT", entityId: id, action: "UPDATE", user, summary: `Suivis arrêtés à la main (${n} relance(s) annulée(s)${opts.ia ? ", IA coupée pour ce partenaire" : ""})` });
  }
  revalidatePath("/referencement");
  revalidatePath("/ventes");
  return { ok: true, id };
});

/** Rallume l'IA pour ce partenaire (les relances automatiques se redémarrent avec « Suivi automatique »). */
export const reprendreIaPartenaire = action({ nom: "referencement.reprendreIaPartenaire", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string): Promise<ActionResult> => {
  const { cleIaCoupee } = await import("@/lib/partenaires/agent");
  await (await reglagesOrg()).supprimer(cleIaCoupee(id));
  await recordAudit({ entityType: "REFERENCEMENT", entityId: id, action: "UPDATE", user, summary: "IA rallumée pour ce partenaire" });
  revalidatePath("/referencement");
  revalidatePath("/ventes");
  return { ok: true, id };
});

/** État affiché dans la fenêtre Échanges. */
export async function etatSuivisPartenaire(id: string): Promise<{ relances: number; iaCoupee: boolean }> {
  await requireRole("ADMIN", "OFFICE");
  const { iaCoupeePour } = await import("@/lib/partenaires/agent");
  const relances = await (await prismaOrg()).db.scheduledJob.count({ where: { type: "SUIVI_PARTENAIRE", status: "PENDING", payload: { path: ["referrerId"], equals: id } } });
  return { relances, iaCoupee: await iaCoupeePour(id) };
}

/** Lot : arrêter les suivis (et l'IA) de plusieurs partenaires. */
export const arreterSuivisPartenaires = action({ nom: "referencement.arreterSuivisPartenaires", roles: ["ADMIN", "OFFICE"] }, () => async (_user, ids: string[]): Promise<ActionResult & { n?: number }> => {
  let n = 0;
  for (const id of Array.from(new Set(ids)).slice(0, 500)) {
    await arreterSuiviPartenaire(id, { ia: true });
    n++;
  }
  return { ok: true, n };
});

/**
 * Recherche de partenaires par Google Places (API officielle, payante, plafond
 * mensuel compté avant chaque appel). Crée des fiches Nouveau, dédoublonnées par
 * identifiant Google, téléphone puis nom + ville ; le courriel est cherché
 * ensuite sur leur site par le worker (job ENRICH_PARTENAIRES).
 */
export const chercherPartenairesGoogle = action({ nom: "referencement.chercherPartenairesGoogle", roles: ["ADMIN", "OFFICE"] }, () => async (user, input: {
  type: string;
  requete: string;
  pages: number;
}): Promise<{
  ok: boolean;
  error?: string;
  trouves?: number;
  crees?: number;
  existants?: number;
  avecSite?: number;
  appels?: number;
  arretQuota?: boolean;
}> => {
  if (await prospectionEnPause("partenaires")) return { ok: false, error: MESSAGE_PAUSE.partenaires };
  const cle = process.env.GOOGLE_PLACES_API_KEY?.trim();
  if (!cle) return { ok: false, error: "Clé Google Places absente (GOOGLE_PLACES_API_KEY)." };
  const requete = input.requete.trim().slice(0, 200);
  const type = input.type.trim().slice(0, 80) || "Designer intérieur";
  if (requete.length < 3) return { ok: false, error: "Décrivez la recherche (ex. : designer d'intérieur Lévis)." };

  let resultat;
  try {
    resultat = await rechercherPlaces({
      requete,
      cle,
      pagesMax: Math.min(3, Math.max(1, Math.floor(input.pages) || 1)),
      avantAppel: () => reserverAppelPlaces(user, requete),
    });
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  if (resultat.appels === 0 && resultat.arretQuota) {
    return { ok: false, error: "Plafond mensuel de recherches Google atteint. Il repart le 1er du mois." };
  }

  let crees = 0;
  let existants = 0;
  let avecSite = 0;
  for (const p of resultat.places) {
    const tel = toE164(p.telephone);
    const existant = await (await prismaOrg()).db.referrer.findFirst({
      where: {
        OR: [
          { googlePlaceId: p.placeId },
          ...(p.telephone ? [{ phone: p.telephone }, ...(tel ? [{ phone: tel }] : [])] : []),
          { nom: { equals: p.nom, mode: "insensitive" as const }, ville: p.ville ? { equals: p.ville, mode: "insensitive" as const } : null },
        ],
      },
      select: { id: true },
    });
    if (existant) { existants++; continue; }
    await (await prismaOrg()).db.referrer.create({
      data: {
        organizationId: await getOrgId(),
        nom: p.nom,
        type,
        phone: p.telephone,
        ville: p.ville,
        website: p.site,
        googlePlaceId: p.placeId,
        statut: "NOUVEAU",
        notes: `Trouvé par Google (« ${requete} »)${p.adresse ? ` — ${p.adresse}` : ""}`,
      },
    });
    crees++;
    if (p.site) avecSite++;
  }
  if (avecSite > 0) await planifierRechercheCourriels();
  await recordAudit({
    entityType: "REFERENCEMENT",
    entityId: user.id,
    action: "CREATE",
    user,
    summary: `Recherche Google « ${requete} » : ${crees} partenaire(s) ajouté(s), ${existants} déjà présent(s) (${resultat.appels} appel(s))`,
  });
  revalidatePath("/referencement");
  return { ok: true, trouves: resultat.places.length, crees, existants, avecSite, appels: resultat.appels, arretQuota: resultat.arretQuota };
});

export interface MessagePartenaire {
  id: string;
  /** « gmail:<id> » pour un courriel reçu/lu dans Gmail ; null sinon. */
  providerId: string | null;
  canal: string;
  sens: string;
  sujet: string | null;
  corps: string;
  createdAt: string;
}

/** Historique des échanges (suivi automatique + réponses) d'un partenaire. */
export async function messagesPartenaire(id: string): Promise<MessagePartenaire[]> {
  await requireRole("ADMIN", "OFFICE");
  const rows = await (await prismaOrg()).db.referrerMessage.findMany({ where: { referrerId: id }, orderBy: { createdAt: "asc" }, take: 200 });
  return rows.map((m) => ({ id: m.id, canal: m.canal, sens: m.sens, sujet: m.sujet, corps: m.corps, providerId: m.providerId, createdAt: m.createdAt.toISOString() }));
}

/** « Envoyer l'entente » : crée (ou renvoie) l'entente de référencement à signer en ligne. */
export const envoyerEntentePartenaire = action({ nom: "referencement.envoyerEntentePartenaire", roles: ["ADMIN", "OFFICE"] }, () => async (_user, id: string): Promise<ActionResult & { deja?: boolean }> => {
  try {
    const r = await envoyerEntente(id);
    revalidatePath("/referencement");
    if (!r.ok) return { ok: false, error: r.erreur };
    return { ok: true, id: r.ententeId, deja: r.deja };
  } catch (e) {
    return { ok: false, error: `Envoi impossible : ${(e as Error).message}` };
  }
});

/**
 * Réponse manuelle par texto depuis la fenêtre « Échanges » (demande de l'admin, 2026-11-05).
 * Part du numéro Twilio (comme l'IA et le suivi) ; enregistrée comme message SORTANT
 * (providerId « manuel:… » → libellé « Envoyé par vous »). Annule la réponse IA en attente :
 * l'humain a pris le relais pour ce tour.
 */
export const repondreTextoPartenaire = action({ nom: "referencement.repondreTextoPartenaire", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string, texte: string): Promise<ActionResult> => {
  const corps = (texte ?? "").trim().slice(0, 1200);
  if (!corps) return { ok: false, error: "Le message est vide." };
  const r = await (await prismaOrg()).db.referrer.findUnique({ where: { id }, select: { phone: true, nom: true } });
  if (!r) return { ok: false, error: "Partenaire introuvable." };
  if (!r.phone || r.phone.replace(/\D/g, "").length < 10) return { ok: false, error: "Ce partenaire n'a pas de numéro de cellulaire." };
  try {
    const { sendText, toE164: e164 } = await import("@/lib/sms");
    await sendText(e164(r.phone), corps, { categorie: "PARTENAIRE", source: "texto manuel au partenaire" });
  } catch (e) {
    return { ok: false, error: `Texto non envoyé : ${(e as Error).message.slice(0, 160)}` };
  }
  const { randomUUID } = await import("node:crypto");
  await (await prismaOrg()).db.referrerMessage.create({ data: { organizationId: await getOrgId(), referrerId: id, canal: "SMS", sens: "SORTANT", corps, providerId: `manuel:${randomUUID()}` } });
  await (await prismaOrg()).db.scheduledJob.updateMany({
    where: { type: "REPONSE_PARTENAIRE", status: "PENDING", payload: { path: ["referrerId"], equals: id } },
    data: { status: "CANCELLED" },
  });
  await (await prismaOrg()).db.referrer.update({ where: { id }, data: { dernierContactAt: new Date() } }).catch(ignorerErreur("app/referencement/actions"));
  await recordAudit({ entityType: "REFERENCEMENT", entityId: id, action: "UPDATE", user, summary: `Texto envoyé à ${r.nom} depuis le CRM : « ${corps.slice(0, 120)} »` });
  revalidatePath("/referencement");
  revalidatePath("/ventes");
  return { ok: true, id };
});

/** État de la prospection (bandeaux de /referencement et /sous-traitants, MCP) : « pause » par défaut. */
export const lireEtatProspection = action({ nom: "referencement.etatProspection", roles: ["ADMIN", "OFFICE"] }, () => async (): Promise<{ ok: true; partenaires: "pause" | "active"; sous_traitants: "pause" | "active" }> => {
  return { ok: true, ...(await etatProspection()) };
});

/**
 * Interrupteur de la prospection (L2A-41, ADMIN) : `actif` = vrai rouvre les NOUVEAUX contacts du domaine, faux les
 * remet en pause. Les relances et réponses des contacts déjà joints ne dépendent pas de ce réglage.
 */
export const reglerProspection = action({ nom: "referencement.reglerProspection", roles: ["ADMIN"] }, () => async (user, domaine: DomaineProspection, actif: boolean): Promise<ActionResult> => {
  if (domaine !== "partenaires" && domaine !== "sous_traitants") return { ok: false, error: "Domaine inconnu (partenaires ou sous_traitants)." };
  await (await reglagesOrg()).ecrire(cleProspection(domaine), actif ? VALEUR_ACTIVE : VALEUR_PAUSE);
  await recordAudit({ entityType: "REFERENCEMENT", entityId: cleProspection(domaine), action: "UPDATE", user, summary: `Prospection ${domaine === "partenaires" ? "des partenaires" : "des sous-traitants"} : ${actif ? "RÉOUVERTE" : "en pause"}` });
  revalidatePath("/referencement");
  revalidatePath("/sous-traitants");
  return { ok: true };
});
