/**
 * DOCX de soumission — gabarit du 2026-11-04, même identité et MÊME CONTENU que le PDF
 * (lib/soumission-document.ts). Police Poppins INTÉGRÉE au fichier (s'affiche même si
 * elle n'est pas installée sur l'ordinateur qui l'ouvre).
 *
 * La bibliothèque docx n'intègre qu'une graisse par nom de police : « Poppins »
 * (normal), « Poppins Medium » et « Poppins SemiBold » sont donc intégrées comme trois
 * polices distinctes — les titres et prix en gras utilisent « Poppins SemiBold » (le PDF
 * utilise Poppins Bold, un cran plus épais).
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ExternalHyperlink,
  Header,
  ImageRun,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TabStopType,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import type { TypeSoumissionValeur } from "@/lib/soumission-types";
import { modeleSoumission, type GroupePuces, type ModeleSoumission } from "@/lib/soumission-document";
import type { Identite } from "@/lib/organisation/identite";
import type { AvisGoogle } from "@/lib/avis-google-format";
import { mentionRendus } from "@/lib/soumission-rendus-texte";
import { paletteSoumission, BRANDKIT_OPERATEUR, marqueDepuis } from "@/lib/marque/marque";

const c = (hex: string) => hex.replace("#", "").toUpperCase();
const PALETTE = paletteSoumission(marqueDepuis(BRANDKIT_OPERATEUR, { operatrice: true }));
// Couleurs de la marque (module 13 T13.9) : posées par generateSoumissionDocx juste avant de construire le document,
// SANS await entre les deux (le document est construit d'un bloc : aucun autre rendu ne peut s'intercaler).
let OPERATRICE = c(PALETTE.rose);
let OPERATRICE_FONCE = c(PALETTE.roseFonce);
let OPERATRICE_PALE = c(PALETTE.rosePale);
const ENCRE = c(PALETTE.encre);
const GRIS = c(PALETTE.gris);
const FILET = c(PALETTE.filet);

const F = { normal: "Poppins", moyen: "Poppins Medium", gras: "Poppins SemiBold" } as const;
const POLICES = path.join(process.cwd(), "src/lib/pdf/polices");

/** Largeur utile : Letter 8,5 po − 2 × 0,7 po = 7,1 po = 10 224 twips. */
const LARGEUR = 10224;
const pt = (n: number) => Math.round(n * 2); // demi-points (taille de police docx)

const AUCUNE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const SANS_BORDURES = { top: AUCUNE, bottom: AUCUNE, left: AUCUNE, right: AUCUNE, insideHorizontal: AUCUNE, insideVertical: AUCUNE };
const filet = (couleur = FILET, taille = 6) => ({ style: BorderStyle.SINGLE, size: taille, color: couleur });

interface OptTexte {
  taille?: number;
  couleur?: string;
  police?: string;
}
const run = (text: string, o: OptTexte = {}) =>
  new TextRun({ text, font: o.police ?? F.normal, size: pt(o.taille ?? 9), color: o.couleur ?? ENCRE });

const para = (enfants: TextRun[], o: { avant?: number; apres?: number; aligne?: (typeof AlignmentType)[keyof typeof AlignmentType]; garder?: boolean } = {}) =>
  new Paragraph({
    children: enfants,
    spacing: { before: o.avant ?? 0, after: o.apres ?? 60, line: 300 },
    alignment: o.aligne,
    keepNext: o.garder,
  });

const h2 = (t: string) => para([run(t, { taille: 13, couleur: OPERATRICE_FONCE, police: F.gras })], { avant: 300, apres: 80, garder: true });
const h3 = (t: string) => para([run(t, { taille: 10, police: F.moyen })], { avant: 120, apres: 40, garder: true });
const texte = (t: string, o: OptTexte & { garder?: boolean } = {}) => para([run(t, o)], { garder: o.garder });
const noteGrise = (t: string, avant = 100) => para([run(t, { taille: 7.5, couleur: GRIS })], { avant });
const puce = (t: string) =>
  new Paragraph({ children: [run(t)], numbering: { reference: "puces", level: 0 }, spacing: { after: 20, line: 290 } });
const puces = (items: string[]) => items.map(puce);

