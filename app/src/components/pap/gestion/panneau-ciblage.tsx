"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T5.1b, chantier F) — panneau de ciblage de la carte de gestion : bornes
 * min/max de la valeur totale, du terrain et du bâtiment, superficie du terrain (pi²), année de construction, achat
 * depuis. « Appliquer » recharge les épingles (paramètres de GET /api/pap/portes). Filtres nommés gardés dans le
 * navigateur (essai/échec silencieux si le stockage est bloqué) + préréglages (« Terrassement haut de gamme »).
 */
import { useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ecrireFiltresEnregistres,
  enregistrerDans,
  filtreActif,
  lireFiltresEnregistres,
  nettoyerFiltre,
  prereglages,
  type FiltreCarte,
  type FiltreNomme,
} from "./filtres";

type Brouillon = Partial<Record<keyof FiltreCarte, string>>;

const versBrouillon = (f: FiltreCarte): Brouillon => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, String(v)]));

const CHAMP = "h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 text-base tabular-nums";

function Bornes({ libelle, unite, min, max, b, set }: { libelle: string; unite: string; min: keyof FiltreCarte; max?: keyof FiltreCarte; b: Brouillon; set: (k: keyof FiltreCarte, v: string) => void }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">
        {libelle} <span className="font-normal text-muted-foreground">({unite})</span>
      </legend>
      <div className={cn("grid gap-2", max ? "grid-cols-2" : "grid-cols-1")}>
        <input aria-label={`${libelle} minimum`} placeholder="min." inputMode="numeric" className={CHAMP} value={b[min] ?? ""} onChange={(e) => set(min, e.target.value)} />
        {max && <input aria-label={`${libelle} maximum`} placeholder="max." inputMode="numeric" className={CHAMP} value={b[max] ?? ""} onChange={(e) => set(max, e.target.value)} />}
      </div>
    </fieldset>
  );
}

export function PanneauCiblage({ filtre, onAppliquer, total }: { filtre: FiltreCarte; onAppliquer: (f: FiltreCarte) => void; total: number | null }) {
  const [b, setB] = useState<Brouillon>(versBrouillon(filtre));
  const [enregistres, setEnregistres] = useState<FiltreNomme[]>([]);
  const [nom, setNom] = useState("");
  const [stockageOk, setStockageOk] = useState(true);
  const presets = useMemo(() => prereglages(new Date()), []);

  useEffect(() => setEnregistres(lireFiltresEnregistres()), []);
  useEffect(() => setB(versBrouillon(filtre)), [filtre]);

  const set = (k: keyof FiltreCarte, v: string) => setB((x) => ({ ...x, [k]: v }));
  const courant = nettoyerFiltre(b);

  function enregistrer() {
    const l = enregistrerDans(enregistres, nom, courant);
    setEnregistres(l);
    setStockageOk(ecrireFiltresEnregistres(l));
    setNom("");
  }
  function retirer(n: string) {
    const l = enregistres.filter((x) => x.nom !== n);
    setEnregistres(l);
    setStockageOk(ecrireFiltresEnregistres(l));
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onAppliquer(courant);
      }}
    >
      <div className="flex flex-wrap gap-2">
        {[...presets, ...enregistres].map((f) => (
          <span key={`${f.prereglage ? "p" : "e"}:${f.nom}`} className="inline-flex items-center rounded-full border bg-background">
            <button type="button" onClick={() => onAppliquer(f.filtre)} className="min-h-[40px] rounded-full px-3 text-sm hover:bg-muted">
              {f.nom}
            </button>
            {!f.prereglage && (
              <button type="button" aria-label={`Retirer le filtre ${f.nom}`} onClick={() => retirer(f.nom)} className="flex h-10 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </span>
        ))}
      </div>

      <Bornes libelle="Valeur totale" unite="$" min="valeurMin" max="valeurMax" b={b} set={set} />
      <Bornes libelle="Valeur du terrain" unite="$" min="valeurTerrainMin" max="valeurTerrainMax" b={b} set={set} />
      <Bornes libelle="Valeur du bâtiment" unite="$" min="valeurBatimentMin" max="valeurBatimentMax" b={b} set={set} />
      <Bornes libelle="Superficie du terrain, au moins" unite="pi²" min="aireTerrainMinPi2" b={b} set={set} />
      <Bornes libelle="Année de construction" unite="AAAA" min="anneeMin" max="anneeMax" b={b} set={set} />
      <label className="block space-y-1">
        <span className="text-sm font-medium">Achat depuis le</span>
        <input type="date" className={CHAMP} value={b.achatDepuis ?? ""} onChange={(e) => set("achatDepuis", e.target.value)} />
      </label>

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="min-h-[44px] flex-1 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground">
          Appliquer
        </button>
        <button
          type="button"
          onClick={() => {
            setB({});
            onAppliquer({});
          }}
          className="min-h-[44px] rounded-lg border px-4 text-sm"
        >
          Effacer
        </button>
      </div>
      {total != null && (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {filtreActif(filtre) ? `${total} porte(s) correspondent dans la zone visible.` : `${total} porte(s) dans la zone visible.`}
        </p>
      )}

      <div className="flex gap-2 border-t pt-3">
        <input aria-label="Nom du filtre" placeholder="Nom du filtre (ex. Grands terrains Charlesbourg)" className={CHAMP} value={nom} onChange={(e) => setNom(e.target.value)} />
        <button type="button" disabled={!nom.trim() || !filtreActif(courant)} onClick={enregistrer} className="min-h-[44px] flex-none rounded-lg border px-3 text-sm disabled:opacity-50">
          Enregistrer
        </button>
      </div>
      {!stockageOk && <p className="text-xs text-warning">Ce navigateur bloque le stockage : le filtre ne sera pas gardé après la fermeture.</p>}
    </form>
  );
}
