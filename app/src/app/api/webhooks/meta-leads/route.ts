import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { importerLeadgen } from "@/lib/marketing/lead-ads-import";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { orgDeLaPageMeta } from "@/lib/organisation/canaux";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Webhook Meta Lead Ads.
 * - GET  : vérification de l'abonnement (hub.challenge) avec META_WEBHOOK_VERIFY_TOKEN
 * - POST : notification « leadgen » → on récupère le formulaire via Graph API
 *          puis on crée le lead (source PUBLICITE) + premier contact Jean.
 * Signature X-Hub-Signature-256 vérifiée avec META_APP_SECRET.
 */

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");
  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (mode === "subscribe" && expected && token === expected && challenge) {
    return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return NextResponse.json({ error: "Vérification refusée" }, { status: 403 });
}

function signatureValide(raw: string, header: string | null): boolean {
  const secret = process.env.META_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest("hex");
  const given = header.slice("sha256=".length);
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"));
}

interface LeadgenChange {
  field: string;
  value: { leadgen_id?: string; page_id?: string; form_id?: string; ad_id?: string; created_time?: number };
}

interface WebhookBody {
  object?: string;
  entry?: { id: string; time: number; changes?: LeadgenChange[] }[];
}

async function _POST(request: Request) {
  const raw = await request.text();
  if (!signatureValide(raw, request.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Signature invalide" }, { status: 401 });
  }

  let body: WebhookBody;
  try {
    body = JSON.parse(raw) as WebhookBody;
  } catch {
    return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  }
  if (body.object !== "page") return NextResponse.json({ ok: true, ignored: true });

  const ids: { leadgenId: string; pageId: string | null }[] = [];
  for (const entry of body.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      if (ch.field === "leadgen" && ch.value?.leadgen_id) ids.push({ leadgenId: ch.value.leadgen_id, pageId: ch.value.page_id ?? entry.id ?? null });
    }
  }

  // Traitement séquentiel (rarement plus d'un lead par appel) ; Meta réessaie si on ne répond pas 200.
  // Chaque lead est traité DANS l'organisation de sa page (canaux.ts) ; page absente, non approuvée ou inconnue → ignoré
  // (200 neutre, journalisé), jamais « par défaut chez Exemple » (lot 11).
  const results: { leadgenId: string; leadId?: string; skipped?: string; error?: string }[] = [];
  for (const { leadgenId, pageId } of ids) {
    try {
      const org = await orgDeLaPageMeta(pageId);
      if (!org) {
        journal.warn("[meta-leads] page non liée ou non approuvée, lead ignoré :", pageId ?? "?", leadgenId);
        results.push({ leadgenId, skipped: "page non liée" });
        continue;
      }
      // Le nom de la personne reste dans le CRM (pas dans la réponse renvoyée à Meta).
      const r = await avecOrganisation(org, () => importerLeadgen(leadgenId));
      results.push({ leadgenId: r.leadgenId, leadId: r.leadId, ...(r.skipped ? { skipped: r.skipped } : {}) });
    } catch (e) {
      journal.error("[meta-leads]", leadgenId, (e as Error).message);
      results.push({ leadgenId, error: (e as Error).message.slice(0, 200) });
    }
  }
  // Un lead NON importé (lecture Graph refusée, base indisponible…) → 500 : Meta renvoie la notification (jusqu'à ~36 h).
  // Avant, on répondait 200 et le lead était perdu (France Essai, 2026-11-19). Les leads déjà importés sont sautés
  // au renvoi (idempotence) ; le rattrapage horaire (lib/marketing/rattrapage-leads-meta.ts) reste le filet.
  if (results.some((r) => r.error)) return NextResponse.json({ ok: false, results }, { status: 500 });
  return NextResponse.json({ ok: true, results });
}

export async function POST(a0: Parameters<typeof _POST>[0]) {
  return _POST(a0);
}
