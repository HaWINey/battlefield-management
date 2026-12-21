/**
 * Administration des accès (module 13 §4, T13.3) : plans (CRUD), plan d'une entreprise, surcharges (fonctions et
 * limites). Réservé au SUPERADMIN (contrôlé par les actions serveur appelantes). Chaque modification vide le cache
 * des droits (invaliderDroits) et est journalisée dans le journal de l'entreprise visée (AuditLog).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { invaliderDroits } from "./droits";
import { CLES_FONCTIONS, CLES_LIMITES, LIMITES, estCleFonction, estCleLimite, type ContenuPlan } from "./fonctions";

export class AdministrationAccesRefusee extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdministrationAccesRefusee";
  }
}

export interface Auteur {
  id: string;
  name?: string | null;
  email?: string | null;
}

async function journaliser(orgId: string, par: Auteur, summary: string, changes?: Record<string, unknown>): Promise<void> {
  await prismaPourOrg(prisma, orgId).auditLog.create({
    data: {
      organizationId: orgId,
      entityType: "ORGANISATION",
      entityId: orgId,
      action: "UPDATE",
      userId: par.id,
      userName: par.name ?? par.email ?? "—",
      summary,
      ...(changes ? { changes: JSON.parse(JSON.stringify(changes)) as Prisma.InputJsonValue } : {}),
    },
  });
}

/** Valide une valeur de surcharge : booléen pour une fonction, nombre ≥ 0 ou null (aucune limite) pour une limite. */
export function valeurSurchargeValide(cle: string, valeur: unknown): boolean | number | null {
  if (estCleFonction(cle)) {
    if (typeof valeur !== "boolean") throw new AdministrationAccesRefusee("Une fonction se règle à oui ou non.");
    return valeur;
  }
  if (estCleLimite(cle)) {
    if (valeur === null) {
      if (LIMITES[cle].plafond !== null) throw new AdministrationAccesRefusee(`${LIMITES[cle].libelle} : plafond absolu de ${LIMITES[cle].plafond} ${LIMITES[cle].unite}.`);
      return null;
    }
    if (typeof valeur !== "number" || !Number.isFinite(valeur) || valeur < 0) throw new AdministrationAccesRefusee("Limite : un nombre positif.");
    const plafond = LIMITES[cle].plafond;
    if (plafond !== null && valeur > plafond) throw new AdministrationAccesRefusee(`${LIMITES[cle].libelle} : au plus ${plafond} ${LIMITES[cle].unite} (plafond absolu).`);
    return valeur;
  }
  throw new AdministrationAccesRefusee(`Clé inconnue : ${cle}`);
}

/** Surcharge une fonction ou une limite pour une entreprise (motif conseillé). */
export async function definirSurcharge(orgId: string, cle: string, valeur: unknown, motif: string | null, par: Auteur): Promise<void> {
  const v = valeurSurchargeValide(cle, valeur);
  const db = prismaPourOrg(prisma, orgId);
  const avant = await db.organizationEntitlement.findUnique({ where: { organizationId_cle: { organizationId: orgId, cle } } });
  const json = v === null ? Prisma.JsonNull : (v as Prisma.InputJsonValue);
  await db.organizationEntitlement.upsert({
    where: { organizationId_cle: { organizationId: orgId, cle } },
    create: { organizationId: orgId, cle, valeur: json, motif: motif?.trim() || null, modifieParId: par.id },
    update: { valeur: json, motif: motif?.trim() || null, modifieParId: par.id, modifieLe: new Date() },
  });
  invaliderDroits(orgId);
  await journaliser(orgId, par, `Accès : ${cle} = ${JSON.stringify(v)} (surcharge)${motif ? ` — ${motif.trim()}` : ""}`, { cle, avant: avant?.valeur ?? null, apres: v });
}

/** Retire la surcharge : la valeur du plan s'applique de nouveau. */
export async function retirerSurcharge(orgId: string, cle: string, par: Auteur): Promise<void> {
  const db = prismaPourOrg(prisma, orgId);
  const n = await db.organizationEntitlement.deleteMany({ where: { cle } });
  invaliderDroits(orgId);
  if (n.count) await journaliser(orgId, par, `Accès : ${cle} revient à la valeur du plan`, { cle });
}

