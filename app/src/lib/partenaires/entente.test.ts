/**
 * Ententes de référencement (entente.ts) : remplissage du document, validation, liens signés,
 * envoi, signature et suivi après l'appel. Aucun réseau ni DB : prisma, gmail, texto, stockage
 * et disque sont mockés.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      referrer: { findUnique: fn(), update: fn() },
      ententePartenaire: { findFirst: fn(), findUnique: fn(), create: fn(), updateMany: fn() },
      referrerMessage: { create: fn() },
      auditLog: { create: fn() },
      scheduledJob: { update: fn(), updateMany: fn(), create: fn() },
    },
    sendEmail: fn(),
    texterAdmin: fn(),
    put: fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale", viderCacheIdentite: () => {} };
});
vi.mock("@/lib/gmail", () => ({ sendEmail: h.sendEmail, filCourriel: vi.fn(), createCalendarEvent: vi.fn(), getBusySlots: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendText: vi.fn(), toE164: (s: string) => s }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: h.texterAdmin , texterAdminSeulement: h.texterAdmin, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));
vi.mock("@/lib/storage", () => ({ stockage: () => ({ put: h.put }), nouvelleCle: async (c: string) => c }));

import {
  PERMIS,
  TYPE_JOB_APRES_APPEL,
  champsParDefaut,
  envoyerEntente,
  lienEnvoiEntente,
  lienSignatureEntente,
  modelePour,
  planifierSuiviApresAppel,
  remplirEntente,
  signatureEntente,
  signerEntente,
  traiterApresAppel,
  validerChamps,
  verifierSignatureEntente,
  verifierSignatureEnvoi,
  signatureEnvoi,
  type ChampsEntente,
} from "./entente";
import { MODELES_ENTENTE } from "./ententes-modeles";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";

const ENVOYEE_AT = new Date("2026-11-04T15:00:00Z");
const SIGNEE_AT = new Date("2026-11-05T15:30:00Z");
/** PNG « signé » assez gros pour passer la validation (> 500 octets). */
const PNG = `data:image/png;base64,${Buffer.alloc(800, 7).toString("base64")}`;

const champs = (extra: Partial<ChampsEntente> = {}): ChampsEntente => ({
  nom: "Julie Tremblay",
  entreprise: "RE/MAX Accès",
  permis: "D1234",
  adresse: "123 rue Saint-Jean, Québec",
  telephone: "418 555-1234",
  courriel: "julie@remax.test",
  ...extra,
});

const paragrapheParties = (html: string) => /<div class='et'>E T<\/div><p>(.*?)<\/p>/s.exec(html)?.[1] ?? "";
const tableauSignatures = (html: string) => /<table class='sig'>.*?<\/table>/s.exec(html)?.[0] ?? "";
const annexe = (html: string) => html.slice(html.indexOf("<div class='annexe'>"));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("AUTH_SECRET", "secret-de-test");
  vi.stubEnv("AUTH_URL", "https://crm.test/");
  h.db.auditLog.create.mockResolvedValue({});
  h.db.referrerMessage.create.mockResolvedValue({});
  h.put.mockResolvedValue(undefined);
  h.sendEmail.mockResolvedValue({});
});
afterEach(() => vi.unstubAllEnvs());

