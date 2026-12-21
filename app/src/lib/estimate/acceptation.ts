/**
 * R28 — À l'acceptation d'une soumission issue d'une estimation V2 : plan de projet tiré du calcul. Code PUR (testé).
 * Pour les options SIGNÉES seulement : tâches datées (jours ouvrables, depuis la planification jour par jour) avec
 * dépendances fin→début, budget par catégorie de coût, une liste d'achat par fournisseur, une confirmation par
 * sous-traitant. Plusieurs options signées : enchaînées dans l'ordre.
 */
import type { ResultatEstimation, ResultatOption } from "./types";

/** Numéros d'options signées : « Option 2 — … » ou ligne de forfait « Forfait (options 1, 2) — … ». */
export function optionsSignees(descriptions: string[]): number[] {
  const n = new Set<number>();
  for (const d of descriptions) {
    const o = /^Option (\d+) —/.exec(d);
    if (o) n.add(Number(o[1]));
    const f = /^Forfait \(options ([\d, ]+)\)/.exec(d);
    if (f) for (const x of f[1].split(",")) n.add(Number(x.trim()));
  }
  return [...n].filter((x) => x > 0).sort((a, b) => a - b);
}

/** Jour ouvrable n° k (1 = début) à partir de `debut` (lundi → vendredi). */
export function jourOuvrable(debut: Date, k: number): Date {
  const d = new Date(debut);
  let restant = Math.max(1, k) - 1;
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  while (restant > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) restant--;
  }
  return d;
}

export interface PlanProjet {
  taches: { cle: string; code: string; nom: string; option: number; dateDebut: Date; dateFin: Date; dureeJours: number; predecesseurs: string[]; quantite: number; unite: string; heures: number }[];
  budget: { poste: string; montant: number }[];
  achats: { fournisseur: string; avant: Date; lignes: string[] }[];
  sousTraitants: { nom: string; description: string; pour: Date }[];
  dateFin: Date;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function planDeProjet(r: ResultatEstimation, signees: number[], prerequis: Record<string, string[]>, debut: Date): PlanProjet {
  const options = r.options.filter((o) => signees.includes(o.numero));
  const plan: PlanProjet = { taches: [], budget: [], achats: [], sousTraitants: [], dateFin: debut };
  let decalage = 0; // jours ouvrables déjà occupés par les options précédentes
  const budget = new Map<string, number>();
  const ajouter = (poste: string, m: number) => { if (m > 0) budget.set(poste, r2((budget.get(poste) ?? 0) + m)); };
  const achats = new Map<string, string[]>();
  for (const o of options) {
    const jours = Math.max(1, o.planification.calendrier.length);
    for (const t of o.taches) {
      if (!t.joursIndex.length) continue;
      const premier = Math.min(...t.joursIndex) + decalage;
      const dernier = Math.max(...t.joursIndex) + decalage;
      plan.taches.push({
        cle: `${o.numero}:${t.code}`, code: t.code, quantite: t.quantite, unite: t.unite, heures: t.heuresPersonne, nom: o.numero > 0 && options.length > 1 ? `${t.nom} (option ${o.numero})` : t.nom, option: o.numero,
        dateDebut: jourOuvrable(debut, premier), dateFin: jourOuvrable(debut, dernier), dureeJours: dernier - premier + 1,
        predecesseurs: (prerequis[t.code] ?? []).filter((p) => o.taches.some((x) => x.code === p)).map((p) => `${o.numero}:${p}`),
      });
    }
    const c = o.couts;
    ajouter("Main-d'œuvre", c.mainOeuvre + c.repas);
    ajouter("Matériaux", c.materiaux + c.livraisons + c.forfaits);
    ajouter("Équipement", c.equipement);
    ajouter("Sous-traitance", c.sousTraitance);
    ajouter("Frais de chantier", c.fraisFixes + c.mobilisation + c.trajet);
    ajouter("Contingence", c.contingence);
    for (const m of o.materiaux) {
      if (!m.vendorNom || m.quantiteAchat <= 0) continue;
      achats.set(m.vendorNom, [...(achats.get(m.vendorNom) ?? []), `${m.nom} : ${m.quantiteAchat} ${m.unite}`]);
    }
    for (const s of o.sousTraitance) {
      plan.sousTraitants.push({ nom: s.sousTraitantNom ?? s.cle, description: `${s.cle} : ${s.quantite} ${s.unite}`, pour: jourOuvrable(debut, decalage + 1) });
    }
    decalage += jours;
  }
  plan.budget = [...budget].map(([poste, montant]) => ({ poste, montant }));
  // Commande au plus tard 2 jours ouvrables avant le début (au moins aujourd'hui) — délai fournisseur à raffiner (R13).
  const avant = new Date(debut);
  for (let k = 0; k < 2; ) { avant.setDate(avant.getDate() - 1); if (avant.getDay() !== 0 && avant.getDay() !== 6) k++; }
  plan.achats = [...achats].map(([fournisseur, lignes]) => ({ fournisseur, avant, lignes }));
  plan.dateFin = plan.taches.length ? new Date(Math.max(...plan.taches.map((t) => t.dateFin.getTime()))) : debut;
  return plan;
}

export type { ResultatOption };
