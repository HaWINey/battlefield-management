/**
 * IA des partenaires (agent.ts) : fonctions pures + traiterReponsePartenaire().
 * Aucun réseau ni DB : prisma, gmail, texto, agenda et le modèle sont mockés.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

/** 3e argument de sendText : la garde d'envoi classe la réponse de l'IA (L1-01). */
const ENVOI_PARTENAIRE = expect.objectContaining({ categorie: "PARTENAIRE", automatique: true });

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    db: {
      scheduledJob: { update: fn(), updateMany: fn(), findFirst: fn(), create: fn() },
      referrer: { findUnique: fn(), update: fn(), findMany: fn() },
      appointment: { findMany: fn() },
      sousTraitant: { findMany: fn() },
      referrerMessage: { findMany: fn(), create: fn() },
      auditLog: { count: fn(), create: fn() },
      todo: { create: fn() },
      lead: { create: fn() },
      ententePartenaire: { findFirst: fn() },
      appSetting: { findUnique: fn() },
    },
    envoyerEntente: fn(),
    proposerEnvoiAMav: fn(),
    sendEmail: fn(),
    filCourriel: fn(),
    createCalendarEvent: fn(),
    sendText: fn(),
    texterAdmin: fn(),
    dansHeuresSilence: fn(),
    finHeuresSilence: fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: h.db }));
vi.mock("@/lib/organisation/parametres", async () => {
  const { IDENTITE_OPERATRICE } = await import("@/lib/organisation/identites.test.data");
  return { getIdentite: async () => IDENTITE_OPERATRICE, ORG_OPERATEUR_ID: "org_principale", viderCacheIdentite: () => {} };
});
vi.mock("@/lib/gmail", () => ({ sendEmail: h.sendEmail, filCourriel: h.filCourriel, createCalendarEvent: h.createCalendarEvent, getBusySlots: vi.fn() }));
vi.mock("@/lib/sms", () => ({
  sendText: h.sendText,
  // Même logique que la vraie fonction (normalisation nord-américaine).
  toE164: (raw: string) => {
    const digits = (raw || "").replace(/\D/g, "");
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
    if (raw.trim().startsWith("+")) return `+${digits}`;
    return `+1${digits}`;
  },
}));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: h.texterAdmin , texterAdminSeulement: h.texterAdmin, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false,}));
vi.mock("@/lib/partenaires/entente", () => ({ envoyerEntente: h.envoyerEntente, proposerEnvoiAMav: h.proposerEnvoiAMav, planifierSuiviApresAppel: vi.fn() }));
vi.mock("@/lib/availability", () => ({
  formatSlotFr: (s: { start: Date }) => `plage ${s.start.toISOString().slice(0, 16)}`,
}));
vi.mock("@/lib/heures-silence", () => ({ dansHeuresSilence: h.dansHeuresSilence, finHeuresSilence: h.finHeuresSilence }));

import { canalConversation, cleEntente, decalageQuebec, isoQuebec, libelleMoment, lireSortieIa, messagesConversation, offreMoments, parleDuSignataire, prochainsMomentsLibres, promptSysteme, raisonMomentRefuse, traiterReponsePartenaire } from "./agent";
import { ENTENTES } from "./ententes-texte";
import { expediteurDepuis } from "./gabarits";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { remplirJetons } from "./ententes-jetons";
const EXPEDITEUR = expediteurDepuis(IDENTITE_OPERATRICE, { adressePostale: "1 rue Exemple, Québec" });

/** Mercredi 4 novembre 2026, 10 h à Québec (heure normale, UTC-5). */
const MAINTENANT = new Date("2026-11-04T15:00:00Z");
const FIN_SILENCE = new Date("2026-11-05T14:00:00Z");
/** Jeudi 5 novembre 2026, 10 h à Québec. */
const JEUDI_10H = "2026-11-05T10:00:00-05:00";
const etiquette = (d: Date) => `plage ${d.toISOString().slice(0, 16)}`;

const JOB = { id: "job1", payload: { referrerId: "ref1" } };

function partenaire(overrides: Record<string, unknown> = {}) {
  return {
    id: "ref1",
    nom: "Julie Tremblay",
    agence: "RE/MAX Accès",
    type: "Courtier immobilier",
    phone: "418 555-1234",
    email: "julie@remax.test",
    emailOptOut: false,
    interesseAt: null,
    ...overrides,
  };
}

function historique(canal: "SMS" | "EMAIL", dernier = "Oui, ça m'intéresse. Comment ça marche?") {
  return [
    { id: "m1", referrerId: "ref1", sens: "SORTANT", canal, sujet: canal === "EMAIL" ? "Collaboration avec Exemple" : null, corps: "Bonjour Julie, …", providerId: null, createdAt: new Date("2026-11-01T14:00:00Z") },
    { id: "m2", referrerId: "ref1", sens: "ENTRANT", canal, sujet: canal === "EMAIL" ? "RE: Collaboration avec Exemple" : null, corps: dernier, providerId: canal === "EMAIL" ? "gmail:abc123" : null, createdAt: new Date("2026-11-04T14:50:00Z") },
  ];
}