describe("remplirEntente", () => {
  const cles = Object.keys(MODELES_ENTENTE);

  it("il y a des modèles", () => {
    expect(cles.length).toBeGreaterThanOrEqual(7);
  });

  it.each(cles)("%s : parties, signatures et annexe remplies", (cle) => {
    const html = remplirEntente(cle, champs(), { titreType: "Courtier immobilier", envoyeeAt: ENVOYEE_AT, identite: IDENTITE_OPERATRICE });
    const parties = paragrapheParties(html);
    expect(parties).toContain("<b>Julie Tremblay</b>");
    expect(parties).toContain("(ci-après");
    expect(parties).toContain("123 rue Saint-Jean, Québec");
    expect(parties).toContain("julie@remax.test");
    expect(parties).not.toMatch(/\[[^\]]*\]/);

    const sig = tableauSignatures(html);
    expect(sig).toBeTruthy();
    expect(sig).not.toContain("[Nom]");
    expect(sig).toContain("Julie Tremblay");
    expect(sig).toContain("Signée électroniquement par Alex Admin");
    expect(sig).not.toContain("<img");

    const a = annexe(html);
    expect(a.length).toBeGreaterThan(100);
    expect(a).not.toMatch(/\[[^\]]*\]/);
    expect(a).toContain("Julie Tremblay");
    expect(html).not.toContain("Signée en ligne par");
  });

  it.each(cles)("%s : version signée (image + preuve)", (cle) => {
    const html = remplirEntente(cle, champs(), {
      titreType: "Courtier immobilier",
      envoyeeAt: ENVOYEE_AT, identite: IDENTITE_OPERATRICE,
      signature: { imageDataUrl: PNG, at: SIGNEE_AT, ip: "203.0.113.9" },
    });
    expect(tableauSignatures(html)).toContain(`<img src="${PNG}"`);
    expect(html).toContain("Signée en ligne par <b>Julie Tremblay</b>");
    expect(html).toContain("adresse IP 203.0.113.9");
    // La preuve est juste avant l'annexe.
    expect(html.indexOf("Signée en ligne par")).toBeLessThan(html.indexOf("<div class='annexe'>"));
  });

  it("permis : libellé sans parenthèse; absent = omis", () => {
    const html = remplirEntente("courtiers", champs(), { titreType: "Courtier immobilier", envoyeeAt: ENVOYEE_AT, identite: IDENTITE_OPERATRICE });
    expect(paragrapheParties(html)).toContain("Permis OACIQ ou AMF D1234");
    const sans = remplirEntente("designers", champs({ permis: "", entreprise: "" }), { titreType: "Designer intérieur", envoyeeAt: ENVOYEE_AT, identite: IDENTITE_OPERATRICE });
    const p = paragrapheParties(sans);
    expect(p).not.toContain("NEQ");
    expect(p).toContain("designer intérieur");
    // Sans entreprise, l'annexe reprend le nom.
    expect(annexe(sans)).not.toContain("RE/MAX");
  });

  it("échappe le texte saisi par le partenaire", () => {
    const x = "<script>alert(1)</script>";
    const html = remplirEntente("courtiers", champs({ nom: x, entreprise: x, adresse: x, permis: x }), {
      titreType: x,
      envoyeeAt: ENVOYEE_AT, identite: IDENTITE_OPERATRICE,
      signature: { imageDataUrl: PNG, at: SIGNEE_AT, ip: x },
    });
    expect(html).not.toContain("<script>alert");
    expect(paragrapheParties(html)).toContain("&lt;script&gt;");
    expect(tableauSignatures(html)).toContain("&lt;script&gt;");
    expect(annexe(html)).toContain("&lt;script&gt;");
  });

  it("modèle inconnu → erreur", () => {
    expect(() => remplirEntente("plombiers", champs(), { titreType: "Plombier", envoyeeAt: ENVOYEE_AT, identite: IDENTITE_OPERATRICE })).toThrow(/inconnu/);
  });
});

