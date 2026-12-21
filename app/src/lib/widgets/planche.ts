/**
 * Widgets (vague 18) — PLANCHE d'une personne : lecture, validation stricte, enregistrement, planche par défaut.
 * Les fonctions qui touchent la base reçoivent le client de l'organisation (`prismaOrg().db`) : jamais `@/lib/prisma`.
 */
import type { PrismaClient, Prisma, Role } from "@prisma/client";
import type { Droits } from "@/lib/acces/fonctions";
import { widgetParId, widgetPermis } from "./registre";
import type { DefinitionWidget, TailleWidget, WidgetPose } from "./types";

export type Ecran = "bureau" | "telephone";
export const ECRANS: readonly Ecran[] = ["bureau", "telephone"];
export const estEcran = (v: unknown): v is Ecran => v === "bureau" || v === "telephone";

export const MAX_WIDGETS = 40;
const MAX_TITRE = 60;
const MAX_TEXTE_DEFAUT = 200;
const TAILLES: readonly TailleWidget[] = ["petit", "moyen", "grand"];
const CLE_POSE = /^[A-Za-z0-9_-]{1,40}$/;

type DroitsWidget = Pick<Droits, "features"> | null;
type ValeurOption = string | number | boolean;

export type ResultatValidation = { ok: true; widgets: WidgetPose[] } | { ok: false; erreur: string };

/** Valide UNE option contre la définition ; renvoie la valeur propre ou un message d'erreur. */
function validerOptions(def: DefinitionWidget, brutes: unknown): { ok: true; options: Record<string, ValeurOption> } | { ok: false; erreur: string } {
  if (brutes === undefined || brutes === null) return { ok: true, options: {} };
  if (typeof brutes !== "object" || Array.isArray(brutes)) return { ok: false, erreur: "options invalides" };
  const options: Record<string, ValeurOption> = {};
  const defs = new Map((def.options ?? []).map((o) => [o.cle, o]));
  for (const [cle, v] of Object.entries(brutes as Record<string, unknown>)) {
    const o = defs.get(cle);
    if (!o) return { ok: false, erreur: `option inconnue « ${cle} »` };
    if (v === undefined || v === null || v === "") continue;
    switch (o.type) {
      case "nombre": {
        const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
        if (!Number.isFinite(n)) return { ok: false, erreur: `« ${o.libelle} » doit être un nombre` };
        if ((o.min !== undefined && n < o.min) || (o.max !== undefined && n > o.max)) return { ok: false, erreur: `« ${o.libelle} » hors limites` };
        options[cle] = n;
        break;
      }
      case "texte": {
        if (typeof v !== "string") return { ok: false, erreur: `« ${o.libelle} » doit être un texte` };
        const t = v.trim();
        if (t.length > (o.max ?? MAX_TEXTE_DEFAUT)) return { ok: false, erreur: `« ${o.libelle} » est trop long` };
        options[cle] = t;
        break;
      }
      case "choix": {
        if (typeof v !== "string" || !o.choix.some((c) => c.valeur === v)) return { ok: false, erreur: `« ${o.libelle} » : choix invalide` };
        options[cle] = v;
        break;
      }
      case "bascule": {
        if (typeof v !== "boolean") return { ok: false, erreur: `« ${o.libelle} » doit être oui ou non` };
        options[cle] = v;
        break;
      }
    }
  }
  return { ok: true, options };
}

/**
 * Validation STRICTE d'une planche envoyée par l'utilisateur (ou Claude) : tableau d'au plus 40 poses, clé unique,
 * widget connu ET permis au rôle / forfait, taille offerte par le widget, options conformes, titre court.
 */
export function validerPlanche(brut: unknown, role: Role, droits: DroitsWidget): ResultatValidation {
  if (!Array.isArray(brut)) return { ok: false, erreur: "La planche doit être une liste de widgets." };
  if (brut.length > MAX_WIDGETS) return { ok: false, erreur: `Au plus ${MAX_WIDGETS} widgets par planche.` };
  const cles = new Set<string>();
  const widgets: WidgetPose[] = [];
  for (const [i, p] of brut.entries()) {
    const n = `Widget ${i + 1}`;
    if (!p || typeof p !== "object" || Array.isArray(p)) return { ok: false, erreur: `${n} : forme invalide.` };
    const pose = p as Record<string, unknown>;
    const cle = typeof pose.cle === "string" ? pose.cle : "";
    if (!CLE_POSE.test(cle)) return { ok: false, erreur: `${n} : clé invalide.` };
    if (cles.has(cle)) return { ok: false, erreur: `${n} : clé en double.` };
    cles.add(cle);
    const def = typeof pose.widgetId === "string" ? widgetParId(pose.widgetId) : undefined;
    if (!def) return { ok: false, erreur: `${n} : widget inconnu.` };
    if (!widgetPermis(def, role, droits)) return { ok: false, erreur: `${n} : « ${def.titre} » n'est pas permis pour ce compte.` };
    const taille = pose.taille as TailleWidget;
    if (!TAILLES.includes(taille) || !def.tailles.includes(taille)) return { ok: false, erreur: `${n} : taille non offerte pour « ${def.titre} ».` };
    const opts = validerOptions(def, pose.options);
    if (!opts.ok) return { ok: false, erreur: `${n} (${def.titre}) : ${opts.erreur}.` };
    let titre: string | undefined;
    if (pose.titre !== undefined && pose.titre !== null) {
      if (typeof pose.titre !== "string") return { ok: false, erreur: `${n} : titre invalide.` };
      const t = pose.titre.replace(/\s+/g, " ").trim();
      if (t.length > MAX_TITRE) return { ok: false, erreur: `${n} : titre trop long (${MAX_TITRE} caractères au plus).` };
      if (t) titre = t;
    }
    widgets.push({ cle, widgetId: def.id, taille, options: opts.options, ...(titre ? { titre } : {}) });
  }
  return { ok: true, widgets };
}

