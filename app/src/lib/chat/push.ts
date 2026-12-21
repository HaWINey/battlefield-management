import { journal, ignorerErreur } from "@/lib/journal";
import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";

/**
 * Notifications du navigateur / téléphone (Web Push) — SANS contenu : on envoie une poussée VIDE,
 * signée VAPID (RFC 8292). Le service de poussée (Google, Apple, Mozilla) ne voit donc jamais le
 * message ; le service worker (`public/sw-chat.js`) va chercher l'aperçu au CRM avec la session
 * de l'appareil (`/api/chat/push/apercu`). Aucune dépendance ajoutée.
 *
 * Clés : VAPID_PUBLIC_KEY (65 octets, base64url) et VAPID_PRIVATE_KEY (32 octets, base64url) dans
 * le .env. Absentes → fonction inactive (aucune erreur), le reste du chat marche.
 */

const SERVICES_PERMIS = [
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
  "web.push.apple.com",
  "notify.windows.com",
];

/** L'adresse fournie par le navigateur est-elle bien celle d'un service de poussée connu ? (anti-SSRF) */
export function adressePushPermise(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && SERVICES_PERMIS.some((h) => u.hostname === h || u.hostname.endsWith("." + h));
  } catch {
    return false;
  }
}

export function clePubliquePush(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null;
}

let cache: { pub: string; cle: KeyObject } | null | undefined;
function cleVapid() {
  if (cache !== undefined) return cache;
  const pub = clePubliquePush();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) return (cache = null);
  try {
    const P = Buffer.from(pub, "base64url");
    if (P.length !== 65 || P[0] !== 4) throw new Error("VAPID_PUBLIC_KEY : 65 octets attendus");
    const cle = createPrivateKey({
      key: { kty: "EC", crv: "P-256", d: priv, x: P.subarray(1, 33).toString("base64url"), y: P.subarray(33).toString("base64url") },
      format: "jwk",
    });
    return (cache = { pub, cle });
  } catch (e) {
    journal.error("[chat] clés VAPID invalides — notifications téléphone désactivées :", (e as Error).message);
    return (cache = null);
  }
}

export function jetonVapid(audience: string, cle: KeyObject, maintenant = Date.now()): string {
  const b = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const corps = `${b({ typ: "JWT", alg: "ES256" })}.${b({ aud: audience, exp: Math.floor(maintenant / 1000) + 12 * 3600, sub: process.env.VAPID_SUBJECT || "mailto:info@exemple-construction.ca" })}`;
  return `${corps}.${sign("sha256", Buffer.from(corps), { key: cle, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

export async function notifierPush(userIds: string[]) {
  const v = cleVapid();
  if (!v || userIds.length === 0) return;
  // Abonnements de l'organisation active seulement (lot 6) : la notification part du contexte du message.
  const { db } = await prismaOrg();
  const abonnements = await db.pushAbonnement.findMany({ where: { userId: { in: userIds } }, select: { id: true, endpoint: true } });
  await Promise.all(
    abonnements.map(async (a) => {
      if (!adressePushPermise(a.endpoint)) return;
      try {
        const r = await fetch(a.endpoint, {
          method: "POST",
          headers: { TTL: "86400", Urgency: "high", "Content-Length": "0", Authorization: `vapid t=${jetonVapid(new URL(a.endpoint).origin, v.cle)}, k=${v.pub}` },
          signal: AbortSignal.timeout(10_000),
        });
        // Abonnement expiré ou retiré par le navigateur : on l'oublie.
        if (r.status === 404 || r.status === 410) await db.pushAbonnement.delete({ where: { id: a.id } }).catch(ignorerErreur("chat/push"));
        else if (!r.ok) journal.error(`[chat] push refusé (${r.status}) par ${new URL(a.endpoint).hostname}`);
      } catch (e) {
        journal.error("[chat] push injoignable :", (e as Error).message);
      }
    }),
  );
}
