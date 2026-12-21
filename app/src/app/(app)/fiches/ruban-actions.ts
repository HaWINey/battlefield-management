"use server";

import { action, type ResultatAction } from "@/server/action";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { verifierLimite } from "@/lib/rate-limit";
import type { Prisma } from "@prisma/client";
import { validerDirect, type DirectJournal } from "@/lib/reekon/journal-direct";

/**
 * Journal BRUT des mesures prises au croquis (ruban Bluetooth en mode clavier, ou pavé au doigt).
 * La fiche garde la valeur retenue ; le journal garde chaque prise, d'où elle vient et ce qu'on en a
 * fait. Rien n'y est jamais modifié. Plan : (notes internes), § 1.1.
 */
const ROLES = ["ADMIN", "OFFICE"] as const;
const CLE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SOURCES = ["RUBAN", "LASER", "DOIGT"] as const;
const SUITES = ["RETENUE", "MOYENNE", "REMPLACE", "ILLISIBLE", "ANNULEE", "ESSAI"] as const;
const CIBLE = /^(plafond|essai|libre|mur:[\w-]{1,60}|element:[\w-]{1,60}:[a-zA-Z]{1,20})$/;

export interface MesureJournal {
  /** UUID créé sur l'appareil : un renvoi après une coupure ne crée pas de doublon. */
  cle: string;
  cible: string;
  mm: number | null;
  texteBrut?: string | null;
  source: (typeof SOURCES)[number];
  suite: (typeof SUITES)[number];
  appareil?: string | null;
  /** Instant de la prise sur l'appareil (ISO). */
  prisLe: string;
  /** Bluetooth direct (lot J) : champs exacts de l'outil. */
  direct?: DirectJournal | null;
}

/** Ajoute des prises au journal (50 au plus par envoi). `ficheId` null = écran d'essai du ruban. */
export const journaliserMesures = action({ nom: "fiches.mesures.journaliser", roles: [...ROLES] }, () => async (
  user,
  ficheId: string | null,
  entrees: MesureJournal[],
): Promise<ResultatAction & { recues?: number }> => {
  await exigerFonctionActive("fiches");
  if (!Array.isArray(entrees) || entrees.length === 0) return { ok: true, recues: 0 };
  if (entrees.length > 50) return { ok: false, error: "Trop de mesures dans un seul envoi (50 au plus)." };
  if (!verifierLimite(`ruban:journal:${user.id}`, 600, 3600_000).ok) return { ok: false, error: "Trop de mesures en peu de temps. Réessayez dans quelques minutes." };
  const { db } = await prismaOrg();
  if (ficheId !== null) {
    if (typeof ficheId !== "string") return { ok: false, error: "Envoi invalide." };
    if (!(await db.fichePiece.findUnique({ where: { id: ficheId }, select: { id: true } }))) return { ok: false, error: "Fiche introuvable." };
  }
  const maintenant = Date.now();
  const lignes = [];
  for (const e of entrees) {
    const mm = e.mm === null ? null : Number(e.mm);
    const prisLe = new Date(e.prisLe);
    if (
      !e || typeof e.cle !== "string" || !CLE.test(e.cle) || typeof e.cible !== "string" || !CIBLE.test(e.cible)
      || !SOURCES.includes(e.source) || !SUITES.includes(e.suite)
      || (mm !== null && (!Number.isInteger(mm) || mm < 0 || mm > 100_000))
      || Number.isNaN(prisLe.getTime())
    ) return { ok: false, error: "Mesure invalide dans l'envoi." };
    const direct = e.direct == null ? null : validerDirect(e.direct);
    if (e.direct != null && !direct) return { ok: false, error: "Mesure invalide dans l'envoi." };
    lignes.push({
      organizationId: await getOrgId(),
      ficheId,
      cible: e.cible,
      mm,
      texteBrut: typeof e.texteBrut === "string" ? e.texteBrut.slice(0, 80) : null,
      source: e.source,
      suite: e.suite,
      appareil: typeof e.appareil === "string" ? e.appareil.slice(0, 120) : null,
      prisParId: user.id,
      // Horloge d'appareil déréglée (plus d'un jour d'avance) : on garde l'heure du serveur.
      prisLe: prisLe.getTime() > maintenant + 86_400_000 ? new Date(maintenant) : prisLe,
      cleClient: e.cle,
      ...(direct ? {
        um: direct.um, genre: direct.genre, angleDeg: direct.angleDeg, reference: direct.reference, transport: "DIRECT",
        outilId: direct.outilId, mesureUuid: direct.mesureUuid, groupe: direct.groupe, lettre: direct.lettre,
        trame: direct.trame, detail: direct.detail as Prisma.InputJsonValue, enDirect: direct.enDirect,
      } : { transport: e.source === "DOIGT" ? null : "CLAVIER" }),
    });
  }
  const r = await db.mesurePrise.createMany({ data: lignes, skipDuplicates: true });
  return { ok: true, recues: r.count };
});
