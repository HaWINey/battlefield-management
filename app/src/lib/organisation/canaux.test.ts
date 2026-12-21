/**
 * Lot 11 (audit « 2e organisation ») : résolution canal → compagnie, sans base (tables CanalEntrant et LiaisonPub simulées).
 * Trois branches pour un canal NON enregistré : semis / opératrice dite au journal tant qu'aucune autre compagnie n'a de
 * canal actif du type / sinon rejet + alerte (une fois par valeur et par jour).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Ligne = { organizationId: string; type: string; valeur: string; actif: boolean };
const h = vi.hoisted(() => ({
  table: [] as Ligne[],
  liaisons: new Map<string, { organizationId: string; etat: string }>(),
  alertes: [] as string[],
  warn: [] as unknown[][],
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {},
  prismaPlateforme: {
    // Simule les lectures de canaux.ts, reconnues à leur texte SQL.
    $queryRaw: async (bouts: TemplateStringsArray, ...v: string[]) => {
      const sql = bouts.join("?");
      if (sql.includes('"LiaisonPub"')) {
        return [...h.liaisons.values()].filter((l) => l.etat === "ACTIVE" && l.organizationId !== v[0]).slice(0, 1).map(() => ({ un: 1 }));
      }
      const [type, x] = v;
      if (sql.includes('"valeur" =')) return h.table.filter((l) => l.type === type && l.valeur === x).slice(0, 1);
      if (sql.includes('"organizationId" <>')) return h.table.filter((l) => l.type === type && l.actif && l.organizationId !== x).slice(0, 1).map(() => ({ un: 1 }));
      return h.table.filter((l) => l.type === type && l.organizationId === x).slice(0, 1).map(() => ({ un: 1 }));
    },
  },
}));
vi.mock("@/lib/integrations/liaisons-pub-db", () => ({ orgDuNumeroActif: async (_t: string, n: string) => h.liaisons.get(n) ?? null, numeroDejaLieAilleurs: async () => false }));
vi.mock("@/lib/journal", () => ({ journal: { warn: (...a: unknown[]) => void h.warn.push(a), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/notify-admin", () => ({ alerterBug: async (cle: string) => (h.alertes.push(cle), true) }));

import { orgDeChatbotX, orgDeLaPageMeta, orgDuNumeroTwilio, orgDuSiteWeb } from "./canaux";

const OPERATRICE = "org_principale";
const poser = (organizationId: string, type: string, valeur: string, actif = true) => h.table.push({ organizationId, type, valeur, actif });
const warnOperatrice = () => h.warn.filter((a) => String(a[0]).includes("attribué à l'opératrice"));

beforeEach(() => {
  h.table.length = 0;
  h.liaisons.clear();
  h.alertes.length = 0;
  h.warn.length = 0;
  vi.stubEnv("TWILIO_FROM_NUMBER", "+15815550199");
  vi.stubEnv("META_PAGE_ID", "100");
  vi.stubEnv("TURNSTILE_HOSTNAMES", "exemple-construction.ca");
  vi.stubEnv("AUTH_URL", "https://crm.example.com");
});
afterEach(() => vi.unstubAllEnvs());

describe("textos Twilio : numéro appelé → compagnie", () => {
  it("branche 1 (semis) : le numéro de Exemple (.env) reste à Exemple, quel que soit son format, sans avertissement", async () => {
    expect(await orgDuNumeroTwilio("+15815550199")).toBe(OPERATRICE);
    expect(await orgDuNumeroTwilio("(581) 555-0199")).toBe(OPERATRICE);
    expect(warnOperatrice()).toEqual([]);
  });
  it("numéro ATTRIBUÉ à A → A", async () => {
    poser("org_a", "TWILIO_NUMERO", "+14185550101");
    expect(await orgDuNumeroTwilio("418 555-0101")).toBe("org_a");
  });
  it("branche 2 : numéro inconnu et Exemple seule → Exemple, DIT au journal (4 derniers chiffres seulement)", async () => {
    expect(await orgDuNumeroTwilio("+14185550142")).toBe(OPERATRICE);
    expect(warnOperatrice()).toEqual([["[canaux] canal non enregistré attribué à l'opératrice", { type: "TWILIO_NUMERO", valeur: "…0142" }]]);
    expect(h.alertes).toEqual([]);
  });
  it("branche 2 aussi quand le canal d'une autre compagnie est INACTIF ; ce canal inactif, lui, est rejeté", async () => {
    poser("org_a", "TWILIO_NUMERO", "+14185550101", false);
    expect(await orgDuNumeroTwilio("+14185550101")).toBeNull();
    expect(await orgDuNumeroTwilio("+19995550000")).toBe(OPERATRICE);
  });
  it("branche 3 : numéro inconnu alors que A a un numéro actif → REJET + alerte (jamais Exemple)", async () => {
    poser("org_a", "TWILIO_NUMERO", "+14185550101");
    expect(await orgDuNumeroTwilio("+19995550000")).toBeNull();
    expect(h.alertes).toHaveLength(1);
    expect(h.alertes[0]).toMatch(/^canal-inconnu:TWILIO_NUMERO:…0000:\d{4}-\d{2}-\d{2}$/);
    expect(warnOperatrice()).toEqual([]);
    // Le numéro de Exemple (semis) reste à Exemple même s'il existe d'autres compagnies.
    expect(await orgDuNumeroTwilio("+15815550199")).toBe(OPERATRICE);
  });
  it("vide ou invalide → null (aucune valeur du tout)", async () => {
    expect(await orgDuNumeroTwilio("")).toBeNull();
    expect(await orgDuNumeroTwilio(undefined)).toBeNull();
    expect(await orgDuNumeroTwilio("abc")).toBeNull();
  });
  it("dès que Exemple a une ligne du type, son numéro .env n'est plus un semis : branche 2 tant qu'elle est seule", async () => {
    poser(OPERATRICE, "TWILIO_NUMERO", "+14185550142");
    expect(await orgDuNumeroTwilio("+14185550142")).toBe(OPERATRICE);
    expect(await orgDuNumeroTwilio("+15815550199")).toBe(OPERATRICE);
    expect(warnOperatrice()).toHaveLength(1);
  });
});

describe("Meta : page → compagnie", () => {
  it("sans page → null, même quand Exemple est seule", async () => {
    expect(await orgDeLaPageMeta(null)).toBeNull();
    expect(await orgDeLaPageMeta("")).toBeNull();
  });
  it("Exemple seule : page de Exemple → Exemple ; page inconnue → Exemple dite au journal", async () => {
    expect(await orgDeLaPageMeta("100")).toBe(OPERATRICE);
    expect(await orgDeLaPageMeta("999")).toBe(OPERATRICE);
    expect(warnOperatrice()).toHaveLength(1);
  });
  it("autres compagnies : page posée → sa compagnie ; liaison active → son organisation ; en demande → null ; inconnue → null + alerte", async () => {
    poser("org_a", "META_PAGE", "200");
    h.liaisons.set("300", { organizationId: "org_b", etat: "ACTIVE" });
    h.liaisons.set("400", { organizationId: "org_c", etat: "DEMANDEE" });
    expect(await orgDeLaPageMeta("100")).toBe(OPERATRICE);
    expect(await orgDeLaPageMeta("200")).toBe("org_a");
    expect(await orgDeLaPageMeta("300")).toBe("org_b");
    expect(await orgDeLaPageMeta("400")).toBeNull();
    expect(await orgDeLaPageMeta("999")).toBeNull();
    expect(h.alertes).toHaveLength(1);
  });
  it("une liaison ACTIVE d'une autre compagnie suffit à fermer la branche 2", async () => {
    h.liaisons.set("300", { organizationId: "org_b", etat: "ACTIVE" });
    expect(await orgDeLaPageMeta("999")).toBeNull();
  });
});

describe("site public et ChatbotX", () => {
  const req = (h2: Record<string, string>) => new Request("http://x/api/leads/intake", { method: "POST", headers: h2 });
  it("appel machine (sans Origin) ou sans requête → Exemple (secret d'intake de Exemple)", async () => {
    expect(await orgDuSiteWeb()).toBe(OPERATRICE);
    expect(await orgDuSiteWeb(req({}))).toBe(OPERATRICE);
  });
  it("Exemple seule : son site → Exemple ; Origin inattendue → Exemple, dite au journal (hôte en clair)", async () => {
    expect(await orgDuSiteWeb(req({ origin: "https://www.exemple-construction.ca" }))).toBe(OPERATRICE);
    expect(await orgDuSiteWeb(req({ origin: "https://apercu.exemple-construction.ca" }))).toBe(OPERATRICE);
    expect(warnOperatrice()).toEqual([["[canaux] canal non enregistré attribué à l'opératrice", { type: "SITE_ORIGINE", valeur: "apercu.exemple-construction.ca" }]]);
  });
  it("site posé pour A → A ; site inconnu → null + alerte ; site de Exemple → Exemple", async () => {
    poser("org_a", "SITE_ORIGINE", "site-alpha.test");
    expect(await orgDuSiteWeb(req({ origin: "https://site-alpha.test" }))).toBe("org_a");
    expect(await orgDuSiteWeb(req({ origin: "https://inconnu.test" }))).toBeNull();
    expect(h.alertes).toEqual([expect.stringMatching(/^canal-inconnu:SITE_ORIGINE:inconnu\.test:/)]);
    expect(await orgDuSiteWeb(req({ origin: "https://exemple-construction.ca" }))).toBe(OPERATRICE);
  });
  it("ChatbotX : sans compte → Exemple ; Exemple seule : compte inconnu → Exemple dite ; avec A : compte de A → A, inconnu → null", async () => {
    expect(await orgDeChatbotX()).toBe(OPERATRICE);
    expect(await orgDeChatbotX("cbx-x")).toBe(OPERATRICE);
    poser("org_a", "CHATBOTX_COMPTE", "cbx-a");
    expect(await orgDeChatbotX("cbx-a")).toBe("org_a");
    expect(await orgDeChatbotX("cbx-inconnu")).toBeNull();
  });
});
