/**
 * Widgets (vague 18) — LIENS DE WIDGETS pour l'écran d'accueil d'un téléphone (Scriptable sur iPhone, KWGT sur Android).
 *
 * Le jeton (32 octets aléatoires, base64url) n'est montré qu'UNE fois, à la création ; la base ne garde que son empreinte
 * SHA-256. Il ne donne QUE la lecture des widgets enregistrés dessus (au plus 6), pour CET utilisateur dans CETTE
 * organisation. Refusé si : révoqué, compte désactivé, plus membre actif de l'organisation (rôle relu dans Membership,
 * comme le connecteur MCP), rôle sans widget, organisation suspendue ou fermée.
 * Sans session : l'organisation vient de la LIGNE trouvée (lib/organisation/ligne.ts), jamais d'un repli implicite.
 */
import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { orgDeLigne } from "@/lib/organisation/ligne";
import { organisationDisponible } from "@/lib/organisation/statut";
import { secretsEgaux } from "@/lib/securite/secret";
import { ignorerErreur } from "@/lib/journal";
import type { TailleWidget, WidgetPose } from "./types";

export const MAX_WIDGETS_JETON = 6;
export const MAX_JETONS_ACTIFS = 10;
/** Rôles sans widget (même liste que ROLES_SANS_WIDGET du registre, recopiée pour ne pas charger les catalogues ici). */
const ROLES_REFUSES: readonly Role[] = ["SOUS_TRAITANT", "VENDEUR_PAP"];
const TAILLES: readonly TailleWidget[] = ["petit", "moyen", "grand"];
/** 32 octets en base64url = 43 caractères. */
const FORMAT = /^[A-Za-z0-9_-]{43}$/;
/** Le dernier usage n'est réécrit qu'une fois par 10 min (le widget relit toutes les minutes au plus). */
const USAGE_MS = 10 * 60_000;

export const genererJeton = (): string => randomBytes(32).toString("base64url");
export const empreinteJeton = (jeton: string): string => createHash("sha256").update(jeton, "utf8").digest("hex");
export const jetonBienForme = (jeton: unknown): jeton is string => typeof jeton === "string" && FORMAT.test(jeton);

/** Poses venues d'un formulaire ou de la base : forme vérifiée, au plus 6, clés uniques. Le reste est écarté. */
export function nettoyerPoses(v: unknown): WidgetPose[] {
  if (!Array.isArray(v)) return [];
  const vues = new Set<string>();
  const out: WidgetPose[] = [];
  for (const p of v) {
    if (!p || typeof p !== "object") continue;
    const o = p as Record<string, unknown>;
    const widgetId = typeof o.widgetId === "string" ? o.widgetId.trim() : "";
    if (!/^[a-z]+\.[a-z0-9-]+$/.test(widgetId)) continue;
    const cle = typeof o.cle === "string" && o.cle.trim() ? o.cle.trim().slice(0, 60) : `${widgetId}-${out.length + 1}`;
    if (vues.has(cle)) continue;
    vues.add(cle);
    const taille = TAILLES.includes(o.taille as TailleWidget) ? (o.taille as TailleWidget) : "petit";
    const options: Record<string, string | number | boolean> = {};
    if (o.options && typeof o.options === "object" && !Array.isArray(o.options)) {
      for (const [k, val] of Object.entries(o.options as Record<string, unknown>).slice(0, 20)) {
        if (typeof val === "string") options[k] = val.slice(0, 200);
        else if (typeof val === "number" && Number.isFinite(val)) options[k] = val;
        else if (typeof val === "boolean") options[k] = val;
      }
    }
    const titre = typeof o.titre === "string" && o.titre.trim() ? o.titre.trim().slice(0, 60) : undefined;
    out.push({ cle, widgetId, taille, options, ...(titre ? { titre } : {}) });
    if (out.length >= MAX_WIDGETS_JETON) break;
  }
  return out;
}

export class JetonWidgetRefuse extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JetonWidgetRefuse";
  }
}

