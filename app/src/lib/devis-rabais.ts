/**
 * Rabais de signature rapide d'UNE soumission : réglage (avant ou après l'envoi), départ du décompte à l'envoi.
 * Sans session : appelé par l'action du CRM, l'envoi (lib/send-quote-core.ts) et le connecteur.
 * Ne touche ni au statut, ni au lien, ni aux lignes, ni au PDF. Le rabais n'est déduit qu'à la SIGNATURE (route publique).
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { journal } from "@/lib/journal";
import { erreurTermesRabais, libelleRabais, termesRabais, type TypeRabais } from "@/lib/soumission-rabais";

const HEURE_MS = 3_600_000;
const SEL_ORG = { rabaisSignatureActif: true, rabaisSignatureHeures: true, rabaisSignatureType: true, rabaisSignatureValeur: true } as const;
const SEL_DEVIS = { id: true, numero: true, status: true, signedAt: true, rabaisActif: true, rabaisHeures: true, rabaisType: true, rabaisValeur: true, rabaisDebutLe: true, rabaisFinLe: true, rabaisSigneHt: true } as const;

/**
 * À l'ENVOI de la soumission au client (courriel / texto) : le décompte part et les termes en vigueur sont FIGÉS sur
 * la soumission (changer le réglage de l'entreprise ensuite ne change pas une offre déjà faite). Un renvoi ne repart
 * pas le décompte. Au mieux : ne lève jamais (l'envoi ne doit pas échouer pour ça).
 */
export async function demarrerRabaisALEnvoi(quoteId: string, maintenant = new Date()): Promise<void> {
  try {
    const { db } = await prismaOrg();
    const q = await db.quote.findUnique({ where: { id: quoteId }, select: SEL_DEVIS });
    if (!q || q.signedAt || q.rabaisDebutLe) return;
    const t = termesRabais(q, await db.organizationSettings.findFirst({ select: SEL_ORG }));
    if (!t.actif) return;
    await db.quote.update({
      where: { id: quoteId },
      data: { rabaisActif: true, rabaisHeures: t.heures, rabaisType: t.type, rabaisValeur: new Prisma.Decimal(t.valeur), rabaisDebutLe: maintenant, rabaisFinLe: new Date(maintenant.getTime() + t.heures * HEURE_MS) },
    });
    journal.info(`[rabais] ${q.numero} : rabais de signature rapide de ${libelleRabais(t)} offert pendant ${t.heures} h`);
  } catch (e) {
    journal.error("[rabais] départ du décompte :", (e as Error).message);
  }
}

export interface SaisieRabaisDevis {
  /** true = offert ; false = aucun rabais pour cette soumission ; null = réglage de l'entreprise. Absent = inchangé. */
  actif?: boolean | null;
  heures?: number | null;
  type?: string | null;
  valeur?: number | null;
  /** true = le décompte repart de maintenant (soumission déjà envoyée). */
  relancer?: boolean;
}

