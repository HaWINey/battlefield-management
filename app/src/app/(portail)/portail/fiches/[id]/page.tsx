import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { dansPortail } from "@/lib/portail/organisation";
import type { ComptePortail } from "@/lib/portail/db";
import { donneesFiche } from "@/lib/portail/lecture";
import { construireFiche, LIBELLE_ETAT } from "@/lib/portail/fiche";
import { tracerPortail } from "@/lib/portail/trace";
import { libellesFichesPubliques } from "@/lib/portail/nom-chantier";
import { trouverFini } from "@/lib/fiches/finis";
import { mmEnTexte } from "@/lib/fiches/unites";
import { dateCourte } from "@/lib/portail/format";
import type { EtatMesure, Mesure } from "@/lib/fiches/types";

export const dynamic = "force-dynamic";

const COULEUR_ETAT: Record<EtatMesure, string> = {
  CONFIRMEE: "text-foreground",
  ESTIMEE: "text-amber-700 dark:text-amber-400",
  NON_MESUREE: "text-muted-foreground",
};

function Cote({ m, unite }: { m: Mesure; unite: "cm" | "po" }) {
  if (m.mm === null) return <span className={COULEUR_ETAT.NON_MESUREE}>non mesurée</span>;
  return (
    <span className={COULEUR_ETAT[m.etat]}>
      {m.etat === "ESTIMEE" ? "~" : ""}{mmEnTexte(m.mm, unite)} <span className="text-xs">({LIBELLE_ETAT[m.etat]})</span>
    </span>
  );
}

/** Fiche de mesures d'un projet attitré : plan de la pièce + chaque variante, état de chaque mesure. */
// Audit M3 : la page tourne dans l'organisation du COMPTE (dansPortail : compte exigé, puis avecOrganisation).
export default async function FichePortail(a0: Parameters<typeof FichePortailOrg>[0]) {
  return dansPortail((compte) => FichePortailOrg(a0, compte));
}

async function FichePortailOrg({ params, searchParams }: { params: { id: string }; searchParams: { unite?: string } }, compte: ComptePortail) {
  const d = await donneesFiche(compte.id, params.id);
  if (!d) notFound();
  const unite = searchParams.unite === "po" ? "po" : "cm";
  const f = construireFiche(d, unite);
  // Type de pièce seulement : le nom de la fiche peut contenir le nom du client (L1-06).
  const [titre] = libellesFichesPubliques([d.fiche]);
  await tracerPortail(d.compte, `fiche de mesures consultée « ${titre} »`, "UPDATE");

  return (
    <div className="space-y-5" data-page-fiche={d.fiche.id}>
      <Link href={`/portail/projets/${d.fiche.projet_id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> {d.projetNom}
      </Link>
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-xl font-bold tracking-tight">{titre}</h1>
        <span className="text-sm text-muted-foreground">{d.fiche.mesure_le ? `mesurée le ${dateCourte(d.fiche.mesure_le)}` : ""}</span>
        <span className="ml-auto text-sm">
          <Link href="?unite=cm" className={unite === "cm" ? "font-semibold" : "text-primary"}>cm</Link>
          {" · "}
          <Link href="?unite=po" className={unite === "po" ? "font-semibold" : "text-primary"}>po</Link>
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        Noir = mesure confirmée · <span className="text-amber-700 dark:text-amber-400">ambre et « ~ » = estimée</span> · gris = non mesurée ·
        fuchsia = élément proposé dans une option. Vérifiez sur place toute cote estimée avant de couper.
      </p>

      {f.vues.map((v) => (
        <section key={v.id} className="rounded-lg border bg-card p-4" data-vue-fiche={v.id}>
          <h2 className="mb-2 font-semibold">{v.titre}</h2>
          {v.finis && (
            <p className="mb-2 text-sm text-muted-foreground">
              Armoires : {v.finis.armoires ? trouverFini("armoires", v.finis.armoires).libelle : "—"} · Comptoir :{" "}
              {v.finis.comptoir ? trouverFini("comptoir", v.finis.comptoir).libelle : "—"} · Plancher :{" "}
              {v.finis.plancher ? trouverFini("plancher", v.finis.plancher).libelle : "—"}
              {v.partirDeZero ? " · aménagement existant retiré" : ""}
            </p>
          )}
          <div className="overflow-x-auto rounded border bg-white p-2 [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: v.svg }} />
        </section>
      ))}

      <section className="rounded-lg border bg-card p-4">
        <h2 className="mb-2 font-semibold">Mesures de la pièce</h2>
        <p className="mb-2 text-sm">Hauteur du plafond : <Cote m={f.piece.hauteurPlafond} unite={unite} /></p>
        <table className="w-full text-sm" data-table-murs>
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Mur</th><th>Longueur</th></tr></thead>
          <tbody>
            {f.piece.murs.map((m, i) => (
              <tr key={m.ref} className="border-t"><td className="py-1">{m.nom || `Mur ${i + 1}`}</td><td><Cote m={m.longueur} unite={unite} /></td></tr>
            ))}
          </tbody>
        </table>
        {f.piece.elements.length > 0 && (
          <table className="mt-4 w-full text-sm" data-table-elements>
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Élément</th><th>Largeur</th><th>Hauteur</th><th>Position</th></tr></thead>
            <tbody>
              {f.piece.elements.map((e) => (
                <tr key={e.ref} className="border-t align-top">
                  <td className="py-1">{e.nom || e.type.toLowerCase().replace(/_/g, " ")}</td>
                  <td><Cote m={e.largeur} unite={unite} /></td>
                  <td><Cote m={e.hauteur} unite={unite} /></td>
                  <td><Cote m={e.position} unite={unite} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
