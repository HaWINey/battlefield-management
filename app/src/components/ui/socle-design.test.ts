/**
 * Socle de design : garde-fous (plan (notes internes)). Une règle par lot terminé.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "../..");

function fichiers(dir: string, acc: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== "node_modules") fichiers(p, acc); }
    else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) acc.push(p);
  }
  return acc;
}
const SOURCES = fichiers(SRC).map((f) => ({ f: path.relative(SRC, f), code: readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "") }));

/**
 * Balises JSX ouvrantes `<nom …>` d'un code (L11-12) : on suit les accolades et les guillemets pour ne pas couper sur
 * un `>` d'une fonction fléchée dans un attribut (`onError={() => …}`).
 */
function balises(code: string, nom: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${nom}(?![\\w-])`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    let i = m.index + m[0].length;
    let prof = 0;
    let q: string | null = null;
    for (; i < code.length; i++) {
      const c = code[i];
      if (q) { if (c === q && code[i - 1] !== "\\") q = null; continue; }
      if (c === '"' || (prof > 0 && (c === "'" || c === "`"))) { q = c; continue; }
      if (c === "{") prof++;
      else if (c === "}") prof--;
      else if (c === ">" && prof === 0) break;
    }
    out.push(code.slice(m.index, i + 1));
  }
  return out;
}

