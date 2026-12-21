/**
 * Tableaux simples du navigateur de fichiers : CSV lu et écrit à la main (aucune dépendance).
 * Écriture : séparateur « ; » + BOM UTF-8 → s'ouvre directement dans Excel en français (Québec).
 * Lecture : BOM retiré, séparateur deviné (« ; », « , » ou tabulation), guillemets RFC 4180.
 */

export type Grille = string[][];

export function devinerSeparateur(texte: string): string {
  const ligne = texte.replace(/^﻿/, "").split(/\r?\n/, 1)[0] ?? "";
  const compte = (c: string) => ligne.split(c).length - 1;
  const candidats = [";", ",", "\t"].map((c) => [c, compte(c)] as const).sort((a, b) => b[1] - a[1]);
  return candidats[0][1] > 0 ? candidats[0][0] : ";";
}

export function lireCsv(texte: string): Grille {
  const t = texte.replace(/^﻿/, "");
  if (!t.trim()) return [[""]];
  const sep = devinerSeparateur(t);
  const lignes: Grille = [];
  let ligne: string[] = [];
  let cellule = "";
  let guillemets = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (guillemets) {
      if (c === '"' && t[i + 1] === '"') { cellule += '"'; i++; }
      else if (c === '"') guillemets = false;
      else cellule += c;
    } else if (c === '"' && cellule === "") guillemets = true;
    else if (c === sep) { ligne.push(cellule); cellule = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      ligne.push(cellule); lignes.push(ligne); ligne = []; cellule = "";
    } else cellule += c;
  }
  if (cellule !== "" || ligne.length) { ligne.push(cellule); lignes.push(ligne); }
  return normaliser(lignes);
}

/** Toutes les lignes à la même largeur (au moins 1 × 1). */
export function normaliser(g: Grille): Grille {
  const larg = Math.max(1, ...g.map((l) => l.length));
  const r = g.map((l) => [...l, ...Array(larg - l.length).fill("")]);
  return r.length ? r : [[""]];
}

const echapper = (v: string) => (/[";\n\r,\t]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function ecrireCsv(g: Grille): string {
  // Lignes vides en fin de tableau retirées (on garde la largeur des autres).
  const lignes = normaliser(g);
  while (lignes.length > 1 && lignes[lignes.length - 1].every((c) => c === "")) lignes.pop();
  return "﻿" + lignes.map((l) => l.map(echapper).join(";")).join("\r\n") + "\r\n";
}
