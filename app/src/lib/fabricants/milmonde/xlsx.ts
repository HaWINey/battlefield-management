/**
 * Page de présentation Milmonde remplie (plan 26 §5.1) : on part du gabarit officiel et on n'écrit QUE dans des cellules
 * existantes, en éditant le XML de la feuille (styles, fusions, images, mise en page : intacts). Module pur (Buffer → Buffer).
 *
 *  - PAGE PRÉSENTATION fr : cases « □ » cochées en « ☒ » dans la même cellule, valeurs à droite des libellés.
 *  - LISTE MODULE : lignes 5 à 34 (30 par onglet) ; au-delà, l'onglet est dupliqué (« LISTE MODULE 2 »…).
 *  - LISTE ACC. : lignes 6 à 35 (même règle).
 *  - LISTE VÉRIFICATION : case Wingdings « r » → « þ » (case cochée) pour ce qui est réellement joint.
 *  - A1 (#VALUE!, formule cassée du fabricant) : vidée.
 */
import JSZip from "jszip";
import type { EnteteFabricant, LigneAccessoire, LigneModule } from "../types";

export interface LivraisonFabricant {
  noCivique?: string;
  rue?: string;
  ville?: string;
  province?: string;
  pays?: string;
  codePostal?: string;
  telephone?: string;
  etage?: string;
  acces?: "escalier" | "ascenseur";
  dateRequise?: string;
}

export interface VerificationFabricant {
  presentation: boolean;
  plans: boolean;
  descriptions: boolean;
  options: boolean;
  moulures: boolean;
  fillers: boolean;
  electros: boolean;
  autre: boolean;
}

export interface DossierXlsx {
  type: "SOUMISSION" | "COMMANDE" | "EXTRA" | "SERVICE";
  poMilmonde?: string;
  distributeur: string;
  reference: string;
  contact: string;
  dateRequise?: string;
  livraison: LivraisonFabricant;
  entete: EnteteFabricant;
  lignes: (LigneModule & { croquis?: string })[];
  accessoires: (LigneAccessoire & { croquis?: string })[];
  verification: VerificationFabricant;
}

export const LIGNES_PAR_ONGLET = 30;

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function colNum(col: string): number {
  return col.split("").reduce((n, c) => n * 26 + (c.charCodeAt(0) - 64), 0);
}
const parRef = (ref: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) throw new Error(`Référence de cellule invalide : ${ref}`);
  return { col: m[1], row: Number(m[2]) };
};

/** Textes partagés (xl/sharedStrings.xml), dans l'ordre. */
export function lireTextesPartages(xml: string): string[] {
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => unesc(t[1])).join(""));
}

const reCellule = (ref: string) => new RegExp(`<c r="${ref}"(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`);

/** Texte actuel d'une cellule (texte partagé ou en ligne), "" si vide. */
export function texteCellule(feuille: string, ref: string, partages: string[]): string {
  const m = reCellule(ref).exec(feuille);
  if (!m || !m[2]) return "";
  const attrs = m[1], corps = m[2];
  if (/t="s"/.test(attrs)) {
    const v = /<v>(\d+)<\/v>/.exec(corps);
    return v ? partages[Number(v[1])] ?? "" : "";
  }
  if (/t="inlineStr"/.test(attrs)) return [...corps.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => unesc(t[1])).join("");
  const v = /<v>([\s\S]*?)<\/v>/.exec(corps);
  return v ? unesc(v[1]) : "";
}

/**
 * Écrit `valeur` (texte en ligne ou nombre) dans la cellule `ref` en gardant son style ; null = vider. Crée la cellule
 * (et la rangée) au besoin, dans l'ordre des colonnes.
 */