/** Règle le rabais d'une soumission non signée. Après l'envoi, la fin du décompte est recalculée (début + heures). */
export async function reglerRabaisDevis(user: { id: string; name?: string | null }, quoteId: string, s: SaisieRabaisDevis, maintenant = new Date()): Promise<{ ok: true; id: string; etat: Awaited<ReturnType<typeof etatRabaisDevis>> } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: SEL_DEVIS });
  if (!q) return { ok: false, error: "Devis introuvable." };
  if (q.signedAt) return { ok: false, error: `${q.numero} est déjà signée : le rabais ne se change plus.` };
  const err = erreurTermesRabais({ heures: s.heures, type: s.type ?? q.rabaisType, valeur: s.valeur });
  if (err) return { ok: false, error: err };
  const data: Prisma.QuoteUpdateInput = {};
  if (s.actif !== undefined) data.rabaisActif = s.actif;
  if (s.heures !== undefined) data.rabaisHeures = s.heures;
  if (s.type !== undefined) data.rabaisType = s.type as TypeRabais | null;
  if (s.valeur !== undefined) data.rabaisValeur = s.valeur === null ? null : new Prisma.Decimal(s.valeur);
  const apres = { ...q, ...(s.actif !== undefined ? { rabaisActif: s.actif } : {}), ...(s.heures !== undefined ? { rabaisHeures: s.heures } : {}), ...(s.type !== undefined ? { rabaisType: s.type } : {}), ...(s.valeur !== undefined ? { rabaisValeur: s.valeur } : {}) };
  const envoyee = q.status !== "BROUILLON" || !!q.rabaisDebutLe;
  if (envoyee) {
    // Déjà chez le client : les termes en vigueur sont figés tout de suite, et la fin suit le début.
    const t = termesRabais(apres, await db.organizationSettings.findFirst({ select: SEL_ORG }));
    if (t.actif) {
      const debut = s.relancer || !q.rabaisDebutLe ? maintenant : q.rabaisDebutLe;
      Object.assign(data, { rabaisActif: true, rabaisHeures: t.heures, rabaisType: t.type, rabaisValeur: new Prisma.Decimal(t.valeur), rabaisDebutLe: debut, rabaisFinLe: new Date(debut.getTime() + t.heures * HEURE_MS) });
    } else if (apres.rabaisActif === true) {
      return { ok: false, error: "Rabais : indiquer une valeur et un délai (ou les régler dans Réglages → Entreprise)." };
    }
  }
  await db.quote.update({ where: { id: quoteId }, data });
  const etat = await etatRabaisDevis(quoteId, maintenant);
  await recordAudit({ entityType: "QUOTE", entityId: quoteId, action: "UPDATE", user, summary: `Rabais de signature rapide de ${q.numero} : ${etat?.resume ?? "—"}` });
  return { ok: true, id: quoteId, etat };
}

/** État lisible du rabais d'une soumission (fiche du devis, connecteur). */
export async function etatRabaisDevis(quoteId: string, maintenant = new Date()) {
  const { db } = await prismaOrg();
  const q = await db.quote.findUnique({ where: { id: quoteId }, select: SEL_DEVIS });
  if (!q) return null;
  const org = await db.organizationSettings.findFirst({ select: SEL_ORG });
  const t = termesRabais(q, org);
  const entreprise = termesRabais({}, org);
  const signe = q.rabaisSigneHt != null ? Number(q.rabaisSigneHt) : null;
  const etat = q.signedAt ? (signe ? "ACCORDE" : "NON_ACCORDE") : !t.actif ? "AUCUN" : !q.rabaisDebutLe ? "A_L_ENVOI" : maintenant <= q.rabaisFinLe! ? "EN_COURS" : "TERMINE";
  const quand = (d: Date) => d.toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "long", timeStyle: "short" });
  const resume =
    etat === "ACCORDE" ? `rabais accordé à la signature (${signe!.toFixed(2).replace(".", ",")} $ avant taxes)`
    : etat === "NON_ACCORDE" ? "signée sans rabais"
    : etat === "AUCUN" ? (q.rabaisActif === false ? "aucun rabais pour cette soumission" : "aucun rabais (désactivé dans les réglages de l'entreprise)")
    : etat === "A_L_ENVOI" ? `${libelleRabais(t)} si le client signe dans les ${t.heures} h suivant l'envoi`
    : etat === "EN_COURS" ? `${libelleRabais(t)} jusqu'au ${quand(q.rabaisFinLe!)}`
    : `offre de ${libelleRabais(t)} terminée le ${quand(q.rabaisFinLe!)}`;
  return {
    etat, resume,
    choix: { actif: q.rabaisActif, heures: q.rabaisHeures, type: q.rabaisType, valeur: q.rabaisValeur != null ? Number(q.rabaisValeur) : null },
    enVigueur: t, entreprise,
    debutLe: q.rabaisDebutLe?.toISOString() ?? null, finLe: q.rabaisFinLe?.toISOString() ?? null, rabaisSigneHt: signe,
  };
}
