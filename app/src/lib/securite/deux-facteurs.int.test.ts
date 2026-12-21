import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { commencerInscription2fa, confirmerInscription2fa, verifierSecondFacteur, doitActiver2fa } from "./deux-facteurs";
import { codeTotp } from "./totp";

beforeAll(() => { process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 3).toString("base64"); });
afterAll(() => prisma.$disconnect());

describe("R9 — 2FA à la connexion", () => {
  it("R9 — connexion d'un ADMIN inscrit sans code refusée ; mauvais code refusé ; bon code accepté ; code de secours à usage unique", async () => {
    const u = await prisma.user.create({ data: { name: "Admin R9", email: "r9@test.local", passwordHash: "x", role: "ADMIN" } });
    expect(await doitActiver2fa(u.id, "ADMIN")).toBe(true);
    expect(await doitActiver2fa(u.id, "FIELD")).toBe(false);
    expect(await verifierSecondFacteur(u.id, "")).toBe("non_inscrit");

    const { secret } = await commencerInscription2fa(u.id, u.email, "Test");
    const brut = await prisma.userTwoFactor.findUniqueOrThrow({ where: { userId: u.id } });
    expect(brut.secret).not.toContain(secret); // R8 : chiffré au repos
    const conf = await confirmerInscription2fa(u.id, codeTotp(secret, Date.now()));
    expect(conf.ok).toBe(true);
    if (!conf.ok) return;
    expect(conf.codes).toHaveLength(10);
    expect(await doitActiver2fa(u.id, "ADMIN")).toBe(false);

    expect(await verifierSecondFacteur(u.id, undefined)).toBe("requis");
    expect(await verifierSecondFacteur(u.id, "000000")).toBe(codeTotp(secret, Date.now()) === "000000" ? "ok" : "invalide");
    expect(await verifierSecondFacteur(u.id, codeTotp(secret, Date.now()))).toBe("ok");
    expect(await verifierSecondFacteur(u.id, conf.codes[0])).toBe("ok");
    expect(await verifierSecondFacteur(u.id, conf.codes[0])).toBe("invalide");
    const tf = await prisma.userTwoFactor.findUniqueOrThrow({ where: { userId: u.id } });
    expect(tf.codesSecours).toHaveLength(9);
  });
});
