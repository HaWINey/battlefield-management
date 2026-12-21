import { describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, verify } from "node:crypto";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { adressePushPermise, jetonVapid } from "./push";

describe("push", () => {
  it("signe un jeton VAPID ES256 vérifiable avec la clé publique", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const t = jetonVapid("https://fcm.googleapis.com", privateKey, Date.UTC(2026, 9, 30));
    const [h, p, s] = t.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ typ: "JWT", alg: "ES256" });
    const corps = JSON.parse(Buffer.from(p, "base64url").toString());
    expect(corps.aud).toBe("https://fcm.googleapis.com");
    expect(corps.exp).toBe(Date.UTC(2026, 9, 30) / 1000 + 12 * 3600);
    expect(Buffer.from(s, "base64url").length).toBe(64);
    expect(verify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))).toBe(true);
  });

  it("n'accepte que les services de poussée connus, en https", () => {
    expect(adressePushPermise("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(adressePushPermise("https://web.push.apple.com/QGx")).toBe(true);
    expect(adressePushPermise("https://wns2-bn3p.notify.windows.com/w/?token=1")).toBe(true);
    expect(adressePushPermise("http://fcm.googleapis.com/x")).toBe(false);
    expect(adressePushPermise("https://crm-postgres:5432/")).toBe(false);
    expect(adressePushPermise("https://fcm.googleapis.com.evil.com/x")).toBe(false);
    expect(adressePushPermise("https://evilfcm.googleapis.com.attaquant.ca/")).toBe(false);
  });
});
