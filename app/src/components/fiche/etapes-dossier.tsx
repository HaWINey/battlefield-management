import Link from "next/link";
import { Check, Ruler, Palette, Wand2, FileText, Plus } from "lucide-react";
import { etatFonction } from "@/lib/acces/garde";
import { cn } from "@/lib/utils";
import { reglagesOrg } from "@/lib/reglages";
import { cleEnvoi } from "@/lib/materiaux/nouvelles";
import { DonnerNouvelles } from "./donner-nouvelles";
import type { Dossier, NombresDossier } from "@/lib/dossiers/barre";

interface Etape {
  cle: "fiches" | "materiaux" | "rendus" | "soumissions";
  titre: string;
  nombre: number;
  /** Onglet de la fiche qui montre l'étape. */
  onglet: string;
  /** Adresse pour créer un élément de l'étape. */
  creer: string;
  icone: React.ReactNode;
}

/**
 * Parcours du dossier en haut des fiches lead et client : ① Mesures → ② Matériaux → ③ Rendu IA → ④ Soumission.
 * Chaque étape est cochée dès qu'elle a un élément ; un clic ouvre l'onglet, « + » crée.
 * Une étape dont la fonction est refusée à l'entreprise (module 13) n'est pas montrée.
 * Client à plusieurs dossiers (lot 5b) : une barre par projet / demande ; sinon la barre unique d'avant, à l'identique.
 */
export async function EtapesDossier({ base, nombres, creer, dossiers }: {
  /** Chemin de la fiche : /leads/{id} ou /clients/{id}. */
  base: string;
  nombres: NombresDossier;
  creer: { mesures: string; materiaux: string; rendu: string; soumission: string };
  /** Plusieurs dossiers (projets / demandes, lib/dossiers/barre.ts) : une barre par dossier. Absent ou null = barre unique. */
  dossiers?: Dossier[] | null;
}) {
  const [fiches, rendus, estimateur] = await Promise.all([etatFonction("fiches"), etatFonction("ia_visualiseur"), etatFonction("estimateur_v2")]);
  const etapesDe = (n: NombresDossier): (Etape & { visible: boolean })[] => [
    { cle: "fiches", titre: "Mesures", nombre: n.mesures, onglet: "fiches", creer: creer.mesures, icone: <Ruler className="h-4 w-4" />, visible: fiches !== "refuse" },
    { cle: "materiaux", titre: "Matériaux", nombre: n.materiaux, onglet: "materiaux", creer: creer.materiaux, icone: <Palette className="h-4 w-4" />, visible: fiches !== "refuse" },
    { cle: "rendus", titre: "Rendu IA", nombre: n.rendus, onglet: "rendus", creer: creer.rendu, icone: <Wand2 className="h-4 w-4" />, visible: rendus !== "refuse" },
    { cle: "soumissions", titre: "Soumission", nombre: n.soumissions, onglet: "devis", creer: creer.soumission, icone: <FileText className="h-4 w-4" />, visible: estimateur !== "refuse" },
  ];
  const visibles = etapesDe(nombres).filter((e) => e.visible);
  if (!visibles.length) return null;
  // « Donner des nouvelles » (lot 5) : dossier tiré du chemin de la fiche.
  const m = /^\/(leads|clients)\/([^/?#]+)/.exec(base);
  const dossier = m ? (m[1] === "leads" ? { leadId: m[2] } : { clientId: m[2] }) : null;
  const dernierEnvoi = dossier ? await (await reglagesOrg()).lire(cleEnvoi(dossier)) : null;
  if (dossiers?.length) {
    return (
      <div className="mb-4 space-y-3" data-dossiers={dossiers.length}>
        {dossiers.map((d) => (
          <section key={d.cle} data-dossier={d.cle} className="space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-medium">
              {d.projectId ? <Link href={`/projets/${d.projectId}`} className="hover:text-primary hover:underline">{d.titre}</Link> : d.titre}
            </h3>
            <BarreEtapes base={base} etapes={etapesDe(d.nombres).filter((e) => e.visible)} />
          </section>
        ))}
        {dossier && <DonnerNouvelles {...dossier} dernierEnvoi={dernierEnvoi} />}
      </div>
    );
  }
  return (
    <div className="mb-4 space-y-2">
      <BarreEtapes base={base} etapes={visibles} />
      {dossier && <DonnerNouvelles {...dossier} dernierEnvoi={dernierEnvoi} />}
    </div>
  );
}

function BarreEtapes({ base, etapes: visibles }: { base: string; etapes: Etape[] }) {
  return (
    <nav aria-label="Étapes du dossier" data-etapes-dossier className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {visibles.map((e, i) => {
        const fait = e.nombre > 0;
        return (
          <div key={e.cle} data-etape={e.cle} className={cn("flex items-center gap-2 rounded-lg border bg-card p-2", fait && "border-primary/40")}>
            <Link href={`${base}?onglet=${e.onglet}`} className="flex min-w-0 flex-1 items-center gap-2 rounded-md p-1 hover:bg-muted/50">
              <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold", fait ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}>
                {fait ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1 text-sm font-medium">{e.icone} {e.titre}</span>
                <span className="block text-xs text-muted-foreground">{fait ? `${e.nombre} au dossier` : "À faire"}</span>
              </span>
            </Link>
            <Link href={e.creer} title={`Nouveau : ${e.titre}`} aria-label={`Nouveau : ${e.titre}`} className="rounded-md border p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
              <Plus className="h-4 w-4" />
            </Link>
          </div>
        );
      })}
    </nav>
  );
}