describe("socle de design", () => {
  it("lot 1 : aucune boîte confirm() du navigateur, seulement confirmer() de components/ui/confirmation", () => {
    const fautifs = SOURCES.filter(({ f, code }) => !f.startsWith("components/ui/confirmation") && /(?<![\w.])(window\.)?confirm\(/.test(code)).map(({ f }) => f);
    expect(fautifs).toEqual([]);
  });
  it("lot 3 : aucun texte de 9 à 11 px hors des pages publiques (text-xs, ou text-2xs dans une pastille)", () => {
    const PUBLIC = /^app\/(suivi|\(portail\)|soumission|rdv|partenaire|sous-traitant|infolettre|partage|\(auth\)|rencontre|v|fournisseur|portail-activation|invitation|apercu|conditions|confidentialite|export|oauth)\/|^components\/client-projet\/(avenants-client|vue-suivi)\.tsx$/;
    const fautifs = SOURCES.filter(({ f, code }) => !PUBLIC.test(f) && /text-\[(9|10|11)(\.5)?px\]/.test(code)).map(({ f }) => f);
    expect(fautifs).toEqual([]);
  });
  it("lot 4 : couleurs d'état en jetons (success / warning / info / destructive), sauf palettes de catégories et fonds toujours sombres", () => {
    const PUBLIC = /^app\/(suivi|\(portail\)|soumission|rdv|partenaire|sous-traitant|infolettre|partage|\(auth\)|rencontre|v|fournisseur|portail-activation|invitation|apercu|conditions|confidentialite|export|oauth)\//;
    // Palettes de catégories (plusieurs teintes d'une même famille, déjà claires ET sombres) et surfaces toujours sombres.
    const PERMIS = new Set([
      "app/(app)/sous-traitants/soustraitants-table.tsx",
      "app/(app)/leads/[id]/lead-quick-actions.tsx", "components/reglages-rapides.tsx", "app/(app)/estimations/historique/revision/page.tsx",
      "app/(app)/estimations/historique/revision/editeur.tsx", "app/(app)/estimations/[id]/editeur.tsx",
      "app/(app)/terminal/terminal-client.tsx", "app/(app)/dashboard/page.tsx", "app/(app)/documents/visionneuse.tsx", "components/pap/motivation/mode-tv.tsx",
      "components/gantt/calendar-view.tsx", "components/gantt/gantt-chart.tsx", "components/gantt/schedule-board.tsx", "components/projets-liste/vue-frise.tsx",
      "components/client-projet/avenants-client.tsx", "components/client-projet/vue-suivi.tsx",
    ]);
    const fautifs = SOURCES.filter(({ f, code }) => f.endsWith(".tsx") && !PUBLIC.test(f) && !PERMIS.has(f)
      && /(?<![\w-])(bg|text|border|ring|divide)-(green|emerald|red|amber|yellow|orange|blue|sky)-\d/.test(code)).map(({ f }) => f);
    expect(fautifs).toEqual([]);
  });
  it("lot 5 : pas de nouveau <table> fait à la main (TableauDonnees) ; restent les tableaux de saisie, rapports et grilles", () => {
    const PUBLIC = /^app\/(suivi|\(portail\)|soumission|rdv|partenaire|sous-traitant|infolettre|partage|\(auth\)|rencontre|v|fournisseur|portail-activation|invitation|apercu|conditions|confidentialite|export|oauth)\//;
    const PERMIS = new Set([
      "app/(app)/admin/(console)/comptes/page.tsx",
      "app/(app)/admin/(console)/conformite/[org]/page.tsx",
      "app/(app)/campagnes/html-mail-editor.tsx",
      "app/(app)/fournisseurs/fabricants/editeur.tsx", // saisie : plages modifiables ligne par ligne (catalogue du fabricant)
      "app/(app)/projets/[id]/bons/[bonId]/page.tsx", // document : bon de commande imprimable (lignes, quantités)
      "app/(app)/sante-securite/page.tsx", // rapport : registre SST en tableau imprimable (numéro, date, type, travailleur, suivi)
      "app/(app)/comptabilite/rapports/consolide/page.tsx",
      "app/(app)/comptabilite/rapports/tableau-rapport.tsx",
      "app/(app)/comptabilite/rapports/taxes/page.tsx",
      "app/(app)/documents/edition/[id]/editeur.tsx",
      "app/(app)/documents/navigateur.tsx",
      "app/(app)/estimations/bibliotheque/page.tsx",
      "app/(app)/estimations/[id]/editeur.tsx",
      "app/(app)/estimations/[id]/sous-traitants/panneau.tsx",
      "app/(app)/marketing-analyse/campagnes/[plateforme]/[id]/page.tsx",
      "components/configurateur/apres-vente-projet-client.tsx", // fiche « installé » : saisie par poste
      "components/demarrage-projet/equipement.tsx",
      "components/demarrage-projet/liste-achat.tsx",
      "components/demarrage-projet/onglet-demarrage.tsx",
      "components/mini-markdown.tsx",
      "components/pap/gestion/poste-stats.tsx",
      "components/prevu-reel.tsx",
      "components/sante-projets/bilan-projet.tsx",
      "components/sante-projets/charge-equipe.tsx",
      "components/ui/tableau-donnees.tsx",
      "components/ui/table.tsx",
    ]);
    const fautifs = SOURCES.filter(({ f, code }) => f.endsWith(".tsx") && !PUBLIC.test(f) && !PERMIS.has(f) && /<table\b/.test(code)).map(({ f }) => f);
    expect(fautifs).toEqual([]);
  });
  it("L3-09 : aucune boîte prompt() ni alert() du navigateur, seulement demander() / montrerACopier() / toast", () => {
    const fautifs = SOURCES.filter(({ f, code }) => !f.startsWith("components/ui/confirmation") && /(?<![\w.])(window\.)?(prompt|alert)\(/.test(code)).map(({ f }) => f);
    expect(fautifs).toEqual([]);
  });
  it("L11-15 : dates des pages serveur du CRM en heure de Québec (le serveur est en UTC)", () => {
    // Composants serveur seulement (sans « use client ») : toLocaleDateString / toLocaleTimeString, ou toLocaleString avec
    // des options de date, sans timeZone. Un toLocaleString sans option de date est un NOMBRE (permis).
    const appels = (code: string) => [...code.matchAll(/\.toLocale(Date|Time)?String\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)];
    const fautifs = SOURCES.filter(({ f, code }) => f.startsWith("app/(app)/") && f.endsWith(".tsx") && !/^\s*["']use client["']/.test(code)
      && appels(code).some((m) => !/timeZone/.test(m[2]) && (m[1] === "Date" || m[1] === "Time" || /dateStyle|timeStyle|hour|weekday|month/.test(m[2]))))
      .map(({ f }) => f);
    expect(fautifs).toEqual([]);
  });
  it("L11-15 : montants en dollars canadiens par formatCAD, pas de toFixed(2)} $ dans l'interface", () => {
    const fautifs = SOURCES.filter(({ f, code }) => f.endsWith(".tsx") && /toFixed\(2\)\}\s*\$(?!\s*US)/.test(code)).map(({ f }) => f);
    expect(fautifs).toEqual([]);
  });
  it("L11-15 : pas de NOUVELLES couleurs rose / violet / purple codées en dur (jetons de marque) ; fichiers existants à migrer", () => {
    const PUBLIC = /^app\/(suivi|\(portail\)|soumission|rdv|partenaire|sous-traitant|infolettre|partage|\(auth\)|rencontre|v|fournisseur|portail-activation|invitation|apercu|conditions|confidentialite|export|oauth)\//;
    // Liste figée au 2026-12-16 : à vider au fil des lots, jamais à allonger (tuile-stat retirée : L11-11).
    const A_MIGRER = new Set([
      "app/(app)/admin/leads/[id]/page.tsx", "app/(app)/admin/leads/leads-table.tsx", "app/(app)/clients/[id]/client-quick-actions.tsx",
      "app/(app)/comptabilite/graphiques.tsx", "app/(app)/comptabilite/page.tsx",
      "app/(app)/comptabilite/rapports/tableau-rapport.tsx", "app/(app)/comptabilite/taxes/page.tsx", "app/(app)/documents/navigateur.tsx",
      "app/(app)/estimations/[id]/editeur.tsx", "app/(app)/estimations/historique/estimateur/valeurs.tsx", "app/(app)/leads/[id]/lead-quick-actions.tsx",
      "app/(app)/leads/leads-board.tsx", "app/(app)/referencement/echanges.tsx",
      "app/(app)/sous-traitants/echanges-prix.tsx", "app/(app)/sous-traitants/soustraitants-table.tsx",
      "app/(app)/terminal/terminal-client.tsx", "app/(app)/ventes/contacts-liste.tsx", "components/reglages-rapides.tsx",
    ]);
    const fautifs = SOURCES.filter(({ f, code }) => f.endsWith(".tsx") && !PUBLIC.test(f) && !A_MIGRER.has(f)
      && /(?<![\w-])(bg|text|border|ring|divide)-(rose|violet|purple)-\d/.test(code)).map(({ f }) => f);
    expect(fautifs).toEqual([]);
  });
  it("L11-12 : toute image <img> a un texte de remplacement (alt, vide permis pour une image décorative)", () => {
    // Aucune exception au 2026-12-18 : ne pas en ajouter.
    const fautifs = SOURCES.filter(({ f }) => f.endsWith(".tsx"))
      .flatMap(({ f, code }) => balises(code, "img").filter((b) => !/\salt(=|\s|\/|>)/.test(b) && !/\{\.\.\./.test(b)).map(() => f));
    expect(fautifs).toEqual([]);
  });
  it("L11-12 : un bouton icône (size=\"icon\") a un nom (aria-label ou title) ; liste figée à vider", () => {
    // Liste figée au 2026-12-18 (12 boutons dans 9 fichiers) : à vider au fil des passes, jamais à allonger.
    const A_NOMMER = new Set([
      "app/(app)/analytique/analyste-panel.tsx", "app/(app)/estimations/[id]/outil-mesure.tsx", "app/(app)/marketing/ia-panel.tsx",
      "components/app-shell.tsx", "components/documents-panel.tsx",
      "components/project-timeline.tsx", "components/reminders-panel.tsx", "components/timeclock/kiosk.tsx",
    ]);
    const fautifs = SOURCES.filter(({ f }) => f.endsWith(".tsx") && !A_NOMMER.has(f))
      .filter(({ code }) => balises(code, "Button").some((b) => /size=\{?["']icon["']/.test(b) && !/aria-label|\stitle=/.test(b)))
      .map(({ f }) => f);
    expect(fautifs).toEqual([]);
  });
});