/** Attribue un plan à une entreprise. */
export async function attribuerPlan(orgId: string, planId: string, par: Auteur): Promise<void> {
  const plan = await prisma.plan.findUnique({ where: { id: planId }, select: { id: true, code: true, actif: true } });
  if (!plan) throw new AdministrationAccesRefusee("Plan introuvable.");
  if (!plan.actif) throw new AdministrationAccesRefusee("Plan inactif.");
  const avant = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { plan: { select: { code: true } } } });
  await prisma.organization.update({ where: { id: orgId }, data: { planId } });
  invaliderDroits(orgId);
  await journaliser(orgId, par, `Plan : ${avant.plan?.code ?? "(aucun)"} → ${plan.code}`);
}

export interface DonneesPlan {
  code: string;
  nom: string;
  description?: string | null;
  features: Record<string, boolean>;
  limites: Record<string, number | null>;
  illimite?: boolean;
  actif?: boolean;
}

/** Nettoie le contenu d'un plan (clés connues, valeurs valides, plafond du stockage). */
export function normaliserPlan(d: DonneesPlan): ContenuPlan & { code: string; nom: string; description: string | null; actif: boolean } {
  const code = d.code.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,30}$/.test(code)) throw new AdministrationAccesRefusee("Code : lettres majuscules, chiffres et _ (ex. ESSENTIEL).");
  const nom = d.nom.trim();
  if (!nom) throw new AdministrationAccesRefusee("Nom requis.");
  const features = Object.fromEntries(CLES_FONCTIONS.map((c) => [c, d.features[c] === true]));
  const limites: Record<string, number | null> = {};
  for (const c of CLES_LIMITES) {
    const v = d.limites[c];
    if (v === undefined) continue;
    limites[c] = v === null && LIMITES[c].plafond !== null ? LIMITES[c].plafond : (valeurSurchargeValide(c, v) as number | null);
  }
  return { code, nom, description: d.description?.trim() || null, features, limites, illimite: d.illimite === true, actif: d.actif !== false };
}

export async function creerPlan(d: DonneesPlan): Promise<string> {
  const p = normaliserPlan(d);
  if (await prisma.plan.findUnique({ where: { code: p.code } })) throw new AdministrationAccesRefusee(`Le plan ${p.code} existe déjà.`);
  const cree = await prisma.plan.create({ data: { ...p, features: p.features as Prisma.InputJsonValue, limites: p.limites as Prisma.InputJsonValue } });
  return cree.id;
}

export async function modifierPlan(id: string, d: DonneesPlan): Promise<void> {
  const p = normaliserPlan(d);
  const avant = await prisma.plan.findUnique({ where: { id } });
  if (!avant) throw new AdministrationAccesRefusee("Plan introuvable.");
  if (avant.code === "OPERATEUR" && (!p.illimite || p.code !== "OPERATEUR" || !p.actif)) {
    throw new AdministrationAccesRefusee("Le plan OPERATEUR (Exemple) reste illimité, actif et garde son code.");
  }
  await prisma.plan.update({ where: { id }, data: { ...p, features: p.features as Prisma.InputJsonValue, limites: p.limites as Prisma.InputJsonValue } });
  invaliderDroits();
}

/** Supprime un plan inutilisé ; un plan attribué se désactive (aucune donnée perdue). */
export async function supprimerPlan(id: string): Promise<"supprime" | "desactive"> {
  const p = await prisma.plan.findUnique({ where: { id }, select: { code: true, _count: { select: { organizations: true } } } });
  if (!p) throw new AdministrationAccesRefusee("Plan introuvable.");
  if (p.code === "OPERATEUR" || p.code === "BETA") throw new AdministrationAccesRefusee(`Le plan ${p.code} ne se supprime pas.`);
  if (p._count.organizations > 0) {
    await prisma.plan.update({ where: { id }, data: { actif: false } });
    invaliderDroits();
    return "desactive";
  }
  await prisma.plan.delete({ where: { id } });
  return "supprime";
}