export function ecrireCellule(feuille: string, ref: string, valeur: string | number | null): string {
  const { col, row } = parRef(ref);
  const m = reCellule(ref).exec(feuille);
  const style = m ? /\ss="(\d+)"/.exec(m[1])?.[1] : undefined;
  const s = style ? ` s="${style}"` : "";
  const cellule =
    valeur === null || valeur === ""
      ? `<c r="${ref}"${s}/>`
      : typeof valeur === "number"
        ? `<c r="${ref}"${s}><v>${valeur}</v></c>`
        : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(valeur)}</t></is></c>`;
  if (m) return feuille.slice(0, m.index) + cellule + feuille.slice(m.index + m[0].length);
  // cellule absente : l'insérer dans sa rangée, à sa place
  const reRang = new RegExp(`<row r="${row}"(?=[\\s>])([^>]*?)(?:/>|>([\\s\\S]*?)</row>)`);
  const r = reRang.exec(feuille);
  if (r) {
    const corps = r[2] ?? "";
    const cellules = [...corps.matchAll(/<c r="([A-Z]+)\d+"[\s\S]*?(?:\/>|<\/c>)/g)];
    const apres = cellules.find((c) => colNum(c[1]) > colNum(col));
    const nouveau = apres ? corps.slice(0, apres.index) + cellule + corps.slice(apres.index!) : corps + cellule;
    const ouverture = `<row r="${row}"${r[1]}>`;
    return feuille.slice(0, r.index) + ouverture + nouveau + "</row>" + feuille.slice(r.index + r[0].length);
  }
  const rangs = [...feuille.matchAll(/<row r="(\d+)"/g)];
  const suivante = rangs.find((x) => Number(x[1]) > row);
  const rangee = `<row r="${row}">${cellule}</row>`;
  if (suivante) return feuille.slice(0, suivante.index) + rangee + feuille.slice(suivante.index!);
  return feuille.replace("</sheetData>", `${rangee}</sheetData>`);
}

/** Coche l'option dans un texte de cases : le « □ » qui précède l'option devient « ☒ ». Rien trouvé = texte inchangé. */
export function cocher(texte: string, option: string): string {
  const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const n = norm(texte), o = norm(option).trim();
  let i = n.indexOf("□");
  while (i >= 0) {
    const suite = n.slice(i + 1).trimStart();
    if (suite.startsWith(o)) return texte.slice(0, i) + "☒" + texte.slice(i + 1);
    i = n.indexOf("□", i + 1);
  }
  return texte;
}

interface Classeur {
  zip: JSZip;
  partages: string[];
  feuilles: Map<string, string>;
}

const FEUILLES = { presentation: "xl/worksheets/sheet1.xml", modules: "xl/worksheets/sheet2.xml", accessoires: "xl/worksheets/sheet3.xml", verification: "xl/worksheets/sheet4.xml" };

function cocherCellule(c: Classeur, chemin: string, ref: string, option: string) {
  const f = c.feuilles.get(chemin)!;
  const t = texteCellule(f, ref, c.partages);
  const coche = cocher(t, option);
  if (coche !== t) c.feuilles.set(chemin, ecrireCellule(f, ref, coche));
}

function ecrire(c: Classeur, chemin: string, ref: string, v: string | number | null | undefined) {
  if (v === undefined) return;
  c.feuilles.set(chemin, ecrireCellule(c.feuilles.get(chemin)!, ref, v));
}

const contient = (t: string | undefined, ...mots: string[]) => !!t && mots.some((m) => t.toLowerCase().includes(m.toLowerCase()));

function remplirPresentation(c: Classeur, d: DossierXlsx) {
  const P = FEUILLES.presentation;
  ecrire(c, P, "A1", null); // #VALUE! du gabarit
  if (d.type === "SOUMISSION") cocherCellule(c, P, "A11", "Soumission seulement");
  if (d.type === "COMMANDE") cocherCellule(c, P, "A12", "Soumission pour commander");
  if (d.type === "EXTRA") cocherCellule(c, P, "D11", "Extra");
  if (d.type === "SERVICE") cocherCellule(c, P, "D12", "Service");
  if (d.poMilmonde) ecrire(c, P, "G11", d.poMilmonde);
  ecrire(c, P, "B15", d.distributeur);
  cocherCellule(c, P, "A17", "courriel");
  ecrire(c, P, "G15", d.reference);
  ecrire(c, P, "G16", d.contact);
  if (d.dateRequise) ecrire(c, P, "G18", d.dateRequise);
  const L = d.livraison;
  const champs: [string, string | undefined][] = [["C21", L.noCivique], ["C22", L.rue], ["C23", L.ville], ["C24", L.province], ["C25", L.pays], ["C26", L.codePostal], ["C27", L.telephone], ["C28", L.etage], ["C29", L.dateRequise]];
  for (const [ref, v] of champs) if (v) ecrire(c, P, ref, v);
  if (L.acces) cocherCellule(c, P, "D28", L.acces === "escalier" ? "Escalier" : "Ascenseur");

  const e = d.entete;
  if (e.materiel) ecrire(c, P, "B32", e.materiel);
  if (e.essence) ecrire(c, P, "B34", e.essence);
  if (e.couleur) ecrire(c, P, "B36", e.couleur);
  if (e.lustre) cocherCellule(c, P, "B38", e.lustre.replace(/\s/g, ""));
  if (contient(e.grain, "horizontal")) cocherCellule(c, P, "B41", "Horizontal");
  else cocherCellule(c, P, "B40", "Vertical");
  if (e.styleHaut) ecrire(c, P, "C42", e.styleHaut);
  if (e.styleBas) ecrire(c, P, "C44", e.styleIlot && e.styleIlot !== e.styleBas ? `${e.styleBas} (îlot : ${e.styleIlot})` : e.styleBas);
  if (contient(e.facadeTiroir, "5 pi")) cocherCellule(c, P, "B52", "5 Pièces");
  else if (e.facadeTiroir) cocherCellule(c, P, "B52", "Uni");

  if (contient(e.construction, "blanche")) cocherCellule(c, P, "E33", "Mélamine blanche");
  else if (contient(e.construction, "érable naturel", "erable naturel")) cocherCellule(c, P, "E34", "Mélamine érable naturel");
  else if (contient(e.construction, "contreplaqué", "contreplaque")) cocherCellule(c, P, "E35", "Contreplaqué");
  else if (e.construction) {
    cocherCellule(c, P, "E36", "Autre");
    ecrire(c, P, "E36", `${texteCellule(c.feuilles.get(P)!, "E36", c.partages)} ${e.construction}`);
  }
  if (contient(e.coulisses, "avantech")) {
    cocherCellule(c, P, "G33", "AvanTech");
    cocherCellule(c, P, "G34", contient(e.coulisses, "blanc") ? "Blanc" : "Anthracite");
  } else if (contient(e.coulisses, "dovetail")) cocherCellule(c, P, "G35", "Dovetail");
  else if (contient(e.coulisses, "accuride")) cocherCellule(c, P, "G37", "Mélamine (Coulisses Accuride)");
  else if (contient(e.coulisses, "mélamine", "melamine")) cocherCellule(c, P, "G36", "Mélamine (Coulisses Actro");
  else if (e.coulisses) {
    cocherCellule(c, P, "G38", "Autre");
    ecrire(c, P, "G38", `${texteCellule(c.feuilles.get(P)!, "G38", c.partages)} ${e.coulisses}`);
  }
  if (contient(e.pentures, "sensys")) cocherCellule(c, P, "E39", "Sensys");
  else if (contient(e.pentures, "intermat")) cocherCellule(c, P, "E39", "Intermat");
  if (e.glacis) {
    if (contient(e.glacis, "crayon")) cocherCellule(c, P, "E41", "Crayonné");
    if (contient(e.glacis, "essuy")) cocherCellule(c, P, "F41", "Essuyé");
    if (contient(e.glacis, "bross")) cocherCellule(c, P, "G41", "Brossé");
  }
  cocherCellule(c, P, e.electros ? "E51" : "F51", e.electros ? "Oui" : "Non");
  const notes = [e.listeElectros.length ? `Électros (fiches jointes) : ${e.listeElectros.join(", ")}.` : null, e.notes ?? null].filter(Boolean).join(" ");
  if (notes) ecrire(c, P, "B54", notes);
}

/** Duplique un onglet (feuille, relations, déclaration) ; retourne le chemin de la copie. */
async function dupliquerOnglet(c: Classeur, source: string, nom: string): Promise<string> {
  const z = c.zip;
  const fichiers = Object.keys(z.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f));
  const n = Math.max(...fichiers.map((f) => Number(/sheet(\d+)/.exec(f)![1]))) + 1;
  const chemin = `xl/worksheets/sheet${n}.xml`;
  const base = source.replace("xl/worksheets/", "");
  // la copie ne garde pas les dessins de la source (logo) ni les réglages d'impression liés par relation
  c.feuilles.set(chemin, (c.feuilles.get(source) ?? "").replace(/<drawing r:id="[^"]+"\/>/g, "").replace(/<legacyDrawing r:id="[^"]+"\/>/g, "").replace(/(<pageSetup[^>]*?)\s+r:id="[^"]+"/g, "$1"));
  const types = await z.file("[Content_Types].xml")!.async("string");
  z.file("[Content_Types].xml", types.replace("</Types>", `<Override PartName="/${chemin}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`));
  const rels = await z.file("xl/_rels/workbook.xml.rels")!.async("string");
  const ids = [...rels.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]));
  const rid = `rId${Math.max(0, ...ids) + 1}`;
  z.file("xl/_rels/workbook.xml.rels", rels.replace("</Relationships>", `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/></Relationships>`));
  const wb = await z.file("xl/workbook.xml")!.async("string");
  const sheetIds = [...wb.matchAll(/sheetId="(\d+)"/g)].map((m) => Number(m[1]));
  // insérée juste après l'onglet source
  const reSource = new RegExp(`<sheet [^>]*r:id="(rId\\d+)"[^>]*/>`, "g");
  const relsXml = await z.file("xl/_rels/workbook.xml.rels")!.async("string");
  const ridSource = [...relsXml.matchAll(/<Relationship [^>]*Id="(rId\d+)"[^>]*Target="([^"]+)"/g)].find((m) => m[2].endsWith(base))?.[1];
  let fait = false;
  const wb2 = wb.replace(reSource, (tout, r) => {
    if (fait || r !== ridSource) return tout;
    fait = true;
    return `${tout}<sheet name="${esc(nom)}" sheetId="${Math.max(...sheetIds) + 1}" r:id="${rid}"/>`;
  });
  z.file("xl/workbook.xml", fait ? wb2 : wb.replace("</sheets>", `<sheet name="${esc(nom)}" sheetId="${Math.max(...sheetIds) + 1}" r:id="${rid}"/></sheets>`));
  return chemin;
}

