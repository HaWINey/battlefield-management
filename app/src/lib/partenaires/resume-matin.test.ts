import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/gmail", () => ({ sendEmail: vi.fn() }));
import { courrielResume, ententesVide, iaVide, lireSummaryIa, resumeVide, type DonneesResume, type EchangeIa } from "./resume-matin";

const vide: DonneesResume = { aRappeler: [], reponses: [], ia: iaVide(), envoyes: { courriels: 0, textos: 0 }, problemes: [], textosImpossibles: 0, desabonnes: 0, aujourdHui: 0 };
const quand = new Date("2026-11-04T13:00:00Z");
const echange = (action: string, i: number, extra: Partial<EchangeIa> = {}): EchangeIa => ({
  qui: `Partenaire ${i}`,
  action,
  resume: `résumé ${i}`,
  recu: `reçu ${i}`,
  envoye: `envoyé ${i}`,
  detail: "",
  quand,
  ...extra,
});
const serie = (action: string, n: number) => Array.from({ length: n }, (_, i) => echange(action, i + 1));

describe("résumé du matin", () => {
  it("rien à dire → vide (pas de courriel)", () => {
    expect(resumeVide(vide)).toBe(true);
    expect(resumeVide({ ...vide, aujourdHui: 3 })).toBe(false);
  });

  it("une action de l'IA suffit pour envoyer le résumé", () => {
    expect(resumeVide({ ...vide, ia: { ...iaVide(), conversations: [echange("REPONDRE", 1)] } })).toBe(false);
    expect(resumeVide({ ...vide, ia: { ...iaVide(), aReprendre: [echange("HUMAIN", 1)] } })).toBe(false);
    expect(resumeVide({ ...vide, ia: { ...iaVide(), parAction: { REPONDRE: 2 } } })).toBe(false);
    expect(resumeVide({ ...vide, ia: { ...iaVide(), parAction: { REPONDRE: 0 } } })).toBe(true);
  });

  it("sujet : nombre à rappeler et problèmes ; contenu échappé", () => {
    const d: DonneesResume = {
      ...vide,
      aRappeler: [{ titre: "🤝 Julie <b>Tremblay</b> a répondu par texto : à rappeler", depuis: new Date("2026-11-04T13:00:00Z") }],
      reponses: [{ qui: "Julie Tremblay (RE/MAX Accès)", canal: "SMS", extrait: "Oui appelle-moi", quand: new Date("2026-11-04T13:00:00Z") }],
      envoyes: { courriels: 12, textos: 4 },
      problemes: ["Suivi automatique — courriel j3 abandonné après 3 échecs"],
    };
    const { sujet, html } = courrielResume(d, "https://crm.test");
    expect(sujet).toBe("☎️ 1 à reprendre · ⚠️ 1 problème — CRM Exemple");
    expect(html).toContain("&lt;b&gt;Tremblay");
    expect(html).toContain("12 courriel(s), 4 texto(s)");
    expect(html).toContain("(texto,");
    expect(html).toContain('href="https://crm.test/referencement"');
  });
});

