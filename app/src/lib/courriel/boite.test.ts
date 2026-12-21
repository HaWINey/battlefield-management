/**
 * Boîte courriel par organisation (2026-11-16) — module gmail RÉEL, Google simulé (aucun appel réseau),
 * réglages en mémoire. B sans boîte → refus ; B avec boîte → jetons et adresse de B ; Exemple inchangée ;
 * courriels de plateforme → boîte de Exemple ; jetons de B chiffrés ; rafraîchissement rangé chez B.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";

const h = vi.hoisted(() => ({
  org: "org_principale",
  store: new Map<string, string>(),
  envois: [] as { creds: Record<string, unknown>; raw: string; threadId?: string }[],
  ecouteurs: [] as ((t: Record<string, unknown>) => Promise<void>)[],
  echecEnvoi: null as Error | null,
}));

vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => h.org }));
vi.mock("@/lib/organisation/parametres", () => ({
  ORG_OPERATEUR_ID: "org_principale",
  getIdentite: async (org?: string) =>
    (org ?? h.org) === "org_principale"
      ? { nom: "Exemple Construction", courriel: "boite-operatrice@exemple.test" }
      : { nom: "Toitures Test", courriel: "fiche-b@exemple.test" },
}));
vi.mock("@/lib/environnement", () => ({ envoiBloque: () => false }));
// Garde d'envoi (L1-01) : testée à part (lib/envoi/garde.test.ts) ; ici, laissée passer sans base.
vi.mock("@/lib/envoi/garde", () => ({ garderEnvoi: async () => undefined }));
vi.mock("@/lib/reglages", () => {
  const de = (orgId: string) => ({
    orgId,
    lire: async (k: string) => h.store.get(`${orgId}|${k}`) ?? null,
    ecrire: async (k: string, v: string) => void h.store.set(`${orgId}|${k}`, v),
    supprimer: async (...ks: string[]) => ks.forEach((k) => h.store.delete(`${orgId}|${k}`)),
  });
  return { reglagesDe: de, reglagesPlateforme: () => de("org_principale") };
});
vi.mock("googleapis", () => {
  class OAuth2 {
    creds: Record<string, unknown> = {};
    setCredentials(c: Record<string, unknown>) { this.creds = c; }
    on(_e: string, f: (t: Record<string, unknown>) => Promise<void>) { h.ecouteurs.push(f); }
  }
  return {
    google: {
      auth: { OAuth2 },
      gmail: ({ auth }: { auth: OAuth2 }) => ({
        users: { messages: { send: async ({ requestBody }: { requestBody: { raw: string; threadId?: string } }) => {
          if (h.echecEnvoi) throw h.echecEnvoi;
          h.envois.push({ creds: auth.creds, raw: Buffer.from(requestBody.raw, "base64url").toString("utf8"), threadId: requestBody.threadId });
          return { data: {} };
        } } },
      }),
    },
  };
});

import { sendEmail, sendEmailPlateforme, getTokens, BoiteCourrielAbsente, getAuthedClient } from "@/lib/gmail";
import { CLE_BOITE_ORG, enregistrerBoite, estBoiteAbsente, lireBoite, supprimerBoite } from "./boite";
import { etatAvecOrganisation, memeAdresse, organisationDeLEtat } from "./oauth";
// Module 13 : quotas de courriels hors sujet ici (organisation sans limite).
vi.mock("@/lib/acces/quotas", () => ({ reserverCourriel: async () => undefined }));

const B = "org_b_test";
const JETONS_OPERATRICE = { access_token: "acces-operatrice", refresh_token: "rafraichi-op", expiry_date: 9e12, email: "boite-operatrice@exemple.test" };
const JETONS_B = { access_token: "acces-b", refresh_token: "rafraichi-b", expiry_date: 9e12, email: "boite-b@exemple.test" };
const COURRIEL = { to: "client@exemple.test", subject: "Votre soumission", html: "<p>Bonjour</p>", envoi: { categorie: "CLIENT_TRANSACTION" as const } };

beforeEach(() => {
  process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  delete process.env.GMAIL_FROM;
  h.store.clear();
  h.envois.length = 0;
  h.ecouteurs.length = 0;
  h.echecEnvoi = null;
  h.org = "org_principale";
  // Boîte de Exemple : rangée comme avant (clé de plateforme, en clair).
  h.store.set("org_principale|gmail:tokens", JSON.stringify(JETONS_OPERATRICE));
});

describe("organisation non opératrice SANS boîte", () => {
  it("envoi REFUSÉ avec un message clair, rien n'est envoyé (jamais par la boîte de Exemple)", async () => {
    h.org = B;
    const p = sendEmail(COURRIEL);
    await expect(p).rejects.toBeInstanceOf(BoiteCourrielAbsente);
    await expect(sendEmail(COURRIEL)).rejects.toThrow(/Connectez votre boîte courriel dans Réglages/i);
    expect(h.envois).toHaveLength(0);
    await expect(getAuthedClient()).rejects.toBeInstanceOf(BoiteCourrielAbsente);
    expect(await getTokens()).toBeNull();
  });
  it("l'erreur est reconnue comme définitive (job : pas de réessai ni d'alerte à l'admin)", async () => {
    h.org = B;
    const e = await sendEmail(COURRIEL).catch((x) => x);
    expect(estBoiteAbsente(e)).toBe(true);
    expect(estBoiteAbsente(new Error("autre"))).toBe(false);
  });
});

describe("organisation non opératrice AVEC boîte", () => {
  beforeEach(async () => {
    await enregistrerBoite(B, JETONS_B);
  });
  it("envoie avec les jetons de B et son adresse connectée, jamais ceux de Exemple", async () => {
    h.org = B;
    await sendEmail({ ...COURRIEL, threadId: "fil-1" });
    expect(h.envois).toHaveLength(1);
    expect(h.envois[0].creds).toMatchObject({ access_token: "acces-b", refresh_token: "rafraichi-b" });
    expect(h.envois[0].raw).toContain("From: Toitures Test <boite-b@exemple.test>");
    expect(h.envois[0].raw).not.toContain("boite-operatrice@exemple.test");
    expect(h.envois[0].raw).not.toContain("Exemple");
    expect(h.envois[0].threadId).toBe("fil-1");
  });
  it("GMAIL_FROM (adresse de l'opératrice) n'est jamais utilisé pour B", async () => {
    process.env.GMAIL_FROM = "env-operatrice@exemple.test";
    h.org = B;
    await sendEmail(COURRIEL);
    expect(h.envois[0].raw).not.toContain("env-operatrice@exemple.test");
  });
  it("jetons de B CHIFFRÉS au repos (dans l'organisation de B), relisibles", async () => {
    const brut = h.store.get(`${B}|${CLE_BOITE_ORG}`)!;
    expect(brut.startsWith("v1:")).toBe(true);
    expect(brut).not.toContain("acces-b");
    expect(brut).not.toContain("boite-b@exemple.test");
    expect(await lireBoite(B)).toEqual(JETONS_B);
    expect(h.store.has(`${B}|gmail:tokens`)).toBe(false);
  });
  it("mauvaise clé de chiffrement → boîte illisible = absente (refus, pas d'envoi par Exemple)", async () => {
    process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    h.org = B;
    await expect(sendEmail(COURRIEL)).rejects.toBeInstanceOf(BoiteCourrielAbsente);
    expect(h.envois).toHaveLength(0);
  });
  it("jetons rafraîchis par Google → rangés chez B (chiffrés), Exemple intacte", async () => {
    h.org = B;
    await getAuthedClient();
    h.org = "org_principale"; // le contexte au moment de l'événement ne compte pas
    await h.ecouteurs[0]({ access_token: "acces-b-2", expiry_date: 1 });
    expect((await lireBoite(B))?.access_token).toBe("acces-b-2");
    expect(JSON.parse(h.store.get("org_principale|gmail:tokens")!)).toEqual(JETONS_OPERATRICE);
  });
  it("jeton expiré (mode test Google : 7 jours) → message de reconnexion", async () => {
    h.org = B;
    h.echecEnvoi = new Error("invalid_grant");
    await expect(sendEmail(COURRIEL)).rejects.toThrow(/reconnectez-la dans Réglages/);
  });
  it("déconnexion de B : seulement sa boîte", async () => {
    await supprimerBoite(B);
    expect(await lireBoite(B)).toBeNull();
    expect(await lireBoite("org_principale")).toEqual(JETONS_OPERATRICE);
  });
});

describe("Exemple (opératrice) inchangée", () => {
  it("mêmes jetons (gmail:tokens), même expéditeur qu'avant", async () => {
    await enregistrerBoite(B, JETONS_B);
    await sendEmail(COURRIEL);
    expect(h.envois[0].creds).toMatchObject({ access_token: "acces-operatrice" });
    expect(h.envois[0].raw).toContain("From: Exemple Construction <boite-operatrice@exemple.test>");
    process.env.GMAIL_FROM = "env-operatrice@exemple.test";
    await sendEmail(COURRIEL);
    expect(h.envois[1].raw).toContain("<env-operatrice@exemple.test>");
  });
  it("jetons de Exemple toujours en clair à la même clé (aucune reconnexion)", async () => {
    await enregistrerBoite("org_principale", { ...JETONS_OPERATRICE, access_token: "acces-operatrice-2" });
    expect(JSON.parse(h.store.get("org_principale|gmail:tokens")!).access_token).toBe("acces-operatrice-2");
    expect(h.store.has(`org_principale|${CLE_BOITE_ORG}`)).toBe(false);
  });
  it("sans jetons : même erreur qu'avant", async () => {
    h.store.clear();
    await expect(sendEmail(COURRIEL)).rejects.toThrow("Gmail non autorisé — connectez votre compte Gmail dans Réglages → Courriel.");
  });
});

describe("courriels de la PLATEFORME", () => {
  it("boîte de la plateforme absente : erreur, jamais la boîte de l'opératrice (sauf secours explicite, alertes à l'admin)", async () => {
    h.org = B;
    h.envois.length = 0;
    await expect(sendEmailPlateforme({ ...COURRIEL, fromName: "Battlefield" })).rejects.toThrow(/plateforme non connectée/);
    expect(h.envois).toHaveLength(0);
    await sendEmailPlateforme({ ...COURRIEL, fromName: "Battlefield" }, { secoursOperatrice: true });
    expect(h.envois[0].creds).toMatchObject({ access_token: "acces-operatrice" });
    expect(h.envois[0].raw).toContain("From: Battlefield <boite-operatrice@exemple.test>");
  });
});

describe("état OAuth par organisation", () => {
  it("l'organisation est inscrite dans le state et relue", () => {
    const e = etatAvecOrganisation(B, "abc123");
    expect(organisationDeLEtat(e)).toBe(B);
    expect(organisationDeLEtat("sans-point")).toBeNull();
    expect(organisationDeLEtat(null)).toBeNull();
    expect(organisationDeLEtat("a b.c")).toBeNull();
    expect(() => etatAvecOrganisation("x.y", "z")).toThrow();
  });
  it("comparaison d'adresses sans casse", () => {
    expect(memeAdresse(" Boite@Exemple.test", "boite@exemple.test")).toBe(true);
    expect(memeAdresse(undefined, "a@b.c")).toBe(false);
  });
});
