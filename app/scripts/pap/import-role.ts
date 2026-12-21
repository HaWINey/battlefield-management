/**
 * Plan 18 (porte-à-porte), chantier A, T1.4 : import des rôles d'évaluation foncière (MAMH) dans AdresseRef, joints
 * par matricule. AUCUN nom de propriétaire (le fichier ouvert n'en a pas ; seule une liste blanche de balises est lue).
 *
 *   scripts/crm-script.sh app/scripts/pap/import-role.ts [options]
 *   options : --villes=23072,25213 (codes MAMH ; défaut : tout le territoire qui a un rôle) ;
 *             --trimestriel (index de la mise à jour trimestrielle www.mamh.gouv.qc.ca/role/indexRole.csv, fichiers RM…)
 *             --fichier=<xml local> (avec une seule ville) ; --cache=<dossier> ; --essai (n'écrit rien) ;
 *             --db-url=postgresql://… ; --reessais=4 ; --alerter (cron)
 *
 * Pour chaque ville : index MAMH → XML (cache) → lecture en flux, un bloc <RLUEx> à la fois → mises à jour par lots de
 * 2 000 unités (seulement les adresses dont une valeur change) → rapport du taux de correspondance.
 * Ensuite, les logements sans matricule (plex) reçoivent les données du bâtiment (même idBatiment).
 * Champs : anneeConstruction RL0307A, nbLogements RL0311A, etages RL0306A, aireEtagesM2 RL0308A, aireTerrainM2 RL0302A,
 * valeur RL0404A (rôle en vigueur), dateInscription max(RL0201Gx), utilisation RL0105A. Journal : source « ROLE ».
 * Codes de sortie : 0 OK ; 1 échec ; 75 serveur du MAMH injoignable.
 */
import { createReadStream, readFileSync } from "node:fs";
import path from "node:path";
import { Prisma, type PrismaClient } from "@prisma/client";
import { journal } from "@/lib/journal";
import { TERRITOIRE, normaliserCode } from "@/lib/pap/referentiels/territoire";
import { valeursCommunes, DecoupeurUnites, URL_INDEX_ROLE_ANNUEL, URL_INDEX_ROLE_TRIMESTRIEL, codeMunicipaliteEntete, lireLigneIndex, lireUniteRole, numeroCivique, numeroCouvert, voieCorrespond, type UniteRole } from "@/lib/pap/referentiels/role";
import { alerter, arg, clientBase, debutImport, dossierCache, drapeau, finImport, lancer, memoireMo, telecharger, type Compteurs } from "@/lib/pap/referentiels/outils-import";

const LOT = 2000;

/** Lot → JSON pour jsonb_to_recordset (évite le typage des tableaux par Prisma, instable avec des null et des réels). */
const enJson = (lignes: object[]) => JSON.stringify(lignes);
const champs = (u: UniteRole) => ({
  util: u.utilisation, annee: u.anneeConstruction, logs: u.nbLogements, etages: u.etages, aire_e: u.aireEtagesM2,
  aire_t: u.aireTerrainM2, valeur: u.valeur, v_ter: u.valeurTerrain, v_bat: u.valeurBatiment, dins: u.dateInscription,
});
const COLONNES_V = Prisma.raw("util text, annee int, logs int, etages int, aire_e float8, aire_t float8, valeur int, v_ter int, v_bat int, dins date");

