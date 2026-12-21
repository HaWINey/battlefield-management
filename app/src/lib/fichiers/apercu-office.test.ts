import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
import { genreOffice, tableurEnHtml, wordEnHtml, TABLEUR_MAX_LIGNES } from "./apercu-office";
import { apercuDe } from "./explorateur";

describe("genreOffice / apercuDe", () => {
  it("reconnaît Word et les tableurs par extension ou type", () => {
    expect(genreOffice(null, "Exemple #418.docx")).toBe("word");
    expect(genreOffice("application/octet-stream", "budget.XLSX")).toBe("tableur");
    expect(genreOffice("application/vnd.ms-excel", "x")).toBe("tableur");
    expect(genreOffice(null, "vieux.doc")).toBeNull();
    expect(genreOffice(null, "plan.pdf")).toBeNull();
  });
  it("aperçu par extension quand le type est inconnu", () => {
    expect(apercuDe("application/octet-stream", "IMG_0001.MOV")).toBe("video");
    expect(apercuDe(null, "note.m4a")).toBe("audio");
    expect(apercuDe(null, "soumission.docx")).toBe("office");
    expect(apercuDe(null, "liste.xlsx")).toBe("office");
    expect(apercuDe(null, "liste.csv")).toBe("texte");
    expect(apercuDe("image/heic", "a.heic")).toBe("image");
    expect(apercuDe(null, "archive.zip")).toBeNull();
  });
});

function classeur(lignes: unknown[][], feuilles = 1) {
  const wb = XLSX.utils.book_new();
  for (let i = 0; i < feuilles; i++) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lignes), `Feuille ${i + 1}`);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("tableurEnHtml", () => {
  it("affiche les cellules et ÉCHAPPE tout contenu HTML", async () => {
    const html = await tableurEnHtml(classeur([["Item", "Qté"], ["<script>alert(1)</script>", 3], ['"><img src=x onerror=1>', 4]]), "t<b>.xlsx");
    expect(html).toContain("<th>Item</th>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toMatch(/<script|<img/i);
    expect(html).toContain("<title>t&lt;b&gt;.xlsx</title>");
  });
  it("nomme chaque feuille et signale un aperçu partiel", async () => {
    const lignes = Array.from({ length: TABLEUR_MAX_LIGNES + 50 }, (_, i) => [i]);
    const html = await tableurEnHtml(classeur(lignes, 2), "gros.xlsx");
    expect(html).toContain("Feuille 1");
    expect(html).toContain("Feuille 2");
    expect(html).toContain("Aperçu partiel");
  });
});

describe("wordEnHtml", () => {
  it("reconstruit titres et paragraphes, texte échappé", async () => {
    const doc = new Document({ sections: [{ children: [
      new Paragraph({ text: "Soumission Exemple", heading: HeadingLevel.HEADING_1 }),
      new Paragraph({ children: [new TextRun("Travaux <b>pavé</b> & bordures")] }),
    ] }] });
    const html = await wordEnHtml(await Packer.toBuffer(doc), "Exemple.docx");
    expect(html).toContain("<h1>Soumission Exemple</h1>");
    expect(html).toContain("Travaux &lt;b&gt;pavé&lt;/b&gt; &amp; bordures");
  });
  it("lève une erreur sur un fichier qui n'est pas un docx", async () => {
    await expect(wordEnHtml(Buffer.from("pas un docx"), "x.docx")).rejects.toThrow();
  });
});
