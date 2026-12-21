import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { can } from "@/lib/securite/permissions";
import { bilan, etatResultats, type LigneRapport } from "./reports";

/**
 * Étape 7 T7.12 (R10) — états financiers CONSOLIDÉS de plusieurs organisations, lecture seule.
 *
 * Méthode (simple, à faire valider par le comptable) : addition ligne à ligne des états de chaque organisation,
 * regroupés par numéro de compte (les plans sont copiés du même modèle), puis ÉLIMINATION MANUELLE des soldes des
 * comptes marqués `intercompagnie` dans chaque organisation (créances/dettes entre les entreprises, ventes/achats
 * entre elles, participation/capital). Si les soldes éliminés ne s'annulent pas (ex. 5 000 $ à recevoir chez A,
 * 4 800 $ à payer chez B), l'écart est montré tel quel : rien n'est inventé ni « forcé ».
 * ⚠️ Une participation dans une SENC n'est pas forcément consolidée ligne à ligne : ce rapport est un outil de
 * travail, pas des états financiers officiels.
 *
 * Accès : seules les organisations où l'utilisateur est membre actif avec le droit « comptabilite.lecture ».
 */

const D = (v: Prisma.Decimal | number | string = 0) => new Prisma.Decimal(v);
const ZERO = D(0);

export interface OrgConsolidable {
  id: string;
  nom: string;
  /** Peut marquer les comptes intercompagnies (droit « comptabilite.ecriture » dans cette organisation). */
  ecriture: boolean;
}

/** Organisations que l'utilisateur peut consolider (membre actif, lecture comptable), dans l'ordre d'adhésion. */
export async function organisationsConsolidables(userId: string): Promise<OrgConsolidable[]> {
  const ms = await prisma.membership.findMany({
    where: { userId, actif: true, user: { active: true } },
    select: { role: true, organization: { select: { id: true, nom: true } } },
    orderBy: { createdAt: "asc" },
  });
  return ms
    .filter((m) => can({ role: m.role }, "lire", "comptabilite.lecture"))
    .map((m) => ({ id: m.organization.id, nom: m.organization.nom, ecriture: can({ role: m.role }, "ecrire", "comptabilite.ecriture") }));
}

/** Garde : ne garde que les organisations permises ; refuse moins de 2 organisations. */
export class ConsolidationRefusee extends Error {}

export async function organisationsPermises(userId: string, demandees: string[]): Promise<OrgConsolidable[]> {
  const permises = await organisationsConsolidables(userId);
  const choisies = demandees.length ? permises.filter((o) => demandees.includes(o.id)) : permises;
  if (demandees.some((id) => !permises.some((o) => o.id === id))) throw new ConsolidationRefusee("Organisation non permise.");
  if (choisies.length < 2) throw new ConsolidationRefusee("Il faut au moins deux organisations.");
  return choisies;
}

export interface LigneConsolidee {
  numero: string;
  nom: string;
  /** Montant par organisation (même ordre que `organisations`), 0 si absent. */
  parOrg: Prisma.Decimal[];
  /** Montant éliminé (négatif du solde des comptes intercompagnies). */
  elimination: Prisma.Decimal;
  consolide: Prisma.Decimal;
  intercompagnie: boolean;
}

export interface Section {
  lignes: LigneConsolidee[];
  totalParOrg: Prisma.Decimal[];
  totalElimination: Prisma.Decimal;
  totalConsolide: Prisma.Decimal;
}

async function comptesIntercompagnies(orgIds: string[]): Promise<Set<string>[]> {
  return Promise.all(
    orgIds.map(async (id) => {
      const comptes = await prismaPourOrg(prisma, id).account.findMany({ where: { intercompagnie: true }, select: { numero: true } });
      return new Set(comptes.map((c) => c.numero));
    }),
  );
}

