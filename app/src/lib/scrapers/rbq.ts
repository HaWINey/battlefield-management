/**
 * Source RBQ — Liste officielle des licences actives (données ouvertes,
 * Données Québec, CSV ~340 Mo zippé). Pas de scraping du site : le jeu de
 * données couvre licence, statut, sous-catégories, NEQ, courriel, téléphone,
 * adresse, municipalité et région. Le fichier est téléchargé une fois par
 * jour (cache disque) puis parsé en flux (jamais chargé en mémoire).
 */

import { getIdentite } from "@/lib/organisation/parametres";
import { createWriteStream } from "node:fs";
import { stat, mkdir } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";
import os from "node:os";
import { parse } from "csv-parse";
import unzipper from "unzipper";
import { cleanEmail, extractPostalCode, toE164, vide } from "./normalize";
import { statsVides, type ScraperResult, type ScrapeStats, type ScrapeProgress } from "./types";

const RBQ_ZIP_URL =
  "https://www.donneesquebec.ca/recherche/dataset/755b45d6-7aee-46df-a216-748a0191c79f/resource/32f6ec46-85fd-45e9-945b-965d9235840a/download/rdl01_extractiondonneesouvertes.zip";

export interface RbqOptions {
  /** Régions administratives (ex. : ["Capitale-Nationale", "Chaudière-Appalaches"]). Vide = tout le Québec. */
  regions?: string[];
  /** Sous-catégories RBQ (codes, ex. : ["1.5", "2.5"]) — match par préfixe. Vide = toutes. */
  sousCategories?: string[];
  /** Type d'entrepreneur : "GENERALE" (entrepreneur général), "SPECIALISEE" (métiers), ou undefined = les deux. */
  typeEntrepreneur?: "GENERALE" | "SPECIALISEE";
  /** Garde uniquement les types de licence « entrepreneur » (défaut true — exclut les constructeurs-propriétaires). */
  entrepreneursSeulement?: boolean;
  /** Nombre maximal d'entreprises retournées (0 = illimité). */
  limit?: number;
}

/** Rangée brute du CSV RBQ (une par licence × sous-catégorie). */
interface RangeeRbq {
  "Numéro de licence": string;
  "Statut de la licence": string;
  "Type de licence": string;
  Courriel: string;
  Adresse: string;
  NEQ: string;
  "Nom de l'intervenant": string;
  "Numéro de téléphone": string;
  Municipalité: string;
  "Région administrative": string;
  Categorie: string;
  "Sous-catégories": string;
  "Autre nom": string;
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/-+/g, "-")
    .trim();
}

