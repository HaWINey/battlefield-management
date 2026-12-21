/**
 * Photos et notes que le CLIENT envoie (Messenger / Instagram par ChatbotX, MMS par Twilio) rangées dans sa fiche
 * (2026-11-22, demande de l'admin : Ginette a envoyé « Cuisine actuelle » + « Ce qu'on aimerait » en photos dans Messenger,
 * rien n'arrivait dans le CRM).
 *   - photos → Document (catégorie PHOTO) du lead, visibles dans ses fichiers ;
 *   - textes du client qui décrivent le projet → note (Activity) sur la fiche.
 * Chaque pièce n'est rangée qu'une fois (AppSetting « pieces-client:<source>:<id> »). Toujours « au mieux » :
 * une erreur ne bloque jamais la conversation.
 */
import { randomUUID } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { reglagesOrg } from "@/lib/reglages";
import { nouvelleCle, stockage } from "@/lib/storage";
import { journal } from "@/lib/journal";

const TAILLE_MAX = 20 * 1024 * 1024;
/** Délais du rangement après une réservation ou une demande : le client envoie souvent ses photos après. */
export const DELAIS_RANGEMENT_MIN = [5, 60, 24 * 60];
export const TYPE_JOB_RANGEMENT = "RANGER_PIECES_CLIENT";

const EXT: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/heic": ".heic", "image/gif": ".gif", "application/pdf": ".pdf" };

/** Une seule fois par pièce (vrai = première fois). */
async function premiereFois(cle: string): Promise<boolean> {
  return (await reglagesOrg()).creerSiAbsent(`pieces-client:${cle}`, new Date().toISOString());
}

/** Message du client qui vaut une note (pas un « ok », un emoji ni le message automatique du formulaire Facebook). */
export function estNoteUtile(texte: string): boolean {
  const t = texte.trim();
  if (t.length < 12) return false;
  if (/^hello!?\s+i filled out your form/i.test(t)) return false;
  if (/^(a attribué|a aimé|reacted|liked)/i.test(t)) return false;
  if (/^(merci|ok|parfait|oui|non)\b/i.test(t) && t.length < 25) return false;
  return true;
}

/** Range un fichier envoyé par le client dans les fichiers du lead. */
export async function rangerFichierClient(leadId: string, contenu: Buffer, mime: string, nom: string): Promise<string> {
  const { db, orgId } = await prismaOrg();
  const ext = EXT[mime.split(";")[0].trim().toLowerCase()] ?? "";
  const cle = await nouvelleCle(`clients-messagerie/${randomUUID()}${ext}`);
  await stockage().put(cle, contenu, mime, { sansEcrasement: true });
  const doc = await db.document.create({
    data: {
      organizationId: orgId,
      nom: `${nom}${ext}`,
      cheminFichier: cle,
      type: mime,
      taille: contenu.length,
      categorie: mime.startsWith("image/") ? "PHOTO" : "AUTRE",
      leadId,
    },
  });
  return doc.id;
}

async function telecharger(url: string, headers?: Record<string, string>): Promise<{ contenu: Buffer; mime: string } | null> {
  const rep = await fetch(url, { headers, signal: AbortSignal.timeout(30_000), redirect: "follow" });
  if (!rep.ok) throw new Error(`téléchargement ${rep.status}`);
  const contenu = Buffer.from(await rep.arrayBuffer());
  if (contenu.length === 0 || contenu.length > TAILLE_MAX) return null;
  return { contenu, mime: rep.headers.get("content-type")?.split(";")[0] || "application/octet-stream" };
}

function dateCourte(d: Date): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .format(d)
    .replace(/[^\d]+/g, "-")
    .replace(/-$/, "");
}

interface PieceJointeCbx {
  id?: string;
  fileType?: string;
  mimeType?: string;
  url?: string;
  fallbackUrl?: string;
  originPath?: string;
}
interface MessageCbxBrut {
  id: string;
  createdAt: string;
  messageType?: string;
  senderType?: string;
  type?: string;
  text?: string | null;
  deletedAt?: string | null;
  attachments?: PieceJointeCbx[];
}

/**
 * Lit les messages privés du client dans ChatbotX (par son téléphone et son courriel) et range ses photos et ses
 * notes dans la fiche du lead. Retourne ce qui a été ajouté.
 */
