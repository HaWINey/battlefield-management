import { describe, expect, it } from "vitest";
import { appliquerSupport, ecritureRefuseeEnSupport, expirerSupport, restaurerIdentite, supportPourSession, type CibleSupport, type JetonSupportable } from "./support-jeton";
import { authConfig } from "@/auth.config";

const T = Date.UTC(2026, 10, 17, 12);
const reel: JetonSupportable = { uid: "u-admin", role: "SUPERADMIN", orgId: "org_principale", name: "L'admin", email: "admin@test.local", connecteLe: T - 1000, doit2fa: false };
const cible: CibleSupport = {
  sessionId: "s1",
  expireLe: new Date(T + 30 * 60_000),
  lectureSeule: true,
  cible: { id: "u-julie", nom: "Julie", courriel: "julie@test.local", role: "ADMIN" },
  organisation: { id: "org_b", nom: "Entreprise B" },
  reelNom: "L'admin",
};

describe("R16 — jeton d'une session support", () => {
  it("bascule vers la cible et garde l'identité réelle", () => {
    const j = appliquerSupport({ ...reel }, cible)!;
    expect(j).toMatchObject({ uid: "u-julie", role: "ADMIN", orgId: "org_b", name: "Julie", email: "julie@test.local", doit2fa: false });
    expect(j.support).toMatchObject({ id: "s1", reelUid: "u-admin", reelRole: "SUPERADMIN", reelOrgId: "org_principale", lectureSeule: true });
  });
  it("refuse une session dans une session", () => {
    const j = appliquerSupport({ ...reel }, cible)!;
    expect(appliquerSupport(j, cible)).toBeNull();
  });
  it("fin : identité réelle exacte, plus de trace de la cible", () => {
    const j = restaurerIdentite(appliquerSupport({ ...reel }, cible)!);
    expect(j).toMatchObject({ uid: "u-admin", role: "SUPERADMIN", orgId: "org_principale", name: "L'admin", email: "admin@test.local", connecteLe: T - 1000 });
    expect(j.support).toBeUndefined();
  });
  it("session expirée : retour automatique à l'identité réelle (à chaque lecture du jeton)", () => {
    const j = appliquerSupport({ ...reel }, cible)!;
    expect(expirerSupport(j, T + 29 * 60_000).uid).toBe("u-julie");
    const apres = expirerSupport(j, T + 30 * 60_000);
    expect(apres.uid).toBe("u-admin");
    expect(apres.support).toBeUndefined();
  });
  it("callback jwt de la configuration (middleware compris) : expire la session", () => {
    const j = appliquerSupport({ ...reel }, { ...cible, expireLe: new Date(Date.now() - 1) })!;
    const r = authConfig.callbacks.jwt({ token: j, user: undefined } as never) as Record<string, unknown>;
    expect(r.uid).toBe("u-admin");
    expect(r.support).toBeUndefined();
  });
  it("la session (navigateur) ne montre que le nécessaire au bandeau", () => {
    const s = supportPourSession(appliquerSupport({ ...reel }, cible)!.support)!;
    expect(Object.keys(s).sort()).toEqual(["cibleNom", "expireLe", "id", "lectureSeule", "orgCibleId", "orgCibleNom", "reelNom", "reelUid"]);
  });
});

describe("R16 — lecture seule réellement bloquée (middleware)", () => {
  const ls = { lectureSeule: true };
  it("écritures refusées : action serveur (POST vers une page), API POST/PUT/PATCH/DELETE", () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(ecritureRefuseeEnSupport(ls, m, "/clients")).toBe(true);
      expect(ecritureRefuseeEnSupport(ls, m, "/api/upload")).toBe(true);
    }
  });
  it("lectures et fin de session permises", () => {
    expect(ecritureRefuseeEnSupport(ls, "GET", "/clients")).toBe(false);
    expect(ecritureRefuseeEnSupport(ls, "POST", "/api/plateforme/support/fin")).toBe(false);
    expect(ecritureRefuseeEnSupport(ls, "POST", "/api/auth/signout")).toBe(false);
    expect(ecritureRefuseeEnSupport(ls, "POST", "/api/plateforme/support/fin/x")).toBe(true);
  });
  it("session avec écriture permise, ou sans session support : rien de bloqué ici", () => {
    expect(ecritureRefuseeEnSupport({ lectureSeule: false }, "POST", "/clients")).toBe(false);
    expect(ecritureRefuseeEnSupport(undefined, "POST", "/clients")).toBe(false);
  });

  const requete = (method: string, chemin: string) => ({ method, nextUrl: new URL(`https://x.test${chemin}`) });
  const session = (support?: object) => ({ user: { id: "u-julie", role: "ADMIN", support } });
  it("authorized() : 403 pour une action serveur en lecture seule ; inchangé sans session support", async () => {
    const support = supportPourSession(appliquerSupport({ ...reel }, cible)!.support);
    const r = authConfig.callbacks.authorized({ auth: session(support), request: requete("POST", "/clients") } as never) as Response;
    expect(r).toBeInstanceOf(Response);
    expect(r.status).toBe(403);
    const api = authConfig.callbacks.authorized({ auth: session(support), request: requete("DELETE", "/api/files/x") } as never) as Response;
    expect(api.status).toBe(403);
    expect(authConfig.callbacks.authorized({ auth: session(support), request: requete("GET", "/clients") } as never)).toBe(true);
    expect(authConfig.callbacks.authorized({ auth: session(support), request: requete("POST", "/api/plateforme/support/fin") } as never)).toBe(true);
    expect(authConfig.callbacks.authorized({ auth: session(undefined), request: requete("POST", "/clients") } as never)).toBe(true);
  });
});
