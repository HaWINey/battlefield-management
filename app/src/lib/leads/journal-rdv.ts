/**
 * Journal des rendez-vous : QUI a pris, déplacé ou annulé un RDV, et QUAND (2026-11-26).
 *
 * Avant, l'annulation d'un RDV ne laissait aucune trace : la visite du 1er déc. de Mélanie Essai a été annulée le
 * 26 nov. à 11 h 45 par le bouton « Effacer le RDV » de la fiche, sans que le CRM sache par qui. Chaque changement de
 * RDV écrit maintenant :
 *  - une note dans l'historique du lead (visible sur la fiche) : « ❌ RDV du mar. 1 déc. 17 h 30 annulé — par Alex Admin » ;
 *  - une entrée d'audit (AuditLog, entité LEAD) au nom de la personne, ou d'un acteur automatique (Alex, agent
 *    Messenger, client en ligne…).
 * « Au mieux » : une erreur de journal ne bloque jamais le changement de RDV.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit, type AuditUser } from "@/lib/audit";
import { journal } from "@/lib/journal";

export type QuoiRdv = "pris" | "deplace" | "annule";

/** Qui agit : une personne connectée (`user`), ou un acteur automatique nommé (`par`). */
export interface ActeurRdv {
  user?: AuditUser | null;
  par?: string | null;
}

const ICONE: Record<QuoiRdv, string> = { pris: "📅", deplace: "🔁", annule: "❌" };

/** « mar. 1 déc. 17 h 30 » (heure de Québec). */
export function quandRdv(d: Date): string {
  const jour = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "short", day: "numeric", month: "short" }).format(d);
  const heure = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(d)
    .replace(":", " h ")
    .replace(/ h 00$/, " h");
  return `${jour} ${heure}`;
}

export function nomActeur(a: ActeurRdv): string {
  return a.user?.name?.trim() || a.user?.email?.trim() || a.par?.trim() || "inconnu";
}

/** Texte de la note : « ❌ RDV du mar. 1 déc. 17 h 30 annulé — par Alex Admin ». */
export function texteJournalRdv(quoi: QuoiRdv, a: ActeurRdv, dates: { avant?: Date | null; apres?: Date | null }, detail?: string | null): string {
  const qui = nomActeur(a);
  const suite = detail?.trim() ? ` (${detail.trim()})` : "";
  if (quoi === "annule") return `${ICONE.annule} RDV${dates.avant ? ` du ${quandRdv(dates.avant)}` : ""} annulé — par ${qui}${suite}`;
  if (quoi === "deplace" && dates.avant && dates.apres)
    return `${ICONE.deplace} RDV déplacé du ${quandRdv(dates.avant)} au ${quandRdv(dates.apres)} — par ${qui}${suite}`;
  return `${ICONE.pris} RDV pris pour le ${dates.apres ? quandRdv(dates.apres) : "?"} — par ${qui}${suite}`;
}

/** Inscrit le changement de RDV dans l'historique du lead et dans l'audit. Ne jette jamais. */
export async function journaliserRdv(args: {
  leadId: string;
  quoi: QuoiRdv;
  acteur: ActeurRdv;
  avant?: Date | null;
  apres?: Date | null;
  detail?: string | null;
}): Promise<void> {
  const texte = texteJournalRdv(args.quoi, args.acteur, { avant: args.avant, apres: args.apres }, args.detail);
  try {
    const { db, orgId } = await prismaOrg();
    await db.activity.create({
      data: { organizationId: orgId, leadId: args.leadId, type: "NOTE", contenu: texte, userId: args.acteur.user?.id ?? null },
    });
  } catch (e) {
    journal.warn("[journal-rdv] note non écrite", (e as Error).message);
  }
  const user: AuditUser = args.acteur.user ?? { id: "", name: nomActeur(args.acteur) };
  await recordAudit({ entityType: "LEAD", entityId: args.leadId, action: "UPDATE", user: { ...user, id: user.id || (null as unknown as string) }, summary: texte });
}
