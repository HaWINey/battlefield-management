"use client";
/**
 * L9-03 dans l'éditeur d'estimation (extérieur) : petit calculateur de vrac (volume → tonnes → voyages, lib/terrassement/vrac.ts)
 * et « Reporter la quantité » dans une mesure numérique d'une ligne de l'estimation (enregistrée comme une saisie à la main).
 * Valeurs de matériaux et de camions : PAR DÉFAUT À VALIDER (bons de pesée). Aucun prix.
 */
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Parametre } from "@/lib/estimate/types";
import { CAMIONS_VRAC, ETATS, MATERIAUX_VRAC, UNITES_VOLUME, arrondi, calculerVrac, type EtatVolume, type UniteVolume } from "@/lib/terrassement/vrac";

const champ = "h-9 rounded-md border border-input bg-background px-2 text-sm";
const nb = (x: number, d = 2) => x.toLocaleString("fr-CA", { maximumFractionDigits: d });

export function AideVrac({ options, assemblages, verrou, onReporter }: {
  options: { numero: number; titre: string; lignes: { id: string; assemblyCode: string }[] }[];
  assemblages: { code: string; nom: string; parametres: Parametre[] }[];
  verrou: boolean;
  onReporter: (ligneId: string, cle: string, valeur: number) => void;
}) {
  const [volume, setVolume] = useState("");
  const [unite, setUnite] = useState<UniteVolume>("vg3");
  const [etat, setEtat] = useState<EtatVolume>("COMPACTE");
  const [materiau, setMateriau] = useState(MATERIAUX_VRAC[0]?.code ?? "");
  const [camion, setCamion] = useState("DIX_ROUES");
  const [cible, setCible] = useState("");
  const [quoi, setQuoi] = useState("");

  const v = Number(volume.replace(",", ".").replace(/\s/g, ""));
  const r = useMemo(() => (volume.trim() && v > 0 ? calculerVrac({ volume: { valeur: v, unite }, etat, materiau, camion: camion || undefined }) : null), [volume, v, unite, etat, materiau, camion]);

  // Mesures numériques des lignes de l'estimation (cibles possibles du report).
  const cibles = options.flatMap((o) => o.lignes.flatMap((l) => {
    const a = assemblages.find((x) => x.code === l.assemblyCode);
    return (a?.parametres ?? []).filter((p): p is Extract<Parametre, { type: "nombre" }> => p.type === "nombre")
      .map((p) => ({ cle: `${l.id}|${p.cle}`, libelle: `${o.numero}. ${a?.nom ?? l.assemblyCode} : ${p.libelle ?? p.cle}${p.unite ? ` (${p.unite})` : ""}` }));
  }));
  const quantites = r && r.ok ? [
    { cle: "vg3_compacte", libelle: `${nb(r.vg3.compacte)} vg³ compactés`, valeur: r.vg3.compacte },
    { cle: "vg3_enPlace", libelle: `${nb(r.vg3.enPlace)} vg³ en place`, valeur: r.vg3.enPlace },
    { cle: "vg3_foisonne", libelle: `${nb(r.vg3.foisonne)} vg³ foisonnés`, valeur: r.vg3.foisonne },
    { cle: "m3_compacte", libelle: `${nb(r.m3.compacte)} m³ compactés`, valeur: r.m3.compacte },
    { cle: "tonnes", libelle: `${nb(r.tonnes)} t`, valeur: r.tonnes },
    ...(r.voyages ? [{ cle: "voyages", libelle: `${r.voyages.nombre} voyage(s)`, valeur: r.voyages.nombre }] : []),
  ] : [];
  const choisie = quantites.find((q) => q.cle === quoi);

  return (
    <details className="rounded-lg border bg-card p-3 text-sm" data-aide-vrac>
      <summary className="cursor-pointer font-medium">Aide vrac : volume → tonnes → voyages</summary>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="space-y-1"><span className="text-xs text-muted-foreground">Volume</span>
          <span className="flex gap-1">
            <input className={`${champ} w-full`} inputMode="decimal" value={volume} onChange={(e) => setVolume(e.target.value)} aria-label="Volume" />
            <select className={champ} value={unite} onChange={(e) => setUnite(e.target.value as UniteVolume)} aria-label="Unité du volume">
              {(Object.keys(UNITES_VOLUME) as UniteVolume[]).map((u) => <option key={u} value={u}>{UNITES_VOLUME[u].libelle}</option>)}
            </select>
          </span>
        </label>
        <label className="space-y-1"><span className="text-xs text-muted-foreground">État du volume</span>
          <select className={`${champ} w-full`} value={etat} onChange={(e) => setEtat(e.target.value as EtatVolume)}>
            {(Object.keys(ETATS) as EtatVolume[]).map((k) => <option key={k} value={k}>{ETATS[k]}</option>)}
          </select>
        </label>
        <label className="space-y-1"><span className="text-xs text-muted-foreground">Matériau</span>
          <select className={`${champ} w-full`} value={materiau} onChange={(e) => setMateriau(e.target.value)}>
            {MATERIAUX_VRAC.map((m) => <option key={m.code} value={m.code}>{m.nom}</option>)}
          </select>
        </label>
        <label className="space-y-1"><span className="text-xs text-muted-foreground">Camion</span>
          <select className={`${champ} w-full`} value={camion} onChange={(e) => setCamion(e.target.value)}>
            <option value="">Sans voyages</option>
            {CAMIONS_VRAC.map((c) => <option key={c.code} value={c.code}>{c.nom}</option>)}
          </select>
        </label>
      </div>
      {r && !r.ok && <p className="mt-2 text-xs text-destructive">{r.error}</p>}
      {r && r.ok && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-muted-foreground">
            En place {nb(r.vg3.enPlace)} vg³ · foisonné {nb(r.vg3.foisonne)} vg³ · compacté {nb(r.vg3.compacte)} vg³ · <strong className="text-foreground">{nb(r.tonnes)} t</strong>
            {r.voyages ? <> · <strong className="text-foreground">{r.voyages.nombre} voyage{r.voyages.nombre > 1 ? "s" : ""}</strong> ({r.voyages.camion}, limité par {r.voyages.limitant === "TONNES" ? "le poids" : "le volume"})</> : null}
          </p>
          <p className="text-xs text-muted-foreground">{r.avertissements[0]}</p>
          {!verrou && cibles.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <select className={`${champ} min-w-0 flex-1`} value={quoi} onChange={(e) => setQuoi(e.target.value)} aria-label="Quantité à reporter">
                <option value="">Quantité…</option>
                {quantites.map((q) => <option key={q.cle} value={q.cle}>{q.libelle}</option>)}
              </select>
              <select className={`${champ} min-w-0 flex-1`} value={cible} onChange={(e) => setCible(e.target.value)} aria-label="Mesure de la ligne">
                <option value="">Dans la mesure…</option>
                {cibles.map((c) => <option key={c.cle} value={c.cle}>{c.libelle}</option>)}
              </select>
              <Button type="button" size="sm" variant="outline" disabled={!choisie || !cible}
                onClick={() => { if (!choisie || !cible) return; const [ligneId, cle] = cible.split("|"); onReporter(ligneId, cle, arrondi(choisie.valeur, 2)); }}>
                Reporter la quantité
              </Button>
            </div>
          )}
        </div>
      )}
    </details>
  );
}