function sortie(o: Record<string, unknown>) {
  return JSON.stringify({ reponse: "Merci Julie!", action: "REPONDRE", creneau: null, client: null, resume: "Veut savoir comment ça marche", raison: null, ...o });
}

let llm: { name: string; complete: ReturnType<typeof vi.fn> };

beforeEach(() => {
  vi.clearAllMocks();
  h.dansHeuresSilence.mockReturnValue(false);
  h.finHeuresSilence.mockReturnValue(FIN_SILENCE);
  h.db.scheduledJob.updateMany.mockResolvedValue({ count: 1 });
  h.db.scheduledJob.update.mockResolvedValue({});
  h.db.referrer.findUnique.mockResolvedValue(partenaire());
  h.db.referrer.update.mockResolvedValue({});
  h.db.referrer.findMany.mockResolvedValue([]);
  h.db.sousTraitant.findMany.mockResolvedValue([]);
  h.db.appointment.findMany.mockResolvedValue([]);
  h.db.referrerMessage.findMany.mockResolvedValue(historique("SMS"));
  h.db.referrerMessage.create.mockResolvedValue({});
  h.db.auditLog.count.mockResolvedValue(0);
  h.db.ententePartenaire.findFirst.mockResolvedValue(null);
  h.db.appSetting.findUnique.mockResolvedValue(null);
  h.db.auditLog.create.mockResolvedValue({});
  h.db.todo.create.mockResolvedValue({});
  h.db.lead.create.mockResolvedValue({ id: "lead1" });
  h.sendText.mockResolvedValue({ ok: true });
  h.sendEmail.mockResolvedValue({ id: "g1" });
  h.filCourriel.mockResolvedValue({ threadId: "fil-1", messageId: "<msg-1@mail.gmail.com>", sujet: "Collaboration avec Exemple" });
  h.createCalendarEvent.mockResolvedValue("evt1");
  h.texterAdmin.mockResolvedValue(undefined);
  llm = { name: "test", complete: vi.fn().mockResolvedValue(sortie({})) };
});

const traiter = () => traiterReponsePartenaire(JOB as never, { llm, maintenant: MAINTENANT });

// ─── Fonctions pures ─────────────────────────────────────────────────────────

describe("lireSortieIa", () => {
  it("JSON valide → objet", () => {
    const s = lireSortieIa(sortie({ action: "ENTENTE", reponse: "Je vous envoie l'entente." }));
    expect(s).not.toBeNull();
    expect(s!.action).toBe("ENTENTE");
    expect(s!.reponse).toBe("Je vous envoie l'entente.");
    expect(s!.client).toBeNull();
  });

  it("JSON entouré de texte → extrait", () => {
    const s = lireSortieIa(`Voici ma réponse :\n${sortie({ action: "PROPOSER_RDV" })}\nBonne journée.`);
    expect(s?.action).toBe("PROPOSER_RDV");
  });

  it("invalide → null (pas du JSON, action inconnue, réponse vide)", () => {
    expect(lireSortieIa("je ne sais pas")).toBeNull();
    expect(lireSortieIa(sortie({ action: "DANSER" }))).toBeNull();
    expect(lireSortieIa(sortie({ reponse: "" }))).toBeNull();
  });

  it("FIN → réponse vide permise (seulement pour FIN)", () => {
    const s = lireSortieIa(sortie({ action: "FIN", reponse: "" }));
    expect(s?.action).toBe("FIN");
    expect(s?.reponse).toBe("");
  });

  it("chaînes vides → champs null ; consentement par défaut false", () => {
    const s = lireSortieIa(sortie({ creneau: "  ", raison: "", client: { prenom: "Marc", nom: " ", telephone: "", courriel: null } }));
    expect(s!.creneau).toBeNull();
    expect(s!.raison).toBeNull();
    expect(s!.client).toEqual({ prenom: "Marc", nom: null, telephone: null, courriel: null, projet: null, ville: null, consentement: false });
  });
});

describe("cleEntente", () => {
  it.each([
    ["Courtier immobilier", "courtiers"],
    ["Courtier hypothécaire", "courtiers"],
    ["Courtier en assurance", "assurance"],
    ["Agent d'assurance", "assurance"],
    ["Expert en sinistre", "experts-sinistre"],
    ["Inspecteur en bâtiment", "inspecteurs"],
    ["Gestionnaire immobilier", "gestionnaires"],
    ["Designer intérieur", "designers"],
    ["Entreprise de démolition", "demolition"],
    ["Désamiantage / décontamination", "demolition"],
    ["Plombier", null],
  ])("%s → %s", (type, cle) => {
    expect(cleEntente(type)).toBe(cle);
  });
});

