import * as React from "react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import JSZip from "jszip";

(globalThis as { React?: typeof React }).React ??= React;
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { draft, EMISSION } from "@/lib/marque/rendu-gabarits.test-helper";
import { mentionRendus, MAX_RENDUS_SOUMISSION } from "./soumission-rendus-texte";

/** Image de test : un aplat de couleur en JPEG 80 × 60 (sans sharp : illisible par Node 18 hors Docker). */
const image = async () => Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAA8AFADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwC9RRRUnvBRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQB/9k=", "base64");

describe("rendus IA dans la soumission (Clients unifiés, lot 4)", () => {
  it("mention IA : nomme l'entreprise, dit que le résultat peut différer", () => {
    expect(mentionRendus("Exemple")).toContain("générées par IA");
    expect(mentionRendus("Exemple")).toContain("engage Exemple");
    expect(MAX_RENDUS_SOUMISSION).toBe(4);
  });

  it("PDF : la page « Votre projet en images » s'ajoute seulement quand des rendus sont joints", async () => {
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const { SoumissionPdf } = await import("@/lib/pdf/soumission-pdf");
    const base = { identite: IDENTITE_OPERATRICE, d: draft(), type: "EXTERIEUR" as const, durees: [3, null], emission: EMISSION, numero: "SOU-2026-0001" };
    const sans = Buffer.from(await renderToBuffer(createElement(SoumissionPdf, base) as never));
    const src = await image();
    const avec = Buffer.from(await renderToBuffer(createElement(SoumissionPdf, { ...base, rendus: [{ src, legende: "Cuisine" }, { src, legende: "Salle de bain" }] }) as never));
    // L'image est incorporée (au moins sa taille en plus) et le texte de la section s'ajoute.
    expect(avec.length).toBeGreaterThan(sans.length + src.length);
  }, 60_000);

  it("Word : images et mention ajoutées", async () => {
    const { generateSoumissionDocx } = await import("@/lib/soumission-docx");
    const src = await image();
    const zip = await JSZip.loadAsync(await generateSoumissionDocx(IDENTITE_OPERATRICE, draft(), "", "EXTERIEUR", [3, null], EMISSION, "SOU-2026-0001", { rendus: [{ src, legende: "Cuisine", largeur: 80, hauteur: 60 }] }));
    const doc = await zip.file("word/document.xml")!.async("string");
    expect(doc).toContain("Votre projet en images");
    expect(doc).toContain("générées par IA");
    expect(Object.keys(zip.files).some((n) => n.startsWith("word/media/"))).toBe(true);
  }, 60_000);
});