describe("résumé du matin : IA des partenaires", () => {
  const ia = {
    parAction: { CLIENT_REFERE: 2, CONFIRMER_RDV: 3, HUMAIN: 3, ENTENTE: 1, REPONDRE: 40, PROPOSER_RDV: 2 },
    clientsReferes: [echange("CLIENT_REFERE", 1, { detail: "client référé : Marc <Côté> (lead l1)" }), echange("CLIENT_REFERE", 2)],
    rdvPlanifies: [1, 2, 3].map((i) => echange("CONFIRMER_RDV", i, { detail: `appel planifié jeudi 6 novembre 1${i} h 00` })),
    aReprendre: [1, 2, 3].map((i) => echange("HUMAIN", i, { detail: `question ${i}` })),
    ententesAEnvoyer: [echange("ENTENTE", 9, { qui: "Sophie & Cie" })],
    conversations: [...serie("REPONDRE", 40), ...serie("PROPOSER_RDV", 2)],
  };
  const d: DonneesResume = { ...vide, ia, aRappeler: [{ titre: "🤝 Julie : rappeler", depuis: quand }] };

  it("sujet : clients référés, appels planifiés, à reprendre, ententes, problèmes", () => {
    expect(courrielResume(d, "https://crm.test").sujet).toBe("🌟 2 clients référés · 📞 3 appels planifiés · ☎️ 4 à reprendre · 📄 1 entente à envoyer — CRM Exemple");
    expect(courrielResume({ ...d, problemes: ["x", "y"] }, "https://crm.test").sujet).toMatch(/· ⚠️ 2 problèmes — CRM Exemple$/);
    const seul = { ...vide, ia: { ...iaVide(), clientsReferes: [echange("CLIENT_REFERE", 1)], rdvPlanifies: [echange("CONFIRMER_RDV", 1)] } };
    expect(courrielResume(seul, "https://crm.test").sujet).toBe("🌟 1 client référé · 📞 1 appel planifié — CRM Exemple");
    const conv = { ...vide, ia: { ...iaVide(), conversations: serie("REPONDRE", 5) } };
    expect(courrielResume(conv, "https://crm.test").sujet).toBe("💬 5 échanges de l'IA — CRM Exemple");
    expect(courrielResume({ ...vide, aujourdHui: 2 }, "https://crm.test").sujet).toBe("Résumé du matin — CRM Exemple");
  });

  it("ordre des sections et contenu", () => {
    const { html } = courrielResume(d, "https://crm.test");
    const ordre = ["🌟 Clients référés (2)", "📞 Appels planifiés (3)", "☎️ À reprendre toi-même (4)", "📄 Ententes à envoyer (1)", "💬 Conversations de l'IA (51)", "📤 Suivi automatique"].map((t) => html.indexOf(t));
    expect(ordre.every((i) => i >= 0)).toBe(true);
    expect([...ordre].sort((a, b) => a - b)).toEqual(ordre);
    expect(html).toContain("appel planifié jeudi 6 novembre 11 h 00");
    expect(html).toContain("2 clients référés · 3 appels planifiés · 3 passages de main · 1 entente promise · 2 appels proposés · 40 réponses simples");
    expect(html).toContain("« reçu 1 » → « envoyé 1 »");
    expect(html).toContain("question 2");
  });

  it("conversations bornées à 30 + « et N autres »", () => {
    const { html } = courrielResume(d, "https://crm.test");
    expect(html).toContain("reçu 30 »");
    expect(html).not.toContain("reçu 31 »");
    expect(html).toContain("… et 12 autres : voir");
  });

  it("réponses reçues bornées à 30, total réel pris en compte", () => {
    const reponses = Array.from({ length: 30 }, (_, i) => ({ qui: `P${i}`, canal: "EMAIL", extrait: `msg ${i}`, quand }));
    const { html } = courrielResume({ ...vide, reponses, reponsesTotal: 1234 }, "https://crm.test");
    expect(html).toContain("Réponses reçues depuis hier (1234)");
    expect(html).toContain("… et 1204 autres");
    const { html: h2 } = courrielResume({ ...vide, reponses: reponses.slice(0, 5), reponsesTotal: 5 }, "https://crm.test");
    expect(h2).not.toContain("autres");
    const { html: h3 } = courrielResume({ ...vide, reponses: reponses.slice(0, 1).concat(reponses.slice(0, 30)) }, "https://crm.test");
    expect(h3).toContain("… et 1 autre :");
  });

  it("passage de main déjà en tâche « 🤝 » : listé une seule fois", () => {
    const h = echange("HUMAIN", 1, { qui: "Julie (RE/MAX)", detail: "question sur la commission" });
    const donnees = { ...vide, ia: { ...iaVide(), aReprendre: [h] }, aRappeler: [{ titre: "🤝 Julie (RE/MAX) : à reprendre (question sur la commission)", depuis: quand }] };
    const { sujet, html } = courrielResume(donnees, "https://crm.test");
    expect(sujet).toBe("☎️ 1 à reprendre — CRM Exemple");
    expect(html).toContain("À reprendre toi-même (1)");
  });

  it("tout le texte des partenaires et de l'IA est échappé", () => {
    const x = "<script>alert(1)</script>";
    const donnees: DonneesResume = {
      ...vide,
      ia: {
        parAction: { REPONDRE: 1 },
        clientsReferes: [echange("CLIENT_REFERE", 1, { qui: x, detail: x })],
        rdvPlanifies: [echange("CONFIRMER_RDV", 1, { detail: x, resume: x })],
        aReprendre: [echange("HUMAIN", 1, { detail: x, recu: x, type: x })],
        ententesAEnvoyer: [echange("ENTENTE", 1, { qui: x })],
        conversations: [echange("REPONDRE", 1, { qui: x, recu: x, envoye: x })],
      },
      reponses: [{ qui: x, canal: "SMS", extrait: x, quand }],
    };
    const { html } = courrielResume(donnees, "https://crm.test");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(courrielResume(d, "https://crm.test").html).toContain("Marc &lt;Côté&gt;");
    expect(courrielResume(d, "https://crm.test").html).toContain("Sophie &amp; Cie");
  });

  it("lireSummaryIa : action, précision et passage de main", () => {
    const P = "IA partenaire —";
    expect(lireSummaryIa(`${P} CONFIRMER_RDV (appel planifié jeudi 6 novembre 10 h 00) — veut un appel`, P)).toEqual({ action: "CONFIRMER_RDV", detail: "appel planifié jeudi 6 novembre 10 h 00", reste: "veut un appel" });
    expect(lireSummaryIa(`${P} CLIENT_REFERE (client référé : Marc Côté (lead abc)) — a un client`, P)).toEqual({ action: "CLIENT_REFERE", detail: "client référé : Marc Côté (lead abc)", reste: "a un client" });
    expect(lireSummaryIa(`${P} REPONDRE — question sur l'entente`, P)).toEqual({ action: "REPONDRE", detail: "", reste: "question sur l'entente" });
    expect(lireSummaryIa(`${P} à reprendre par l'admin (envoi impossible : x) — « Bonjour (oui) »`, P)).toEqual({ action: "HUMAIN", detail: "envoi impossible : x", reste: "Bonjour (oui)" });
  });
});

