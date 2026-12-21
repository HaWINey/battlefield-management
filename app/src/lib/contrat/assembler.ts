/**
 * Plan 22 — assemble le contrat REMPLI en blocs de rendu (code PUR) : clauses retenues dans l'ordre du modèle,
 * variables {{…}} remplacées, articles des CONDITIONS GÉNÉRALES renumérotés (jamais de trou ni de doublon), section
 * GARANTIE générée depuis les lignes de garantie. Les mêmes blocs donnent le HTML (rendu-html.ts) et le PDF (pdf.tsx).
 */
import { sectionGarantie } from "./garantie";
import type { Bloc, ClauseModele, ContratDonnees, EtatEtiquette, Etiquette, LigneGarantie } from "./types";

/** Section d'en-tête : pas de titre de section imprimé. */
const SECTION_ENTETE = "EN-TÊTE";
export const VIDE = "—";

/** Remplace {{a.b}} par la valeur de `donnees.a.b` (chaîne) ; variable inconnue ou vide = « — ». */
export function remplirVariables(texte: string, d: ContratDonnees): string {
  return texte.replace(/\{\{\s*([a-zA-Z]+)\.([a-zA-Z]+)\s*\}\}/g, (_m, a: string, b: string) => {
    const v = (d as unknown as Record<string, Record<string, unknown>>)[a]?.[b];
    return typeof v === "string" && v.trim() ? v : VIDE;
  });
}

/** Variables {{…}} utilisées par un texte (pour la vérification du modèle). */
export const variablesDe = (texte: string): string[] => [...texte.matchAll(/\{\{\s*([a-zA-Z]+\.[a-zA-Z]+)\s*\}\}/g)].map((m) => m[1]);

/** Markdown minimal du corps d'une clause : paragraphes, puces « - », listes « 1. ». */
export function blocsDuCorps(corps: string): Bloc[] {
  const blocs: Bloc[] = [];
  for (const l of corps.split("\n").map((x) => x.trim()).filter(Boolean)) {
    const puce = /^- (.*)$/.exec(l);
    const num = /^(\d+)\. (.*)$/.exec(l);
    const dernier = blocs[blocs.length - 1];
    if (puce) {
      if (dernier?.type === "liste" && !dernier.ordonnee) dernier.items.push(puce[1]);
      else blocs.push({ type: "liste", ordonnee: false, items: [puce[1]] });
    } else if (num) {
      if (dernier?.type === "liste" && dernier.ordonnee) dernier.items.push(num[2]);
      else blocs.push({ type: "liste", ordonnee: true, debut: Number(num[1]), items: [num[2]] });
    } else blocs.push({ type: "p", texte: l });
  }
  return blocs;
}

export interface EntreeAssemblage {
  /** Clauses RETENUES seulement (peu importe l'ordre). */
  clauses: ClauseModele[];
  donnees: ContratDonnees;
  garanties: LigneGarantie[];
  etiquettes: Record<Etiquette, EtatEtiquette>;
  amianteEnEvidence: boolean;
  /** Position de la section GARANTIE parmi les clauses (ORDRE_GARANTIE du modèle). */
  ordreGarantie: number;
}

export function assemblerContrat(e: EntreeAssemblage): Bloc[] {
  const d = e.donnees;
  const clauses = [...e.clauses].sort((a, b) => a.ordre - b.ordre);
  const blocs: Bloc[] = [];
  let section = SECTION_ENTETE;
  let article = 0;
  let garantiePosee = false;
  const resteDesPuces = clauses.some((c) => c.forme === "PUCE");
  const poserGarantie = () => {
    if (garantiePosee) return;
    garantiePosee = true;
    blocs.push(...sectionGarantie(e.garanties, e.etiquettes));
    section = "GARANTIE";
  };

  for (const c of clauses) {
    if (c.ordre > e.ordreGarantie) poserGarantie();
    if (c.section !== section && c.section !== SECTION_ENTETE) blocs.push({ type: "section", titre: c.section });
    section = c.section;
    const corps = remplirVariables(c.corpsMarkdown, d);

    if (c.forme === "ENTETE") {
      const [titre, ...lignes] = corps.split("\n").map((x) => x.trim()).filter(Boolean);
      blocs.push({ type: "entete", titre, lignes });
      continue;
    }
    if (c.forme === "TABLEAU") {
      const lignes = c.corpsMarkdown.split("\n").map((x) => x.trim()).filter(Boolean).map((l) => {
        const i = l.indexOf(" : ");
        const etiquette = i < 0 ? l : l.slice(0, i);
        const brut = i < 0 ? "" : l.slice(i + 3);
        if (brut.includes("{{travaux.typesCoches}}")) return { etiquette, valeur: d.travaux.typesCoches.map((t) => `${t.coche ? "☑" : "☐"} ${t.libelle}`).join("   "), cases: d.travaux.typesCoches };
        return { etiquette, valeur: remplirVariables(brut, d) };
      });
      blocs.push({ type: "tableau", lignes });
      continue;
    }
    if (c.forme === "PUCE") {
      const dernier = blocs[blocs.length - 1];
      if (dernier?.type === "liste" && !dernier.ordonnee) dernier.items.push(corps.trim());
      else blocs.push({ type: "liste", ordonnee: false, items: [corps.trim()] });
      continue;
    }
    if (c.titre) blocs.push({ type: "sousTitre", texte: c.titre });

    let contenu = blocsDuCorps(corps);
    // « Exemples de telles conditions » : la phrase n'a de sens que s'il reste au moins un exemple retenu.
    if (c.code === "EXISTANTS_INTRO" && !resteDesPuces) contenu = contenu.slice(0, -1);
    // Tableau des versements de la soumission, après le point 3 des paiements.
    if (c.code === "PAIEMENTS" && d.soumission.versements.length) {
      const liste = contenu.find((b): b is Extract<Bloc, { type: "liste" }> => b.type === "liste" && b.ordonnee);
      if (liste && liste.items.length > 3) {
        const i = contenu.indexOf(liste);
        contenu.splice(i, 1,
          { type: "liste", ordonnee: true, debut: 1, items: liste.items.slice(0, 3) },
          { type: "versements", lignes: d.soumission.versements },
          { type: "liste", ordonnee: true, debut: 4, items: liste.items.slice(3) });
      }
    }
    if (c.code === "IMPREVUS_AMIANTE" && e.amianteEnEvidence) contenu = contenu.map((b) => (b.type === "p" ? { type: "encadre", texte: b.texte } : b));
    if (c.forme === "ARTICLE" && contenu[0]?.type === "p") {
      article += 1;
      contenu[0] = { ...contenu[0], numero: article };
    }
    blocs.push(...contenu);
  }
  poserGarantie();
  return blocs;
}

/** Texte brut d'un bloc (recherches, tests). */
export function texteDesBlocs(blocs: Bloc[]): string {
  return blocs.map((b) => {
    switch (b.type) {
      case "entete": return [b.titre, ...b.lignes].join("\n");
      case "tableau": return b.lignes.map((l) => `${l.etiquette} : ${l.valeur}`).join("\n");
      case "section": return b.titre;
      case "sousTitre": return b.texte;
      case "p": return `${b.numero ? `${b.numero}. ` : ""}${b.texte}`;
      case "liste": return b.items.map((x, i) => `${b.ordonnee ? `${(b.debut ?? 1) + i}.` : "-"} ${x}`).join("\n");
      case "encadre": return b.texte;
      case "versements": return b.lignes.map((l) => `${l.libelle} : ${l.pct} % (${l.montant})`).join("\n");
    }
  }).join("\n");
}
