/**
 * Extraction de l'image de marque (module 13 R18) — côté serveur : guide (PDF, images, SVG) ou URL du site →
 * texte, images (vision) et couleurs dominantes calculées par code (sharp) → IA (lib/llm.ts, JSON strict validé par
 * zod) → proposition fusionnée. L'IA en panne n'empêche rien : la proposition repose alors sur le code seul.
 */
import { appelOpenRouterChat, type BlocContenu } from "@/lib/llm";
import { journal } from "@/lib/journal";
import { CONSIGNE_EXTRACTION, couleursDominantes, fusionnerProposition, indicesDepuisHtml, lirePropositionIa, type IndicesSite, type Proposition, type PropositionIa } from "./extraction";
import { telechargerSur } from "./site-sur";

export interface FichierGuide { nom: string; type: string; contenu: Buffer }

export const TYPES_GUIDE = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/svg+xml"] as const;
export const MAX_GUIDE_OCTETS = 15 * 1024 * 1024;

async function sharp() {
  return (await import("sharp")).default;
}

/** Couleurs dominantes d'une image ou d'un SVG (rendu 64 × 64). */
export async function couleursImage(contenu: Buffer): Promise<{ hex: string; part: number }[]> {
  const s = await sharp();
  const { data, info } = await s(contenu, { density: 72 }).resize(64, 64, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return couleursDominantes(data, info.channels === 4 ? 4 : 3);
}

/** Image → JPEG réduit en data URL (vision). */
async function versDataUrl(contenu: Buffer): Promise<string> {
  const s = await sharp();
  const jpeg = await s(contenu, { density: 96 }).resize(1200, 1200, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

/** Logo en PNG (≤ 800 px) : les PDF (react-pdf) et les courriels ne lisent pas le SVG. */
export async function logoEnPng(contenu: Buffer): Promise<Buffer> {
  const s = await sharp();
  return s(contenu, { density: 300 }).resize(800, 800, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
}

async function textePdf(contenu: Buffer): Promise<string> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfParse = require("pdf-parse/lib/pdf-parse.js");
    const d = await pdfParse(contenu);
    return typeof d?.text === "string" ? d.text : "";
  } catch {
    return "";
  }
}

export interface ResultatExtraction {
  proposition: Proposition;
  ia: PropositionIa | null;
  erreurIa: string | null;
  site: IndicesSite | null;
}

export async function extraireMarque(e: { fichiers: FichierGuide[]; url?: string | null }): Promise<ResultatExtraction> {
  const blocs: BlocContenu[] = [];
  const couleursLogo: { hex: string; part: number }[] = [];
  let site: IndicesSite | null = null;

  for (const f of e.fichiers.slice(0, 6)) {
    if (f.type === "application/pdf") {
      const t = (await textePdf(f.contenu)).replace(/\s+\n/g, "\n").slice(0, 20_000);
      if (t.trim()) blocs.push({ type: "text", text: `Guide « ${f.nom} » (texte du PDF) :\n${t}` });
    } else if (f.type.startsWith("image/")) {
      if (f.type === "image/svg+xml") blocs.push({ type: "text", text: `Logo SVG « ${f.nom} » :\n${f.contenu.toString("utf8").slice(0, 8000)}` });
      try {
        couleursLogo.push(...(await couleursImage(f.contenu)));
        blocs.push({ type: "image_url", image_url: { url: await versDataUrl(f.contenu) } });
      } catch (err) {
        journal.warn("[marque] image illisible", { nom: f.nom, erreur: (err as Error).message });
      }
    }
  }

  if (e.url) {
    const page = await telechargerSur(e.url);
    const html = page.corps.toString("utf8");
    const premiers = indicesDepuisHtml(html, [], page.url);
    const css = await Promise.all(premiers.feuilles.map((u) => telechargerSur(u, { maxOctets: 600_000 }).then((r) => r.corps.toString("utf8")).catch(() => "")));
    site = indicesDepuisHtml(html, css, page.url);
    blocs.push({
      type: "text",
      text: `Site ${page.url} — titre : ${site.titre ?? "?"} ; theme-color : ${site.themeColor ?? "?"} ; couleurs les plus fréquentes du CSS : ${site.couleurs.map((c) => `${c.hex} (${c.n})`).join(", ")} ; polices : ${site.polices.join(", ") || "?"}.\nTexte de la page :\n${html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 6000)}`,
    });
    for (const logo of site.logos.slice(0, 2)) {
      try {
        const img = await telechargerSur(logo, { maxOctets: 2_000_000 });
        couleursLogo.push(...(await couleursImage(img.corps)));
        blocs.push({ type: "image_url", image_url: { url: await versDataUrl(img.corps) } });
        break;
      } catch {
        /* logo suivant */
      }
    }
  }

  let ia: PropositionIa | null = null;
  let erreurIa: string | null = null;
  if (blocs.length > 0) {
    try {
      const r = await appelOpenRouterChat({
        outil: "marque-extraction",
        model: process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4.5",
        messages: [{ role: "system", content: CONSIGNE_EXTRACTION }, { role: "user", content: blocs }],
        maxTokens: 1500,
        temperature: 0,
        json: true,
        timeoutMs: 90_000,
      });
      const lu = lirePropositionIa(r.contenu);
      if (lu.ok) ia = lu.valeur;
      else erreurIa = `Réponse de l'IA rejetée (${lu.raison}).`;
    } catch (err) {
      erreurIa = "IA indisponible : proposition tirée du logo et du site seulement.";
      journal.warn("[marque] extraction IA", { erreur: (err as Error).message });
    }
  } else {
    erreurIa = "Aucun contenu lisible dans les fichiers déposés.";
  }
  return { proposition: fusionnerProposition(ia, couleursLogo.slice(0, 6), site), ia, erreurIa, site };
}

/** Icône carrée 512 × 512 (manifeste PWA, onglet), fond transparent. */
export async function iconeEnPng(contenu: Buffer): Promise<Buffer> {
  const s = await sharp();
  return s(contenu, { density: 300 }).resize(512, 512, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
}

/** Fichiers du formulaire (champ `champ`) : types et tailles vérifiés ; message d'erreur sinon. */
export async function lireFichiersGuide(fd: FormData, champ: string): Promise<FichierGuide[] | string> {
  const fichiers: FichierGuide[] = [];
  for (const v of fd.getAll(champ)) {
    if (!(v instanceof File) || v.size === 0) continue;
    if (!(TYPES_GUIDE as readonly string[]).includes(v.type)) return `Type de fichier non permis : ${v.name} (PDF, PNG, JPEG, WebP ou SVG).`;
    if (v.size > MAX_GUIDE_OCTETS) return `Fichier trop gros : ${v.name} (15 Mo au plus).`;
    fichiers.push({ nom: v.name.slice(0, 200), type: v.type, contenu: Buffer.from(await v.arrayBuffer()) });
  }
  return fichiers;
}