describe("résumé du matin : ententes", () => {
  const signee = (i: number, extra: Partial<{ qui: string; detail: string }> = {}) => ({ qui: `Courtier ${i}`, detail: `Courtier hypothécaire · signée par Courtier ${i}`, quand, ...extra });

  it("resumeVide tient compte des ententes", () => {
    expect(resumeVide({ ...vide, ententes: ententesVide() })).toBe(true);
    expect(resumeVide({ ...vide, ententes: { ...ententesVide(), signees: [signee(1)] } })).toBe(false);
    expect(resumeVide({ ...vide, ententes: { ...ententesVide(), envoyees: 1 } })).toBe(false);
    expect(resumeVide({ ...vide, ententes: { ...ententesVide(), enAttente: 2 } })).toBe(false);
  });

  it("sujet : ententes signées après les clients référés", () => {
    const d: DonneesResume = { ...vide, ia: { ...iaVide(), clientsReferes: [echange("CLIENT_REFERE", 1)] }, ententes: { signees: [signee(1), signee(2)], envoyees: 0, enAttente: 0 } };
    expect(courrielResume(d, "https://crm.test").sujet).toBe("🌟 1 client référé · ✍️ 2 ententes signées — CRM Exemple");
    expect(courrielResume({ ...vide, ententes: { signees: [signee(1)], envoyees: 0, enAttente: 0 } }, "https://crm.test").sujet).toBe("✍️ 1 entente signée — CRM Exemple");
    // Envoyées / en attente seulement : pas dans le sujet.
    expect(courrielResume({ ...vide, ententes: { signees: [], envoyees: 3, enAttente: 1 } }, "https://crm.test").sujet).toBe("Résumé du matin — CRM Exemple");
  });

  it("section « Ententes signées » juste après Clients référés, ligne dans le suivi", () => {
    const d: DonneesResume = {
      ...vide,
      ia: { ...iaVide(), clientsReferes: [echange("CLIENT_REFERE", 1)], rdvPlanifies: [echange("CONFIRMER_RDV", 1)] },
      ententes: { signees: [signee(1, { qui: "Julie <b>&</b>" })], envoyees: 2, enAttente: 3 },
    };
    const { html } = courrielResume(d, "https://crm.test");
    const ordre = ["🌟 Clients référés (1)", "✍️ Ententes signées (1)", "📞 Appels planifiés (1)", "📤 Suivi automatique", "Ententes envoyées depuis hier : 2"].map((t) => html.indexOf(t));
    expect(ordre.every((i) => i >= 0)).toBe(true);
    expect([...ordre].sort((a, b) => a - b)).toEqual(ordre);
    expect(html).toContain("Julie &lt;b&gt;&amp;&lt;/b&gt;");
    expect(html).toContain("signée par Courtier 1");
    expect(html).toContain("3 ententes envoyées il y a plus de 3 jours, toujours pas signées");
    const { html: h2 } = courrielResume({ ...vide, ententes: { signees: [], envoyees: 0, enAttente: 1 } }, "https://crm.test");
    expect(h2).toContain("1 entente envoyée il y a plus de 3 jours, toujours pas signée");
    expect(h2).not.toContain("Ententes envoyées depuis hier");
    expect(h2).not.toContain("Ententes signées");
    expect(courrielResume(vide, "https://crm.test").html).not.toContain("entente");
  });
});

