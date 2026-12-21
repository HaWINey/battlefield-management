/**
 * IA ENCADRÉE de l'estimateur V2 (plan 12 §7, R30–R33). L'IA comprend la demande et propose des LIGNES
 * {assemblyCode, mesures} parmi les assemblages EXISTANTS ; elle ne fournit AUCUN prix, taux, durée ni quantité
 * de matériau (le moteur calcule tout). Réponse validée en code (schéma strict) ; une clé de prix → rejet.
 */
import type { Identite } from "@/lib/organisation/identite";
import { z } from "zod";
import type { Parametre } from "./types";

export interface AssemblageIa { code: string; nom: string; typeSoumission: string; unite: string; parametres: Parametre[] }

/** Clés interdites n'importe où dans la réponse (R31). */
const CLES_INTERDITES = /^(prix|price|cout|coût|cost|montant|tarif|taux|rate|heures?|hours?|jours?|days?|duree|durée|total|ht|ttc|tps|tvq|quantiteMateriau)$/i;

function cleInterdite(v: unknown, chemin = ""): string | null {
  if (Array.isArray(v)) { for (const [i, x] of v.entries()) { const r = cleInterdite(x, `${chemin}[${i}]`); if (r) return r; } return null; }
  if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (CLES_INTERDITES.test(k)) return `${chemin}.${k}`;
      const r = cleInterdite(x, `${chemin}.${k}`);
      if (r) return r;
    }
  }
  return null;
}

const Mesure = z.union([z.number(), z.string().max(80), z.boolean()]);
const PropositionSchema = z.object({
  typeSoumission: z.enum(["EXTERIEUR", "RENOVATION_INTERIEURE"]),
  options: z.array(z.object({
    titre: z.string().min(1).max(120),
    description: z.string().max(400).nullable().optional(),
    lignes: z.array(z.object({
      assemblyCode: z.string().min(1).max(60),
      mesures: z.record(Mesure).default({}),
      confiance: z.enum(["haute", "moyenne", "basse"]).default("moyenne"),
      justification: z.string().max(300).default(""),
      description: z.string().max(200).nullable().optional(),
    })).max(20),
  })).min(1).max(6),
  facteursProposes: z.record(z.string().max(40)).default({}),
  questionsAPoser: z.array(z.string().max(300)).max(10).default([]),
  hypotheses: z.array(z.string().max(300)).max(10).default([]),
});
export type PropositionIa = z.output<typeof PropositionSchema>;

/**
 * Valide la réponse de l'IA : schéma strict, AUCUNE clé de prix/taux/durée (R31), assemblages connus seulement
 * (sinon « INCONNU » gardé comme ligne à créer par l'estimateur), mesures limitées aux paramètres de l'assemblage.
 */
export function lireProposition(brut: unknown, assemblages: AssemblageIa[]): { ok: true; proposition: PropositionIa; inconnus: string[] } | { ok: false; erreur: string } {
  const interdite = cleInterdite(brut);
  if (interdite) return { ok: false, erreur: `réponse rejetée : l'IA a fourni une valeur interdite (${interdite}) — elle ne donne jamais de prix, taux ni durée` };
  const p = PropositionSchema.safeParse(brut);
  if (!p.success) return { ok: false, erreur: `réponse invalide : ${p.error.issues[0]?.path.join(".")} ${p.error.issues[0]?.message}` };
  const parCode = new Map(assemblages.map((a) => [a.code, a]));
  const inconnus: string[] = [];
  for (const o of p.data.options) {
    o.lignes = o.lignes.filter((l) => {
      const a = parCode.get(l.assemblyCode);
      if (!a) { inconnus.push(`${o.titre} : ${l.description || l.justification || l.assemblyCode}`); return false; }
      const permis = new Set(a.parametres.map((x) => x.cle));
      l.mesures = Object.fromEntries(Object.entries(l.mesures).filter(([k]) => permis.has(k)));
      return true;
    });
  }
  return { ok: true, proposition: p.data, inconnus };
}

export function consigneIa(identite: Pick<Identite, "nom">, assemblages: AssemblageIa[], facteurs: { code: string; choix: string[] }[]): string {
  const decrire = (p: Parametre) => {
    const type = p.type === "nombre" ? `nombre${p.unite ? ` ${p.unite}` : ""}${p.requis ? " (requis)" : ""}` : p.type === "choix" ? p.options.join("|") : p.type;
    return `${p.cle}${p.libelle ? ` « ${p.libelle} »` : ""}:${type}${p.defaut !== undefined ? ` [défaut ${String(p.defaut)}]` : ""}`;
  };
  const liste = assemblages.map((a) => `- ${a.code} — ${a.nom} (${a.typeSoumission}, par ${a.unite}) ; paramètres : ${a.parametres.map(decrire).join(", ")}`).join("\n");
  return `Tu aides ${identite.nom} (Québec) à préparer une estimation. Tu CHOISIS des assemblages (recettes de travaux) dans la liste ci-dessous et tu proposes leurs MESURES à partir de la demande du client. Un moteur de calcul fait tout le reste.

INTERDIT : aucun prix, coût, montant, taux, nombre d'heures ou de jours, quantité de matériau. Une seule de ces valeurs et ta réponse est rejetée.

ASSEMBLAGES PERMIS (code exact obligatoire) :
${liste}

FACTEURS DU CHANTIER (facteursProposes, seulement si la demande le dit) :
${facteurs.map((f) => `- ${f.code} : ${f.choix.join(" | ")}`).join("\n")}

RÈGLES :
1. Une option par projet distinct demandé (ex. « patio » et « nettoyage de l'entrée » = 2 options). Titres courts en français.
2. Mesures : seulement celles que la demande donne ou permet de déduire (« 15 × 12 pi » → surface 180). Une mesure inconnue : ne l'invente pas, laisse-la absente et ajoute une question dans questionsAPoser.
2b. Un paramètre qui a une valeur par défaut (épaisseur de FONDATION, coupes, géotextile, conteneur…) : ne le mets PAS, sauf si le client donne cette valeur exacte. Attention : « epaisseurPo » est l'épaisseur de la fondation de pierre, jamais celle du pavé.
3. Aucun assemblage ne correspond : assemblyCode "INCONNU" avec une description courte.
4. confiance : haute (mesure donnée), moyenne (déduite), basse (supposée). justification : une phrase.
5. hypotheses : ce que tu as supposé (ex. « sol normal, accès par la cour »).

Réponds UNIQUEMENT en JSON :
{"typeSoumission": "EXTERIEUR|RENOVATION_INTERIEURE", "options": [{"titre": "...", "description": "...", "lignes": [{"assemblyCode": "...", "mesures": {"surface": 180}, "confiance": "haute", "justification": "...", "description": null}]}], "facteursProposes": {}, "questionsAPoser": ["..."], "hypotheses": ["..."]}`;
}