/** Options effectives : défauts de la définition, remplacés par les valeurs posées (déjà validées). */
export function optionsEffectives(def: DefinitionWidget, posees: Record<string, ValeurOption> | undefined): Record<string, ValeurOption> {
  const o: Record<string, ValeurOption> = {};
  for (const opt of def.options ?? []) o[opt.cle] = opt.defaut;
  for (const [k, v] of Object.entries(posees ?? {})) if (k in o) o[k] = v;
  return o;
}

/** Planche par défaut : [id, taille souhaitée]. Un id absent du registre ou non permis est sauté. */
const DEFAUT_TERRAIN: [string, TailleWidget][] = [
  ["terrain.ma-journee", "grand"],
  ["terrain.pointage", "petit"],
  ["terrain.mes-taches", "moyen"],
  ["terrain.prochain-chantier", "moyen"],
  ["divers.raccourcis", "moyen"],
];
const DEFAUT_BUREAU: [string, TailleWidget][] = [
  ["ventes.a-repondre", "moyen"],
  ["ventes.rdv-du-jour", "moyen"],
  ["ventes.soumissions-a-signer", "moyen"],
  ["projets.en-rouge", "moyen"],
  ["argent.a-recevoir", "petit"],
  ["divers.raccourcis", "moyen"],
];

export function plancheParDefaut(role: Role, droits: DroitsWidget, _ecran: Ecran = "bureau"): WidgetPose[] {
  const liste = role === "FIELD" ? DEFAUT_TERRAIN : DEFAUT_BUREAU;
  const poses: WidgetPose[] = [];
  for (const [id, voulue] of liste) {
    const def = widgetParId(id);
    if (!def || !widgetPermis(def, role, droits)) continue;
    const taille = def.tailles.includes(voulue) ? voulue : def.tailles[0];
    poses.push({ cle: `d${poses.length + 1}`, widgetId: id, taille, options: {} });
  }
  return poses;
}

/** Garde ce qui reste valide d'une planche enregistrée (widget retiré du registre, rôle ou forfait changé). */
export function nettoyerPlanche(brut: unknown, role: Role, droits: DroitsWidget): WidgetPose[] {
  if (!Array.isArray(brut)) return [];
  const propres: WidgetPose[] = [];
  for (const p of brut.slice(0, MAX_WIDGETS)) {
    const r = validerPlanche([p], role, droits);
    if (r.ok && !propres.some((x) => x.cle === r.widgets[0].cle)) propres.push(r.widgets[0]);
  }
  return propres;
}

type DbPlanche = Pick<PrismaClient, "plancheWidgets">;

/** Planche de la personne (planche par défaut du rôle si rien n'est enregistré). */
export async function lirePlanche(
  db: DbPlanche,
  qui: { organizationId: string; userId: string; role: Role },
  ecran: Ecran,
  droits: DroitsWidget,
): Promise<{ widgets: WidgetPose[]; parDefaut: boolean; modifieLe: Date | null }> {
  const ligne = await db.plancheWidgets.findUnique({
    where: { organizationId_userId_ecran: { organizationId: qui.organizationId, userId: qui.userId, ecran } },
    select: { widgets: true, updatedAt: true },
  });
  if (!ligne) return { widgets: plancheParDefaut(qui.role, droits, ecran), parDefaut: true, modifieLe: null };
  return { widgets: nettoyerPlanche(ligne.widgets, qui.role, droits), parDefaut: false, modifieLe: ligne.updatedAt };
}

/** Valide puis enregistre (remplace) la planche de la personne pour cet écran. */
export async function enregistrerPlanche(
  db: DbPlanche,
  qui: { organizationId: string; userId: string; role: Role },
  ecran: Ecran,
  brut: unknown,
  droits: DroitsWidget,
): Promise<ResultatValidation> {
  const r = validerPlanche(brut, qui.role, droits);
  if (!r.ok) return r;
  const widgets = r.widgets as unknown as Prisma.InputJsonValue;
  await db.plancheWidgets.upsert({
    where: { organizationId_userId_ecran: { organizationId: qui.organizationId, userId: qui.userId, ecran } },
    create: { organizationId: qui.organizationId, userId: qui.userId, ecran, widgets },
    update: { widgets },
  });
  return r;
}

/** Retire la planche enregistrée : la planche par défaut revient. */
export async function reinitialiserPlanche(db: DbPlanche, qui: { organizationId: string; userId: string }, ecran: Ecran): Promise<void> {
  await db.plancheWidgets.deleteMany({ where: { organizationId: qui.organizationId, userId: qui.userId, ecran } });
}
