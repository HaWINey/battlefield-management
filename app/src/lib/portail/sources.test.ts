/**
 * TESTS DE SOURCES du portail des sous-traitants (bloquants : un échec refuse l'image).
 *
 * Ils lisent le CODE du portail et échouent si :
 *  - un fichier du portail importe un module hors liste blanche (ex. le CRM, l'estimation, la compta) ;
 *  - le chemin de LECTURE (vues) peut atteindre, même indirectement, la connexion d'écriture du CRM ;
 *  - une lecture vise autre chose qu'une vue « portail.* » ;
 *  - un mot interdit apparaît dans le code (budget, marge, tarifs, soumission, facture…) ou un « include: » Prisma ;
 *  - le module d'écriture touche un modèle hors liste ;
 *  - une vue SQL expose une colonne interdite ou une table financière.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "../..");

function fichiers(dossier: string): string[] {
  const abs = path.join(SRC, dossier);
  if (!existsSync(abs)) return [];
  return readdirSync(abs).flatMap((n) => {
    const p = path.join(abs, n);
    if (statSync(p).isDirectory()) return fichiers(path.relative(SRC, p));
    return /\.(ts|tsx)$/.test(n) && !/\.test\.ts$/.test(n) ? [path.relative(SRC, p)] : [];
  });
}

/** Fichiers du PORTAIL (ce que voit / exécute un compte sous-traitant). lib/portail/operatrice.ts = côté Exemple, exclu. */
const PORTAIL = [
  ...fichiers("app/(portail)"),
  ...fichiers("app/api/portail"),
  ...fichiers("app/portail-activation"),
  ...fichiers("lib/portail").filter((f) => !f.endsWith("operatrice.ts")),
];

/** Seuls modules qui écrivent (connexion d'écriture du CRM + journal d'audit). */
const ECRIVAINS = new Set(["lib/portail/ecriture.ts", "lib/portail/activation.ts", "lib/portail/trace.ts"]);

const EXTERNES_PERMIS = new Set([
  "react", "next/link", "next/navigation", "next/server", "next/cache", "next/headers",
  "next/dist/client/components/redirect", "next/dist/client/components/not-found",
  "lucide-react", "sonner", "@prisma/client", "sharp", "bcryptjs", "node:crypto", "node:fs/promises", "node:path",
]);
const INTERNES_PERMIS = [
  /^@\/lib\/portail\/(?!operatrice$)[a-z-]+$/,
  /^@\/lib\/fiches\/(plan-svg|variantes|types|finis|unites)$/,
  /^@\/lib\/(exif|storage|file-serve|rate-limit|journal)$/,
  /^@\/lib\/images\/heic$/,
  /^@\/components\/ui\/[a-z-]+$/,
  // Module 13 §7 : thème de l'organisation — modules PURS (aucune base) + composant <style>.
  /^@\/lib\/marque\/(theme|marque|couleurs|polices)$/,
  /^@\/components\/marque\/style-marque$/,
];
/** Permis à UN fichier précis seulement. */
const INTERNES_CIBLES: Record<string, string[]> = {
  "@/auth": ["lib/portail/garde.ts"],
  // + organisation.ts : User.sousTraitantId du compte connecté (organisation du compte, audit M3), lecture seule.
  "@/lib/prisma": [...ECRIVAINS, "lib/portail/organisation.ts"],
  "@/lib/audit": [...ECRIVAINS],
  "@/lib/notify-admin": ["lib/portail/alerte.ts"],
  "@/lib/actions/auth": ["app/(portail)/layout.tsx"], // bouton « Déconnexion »
  "@/lib/organisation/parametres": ["lib/portail/entreprise.ts"], // nom de l'entreprise (lecture seule, vérifié à part)
  // Étape 7, lot 4 : organisation tirée de la ligne (fiche du sous-traitant, jeton), écrivains seulement.
  // Audit M3 : organisation du COMPTE (organisation.ts), journal (trace.ts) dans l'organisation du sous-traitant.
  "@/lib/organisation/ligne": ["lib/portail/ecriture.ts", "lib/portail/activation.ts", "lib/portail/organisation.ts", "lib/portail/trace.ts"],
  // Étape 7 R7 : service d'un fichier dans l'organisation de la ligne (avecOrganisation seulement, aucune lecture du CRM).
  // Audit M3 : avecOrganisation(organisation du compte) à l'entrée du portail (organisation.ts), pour le journal et l'alerte.
  "@/lib/organisation/contexte": ["lib/portail/activation.ts", "app/api/portail/fichiers/[id]/route.ts", "app/api/portail/envois/[id]/route.ts", "lib/portail/organisation.ts", "lib/portail/trace.ts", "lib/portail/alerte.ts"],
  // Module 13 R15/R17 : lien d'activation d'une entreprise suspendue ou fermée → refusé / « temporairement indisponible »
  // (écrivain et page d'activation seulement ; le chemin de LECTURE ne lit que la session, posée par src/auth.ts).
  "@/lib/organisation/statut": ["lib/portail/activation.ts"],
  "@/lib/organisation/jeton-bloque": ["app/portail-activation/[jeton]/page.tsx"],
  "@/components/organisation/page-indisponible": ["app/portail-activation/[jeton]/page.tsx"],
};