describe("validerChamps / champsParDefaut / modelePour", () => {
  it("courtiers : permis requis", () => {
    expect(validerChamps("courtiers", champs())).toEqual([]);
    expect(validerChamps("courtiers", champs({ permis: "  " }))).toEqual([`${PERMIS.courtiers.libelle} : requis.`]);
  });

  it("designers : permis facultatif", () => {
    expect(validerChamps("designers", champs({ permis: "" }))).toEqual([]);
  });

  it("nom, adresse, téléphone et courriel", () => {
    const e = validerChamps("designers", champs({ nom: "J", adresse: " ", telephone: "555-1234", courriel: "pas un courriel" }));
    expect(e).toHaveLength(4);
    expect(e.join(" ")).toMatch(/nom complet/);
    expect(e.join(" ")).toMatch(/adresse/);
    expect(e.join(" ")).toMatch(/téléphone/);
    expect(e.join(" ")).toMatch(/courriel/);
    expect(validerChamps("designers", champs({ telephone: "+1 (418) 555-1234", courriel: " a@b.ca " }))).toEqual([]);
    expect(validerChamps("designers", champs({ courriel: "a@b" }))).toHaveLength(1);
  });

  it("champsParDefaut : reprend la fiche", () => {
    expect(champsParDefaut({ nom: "Julie", agence: "RE/MAX Accès", phone: "+14185551234", email: "j@x.ca" })).toEqual({
      nom: "Julie",
      entreprise: "RE/MAX Accès",
      permis: "",
      adresse: "",
      telephone: "+14185551234",
      courriel: "j@x.ca",
    });
    expect(champsParDefaut({ nom: "Julie", agence: null, phone: null, email: null })).toMatchObject({ entreprise: "", telephone: "", courriel: "" });
  });

  it.each([
    ["Courtier hypothécaire", "courtiers"],
    ["Courtier immobilier", "courtiers"],
    ["Gestionnaire immobilier", "gestionnaires"],
    ["Designer intérieur", "designers"],
    ["Expert en sinistre", "experts-sinistre"],
    ["Plombier", null],
    ["", null],
  ])("modelePour(%s) → %s", (type, cle) => {
    expect(modelePour(type)).toBe(cle);
  });
});

describe("liens signés", () => {
  it("aller-retour signature de l'entente", () => {
    const lien = lienSignatureEntente("ent1");
    expect(lien).toBe(`https://crm.test/partenaire/entente/ent1/${signatureEntente("ent1")}`);
    const sig = lien.split("/").pop()!;
    expect(verifierSignatureEntente("ent1", sig)).toBe(true);
    expect(verifierSignatureEntente("ent2", sig)).toBe(false);
    expect(verifierSignatureEntente("ent1", "0".repeat(sig.length))).toBe(false);
    expect(verifierSignatureEntente("ent1", "abc")).toBe(false);
    expect(verifierSignatureEntente("ent1", "")).toBe(false);
  });

  it("lien d'envoi distinct de celui de signature", () => {
    const sig = lienEnvoiEntente("ref1").split("/").pop()!;
    expect(lienEnvoiEntente("ref1")).toContain("/partenaire/entente/envoyer/ref1/");
    expect(verifierSignatureEnvoi("ref1", sig)).toBe(true);
    expect(verifierSignatureEntente("ref1", sig)).toBe(false);
    expect(sig).toBe(signatureEnvoi("ref1"));
  });

  it("AUTH_SECRET vide → jamais valide", () => {
    vi.stubEnv("AUTH_SECRET", "");
    expect(verifierSignatureEntente("ent1", signatureEntente("ent1"))).toBe(false);
    expect(verifierSignatureEnvoi("ref1", signatureEnvoi("ref1"))).toBe(false);
  });
});

const referrer = (extra: Record<string, unknown> = {}) => ({
  id: "ref1",
  nom: "Julie Tremblay",
  agence: "RE/MAX Accès",
  type: "Courtier immobilier",
  email: "julie@remax.test",
  emailOptOut: false,
  appelPrevuAt: null,
  ...extra,
});