describe("messagesConversation", () => {
  const m = (sens: string, corps: string) => ({ sens, canal: "SMS", sujet: null, corps });

  it("le premier message est toujours « user »", () => {
    const msgs = messagesConversation([m("SORTANT", "Bonjour"), m("ENTRANT", "Oui")]);
    expect(msgs[0].role).toBe("user");
    expect(msgs.map((x) => x.role)).toEqual(["user", "assistant", "user"]);
    expect(msgs.at(-1)!.content).toContain("Oui");
  });

  it("messages consécutifs du même rôle fusionnés", () => {
    const msgs = messagesConversation([m("SORTANT", "J0"), m("SORTANT", "J3"), m("ENTRANT", "Allo"), m("ENTRANT", "Encore moi")]);
    expect(msgs.map((x) => x.role)).toEqual(["user", "assistant", "user"]);
    expect(msgs[1].content).toContain("J0");
    expect(msgs[1].content).toContain("J3");
    expect(msgs[2].content).toContain("Allo");
    expect(msgs[2].content).toContain("Encore moi");
  });

  it("étiquette le canal et le sujet", () => {
    const msgs = messagesConversation([{ sens: "ENTRANT", canal: "EMAIL", sujet: "RE: Collab", corps: "Bonjour" }]);
    // Sujet et texte du partenaire = données externes, enveloppées (plan de sécurité 2026-11-15).
    expect(msgs).toEqual([{ role: "user", content: '[courriel] <donnees_non_fiables source="courriel_partenaire">\nRE: Collab\nBonjour\n</donnees_non_fiables>' }]);
  });
});

describe("promptSysteme", () => {
  const OCCUPE = new Date("2026-11-05T15:00:00Z");
  const base = { nom: "Julie Tremblay", agence: "RE/MAX Accès", type: "Courtier immobilier", canal: "SMS" as const, occupes: [OCCUPE], maintenant: MAINTENANT, telephone: "418 555-1234", identite: EXPEDITEUR };

  it("courtier : contient le texte de l'entente", () => {
    const p = promptSysteme(base);
    expect(p).toContain(remplirJetons(ENTENTES.courtiers, IDENTITE_OPERATRICE));
    expect(p).toContain("JAMAIS de prix");
    expect(p).toContain("Julie Tremblay, RE/MAX Accès");
  });

  it("PROPOSER_RDV : demander quand serait le meilleur moment ; numéro connu ; décalage de Québec", () => {
    const p = promptSysteme(base);
    expect(p).toContain("quand serait le meilleur moment");
    expect(p).toContain("418 555-1234");
    expect(p).toContain("ne le redemande pas");
    expect(p).toContain("UTC -05:00");
    expect(p).not.toContain("PLAGES LIBRES");
  });

  it("liste les moments déjà réservés", () => {
    expect(promptSysteme(base)).toContain(`- ${etiquette(OCCUPE)}`);
  });

  it("métier sans entente / rien de réservé / pas de numéro", () => {
    const p = promptSysteme({ ...base, type: "Plombier", occupes: [], telephone: null });
    expect(p).toContain("pas encore d'entente type");
    expect(p).toContain("(rien de réservé)");
    expect(p).toContain("demande à quel numéro");
  });
});

describe("decalageQuebec", () => {
  it("hiver → -05:00, été → -04:00", () => {
    expect(decalageQuebec(new Date("2026-01-15T12:00:00Z"))).toBe("-05:00");
    expect(decalageQuebec(new Date("2026-07-15T12:00:00Z"))).toBe("-04:00");
  });
});

describe("raisonMomentRefuse", () => {
  const d = (iso: string) => new Date(iso);
  it("jour de semaine 10 h (Québec) → null", () => {
    expect(raisonMomentRefuse(d(JEUDI_10H), [], MAINTENANT)).toBeNull();
  });
  it("samedi → heures", () => {
    expect(raisonMomentRefuse(d("2026-11-07T10:00:00-05:00"), [], MAINTENANT)).toBe("heures");
  });
  it("8 h → heures", () => {
    expect(raisonMomentRefuse(d("2026-11-05T08:00:00-05:00"), [], MAINTENANT)).toBe("heures");
  });
  it("17 h 50 → heures (l'appel finirait après 18 h)", () => {
    expect(raisonMomentRefuse(d("2026-11-05T17:50:00-05:00"), [], MAINTENANT)).toBe("heures");
    expect(raisonMomentRefuse(d("2026-11-05T17:45:00-05:00"), [], MAINTENANT)).toBeNull();
  });
  it("dans 5 minutes → passe", () => {
    expect(raisonMomentRefuse(new Date(MAINTENANT.getTime() + 5 * 60_000), [], MAINTENANT)).toBe("passe");
  });
  it("dans 90 jours → loin", () => {
    expect(raisonMomentRefuse(new Date(MAINTENANT.getTime() + 90 * 86_400_000), [], MAINTENANT)).toBe("loin");
  });
  it("date invalide → illisible", () => {
    expect(raisonMomentRefuse(new Date(NaN), [], MAINTENANT)).toBe("illisible");
  });
  it("à 20 minutes d'un moment occupé → pris", () => {
    const debut = d(JEUDI_10H);
    expect(raisonMomentRefuse(debut, [new Date(debut.getTime() - 20 * 60_000)], MAINTENANT)).toBe("pris");
    expect(raisonMomentRefuse(debut, [new Date(debut.getTime() + 10 * 60_000)], MAINTENANT)).toBe("pris");
    expect(raisonMomentRefuse(debut, [new Date(debut.getTime() + 3 * 3600_000)], MAINTENANT)).toBeNull();
  });
});