export async function rangerMessagerieDansFiche(leadId: string): Promise<{ photos: number; notes: number }> {
  const { db } = await prismaOrg();
  const lead = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, phone: true, contacts: { select: { email: true, telephone: true }, orderBy: { ordre: "asc" } } } });
  if (!lead) return { photos: 0, notes: 0 };
  const { identifiantsContact } = await import("@/lib/chatbot/fil-social");
  const { cbx } = await import("@/lib/mcp/outils-chatbot");
  const courriel = lead.contacts.find((c) => c.email)?.email ?? null;
  const ids = identifiantsContact(lead.phone ?? lead.contacts.find((c) => c.telephone)?.telephone ?? null, courriel);
  const vus = new Set<string>();
  const messages: MessageCbxBrut[] = [];
  for (const id of ids) {
    try {
      const r = await cbx<{ data?: MessageCbxBrut[] }>(`/v1/contacts/${encodeURIComponent(id)}/messages`, { query: { perPage: 50 } });
      for (const m of r?.data ?? []) if (!vus.has(m.id)) { vus.add(m.id); messages.push(m); }
    } catch (e) {
      if (!/404|introuvable|notFound/i.test((e as Error).message)) throw e;
    }
  }
  messages.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  let photos = 0;
  const notes: string[] = [];
  for (const m of messages) {
    if (m.deletedAt || m.messageType !== "incoming" || m.senderType !== "contact" || m.type === "comment") continue;
    for (const pj of m.attachments ?? []) {
      const url = pj.url || pj.fallbackUrl || pj.originPath;
      if (!pj.id || !url || !(pj.fileType === "image" || pj.mimeType?.startsWith("image/") || pj.mimeType === "application/pdf")) continue;
      if (!(await premiereFois(`cbx:${pj.id}`))) continue;
      try {
        const f = (await telecharger(url)) ?? (pj.originPath && pj.originPath !== url ? await telecharger(pj.originPath) : null);
        if (!f) continue;
        await rangerFichierClient(leadId, f.contenu, pj.mimeType || f.mime, `Messenger ${dateCourte(new Date(m.createdAt))} ${++photos}`);
      } catch (e) {
        journal.warn(`[pieces-client] photo ${pj.id} du lead ${leadId} non rangée`, (e as Error).message);
        await (await reglagesOrg()).supprimer(`pieces-client:cbx:${pj.id}`).catch(() => undefined);
      }
    }
    const texte = (m.text ?? "").trim();
    if (texte && estNoteUtile(texte) && (await premiereFois(`cbx-note:${m.id}`))) notes.push(`• ${texte.slice(0, 800)}`);
  }
  if (notes.length) {
    await db.activity.create({
      data: { organizationId: await getOrgId(), type: "NOTE", leadId, contenu: `💬 Le client a écrit sur Messenger / Instagram :\n${notes.join("\n")}` },
    });
  }
  if (photos) {
    await db.activity.create({
      data: { organizationId: await getOrgId(), type: "NOTE", leadId, contenu: `📷 ${photos} photo${photos > 1 ? "s" : ""} envoyée${photos > 1 ? "s" : ""} par le client sur Messenger / Instagram, rangée${photos > 1 ? "s" : ""} dans les fichiers du lead.` },
    });
  }
  return { photos, notes: notes.length };
}

/** Photos d'un MMS Twilio (texto avec images) rangées dans la fiche du lead. */
export async function rangerMmsDansFiche(leadId: string, sid: string, params: Record<string, string | undefined>): Promise<number> {
  const n = Number(params.NumMedia ?? "0") || 0;
  const auth = "Basic " + Buffer.from(`${process.env.TWILIO_ACCOUNT_SID ?? ""}:${process.env.TWILIO_AUTH_TOKEN ?? ""}`).toString("base64");
  let ranges = 0;
  for (let i = 0; i < n; i++) {
    const url = params[`MediaUrl${i}`];
    const type = params[`MediaContentType${i}`] ?? "";
    if (!url || !(type.startsWith("image/") || type === "application/pdf")) continue;
    if (!(await premiereFois(`mms:${sid}:${i}`))) continue;
    try {
      const f = await telecharger(url, { Authorization: auth });
      if (!f) continue;
      await rangerFichierClient(leadId, f.contenu, type || f.mime, `Texto ${dateCourte(new Date())} ${i + 1}`);
      ranges++;
    } catch (e) {
      journal.warn(`[pieces-client] MMS ${sid}/${i} du lead ${leadId} non rangé`, (e as Error).message);
      await (await reglagesOrg()).supprimer(`pieces-client:mms:${sid}:${i}`).catch(() => undefined);
    }
  }
  if (ranges) {
    const { db } = await prismaOrg();
    await db.activity.create({
      data: { organizationId: await getOrgId(), type: "NOTE", leadId, contenu: `📷 ${ranges} photo${ranges > 1 ? "s" : ""} reçue${ranges > 1 ? "s" : ""} par texto, rangée${ranges > 1 ? "s" : ""} dans les fichiers du lead.` },
    });
  }
  return ranges;
}

/** Planifie le rangement des pièces Messenger du lead (maintenant + plus tard : les photos arrivent souvent après). */
export async function planifierRangementMessagerie(leadId: string, maintenant = new Date()): Promise<void> {
  const { db, orgId } = await prismaOrg();
  for (const min of DELAIS_RANGEMENT_MIN) {
    await db.scheduledJob.create({
      data: { organizationId: orgId, type: TYPE_JOB_RANGEMENT, runAt: new Date(maintenant.getTime() + min * 60_000), status: "PENDING", payload: { leadId, step: `${min}min` } },
    });
  }
}

/** Job RANGER_PIECES_CLIENT. */
export async function traiterRangementMessagerie(job: { payload: unknown }): Promise<string> {
  const leadId = (job.payload as { leadId?: string })?.leadId;
  if (!leadId) return "saute";
  const r = await rangerMessagerieDansFiche(leadId);
  return `photos=${r.photos} notes=${r.notes}`;
}
