/**
 * Prix manquants de l'estimateur V2 : recherche sur le web (partie PURE, testée).
 *
 * Les éléments sans prix (matériau sans prix, sous-traitance sans prix validé, équipement sans tarif) sont envoyés à
 * Claude Code sur le poste local (abonnement de l'admin, outils WebSearch/WebFetch seulement). Claude rend :
 *  - des PRODUITS vus en magasin (lien obligatoire, magasin de la liste permise, domaine du lien vérifié ici) ;
 *  - un TARIF de location vu chez un loueur (équipement, lien obligatoire) ;
 *  - une ESTIMATION (bas / haut / retenu, raison, sources) quand aucun produit exact n'est trouvé.
 * Tout est revérifié ici : un prix sans lien, d'un autre site que le magasin, ou très loin de l'estimation est rejeté.
 * Les prix estimés ne bloquent pas l'envoi (décision de l'admin, 2026-11-12) mais restent marqués « estimé par l'IA ».
 */
import { type IdentiteConsigne } from "@/lib/organisation/voix";
import { z } from "zod";
import type { ResultatEstimation } from "@/lib/estimate/types";

export type TypeElement = "MATERIAU" | "SOUS_TRAITANCE" | "EQUIPEMENT";

export interface ElementManquant {
  /** MAT:<code> | ST:<clé> | EQ:<code> */
  cle: string;
  type: TypeElement;
  ref: string;
  nom: string;
  /** Unité dans laquelle le prix est attendu (unité du matériau, unité de la quantité sous-traitée, jour). */
  unite: string;
  categorie?: string;
  /** Plus grande quantité demandée parmi les options (contexte pour Claude). */
  quantite: number;
}

/** Magasins dont un prix de produit est accepté (le lien doit être sur un de leurs domaines). */
export const MAGASINS: { nom: string; domaines: string[] }[] = [
  { nom: "Canac", domaines: ["canac.ca"] },
  { nom: "BMR", domaines: ["bmr.ca"] },
  { nom: "Home Depot", domaines: ["homedepot.ca"] },
  { nom: "RONA", domaines: ["rona.ca"] },
  { nom: "Réno-Dépôt", domaines: ["renodepot.com"] },
  { nom: "Patrick Morin", domaines: ["patrickmorin.com"] },
  { nom: "Lowe's", domaines: ["lowes.ca"] },
];

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

/** Éléments encore sans prix dans le dernier calcul (dédoublonnés entre options ; un coût entré à la main n'y est pas). */
export function elementsManquants(r: ResultatEstimation | null | undefined): ElementManquant[] {
  if (!r) return [];
  const parCle = new Map<string, ElementManquant>();
  const ajouter = (e: ElementManquant) => {
    const deja = parCle.get(e.cle);
    if (!deja) parCle.set(e.cle, e);
    else deja.quantite = Math.max(deja.quantite, e.quantite);
  };
  for (const o of r.options) {
    for (const m of o.materiaux) {
      if (m.prixUnitaire === null) ajouter({ cle: `MAT:${m.materialId}`, type: "MATERIAU", ref: m.materialId, nom: m.nom, unite: m.unite, categorie: m.categorie, quantite: r4(m.quantiteAchat) });
    }
    for (const s of o.sousTraitance) {
      if (s.prix === null && !s.ajuste) ajouter({ cle: `ST:${s.cle}`, type: "SOUS_TRAITANCE", ref: s.cle, nom: s.cle, unite: s.unite || "unité", quantite: r4(s.quantite) });
    }
    for (const e of o.equipement) {
      if (e.tarifRetenu === "aucun tarif" && !e.ajuste) ajouter({ cle: `EQ:${e.equipmentTypeId}`, type: "EQUIPEMENT", ref: e.equipmentTypeId, nom: e.nom, unite: "jour", quantite: e.jours });
    }
  }
  return [...parCle.values()];
}