describe("envoyerEntente", () => {
  it("partenaire sans courriel / désabonné / métier sans modèle → erreur, rien d'envoyé", async () => {
    h.db.referrer.findUnique.mockResolvedValueOnce(null);
    expect(await envoyerEntente("ref1")).toEqual({ ok: false, erreur: "Partenaire introuvable." });
    h.db.referrer.findUnique.mockResolvedValueOnce(referrer({ email: null }));
    expect(await envoyerEntente("ref1")).toMatchObject({ ok: false, erreur: expect.stringMatching(/pas de courriel/) });
    h.db.referrer.findUnique.mockResolvedValueOnce(referrer({ emailOptOut: true }));
    expect(await envoyerEntente("ref1")).toMatchObject({ ok: false, erreur: expect.stringMatching(/désabonné/) });
    h.db.referrer.findUnique.mockResolvedValueOnce(referrer({ type: "Plombier" }));
    expect(await envoyerEntente("ref1")).toMatchObject({ ok: false, erreur: expect.stringMatching(/Aucun modèle/) });
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.db.ententePartenaire.create).not.toHaveBeenCalled();
  });

  it("déjà signée → erreur", async () => {
    h.db.referrer.findUnique.mockResolvedValue(referrer());
    h.db.ententePartenaire.findFirst.mockResolvedValueOnce({ id: "ent0" });
    expect(await envoyerEntente("ref1")).toEqual({ ok: false, erreur: "Ce partenaire a déjà signé son entente." });
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("crée l'entente ENVOYEE et courriel le lien de signature", async () => {
    h.db.referrer.findUnique.mockResolvedValue(referrer());
    h.db.ententePartenaire.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    h.db.ententePartenaire.create.mockResolvedValue({ id: "ent1" });
    const issue = await envoyerEntente("ref1", ENVOYEE_AT);
    expect(issue).toEqual({ ok: true, ententeId: "ent1", deja: false });
    expect(h.db.ententePartenaire.create).toHaveBeenCalledWith({ data: { organizationId: "org_principale", referrerId: "ref1", modele: "courtiers", statut: "ENVOYEE", envoyeeAt: ENVOYEE_AT } });
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    const mail = h.sendEmail.mock.calls[0][0];
    expect(mail.to).toBe("julie@remax.test");
    expect(mail.html).toContain(lienSignatureEntente("ent1"));
    expect(mail.html).toContain("Bonjour Julie,");
    expect(mail.html).toContain("Rien ne vous engage tant que vous ne l'avez pas signée");
    expect(mail.html).not.toMatch(/comme convenu|notre échange/i); // Sonia Essai, 2026-11-06
    expect(h.db.referrerMessage.create).toHaveBeenCalledWith({ data: expect.objectContaining({ referrerId: "ref1", canal: "EMAIL", sens: "SORTANT" }) });
    expect(h.db.auditLog.create.mock.calls[0][0].data).toMatchObject({ entityType: "REFERENCEMENT", userName: "Ententes", summary: expect.stringMatching(/^Entente — envoyée à Julie Tremblay/) });
  });

  it("parTexto : pas de courriel, renvoie le lien (même sans adresse)", async () => {
    h.db.referrer.findUnique.mockResolvedValueOnce(referrer({ email: null }));
    h.db.ententePartenaire.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    h.db.ententePartenaire.create.mockResolvedValue({ id: "ent1" });
    const issue = await envoyerEntente("ref1", ENVOYEE_AT, { parTexto: true });
    expect(issue).toEqual({ ok: true, ententeId: "ent1", deja: false, lien: lienSignatureEntente("ent1") });
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("ENVOYEE existante → renvoie le même lien (deja)", async () => {
    h.db.referrer.findUnique.mockResolvedValue(referrer());
    h.db.ententePartenaire.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "ent7", statut: "ENVOYEE" });
    expect(await envoyerEntente("ref1")).toEqual({ ok: true, ententeId: "ent7", deja: true });
    expect(h.db.ententePartenaire.create).not.toHaveBeenCalled();
    expect(h.sendEmail.mock.calls[0][0].html).toContain(lienSignatureEntente("ent7"));
    expect(h.sendEmail.mock.calls[0][0].html).toContain("Je vous renvoie le lien");
    expect(h.db.auditLog.create.mock.calls[0][0].data.summary).toMatch(/^Entente — renvoyée à /);
  });
});

describe("signerEntente", () => {
  const ent = (extra: Record<string, unknown> = {}) => ({
    id: "ent1",
    referrerId: "ref1",
    modele: "courtiers",
    statut: "ENVOYEE",
    envoyeeAt: ENVOYEE_AT,
    referrer: referrer(),
    ...extra,
  });
  const saisie = (extra: Record<string, unknown> = {}) => ({ champs: champs(), consentement: true, signaturePng: PNG, ip: "203.0.113.9", ...extra });

  it("entente introuvable, annulée ou déjà signée", async () => {
    h.db.ententePartenaire.findUnique.mockResolvedValueOnce(null);
    expect(await signerEntente("x", saisie())).toMatchObject({ ok: false, erreurs: [expect.stringMatching(/plus valide/)] });
    h.db.ententePartenaire.findUnique.mockResolvedValueOnce(ent({ statut: "ANNULEE" }));
    expect(await signerEntente("ent1", saisie())).toMatchObject({ ok: false, erreurs: [expect.stringMatching(/plus valide/)] });
    h.db.ententePartenaire.findUnique.mockResolvedValueOnce(ent({ statut: "SIGNEE" }));
    expect(await signerEntente("ent1", saisie())).toEqual({ ok: false, erreurs: ["Cette entente est déjà signée."] });
  });

  it("erreurs de saisie : champs, consentement, signature", async () => {
    h.db.ententePartenaire.findUnique.mockResolvedValue(ent());
    const r = await signerEntente("ent1", saisie({ champs: champs({ permis: "" }), consentement: false, signaturePng: "data:image/png;base64,AAAA" }));
    expect(r.ok).toBe(false);
    const erreurs = (r as { erreurs: string[] }).erreurs;
    expect(erreurs).toHaveLength(3);
    expect(erreurs.join(" ")).toMatch(/Permis OACIQ/);
    expect(erreurs.join(" ")).toMatch(/Cochez/);
    expect(erreurs.join(" ")).toMatch(/Signez/);
    expect(await signerEntente("ent1", saisie({ signaturePng: "javascript:alert(1)" }))).toMatchObject({ ok: false, erreurs: [expect.stringMatching(/Signez/)] });
    expect(h.db.ententePartenaire.updateMany).not.toHaveBeenCalled();
    expect(h.put).not.toHaveBeenCalled();
  });

  it("signature : SIGNEE, partenaire ACTIF, copie courriellée", async () => {
    h.db.ententePartenaire.findUnique.mockResolvedValue(ent());
    h.db.ententePartenaire.updateMany.mockResolvedValue({ count: 1 });
    h.db.referrer.update.mockResolvedValue({});
    expect(await signerEntente("ent1", saisie(), SIGNEE_AT)).toEqual({ ok: true });

    expect(h.put).toHaveBeenCalledTimes(1);
    expect(h.put.mock.calls[0][0]).toMatch(/^signature-entente-.*\.png$/);
    const maj = h.db.ententePartenaire.updateMany.mock.calls[0][0];
    expect(maj.where).toEqual({ id: "ent1", statut: "ENVOYEE", organizationId: "org_principale" });
    expect(maj.data).toMatchObject({ statut: "SIGNEE", signataireNom: "Julie Tremblay", signeeIp: "203.0.113.9", signeeAt: SIGNEE_AT });
    expect(maj.data.htmlSigne).toContain("Signée en ligne par <b>Julie Tremblay</b>");
    expect(maj.data.htmlSigne).toContain(`<img src="${PNG}"`);
    expect(h.db.referrer.update).toHaveBeenCalledWith({ where: { id: "ref1", organizationId: "org_principale" }, data: expect.objectContaining({ statut: "ACTIF" }) });
    expect(h.db.auditLog.create.mock.calls[0][0].data.summary).toBe("Entente — signée par Julie Tremblay (RE/MAX Accès)");
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
    expect(h.sendEmail.mock.calls[0][0].to).toBe("julie@remax.test");
    expect(h.sendEmail.mock.calls[0][0].html).toContain(lienSignatureEntente("ent1"));
  });

  it("signée entre-temps (course) → déjà signée, partenaire inchangé", async () => {
    h.db.ententePartenaire.findUnique.mockResolvedValue(ent());
    h.db.ententePartenaire.updateMany.mockResolvedValue({ count: 0 });
    expect(await signerEntente("ent1", saisie())).toEqual({ ok: false, erreurs: ["Cette entente est déjà signée."] });
    expect(h.db.referrer.update).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("courriel de copie en échec : la signature reste valide", async () => {
    h.db.ententePartenaire.findUnique.mockResolvedValue(ent());
    h.db.ententePartenaire.updateMany.mockResolvedValue({ count: 1 });
    h.db.referrer.update.mockResolvedValue({});
    h.sendEmail.mockRejectedValueOnce(new Error("gmail en panne"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await signerEntente("ent1", saisie())).toEqual({ ok: true });
  });
});

describe("après l'appel", () => {
  const APPEL = new Date("2026-11-05T15:00:00Z");
  const job = { id: "job1", payload: { referrerId: "ref1" } };

  it("planifierSuiviApresAppel : annule l'attente puis planifie appel + 30 min", async () => {
    h.db.scheduledJob.updateMany.mockResolvedValue({ count: 1 });
    h.db.scheduledJob.create.mockResolvedValue({});
    await planifierSuiviApresAppel("ref1", APPEL);
    expect(h.db.scheduledJob.updateMany).toHaveBeenCalledWith({
      where: { type: TYPE_JOB_APRES_APPEL, status: "PENDING", payload: { path: ["referrerId"], equals: "ref1" }, organizationId: "org_principale" },
      data: { status: "CANCELLED" },
    });
    expect(h.db.scheduledJob.create).toHaveBeenCalledWith({
      data: { organizationId: "org_principale", type: TYPE_JOB_APRES_APPEL, runAt: new Date("2026-11-05T15:30:00Z"), status: "PENDING", payload: { referrerId: "ref1" } },
    });
    expect(h.db.scheduledJob.updateMany.mock.invocationCallOrder[0]).toBeLessThan(h.db.scheduledJob.create.mock.invocationCallOrder[0]);
  });

  it("appel déplacé plus tard → reporte (runAt mis à jour), pas de texto", async () => {
    h.db.referrer.findUnique.mockResolvedValue({ appelPrevuAt: new Date("2026-11-06T15:00:00Z") });
    expect(await traiterApresAppel(job, new Date("2026-11-05T15:30:00Z"))).toBe("reporte");
    expect(h.db.scheduledJob.update).toHaveBeenCalledWith({ where: { id: "job1", organizationId: "org_principale" }, data: { runAt: new Date("2026-11-06T15:30:00Z") } });
    expect(h.texterAdmin).not.toHaveBeenCalled();
  });

  it("pas d'appel au dossier → rien", async () => {
    h.db.referrer.findUnique.mockResolvedValue({ appelPrevuAt: null });
    expect(await traiterApresAppel(job, APPEL)).toBe("rien");
    expect(h.texterAdmin).not.toHaveBeenCalled();
  });

  it("appel passé → texto à l'admin avec le lien d'envoi", async () => {
    h.db.referrer.findUnique.mockResolvedValueOnce({ appelPrevuAt: APPEL }).mockResolvedValueOnce(referrer());
    h.db.ententePartenaire.findFirst.mockResolvedValue(null);
    expect(await traiterApresAppel(job, new Date("2026-11-05T15:31:00Z"))).toBe("fait");
    expect(h.texterAdmin).toHaveBeenCalledTimes(1);
    const texto = h.texterAdmin.mock.calls[0][0] as string;
    expect(texto).toContain("Julie Tremblay (RE/MAX Accès)");
    expect(texto).toContain(lienEnvoiEntente("ref1"));
    expect(h.db.auditLog.create.mock.calls[0][0].data.summary).toMatch(/^Entente — lien d'envoi texté/);
    expect(h.db.scheduledJob.update).not.toHaveBeenCalled();
  });

  it("entente déjà envoyée → pas de texto", async () => {
    h.db.referrer.findUnique.mockResolvedValueOnce({ appelPrevuAt: APPEL }).mockResolvedValueOnce(referrer());
    h.db.ententePartenaire.findFirst.mockResolvedValue({ statut: "ENVOYEE" });
    expect(await traiterApresAppel(job, new Date("2026-11-05T16:00:00Z"))).toBe("rien");
    expect(h.texterAdmin).not.toHaveBeenCalled();
  });
});
