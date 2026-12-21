/**
 * Plan 18 (porte-à-porte), chantier A, T1.3 : import du Référentiel québécois des adresses (RQA) dans AdresseRef.
 *
 *   scripts/crm-script.sh app/scripts/pap/import-rqa.ts [options]
 *   options : --fichier=RQA_CSV.zip (archive locale, sinon téléchargement) ; --cache=<dossier> (défaut /tmp/pap-cache) ;
 *             --essai (calcule tout, n'écrit rien) ; --forcer (passe outre le contrôle de volume de 5 %) ;
 *             --db-url=postgresql://… (sinon DATABASE_URL) ; --reessais=4 --attente-ms=30000 ; --alerter (cron)
 *
 * Étapes (mémoire bornée : le CSV de 3 Go n'est jamais chargé) :
 *  1. flux zip → csv-parse → filtre (territoire, catégories résidentielles et mixtes, adresses certifiées non retirées)
 *     → fichier intermédiaire <cache>/rqa-territoire.ndjson (~500 000 lignes) ;
 *  2. contrôle de volume : REFUS (rien n'est écrit, alerte) si le total varie de plus de 5 % depuis le dernier import OK,
 *     ou si une municipalité du territoire n'a plus aucune adresse ;
 *  3. mise à jour PAR DIFFÉRENCE par lots de 2 000 : ajoutées / modifiées (champs du RQA seulement, ceux du rôle ne sont
 *     jamais touchés) ; puis retirées = adresses en base absentes du RQA (etat « Détruite », date_fin passée, ou
 *     disparues) ; Porte n'a pas de clé étrangère vers AdresseRef (elle garde sa position), la suppression est sûre ;
 *  4. idBatiment harmonisé : les logements sans matricule prennent le bâtiment des adresses du même numéro ;
 *  5. journal ImportReferentiel (source « RQA »).
 * Codes de sortie : 0 OK ; 1 échec ou refus ; 75 serveur du MRNF injoignable (réessayer plus tard).
 */
import { createReadStream, createWriteStream, statSync } from "node:fs";
import { createInterface } from "node:readline";
import path from "node:path";
import { once } from "node:events";
import unzipper from "unzipper";
import { parse } from "csv-parse";
import type { PrismaClient } from "@prisma/client";
import { journal } from "@/lib/journal";
import { TERRITOIRE } from "@/lib/pap/referentiels/territoire";
import { URL_RQA_CSV, COLONNES_REQUISES, adresseModifiee, controleVolume, lireLigneRqa, type AdresseRqa, type LigneRqa, type MotifRejet } from "@/lib/pap/referentiels/rqa";
import { alerter, arg, clientBase, debutImport, dernierImportOk, dossierCache, drapeau, finImport, lancer, memoireMo, telecharger, type Compteurs } from "@/lib/pap/referentiels/outils-import";

const SOURCE = "RQA";
const LOT = 2000;

async function extraire(zip: string, sortie: string): Promise<{ total: number; retenues: number; parVille: Map<string, number>; rejets: Record<MotifRejet, number> }> {
  const archive = await unzipper.Open.file(zip);
  const entree = archive.files.find((f) => f.path.toLowerCase().endsWith(".csv"));
  if (!entree) throw new Error("RQA.csv introuvable dans l'archive");
  const parser = entree.stream().pipe(parse({ columns: true, bom: true, relax_column_count: true }));
  const out = createWriteStream(sortie);
  const parVille = new Map<string, number>();
  const rejets: Record<MotifRejet, number> = { "hors-territoire": 0, categorie: 0, retiree: 0, "non-certifiee": 0, incomplete: 0 };
  let total = 0, retenues = 0, colonnesVerifiees = false;
  const aujourdHui = new Date().toISOString().slice(0, 10);
  for await (const ligne of parser as AsyncIterable<LigneRqa>) {
    if (!colonnesVerifiees) {
      const manquantes = COLONNES_REQUISES.filter((c) => !(c in ligne));
      if (manquantes.length) throw new Error(`Format du RQA changé : colonnes absentes ${manquantes.join(", ")}`);
      colonnesVerifiees = true;
    }
    total++;
    if (total % 1_000_000 === 0) journal.info(`[import-rqa] ${total} lignes lues, ${retenues} retenues, ${memoireMo()} Mo`);
    const a = lireLigneRqa(ligne, aujourdHui);
    if (typeof a === "string") { rejets[a]++; continue; }
    retenues++;
    parVille.set(a.codeMunicipalite, (parVille.get(a.codeMunicipalite) ?? 0) + 1);
    if (!out.write(JSON.stringify(a) + "\n")) await once(out, "drain");
  }
  out.end();
  await once(out, "finish");
  return { total, retenues, parVille, rejets };
}

