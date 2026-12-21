/**
 * « En route » : texto au client quand l'équipe part vers chez lui (chantier ou rendez-vous), avec l'heure d'arrivée
 * approximative. Déclenché par une personne (bouton), jamais automatiquement. Aucun prix. Pas deux fois en 20 minutes.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { textoSansMontant } from "@/lib/courriel/transactionnels";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";

export const MINUTES_EN_ROUTE = [5, 10, 15, 20, 30, 45, 60] as const;
const DELAI_ANTI_DOUBLE_MS = 20 * 60_000;
const MARQUE = "🚗 En route";

const heureQuebec = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "numeric", minute: "2-digit", hour12: false }).format(d).replace(":", " h ");

/** Texte du texto. Fonction PURE (testée). */
export function texteEnRoute(o: { prenom: string; entreprise: string; minutes: number; maintenant: Date }): string {
  const arrivee = new Date(o.maintenant.getTime() + o.minutes * 60_000);
  return textoSansMontant(`Bonjour ${o.prenom} ! Ici ${o.entreprise} : nous sommes en route vers chez vous. Arrivée prévue vers ${heureQuebec(arrivee)} (dans environ ${o.minutes} minutes). À tout de suite !`);
}

const prenomDe = (nom: string | null | undefined) => (nom ?? "").trim().split(/\s+/)[0] || "";
const minutesValides = (m: unknown): number | null => (typeof m === "number" && Number.isFinite(m) && m >= 1 && m <= 180 ? Math.round(m) : null);

export type ResultatEnRoute = { ok: true; a: string; texte: string } | { ok: false; error: string };

/** Vers un chantier : texto au client du projet. */
export async function enRouteVersProjet(projectId: string, minutes: number, par: { id: string; nom: string | null }): Promise<ResultatEnRoute> {
  const m = minutesValides(minutes);
  if (!m) return { ok: false, error: "Nombre de minutes invalide." };
  const { db, orgId } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id: projectId }, select: { name: true, client: { select: { name: true, phone: true } }, lead: { select: { optOut: true } } } });
  if (!p) return { ok: false, error: "Projet introuvable." };
  if (!p.client.phone) return { ok: false, error: "Ce client n'a pas de téléphone dans sa fiche." };
  if (p.lead?.optOut) return { ok: false, error: "Ce client ne veut plus recevoir de textos." };
  const recent = await db.activity.findFirst({ where: { projectId, contenu: { startsWith: MARQUE }, createdAt: { gte: new Date(Date.now() - DELAI_ANTI_DOUBLE_MS) } }, select: { id: true } });
  if (recent) return { ok: false, error: "Un texto « en route » est déjà parti pour ce chantier il y a moins de 20 minutes." };
  const texte = texteEnRoute({ prenom: prenomDe(p.client.name) || "bonjour", entreprise: (await getIdentite()).nom, minutes: m, maintenant: new Date() });
  const { startChat } = await import("@/lib/sms");
  try {
    await startChat(p.client.phone, texte, { categorie: "CLIENT_TRANSACTION", source: "en route (chantier)" });
  } catch (e) {
    if (estEnvoiRefuse(e)) return { ok: false, error: e.message };
    throw e;
  }
  await db.activity.create({ data: { organizationId: orgId, type: "NOTE", contenu: `${MARQUE} : texto au client (${p.client.name}), arrivée dans environ ${m} min${par.nom ? ` — ${par.nom}` : ""}.`, projectId, userId: par.id } });
  return { ok: true, a: p.client.name, texte };
}

/** Vers un rendez-vous : texto au lead (il paraît dans sa conversation). */
export async function enRouteVersLead(leadId: string, minutes: number): Promise<ResultatEnRoute> {
  const m = minutesValides(minutes);
  if (!m) return { ok: false, error: "Nombre de minutes invalide." };
  const { db, orgId } = await prismaOrg();
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, title: true, phone: true, optOut: true, contacts: { select: { nom: true, telephone: true }, orderBy: { ordre: "asc" }, take: 1 } } });
  if (!lead) return { ok: false, error: "Lead introuvable." };
  const tel = lead.phone ?? lead.contacts[0]?.telephone ?? null;
  if (!tel) return { ok: false, error: "Ce lead n'a pas de téléphone." };
  if (lead.optOut) return { ok: false, error: "Cette personne ne veut plus recevoir de textos." };
  const recent = await db.leadMessage.findFirst({ where: { leadId, direction: "OUTBOUND", body: { contains: "nous sommes en route" }, createdAt: { gte: new Date(Date.now() - DELAI_ANTI_DOUBLE_MS) } }, select: { id: true } });
  if (recent) return { ok: false, error: "Un texto « en route » est déjà parti il y a moins de 20 minutes." };
  const nom = lead.contacts[0]?.nom || lead.title;
  const texte = texteEnRoute({ prenom: prenomDe(nom) || "bonjour", entreprise: (await getIdentite()).nom, minutes: m, maintenant: new Date() });
  const { startChat } = await import("@/lib/sms");
  try {
    await startChat(tel, texte, { categorie: "CLIENT_TRANSACTION", leadId, source: "en route (rendez-vous)" });
  } catch (e) {
    if (estEnvoiRefuse(e)) return { ok: false, error: e.message };
    throw e;
  }
  await db.leadMessage.create({ data: { organizationId: orgId, leadId, channel: "SMS", direction: "OUTBOUND", body: texte, aiGenerated: false } });
  return { ok: true, a: nom, texte };
}
