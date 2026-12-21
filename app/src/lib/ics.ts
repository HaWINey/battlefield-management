import { randomBytes } from "crypto";
import { prismaPlateforme } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { idReglage } from "@/lib/reglages";
import { secretValide } from "@/lib/securite/secret";
import type { Identite } from "@/lib/organisation/identite";
import { partiesQuebec } from "@/lib/fuseau-quebec";

/** Clé du réglage (AppSetting, par organisation) qui porte le jeton du flux iCal. */
export const CLE_JETON_CALENDRIER = "calendar_token";

function icsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Jour civil à Québec, au format iCal « AAAAMMJJ » (événements journée entière, VALUE=DATE). */
function icsJourQuebec(d: Date): string {
  const q = partiesQuebec(d);
  return `${q.annee}${String(q.mois).padStart(2, "0")}${String(q.jour).padStart(2, "0")}`;
}

function escapeIcs(s: string): string {
  return (s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

export interface IcsEvent {
  uid: string;
  start: Date;
  durationMin: number;
  summary: string;
  location?: string | null;
  description?: string | null;
  /**
   * Journée(s) entière(s) (congé, vacances) : start = minuit de Québec du premier jour, durée jusqu'au minuit qui suit le
   * dernier jour. Écrit en VALUE=DATE (L2A-16) : avec des heures, l'agenda abonné l'affichait de minuit à minuit.
   */
  journeeEntiere?: boolean;
}

/**
 * Construit un calendrier iCal (RFC 5545) à partir d'événements. Suffixe des UID = site sans son extension
 * (ex. « exemple.ca » → « @exemple ») : il doit rester STABLE, sinon les agendas abonnés dupliquent les RDV.
 */
export function buildIcs(events: IcsEvent[], identite: Pick<Identite, "nom" | "site">, calName = `${identite.nom} — RDV`): string {
  const now = icsDate(new Date());
  const suffixeUid = (identite.site ?? "").replace(/\.[a-z]+$/i, "") || "crm";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${identite.nom.replace(/[/\r\n]/g, " ")}//CRM//FR`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcs(calName)}`,
    "X-WR-TIMEZONE:America/Toronto",
  ];
  for (const e of events) {
    const end = new Date(e.start.getTime() + e.durationMin * 60000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@${suffixeUid}`,
      `DTSTAMP:${now}`,
      ...(e.journeeEntiere
        ? [`DTSTART;VALUE=DATE:${icsJourQuebec(e.start)}`, `DTEND;VALUE=DATE:${icsJourQuebec(end.getTime() > e.start.getTime() ? end : new Date(e.start.getTime() + 86_400_000))}`]
        : [`DTSTART:${icsDate(e.start)}`, `DTEND:${icsDate(end)}`]),
      `SUMMARY:${escapeIcs(e.summary)}`,
    );
    if (e.location) lines.push(`LOCATION:${escapeIcs(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeIcs(e.description)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

/** Jeton du flux iCal de l'organisation active (créé une fois, AppSetting « calendar_token » de l'organisation). */
export async function getCalendarToken(): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const existing = await db.appSetting.findUnique({ where: idReglage(orgId, CLE_JETON_CALENDRIER) });
  if (existing) return existing.value;
  const token = randomBytes(18).toString("hex");
  await db.appSetting.create({ data: { organizationId: orgId, key: CLE_JETON_CALENDRIER, value: token } });
  return token;
}

/**
 * Nouveau jeton du flux iCal (L2A-16) : l'ancienne adresse cesse aussitôt de fonctionner (fuite d'adresse). Les
 * agendas abonnés doivent se réabonner avec la nouvelle. Même réglage, aucune colonne nouvelle.
 */
export async function regenererCalendarToken(): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const token = randomBytes(18).toString("hex");
  await db.appSetting.upsert({
    where: idReglage(orgId, CLE_JETON_CALENDRIER),
    update: { value: token },
    create: { organizationId: orgId, key: CLE_JETON_CALENDRIER, value: token },
  });
  return token;
}

/**
 * Organisation dont le jeton iCal est `token` (route publique /api/calendar/<jeton>, sans session) ;
 * null = aucun. Lecture de PLATEFORME (toutes les organisations), comparaison à temps constant.
 */
export async function orgDuJetonCalendrier(token: string): Promise<string | null> {
  const lignes = await prismaPlateforme.$queryRaw<{ organizationId: string; value: string }[]>`
    SELECT "organizationId", value FROM "AppSetting" WHERE key = ${CLE_JETON_CALENDRIER}`;
  return lignes.find((l) => secretValide(token, l.value))?.organizationId ?? null;
}
