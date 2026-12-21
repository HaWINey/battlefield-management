/**
 * L1-10 — en-têtes de désabonnement en un clic (RFC 8058) dans buildMimeMessage : présents seulement quand on les
 * demande (campagnes, infolettre), jamais pour un courriel ordinaire ; le corps base64 reste intact.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: { appSetting: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() } } }));

import { buildMimeMessage, lireCourrielsRecus, type LecteurGmail } from "@/lib/gmail";

const base = { to: "julie@exemple.ca", subject: "Printemps — offre", html: "<p>Bonjour Julie</p>", from: "info@exemple.ca", fromName: "Entreprise" };
const entetes = (raw: string) => raw.split("\r\n\r\n")[0];

describe("buildMimeMessage — List-Unsubscribe", () => {
  it("campagne : List-Unsubscribe + List-Unsubscribe-Post dans l'en-tête, avant le corps", () => {
    const lien = "https://crm.test/api/public/desabonner?t=destinataire&id=d1&s=abc123";
    const raw = buildMimeMessage({ ...base, listUnsubscribe: lien });
    const h = entetes(raw);
    expect(h).toContain(`List-Unsubscribe: <${lien}>`);
    expect(h).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
    expect(h).toContain("MIME-Version: 1.0");
    // Le HTML reste encodé en base64, intact.
    expect(raw).toContain(Buffer.from(base.html, "utf8").toString("base64"));
  });

  it("courriel ordinaire (transactionnel) : aucun en-tête de désabonnement", () => {
    expect(buildMimeMessage(base)).not.toMatch(/List-Unsubscribe/);
  });

  it("adresse non https ou qui casserait l'en-tête : ignorée", () => {
    expect(buildMimeMessage({ ...base, listUnsubscribe: "http://crm.test/x" })).not.toMatch(/List-Unsubscribe/);
    expect(buildMimeMessage({ ...base, listUnsubscribe: "https://crm.test/x\r\nBcc: pirate@x.y" })).not.toMatch(/List-Unsubscribe|Bcc/);
  });
});

// L2B-41 : faux client Gmail — `n` messages, 1 par minute après DEPART, rendus du plus récent au plus ancien par pages.
const DEPART = Date.UTC(2026, 11, 3, 5, 0, 0);
function fauxGmail(n: number, parPage: number, o: { echecA?: string } = {}) {
  const ids = Array.from({ length: n }, (_, i) => `m${String(i).padStart(3, "0")}`).reverse();
  const recuMs = (id: string) => DEPART + (Number(id.slice(1)) + 1) * 60_000;
  const appels = { list: 0, metadata: 0, full: 0 };
  const client: LecteurGmail = {
    users: {
      messages: {
        list: async ({ pageToken }) => {
          appels.list++;
          const debut = pageToken ? Number(pageToken) : 0;
          const suite = debut + parPage < ids.length ? String(debut + parPage) : null;
          return { data: { messages: ids.slice(debut, debut + parPage).map((id) => ({ id })), nextPageToken: suite } };
        },
        get: async ({ id, format }) => {
          if (id === o.echecA) throw new Error("Quota exceeded");
          if (format === "full") {
            appels.full++;
            return { data: { payload: { mimeType: "text/plain", body: { data: Buffer.from(`corps ${id}`).toString("base64url") } } } };
          }
          appels.metadata++;
          return { data: { internalDate: String(recuMs(id)), payload: { headers: [{ name: "From", value: `Client <c-${id}@exemple.ca>` }, { name: "Subject", value: `Sujet ${id}` }] } } };
        },
      },
    },
  };
  return { client, appels, recuMs };
}

describe("lireCourrielsRecus — pagination (L2B-41)", () => {
  it("120 messages sur 3 pages → 120 vus, du plus ancien au plus récent, curseur = dernier traité", async () => {
    const { client, appels, recuMs } = fauxGmail(120, 50);
    const r = await lireCourrielsRecus(client, DEPART, () => true);
    expect(appels.list).toBe(3);
    expect(r.messages).toHaveLength(120);
    expect(r.messages[0].gmailId).toBe("m000");
    expect(r.messages[119].gmailId).toBe("m119");
    expect(r.messages[5].corps).toBe("corps m005");
    expect(r.plusRecentMs).toBe(recuMs("m119"));
    expect(r.complet).toBe(true);
  });

  it("plafond atteint : les plus anciens d'abord, curseur arrêté au dernier examiné, la suite au passage suivant", async () => {
    const { client, recuMs } = fauxGmail(120, 50);
    const r = await lireCourrielsRecus(client, DEPART, () => true, 40);
    expect(r.messages.map((m) => m.gmailId)).toEqual(Array.from({ length: 40 }, (_, i) => `m${String(i).padStart(3, "0")}`));
    expect(r.plusRecentMs).toBe(recuMs("m039"));
    expect(r.complet).toBe(false);
    const suite = await lireCourrielsRecus(fauxGmail(120, 50).client, r.plusRecentMs, () => true, 500);
    expect(suite.messages).toHaveLength(80);
    expect(suite.messages[0].gmailId).toBe("m040");
  });

  it("messages écartés par garder : examinés (curseur avancé) sans télécharger le corps", async () => {
    const { client, appels, recuMs } = fauxGmail(10, 50);
    const r = await lireCourrielsRecus(client, DEPART, (de) => de === "c-m003@exemple.ca");
    expect(r.messages.map((m) => m.gmailId)).toEqual(["m003"]);
    expect(appels.full).toBe(1);
    expect(r.plusRecentMs).toBe(recuMs("m009"));
  });

  it("erreur Gmail en cours de route (quota) : rend ce qui précède, curseur juste avant le message en échec", async () => {
    const { client, recuMs } = fauxGmail(10, 50, { echecA: "m006" });
    const r = await lireCourrielsRecus(client, DEPART, () => true);
    expect(r.messages).toHaveLength(6);
    expect(r.plusRecentMs).toBe(recuMs("m005"));
    expect(r.complet).toBe(false);
  });

  it("erreur dès le premier message : levée (rien n'avance)", async () => {
    const { client } = fauxGmail(10, 50, { echecA: "m000" });
    await expect(lireCourrielsRecus(client, DEPART, () => true)).rejects.toThrow("Quota exceeded");
  });
});