async function* lots(fichier: string): AsyncGenerator<AdresseRqa[]> {
  const rl = createInterface({ input: createReadStream(fichier), crlfDelay: Infinity });
  let lot: AdresseRqa[] = [];
  for await (const l of rl) {
    if (!l) continue;
    lot.push(JSON.parse(l) as AdresseRqa);
    if (lot.length >= LOT) { yield lot; lot = []; }
  }
  if (lot.length) yield lot;
}

type Ancienne = Omit<AdresseRqa, "idBatiment">;

async function ecrireLot(db: PrismaClient, lot: AdresseRqa[]): Promise<void> {
  await db.$executeRaw`
    INSERT INTO "AdresseRef" (id, matricule, numero, unite, rue, ville, "codeMunicipalite", "codePostal", lat, lng, categorie, "nbUnites", "idBatiment", "majLe")
    SELECT v.id, v.matricule, v.numero, v.unite, v.rue, v.ville, v."codeMunicipalite", v."codePostal", v.lat, v.lng, v.categorie,
      v."nbUnites", v."idBatiment", now()
    FROM jsonb_to_recordset(${JSON.stringify(lot)}::jsonb) AS v(id text, matricule text, numero text, unite text, rue text,
      ville text, "codeMunicipalite" text, "codePostal" text, lat float8, lng float8, categorie text, "nbUnites" int, "idBatiment" text)
    ON CONFLICT (id) DO UPDATE SET matricule = EXCLUDED.matricule, numero = EXCLUDED.numero, unite = EXCLUDED.unite,
      rue = EXCLUDED.rue, ville = EXCLUDED.ville, "codeMunicipalite" = EXCLUDED."codeMunicipalite",
      "codePostal" = EXCLUDED."codePostal", lat = EXCLUDED.lat, lng = EXCLUDED.lng, categorie = EXCLUDED.categorie,
      "nbUnites" = EXCLUDED."nbUnites", "idBatiment" = EXCLUDED."idBatiment", "majLe" = now()`;
}

/** Les logements sans matricule d'un même numéro prennent le bâtiment (matricule) de leurs voisins de porte. */
async function harmoniserBatiments(db: PrismaClient): Promise<number> {
  return db.$executeRaw`
    UPDATE "AdresseRef" a SET "idBatiment" = m.k, "majLe" = now()
    FROM (SELECT "codeMunicipalite", rue, numero, min('M:' || left(matricule, 10)) AS k
          FROM "AdresseRef" WHERE matricule IS NOT NULL GROUP BY 1, 2, 3) m
    WHERE a.matricule IS NULL AND a."codeMunicipalite" = m."codeMunicipalite" AND a.rue = m.rue AND a.numero = m.numero
      AND a."idBatiment" IS DISTINCT FROM m.k`;
}

