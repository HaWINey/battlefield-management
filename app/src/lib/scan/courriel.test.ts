import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/gmail", () => ({ getAuthedClient: vi.fn(), getTokens: vi.fn() }));
vi.mock("@/lib/storage", () => ({ nouvelleCle: vi.fn(), stockage: vi.fn() }));
vi.mock("./file", () => ({ deposerRecu: vi.fn() }));

import {
  corpsCourriel, estCorpsFacture, noteCourriel, partiesFichiers, piecesRetenues, requeteGmail, typeFichier, MAX_OCTETS,
} from "@/lib/scan/courriel";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

describe("scan des factures reçues par courriel — code pur", () => {
  it("type : PDF et images seulement ; octet-stream décidé par l'extension ; jamais un SVG", () => {
    expect(typeFichier("f.pdf", "application/pdf")).toBe("application/pdf");
    expect(typeFichier("Facture 123.PDF", "application/octet-stream")).toBe("application/pdf");
    expect(typeFichier("recu.jpg", "image/jpg")).toBe("image/jpeg");
    expect(typeFichier("logo.svg", "image/svg+xml")).toBeNull();
    expect(typeFichier("devis.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBeNull();
  });

  it("pièces : plus de 25 Mo ignorées, images de moins de 20 Ko ignorées (logos), PDF gardé même petit", () => {
    const { retenues, ignorees } = piecesRetenues([
      { nom: "facture.pdf", mime: "application/pdf", taille: 8_000, attachmentId: "a" },
      { nom: "logo.png", mime: "image/png", taille: 6_000, attachmentId: "b" },
      { nom: "photo.jpg", mime: "image/jpeg", taille: 300_000, attachmentId: "c" },
      { nom: "enorme.pdf", mime: "application/pdf", taille: MAX_OCTETS + 1, attachmentId: "d" },
      { nom: "conditions.docx", mime: "application/msword", taille: 50_000, attachmentId: "e" },
    ]);
    expect(retenues.map((r) => r.attachmentId)).toEqual(["a", "c"]);
    expect(ignorees.map((i) => i.nom)).toEqual(["logo.png", "enorme.pdf", "conditions.docx"]);
  });

  it("corps de facture : un montant ET un mot facture / invoice / reçu", () => {
    expect(estCorpsFacture("Votre facture F-123 : total 1 234,56 $")).toBe(true);
    expect(estCorpsFacture("Invoice #88 — Amount due: $450.00")).toBe(true);
    expect(estCorpsFacture("Reçu de paiement\nMontant : 89,99")).toBe(true);
    expect(estCorpsFacture("Votre facture est disponible dans votre compte.")).toBe(false);
    expect(estCorpsFacture("Promo : 20,00 $ de rabais cette semaine")).toBe(false);
  });

  it("note : expéditeur puis objet, sans guillemets", () => {
    expect(noteCourriel('"Canac" <factures@canac.ca>', "Facture 4455")).toBe("De : Canac <factures@canac.ca> · Objet : Facture 4455");
    expect(noteCourriel("x@y.ca", "")).toBe("De : x@y.ca");
  });

  it("requête : libellé Facture, jamais nos envois, depuis l'activation", () => {
    const q = requeteGmail(Date.UTC(2026, 11, 17));
    expect(q).toContain("label:Facture");
    expect(q).toContain("-in:sent");
    expect(q).toContain("-from:me");
    expect(q).toContain(`after:${Date.UTC(2026, 11, 17) / 1000}`);
  });

  it("parties : pièces jointes imbriquées et texte du message", () => {
    const payload = {
      mimeType: "multipart/mixed",
      parts: [
        { mimeType: "multipart/alternative", parts: [
          { mimeType: "text/plain", body: { data: b64("Bonjour,\nci-joint la facture.\nTotal : 10,00 $") } },
          { mimeType: "text/html", body: { data: b64("<p>Bonjour</p>") } },
        ] },
        { mimeType: "application/pdf", filename: "F-1.pdf", body: { attachmentId: "att1", size: 40_000 } },
      ],
    };
    expect(partiesFichiers(payload)).toEqual([{ nom: "F-1.pdf", mime: "application/pdf", taille: 40_000, attachmentId: "att1" }]);
    expect(corpsCourriel(payload)).toBe("Bonjour,\nci-joint la facture.\nTotal : 10,00 $");
    expect(corpsCourriel({ mimeType: "text/html", body: { data: b64("<div>Facture</div><div>Total 5,00 $</div>") } })).toBe("Facture\n Total 5,00 $");
  });
});
