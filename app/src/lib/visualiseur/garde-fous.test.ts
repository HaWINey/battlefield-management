/** Garde-fous du visualiseur (Étape 2 du plan de sécurité) : tout est décidé AVANT un appel payant. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const compteurs = new Map<string, number>();
  return {
    compteurs,
    chat: vi.fn(),
    image: vi.fn(),
    envoyer: vi.fn(),
    texter: vi.fn(),
    alerter: vi.fn(),
    rendu: null as null | Record<string, unknown>,
    reglage: null as null | { value: string },
  };
});

vi.mock("@/lib/organisation/parametres", async () => ({ ORG_OPERATEUR_ID: "org_principale", getIdentite: async () => (await import("@/lib/organisation/identites.test.data")).IDENTITE_OPERATRICE }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    appSetting: { findUnique: vi.fn(async () => h.reglage), upsert: vi.fn() },
    visualiseurRendu: {
      count: vi.fn(async () => 0),
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(async () => h.rendu),
      create: vi.fn(async () => ({ id: "r1" })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "r1", room: "cuisine", style: "blanc-moderne", unlockedAt: null, ...data })),
    },
    visualiseurDepense: {
      findUnique: vi.fn(async () => ({ totalUsd: 0 })),
      upsert: vi.fn(async () => ({ totalUsd: 0.01 })),
    },
    leadMessage: { create: vi.fn(async () => ({})) },
    todo: { create: vi.fn(async () => ({})), findMany: vi.fn(async () => []) },
  },
}));
vi.mock("@/lib/llm", async (orig) => {
  const vrai = await orig<typeof import("@/lib/llm")>();
  return { ...vrai, appelOpenRouterChat: h.chat, appelOpenRouterImage: h.image };
});
vi.mock("@/lib/securite/limite-base", () => ({
  compterTentative: vi.fn(async (cle: string, max: number) => {
    const n = (h.compteurs.get(cle) ?? 0) + 1;
    h.compteurs.set(cle, n);
    return { ok: n <= max, compte: n };
  }),
  purgerCompteurs: vi.fn(async () => 0),
}));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: h.texter, texterAdminSeulement: h.texter, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false, alerterBug: h.alerter }));
vi.mock("@/lib/gmail", () => ({ sendEmail: h.envoyer }));
vi.mock("@/lib/lead-intake", () => ({ creerLeadEntrant: vi.fn(async () => ({ leadId: "lead1", contacted: false, emailed: false })), telephoneValide: () => true }));
vi.mock("@/lib/actions/lead-followup", () => ({ planifierSuivisLead: vi.fn() }));
vi.mock("@/lib/sms", () => ({ toE164: (t: string) => `+1${t.replace(/\D/g, "")}` }));
vi.mock("./image", () => ({
  PhotoRefusee: class extends Error {},
  normaliserPhoto: vi.fn(async () => ({ jpeg: Buffer.from("jpeg"), largeur: 1536, hauteur: 1152 })),
  ecrireFichier: vi.fn(async (id: string, nom: string) => `visualiseur/${id}/${nom}.jpg`),
  avecFiligrane: vi.fn(async (b: Buffer) => b),
  apercuFloute: vi.fn(async (b: Buffer) => b),
  ratioLePlusProche: () => "4:3",
}));

import { creerRendu, ErreurVisualiseur, lireControle } from "./rendu";
import { debloquerRendu } from "./deblocage";
import { visualiseurActif } from "./interrupteur";

const OK = JSON.stringify({ room_type: "cuisine", has_people: false, quality_ok: true, has_text_overlay: false });
const demande = (n: number, extra: Partial<Parameters<typeof creerRendu>[0]> = {}) => ({
  deviceId: `appareil-${n}`, ipHash: "ip-a", piece: "cuisine", style: "blanc-moderne", options: {}, photo: Buffer.from("x"), ...extra,
});
async function statut(p: Promise<unknown>): Promise<number | "ok"> {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (e instanceof ErreurVisualiseur) return e.statut;
    throw e;
  }
}

beforeEach(() => {
  vi.stubEnv("VISUALISEUR_ENABLED", "true");
  vi.stubEnv("VISUALISEUR_ROOMS", "cuisine");
  vi.stubEnv("VISUALISEUR_OPENROUTER_API_KEY", "cle-dediee");
  vi.stubEnv("RV_COOKIE_SECRET", "s");
  h.compteurs.clear();
  h.reglage = null;
  h.chat.mockReset().mockResolvedValue({ contenu: OK, coutUsd: 0.002, finishReason: "stop", jetons: {}, appelsOutils: [] });
  h.image.mockReset().mockResolvedValue({ image: Buffer.from("png"), mediaType: "image/png", coutUsd: 0.07 });
  h.envoyer.mockReset().mockResolvedValue(undefined);
  h.texter.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("contrôle de la photo plafonné AVANT l'appel payant", () => {
  it("11e contrôle du jour pour une IP : refusé sans appel, même avec un nouveau témoin rv_id", async () => {
    // Chaque essai vient d'un « nouvel appareil » (rv_id neuf) : le compteur par IP ne repart pas à zéro.
    h.chat.mockResolvedValue({ contenu: JSON.stringify({ room_type: "salon", has_people: false, quality_ok: true, has_text_overlay: false }), coutUsd: 0.002 });
    for (let i = 1; i <= 10; i++) expect(await statut(creerRendu(demande(i)))).toBe(422);
    expect(h.chat).toHaveBeenCalledTimes(10);
    expect(await statut(creerRendu(demande(11)))).toBe(429);
    expect(h.chat).toHaveBeenCalledTimes(10);
    expect(h.image).not.toHaveBeenCalled();
  });
  it("6e contrôle du jour pour un appareil : refusé sans appel", async () => {
    h.chat.mockResolvedValue({ contenu: JSON.stringify({ room_type: "salon", has_people: false, quality_ok: true, has_text_overlay: false }), coutUsd: 0.002 });
    for (let i = 1; i <= 5; i++) expect(await statut(creerRendu(demande(1, { ipHash: `ip-${i}` })))).toBe(422);
    expect(await statut(creerRendu(demande(1, { ipHash: "ip-6" })))).toBe(429);
    expect(h.chat).toHaveBeenCalledTimes(5);
  });
});

describe("listes fermées : 400 sans appel payant", () => {
  it("style inconnu, option inconnue, pièce inconnue", async () => {
    expect(await statut(creerRendu(demande(1, { style: "inexistant" })))).toBe(400);
    expect(await statut(creerRendu(demande(1, { style: "toString" })))).toBe(400);
    expect(await statut(creerRendu(demande(1, { options: { comptoir: "or_massif" } })))).toBe(400);
    expect(await statut(creerRendu(demande(1, { piece: "__proto__" })))).toBe(400);
    expect(h.chat).not.toHaveBeenCalled();
  });
});

describe("sortie du contrôle en schéma strict", () => {
  it("`{}`, JSON invalide, champ manquant → refus et aucun rendu", async () => {
    for (const contenu of ["{}", "pas du json", JSON.stringify({ room_type: "cuisine", has_people: false, quality_ok: true })]) {
      h.chat.mockResolvedValueOnce({ contenu, coutUsd: null });
      expect(await statut(creerRendu(demande(1, { deviceId: contenu })))).toBe(422);
    }
    expect(h.image).not.toHaveBeenCalled();
  });
  it("texte incrusté dans la photo → refus", async () => {
    h.chat.mockResolvedValueOnce({ contenu: JSON.stringify({ room_type: "cuisine", has_people: false, quality_ok: true, has_text_overlay: true }), coutUsd: 0.002 });
    expect(await statut(creerRendu(demande(1)))).toBe(422);
    expect(h.image).not.toHaveBeenCalled();
  });
  it("erreur ou délai dépassé du contrôle → refus, aucun rendu ; un seul essai de 30 s", async () => {
    h.chat.mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }));
    expect(await statut(creerRendu(demande(1)))).toBe(502);
    expect(h.image).not.toHaveBeenCalled();
    expect(h.chat.mock.calls[0][0]).toMatchObject({ timeoutMs: 30000, essais: 1 });
  });
  it("lireControle : types exacts exigés", () => {
    expect(lireControle(OK)).not.toBeNull();
    expect(lireControle(JSON.stringify({ room_type: "cuisine", has_people: "false", quality_ok: true, has_text_overlay: false }))).toBeNull();
    expect(lireControle(JSON.stringify({ room_type: "garage", has_people: false, quality_ok: true, has_text_overlay: false }))).toBeNull();
  });
  it("rendu complet : data_collection « deny » dans les deux appels, clé dédiée", async () => {
    expect(await statut(creerRendu(demande(1)))).toBe("ok");
    expect(h.chat.mock.calls[0][0]).toMatchObject({ provider: { data_collection: "deny" }, cleApi: "cle-dediee" });
    expect(h.image.mock.calls[0][0]).toMatchObject({ provider: { data_collection: "deny" }, cleApi: "cle-dediee" });
  });
});

describe("interrupteur et clé dédiée", () => {
  it("AppSetting « false » coupe malgré VISUALISEUR_ENABLED=true ; « true » ouvre malgré l'env", async () => {
    h.reglage = { value: "false" };
    expect(await visualiseurActif()).toBe(false);
    expect(await statut(creerRendu(demande(1)))).toBe(404);
    vi.stubEnv("VISUALISEUR_ENABLED", "false");
    h.reglage = { value: "true" };
    expect(await visualiseurActif()).toBe(true);
  });
  it("sans clé dédiée : coupé (la clé partagée n'est pas utilisée)", async () => {
    vi.stubEnv("VISUALISEUR_OPENROUTER_API_KEY", "");
    vi.stubEnv("OPENROUTER_API_KEY", "cle-partagee");
    expect(await visualiseurActif()).toBe(false);
    expect(await statut(creerRendu(demande(1)))).toBe(404);
    expect(h.chat).not.toHaveBeenCalled();
  });
});

describe("déblocage", () => {
  const base = {
    id: "r1", deviceId: "appareil-1", nom: "Julie Tremblay", telephone: "4185551234", ville: "Lévis", proprietaire: "oui",
    courriel: "julie@exemple.com", consentTraitement: true, consentCommunications: false,
  };
  beforeEach(() => {
    h.rendu = { id: "r1", status: "done", purgedAt: null, deviceId: "appareil-1", room: "cuisine", style: "blanc-moderne", options: {}, unlockedAt: null, leadId: null };
  });
  it("rendu d'un autre témoin rv_id → 403", async () => {
    expect(await statut(debloquerRendu({ ...base, deviceId: "appareil-2" }))).toBe(403);
  });
  it("4e courriel du jour vers la même adresse : non envoyé", async () => {
    for (let i = 0; i < 4; i++) await debloquerRendu(base);
    expect(h.envoyer).toHaveBeenCalledTimes(3);
  });
});
