/**
 * Widgets (vague 18) — EXÉCUTION côté serveur : construit le contexte (client de l'organisation, session, banque),
 * revérifie rôle + forfait, applique les défauts des options, appelle le chargeur avec un délai maximal et attrape toute
 * erreur (journal.warn ; jamais de détail technique à l'écran).
 */
import type { Role } from "@prisma/client";
import { droitsDe } from "@/lib/acces/droits";
import type { Droits } from "@/lib/acces/fonctions";
import { accesBanqueCourant } from "@/lib/finances-privees/verrou";
import { journal } from "@/lib/journal";
import { prismaOrg } from "@/lib/organisation/db";
import { mesurer } from "@/lib/perf/mesure";
import { requireUser } from "@/lib/session";
import { lirePlanche, optionsEffectives, validerPlanche, type Ecran } from "./planche";
import { widgetParId, widgetPermis, widgetsPermis } from "./registre";
import type { CtxWidget, DefinitionWidget, DonneesWidget, TailleWidget, WidgetPose } from "./types";

export const DELAI_MAX_MS = 4000;
const EN_PARALLELE = 4;

export interface WidgetCharge {
  cle: string;
  widgetId: string;
  titre: string;
  icone: string;
  taille: TailleWidget;
  fraicheurS: number;
  donnees: DonneesWidget;
}

type DroitsWidget = Pick<Droits, "features"> | null;

/** Contexte de la personne connectée (une fois par planche). */
export async function contexteWidget(): Promise<{ ctx: CtxWidget; droits: DroitsWidget }> {
  const user = await requireUser();
  const { db, orgId } = await prismaOrg();
  const [droits, peutBanque, ressource] = await Promise.all([
    droitsDe(orgId).catch((e) => {
      journal.warn("[widgets] droits illisibles : widgets à fonction refusés", e);
      return null;
    }),
    accesBanqueCourant().catch(() => false),
    db.resource.findFirst({ where: { userId: user.id }, select: { id: true } }).catch(() => null),
  ]);
  return {
    ctx: {
      db,
      organizationId: orgId,
      utilisateur: { id: user.id, role: user.role as Role, nom: user.name ?? null, resourceId: ressource?.id ?? null },
      maintenant: new Date(),
      peutBanque,
    },
    droits,
  };
}

function avecDelai<T>(p: Promise<T>, ms: number): Promise<T | "delai"> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<"delai">((r) => {
    minuterie = setTimeout(() => r("delai"), ms);
  });
  return Promise.race([p, delai]).finally(() => clearTimeout(minuterie));
}

/**
 * Exécute UN widget posé dans un contexte donné. Ne lève jamais : widget inconnu, non permis, trop long ou en erreur
 * → `{ genre: "vide", message }`.
 */
export async function executerWidget(pose: WidgetPose, ctx: CtxWidget, droits: DroitsWidget, delaiMs = DELAI_MAX_MS): Promise<WidgetCharge> {
  const def: DefinitionWidget | undefined = widgetParId(pose.widgetId);
  const base = { cle: pose.cle, widgetId: pose.widgetId, taille: pose.taille };
  if (!def) return { ...base, titre: pose.titre ?? "Widget retiré", icone: "Ban", fraicheurS: 3600, donnees: { genre: "vide", message: "Ce widget n'existe plus." } };
  const entete = { ...base, titre: pose.titre || def.titre, icone: def.icone, fraicheurS: def.fraicheurS ?? 60 };
  if (!widgetPermis(def, ctx.utilisateur.role, droits)) return { ...entete, donnees: { genre: "vide", message: "Pas offert pour ton compte." } };
  const options = optionsEffectives(def, pose.options);
  try {
    const r = await mesurer("action", `widget.${def.id}`, () => avecDelai(def.charger(ctx, options, pose.taille), delaiMs));
    if (r === "delai") {
      journal.warn(`[widgets] ${def.id} trop long (> ${delaiMs} ms)`);
      return { ...entete, donnees: { genre: "vide", message: "Trop long, réessaie" } };
    }
    return { ...entete, donnees: r };
  } catch (e) {
    journal.warn(`[widgets] ${def.id} en erreur`, e);
    return { ...entete, donnees: { genre: "vide", message: "Impossible de charger pour l'instant." } };
  }
}

/** Exécute une liste de poses, au plus EN_PARALLELE à la fois, dans l'ordre. */
export async function executerPoses(poses: WidgetPose[], ctx: CtxWidget, droits: DroitsWidget, limite = EN_PARALLELE): Promise<WidgetCharge[]> {
  const sortie: WidgetCharge[] = new Array(poses.length);
  let i = 0;
  const travailleur = async () => {
    while (i < poses.length) {
      const k = i++;
      sortie[k] = await executerWidget(poses[k], ctx, droits);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, poses.length) }, travailleur));
  return sortie;
}

/** UN widget posé, pour la personne connectée. */
export async function chargerWidget(pose: WidgetPose): Promise<WidgetCharge> {
  const { ctx, droits } = await contexteWidget();
  return executerWidget(pose, ctx, droits);
}

/** Planche de la personne connectée pour cet écran, avec les données de chaque widget. */
export async function chargerPlanche(ecran: Ecran): Promise<{ widgets: WidgetPose[]; charges: WidgetCharge[]; parDefaut: boolean }> {
  const { ctx, droits } = await contexteWidget();
  const p = await lirePlanche(ctx.db, { organizationId: ctx.organizationId, userId: ctx.utilisateur.id, role: ctx.utilisateur.role }, ecran, droits);
  return { widgets: p.widgets, parDefaut: p.parDefaut, charges: await executerPoses(p.widgets, ctx, droits) };
}

/** Description d'un widget pour la galerie et le MCP (sans le chargeur). */
export interface FicheWidget {
  id: string;
  titre: string;
  description: string;
  categorie: DefinitionWidget["categorie"];
  icone: string;
  tailles: TailleWidget[];
  options: NonNullable<DefinitionWidget["options"]>;
  fraicheurS: number;
}

export function ficheWidget(w: DefinitionWidget): FicheWidget {
  return { id: w.id, titre: w.titre, description: w.description, categorie: w.categorie, icone: w.icone, tailles: [...w.tailles], options: w.options ?? [], fraicheurS: w.fraicheurS ?? 60 };
}

/** Widgets que la personne connectée peut poser (galerie, MCP). */
export async function catalogueCourant(): Promise<FicheWidget[]> {
  const user = await requireUser();
  const { orgId } = await prismaOrg();
  const droits = await droitsDe(orgId).catch(() => null);
  return widgetsPermis(user.role as Role, droits).map(ficheWidget);
}

/** Données d'UN widget par id + options (pont MCP) : options validées strictement comme sur une planche. */
export async function lireUnWidget(widgetId: string, options: unknown, taille?: string): Promise<{ ok: true; widget: WidgetCharge } | { ok: false; error: string }> {
  const { ctx, droits } = await contexteWidget();
  const def = widgetParId(widgetId);
  if (!def || !widgetPermis(def, ctx.utilisateur.role, droits)) return { ok: false, error: "Widget inconnu ou non permis pour ce compte." };
  const t = taille && def.tailles.includes(taille as TailleWidget) ? taille : def.tailles[0];
  const v = validerPlanche([{ cle: "lecture", widgetId, taille: t, options: options ?? {} }], ctx.utilisateur.role, droits);
  if (!v.ok) return { ok: false, error: v.erreur };
  return { ok: true, widget: await executerWidget(v.widgets[0], ctx, droits) };
}