async function appliquerLot(db: PrismaClient, lot: UniteRole[], essai: boolean): Promise<{ corr: number; maj: number }> {
  const c = <K extends keyof UniteRole>(k: K) => lot.map((u) => u[k]);
  if (essai) {
    const r = await db.$queryRaw<{ corr: number }[]>`
      SELECT count(*)::int AS corr FROM "AdresseRef" WHERE matricule = ANY(${c("matricule")}::text[])`;
    return { corr: r[0]?.corr ?? 0, maj: 0 };
  }
  const r = await db.$queryRaw<{ corr: number; maj: number }[]>`
    WITH v AS (
      SELECT * FROM jsonb_to_recordset(${enJson(lot.map((u) => ({ mat: u.matricule, ...champs(u) })))}::jsonb)
      AS v(mat text, ${COLONNES_V})
    ), corr AS (
      SELECT count(*)::int AS n FROM "AdresseRef" a JOIN v ON a.matricule = v.mat
    ), maj AS (
      UPDATE "AdresseRef" a SET utilisation = v.util, "anneeConstruction" = v.annee, "nbLogements" = v.logs, etages = v.etages,
        "aireEtagesM2" = v.aire_e, "aireTerrainM2" = v.aire_t, valeur = v.valeur, "valeurTerrain" = v.v_ter, "valeurBatiment" = v.v_bat, "dateInscription" = v.dins, "majLe" = now()
      FROM v WHERE a.matricule = v.mat AND (
        a.utilisation IS DISTINCT FROM v.util OR a."anneeConstruction" IS DISTINCT FROM v.annee OR a."nbLogements" IS DISTINCT FROM v.logs
        OR a.etages IS DISTINCT FROM v.etages OR a."aireEtagesM2" IS DISTINCT FROM v.aire_e OR a."aireTerrainM2" IS DISTINCT FROM v.aire_t
        OR a.valeur IS DISTINCT FROM v.valeur OR a."valeurTerrain" IS DISTINCT FROM v.v_ter OR a."valeurBatiment" IS DISTINCT FROM v.v_bat
        OR a."dateInscription" IS DISTINCT FROM v.dins)
      RETURNING 1
    )
    SELECT (SELECT n FROM corr) AS corr, (SELECT count(*)::int FROM maj) AS maj`;
  return r[0] ?? { corr: 0, maj: 0 };
}

/** Logements sans matricule (plex) restés vides : données du rôle du bâtiment (adresse avec matricule du même idBatiment). */
async function propagerAuxLogements(db: PrismaClient, codes: string[], exclus: string[]): Promise<number> {
  // Remplit SEULEMENT les champs vides (COALESCE) : n'écrase jamais une valeur jointe par l'adresse.
  return db.$executeRaw`
    UPDATE "AdresseRef" a SET utilisation = COALESCE(a.utilisation, b.utilisation),
      "anneeConstruction" = COALESCE(a."anneeConstruction", b."anneeConstruction"), "nbLogements" = COALESCE(a."nbLogements", b."nbLogements"),
      etages = COALESCE(a.etages, b.etages), "aireEtagesM2" = COALESCE(a."aireEtagesM2", b."aireEtagesM2"),
      "aireTerrainM2" = COALESCE(a."aireTerrainM2", b."aireTerrainM2"), valeur = COALESCE(a.valeur, b.valeur),
      "valeurTerrain" = COALESCE(a."valeurTerrain", b."valeurTerrain"), "valeurBatiment" = COALESCE(a."valeurBatiment", b."valeurBatiment"),
      "dateInscription" = COALESCE(a."dateInscription", b."dateInscription"), "majLe" = now()
    FROM (SELECT DISTINCT ON ("idBatiment") "idBatiment", utilisation, "anneeConstruction", "nbLogements", etages,
            "aireEtagesM2", "aireTerrainM2", valeur, "valeurTerrain", "valeurBatiment", "dateInscription"
          FROM "AdresseRef"
          WHERE matricule IS NOT NULL AND "codeMunicipalite" = ANY(${codes}::text[]) AND utilisation IS NOT NULL
          ORDER BY "idBatiment", (unite IS NULL) DESC, matricule) b
    WHERE a."idBatiment" = b."idBatiment" AND a.matricule IS NULL AND a."codeMunicipalite" = ANY(${codes}::text[])
      AND NOT (a.id = ANY(${exclus}::text[])) AND (
      (a.utilisation IS NULL AND b.utilisation IS NOT NULL) OR (a."anneeConstruction" IS NULL AND b."anneeConstruction" IS NOT NULL)
      OR (a."nbLogements" IS NULL AND b."nbLogements" IS NOT NULL) OR (a.etages IS NULL AND b.etages IS NOT NULL)
      OR (a.valeur IS NULL AND b.valeur IS NOT NULL) OR (a."valeurTerrain" IS NULL AND b."valeurTerrain" IS NOT NULL)
      OR (a."valeurBatiment" IS NULL AND b."valeurBatiment" IS NOT NULL) OR (a."dateInscription" IS NULL AND b."dateInscription" IS NOT NULL)
      OR (a."aireEtagesM2" IS NULL AND b."aireEtagesM2" IS NOT NULL) OR (a."aireTerrainM2" IS NULL AND b."aireTerrainM2" IS NOT NULL))`;
}

