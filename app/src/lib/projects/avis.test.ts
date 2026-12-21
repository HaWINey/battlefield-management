import { beforeEach, describe, expect, it, vi } from "vitest";

const db = {
  project: { findUnique: vi.fn() },
  activity: { findFirst: vi.fn(), create: vi.fn() },
  document: { count: vi.fn() },
};
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: vi.fn(async () => ({ db, orgId: "org" })) }));
vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: vi.fn(async () => ({ nom: "Exemple", marque: {} })) }));
vi.mock("@/lib/marque/marque", () => ({ accentDocuments: () => "#db2777" }));
vi.mock("@/lib/public-link", () => ({ verifyProjectToken: () => true, publicSuiviUrl: (id: string) => `https://crm.test/suivi/${id}` }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn(async () => undefined) }));
const startChat = vi.fn();
vi.mock("@/lib/sms", () => ({ startChat: (...a: unknown[]) => startChat(...a) }));
const sendEmail = vi.fn();
vi.mock("@/lib/gmail", () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));

import { EnvoiRefuse } from "@/lib/envoi/erreurs";
import { envoyerDemandeAvis, horsHeuresAvis, MARQUE_ACTIVITE_AVIS } from "./avis";

const par = { id: "u1", name: "L'admin" };
// 14 h à Québec (19 h UTC en hiver).
const APRES_MIDI = new Date("2026-12-16T19:00:00Z");
// 21 h à Québec.
const SOIR = new Date("2026-12-17T02:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  process.env.GOOGLE_REVIEW_URL = "https://g.page/r/rose/review";
  delete process.env.QUIET_HOURS;
  db.project.findUnique.mockResolvedValue({ id: "p1", name: "Cuisine <b>", clientId: "c1", client: { name: "Julie <Tremblay>", phone: "4185550101", email: "julie@exemple.test" } });
  db.activity.findFirst.mockResolvedValue(null);
  db.document.count.mockResolvedValue(0);
  startChat.mockResolvedValue({ ok: true });
  sendEmail.mockResolvedValue(undefined);
});

describe("demande d'avis Google : garde-fous (L2B-05)", () => {
  it("déjà envoyée pour ce projet → refus avec la date, rien ne part", async () => {
    db.activity.findFirst.mockResolvedValue({ createdAt: new Date("2026-12-02T15:00:00Z") });
    const r = await envoyerDemandeAvis("p1", par, APRES_MIDI);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/déjà envoyée.*2 décembre 2026/);
    expect(startChat).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("21 h à Québec → refus (rien après 20 h), rien ne part et rien n'est planifié", async () => {
    const r = await envoyerDemandeAvis("p1", par, SOIR);
    expect(!r.ok && r.error).toMatch(/entre 9 h et 20 h/);
    expect(startChat).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(horsHeuresAvis(APRES_MIDI, undefined)).toBeNull();
    // Heures de silence plus larges (QUIET_HOURS) respectées aussi.
    expect(horsHeuresAvis(APRES_MIDI, "13-09")).not.toBeNull();
  });

  it("texto refusé par la garde (désabonné) : le courriel part, le refus est dit en clair", async () => {
    startChat.mockRejectedValue(new EnvoiRefuse("DESABONNE", "SMS"));
    const r = await envoyerDemandeAvis("p1", par, APRES_MIDI);
    expect(r.ok).toBe(true);
    expect(r.ok && r.avertissement).toContain("ce numéro s'est désabonné des textos (STOP)");
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(db.activity.create.mock.calls[0][0].data.contenu).toBe(`${MARQUE_ACTIVITE_AVIS} au client (courriel).`);
  });

  it("les deux canaux refusés → échec, aucune activité notée", async () => {
    startChat.mockRejectedValue(new EnvoiRefuse("DESABONNE", "SMS"));
    sendEmail.mockRejectedValue(new EnvoiRefuse("DESABONNE", "COURRIEL"));
    const r = await envoyerDemandeAvis("p1", par, APRES_MIDI);
    expect(!r.ok && r.error).toMatch(/^Rien n'a été envoyé — texto : Envoi refusé.*courriel : Envoi refusé/);
    expect(db.activity.create).not.toHaveBeenCalled();
  });

  it("noms échappés dans le courriel", async () => {
    await envoyerDemandeAvis("p1", par, APRES_MIDI);
    const html = sendEmail.mock.calls[0][0].html as string;
    expect(html).toContain("Julie &lt;Tremblay&gt;");
    expect(html).toContain("Cuisine &lt;b&gt;");
    expect(html).not.toContain("<Tremblay>");
  });
});
