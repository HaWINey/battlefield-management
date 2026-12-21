/**
 * Bon de commande imprimable (lot 6, fiche L6-03) : identité de l'entreprise, numéro BC-, fournisseur, lignes, total HT,
 * licence RBQ en pied. Se télécharge en PDF par le navigateur ; rien n'est envoyé au fournisseur.
 * AUCUNE donnée du client final (ni nom, ni téléphone, ni adresse du chantier — décision D-L6-D en attente ; le nom du
 * projet n'y est pas non plus, il contient souvent le nom du client) : seulement le chargé de projet à joindre.
 * Prix : rôles des finances seulement. Consultation MCP : bons.detail.
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, canEditFinance } from "@/lib/session";
import { can } from "@/lib/securite/permissions";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { lireBon } from "@/lib/achats/bons";
import { LIBELLE_STATUT_BON, LIBELLE_TYPE_BON, type StatutBon } from "@/lib/achats/bons-regles";
import { formatCAD, formatDateQuebec } from "@/lib/utils";
import { fmtQuantite } from "@/components/demarrage-projet/libelles";
import { BoutonImprimer } from "./imprimer";

export default async function BonImprimable({ params }: { params: { id: string; bonId: string } }) {
  const user = await requireUser();
  if (!can(user, "lire", "projets")) notFound();
  const bon = await lireBon(params.bonId);
  if (!bon || bon.projectId !== params.id) notFound();
  await exigerProjetVisible(user, bon.projectId).catch(() => notFound());
  const prix = canEditFinance(user.role);
  const { db } = await prismaOrg();
  const [identite, projet] = await Promise.all([
    getIdentite(),
    db.project.findUnique({ where: { id: bon.projectId }, select: { numero: true, responsable: { select: { name: true } } } }),
  ]);
  const date = bon.emisLe ?? bon.creeLe;

  return (
    <div data-impression className="mx-auto max-w-4xl space-y-6 bg-background p-6 text-sm">
      <div className="flex items-center gap-2 print:hidden">
        <Link href={`/projets/${bon.projectId}?onglet=achats`} className="text-primary hover:underline">← Retour au projet</Link>
        <span className="ml-auto" />
        <BoutonImprimer />
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
        <div>
          <p className="text-lg font-semibold">{identite.nom}</p>
          {identite.raisonSociale && identite.raisonSociale !== identite.nom && <p>{identite.raisonSociale}</p>}
          {identite.adresseRue && <p>{identite.adresseRue}</p>}
          {identite.adresseVille && <p>{identite.adresseVille}</p>}
          {identite.telephone && <p>{identite.telephone}</p>}
          {identite.courriel && <p>{identite.courriel}</p>}
        </div>
        <div className="text-right">
          <p className="text-xl font-bold">BON DE COMMANDE</p>
          <p className="text-lg font-semibold">{bon.numero}</p>
          <p>Date : {formatDateQuebec(date)}</p>
          {bon.statut !== "ENVOYE" && bon.statut !== "RECU" && bon.statut !== "RECU_PARTIEL" && (
            <p className="font-semibold text-destructive">{(LIBELLE_STATUT_BON[bon.statut as StatutBon] ?? bon.statut).toUpperCase()} — non émis</p>
          )}
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="font-semibold">Fournisseur</p>
          <p>{bon.fournisseur}</p>
        </div>
        <div>
          <p className="font-semibold">Chantier</p>
          <p>{projet?.numero ? `Projet ${projet.numero}` : "Référence : " + bon.numero}</p>
          <p>Livraison et questions : {projet?.responsable?.name ?? "le chargé de projet"}{identite.telephone ? `, ${identite.telephone}` : ""}</p>
          <p>Type : {LIBELLE_TYPE_BON[bon.type]}</p>
        </div>
      </section>

      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b text-left">
            <th className="py-2">Description</th>
            <th className="py-2 text-right">Quantité</th>
            {prix && <th className="py-2 text-right">Prix unitaire</th>}
            {prix && <th className="py-2 text-right">Montant</th>}
          </tr>
        </thead>
        <tbody>
          {bon.lignes.map((l) => (
            <tr key={l.id} className="border-b">
              <td className="py-2">{l.description}</td>
              <td className="py-2 text-right">{fmtQuantite(l.quantite)}</td>
              {prix && <td className="py-2 text-right">{formatCAD(l.prixUnitaire)}</td>}
              {prix && <td className="py-2 text-right">{formatCAD(l.montant)}</td>}
            </tr>
          ))}
        </tbody>
        {prix && (
          <tfoot>
            <tr>
              <td className="py-2 font-semibold" colSpan={3}>Total avant taxes</td>
              <td className="py-2 text-right font-semibold">{formatCAD(bon.montant)}</td>
            </tr>
          </tfoot>
        )}
      </table>

      <p>Prière d'indiquer le numéro {bon.numero} sur la facture.</p>

      <footer className="border-t pt-3 text-xs text-muted-foreground">
        {identite.nomEtRaison}{identite.rbq ? ` · ${identite.rbq}` : ""}
      </footer>
    </div>
  );
}
