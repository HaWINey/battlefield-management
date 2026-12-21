"use client";

import { useMemo, useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Encadre } from "@/components/ui/encadre";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CAMIONS_VRAC, ETATS, MATERIAUX_VRAC, UNITES_LONGUEUR, UNITES_SURFACE, UNITES_VOLUME, calculerVrac, texteVrac, trouverMateriau,
  type EntreeVrac, type EtatVolume, type UniteLongueur, type UniteSurface, type UniteVolume,
} from "@/lib/terrassement/vrac";

const choix = "flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
/** Nombre saisi (virgule décimale permise) ; vide ou invalide = undefined. */
const lire = (s: string): number | undefined => {
  const n = Number(s.replace(",", ".").replace(/\s/g, ""));
  return s.trim() && Number.isFinite(n) ? n : undefined;
};
const nb = (x: number, d = 2) => x.toLocaleString("fr-CA", { maximumFractionDigits: d });

export function Calculateur() {
  const [mode, setMode] = useState<"surface" | "volume">("surface");
  const [surface, setSurface] = useState("");
  const [uSurface, setUSurface] = useState<UniteSurface>("pi2");
  const [epaisseur, setEpaisseur] = useState("");
  const [uEpaisseur, setUEpaisseur] = useState<UniteLongueur>("po");
  const [volume, setVolume] = useState("");
  const [uVolume, setUVolume] = useState<UniteVolume>("vg3");
  const [etat, setEtat] = useState<EtatVolume>("COMPACTE");
  const [materiau, setMateriau] = useState("MG20");
  const [densite, setDensite] = useState("");
  const [foisonnement, setFoisonnement] = useState("");
  const [compaction, setCompaction] = useState("");
  const [camion, setCamion] = useState("DIX_ROUES");
  const [capT, setCapT] = useState("");
  const [capV, setCapV] = useState("");
  const [uCapV, setUCapV] = useState<UniteVolume>("vg3");
  const [reduction, setReduction] = useState("");

  const base = trouverMateriau(materiau);
  const resultat = useMemo(() => {
    const e: EntreeVrac = { etat, materiau };
    if (mode === "volume") {
      const v = lire(volume);
      if (v === undefined) return null;
      e.volume = { valeur: v, unite: uVolume };
    } else {
      const s = lire(surface);
      const ep = lire(epaisseur);
      if (s === undefined || ep === undefined) return null;
      e.surface = { valeur: s, unite: uSurface };
      e.epaisseur = { valeur: ep, unite: uEpaisseur };
    }
    e.facteurs = { densiteTm3: lire(densite), foisonnement: lire(foisonnement), compaction: lire(compaction) };
    if (camion === "PROPRE") {
      const t = lire(capT);
      const v = lire(capV);
      if (t !== undefined || v !== undefined) e.camion = { capaciteTonnes: t, capaciteVolume: v !== undefined ? { valeur: v, unite: uCapV } : undefined };
    } else if (camion) e.camion = camion;
    const r = lire(reduction);
    if (r !== undefined) e.reductionChargePct = r;
    return calculerVrac(e);
  }, [mode, surface, uSurface, epaisseur, uEpaisseur, volume, uVolume, etat, materiau, densite, foisonnement, compaction, camion, capT, capV, uCapV, reduction]);

  const copier = (texte: string) =>
    navigator.clipboard?.writeText(texte).then(() => toast.success("Résultat copié."), () => toast.error("Copie impossible."));

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="text-base">Quantité et matériau</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2" role="group" aria-label="Quantité donnée">
            <Button type="button" size="sm" variant={mode === "surface" ? "default" : "outline"} onClick={() => setMode("surface")}>Surface × épaisseur</Button>
            <Button type="button" size="sm" variant={mode === "volume" ? "default" : "outline"} onClick={() => setMode("volume")}>Volume</Button>
          </div>
          {mode === "surface" ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="vrac-surface">Surface</Label>
                <div className="flex gap-2">
                  <Input id="vrac-surface" inputMode="decimal" value={surface} onChange={(e) => setSurface(e.target.value)} />
                  <select aria-label="Unité de la surface" className={`${choix} w-24`} value={uSurface} onChange={(e) => setUSurface(e.target.value as UniteSurface)}>
                    {Object.entries(UNITES_SURFACE).map(([k, u]) => <option key={k} value={k}>{u.libelle}</option>)}
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="vrac-epaisseur">Épaisseur</Label>
                <div className="flex gap-2">
                  <Input id="vrac-epaisseur" inputMode="decimal" value={epaisseur} onChange={(e) => setEpaisseur(e.target.value)} />
                  <select aria-label="Unité de l'épaisseur" className={`${choix} w-24`} value={uEpaisseur} onChange={(e) => setUEpaisseur(e.target.value as UniteLongueur)}>
                    {Object.entries(UNITES_LONGUEUR).map(([k, u]) => <option key={k} value={k}>{u.libelle}</option>)}
                  </select>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <Label htmlFor="vrac-volume">Volume</Label>
              <div className="flex gap-2">
                <Input id="vrac-volume" inputMode="decimal" value={volume} onChange={(e) => setVolume(e.target.value)} />
                <select aria-label="Unité du volume" className={`${choix} w-24`} value={uVolume} onChange={(e) => setUVolume(e.target.value as UniteVolume)}>
                  {Object.entries(UNITES_VOLUME).map(([k, u]) => <option key={k} value={k}>{u.libelle}</option>)}
                </select>
              </div>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="vrac-etat">Ce volume est…</Label>
            <select id="vrac-etat" className={choix} value={etat} onChange={(e) => setEtat(e.target.value as EtatVolume)}>
              {Object.entries(ETATS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="vrac-materiau">Matériau</Label>
            <select id="vrac-materiau" className={choix} value={materiau} onChange={(e) => setMateriau(e.target.value)}>
              {MATERIAUX_VRAC.map((m) => <option key={m.code} value={m.code}>{m.nom}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label htmlFor="vrac-densite">Densité (t/m³ foisonné)</Label>
              <Input id="vrac-densite" inputMode="decimal" placeholder={base ? nb(base.densiteTm3, 3) : ""} value={densite} onChange={(e) => setDensite(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="vrac-foisonnement">Foisonnement</Label>
              <Input id="vrac-foisonnement" inputMode="decimal" placeholder={base ? nb(base.foisonnement, 3) : ""} value={foisonnement} onChange={(e) => setFoisonnement(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="vrac-compaction">Compaction</Label>
              <Input id="vrac-compaction" inputMode="decimal" placeholder={base ? nb(base.compaction, 3) : ""} value={compaction} onChange={(e) => setCompaction(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Laisser vide = valeur par défaut du matériau (à valider). Foisonnement = volume foisonné ÷ volume en place ; compaction = volume foisonné ÷ volume compacté.
          </p>
          <div className="space-y-1">
            <Label htmlFor="vrac-camion">Camion</Label>
            <select id="vrac-camion" className={choix} value={camion} onChange={(e) => setCamion(e.target.value)}>
              <option value="">Aucun (pas de voyages)</option>
              {CAMIONS_VRAC.map((c) => <option key={c.code} value={c.code}>{c.nom} ({nb(c.capaciteTonnes)} t, {nb(c.capaciteM3)} m³)</option>)}
              <option value="PROPRE">Autre camion (capacités à entrer)</option>
            </select>
          </div>
          {camion === "PROPRE" && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="vrac-capt">Charge permise (t)</Label>
                <Input id="vrac-capt" inputMode="decimal" value={capT} onChange={(e) => setCapT(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="vrac-capv">Volume de la benne</Label>
                <div className="flex gap-2">
                  <Input id="vrac-capv" inputMode="decimal" value={capV} onChange={(e) => setCapV(e.target.value)} />
                  <select aria-label="Unité de la benne" className={`${choix} w-24`} value={uCapV} onChange={(e) => setUCapV(e.target.value as UniteVolume)}>
                    {Object.entries(UNITES_VOLUME).map(([k, u]) => <option key={k} value={k}>{u.libelle}</option>)}
                  </select>
                </div>
              </div>
            </div>
          )}
          {camion && (
            <div className="space-y-1">
              <Label htmlFor="vrac-reduction">Réduction de charge (%, ex. dégel)</Label>
              <Input id="vrac-reduction" inputMode="decimal" placeholder="0" value={reduction} onChange={(e) => setReduction(e.target.value)} />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Résultat</CardTitle>
          {resultat?.ok && (
            <Button type="button" size="sm" variant="outline" onClick={() => copier(texteVrac(resultat))}>
              <Copy className="mr-1 h-4 w-4" /> Copier
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {!resultat && <p className="text-sm text-muted-foreground">Entrer la quantité pour voir le calcul.</p>}
          {resultat && !resultat.ok && <Encadre ton="destructive">{resultat.error}</Encadre>}
          {resultat?.ok && (
            <>
              <dl className="grid grid-cols-[auto_1fr_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground" />
                <dd className="text-right font-medium text-muted-foreground">m³</dd>
                <dd className="text-right font-medium text-muted-foreground">vg³</dd>
                {([["En place", "enPlace"], ["Foisonné (transport)", "foisonne"], ["Compacté", "compacte"]] as const).map(([l, k]) => (
                  <div key={k} className="contents">
                    <dt>{l}</dt>
                    <dd className="text-right tabular-nums">{nb(resultat.m3[k])}</dd>
                    <dd className="text-right tabular-nums">{nb(resultat.vg3[k])}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-2xl font-semibold tabular-nums">{nb(resultat.tonnes)} t <span className="text-sm font-normal text-muted-foreground">métriques</span></p>
              {resultat.voyages && (
                <p className="text-sm">
                  <span className="text-2xl font-semibold tabular-nums">{resultat.voyages.nombre}</span> voyage{resultat.voyages.nombre > 1 ? "s" : ""} de {resultat.voyages.camion.toLowerCase()},
                  limité{resultat.voyages.nombre > 1 ? "s" : ""} par {resultat.voyages.limitant === "TONNES" ? "le poids" : "le volume"} ({nb(resultat.voyages.chargeTonnes)} t et {nb(resultat.voyages.chargeM3)} m³ par voyage en moyenne).
                </p>
              )}
              <ul className="space-y-1 text-xs text-muted-foreground">
                {resultat.avertissements.map((a) => <li key={a}>{a}</li>)}
              </ul>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