describe("numeroNonTextable", () => {
  it("ligne fixe / numéro invalide = normal ; panne Twilio = alerte", async () => {
    vi.doMock("@/lib/sms", () => ({ sendText: vi.fn(), toE164: (s: string) => s }));
    const { numeroNonTextable } = await import("@/lib/actions/partenaire-followup");
    expect(numeroNonTextable("Twilio 400 : The 'To' number +14185551234 is not a valid mobile number (21614)")).toBe(true);
    expect(numeroNonTextable("Twilio 400 : Invalid 'To' Phone Number (21211)")).toBe(true);
    expect(numeroNonTextable("Twilio 401 : Authenticate (20003)")).toBe(false);
    expect(numeroNonTextable("fetch failed")).toBe(false);
  });
});

describe("collecterResume : ententes", () => {
  type Ligne = { entityType: string; entityId: string; summary: string; userName: string; changes: unknown; createdAt: Date };
  type Cond = { startsWith?: string; contains?: string };
  type Where = { summary?: Cond; userName?: string; NOT?: Where[]; OR?: Where[] };
  const ok = (v: string, c?: Cond | string) =>
    c === undefined || (typeof c === "string" ? v === c : (!c.startsWith || v.startsWith(c.startsWith)) && (!c.contains || v.includes(c.contains)));
  const filtre = (l: Ligne, w: Where): boolean =>
    ok(l.summary, w.summary) && ok(l.userName, w.userName) && !(w.NOT ?? []).some((n) => filtre(l, n)) && (!w.OR || w.OR.some((o) => filtre(l, o)));

  it("signées / envoyées / en attente comptées; le journal « Entente — » n'est jamais un problème", async () => {
    vi.doMock("@/lib/partenaires/agent", () => ({ PREFIXE_JOURNAL: "IA partenaire —" }));
    vi.doMock("@/lib/partenaires/entente", () => ({ PREFIXE_JOURNAL_ENTENTE: "Entente —" }));
    vi.doMock("@/lib/actions/partenaire-followup", () => ({ numeroNonTextable: () => false }));
    const maintenant = new Date("2026-11-05T13:00:00Z");
    const l = (entityId: string, summary: string, userName = "Ententes"): Ligne => ({ entityType: "REFERENCEMENT", entityId, summary, userName, changes: null, createdAt: quand });
    const lignes = [
      l("r1", "Entente — signée par Julie Tremblay (RE/MAX)"),
      l("r2", "Entente — envoyée à Marc (m@x.ca) — modèle courtiers"),
      l("r3", "Entente — renvoyée à Luc (l@x.ca) — modèle designers"),
      l("r4", "Entente — lien d'envoi texté à l'admin après l'appel"),
      l("r5", "Entente — courriel non envoyé (test d'exclusion)"),
      l("r6", "Suivi automatique — courriel j3 abandonné après 3 échecs", "Système"),
    ];
    const { prisma } = (await import("@/lib/prisma")) as unknown as { prisma: Record<string, unknown> };
    const count = vi.fn(async () => 2);
    Object.assign(prisma, {
      todo: { findMany: vi.fn(async () => []) },
      referrer: { findMany: vi.fn(async ({ where }: { where?: { id?: { in: string[] } } }) => (where?.id ? [{ id: "r1", nom: "Julie Tremblay", agence: "RE/MAX", type: "Courtier immobilier" }] : [])) },
      referrerMessage: { findMany: vi.fn(async () => []), count: vi.fn(async () => 0), groupBy: vi.fn(async () => []) },
      auditLog: { findMany: vi.fn(async ({ where }: { where: Where }) => lignes.filter((x) => filtre(x, where))) },
      appSetting: { findMany: vi.fn(async () => []) },
      scheduledJob: { count: vi.fn(async () => 0) },
      ententePartenaire: { count },
    });
    const { collecterResume } = await import("./resume-matin");
    const d = await collecterResume(maintenant);
    expect(d.problemes).toEqual(["Suivi automatique — courriel j3 abandonné après 3 échecs"]);
    expect(d.ententes?.envoyees).toBe(2);
    expect(d.ententes?.enAttente).toBe(2);
    expect(d.ententes?.signees).toEqual([{ qui: "Julie Tremblay (RE/MAX)", detail: "Courtier immobilier · signée par Julie Tremblay (RE/MAX)", quand }]);
    expect(count).toHaveBeenCalledWith({ where: { statut: "ENVOYEE", envoyeeAt: { lt: new Date("2026-11-02T13:00:00Z") }, organizationId: "org_principale" } });
    expect(resumeVide(d)).toBe(false);
    vi.doUnmock("@/lib/partenaires/agent");
    vi.doUnmock("@/lib/partenaires/entente");
    vi.doUnmock("@/lib/actions/partenaire-followup");
  });
});
