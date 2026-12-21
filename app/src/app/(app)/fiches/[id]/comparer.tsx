"use client";

import { useMemo } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { FicheSaisie } from "@/lib/fiches/types";
import { calculerPlan } from "@/lib/fiches/geometrie";
import { rendrePlanCalculeSvg } from "@/lib/fiches/plan-svg";
import type { UniteAffichage } from "@/lib/fiches/unites";
import { FINIS_DEFAUT } from "@/lib/fiches/finis";
import { finisDe, type VarianteSaisie } from "@/lib/fiches/variantes";
import { CLE_PIECE, colonne, resumeDifferences, type ColonneComparee } from "@/lib/fiches/comparaison";
import { Vue3dCarte } from "./vue-3d-carte";

/**
 * Onglet « Comparer » — LECTURE SEULE STRICTE : aucune action serveur n'est importée ici.
 * Deux colonnes (pièce existante ou variante), le résumé des différences, et une mise en page
 * d'impression (PDF depuis le navigateur) : `data-impression` active les règles @media print
 * de globals.css (menus du CRM masqués, page en paysage).
 */
export function Comparer({
  piece,
  variantes,
  unite,
  gauche,
  droite,
  surChoix,
  entete,
}: {
  piece: FicheSaisie;
  /** Variantes AVEC leurs éléments proposés courants. */
  variantes: VarianteSaisie[];
  unite: UniteAffichage;
  gauche: string;
  droite: string | null;
  /** Change les colonnes affichées (adresse seulement — rien n'est enregistré). */
  surChoix: (gauche: string, droite: string | null) => void;
  entete: { titre: string; client: string | null };
}) {
  const parCle = (cle: string | null): ColonneComparee | null => {
    if (!cle) return null;
    if (cle === CLE_PIECE) return colonne(piece, null);
    const v = variantes.find((x) => x.id === cle);
    return v ? colonne(piece, v) : null;
  };
  // Calculs légers (quelques murs et éléments) : refaits à chaque rendu, sans mémo.
  const g = parCle(gauche) ?? colonne(piece, null);
  const d = parCle(droite);
  const resume = resumeDifferences(piece, g, d, unite);
  const choix = [{ cle: CLE_PIECE, titre: "Pièce — existant" }, ...variantes.map((v) => ({ cle: v.id, titre: v.nom }))];
  const date = new Intl.DateTimeFormat("fr-CA", { dateStyle: "long" }).format(new Date());

  return (
    <div data-impression className="space-y-4">
      {/* En-tête : visible à l'écran ET sur le PDF */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Comparaison — {entete.titre}</h2>
          <p className="text-sm text-muted-foreground">
            {[entete.client && `Client : ${entete.client}`, `Le ${date}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 print:hidden">
          {variantes.length > 0 && (
            <>
              <ChoixColonne libelle="Gauche" valeur={gauche} choix={choix} surChange={(v) => surChoix(v, droite)} />
              <ChoixColonne libelle="Droite" valeur={droite ?? ""} choix={choix} surChange={(v) => surChoix(gauche, v || null)} />
            </>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Imprimer / PDF
          </Button>
        </div>
      </div>

      {variantes.length === 0 && (
        <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground print:hidden">
          Aucune variante à comparer. Dans l&apos;onglet « Pièce — mesures », créez une option avec « + Variante » : vous pourrez ensuite la comparer ici à la pièce existante.
        </p>
      )}

      <div className={cn("grid gap-4", d && "lg:grid-cols-2 print:grid-cols-2")}>
        <Colonne c={g} unite={unite} />
        {d && <Colonne c={d} unite={unite} />}
      </div>

      {d && (
        <Card className="break-inside-avoid">
          <CardHeader><CardTitle className="text-base">Différences</CardTitle></CardHeader>
          <CardContent>
            <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1fr)] text-sm">
              <div className="border-b pb-1 text-xs font-medium text-muted-foreground">Critère</div>
              <div className="border-b pb-1 text-xs font-medium">{g.titre}</div>
              <div className="border-b pb-1 text-xs font-medium">{d.titre}</div>
              {resume.map((l) => (
                <div key={l.critere} className="contents" data-different={l.different ? "oui" : "non"}>
                  <div className={cn("border-b py-1.5 pr-2 text-xs text-muted-foreground", l.different && "font-semibold text-foreground")}>
                    {l.different && <span className="mr-1 text-fuchsia-700 dark:text-fuchsia-400" aria-label="différent">≠</span>}
                    {l.critere}
                  </div>
                  <Valeurs liste={l.gauche} different={l.different} />
                  <Valeurs liste={l.droite} different={l.different} />
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              ≠ : ce critère diffère entre les deux colonnes. Les mesures de la pièce sont communes à toutes les variantes ; les éléments ajoutés sont proposés, pas mesurés.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Valeurs({ liste, different }: { liste: string[]; different: boolean }) {
  return (
    <div className={cn("break-words border-b py-1.5 pr-2 text-xs", different && "bg-fuchsia-500/5")}>
      {liste.length ? (
        <ul className="space-y-0.5">{liste.map((x) => <li key={x}>{x}</li>)}</ul>
      ) : (
        <span className="text-muted-foreground">—</span>
      )}
    </div>
  );
}

function ChoixColonne({ libelle, valeur, choix, surChange }: { libelle: string; valeur: string; choix: { cle: string; titre: string }[]; surChange: (v: string) => void }) {
  return (
    <label className="space-y-1 text-xs text-muted-foreground">
      <span className="block">{libelle}</span>
      <select
        aria-label={`Colonne ${libelle.toLowerCase()}`}
        className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
        value={valeur}
        onChange={(e) => surChange(e.target.value)}
      >
        {libelle === "Droite" && <option value="">— aucune —</option>}
        {choix.map((c) => <option key={c.cle} value={c.cle}>{c.titre}</option>)}
      </select>
    </label>
  );
}

function Colonne({ c, unite }: { c: ColonneComparee; unite: UniteAffichage }) {
  const svg = useMemo(
    () => rendrePlanCalculeSvg(calculerPlan(c.saisie), { unite, mursRetires: c.mursRetires, elementsProposes: c.proposes }),
    [c, unite],
  );
  const finis = c.variante ? finisDe(c.variante) : FINIS_DEFAUT;
  return (
    <div className="min-w-0 space-y-3" data-colonne={c.cle}>
      <Card className="break-inside-avoid">
        <CardHeader className="space-y-1">
          <CardTitle className="text-base">{c.titre}</CardTitle>
          {c.variante?.partirDeZero && <p className="text-xs text-muted-foreground">Partir de zéro : l&apos;aménagement existant est retiré.</p>}
          {c.variante?.notes && <p className="whitespace-pre-line text-xs">{c.variante.notes}</p>}
        </CardHeader>
        <CardContent className="space-y-2">
          {/* SVG produit par notre propre code (textes échappés). */}
          <div className="overflow-hidden rounded-md border bg-white" data-plan-compare dangerouslySetInnerHTML={{ __html: svg }} />
          {c.mursRetires.size > 0 && <p className="text-xs text-destructive">Pointillé rouge : mur retiré.</p>}
          {c.proposes.size > 0 && <p className="text-xs text-fuchsia-700 dark:text-fuchsia-400">Fuchsia : élément proposé — dimensions proposées, pas mesurées.</p>}
        </CardContent>
      </Card>
      {/* 3D à la demande ; pas imprimée (le rendu WebGL ne sort pas fiablement en PDF). */}
      <div className="print:hidden">
        <Vue3dCarte
          key={c.cle}
          fiche={c.saisie}
          unite={unite}
          mursRetires={c.mursRetires}
          elementsProposes={c.proposes}
          finis={finis}
          noteFinis={c.variante ? "Finis de cette variante (lecture seule)." : "Finis par défaut : la pièce existante n'a pas de finis enregistrés."}
        />
      </div>
    </div>
  );
}