function remplirModules(c: Classeur, chemin: string, lignes: DossierXlsx["lignes"]) {
  lignes.forEach((l, i) => {
    const r = 5 + i;
    ecrire(c, chemin, `A${r}`, l.ligne);
    ecrire(c, chemin, `B${r}`, l.qte);
    ecrire(c, chemin, `C${r}`, l.codeComplet);
    ecrire(c, chemin, `D${r}`, l.pentures || null);
    ecrire(c, chemin, `E${r}`, l.cotesFinis || null);
    ecrire(c, chemin, `F${r}`, l.interieurFini ? "OUI" : null);
    ecrire(c, chemin, `G${r}`, [l.description, ...l.options].join(" ; "));
    ecrire(c, chemin, `K${r}`, l.croquis ?? null);
  });
}

function remplirAccessoires(c: Classeur, chemin: string, acc: DossierXlsx["accessoires"]) {
  acc.forEach((a, i) => {
    const r = 6 + i;
    ecrire(c, chemin, `A${r}`, a.ligne);
    ecrire(c, chemin, `B${r}`, a.qte);
    ecrire(c, chemin, `C${r}`, a.code);
    ecrire(c, chemin, `D${r}`, a.edge || null);
    ecrire(c, chemin, `E${r}`, a.cotesFinis ?? null);
    ecrire(c, chemin, `F${r}`, a.description);
    ecrire(c, chemin, `J${r}`, a.croquis ?? null);
  });
}

