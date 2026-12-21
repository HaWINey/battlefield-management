import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { getOrgId } from "@/lib/organisation/contexte";
import { utilisateurDepot } from "@/lib/historique/api";
import { donneesExport } from "@/lib/historique/revision-donnees";
import { ENTETE_CSV_LIGNES, ENTETE_CSV_OBSERVATIONS, ENTETE_CSV_PIECES, csvNombre, jourDe, LIBELLE_ISSUE, LIBELLE_NATURE } from "@/lib/historique/revision";
import { ecrireCsv } from "@/lib/fichiers/csv";
import { TYPE_DOC } from "@/app/(app)/estimations/historique/libelles";

export const dynamic = "force-dynamic";

/**
 * Export CSV (Excel français : « ; » + BOM) des données VALIDÉES de l'historique : l'entreprise reprend ses données.
 * `?quoi=lignes` (défaut), `pieces` (en-têtes) ou `observations` (rapports). Permis en lecture seule (GET).
 */
export async function GET(req: Request) {
  if (!(await auth())?.user) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("import_historique", req);
  if (refus) return refus;
  const user = await utilisateurDepot();
  if (!user) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const quoi = new URL(req.url).searchParams.get("quoi") ?? "lignes";
  if (!["lignes", "pieces", "observations"].includes(quoi)) return NextResponse.json({ ok: false, error: "Export inconnu." }, { status: 400 });
  const { pieces, observations, qui } = await donneesExport(await getOrgId());
  const n = (d: unknown) => csvNombre(d === null || d === undefined ? null : Number(d));
  const valide = (x: { valideParId: string | null; valideLe: Date | null }) => [x.valideParId ? qui.get(x.valideParId) ?? "" : "", x.valideLe ? x.valideLe.toISOString().slice(0, 16).replace("T", " ") : ""];
  let grille: string[][];
  if (quoi === "observations") {
    grille = [ENTETE_CSV_OBSERVATIONS, ...observations.map((o) => [
      o.document?.nom ?? "", o.document?.chemin ?? "", o.document?.import.nom ?? "", jourDe(o.date) ?? "", o.tache, n(o.quantite), o.unite ?? "", n(o.heuresPersonne),
      Array.isArray(o.conditions) ? o.conditions.join(", ") : "", ...valide(o),
    ])];
  } else {
    const entete = (p: (typeof pieces)[number]) => [p.document.nom, p.document.chemin ?? "", p.document.import.nom, TYPE_DOC[p.typeDocument], jourDe(p.date) ?? "", p.numero ?? "", p.ville ?? "", p.region ?? ""];
    grille = quoi === "pieces"
      ? [ENTETE_CSV_PIECES, ...pieces.map((p) => [
        ...entete(p), p.typeSoumission ?? "", p.categorie ?? "", LIBELLE_ISSUE[p.issue], p.fournisseur ?? "", n(p.sousTotal), n(p.tps), n(p.tvq), n(p.total), n(p.acompte),
        String(p.lignes.length), p.document.versionDeId ? "oui" : "non", ...valide(p),
      ])]
      : [ENTETE_CSV_LIGNES, ...pieces.flatMap((p) => p.lignes.map((l) => [
        ...entete(p), LIBELLE_ISSUE[p.issue], p.fournisseur ?? "", l.groupe ?? p.groupe ?? "", l.description, n(l.quantite), l.uniteBrute ?? "", l.unite ?? "",
        n(l.prixUnitaire), n(l.montant), LIBELLE_NATURE[l.nature], l.categorie ?? "", n(l.heures), n(l.taux), l.sku ?? "", p.document.versionDeId ? "oui" : "non", ...valide(p),
      ]))];
  }
  const nom = `historique-${quoi}-valides-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(ecrireCsv(grille), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nom}"`, "Cache-Control": "private, no-store" },
  });
}