interface Bilan { code: string; nom: string; unites: number; corr: number; maj: number; parAdresse: number; propagees: number; secondes: number }

interface Candidate { id: string; rue: string; civ: { n: number; suffixe: string | null } }

/**
 * Adresses SANS matricule de la ville (logements de grands immeubles, adresses que le RQA n'a pas reliées au rôle),
 * indexées par numéro civique : elles seront jointes par l'ADRESSE de l'unité (numéro + nom de voie) si une seule
 * unité du rôle y correspond.
 */
async function candidatesParAdresse(db: PrismaClient, code: string): Promise<Map<number, Candidate[]>> {
  const lignes = await db.$queryRaw<{ id: string; numero: string; rue: string }[]>`
    SELECT id, numero, rue FROM "AdresseRef" WHERE "codeMunicipalite" = ${code} AND matricule IS NULL`;
  const m = new Map<number, Candidate[]>();
  for (const l of lignes) {
    const civ = numeroCivique(l.numero);
    if (!civ) continue;
    const liste = m.get(civ.n) ?? [];
    liste.push({ id: l.id, rue: l.rue, civ });
    m.set(civ.n, liste);
  }
  return m;
}

async function appliquerParAdresse(db: PrismaClient, paires: Map<string, UniteRole>): Promise<number> {
  return (await appliquerParAdresseLot(db, [...paires].filter(([, u]) => u.matricule !== "AMBIGU"), false))
    + (await appliquerParAdresseLot(db, [...paires].filter(([, u]) => u.matricule === "AMBIGU"), true));
}

/** Jointure par l'adresse ; `garder` (plusieurs unités possibles) : une valeur non commune (null) ne vide pas l'existante. */
async function appliquerParAdresseLot(db: PrismaClient, tout: [string, UniteRole][], garder: boolean): Promise<number> {
  // Valeur à écrire pour une colonne : celle du rôle, ou (garder) celle du rôle sinon l'existante.
  const val = (col: string, w: string) => (garder ? Prisma.sql`COALESCE(w.${Prisma.raw(w)}, a.${Prisma.raw(col)})` : Prisma.sql`w.${Prisma.raw(w)}`);
  const cols: [string, string][] = [["utilisation", "util"], ['"anneeConstruction"', "annee"], ['"nbLogements"', "logs"], ["etages", "etages"],
    ['"aireEtagesM2"', "aire_e"], ['"aireTerrainM2"', "aire_t"], ["valeur", "valeur"], ['"valeurTerrain"', "v_ter"], ['"valeurBatiment"', "v_bat"], ['"dateInscription"', "dins"]];
  const set = Prisma.join(cols.map(([c, w]) => Prisma.sql`${Prisma.raw(c)} = ${val(c, w)}`), ", ");
  const diff = Prisma.join(cols.map(([c, w]) => Prisma.sql`a.${Prisma.raw(c)} IS DISTINCT FROM ${val(c, w)}`), " OR ");
  let n = 0;
  for (let i = 0; i < tout.length; i += LOT) {
    const lot = tout.slice(i, i + LOT);
    n += await db.$executeRaw`
      UPDATE "AdresseRef" a SET ${set}, "majLe" = now()
      FROM jsonb_to_recordset(${enJson(lot.map(([id, u]) => ({ id, ...champs(u) })))}::jsonb) AS w(id text, ${COLONNES_V})
      WHERE a.id = w.id AND a.matricule IS NULL AND (${diff})`;
  }
  return n;
}