function remplirVerification(c: Classeur, v: VerificationFabricant) {
  const V = FEUILLES.verification;
  const cases: [string, boolean][] = [["B13", v.presentation], ["B15", v.plans], ["B17", v.descriptions], ["B20", v.options], ["B22", v.moulures], ["B24", v.fillers], ["B26", v.electros], ["B28", v.autre]];
  for (const [ref, ok] of cases) if (ok) ecrire(c, V, ref, "þ"); // Wingdings : « þ » = case cochée
}

const morceaux = <T,>(l: T[], n: number): T[][] => (l.length ? Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n)) : [[]]);

/** Remplit le gabarit Milmonde. */
export async function remplirPresentationMilmonde(gabarit: Buffer | Uint8Array, d: DossierXlsx): Promise<Buffer> {
  const zip = await JSZip.loadAsync(gabarit);
  const partages = lireTextesPartages((await zip.file("xl/sharedStrings.xml")?.async("string")) ?? "");
  const feuilles = new Map<string, string>();
  for (const f of Object.values(FEUILLES)) feuilles.set(f, await zip.file(f)!.async("string"));
  const c: Classeur = { zip, partages, feuilles };

  remplirPresentation(c, d);
  remplirVerification(c, d.verification);

  // copies des onglets de listes AVANT de les remplir (gabarit vierge)
  const groupesM = morceaux(d.lignes, LIGNES_PAR_ONGLET), groupesA = morceaux(d.accessoires, LIGNES_PAR_ONGLET);
  const vierges = { m: feuilles.get(FEUILLES.modules)!, a: feuilles.get(FEUILLES.accessoires)! };
  const ongletsM = [FEUILLES.modules], ongletsA = [FEUILLES.accessoires];
  for (let i = 1; i < groupesM.length; i++) {
    feuilles.set(FEUILLES.modules, vierges.m);
    ongletsM.push(await dupliquerOnglet(c, FEUILLES.modules, `LISTE MODULE ${i + 1}`));
  }
  for (let i = 1; i < groupesA.length; i++) {
    feuilles.set(FEUILLES.accessoires, vierges.a);
    ongletsA.push(await dupliquerOnglet(c, FEUILLES.accessoires, `LISTE ACC. ${i + 1}`));
  }
  groupesM.forEach((g, i) => remplirModules(c, ongletsM[i], g));
  groupesA.forEach((g, i) => remplirAccessoires(c, ongletsA[i], g));

  for (const [chemin, xml] of feuilles) zip.file(chemin, xml);
  // Excel recalcule à l'ouverture (aucune formule n'est ajoutée)
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
