import { journal } from "@/lib/journal";
/**
 * Ajustement dynamique des estimations selon la RÉALITÉ de la compagnie :
 *  - facteurTemps : chantiers récents réels (pointage) vs durées prévues (Gantt)
 *    → majore/minore les jours estimés ;
 *  - facteurMarge : santé financière courante (marge du trimestre, trésorerie)
 *    → ajuste le markup autour de la règle de base × MARKUP (1,30).
 */

import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { MARKUP } from "@/lib/soumission-pricing";
import { categoriesTravaux, comparables, estInterieur, facteurTempsDepuis, historiquePrevuReel, reperesPourIa } from "@/lib/prevu-reel";
import { getIdentite } from "@/lib/organisation/parametres";

export interface Ajustements {
  /** Multiplie les JOURS estimés (borné 0,85–1,35). */
  facteurTemps: number;
  /** Markup effectif appliqué au coût (borné 1,15–1,45). */
  markup: number;
  explications: string[];
  /** Consigne pour l'IA : chantiers réels comparables (prévu vs réel). Vide s'il n'y en a pas. */
  reperes: string;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * `base` : majoration de base de l'organisation (Exemple : MARKUP, 1,30 ; autre organisation : sa politique de prix).
 * Les ajustements et les bornes (base ± 0,15 ; Exemple : 1,15–1,45, inchangé) se font autour d'elle.
 */
export async function getAjustements(description?: string, base: number = MARKUP): Promise<Ajustements> {
  const explications: string[] = [];
  const j90 = new Date(Date.now() - 90 * 86400000);

  // ── 0) Apprentissage : soumission IA vs réel des chantiers terminés (lib/prevu-reel.ts) ──
  // Chantiers COMPARABLES (même type de travaux) → repères donnés à l'IA, qui calibre elle-même
  // ses quantités (aucun facteur global en plus : pas de double correction).
  // Sinon, ≥ 2 chantiers mesurés → facteur de temps global (médiane réel ÷ prévu).
  let reperes = "";
  let facteurAppris: number | null = null;
  try {
    const hist = await historiquePrevuReel();
    const proches = description ? comparables(description, hist) : [];
    if (proches.length) {
      const id = await getIdentite();
      reperes = reperesPourIa(proches, id.marque.operatrice ? undefined : id.nom);
      explications.push(
        `Calibré sur ${proches.length} chantier${proches.length > 1 ? "s" : ""} réel${proches.length > 1 ? "s" : ""} comparable${proches.length > 1 ? "s" : ""} (prévu vs réel) : ${proches.map((c) => `${c.nom}${c.ratioHeures ? ` (heures ${c.ratioHeures >= 1 ? "+" : ""}${Math.round((c.ratioHeures - 1) * 100)} %)` : ""}`).join(", ")}.`,
      );
      facteurAppris = 1;
    } else {
      // Facteur global : seulement des chantiers de la même famille (intérieur / extérieur).
      const cats = description ? categoriesTravaux(description) : [];
      const famille = cats.length ? hist.filter((c) => c.categories.length && estInterieur(c.categories) === estInterieur(cats)) : hist;
      const { facteur, n } = facteurTempsDepuis(famille);
      if (n >= 2) {
        facteurAppris = facteur;
        if (facteur > 1.05) explications.push(`Chantiers ${cats.length ? (estInterieur(cats) ? "intérieurs " : "extérieurs ") : ""}mesurés ${Math.round((facteur - 1) * 100)} % plus longs que leur soumission (${n} projets) → jours estimés majorés.`);
        else if (facteur < 0.95) explications.push(`Chantiers mesurés plus rapides que leur soumission (${n} projets) → jours estimés réduits de ${Math.round((1 - facteur) * 100)} %.`);
      }
    }
  } catch (e) {
    journal.error("[soumission-ajustement] prévu vs réel :", (e as Error).message);
  }

  // ── 1) Temps réel vs Gantt (repli si aucun chantier mesuré contre sa soumission) ──
  // Prévu = Σ durées Gantt (jours ouvrés) × 3 employés × 8 h ; Réel = heures pointées.
  let facteurTemps = 1;
  const projets = await prismaPourOrg(prisma, await getOrgId()).project.findMany({
    where: { status: "TERMINE", updatedAt: { gte: j90 }, scheduleTasks: { some: {} } },
    select: {
      name: true,
      scheduleTasks: { select: { dateDebut: true, dateFin: true } },
      timeClockEntries: { select: { heuresTravaillees: true }, where: { heuresTravaillees: { not: null } } },
    },
    take: 20,
  });
  const ratios: number[] = [];
  for (const p of projets) {
    const joursPrevus = p.scheduleTasks.reduce((s, t) => {
      const j = Math.max(0.5, (t.dateFin.getTime() - t.dateDebut.getTime()) / 86400000 + 1);
      return s + Math.min(j, 30);
    }, 0);
    const heuresReelles = p.timeClockEntries.reduce((s, e) => s + Number(e.heuresTravaillees ?? 0), 0);
    if (joursPrevus > 0 && heuresReelles > 8) {
      const heuresPrevues = joursPrevus * 3 * 8;
      ratios.push(heuresReelles / heuresPrevues);
    }
  }
  if (facteurAppris != null) {
    facteurTemps = facteurAppris;
  } else if (ratios.length >= 2) {
    const sorted = [...ratios].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    facteurTemps = Math.min(1.35, Math.max(0.85, r2(median)));
    if (facteurTemps > 1.05) {
      explications.push(
        `Chantiers récents ${Math.round((facteurTemps - 1) * 100)} % plus longs que prévu (${ratios.length} projets) → jours estimés majorés.`,
      );
    } else if (facteurTemps < 0.95) {
      explications.push(
        `Chantiers récents plus rapides que prévu (${ratios.length} projets) → jours estimés réduits de ${Math.round((1 - facteurTemps) * 100)} %.`,
      );
    }
  }

  // ── 2) Santé financière courante → markup ──────────────────────────────────
  let markup = base;
  // Marge brute des 90 derniers jours (produits vs charges, grand livre)
  const lignes = await prismaPourOrg(prisma, await getOrgId()).journalLine.findMany({
    where: { journalEntry: { statut: "COMPTABILISE", date: { gte: j90 } } },
    select: { debit: true, credit: true, account: { select: { type: true, sousType: true } } },
  });
  let produits = 0;
  let charges = 0;
  let treso = 0;
  for (const l of lignes) {
    const net = Number(l.debit) - Number(l.credit);
    if (l.account.type === "PRODUITS") produits += -net;
    else if (l.account.type === "CHARGES") charges += net;
    if (l.account.sousType === "Trésorerie") treso += net;
  }
  if (produits > 1000) {
    const margePct = (produits - charges) / produits;
    if (margePct < 0.15) {
      markup += 0.05;
      explications.push(
        `Marge des 90 derniers jours à ${Math.round(margePct * 100)} % (cible ≥ 20 %) → prix +${Math.round(((markup - base) / base) * 100)} % pour couvrir les dépenses courantes.`,
      );
    } else if (margePct < 0.2) {
      markup += 0.03;
      explications.push(
        `Marge des 90 derniers jours à ${Math.round(margePct * 100)} % (un peu sous la cible) → léger ajustement du prix (+2-3 %).`,
      );
    }
  }
  if (treso < 0) {
    markup += 0.03;
    explications.push("Trésorerie nette négative sur la période → prix ajusté à la hausse (+3 %).");
  }
  markup = Math.min(r2(base + 0.15), Math.max(r2(base - 0.15), r2(markup)));

  if (!explications.length) {
    explications.push(base === MARKUP ? "Finances et durées de chantier dans les cibles → règle standard coût × 1,25." : `Finances et durées de chantier dans les cibles → règle standard coût × ${String(base).replace(".", ",")}.`);
  }

  return { facteurTemps, markup, explications, reperes };
}