/** Crée un lien. `db` = client de l'organisation. Le jeton en clair n'est rendu qu'ici. */
export async function creerJetonWidget(
  db: PrismaClient,
  e: { organizationId: string; userId: string; nom: string; widgets: unknown },
): Promise<{ id: string; jeton: string }> {
  const widgets = nettoyerPoses(e.widgets);
  if (!widgets.length) throw new JetonWidgetRefuse("Choisissez au moins un widget.");
  const actifs = await db.jetonWidget.count({ where: { organizationId: e.organizationId, userId: e.userId, revoqueLe: null } });
  if (actifs >= MAX_JETONS_ACTIFS) throw new JetonWidgetRefuse(`Au plus ${MAX_JETONS_ACTIFS} liens actifs : révoquez-en un d'abord.`);
  const jeton = genererJeton();
  const ligne = await db.jetonWidget.create({
    data: {
      organizationId: e.organizationId,
      userId: e.userId,
      nom: (e.nom ?? "").trim().slice(0, 60) || "Mon téléphone",
      empreinte: empreinteJeton(jeton),
      widgets: widgets as unknown as object,
    },
    select: { id: true },
  });
  return { id: ligne.id, jeton };
}

export interface JetonListe {
  id: string;
  nom: string;
  widgets: WidgetPose[];
  creeLe: Date;
  dernierUsageLe: Date | null;
}

/** Liens ACTIFS de l'utilisateur (jamais le jeton : seule l'empreinte existe en base, et elle n'est pas rendue). */
export async function listerJetonsWidget(db: PrismaClient, organizationId: string, userId: string): Promise<JetonListe[]> {
  const l = await db.jetonWidget.findMany({
    where: { organizationId, userId, revoqueLe: null },
    select: { id: true, nom: true, widgets: true, creeLe: true, dernierUsageLe: true },
    orderBy: { creeLe: "desc" },
    take: 50,
  });
  return l.map((j) => ({ ...j, widgets: nettoyerPoses(j.widgets) }));
}

/** Révoque UN lien de l'utilisateur (définitif). false = introuvable ou déjà révoqué. */
export async function revoquerJetonWidget(db: PrismaClient, organizationId: string, userId: string, id: string, maintenant = new Date()): Promise<boolean> {
  const r = await db.jetonWidget.updateMany({ where: { id, organizationId, userId, revoqueLe: null }, data: { revoqueLe: maintenant } });
  return r.count > 0;
}

export interface JetonVerifie {
  jetonId: string;
  nom: string;
  organizationId: string;
  utilisateur: { id: string; role: Role; nom: string | null; resourceId: string | null };
  widgets: WidgetPose[];
}

export type VerificationJeton = { ok: true; jeton: JetonVerifie } | { ok: false; raison: "inconnu" | "indisponible" };

/**
 * Vérifie un jeton reçu sans session. « inconnu » couvre aussi révoqué / compte désactivé / plus membre : la route
 * répond la même chose (404 sans détail) pour ne rien révéler.
 */
export async function verifierJetonWidget(jeton: unknown, maintenant = new Date()): Promise<VerificationJeton> {
  if (!jetonBienForme(jeton)) return { ok: false, raison: "inconnu" };
  const empreinte = empreinteJeton(jeton);
  const organizationId = await orgDeLigne("JetonWidget", "empreinte", empreinte);
  if (!organizationId) return { ok: false, raison: "inconnu" };
  if (!(await organisationDisponible(organizationId))) return { ok: false, raison: "indisponible" };

  const db = prismaPourOrg(prisma, organizationId);
  const ligne = await db.jetonWidget.findFirst({
    where: { empreinte },
    select: { id: true, nom: true, userId: true, empreinte: true, widgets: true, revoqueLe: true, dernierUsageLe: true },
  });
  if (!ligne || !secretsEgaux(ligne.empreinte, empreinte) || ligne.revoqueLe) return { ok: false, raison: "inconnu" };

  // Compte relu à CHAQUE appel : actif, membre actif de CETTE organisation ; le rôle qui compte est celui du Membership.
  const u = await prisma.user.findUnique({
    where: { id: ligne.userId },
    select: { id: true, name: true, active: true, memberships: { where: { organizationId, actif: true }, select: { role: true } } },
  });
  const role = u?.memberships[0]?.role;
  if (!u || !u.active || !role || ROLES_REFUSES.includes(role)) return { ok: false, raison: "inconnu" };

  const ressource = await db.resource.findFirst({ where: { userId: u.id }, select: { id: true } }).catch(() => null);

  if (!ligne.dernierUsageLe || maintenant.getTime() - ligne.dernierUsageLe.getTime() > USAGE_MS) {
    await db.jetonWidget.update({ where: { id: ligne.id }, data: { dernierUsageLe: maintenant } }).catch(ignorerErreur("widgets.jeton"));
  }

  return {
    ok: true,
    jeton: {
      jetonId: ligne.id,
      nom: ligne.nom,
      organizationId,
      utilisateur: { id: u.id, role, nom: u.name ?? null, resourceId: ressource?.id ?? null },
      widgets: nettoyerPoses(ligne.widgets),
    },
  };
}
