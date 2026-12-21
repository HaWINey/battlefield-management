import Link from "next/link";
import { BadgeCheck, CalendarCheck, DollarSign, Target, Wallet, Megaphone } from "lucide-react";
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { MarquerVu } from "@/components/pastilles";
import { Encadre } from "@/components/ui/encadre";
import type { Stat } from "@/components/poste/tuile-stat";
import { JOURS_DOUZE_MOIS, PERIODES_RENDEMENT, libellePeriode, lirePeriodeRendement, periodeGlissante, type CleePeriode } from "@/lib/rendement/periode";
import { afficherCout, afficherTaux, type LigneSource } from "@/lib/rendement/indicateurs";
import { DEFINITIONS } from "@/lib/rendement/definitions";
import { lireSources, type LectureSources } from "@/lib/rendement/lecture";
import { OngletSources } from "./onglet-sources";
import { OngletSemaine } from "./onglet-semaine";
import { OngletEtapes } from "./onglet-etapes";
import { OngletPublicite } from "./onglet-publicite";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

const ONGLETS = [
  { cle: "sources", libelle: "Sources" },
  { cle: "publicite", libelle: "Publicité" },
  { cle: "etapes", libelle: "Étapes" },
  { cle: "semaine", libelle: "Semaine" },
] as const;
type Onglet = (typeof ONGLETS)[number]["cle"];

const premier = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const lireOnglet = (v: string | undefined): Onglet => ONGLETS.find((o) => o.cle === v)?.cle ?? "sources";
const cleUrl = (p: CleePeriode) => (p === JOURS_DOUZE_MOIS ? "12m" : String(p));
const libelleCourt = (p: CleePeriode) => (p === JOURS_DOUZE_MOIS ? "12 mois" : `${p} j`);
const adresse = (p: CleePeriode, onglet: Onglet) => `/rendement?p=${cleUrl(p)}${onglet === "sources" ? "" : `&onglet=${onglet}`}`;

/** « ▲ 12 % » (montants, nombres) ou « ▲ 3,2 pts » (taux) vs la période précédente ; null si rien à comparer. */
function ecart(a: number | null, b: number | null, points = false): string | null {
  if (a == null || b == null) return null;
  if (points) {
    const d = Math.round((a - b) * 10) / 10;
    return `${d > 0 ? "▲" : d < 0 ? "▼" : "="} ${String(Math.abs(d)).replace(".", ",")} pts vs période préc.`;
  }
  if (b === 0) return null;
  const d = Math.round(((a - b) / Math.abs(b)) * 100);
  return `${d > 0 ? "▲" : d < 0 ? "▼" : "="} ${Math.abs(d)} % vs période préc.`;
}

function tuiles(t: LigneSource, p: LigneSource): Stat[] {
  return [
    {
      label: "Dépense", valeur: t.depense ?? 0, format: "cad", icone: <Megaphone />, aide: DEFINITIONS.depense,
      texte: t.depense == null ? "— (dépense inconnue)" : undefined, detail: ecart(t.depense, p.depense) ?? undefined,
    },
    { label: "Leads valides", valeur: t.leads, format: "nombre", icone: <Target />, aide: DEFINITIONS.leadValide, detail: ecart(t.leads, p.leads) ?? undefined },
    {
      label: "Taux de RDV", valeur: t.tauxRdv ?? 0, format: "pct", icone: <CalendarCheck />, aide: DEFINITIONS.tauxRdv,
      texte: afficherTaux(t.rdv, t.leads), detail: ecart(t.tauxRdv, p.tauxRdv, true) ?? undefined,
    },
    {
      label: "Taux de conclusion", valeur: t.tauxConclusion ?? 0, format: "pct", icone: <BadgeCheck />, aide: DEFINITIONS.tauxConclusion,
      texte: afficherTaux(t.contrats, t.soumissions), detail: ecart(t.tauxConclusion, p.tauxConclusion, true) ?? undefined,
    },
    {
      label: "Coût par contrat", valeur: t.coutParContrat ?? 0, format: "cad", icone: <Wallet />, aide: DEFINITIONS.coutParContrat,
      texte: t.coutParContrat == null ? afficherCout(null) : undefined, detail: ecart(t.coutParContrat, p.coutParContrat) ?? undefined,
    },
    { label: "Valeur signée", valeur: t.valeurSignee, format: "cad", icone: <DollarSign />, aide: DEFINITIONS.valeurSignee, detail: ecart(t.valeurSignee, p.valeurSignee) ?? undefined },
  ];
}

function Lien({ href, actif, children }: { href: string; actif: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={actif ? "page" : undefined}
      className={cn(
        "rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors sm:px-3",
        actif ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

/**
 * L7-02 — Page « Rendement » : de la dépense au contrat signé. En-tête à tuiles (mode cohorte, période choisie vs la
 * précédente), sélecteur de période (?p=7|30|90|12m) et onglets (?onglet=sources|publicite|etapes|semaine) dans
 * l'adresse. Lecture seule, sauf les dépenses saisies à la main (L7-08). Aucun chat IA dans l'interface.
 */
export default async function RendementPage({ searchParams }: { searchParams: SearchParams }) {
  await requireRole("ADMIN", "OFFICE");
  const cle = lirePeriodeRendement(premier(searchParams.p));
  const periode = periodeGlissante(cle);
  const onglet = lireOnglet(premier(searchParams.onglet));

  let lecture: LectureSources | null = null;
  let erreur = false;
  try {
    lecture = await lireSources(await getOrgId(), periode);
  } catch (e) {
    journal.error("[rendement] lecture de l'onglet Sources en échec", e);
    erreur = true;
  }

  return (
    <div>
      <MarquerVu cle="rendement" />
      <PageHeader
        title="Rendement"
        eyebrow="Marketing"
        description={`De la dépense au contrat signé · ${libellePeriode(periode)} (leads créés dans la période, comparés à la période précédente)`}
        stats={lecture ? tuiles(lecture.total, lecture.totalPrecedent) : undefined}
      >
        <nav aria-label="Période" className="flex gap-1 rounded-lg border bg-background p-1" data-periodes>
          {PERIODES_RENDEMENT.map((p) => (
            <Lien key={p} href={adresse(p, onglet)} actif={p === cle}>{libelleCourt(p)}</Lien>
          ))}
        </nav>
      </PageHeader>

      <nav aria-label="Onglets" className="mb-6 flex flex-wrap gap-1 border-b pb-2" data-onglets-rendement>
        {ONGLETS.map((o) => (
          <Lien key={o.cle} href={adresse(cle, o.cle)} actif={o.cle === onglet}>{o.libelle}</Lien>
        ))}
      </nav>

      {erreur && onglet === "sources" && (
        <Encadre ton="destructive" titre="Lecture des chiffres impossible">
          Les chiffres de rendement n&apos;ont pas pu être lus. Réessaie dans un instant ; si ça persiste, préviens l'admin.
        </Encadre>
      )}

      {onglet === "sources" && lecture && <OngletSources lecture={lecture} />}
      {onglet === "publicite" && <OngletPublicite periode={periode} />}
      {onglet === "etapes" && <OngletEtapes periode={periode} />}
      {onglet === "semaine" && <OngletSemaine searchParams={searchParams} />}
    </div>
  );
}