const cellule = (enfants: Paragraph[], o: { largeur: number; fond?: string; bordures?: object; marges?: number; centreV?: boolean }) =>
  new TableCell({
    children: enfants,
    width: { size: o.largeur, type: WidthType.DXA },
    shading: o.fond ? { type: ShadingType.CLEAR, color: "auto", fill: o.fond } : undefined,
    borders: (o.bordures ?? SANS_BORDURES) as never,
    margins: { top: o.marges ?? 60, bottom: o.marges ?? 60, left: 100, right: 100 },
    verticalAlign: o.centreV ? VerticalAlign.CENTER : undefined,
  });

const tableau = (rangees: TableRow[], largeurs: number[]) =>
  new Table({ rows: rangees, width: { size: LARGEUR, type: WidthType.DXA }, columnWidths: largeurs, borders: SANS_BORDURES as never });

function bandeau(m: ModeleSoumission) {
  return tableau(
    [
      new TableRow({
        children: [
          cellule([para([run(m.entreprise.marque, { taille: 15, couleur: "FFFFFF", police: F.gras })], { apres: 0 })], { largeur: 3000, fond: OPERATRICE, marges: 90, centreV: true }),
          cellule([para([run(m.bandeau, { taille: 8.5, couleur: "FFFFFF" })], { apres: 0, aligne: AlignmentType.RIGHT })], { largeur: LARGEUR - 3000, fond: OPERATRICE, marges: 90, centreV: true }),
        ],
      }),
    ],
    [3000, LARGEUR - 3000],
  );
}

function entete(m: ModeleSoumission) {
  const col = (etiquette: string, valeur: string, sous?: string | null) => [
    para([run(etiquette, { taille: 7.5, couleur: GRIS })], { apres: 30 }),
    para([run(valeur)], { apres: 0 }),
    ...(sous ? [para([run(sous, { taille: 8, couleur: GRIS })], { apres: 0 })] : []),
  ];
  const l = [LARGEUR / 2, LARGEUR / 4, LARGEUR / 4];
  return tableau(
    [
      new TableRow({
        children: [
          cellule(col("CLIENT", m.client, m.adresse), { largeur: l[0], marges: 0 }),
          cellule(col("DATE", m.date), { largeur: l[1], marges: 0 }),
          cellule(col("VALIDE JUSQU'AU", m.valideJusquau), { largeur: l[2], marges: 0 }),
        ],
      }),
    ],
    l,
  );
}

function encadre(m: ModeleSoumission) {
  const cols = m.encadre.colonnes;
  const parRangee = 3;
  const largeur = Math.floor((LARGEUR - 200) / parRangee);
  const rangees: TableRow[] = [];
  for (let i = 0; i < cols.length; i += parRangee) {
    const tranche = cols.slice(i, i + parRangee);
    while (tranche.length < parRangee) tranche.push(null as never);
    rangees.push(
      new TableRow({
        children: tranche.map((col) =>
          cellule(
            col
              ? [
                  ...(col.recommande ? [para([run("NOTRE RECOMMANDATION", { taille: 6.5, couleur: OPERATRICE_FONCE, police: F.gras })], { apres: 30 })] : []),
                  para([run(col.etiquette, { taille: 7.5, couleur: col.forfait ? OPERATRICE_FONCE : ENCRE })], { apres: 50 }),
                  para([run(col.prix, { taille: 11, police: F.gras }), run(" taxes incluses", { taille: 8, couleur: GRIS, police: F.moyen })], { apres: 0 }),
                  ...(col.economie || col.ligne
                    ? [para([...(col.economie ? [run(`${col.economie} `, { taille: 8, couleur: OPERATRICE_FONCE })] : []), run(col.ligne ?? "", { taille: 8, couleur: GRIS })], { apres: 0 })]
                    : []),
                ]
              : [para([])],
            {
              largeur,
              fond: col?.forfait || col?.recommande ? "FFFFFF" : OPERATRICE_PALE,
              bordures: col?.forfait || col?.recommande ? { top: filet(OPERATRICE, 8), bottom: filet(OPERATRICE, 8), left: filet(OPERATRICE, 8), right: filet(OPERATRICE, 8) } : SANS_BORDURES,
              marges: 70,
            },
          ),
        ),
      }),
    );
  }
  const interieur = tableau(rangees, Array(parRangee).fill(largeur));
  // Cadre extérieur : fond rose pâle + filet rose à gauche.
  return new Table({
    width: { size: LARGEUR, type: WidthType.DXA },
    columnWidths: [LARGEUR],
    borders: SANS_BORDURES as never,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: LARGEUR, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: "auto", fill: OPERATRICE_PALE },
            borders: { top: AUCUNE, bottom: AUCUNE, right: AUCUNE, left: { style: BorderStyle.SINGLE, size: 24, color: OPERATRICE } } as never,
            margins: { top: 140, bottom: 140, left: 160, right: 160 },
            children: [
              new Paragraph({
                children: [run("VOTRE PROJET EN BREF", { taille: 7.5, couleur: GRIS }), new TextRun({ text: "\t" }), run(m.encadre.garanti, { taille: 8, couleur: OPERATRICE_FONCE, police: F.gras })],
                tabStops: [{ type: TabStopType.RIGHT, position: LARGEUR - 320 }],
                spacing: { after: 80 },
              }),
              interieur,
              para([run(m.encadre.bas, { taille: 8, couleur: GRIS })], { avant: 100, apres: 0 }),
              ...(m.encadre.atouts.length ? [para([run(m.encadre.atouts.map((a) => `✓ ${a}`).join("     "), { taille: 8 })], { avant: 60, apres: 0 })] : []),
            ],
          }),
        ],
      }),
    ],
  });
}