async function main(): Promise<number> {
  const essai = drapeau("essai");
  const cache = dossierCache();
  const tele = arg("fichier") ? null : await telecharger(URL_RQA_CSV, path.join(cache, "RQA_CSV.zip"));
  const zip = arg("fichier") ?? tele!.fichier;
  const db = clientBase();
  // Cron quotidien du 2 au 9 : fichier inchangé ET déjà importé avec succès → rien à faire.
  if (tele && !tele.neuf && !drapeau("forcer") && !essai) {
    const ok = await dernierImportOk(db, SOURCE);
    if (ok && ok.debut.getTime() > statSync(zip).mtimeMs) {
      journal.info(`[import-rqa] RQA inchangé depuis l'import OK du ${ok.debut.toISOString().slice(0, 10)} : rien à faire`);
      await db.$disconnect();
      return 0;
    }
  }
  const c: Compteurs = { lues: 0, ajoutees: 0, modifiees: 0, retirees: 0 };
  const idImport = essai ? null : await debutImport(db, SOURCE);
  try {
    const t0 = Date.now();
    const inter = path.join(cache, "rqa-territoire.ndjson");
    const ex = await extraire(zip, inter);
    c.lues = ex.retenues;
    const detailVilles = TERRITOIRE.map((m) => `${m.nom} ${ex.parVille.get(m.code) ?? 0}`).join(", ");
    journal.info(`[import-rqa] extraction : ${ex.total} lignes, ${ex.retenues} retenues en ${Math.round((Date.now() - t0) / 1000)} s ; rejets ${JSON.stringify(ex.rejets)} ; ${memoireMo()} Mo`);
    journal.info(`[import-rqa] par ville : ${detailVilles}`);

    // 2. Contrôle de volume.
    const prec = await dernierImportOk(db, SOURCE);
    const vol = controleVolume(ex.retenues, prec?.lues ?? null);
    const villesVides = TERRITOIRE.filter((m) => !ex.parVille.get(m.code)).map((m) => m.nom);
    const motifRefus = !vol.ok
      ? `volume ${ex.retenues} contre ${prec?.lues} au dernier import OK (${((vol.ecart ?? 0) * 100).toFixed(1)} %, limite 5 %)`
      : villesVides.length ? `aucune adresse pour ${villesVides.join(", ")}` : null;
    if (motifRefus && !drapeau("forcer")) {
      const msg = `Import RQA REFUSÉ : ${motifRefus}. Rien n'a été modifié. Relancer avec --forcer après vérification.`;
      journal.error(`[import-rqa] ${msg}`);
      if (idImport) await finImport(db, idImport, "REFUSE", c, msg);
      await alerter("rqa-refus", msg);
      return 1;
    }
    if (motifRefus) journal.warn(`[import-rqa] contrôle de volume ignoré (--forcer) : ${motifRefus}`);

    // 3. Différence.
    const vus = new Set<string>();
    let n = 0;
    for await (const lot of lots(inter)) {
      const ids = lot.map((a) => a.id);
      const anciennes = await db.$queryRaw<Ancienne[]>`
        SELECT id, matricule, numero, unite, rue, ville, "codeMunicipalite", "codePostal", lat, lng, categorie, "nbUnites"
        FROM "AdresseRef" WHERE id = ANY(${ids}::text[])`;
      const parId = new Map(anciennes.map((a) => [a.id, a]));
      const aEcrire: AdresseRqa[] = [];
      for (const a of lot) {
        if (vus.has(a.id)) continue; // identifiant en double dans le fichier : la première ligne gagne
        vus.add(a.id);
        const anc = parId.get(a.id);
        if (!anc) { c.ajoutees++; aEcrire.push(a); }
        else if (adresseModifiee(a, anc)) { c.modifiees++; aEcrire.push(a); }
      }
      if (aEcrire.length && !essai) await ecrireLot(db, aEcrire);
      n += lot.length;
      if (n % 100_000 < LOT) journal.info(`[import-rqa] ${n}/${ex.retenues} comparées (+${c.ajoutees} ~${c.modifiees}), ${memoireMo()} Mo`);
    }

    // Retirées : en base mais plus dans le RQA retenu (parcours par pages de la clé primaire).
    let apres = "";
    for (;;) {
      const page = await db.$queryRaw<{ id: string }[]>`SELECT id FROM "AdresseRef" WHERE id > ${apres} ORDER BY id LIMIT 10000`;
      if (!page.length) break;
      apres = page[page.length - 1].id;
      const absents = page.map((p) => p.id).filter((id) => !vus.has(id));
      c.retirees += absents.length;
      if (absents.length && !essai) await db.$executeRaw`DELETE FROM "AdresseRef" WHERE id = ANY(${absents}::text[])`;
    }

    const harmonisees = essai ? 0 : await harmoniserBatiments(db);
    const msg = `${essai ? "ESSAI (rien écrit) — " : ""}${ex.total} lignes lues dans le RQA, ${ex.retenues} retenues ; +${c.ajoutees} ajoutées, ${c.modifiees} modifiées, ${c.retirees} retirées ; ${harmonisees} bâtiments harmonisés. Par ville : ${detailVilles}`;
    journal.info(`[import-rqa] ${msg}`);
    if (idImport) await finImport(db, idImport, "OK", c, msg);
    return 0;
  } catch (e) {
    if (idImport) await finImport(db, idImport, "ECHEC", c, (e as Error).message).catch(() => undefined);
    await alerter("rqa-echec", `Import RQA en échec : ${(e as Error).message.slice(0, 200)}`);
    throw e;
  } finally {
    await db.$disconnect();
  }
}

lancer("import-rqa", main);