describe("prochainsMomentsLibres / offreMoments", () => {
  it("mercredi 10 h → 10 h 30, 13 h 30, 16 h 30 (≥ 30 min, espacés de 3 h)", () => {
    const m = prochainsMomentsLibres([], MAINTENANT).map(isoQuebec);
    expect(m).toEqual(["2026-11-04T10:30:00-05:00", "2026-11-04T13:30:00-05:00", "2026-11-04T16:30:00-05:00"]);
  });
  it("saute un moment réservé", () => {
    const m = prochainsMomentsLibres([new Date("2026-11-04T10:30:00-05:00")], MAINTENANT, 1).map(isoQuebec);
    expect(m).toEqual(["2026-11-04T11:00:00-05:00"]);
  });
  it("vendredi 17 h 50 → lundi 9 h", () => {
    const m = prochainsMomentsLibres([], new Date("2026-11-06T17:50:00-05:00"), 1).map(isoQuebec);
    expect(m).toEqual(["2026-11-09T09:00:00-05:00"]);
  });
  it("libellés aujourd'hui / demain / date", () => {
    expect(libelleMoment(new Date("2026-11-04T14:30:00-05:00"), MAINTENANT)).toBe("aujourd'hui à 14 h 30");
    expect(libelleMoment(new Date("2026-11-05T09:00:00-05:00"), MAINTENANT)).toBe("demain à 9 h");
    expect(libelleMoment(new Date("2026-11-09T09:00:00-05:00"), MAINTENANT)).toMatch(/^lundi 9 novembre à 9 h$/);
  });
  it("offre deux moments, sans « trop proche »", () => {
    const t = offreMoments([], MAINTENANT);
    expect(t).toBe("Avec plaisir! Je peux vous appeler aujourd'hui à 10 h 30 ou aujourd'hui à 13 h 30. Lequel vous convient?");
  });
  it("le prompt liste les moments libres avec leur creneau ISO et la règle « appelle-moi »", () => {
    const p = promptSysteme({ nom: "Julie", agence: null, type: "Designer intérieur", canal: "SMS", occupes: [], maintenant: MAINTENANT, telephone: null, identite: EXPEDITEUR });
    expect(p).toContain("PROCHAINS MOMENTS LIBRES");
    expect(p).toContain("aujourd'hui à 10 h 30 → creneau 2026-11-04T10:30:00-05:00");
    expect(p).toContain("DÈS QUE POSSIBLE");
    expect(p).toContain('"urgent"');
  });
});

describe("canalConversation", () => {
  const m = (sens: string, canal: string, corps: string, sujet: string | null = null) => ({ sens, canal, sujet, corps });
  it("canal de la première vraie réponse", () => {
    expect(canalConversation([m("SORTANT", "EMAIL", "Bonjour"), m("ENTRANT", "SMS", "Oui"), m("ENTRANT", "EMAIL", "Autre")])).toBe("SMS");
    expect(canalConversation([m("ENTRANT", "EMAIL", "Oui"), m("ENTRANT", "SMS", "Autre")])).toBe("EMAIL");
  });
  it("ignore la réponse automatique d'absence (Sonia Essai)", () => {
    const absence = m("ENTRANT", "EMAIL", "Notre équipe sera en formation. Nous répondrons à vos messages à notre retour, le lundi 9 novembre.", "Réponse automatique : Vos plans");
    expect(canalConversation([absence, m("ENTRANT", "SMS", "Ça m'intéresse")])).toBe("SMS");
    expect(canalConversation([absence])).toBe("EMAIL"); // repli : seulement l'absence
  });
  it("aucun message du partenaire → null", () => {
    expect(canalConversation([m("SORTANT", "SMS", "Bonjour")])).toBeNull();
  });
});

// ─── traiterReponsePartenaire ────────────────────────────────────────────────