function groupes(gs: GroupePuces[]) {
  return gs.flatMap((g) => [...(g.sousTitre ? [h3(g.sousTitre)] : []), ...puces(g.puces)]);
}

function lignePrix(libelle: string, prix: string) {
  return new Paragraph({
    children: [run(libelle, { taille: 10 }), new TextRun({ text: "\t" }), run(prix, { taille: 10, police: F.moyen }), run(" avant taxes", { taille: 8, couleur: GRIS })],
    tabStops: [{ type: TabStopType.RIGHT, position: LARGEUR }],
    border: { top: filet() },
    spacing: { before: 120, after: 60 },
  });
}

function tableauChoix(m: ModeleSoumission) {
  const l = [4090, 1640, 1430, 1530, 1534];
  const entete = new TableRow({
    tableHeader: true,
    children: ["", "Avant taxes", "TPS 5 %", "TVQ 9,975 %", "Total"].map((t, i) =>
      cellule([para([run(t, { taille: 7.5, couleur: GRIS })], { apres: 0, aligne: i ? AlignmentType.RIGHT : undefined })], { largeur: l[i] }),
    ),
  });
  const rangees = m.choix.rangees.map(
    (r) =>
      new TableRow({
        cantSplit: true,
        children: [r.libelle, r.ht, r.tps, r.tvq, r.ttc].map((t, i) =>
          cellule([para([run(t, { police: r.accent && i ? F.gras : F.normal })], { apres: 0, aligne: i ? AlignmentType.RIGHT : undefined })], {
            largeur: l[i],
            fond: r.accent ? OPERATRICE_PALE : undefined,
            bordures: { top: r.accent ? filet(ENCRE, 8) : filet(), bottom: AUCUNE, left: AUCUNE, right: AUCUNE },
            marges: 90,
          }),
        ),
      }),
  );
  return tableau([entete, ...rangees], l);
}