export function consignePrixWeb(identite: IdentiteConsigne, elements: ElementManquant[], aujourdhui: string): string {
  const lignes = elements.map((e) => {
    if (e.type === "MATERIAU") return `- cle "${e.cle}" — MATÉRIAU « ${e.nom} »${e.categorie ? ` (catégorie ${e.categorie})` : ""} ; prix voulu PAR ${e.unite} ; quantité du chantier ≈ ${e.quantite} ${e.unite}`;
    if (e.type === "SOUS_TRAITANCE") return `- cle "${e.cle}" — SOUS-TRAITANCE « ${e.nom} » (ce qu'un sous-traitant facture à l'entrepreneur, avant taxes) ; prix voulu PAR ${e.unite} ; quantité ≈ ${e.quantite} ${e.unite}`;
    return `- cle "${e.cle}" — LOCATION D'ÉQUIPEMENT « ${e.nom} » ; tarifs jour / semaine / mois avant taxes ; durée ≈ ${e.quantite} jour(s)`;
  });
  const entrepreneur = identite.marque.operatrice
    ? `un entrepreneur en rénovation et terrassement de la région de Québec (${identite.nom})`
    : `un entrepreneur${identite.ville ? ` de la région de ${identite.ville}` : " du Québec"} (${identite.nom})`;
  return `Tu cherches des PRIX RÉELS sur le web pour ${entrepreneur}. Date : ${aujourdhui}. Utilise WebSearch et WebFetch.

ÉLÉMENTS À CHIFFRER :
${lignes.join("\n")}

MAGASINS PERMIS pour les matériaux (prix en ligne, Québec) : ${MAGASINS.map((m) => `${m.nom} (${m.domaines.join(", ")})`).join(" ; ")}.
Équipement : loueurs de la région (Lou-Tec, Location Simplex, Hewitt Location, Home Depot location…).

RÈGLES :
1. "trouves" (matériaux seulement) : jusqu'à 3 produits dont tu as VU le prix dans une page ou un résultat de recherche. Le "url" doit être la fiche du produit sur le site du magasin. JAMAIS de lien ou de prix inventé. Prix avant taxes, en dollars canadiens, prix régulier ou spécial affiché.
   "unites_par_unite_vente" = combien de ${"«"}unité voulue${"»"} dans UNE unité vendue (ex. feuille de gypse 4×8 et prix voulu par pi² → 32 ; sac de 30 kg et prix voulu par kg → 30 ; même unité → 1). Choisis le produit standard le plus courant qui correspond au nom.
2. "location" (équipement seulement) : tarifs vus chez un loueur, avec le lien de la page ; null si rien de lisible.
3. "estimation" : TOUJOURS remplie quand tu peux justifier un ordre de grandeur (guides de prix au Québec, produits voisins, tarifs vus) : "bas", "haut", "retenu" dans l'unité voulue (équipement : par jour), "raison" en une phrase, "sources" = liens consultés. null seulement si tu n'as vraiment aucune base.
4. Sous-traitance : pas de "trouves" ; donne l'estimation du prix au Québec pour l'unité voulue.
5. Une seule recherche efficace par élément ; ne t'éternise pas.

Réponds UNIQUEMENT avec ce JSON (aucun texte autour) :
{"elements": [{"cle": "...", "trouves": [{"magasin": "Canac", "produit": "...", "url": "https://...", "prix": 17.59, "unite_vente": "feuille 4×8", "unites_par_unite_vente": 32}], "location": {"loueur": "...", "url": "https://...", "jour": 120, "semaine": 400, "mois": 1100}, "estimation": {"bas": 0.45, "haut": 0.65, "retenu": 0.55, "raison": "...", "sources": ["https://..."]}}]}`;
}