async function importerVille(db: PrismaClient, code: string, nom: string, xml: string, essai: boolean): Promise<Bilan> {
  const t0 = Date.now();
  const flux = createReadStream(xml, { encoding: "utf8", highWaterMark: 1 << 20 });
  const dec = new DecoupeurUnites();
  let entete = true, unites = 0, corr = 0, maj = 0;
  let lot: UniteRole[] = [];
  const candidates = await candidatesParAdresse(db, code);
  /** adresse sans matricule → unité du rôle (plusieurs possibles : valeurs communes seulement, matricule « AMBIGU »). */
  const parAdresse = new Map<string, UniteRole>();
  const vider = async () => {
    if (!lot.length) return;
    const r = await appliquerLot(db, lot, essai);
    corr += r.corr; maj += r.maj; lot = [];
  };
  for await (const morceau of flux as AsyncIterable<string>) {
    if (entete) {
      const c = codeMunicipaliteEntete(morceau.slice(0, 4000));
      if (c && c !== code) throw new Error(`${path.basename(xml)} : fichier de la municipalité ${c}, attendu ${code}`);
      entete = false;
    }
    for (const bloc of dec.pousser(morceau)) {
      const u = lireUniteRole(bloc);
      if (!u) continue;
      unites++;
      for (const adr of u.adresses) {
        for (let n = adr.de; n <= Math.min(adr.a, adr.de + 200); n++) {
          for (const cand of candidates.get(n) ?? []) {
            if (!numeroCouvert(cand.civ, adr) || !voieCorrespond(cand.rue, adr.voie)) continue;
            const deja = parAdresse.get(cand.id);
            parAdresse.set(cand.id, deja === undefined ? u : valeursCommunes(deja, u));
          }
        }
      }
      u.adresses = [];
      lot.push(u);
      if (lot.length >= LOT) await vider();
    }
  }
  await vider();
  const sures = parAdresse;
  const ambigues = [...parAdresse.values()].filter((u) => u.matricule === "AMBIGU").length;
  const majAdr = essai ? 0 : await appliquerParAdresse(db, sures);
  // Logements restants sans matricule ni adresse au rôle : données du bâtiment (même idBatiment).
  const propagees = essai ? 0 : await propagerAuxLogements(db, [code], [...sures.keys()]);
  const b = { code, nom, unites, corr, maj: maj + majAdr + propagees, parAdresse: sures.size, propagees, secondes: Math.round((Date.now() - t0) / 1000) };
  journal.info(`[import-role] ${nom} (${code}) : ${unites} unités au rôle, ${corr} adresses jointes par matricule, ${sures.size} adresses sans matricule jointes par l'adresse (dont ${ambigues} entre plusieurs unités : valeurs communes seulement), ${propagees} par le bâtiment, ${b.maj} mises à jour, ${b.secondes} s, ${memoireMo()} Mo`);
  return b;
}