/** Télécharge le zip RBQ (cache journalier sur disque) et retourne son chemin. */
async function telechargerZip(): Promise<string> {
  const dir = path.join(os.tmpdir(), "rbq-cache");
  await mkdir(dir, { recursive: true });
  const jour = new Date().toISOString().slice(0, 10);
  const fichier = path.join(dir, `rbq-${jour}.zip`);
  const dejaLa = await stat(fichier).then((s) => s.size > 1_000_000).catch(() => false);
  if (dejaLa) return fichier;

  const res = await fetch(RBQ_ZIP_URL, {
    headers: { "User-Agent": `BattlefieldCRM/1.0 (prospection B2B; contact: ${(await getIdentite()).courriel ?? "n/d"})` },
  });
  if (!res.ok || !res.body) throw new Error(`Téléchargement RBQ : HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(fichier));
  return fichier;
}

/**
 * Lit la liste RBQ et agrège les rangées par licence (une entreprise peut
 * avoir plusieurs sous-catégories). Retourne les résultats filtrés + stats.
 */
export async function fetchRbqLeads(
  opts: RbqOptions = {},
  onProgress?: (p: ScrapeProgress) => void,
): Promise<{ results: ScraperResult[]; stats: ScrapeStats }> {
  const { reserverScraping } = await import("@/lib/acces/quotas"); // module 13 R11 : fonction + requêtes du jour
  await reserverScraping("scraping_entreprises_rbq");
  const stats = statsVides();
  const regionsVoulues = (opts.regions ?? []).map(norm);
  const sousCatVoulues = opts.sousCategories ?? [];
  const entrepreneursSeulement = opts.entrepreneursSeulement !== false;
  const limit = opts.limit ?? 0;

  onProgress?.({ phase: "telechargement", visitees: 0, trouves: 0 });
  const zipPath = await telechargerZip();
  const zip = await unzipper.Open.file(zipPath);
  const entree = zip.files.find((f) => f.path.toLowerCase().endsWith(".csv"));
  if (!entree) throw new Error("CSV introuvable dans l'archive RBQ");

  const typeVoulu = opts.typeEntrepreneur;
  const parLicence = new Map<string, ScraperResult>();
  // Catégories détenues par chaque licence (une entreprise peut être à la fois
  // générale et spécialisée) — sert au filtre par type d'entrepreneur.
  const catParLicence = new Map<string, { generale: boolean; specialisee: boolean }>();
  const parser = parse({ columns: true, bom: true, relax_column_count: true });

  await new Promise<void>((resolve, reject) => {
    parser.on("readable", () => {
      let row: RangeeRbq | null;
      while ((row = parser.read() as RangeeRbq | null) !== null) {
        stats.visitees++;
        // Progression live toutes les 20 000 rangées (le parsing du registre
        // ~900k lignes est l'étape la plus longue).
        if (onProgress && stats.visitees % 20_000 === 0) {
          onProgress({ phase: "analyse", visitees: stats.visitees, trouves: parLicence.size });
        }
        const licence = vide(row["Numéro de licence"]);
        if (!licence) continue;
        if (norm(row["Statut de la licence"] ?? "") !== "active") {
          stats.ignores++;
          continue;
        }
        if (entrepreneursSeulement && !norm(row["Type de licence"] ?? "").includes("entrepreneur")) {
          stats.ignores++;
          continue;
        }
        if (regionsVoulues.length > 0) {
          const region = norm(row["Région administrative"] ?? "");
          // Région vide = détenteur hors Québec (ou non classé) → exclu du filtre.
          if (!region || !regionsVoulues.some((r) => region.includes(r))) {
            stats.ignores++;
            continue;
          }
        }

        // Catégorie de la rangée (Générale / Spécialisée).
        const catRow = norm(row["Categorie"] ?? "");
        const cats = catParLicence.get(licence) ?? { generale: false, specialisee: false };
        if (catRow.startsWith("general")) cats.generale = true;
        else if (catRow.startsWith("special")) cats.specialisee = true;
        catParLicence.set(licence, cats);

        const sousCat = vide(row["Sous-catégories"]);
        let entreprise = parLicence.get(licence);
        if (!entreprise) {
          // Limite atteinte : on continue seulement pour compléter les
          // sous-catégories des entreprises déjà retenues.
          if (limit > 0 && parLicence.size >= limit) continue;
          const legalName = vide(row["Nom de l'intervenant"]);
          const autreNom = vide(row["Autre nom"]);
          const adresse = vide(row["Adresse"]);
          entreprise = {
            companyName: autreNom ?? legalName ?? licence,
            legalName,
            neq: vide(row["NEQ"]),
            rbqLicense: licence,
            rbqSubcategories: [],
            phone: toE164(row["Numéro de téléphone"]),
            email: cleanEmail(row["Courriel"]),
            website: null,
            address: adresse,
            city: vide(row["Municipalité"]),
            region: vide(row["Région administrative"]),
            postalCode: extractPostalCode(adresse),
            source: "RBQ",
          };
          parLicence.set(licence, entreprise);
        }
        if (sousCat && !entreprise.rbqSubcategories!.includes(sousCat)) {
          entreprise.rbqSubcategories!.push(sousCat);
        }
      }
    });
    parser.on("error", reject);
    parser.on("end", resolve);
    entree.stream().pipe(parser);
  });

  // Filtre par type d'entrepreneur (l'entreprise doit détenir ce type).
  let results = Array.from(parLicence.values());
  if (typeVoulu) {
    results = results.filter((r) => {
      const cats = catParLicence.get(r.rbqLicense!);
      return typeVoulu === "GENERALE" ? cats?.generale : cats?.specialisee;
    });
  }

  // Filtre final par sous-catégorie (l'entreprise doit en avoir au moins une).
  // Match hiérarchique avec frontière : "1.1" attrape "1.1.1"/"1.1.2" mais PAS
  // "1.10" ; "15.1" n'attrape que "15.1", pas "15.10".
  if (sousCatVoulues.length > 0) {
    const match = (sc: string, v: string) => sc === v || sc.startsWith(`${v}.`);
    results = results.filter((r) =>
      r.rbqSubcategories!.some((sc) => sousCatVoulues.some((v) => match(sc, v))),
    );
  }
  stats.trouves = results.length;
  return { results, stats };
}
