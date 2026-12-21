/**
 * Plan 18 (porte-à-porte), chantier A (§5 « Règles par ville ») : sème ReglementMunicipal pour chaque ville du
 * territoire (lib/pap/referentiels/reglements.ts). Toutes les fiches sont « A_VERIFIER » (bloquées) : L'admin confirme.
 *
 *   scripts/crm-script.sh app/scripts/pap/semer-reglements.ts [--essai] [--db-url=postgresql://…]
 *
 * IDEMPOTENT : une fiche absente est créée ; une fiche « A_VERIFIER » est remise aux valeurs de départ ; une fiche
 * « CONFIRME » n'est JAMAIS touchée.
 */
import { journal } from "@/lib/journal";
import { REGLEMENTS_DEPART } from "@/lib/pap/referentiels/reglements";
import { clientBase, drapeau, lancer } from "@/lib/pap/referentiels/outils-import";

async function main(): Promise<number> {
  const essai = drapeau("essai");
  const db = clientBase();
  try {
    let crees = 0, misesAJour = 0, confirmees = 0;
    for (const r of REGLEMENTS_DEPART) {
      const deja = await db.$queryRaw<{ etat: string }[]>`SELECT etat FROM "ReglementMunicipal" WHERE "codeMunicipalite" = ${r.codeMunicipalite}`;
      if (deja[0]?.etat === "CONFIRME") { confirmees++; continue; }
      if (essai) { deja.length ? misesAJour++ : crees++; continue; }
      const n = await db.$executeRaw`
        INSERT INTO "ReglementMunicipal" ("codeMunicipalite", ville, etat, "permisRequis", "dureePermisJours", jours, "heureDebut",
          "heureFin", "lienRole", "lienRoleDirect", "lienReglement", notes, "majLe")
        VALUES (${r.codeMunicipalite}, ${r.ville}, 'A_VERIFIER', ${r.permisRequis}, ${r.dureePermisJours}, ${r.jours}::int[],
          ${r.heureDebut}, ${r.heureFin}, ${r.lienRole}, ${r.lienRoleDirect}, ${r.lienReglement}, ${r.notes}, now())
        ON CONFLICT ("codeMunicipalite") DO UPDATE SET ville = EXCLUDED.ville, "permisRequis" = EXCLUDED."permisRequis",
          "dureePermisJours" = EXCLUDED."dureePermisJours", jours = EXCLUDED.jours, "heureDebut" = EXCLUDED."heureDebut",
          "heureFin" = EXCLUDED."heureFin", "lienRole" = EXCLUDED."lienRole", "lienRoleDirect" = EXCLUDED."lienRoleDirect",
          "lienReglement" = EXCLUDED."lienReglement", notes = EXCLUDED.notes, "majLe" = now()
        WHERE "ReglementMunicipal".etat <> 'CONFIRME'`;
      if (n) deja.length ? misesAJour++ : crees++;
    }
    journal.info(`[semer-reglements] ${essai ? "ESSAI — " : ""}${crees} créées, ${misesAJour} remises aux valeurs de départ (A_VERIFIER), ${confirmees} déjà confirmées laissées telles quelles`);
    return 0;
  } finally {
    await db.$disconnect();
  }
}

lancer("semer-reglements", main);