const imports = (code: string) => [...code.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]);
const sansCommentaires = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1");
const lire = (f: string) => readFileSync(path.join(SRC, f), "utf8");

function resoudre(depuis: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(path.join(SRC, depuis)), spec);
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (existsSync(c) && statSync(c).isFile()) return path.relative(SRC, c);
  }
  return null;
}

describe("portail — sources", () => {
  it("le portail a bien des fichiers (le test ne tourne pas à vide)", () => {
    expect(PORTAIL.length).toBeGreaterThan(15);
    expect(PORTAIL).toContain("lib/portail/lecture.ts");
    expect(PORTAIL).toContain("app/api/portail/fichiers/[id]/route.ts");
  });

  it("chaque import d'un fichier du portail est en liste blanche", () => {
    const fautes: string[] = [];
    for (const f of PORTAIL) {
      for (const spec of imports(lire(f))) {
        if (spec.startsWith(".")) {
          const cible = resoudre(f, spec);
          if (!cible || !PORTAIL.includes(cible)) fautes.push(`${f} → ${spec} (relatif hors du portail)`);
          continue;
        }
        if (EXTERNES_PERMIS.has(spec)) continue;
        if (INTERNES_PERMIS.some((r) => r.test(spec))) continue;
        if (INTERNES_CIBLES[spec]?.includes(f)) continue;
        fautes.push(`${f} → ${spec}`);
      }
    }
    expect(fautes).toEqual([]);
  });

  it("le chemin de LECTURE ne peut pas atteindre la connexion d'écriture du CRM, même indirectement", () => {
    const departs = ["lib/portail/lecture.ts", "lib/portail/db.ts", "lib/portail/garde.ts", "lib/portail/fiche.ts", "lib/portail/chemins.ts", "lib/portail/conformite.ts"];
    const vus = new Set<string>();
    const pile = [...departs];
    while (pile.length) {
      const f = pile.pop()!;
      if (vus.has(f)) continue;
      vus.add(f);
      for (const spec of imports(lire(f))) {
        if (spec === "@/auth") continue; // garde.ts : session seulement (vérifié à part : authBrut)
        if (spec === "@/lib/organisation/parametres") continue; // entreprise.ts : nom de l'entreprise (vérifié ci-dessous)
        const c = resoudre(f, spec);
        if (c) pile.push(c);
      }
    }
    expect([...vus].filter((f) => f === "lib/prisma.ts" || f === "lib/audit.ts" || f.endsWith("portail/operatrice.ts"))).toEqual([]);
    expect(lire("lib/portail/garde.ts")).toMatch(/import \{ authBrut \} from "@\/auth"/);
    // Seule exception : lib/portail/entreprise.ts n'utilise que getIdentite(), qui ne LIT qu'OrganizationSettings.
    expect(sansCommentaires(lire("lib/portail/entreprise.ts")).replace(/import[^;]+;/g, "")).not.toMatch(/prisma|import\(/);
    const parametres = sansCommentaires(lire("lib/organisation/parametres.ts"));
    // + brandKit.findUnique (module 13 §7 : image de marque, lecture seule).
    expect([...parametres.matchAll(/\bprisma\.(\w+)\.(\w+)/g)].map((m) => `${m[1]}.${m[2]}`)).toEqual(["organizationSettings.findUnique", "brandKit.findUnique"]);
    // ./contexte (T7.11) : getIdentite() sans argument prend l'organisation active (getOrgId, lecture seule).
    expect(imports(parametres).sort()).toEqual(["./contexte", "./identite", "@/lib/prisma"]);
  });

  it("toute lecture vise une vue « portail.* », jamais une table du CRM", () => {
    const code = sansCommentaires(lire("lib/portail/lecture.ts") + lire("lib/portail/db.ts"));
    const cibles = [...code.matchAll(/\b(?:FROM|JOIN)\s+([A-Za-z_."]+)/g)].map((m) => m[1]);
    expect(cibles.length).toBeGreaterThan(20);
    expect(cibles.filter((c) => !c.startsWith("portail."))).toEqual([]);
    // Aucune requête SQL brute non paramétrée hors la seule instruction constante.
    expect(code.match(/\$(query|execute)RawUnsafe\(/g) ?? []).toHaveLength(1);
    expect(code).toContain('$executeRawUnsafe("SET TRANSACTION READ ONLY")');
  });

  it("aucun mot interdit ni « include: » dans le code du portail", () => {
    const INTERDIT = /\b(budget|markup\w*|pricingPolicy|tarifs|heuresPrevues|quantitePrevue|quantiteRealisee|prefere|quote\w*|invoice\w*|bill\w*|payment\w*|expense\w*|estimate\w*|budgetItem\w*|journalLine|passwordHash)\b/i;
    const fautes: string[] = [];
    for (const f of PORTAIL) {
      // activation.ts pose le mot de passe (passwordHash) : seul endroit permis pour ce mot.
      const code = sansCommentaires(lire(f)).replace(f === "lib/portail/activation.ts" ? /passwordHash/g : /$^/, "");
      const m = code.match(INTERDIT);
      if (m) fautes.push(`${f} : « ${m[0]} »`);
      if (/\binclude\s*:/.test(code)) fautes.push(`${f} : include:`);
    }
    expect(fautes).toEqual([]);
  });

  it("le module d'écriture ne touche que les modèles permis", () => {
    const PERMIS = new Set(["declarationAvancement", "document", "folder", "conformiteSousTraitant", "signalementChantier", "signalementMessage", "prixSousTraitant", "sousTraitant"]);
    const modeles = [...sansCommentaires(lire("lib/portail/ecriture.ts")).matchAll(/\b(?:prisma|db)\.(\w+)/g)].map((m) => m[1]);
    expect(modeles.filter((m) => !PERMIS.has(m))).toEqual([]);
    // sousTraitant : lecture du NOM seulement (nom du dossier).
    expect(sansCommentaires(lire("lib/portail/ecriture.ts"))).toMatch(/db\.sousTraitant\.findUniqueOrThrow\(\{ where: \{ id: sousTraitantId \}, select: \{ nom: true, contactNom: true \} \}\)/);
    const act = [...sansCommentaires(lire("lib/portail/activation.ts")).matchAll(/\b(?:prisma|tx|db)\.(\w+)/g)].map((m) => m[1]);
    expect(act.filter((m) => !["jetonActivation", "user", "$transaction"].includes(m))).toEqual([]);
  });

  it("les vues SQL n'exposent aucune colonne ni table interdite, et rien n'est accordé hors du schéma portail", () => {
    const sql = readFileSync(path.join(SRC, "../prisma/portail/portail-base.sql"), "utf8").replace(/--.*$/gm, "");
    const colonnes = /"(budget|heuresPrevues|quantitePrevue|quantiteRealisee|facteursRencontres|tarifs|prefere|notes|total|sousTotal|tps|tvq|montantCouverture|passwordHash|pinHash|cost\w*|cout\w*|markup\w*)"/;
    expect(sql.match(colonnes)?.[0] ?? null).toBeNull();
    expect(sql.match(/public\."(PricingPolicy|Quote\w*|Invoice\w*|Bill\w*|Payment|Expense|Estimate\w*|BudgetItem|JournalLine|JournalEntry|Client|Lead|Account)"/)?.[0] ?? null).toBeNull();
    // La colonne « note » n'est permise que pour la déclaration (d.) et le prix (p.) du sous-traitant lui-même.
    expect([...sql.matchAll(/(\w+)\.note\b/g)].map((m) => m[1]).sort()).toEqual(["d", "p"]);
    const grants = [...sql.matchAll(/GRANT[^;]+;/g)].map((m) => m[0].replace(/\s+/g, " "));
    expect(grants).toEqual([
      "GRANT USAGE ON SCHEMA portail TO crm_portail;",
      "GRANT SELECT ON ALL TABLES IN SCHEMA portail TO crm_portail;",
      "GRANT EXECUTE ON FUNCTION portail.maintenant() TO crm_portail;",
    ]);
    // Chaque vue filtre sur le compte connecté (directement ou via une vue qui le fait).
    const vues = [...sql.matchAll(/CREATE VIEW (portail\.\w+)[\s\S]*?;/g)].map((m) => m[0]);
    expect(vues.length).toBeGreaterThanOrEqual(20);
    for (const v of vues) expect(v, v.slice(0, 60)).toMatch(/current_setting\('portail\.(uid|st)', true\)|FROM portail\.|JOIN portail\.|IN \(SELECT [\w.]+ FROM portail\./);
  });
});

describe("portail — ses photos (vue portail.envoi)", () => {
  const sql = readFileSync(path.join(SRC, "../prisma/portail/portail-base.sql"), "utf8").replace(/--.*$/gm, "");
  const vue = sql.match(/CREATE VIEW portail\.envoi[\s\S]*?;/)?.[0] ?? "";
  it("ne montre QUE les photos envoyées par CE compte, pour CE sous-traitant, sur un projet attitré", () => {
    expect(vue).toContain(`d."uploadedById" = current_setting('portail.uid', true)`);
    expect(vue).toContain(`d."sousTraitantId" = current_setting('portail.st', true)`);
    expect(vue).toContain(`d."projectId" IN (SELECT id FROM portail.projet)`);
    expect(vue).toContain(`d.categorie = 'PHOTO'`);
  });
  it("la route des photos ne lit que cette vue (via monEnvoi)", () => {
    const route = sansCommentaires(lire("app/api/portail/envois/[id]/route.ts"));
    expect(route).toMatch(/const compte = await exigerPortailApi\(\);/);
    expect(route).toMatch(/await monEnvoi\(compte\.id, params\.id\)/);
    expect(route).toMatch(/if \(!photo\) return NextResponse\.json\(\{ error: "Photo introuvable\." \}, \{ status: 404 \}\)/);
    expect(sansCommentaires(lire("lib/portail/lecture.ts"))).toContain("FROM portail.envoi WHERE id = ${documentId}");
  });
});