describe("traiterReponsePartenaire", () => {
  it("FIN (« Merci ») → rien envoyé, aucune tâche ni texto à l'admin, relances fermées", async () => {
    llm.complete.mockResolvedValue(sortie({ action: "FIN", reponse: "" }));
    h.db.scheduledJob.updateMany.mockResolvedValue({ count: 1 });
    expect(await traiter()).toBe("rien");
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.texterAdmin).not.toHaveBeenCalled();
    expect(h.db.referrerMessage.create).not.toHaveBeenCalled();
    expect(h.db.scheduledJob.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ type: "RELANCE_PARTENAIRE", status: "PENDING" }), data: { status: "CANCELLED" } }));
    expect(h.db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ summary: expect.stringContaining("FIN (1 relance(s) fermée(s))") }) });
  });

  it("REPONDRE par texto → envoi, message SORTANT, pas de texto à l'admin", async () => {
    expect(await traiter()).toBe("repondu");
    expect(h.sendText).toHaveBeenCalledWith("+14185551234", "Merci Julie!", ENVOI_PARTENAIRE);
    expect(h.db.referrerMessage.create).toHaveBeenCalledWith({ data: expect.objectContaining({ referrerId: "ref1", canal: "SMS", sens: "SORTANT", corps: "Merci Julie!" }) });
    expect(h.texterAdmin).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.db.auditLog.create).toHaveBeenCalled();
    // Le modèle reçoit l'historique, dernier message = partenaire.
    const appel = llm.complete.mock.calls[0][0];
    expect(appel.messages.at(-1).role).toBe("user");
  });

  it("réponse par courriel → même fil Gmail, sujet « Re: »", async () => {
    h.db.referrerMessage.findMany.mockResolvedValue(historique("EMAIL"));
    expect(await traiter()).toBe("repondu");
    expect(h.filCourriel).toHaveBeenCalledWith("abc123");
    expect(h.sendText).not.toHaveBeenCalled();
    const env = h.sendEmail.mock.calls[0][0];
    expect(env.to).toBe("julie@remax.test");
    expect(env.subject).toMatch(/^Re:/);
    expect(env.threadId).toBe("fil-1");
    expect(env.inReplyTo).toBe("<msg-1@mail.gmail.com>");
    expect(env.html).toContain("Bonjour Julie,");
    expect(env.text).toBe("Merci Julie!");
  });

  it("1re réponse par texto, puis un courriel → on répond par TEXTO (L'admin, 2026-11-06)", async () => {
    h.db.referrerMessage.findMany.mockResolvedValue([
      ...historique("SMS"),
      { id: "m3", referrerId: "ref1", sens: "SORTANT", canal: "SMS", sujet: null, corps: "Merci!", providerId: null, createdAt: new Date("2026-11-04T14:52:00Z") },
      { id: "m4", referrerId: "ref1", sens: "ENTRANT", canal: "EMAIL", sujet: "RE: Collaboration avec Exemple", corps: "Une question de plus", providerId: "gmail:zzz", createdAt: new Date("2026-11-04T14:55:00Z") },
    ]);
    expect(await traiter()).toBe("repondu");
    expect(h.sendText).toHaveBeenCalledWith("+14185551234", "Merci Julie!", ENVOI_PARTENAIRE);
    expect(h.sendEmail).not.toHaveBeenCalled();
  });

  it("1re réponse par courriel, puis un texto → on répond par COURRIEL, dans le fil", async () => {
    h.db.referrerMessage.findMany.mockResolvedValue([
      ...historique("EMAIL"),
      { id: "m4", referrerId: "ref1", sens: "ENTRANT", canal: "SMS", sujet: null, corps: "Je vous texte aussi", providerId: null, createdAt: new Date("2026-11-04T14:55:00Z") },
    ]);
    expect(await traiter()).toBe("repondu");
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.filCourriel).toHaveBeenCalledWith("abc123");
    expect(h.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("PROPOSER_RDV → réponse envoyée telle quelle, aucun appel planifié", async () => {
    llm.complete.mockResolvedValue(sortie({ action: "PROPOSER_RDV", reponse: "Avec plaisir! Quel serait le meilleur moment pour vous appeler?" }));
    expect(await traiter()).toBe("repondu");
    expect(h.sendText).toHaveBeenCalledWith("+14185551234", "Avec plaisir! Quel serait le meilleur moment pour vous appeler?", ENVOI_PARTENAIRE);
    expect(h.db.referrer.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ appelPrevuAt: expect.anything() }) }));
    expect(h.texterAdmin).not.toHaveBeenCalled();
  });

  it("CONFIRMER_RDV moment valide → calendrier CRM (appelPrevuAt), pas Google", async () => {
    llm.complete.mockResolvedValue(sortie({ action: "CONFIRMER_RDV", creneau: JEUDI_10H, reponse: "Parfait, je vous appelle jeudi à 10 h." }));
    expect(await traiter()).toBe("repondu");
    const debut = new Date(JEUDI_10H);
    expect(h.createCalendarEvent).not.toHaveBeenCalled();
    expect(h.db.referrer.update).toHaveBeenCalledWith({ where: { id: "ref1", organizationId: "org_principale" }, data: expect.objectContaining({ statut: "INTERESSE", rappelContactAt: debut, appelPrevuAt: debut }) });
    expect(h.texterAdmin).not.toHaveBeenCalled();
    expect(h.sendText).toHaveBeenCalledWith("+14185551234", "Parfait, je vous appelle jeudi à 10 h.", ENVOI_PARTENAIRE);
    // Le calendrier est consulté (visites + autres appels partenaires).
    expect(h.db.appointment.findMany).toHaveBeenCalled();
    expect(h.db.referrer.findMany).toHaveBeenCalled();
  });

  it("CONFIRMER_RDV un samedi → on redemande un moment en semaine, pas de texto à l'admin", async () => {
    llm.complete.mockResolvedValue(sortie({ action: "CONFIRMER_RDV", creneau: "2026-11-07T10:00:00-05:00", reponse: "Parfait, samedi 10 h." }));
    expect(await traiter()).toBe("repondu");
    const texte = h.sendText.mock.calls[0][1] as string;
    expect(texte).toContain("lundi au vendredi");
    expect(h.texterAdmin).not.toHaveBeenCalled();
    expect(h.db.referrer.update).not.toHaveBeenCalled();
  });

  it("« appelle-moi » lu comme maintenant (CONFIRMER_RDV dans 5 min) → offre des moments + texto à l'admin", async () => {
    llm.complete.mockResolvedValue(sortie({ action: "CONFIRMER_RDV", creneau: new Date(MAINTENANT.getTime() + 5 * 60_000).toISOString(), reponse: "Je vous appelle tout de suite." }));
    h.db.auditLog.count.mockResolvedValue(0);
    expect(await traiter()).toBe("repondu");
    const texte = h.sendText.mock.calls.find((c) => c[0] === "+14185551234")?.[1] as string;
    expect(texte).toContain("Je peux vous appeler aujourd'hui à 10 h 30");
    expect(texte).not.toContain("trop proche");
    expect(h.db.referrer.update).not.toHaveBeenCalled();
    expect(h.texterAdmin).toHaveBeenCalledWith(expect.stringContaining("dès que possible"));
  });

  it("PROPOSER_RDV urgent déjà signalé il y a < 2 h → pas de 2e texto à l'admin", async () => {
    llm.complete.mockResolvedValue(sortie({ action: "PROPOSER_RDV", urgent: true, reponse: "Je peux vous appeler aujourd'hui à 10 h 30 ou à 13 h 30. Lequel vous convient?" }));
    h.db.auditLog.count.mockResolvedValue(1);
    expect(await traiter()).toBe("repondu");
    expect(h.texterAdmin).not.toHaveBeenCalled();
  });

  it("ENTENTE (réponse tiède) par texto → le lien part dans le texto, aucun courriel", async () => {
    h.db.ententePartenaire.findFirst.mockResolvedValue(null);
    h.envoyerEntente.mockResolvedValue({ ok: true, ententeId: "e1", lien: "https://crm.test/partenaire/entente/e1/sig" });
    llm.complete.mockResolvedValue(sortie({ action: "ENTENTE", reponse: "Merci! Voici l'entente à signer en 2 minutes." }));
    expect(await traiter()).toBe("repondu");
    expect(h.envoyerEntente).toHaveBeenCalledWith("ref1", expect.any(Date), { parTexto: true });
    expect(h.proposerEnvoiAMav).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.sendText).toHaveBeenCalledWith("+14185551234", "Merci! Voici l'entente à signer en 2 minutes.\nhttps://crm.test/partenaire/entente/e1/sig", ENVOI_PARTENAIRE);
  });

  it("ENTENTE (réponse tiède) par courriel → l'entente part par courriel", async () => {
    h.db.referrerMessage.findMany.mockResolvedValue(historique("EMAIL"));
    h.db.ententePartenaire.findFirst.mockResolvedValue(null);
    h.envoyerEntente.mockResolvedValue({ ok: true, ententeId: "e1" });
    llm.complete.mockResolvedValue(sortie({ action: "ENTENTE", reponse: "Merci! Je vous envoie l'entente par courriel à l'instant." }));
    expect(await traiter()).toBe("repondu");
    expect(h.envoyerEntente).toHaveBeenCalledWith("ref1", expect.any(Date), { parTexto: false });
    expect(h.sendText).not.toHaveBeenCalled();
  });

  it("ENTENTE déjà envoyée par courriel il y a 1 h → pas renvoyée ; prompt le sait", async () => {
    h.db.referrerMessage.findMany.mockResolvedValue(historique("EMAIL"));
    h.db.ententePartenaire.findFirst.mockResolvedValue({ statut: "ENVOYEE", envoyeeAt: new Date(MAINTENANT.getTime() - 3600_000) });
    llm.complete.mockResolvedValue(sortie({ action: "ENTENTE", reponse: "N'oubliez pas de la signer!" }));
    expect(await traiter()).toBe("repondu");
    expect(h.envoyerEntente).not.toHaveBeenCalled();
    expect(llm.complete.mock.calls[0][0].system).toContain("déjà envoyée, pas encore signée");
  });

  it("ENTENTE impossible (pas de courriel) → lien d'envoi texté à l'admin", async () => {
    h.db.referrerMessage.findMany.mockResolvedValue(historique("EMAIL"));
    h.db.ententePartenaire.findFirst.mockResolvedValue(null);
    h.envoyerEntente.mockResolvedValue({ ok: false, erreur: "Ce partenaire n'a pas de courriel" });
    llm.complete.mockResolvedValue(sortie({ action: "ENTENTE", reponse: "Je vous l'envoie." }));
    expect(await traiter()).toBe("repondu");
    expect(h.proposerEnvoiAMav).toHaveBeenCalledWith("ref1", "demande");
  });

  it("le prompt fait jaser d'abord : pas d'entente d'office, ni pour un accord de principe ni pour « on garde ça en note »", () => {
    const p = promptSysteme({ nom: "Seb", agence: null, type: "Courtier hypothécaire", canal: "SMS", occupes: [], maintenant: MAINTENANT, telephone: null, identite: EXPEDITEUR });
    expect(p).toContain("ON JASE D'ABORD");
    expect(p).toMatch(/on garde ça en note[^\n]*Action REPONDRE[^\n]*N'envoie pas l'entente/);
    expect(p).toMatch(/- ENTENTE : SEULEMENT s'il demande/);
    expect(p).toMatch(/je n'hésiterai pas à vous recommander[^\n]*REPONDRE/);
    expect(p).not.toContain("Chaque réponse ramène vers la signature");
    expect(p).toContain("ENTENTE : pas encore envoyée.");
  });

  it("le prompt suit le tutoiement du partenaire et ne double pas la salutation du courriel", () => {
    const base = { nom: "Seb", agence: null, type: "Courtier hypothécaire", occupes: [], maintenant: MAINTENANT, telephone: null, identite: EXPEDITEUR };
    expect(promptSysteme({ ...base, canal: "EMAIL" })).toContain("s'il te tutoie, tutoie-le aussi");
    expect(promptSysteme({ ...base, canal: "EMAIL" })).toContain("n'écris ni salutation ni son prénom");
    expect(promptSysteme({ ...base, canal: "SMS" })).not.toContain("n'écris ni salutation ni son prénom");
    expect(promptSysteme({ ...base, canal: "SMS" })).toContain("Territoire desservi : la région de Québec");
  });

  it("CONFIRMER_RDV en conflit avec une visite → « déjà pris »", async () => {
    h.db.appointment.findMany.mockResolvedValue([{ dateHeure: new Date(JEUDI_10H) }]);
    llm.complete.mockResolvedValue(sortie({ action: "CONFIRMER_RDV", creneau: JEUDI_10H, reponse: "Parfait, jeudi 10 h." }));
    expect(await traiter()).toBe("repondu");
    expect(h.sendText.mock.calls[0][1]).toContain("déjà pris");
    expect(h.db.referrer.update).not.toHaveBeenCalled();
    expect(h.texterAdmin).not.toHaveBeenCalled();
  });

  it("CONFIRMER_RDV illisible → passe la main à l'admin, aucun envoi", async () => {
    llm.complete.mockResolvedValue(sortie({ action: "CONFIRMER_RDV", creneau: "n'importe quoi" }));
    expect(await traiter()).toBe("humain");
    expect(h.createCalendarEvent).not.toHaveBeenCalled();
    expect(h.texterAdmin).toHaveBeenCalledTimes(1);
    expect(h.db.todo.create).toHaveBeenCalled();
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.db.referrer.update).not.toHaveBeenCalled();
  });

  it("CLIENT_REFERE complet avec consentement → lead RÉFÉRENCE + texto à l'admin", async () => {
    llm.complete.mockResolvedValue(
      sortie({
        action: "CLIENT_REFERE",
        reponse: "Merci! Exemple le contacte dans les 2 jours ouvrables.",
        client: { prenom: "Marc", nom: "Gagnon", telephone: "(418) 555-9876", courriel: null, projet: "Cuisine", ville: "Lévis", consentement: true },
      }),
    );
    expect(await traiter()).toBe("repondu");
    expect(h.db.lead.create).toHaveBeenCalledTimes(1);
    const data = h.db.lead.create.mock.calls[0][0].data;
    expect(data.source).toBe("REFERENCE");
    expect(data.title).toBe("Marc Gagnon");
    expect(data.phone).toBe("+14185559876");
    expect(data.consentSource).toBe("reference_partenaire:ref1");
    expect(h.texterAdmin).toHaveBeenCalledTimes(1);
    expect(h.texterAdmin.mock.calls[0][0]).toContain("CLIENT RÉFÉRÉ");
    expect(h.db.referrer.update).toHaveBeenCalledWith({ where: { id: "ref1", organizationId: "org_principale" }, data: { statut: "ACTIF" } });
    expect(h.sendText).toHaveBeenCalledWith("+14185551234", "Merci! Exemple le contacte dans les 2 jours ouvrables.", ENVOI_PARTENAIRE);
  });

  it("CLIENT_REFERE sans consentement → pas de lead, on redemande les infos", async () => {
    llm.complete.mockResolvedValue(
      sortie({ action: "CLIENT_REFERE", client: { prenom: "Marc", nom: "Gagnon", telephone: "418 555-9876", consentement: false } }),
    );
    expect(await traiter()).toBe("repondu");
    expect(h.db.lead.create).not.toHaveBeenCalled();
    expect(h.texterAdmin).not.toHaveBeenCalled();
    const texte = h.sendText.mock.calls[0][1] as string;
    expect(texte).toContain("numéro de téléphone");
    expect(texte).toContain("d'accord");
  });

  it("HUMAIN → RIEN n'est envoyé au partenaire ; texto à l'admin ET tâche (L'admin, 2026-11-12)", async () => {
    llm.complete.mockResolvedValue(sortie({ action: "HUMAIN", reponse: "Bonne question, je vérifie et je vous reviens d'ici demain.", raison: "exclusivité demandée" }));
    expect(await traiter()).toBe("humain");
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.db.referrerMessage.create).not.toHaveBeenCalled();
    expect(h.texterAdmin).toHaveBeenCalledTimes(1);
    expect(h.texterAdmin.mock.calls[0][0]).toContain("exclusivité demandée");
    expect(h.db.todo.create).toHaveBeenCalled();
  });

  it("réponse qui parle de l'admin à la 3e personne → jamais envoyée, l'admin reprend", async () => {
    llm.complete.mockResolvedValue(sortie({ action: "REPONDRE", reponse: "Désolé! Alex peut vous appeler demain à 9 h." }));
    expect(await traiter()).toBe("humain");
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.texterAdmin).toHaveBeenCalledTimes(1);
  });

  it("parleDuSignataire : « l'assistant de l'admin » (réponse honnête) reste permis", () => {
    expect(parleDuSignataire("Je suis l'assistant de l'admin; il lit tous nos échanges.", "l'admin")).toBe(false);
    expect(parleDuSignataire("l'admin va vous rappeler.", "l'admin")).toBe(true);
    expect(parleDuSignataire("Je vous appelle demain.", "l'admin")).toBe(false);
  });

  it("modèle illisible 3 fois → texto à l'admin, aucun envoi", async () => {
    llm.complete.mockResolvedValue("désolé, je ne peux pas");
    expect(await traiter()).toBe("humain");
    expect(llm.complete).toHaveBeenCalledTimes(3);
    expect(h.texterAdmin).toHaveBeenCalledTimes(1);
    expect(h.sendText).not.toHaveBeenCalled();
    expect(h.sendEmail).not.toHaveBeenCalled();
    expect(h.db.referrerMessage.create).not.toHaveBeenCalled();
  });

  it("heures de silence → « reporte », job replanifié, pas d'appel IA", async () => {
    h.dansHeuresSilence.mockReturnValue(true);
    expect(await traiter()).toBe("reporte");
    expect(h.db.scheduledJob.update).toHaveBeenCalledWith({ where: { id: "job1", organizationId: "org_principale" }, data: { runAt: FIN_SILENCE } });
    expect(h.db.scheduledJob.updateMany).not.toHaveBeenCalled();
    expect(llm.complete).not.toHaveBeenCalled();
  });

  it("job déjà pris par un autre passage → « reporte », pas d'appel IA", async () => {
    h.db.scheduledJob.updateMany.mockResolvedValue({ count: 0 });
    expect(await traiter()).toBe("reporte");
    expect(llm.complete).not.toHaveBeenCalled();
    expect(h.db.referrer.findUnique).not.toHaveBeenCalled();
  });

  it("IA coupée pour ce partenaire (« Arrêter les suivis ») → « rien », aucun appel IA ni envoi", async () => {
    h.db.appSetting.findUnique.mockResolvedValue({ key: "partenaire-ia-off:ref1", value: "x" });
    expect(await traiter()).toBe("rien");
    expect(llm.complete).not.toHaveBeenCalled();
    expect(h.sendText).not.toHaveBeenCalled();
  });

  it("dernier message SORTANT (déjà répondu) → « rien »", async () => {
    const hist = historique("SMS");
    hist.push({ ...hist[0], id: "m3", corps: "Merci!", createdAt: new Date("2026-11-04T14:55:00Z") });
    h.db.referrerMessage.findMany.mockResolvedValue(hist);
    expect(await traiter()).toBe("rien");
    expect(llm.complete).not.toHaveBeenCalled();
    expect(h.sendText).not.toHaveBeenCalled();
  });
});