async function main(): Promise<number> {
  const essai = drapeau("essai");
  const trimestriel = drapeau("trimestriel");
  const cache = path.join(dossierCache(), "role");
  const voulues = arg("villes")?.split(",").map(normaliserCode);
  const villes = TERRITOIRE.filter((m) => m.role && (!voulues || voulues.includes(m.code)));
  if (!villes.length) throw new Error("Aucune ville du territoire ne correspond à --villes");

  const urlIndex = trimestriel ? URL_INDEX_ROLE_TRIMESTRIEL : URL_INDEX_ROLE_ANNUEL;
  const fichierLocal = arg("fichier");
  if (fichierLocal && villes.length !== 1) throw new Error("--fichier exige une seule ville (--villes=…)");
  const liens = new Map<string, string>();
  if (!fichierLocal) {
    const idx = await telecharger(urlIndex, path.join(cache, path.basename(new URL(urlIndex).pathname)));
    for (const l of readFileSync(idx.fichier, "utf8").split(/\r?\n/)) {
      const e = lireLigneIndex(l);
      if (e) liens.set(e.code, e.lien);
    }
  }

  const db = clientBase();
  const source = trimestriel ? "ROLE_TRIMESTRIEL" : "ROLE";
  const idImport = essai ? null : await debutImport(db, source);
  const c: Compteurs = { lues: 0, ajoutees: 0, modifiees: 0, retirees: 0 };
  const bilans: Bilan[] = [];
  const manquantes: string[] = [];
  try {
    for (const v of villes) {
      let xml = fichierLocal;
      if (!xml) {
        const lien = liens.get(v.code);
        if (!lien) { manquantes.push(v.nom); journal.warn(`[import-role] ${v.nom} (${v.code}) absente de l'index ${urlIndex}`); continue; }
        xml = (await telecharger(lien, path.join(cache, path.basename(new URL(lien).pathname)))).fichier;
      }
      const b = await importerVille(db, v.code, v.nom, xml, essai);
      bilans.push(b);
      c.lues += b.unites;
      c.modifiees += b.maj;
    }
    const codes = bilans.map((b) => b.code);
    const propagees = bilans.reduce((t, b) => t + b.propagees, 0);

    // Rapport de correspondance par ville.
    const stats = await db.$queryRaw<{ code: string; total: number; mat: number; annee: number; valeur: number; dins: number }[]>`
      SELECT "codeMunicipalite" AS code, count(*)::int AS total, count(matricule)::int AS mat,
        count("anneeConstruction")::int AS annee, count(valeur)::int AS valeur, count("dateInscription")::int AS dins
      FROM "AdresseRef" WHERE "codeMunicipalite" = ANY(${codes}::text[]) GROUP BY 1`;
    const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)} %` : "—");
    const lignes = bilans.map((b) => {
      const s = stats.find((x) => x.code === b.code);
      if (!s) return `${b.nom} : aucune adresse RQA en base (lancer import-rqa d'abord)`;
      return `${b.nom} : ${s.total} adresses, ${pct(s.mat, s.total)} avec matricule, ${pct(b.corr, s.mat)} des matricules trouvés au rôle, ${b.parAdresse} jointes par l'adresse, ${pct(s.annee, s.total)} avec année de construction, ${pct(s.valeur, s.total)} avec valeur, ${pct(s.dins, s.total)} avec date d'inscription`;
    });
    for (const l of lignes) journal.info(`[import-role] ${l}`);
    const msg = `${essai ? "ESSAI (rien écrit) — " : ""}${c.lues} unités lues, ${c.modifiees} adresses mises à jour (dont ${propagees} logements sans matricule).${manquantes.length ? ` Absentes de l'index : ${manquantes.join(", ")}.` : ""}\n${lignes.join("\n")}`;
    if (idImport) await finImport(db, idImport, "OK", c, msg);
    if (manquantes.length) await alerter("role-index", `Rôle d'évaluation : villes absentes de l'index MAMH : ${manquantes.join(", ")}`);
    return 0;
  } catch (e) {
    if (idImport) await finImport(db, idImport, "ECHEC", c, (e as Error).message).catch(() => undefined);
    await alerter("role-echec", `Import du rôle en échec : ${(e as Error).message.slice(0, 200)}`);
    throw e;
  } finally {
    await db.$disconnect();
  }
}

lancer("import-role", main);