/** Additionne une section (ex. l'actif) de chaque organisation par numéro de compte et élimine les intercompagnies. */
function combiner(parOrg: LigneRapport[][], inter: Set<string>[]): Section {
  const n = parOrg.length;
  const lignes = new Map<string, LigneConsolidee>();
  parOrg.forEach((ls, i) => {
    for (const l of ls) {
      let c = lignes.get(l.numero);
      if (!c) {
        c = { numero: l.numero, nom: l.nom, parOrg: Array.from({ length: n }, () => ZERO), elimination: ZERO, consolide: ZERO, intercompagnie: false };
        lignes.set(l.numero, c);
      }
      c.parOrg[i] = c.parOrg[i].plus(l.montant);
      if (inter[i].has(l.numero)) {
        c.elimination = c.elimination.minus(l.montant);
        c.intercompagnie = true;
      }
    }
  });
  const triees = [...lignes.values()].sort((a, b) => a.numero.localeCompare(b.numero));
  for (const c of triees) c.consolide = c.parOrg.reduce((s, v) => s.plus(v), ZERO).plus(c.elimination);
  const totalParOrg = Array.from({ length: n }, (_, i) => triees.reduce((s, c) => s.plus(c.parOrg[i]), ZERO));
  const totalElimination = triees.reduce((s, c) => s.plus(c.elimination), ZERO);
  return { lignes: triees, totalParOrg, totalElimination, totalConsolide: totalParOrg.reduce((s, v) => s.plus(v), ZERO).plus(totalElimination) };
}

const somme = (vs: Prisma.Decimal[]) => vs.reduce((s, v) => s.plus(v), ZERO);

/** Bilan consolidé à une date. */
export async function bilanConsolide(orgs: { id: string }[], opts: { dateTo?: Date } = {}) {
  const ids = orgs.map((o) => o.id);
  const [bs, inter] = await Promise.all([Promise.all(ids.map((id) => bilan(prisma, opts, id))), comptesIntercompagnies(ids)]);
  const actif = combiner(bs.map((b) => b.actif), inter);
  const passif = combiner(bs.map((b) => b.passif), inter);
  const capitaux = combiner(bs.map((b) => b.capitaux), inter);
  const resultatParOrg = bs.map((b) => b.resultatNet);
  // Résultat de l'exercice consolidé = celui de l'état des résultats consolidé à la même date (ventes/achats
  // intercompagnies éliminés), sinon le bilan et les résultats consolidés ne concorderaient pas. Limite : un résultat
  // déjà fermé dans les bénéfices non répartis n'est plus éliminable (ses comptes de résultats sont à zéro).
  const resultatNet = (await resultatsConsolides(orgs, { dateTo: opts.dateTo })).resultatNet;
  const resultatElimination = resultatNet.minus(somme(resultatParOrg));
  const totalPassifEtCapitaux = passif.totalConsolide.plus(capitaux.totalConsolide).plus(resultatNet);
  // Écart d'élimination : actif éliminé ≠ passif + capitaux éliminés → les soldes intercompagnies ne concordent pas.
  const ecartElimination = actif.totalElimination.minus(passif.totalElimination.plus(capitaux.totalElimination));
  const ecart = actif.totalConsolide.minus(totalPassifEtCapitaux);
  return {
    actif, passif, capitaux, resultatParOrg, resultatElimination, resultatNet, totalPassifEtCapitaux,
    ecartElimination, ecart, equilibre: ecart.isZero(),
    equilibreParOrg: bs.map((b) => b.equilibre),
  };
}

/** État des résultats consolidé sur une période. */
export async function resultatsConsolides(orgs: { id: string }[], opts: { dateFrom?: Date; dateTo?: Date } = {}) {
  const ids = orgs.map((o) => o.id);
  const [rs, inter] = await Promise.all([Promise.all(ids.map((id) => etatResultats(prisma, opts, id))), comptesIntercompagnies(ids)]);
  const produits = combiner(rs.map((r) => r.produits), inter);
  const charges = combiner(rs.map((r) => r.charges), inter);
  const resultatParOrg = rs.map((r) => r.resultatNet);
  const resultatNet = produits.totalConsolide.minus(charges.totalConsolide);
  // Ventes intercompagnies éliminées ≠ achats intercompagnies éliminés → le résultat consolidé bouge de l'écart.
  const ecartElimination = produits.totalElimination.minus(charges.totalElimination);
  return { produits, charges, resultatParOrg, resultatNet, ecartElimination };
}

/** Comptes d'une organisation pour l'écran de marquage (actifs seulement). */
export async function comptesPourMarquage(organizationId: string) {
  return prismaPourOrg(prisma, organizationId).account.findMany({
    where: { actif: true },
    select: { id: true, numero: true, nom: true, type: true, intercompagnie: true },
    orderBy: { numero: "asc" },
  });
}
