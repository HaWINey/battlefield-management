/**
 * Données INVENTÉES communes aux tests d'intégration de l'historique (H5, gabarits, exemples IA) : aucune donnée réelle.
 * Fichier sans « .test » : importé par les *.int.test.ts, jamais lancé seul.
 */
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";

/** Compteurs du catalogue de l'estimateur d'une organisation. */
export async function catalogue(org: string) {
  const d = prismaPourOrg(prisma, org);
  const [politiques, actives, materiaux, prix, taches, assemblages, lignes, provenances] = await Promise.all([
    d.pricingPolicy.count({ where: { organizationId: org } }), d.pricingPolicy.count({ where: { organizationId: org, actif: true } }),
    d.material.count({ where: { organizationId: org } }), d.vendorPrice.count({ where: { organizationId: org } }),
    d.workTask.count({ where: { organizationId: org } }), d.assembly.count({ where: { organizationId: org } }),
    d.assemblyLine.count({ where: { organizationId: org } }), d.provenanceHistorique.count({ where: { organizationId: org } }),
  ]);
  return { politiques, actives, materiaux, prix, taches, assemblages, lignes, provenances };
}

export interface OptionsHistorique {
  /** Libellé distinctif des lignes de pavé (test d'isolation des exemples IA). */
  libellePave?: string;
  /** Texte lu des soumissions (sections Exclusions / Inclusions… pour les gabarits). */
  texte?: (i: number) => string | null;
  /** Facteur appliqué aux prix (une autre entreprise vend plus cher). */
  facteurPrix?: number;
}

/** Historique validé inventé : 5 soumissions de pavage (±3 %), 2 factures de pierre, 1 rapport (3 observations). */
export async function historiqueValide(org: string, uid: string, o: OptionsHistorique = {}) {
  const d = prismaPourOrg(prisma, org);
  const lot = await d.importHistorique.create({ data: { organizationId: org, nom: "Lot de test", statut: "TERMINE", creeParId: uid } });
  let k = 0;
  const doc = async (nom: string, texte: string | null = null, type: "SOUMISSION" | "FACTURE_FOURNISSEUR" | "RAPPORT" = "SOUMISSION") => d.documentHistorique.create({
    data: { organizationId: org, importId: lot.id, nom, taille: 100, sha256: `${org}-${nom}-${++k}`, statut: "VALIDE", typeDetecte: type, texte, revuParId: uid, revuLe: new Date(), creeParId: uid },
  });
  const fp = o.facteurPrix ?? 1;
  const v = [1, 1.02, 0.98, 1.03, 0.97];
  const soumissions: string[] = [];
  for (const [i, f] of v.entries()) {
    const dd = await doc(`S-${i + 1}.pdf`, o.texte?.(i) ?? null);
    soumissions.push(dd.id);
    const lignes = [
      { description: o.libellePave ?? (i % 2 ? "Pose de pavé uni" : "Pavés unis posés"), quantite: 400 + 50 * i, unite: "pi2", uniteBrute: "pi²", prixUnitaire: 14 * f * fp, nature: "INCONNUE" as const, categorie: "PAVAGE", groupe: "Option 1 : entrée de pavé" },
      { description: "Bordure de béton", quantite: 80, unite: "pi_lin", uniteBrute: "pi lin.", prixUnitaire: 10 * f * fp, nature: "INCONNUE" as const, categorie: "PAVAGE", groupe: "Option 1 : entrée de pavé" },
      { description: "Main-d'oeuvre", quantite: 16, unite: "heure", uniteBrute: "h", prixUnitaire: 75 * f * fp, taux: 75 * f * fp, nature: "MAIN_OEUVRE" as const, categorie: "PAVAGE", groupe: "Option 1 : entrée de pavé" },
      { description: "Pierre concassée 0-3/4", quantite: 20, unite: "tonne", uniteBrute: "t", prixUnitaire: 45 * f * fp, nature: "MATERIAU" as const, categorie: "PAVAGE", groupe: "Option 1 : entrée de pavé" },
    ].map((l, ordre) => ({ ...l, ordre, organizationId: org, montant: Math.round(l.quantite * l.prixUnitaire * 100) / 100 }));
    const sousTotal = lignes.reduce((s, l) => s + l.montant, 0);
    await d.pieceHistorique.create({
      data: {
        organizationId: org, documentId: dd.id, typeDocument: "SOUMISSION", source: "MANUEL", statut: "VALIDE", valideParId: uid, valideLe: new Date(),
        date: new Date(`2026-0${i + 2}-10`), typeSoumission: "EXTERIEUR", categorie: "PAVAGE", sousTotal, total: sousTotal * 1.14975, issue: "GAGNEE", ville: "Québec",
        acompte: Math.round(sousTotal * 1.14975 * 0.2 * 100) / 100,
        lignes: { create: lignes },
      },
    });
  }
  const factures: string[] = [];
  for (const [i, date] of ["2026-03-01", "2026-06-01"].entries()) {
    const dd = await doc(`F-${i + 1}.pdf`, null, "FACTURE_FOURNISSEUR");
    factures.push(dd.id);
    await d.pieceHistorique.create({
      data: {
        organizationId: org, documentId: dd.id, typeDocument: "FACTURE_FOURNISSEUR", source: "MANUEL", statut: "VALIDE", date: new Date(date), fournisseur: "Carrière inventée",
        lignes: { create: [{ organizationId: org, ordre: 0, description: "Pierre concassée 0-3/4", quantite: 25, unite: "tonne", prixUnitaire: 30 * fp, montant: 750 * fp, nature: "MATERIAU", categorie: "PAVAGE" }] },
      },
    });
  }
  const rap = await doc("Rapport-1.pdf", null, "RAPPORT");
  for (const [i, [q, h]] of [[300, 12], [280, 11], [320, 12.5]].entries()) {
    await d.observationHistorique.create({ data: { organizationId: org, documentId: rap.id, tache: "Pose de pavé", quantite: q, unite: "pi²", heuresPersonne: h, date: new Date(`2026-0${i + 4}-01`), statut: "VALIDE" } });
  }
  return { lotId: lot.id, soumissions, factures, rapport: rap.id };
}
