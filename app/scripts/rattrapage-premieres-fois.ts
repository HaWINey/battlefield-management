/**
 * L4-01 — Rattrapage des dates des « premières fois » pour les lignes d'avant la migration 20261216230000_premieres_fois.
 *
 *   scripts/crm-script.sh app/scripts/rattrapage-premieres-fois.ts                # APERÇU (défaut) : compte, n'écrit RIEN
 *   scripts/crm-script.sh app/scripts/rattrapage-premieres-fois.ts --appliquer    # écrit les dates
 *   options : --org=<organizationId> (une seule entreprise) ; --detail (une ligne par devis / lead)
 *
 * Règles (une organisation à la fois, organizationId explicite partout) :
 *  - Quote.premierEnvoiLe = la plus ancienne de : audits du devis « Soumission envoyée au client … » ou « Statut : … → Envoyé »,
 *    Soumission.envoyeeAt (date du DERNIER envoi : sert seulement à défaut d'audit plus ancien). Brouillons exclus.
 *    Aucune preuve (vieux devis sans audit) : laissé null (« date inconnue », exclu des médianes).
 *  - Lead.premierAppelLe = première Activity type APPEL du lead.
 *  - Lead.premierContactLe = premier LeadMessage OUTBOUND du lead (tout canal, IA comprise).
 * Écriture conditionnelle (`… IS NULL`) : une date déjà posée par le CRM n'est jamais remplacée ; relancer est sans effet.
 * Écrit seulement les 3 colonnes neuves. Retour : UPDATE … SET <colonne> = NULL (ou le DROP COLUMN de la migration).
 */
import { PrismaClient } from "@prisma/client";
import { auditEstUnEnvoi, premiereDate } from "../src/lib/leads/premieres-fois";

const arg = (nom: string) => process.argv.find((a) => a.startsWith(`--${nom}=`))?.split("=")[1];
const drapeau = (nom: string) => process.argv.includes(`--${nom}`);

const quand = (d: Date) =>
  new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

async function main() {
  const appliquer = drapeau("appliquer");
  const detail = drapeau("detail");
  const seule = arg("org");
  const prisma = new PrismaClient();
  const ecrire = (s: string) => process.stdout.write(s + "\n");
  try {
    const orgs = await prisma.organization.findMany({ where: seule ? { id: seule } : {}, select: { id: true, nom: true }, orderBy: { createdAt: "asc" } });
    ecrire(appliquer ? "APPLICATION" : "APERÇU (rien n'est écrit ; --appliquer pour écrire)");
    for (const org of orgs) {
      const organizationId = org.id;
      ecrire(`\n=== ${org.nom} (${organizationId}) ===`);

      // ── Quote.premierEnvoiLe ────────────────────────────────────────────────
      const devis = await prisma.quote.findMany({
        where: { organizationId, premierEnvoiLe: null, status: { not: "BROUILLON" } },
        select: { id: true, numero: true, status: true, brouillonAnnuleLe: true },
      });
      const ids = devis.map((q) => q.id);
      const [audits, soums] = ids.length
        ? await Promise.all([
            prisma.auditLog.findMany({ where: { organizationId, entityType: "QUOTE", entityId: { in: ids } }, select: { entityId: true, summary: true, createdAt: true } }),
            prisma.soumission.findMany({ where: { organizationId, quoteId: { in: ids }, envoyeeAt: { not: null } }, select: { quoteId: true, envoyeeAt: true } }),
          ])
        : [[], []];
      const preuves = new Map<string, Date[]>();
      const ajouter = (id: string | null, d: Date | null) => {
        if (!id || !d) return;
        const arr = preuves.get(id) ?? [];
        arr.push(d);
        preuves.set(id, arr);
      };
      for (const a of audits) if (auditEstUnEnvoi(a.summary)) ajouter(a.entityId, a.createdAt);
      for (const s of soums) ajouter(s.quoteId, s.envoyeeAt);
      let envois = 0, inconnus = 0;
      for (const q of devis) {
        const d = premiereDate(preuves.get(q.id) ?? []);
        if (!d) {
          inconnus++;
          if (detail) ecrire(`  ? ${q.numero} (${q.status}${q.brouillonAnnuleLe ? ", brouillon annulé" : ""}) : aucune preuve d'envoi, laissé vide`);
          continue;
        }
        envois++;
        if (detail) ecrire(`  • ${q.numero} : premier envoi ${quand(d)}`);
        if (appliquer) await prisma.quote.updateMany({ where: { id: q.id, organizationId, premierEnvoiLe: null }, data: { premierEnvoiLe: d } });
      }
      ecrire(`Soumissions : ${envois} date(s) de premier envoi${appliquer ? " écrite(s)" : " à écrire"}, ${inconnus} sans preuve (laissées vides)`);

      // ── Lead.premierAppelLe / premierContactLe ──────────────────────────────
      const [appels, contacts] = await Promise.all([
        prisma.activity.groupBy({ by: ["leadId"], where: { organizationId, type: "APPEL", leadId: { not: null }, lead: { premierAppelLe: null } }, _min: { createdAt: true } }),
        prisma.leadMessage.groupBy({ by: ["leadId"], where: { organizationId, direction: "OUTBOUND", lead: { premierContactLe: null } }, _min: { createdAt: true } }),
      ]);
      let nAppels = 0, nContacts = 0;
      for (const a of appels) {
        const d = a._min.createdAt;
        if (!a.leadId || !d) continue;
        nAppels++;
        if (detail) ecrire(`  ☎ lead ${a.leadId} : premier appel ${quand(d)}`);
        if (appliquer) await prisma.lead.updateMany({ where: { id: a.leadId, organizationId, premierAppelLe: null }, data: { premierAppelLe: d } });
      }
      for (const c of contacts) {
        const d = c._min.createdAt;
        if (!d) continue;
        nContacts++;
        if (detail) ecrire(`  ✉ lead ${c.leadId} : premier contact ${quand(d)}`);
        if (appliquer) await prisma.lead.updateMany({ where: { id: c.leadId, organizationId, premierContactLe: null }, data: { premierContactLe: d } });
      }
      ecrire(`Leads : ${nAppels} premier(s) appel(s), ${nContacts} premier(s) contact(s)${appliquer ? " écrits" : " à écrire"}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  process.stderr.write(`Échec : ${(e as Error).stack ?? e}\n`);
  process.exit(1);
});
