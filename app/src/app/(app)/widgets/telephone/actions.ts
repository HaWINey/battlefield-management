"use server";

/**
 * Widgets sur l'écran d'accueil du téléphone (vague 18) : liens de widgets en LECTURE SEULE (lib/widgets/jeton.ts).
 * Chacun ne crée, ne voit et ne révoque que LES SIENS. Rien n'est envoyé. Pont MCP : lib/mcp/pont/modules/widgets_jetons.ts
 * (la création est exclue du MCP : elle rend un jeton secret, voir pont/exclusions.ts).
 */
import type { Role } from "@prisma/client";
import { action } from "@/server/action";
import { droitsDe } from "@/lib/acces/droits";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { validerPlanche } from "@/lib/widgets/planche";
import { widgetParId } from "@/lib/widgets/registre";
import { creerJetonWidget, JetonWidgetRefuse, listerJetonsWidget, MAX_WIDGETS_JETON, revoquerJetonWidget } from "@/lib/widgets/jeton";
import { genererScriptScriptable } from "@/lib/widgets/scriptable";
import { formulesKwgt, type FormuleKwgt } from "@/lib/widgets/android";
import { origineCrm, urlEcran } from "@/lib/widgets/ecran";

const ROLES: Role[] = ["ADMIN", "OFFICE", "FIELD", "CHARGE_PROJET", "COMPTABLE"];

const titreDe = (p: { widgetId: string; titre?: string }) => p.titre || widgetParId(p.widgetId)?.titre || p.widgetId;

/**
 * Crée un lien (jusqu'à 6 widgets permis au rôle et au forfait). Le lien, le script Scriptable et les formules KWGT
 * ne sont rendus QU'ICI, une seule fois : la base ne garde que l'empreinte du jeton.
 */
export const creerLienWidgets = action({ nom: "widgets.jetonCreer", roles: ROLES }, () => async (user, nom: string, widgets: unknown) => {
  if (Array.isArray(widgets) && widgets.length > MAX_WIDGETS_JETON) return { ok: false, error: `Au plus ${MAX_WIDGETS_JETON} widgets par lien.` };
  const { db, orgId } = await prismaOrg();
  const droits = await droitsDe(orgId).catch(() => null);
  const v = validerPlanche(widgets, user.role, droits);
  if (!v.ok) return { ok: false, error: v.erreur };
  if (!v.widgets.length) return { ok: false, error: "Choisissez au moins un widget." };
  let cree: { id: string; jeton: string };
  try {
    cree = await creerJetonWidget(db, { organizationId: orgId, userId: user.id, nom: typeof nom === "string" ? nom : "", widgets: v.widgets });
  } catch (e) {
    if (e instanceof JetonWidgetRefuse) return { ok: false, error: e.message };
    throw e;
  }
  const origine = origineCrm();
  const url = urlEcran(cree.jeton, origine);
  let script: string | null = null;
  let kwgt: FormuleKwgt[] = [];
  try {
    script = genererScriptScriptable({ urlDonnees: url, origine, nom: typeof nom === "string" ? nom : "" });
    kwgt = formulesKwgt(url, v.widgets.map(titreDe));
  } catch (e) {
    journal.warn("[widgets.jeton] script non généré (adresse du CRM sans https ?)", (e as Error).message);
  }
  journal.info(`[widgets.jeton] lien ${cree.id} créé par ${user.id} (${v.widgets.length} widgets)`);
  return { ok: true, id: cree.id, url, script, kwgt, origine };
});

/** Mes liens actifs (jamais le jeton : il n'est pas gardé). */
export const listerLiensWidgets = action({ nom: "widgets.jetonsLister", roles: ROLES }, () => async (user) => {
  const { db, orgId } = await prismaOrg();
  const liens = await listerJetonsWidget(db, orgId, user.id);
  return {
    ok: true,
    liens: liens.map((l) => ({
      id: l.id,
      nom: l.nom,
      widgets: l.widgets.map(titreDe),
      creeLe: l.creeLe.toISOString(),
      dernierUsageLe: l.dernierUsageLe?.toISOString() ?? null,
    })),
  };
});

/** Révoque UN de mes liens (définitif : le widget du téléphone affichera « Lien invalide »). */
export const revoquerLienWidgets = action({ nom: "widgets.jetonRevoquer", roles: ROLES }, () => async (user, id: string) => {
  if (typeof id !== "string" || !id) return { ok: false, error: "Lien manquant." };
  const { db, orgId } = await prismaOrg();
  const ok = await revoquerJetonWidget(db, orgId, user.id, id);
  if (ok) journal.info(`[widgets.jeton] lien ${id} révoqué par ${user.id}`);
  return ok ? { ok: true } : { ok: false, error: "Lien introuvable ou déjà révoqué." };
});
