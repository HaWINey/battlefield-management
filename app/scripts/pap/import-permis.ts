/**
 * Plan 18 (porte-à-porte), chantier A, T5.1 (partie permis) : « Permis délivrés à la Ville de Québec » (Données Québec,
 * CC-BY 4.0) → PermisVille, mise à jour par numéro de permis (upsert). Aucun nom dans ce jeu de données.
 *
 *   scripts/crm-script.sh app/scripts/pap/import-permis.ts [options]
 *   options : --fichier=vdq-permis.csv (local) ; --cache=<dossier> ; --essai ; --db-url=postgresql://… ;
 *             --reessais=4 ; --alerter (cron)
 *
 * Le fichier est cumulatif (depuis 2020, ~72 000 lignes, ~18 Mo) : il est lu en flux, les lignes d'un même permis sont
 * fusionnées (raisons jointes), puis écrites par lots de 2 000 (INSERT … ON CONFLICT, seulement si une valeur change).
 * Les permis disparus du fichier ne sont pas supprimés (historique). Journal : source « PERMIS_QUEBEC ».
 * Codes de sortie : 0 OK ; 1 échec ; 75 serveur injoignable.
 */
import { createReadStream } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse";
import type { PrismaClient } from "@prisma/client";
import { journal } from "@/lib/journal";
import { URL_PERMIS_QUEBEC_CSV, fusionnerPermis, lireLignePermis, type LignePermis, type PermisLu } from "@/lib/pap/referentiels/permis";
import { alerter, arg, clientBase, debutImport, dossierCache, drapeau, finImport, lancer, memoireMo, telecharger, type Compteurs } from "@/lib/pap/referentiels/outils-import";

const LOT = 2000;

async function ecrire(db: PrismaClient, lot: PermisLu[]): Promise<{ ajoutees: number; modifiees: number }> {
  const r = await db.$queryRaw<{ ajout: boolean }[]>`
    INSERT INTO "PermisVille" (id, date, adresse, domaine, raison, "typePermis", arrondissement, lat, lng, "majLe")
    SELECT v.id, v.date, v.adresse, v.domaine, v.raison, v."typePermis", v.arrondissement, v.lat, v.lng, now()
    FROM jsonb_to_recordset(${JSON.stringify(lot)}::jsonb) AS v(id text, date date, adresse text, domaine text, raison text,
      "typePermis" text, arrondissement text, lat float8, lng float8)
    ON CONFLICT (id) DO UPDATE SET date = EXCLUDED.date, adresse = EXCLUDED.adresse, domaine = EXCLUDED.domaine,
      raison = EXCLUDED.raison, "typePermis" = EXCLUDED."typePermis", arrondissement = EXCLUDED.arrondissement,
      lat = EXCLUDED.lat, lng = EXCLUDED.lng, "majLe" = now()
    WHERE ("PermisVille".date, "PermisVille".adresse, "PermisVille".domaine, "PermisVille".raison, "PermisVille"."typePermis",
           "PermisVille".arrondissement, "PermisVille".lat, "PermisVille".lng)
      IS DISTINCT FROM (EXCLUDED.date, EXCLUDED.adresse, EXCLUDED.domaine, EXCLUDED.raison, EXCLUDED."typePermis",
           EXCLUDED.arrondissement, EXCLUDED.lat, EXCLUDED.lng)
    RETURNING (xmax = 0) AS ajout`;
  const ajoutees = r.filter((x) => x.ajout).length;
  return { ajoutees, modifiees: r.length - ajoutees };
}

async function main(): Promise<number> {
  const essai = drapeau("essai");
  const fichier = arg("fichier") ?? (await telecharger(URL_PERMIS_QUEBEC_CSV, path.join(dossierCache(), "permis", "vdq-permis.csv"))).fichier;
  const db = clientBase();
  const idImport = essai ? null : await debutImport(db, "PERMIS_QUEBEC");
  const c: Compteurs = { lues: 0, ajoutees: 0, modifiees: 0, retirees: 0 };
  try {
    const parId = new Map<string, PermisLu>();
    let rejetees = 0;
    const parser = createReadStream(fichier).pipe(parse({ columns: true, bom: true, relax_column_count: true }));
    for await (const l of parser as AsyncIterable<LignePermis>) {
      c.lues++;
      const p = lireLignePermis(l);
      if (!p) { rejetees++; continue; }
      const deja = parId.get(p.id);
      parId.set(p.id, deja ? fusionnerPermis(deja, p) : p);
    }
    if (c.lues > 0 && !("NUMERO_PERMIS" in ((parId.values().next().value as object) ?? {})) && parId.size === 0) {
      throw new Error("Format des permis changé : aucune ligne lisible");
    }
    journal.info(`[import-permis] ${c.lues} lignes, ${parId.size} permis distincts, ${rejetees} rejetées, ${memoireMo()} Mo`);
    if (!essai) {
      const tous = [...parId.values()];
      for (let i = 0; i < tous.length; i += LOT) {
        const r = await ecrire(db, tous.slice(i, i + LOT));
        c.ajoutees += r.ajoutees;
        c.modifiees += r.modifiees;
      }
    }
    const msg = `${essai ? "ESSAI (rien écrit) — " : ""}${c.lues} lignes, ${parId.size} permis ; +${c.ajoutees} ajoutés, ${c.modifiees} modifiés ; ${rejetees} lignes rejetées`;
    journal.info(`[import-permis] ${msg}`);
    if (idImport) await finImport(db, idImport, "OK", c, msg);
    return 0;
  } catch (e) {
    if (idImport) await finImport(db, idImport, "ECHEC", c, (e as Error).message).catch(() => undefined);
    await alerter("permis-echec", `Import des permis de Québec en échec : ${(e as Error).message.slice(0, 200)}`);
    throw e;
  } finally {
    await db.$disconnect();
  }
}

lancer("import-permis", main);