/** JSON de la réponse (texte autour et blocs ``` tolérés). Module importé par l'écran : pas de lib/llm ici. */
function extraireJson(texte: string): unknown {
  const t = texte.replace(/```(?:json)?/g, "").trim();
  try { return JSON.parse(t); } catch { /* texte autour */ }
  const debut = t.indexOf("{");
  const fin = t.lastIndexOf("}");
  if (debut < 0 || fin <= debut) return null;
  try { return JSON.parse(t.slice(debut, fin + 1)); } catch { return null; }
}

const nombre = z.preprocess((v) => (typeof v === "string" ? Number(v.replace(",", ".").replace(/[^\d.]/g, "")) : v), z.number().finite());
const nombreOuNul = z.preprocess((v) => (v === "" || v === undefined ? null : v), nombre.nullable()).optional();
const ReponseSchema = z.object({
  elements: z.array(z.object({
    cle: z.string(),
    trouves: z.array(z.object({
      magasin: z.string().default(""),
      produit: z.string().default(""),
      url: z.string().default(""),
      prix: nombre,
      unite_vente: z.string().nullish(),
      unites_par_unite_vente: nombre,
    }).passthrough().catch(null as never)).nullish(),
    location: z.object({ loueur: z.string().nullish(), url: z.string().default(""), jour: nombreOuNul, semaine: nombreOuNul, mois: nombreOuNul }).nullish().catch(null),
    estimation: z.object({ bas: nombre, haut: nombre, retenu: nombre, raison: z.string().default(""), sources: z.array(z.string()).default([]) }).nullish().catch(null),
  })),
});

export interface ProduitTrouve { magasin: string; produit: string; url: string; prixVente: number; uniteVente: string | null; facteur: number; prixParUnite: number }
export interface TarifLocation { loueur: string; url: string; jour: number | null; semaine: number | null; mois: number | null }
export interface Estimation { bas: number; haut: number; retenu: number; raison: string; sources: string[] }
export interface ResultatElement { element: ElementManquant; trouves: ProduitTrouve[]; location: TarifLocation | null; estimation: Estimation | null; rejets: string[] }

const lienValide = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x : null; } catch { return null; } };

/** Magasin permis dont le domaine correspond au lien (le nom donné par Claude ne suffit pas). */
export function magasinDuLien(url: string): string | null {
  const u = lienValide(url);
  if (!u) return null;
  const hote = u.hostname.toLowerCase();
  return MAGASINS.find((m) => m.domaines.some((d) => hote === d || hote.endsWith(`.${d}`)))?.nom ?? null;
}

/**
 * Lit et REVÉRIFIE la réponse de Claude. Éléments inconnus ignorés ; produit rejeté si lien absent ou hors des
 * magasins permis, prix ou conversion invalide, ou prix par unité à plus de ×4 de l'estimation (erreur d'unité probable).
 */
export function lireReponsePrixWeb(texte: string, elements: ElementManquant[]): { ok: true; resultats: ResultatElement[] } | { ok: false; erreur: string } {
  const brut = extraireJson(texte);
  const p = ReponseSchema.safeParse(brut);
  if (!p.success) return { ok: false, erreur: `réponse illisible : ${p.error.issues[0]?.path.join(".")} ${p.error.issues[0]?.message}` };
  const parCle = new Map(elements.map((e) => [e.cle, e]));
  const resultats: ResultatElement[] = [];
  for (const x of p.data.elements) {
    const element = parCle.get(x.cle);
    if (!element) continue;
    const rejets: string[] = [];
    let estimation: Estimation | null = null;
    if (x.estimation) {
      const { bas, haut, retenu } = x.estimation;
      if (retenu > 0 && retenu < 1e6 && bas > 0 && haut >= bas && retenu >= bas * 0.999 && retenu <= haut * 1.001) {
        estimation = { bas: r4(bas), haut: r4(haut), retenu: r4(retenu), raison: x.estimation.raison.trim().slice(0, 300), sources: x.estimation.sources.filter((s) => !!lienValide(s)).slice(0, 5) };
      } else rejets.push("estimation incohérente (bas / retenu / haut)");
    }
    const trouves: ProduitTrouve[] = [];
    if (element.type === "MATERIAU") {
      for (const t of x.trouves ?? []) {
        if (!t) continue;
        const magasin = magasinDuLien(t.url);
        if (!magasin) { rejets.push(`${t.magasin || "?"} : lien absent ou hors des magasins permis`); continue; }
        if (!(t.prix > 0 && t.prix < 1e6) || !(t.unites_par_unite_vente > 0 && t.unites_par_unite_vente < 1e6)) { rejets.push(`${magasin} : prix ou conversion invalide`); continue; }
        const prixParUnite = r4(t.prix / t.unites_par_unite_vente);
        if (estimation && (prixParUnite > estimation.retenu * 4 || prixParUnite < estimation.retenu / 4)) { rejets.push(`${magasin} : ${prixParUnite} $/${element.unite} trop loin de l'estimation (${estimation.retenu}) — erreur d'unité probable`); continue; }
        if (trouves.some((y) => y.url === t.url)) continue;
        trouves.push({ magasin, produit: t.produit.trim().slice(0, 200) || element.nom, url: t.url, prixVente: r2(t.prix), uniteVente: t.unite_vente?.trim().slice(0, 60) || null, facteur: r4(t.unites_par_unite_vente), prixParUnite });
        if (trouves.length >= 3) break;
      }
    }
    let location: TarifLocation | null = null;
    if (element.type === "EQUIPEMENT" && x.location && lienValide(x.location.url)) {
      const v = (n: number | null | undefined) => (n != null && n > 0 && n < 1e6 ? r2(n) : null);
      const l = { loueur: (x.location.loueur ?? "").trim().slice(0, 100) || "loueur", url: x.location.url, jour: v(x.location.jour), semaine: v(x.location.semaine), mois: v(x.location.mois) };
      if (l.jour !== null || l.semaine !== null || l.mois !== null) location = l;
    }
    resultats.push({ element, trouves, location, estimation, rejets });
  }
  return { ok: true, resultats };
}

export const formatPrix = (x: number) => `${x.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $`;