/** Lien cliquable (couleur de la marque). */
const lien = (url: string, taille = 8.5) =>
  new ExternalHyperlink({ link: url, children: [new TextRun({ text: url.replace(/^https?:\/\//, ""), font: F.moyen, size: pt(taille), color: OPERATRICE_FONCE, underline: {} })] });

/** « Prochaine étape » (remplace l'ancienne « Acceptation ») : juste après les prix ; le client signe sous le document. */
function signer(m: ModeleSoumission) {
  const sg = m.signer;
  const cadre = { top: filet(OPERATRICE, 8), bottom: filet(OPERATRICE, 8), left: filet(OPERATRICE, 8), right: filet(OPERATRICE, 8) };
  const contenu = [
    para([run(sg.titre, { taille: 13, couleur: OPERATRICE_FONCE, police: F.gras })], { apres: 40 }),
    texte(sg.texte),
    ...sg.etapes.map((e, i) => para([run(`${i + 1}. ${e.titre} : `, { police: F.moyen }), run(e.texte, { couleur: GRIS })], { avant: i ? 0 : 80, apres: 30 })),
    ...(sg.contact ? [para([run(sg.contact, { police: F.moyen })], { avant: 80, apres: 0 })] : []),
  ];
  return [para([], { avant: 160, apres: 0 }), tableau([new TableRow({ cantSplit: true, children: [cellule(contenu, { largeur: LARGEUR, bordures: cadre, marges: 140 })] })], [LARGEUR])];
}

/** « Votre projet en images » (même section que le PDF) : une image par paragraphe, légende et mention IA. */
function rendusProjet(rendus: { src: Buffer; legende: string; largeur: number; hauteur: number }[], entreprise: string): Paragraph[] {
  if (!rendus.length) return [];
  const out: Paragraph[] = [h2("Votre projet en images")];
  for (const r of rendus.slice(0, 4)) {
    // Largeur utile ≈ 6,5 po (468 pt ≈ 620 px) ; hauteur au ratio de l'image.
    const largeur = rendus.length === 1 ? 600 : 420;
    const hauteur = Math.round(largeur * (r.hauteur / Math.max(1, r.largeur)));
    out.push(new Paragraph({ children: [new ImageRun({ type: "jpg", data: r.src, transformation: { width: largeur, height: hauteur } })], spacing: { before: 80, after: 20 } }));
    if (r.legende) out.push(noteGrise(r.legende, 0));
  }
  out.push(noteGrise(mentionRendus(entreprise)));
  return out;
}

function contenu(m: ModeleSoumission, rendus: Parameters<typeof rendusProjet>[0] = []): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  out.push(para([run("SOUMISSION", { taille: 7.5, couleur: GRIS })], { avant: 0, apres: 20 }));
  out.push(new Paragraph({ children: [run(m.titre, { taille: 20, police: F.gras })], spacing: { before: 40, after: 0, line: 276 } }));
  if (m.numero) out.push(para([run(m.numero, { taille: 7.5, couleur: GRIS })], { apres: 0 }));
  if (m.resume) out.push(para([run(m.resume, { taille: 8, couleur: GRIS })], { avant: 60, apres: 0 }));
  out.push(para([], { apres: 80 }), entete(m), para([run(m.accueil)], { avant: 160, apres: 120 }), encadre(m));

  for (const p of m.projets) {
    out.push(h2(p.recommande ? `${p.titre} · recommandée` : p.titre));
    if (p.description) out.push(texte(p.description));
    out.push(...groupes(p.groupes), lignePrix(p.prixLibelle, p.prix));
  }
  if (m.choixMateriaux.length) {
    out.push(h2("Vos choix de matériaux"));
    for (const g of m.choixMateriaux) out.push(para([run(g.titre, { police: F.moyen })], { avant: 80, apres: 20, garder: true }), ...puces(g.puces));
  }
  out.push(...rendusProjet(rendus, m.entreprise.nom));
  if (m.inclusionsEnLigne) out.push(noteGrise(m.inclusionsEnLigne, 160));
  if (m.inclusions.length) out.push(h2("Inclusions"), ...puces(m.inclusions));
  if (m.aNoter.length) out.push(h2("À noter"), ...puces(m.aNoter));
  if (m.forfait) out.push(h2(m.forfait.titre), texte(m.forfait.texte));
  out.push(h2(m.choix.titre), tableauChoix(m), noteGrise(m.choix.note), ...signer(m));
  if (m.echeancier.length) out.push(h2("Échéancier"), texte("Échéancier prévu, à confirmer à la signature :", { garder: true }), ...puces(m.echeancier));
  if (m.hypotheses.length) out.push(h2("Hypothèses"), ...puces(m.hypotheses));
  if (m.exclusions.puces.length) {
    out.push(h2("Exclusions"));
    if (m.exclusions.intro) out.push(texte(m.exclusions.intro, { garder: true }));
    out.push(...puces(m.exclusions.puces));
    if (m.exclusions.fin) out.push(noteGrise(m.exclusions.fin));
  }
  if (m.garantie) out.push(h2("Garantie"), texte(m.garantie));
  out.push(para([run(m.pourquoi.titre, { taille: 16, couleur: OPERATRICE_FONCE, police: F.gras })], { avant: 320, apres: 100, garder: true }));
  if (m.pourquoi.avis) {
    out.push(
      para([run(`${m.pourquoi.avis.note}  `, { taille: 26, couleur: OPERATRICE_FONCE, police: F.gras }), run("★★★★★", { taille: 18, couleur: OPERATRICE, police: "Segoe UI Symbol" })], { apres: 0, garder: true }),
      para([run(m.pourquoi.avis.titre, { taille: 12.5, police: F.gras })], { apres: 0, garder: true }),
      para([run(`${m.pourquoi.avis.sousTitre} `, { taille: 8.5, couleur: GRIS }), lien(m.pourquoi.avis.lien, 8.5) as never], { apres: 120 }),
    );
  }
  out.push(texte(m.pourquoi.intro, { taille: 10 }), ...m.pourquoi.points.map((p) => new Paragraph({ children: [run(p, { taille: 10 })], numbering: { reference: "puces", level: 0 }, spacing: { after: 20, line: 290 } })));
  out.push(noteGrise(m.mentionLegale, 240));
  return out;
}

let policesEnCache: { name: string; data: Buffer }[] | null = null;
async function polices() {
  if (!policesEnCache) {
    const [normal, moyen, gras] = await Promise.all(
      ["Poppins-Regular.ttf", "Poppins-Medium.ttf", "Poppins-SemiBold.ttf"].map((f) => readFile(path.join(POLICES, f))),
    );
    policesEnCache = [
      { name: F.normal, data: normal },
      { name: F.moyen, data: moyen },
      { name: F.gras, data: gras },
    ];
  }
  return policesEnCache;
}

/** Génère le DOCX complet de la soumission. */
export async function generateSoumissionDocx(
  /** Identité de l'entreprise (getIdentite() chez l'appelant serveur). */
  identite: Identite,
  d: SoumissionDraft,
  /** Conservé pour compatibilité des appels ; la date affichée vient d'`emission`. */
  _dateStr: string,
  type: TypeSoumissionValeur = "EXTERIEUR",
  durees: (number | null)[] = [],
  emission: Date = new Date(),
  numero: string | null = null,
  /** Note Google réelle (lib/avis-google.ts) et rendus IA joints (page « Votre projet en images »). */
  extras: { avis?: AvisGoogle | null; rendus?: { src: Buffer; legende: string; largeur: number; hauteur: number }[] } = {},
): Promise<Buffer> {
  const m = modeleSoumission(d, { identite, type, durees, emission, numero, avis: extras.avis ?? null });
  const fonts = await polices();
  const P = paletteSoumission(identite.marque);
  OPERATRICE = c(P.rose);
  OPERATRICE_FONCE = c(P.roseFonce);
  OPERATRICE_PALE = c(P.rosePale);
  const doc = new Document({
    creator: m.entreprise.nom,
    title: `Soumission${numero ? ` ${numero}` : ""} — ${m.client}`,
    fonts,
    // Langue français (Canada) : correcteur et césure de Word en français.
    styles: { default: { document: { run: { font: F.normal, size: pt(9), color: ENCRE, language: { value: "fr-CA" } } } } },
    numbering: {
      config: [
        {
          reference: "puces",
          levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", style: { paragraph: { indent: { left: 260, hanging: 180 } } } }],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 12240, height: 15840 },
            margin: { top: 1060, bottom: 1240, left: 1008, right: 1008, header: 280, footer: 520 },
          },
        },
        headers: { default: new Header({ children: [bandeau(m)] }) },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                children: [run(m.pied, { taille: 7.5, couleur: GRIS }), new TextRun({ text: "\t" }), run("Page ", { taille: 7.5, couleur: GRIS }), new TextRun({ children: [PageNumber.CURRENT], font: F.normal, size: pt(7.5), color: GRIS })],
                tabStops: [{ type: TabStopType.RIGHT, position: LARGEUR }],
                border: { top: filet() },
              }),
            ],
          }),
        },
        children: contenu(m, extras.rendus ?? []),
      },
    ],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}
