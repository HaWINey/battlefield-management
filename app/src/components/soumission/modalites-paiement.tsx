"use client";
/**
 * Choix des modalités de paiement (20/80, 30/70, 30/30/40…) et de la garantie, AVANT de générer la soumission.
 * Utilisé par le constructeur du devis IA et par l'estimateur V2. Règles : lib/soumission-versements.ts.
 */
import { useState } from "react";
import { MODALITES_PAIEMENT, lireModalite, texteModalite } from "@/lib/soumission-versements";
import { libelleDureeGarantie, phraseGarantie, type GarantieSoumission } from "@/lib/soumission-garantie";

export function ModalitesPaiement({ valeur, onChange, disabled = false, id = "modalites-paiement" }: { valeur: number[]; onChange: (v: number[]) => void; disabled?: boolean; id?: string }) {
  const actuel = texteModalite(valeur);
  const connu = MODALITES_PAIEMENT.some((m) => texteModalite(m) === actuel);
  const [autre, setAutre] = useState(connu ? "" : actuel);
  const [enAutre, setEnAutre] = useState(!connu);
  const erreur = enAutre && autre.trim() !== "" && !lireModalite(autre);
  return (
    <span className="flex flex-wrap items-center gap-1 text-sm" data-modalites-paiement>
      <label htmlFor={id} className="text-muted-foreground">Paiement</label>
      <select
        id={id}
        disabled={disabled}
        className="h-8 rounded-md border bg-background px-2 text-sm"
        value={enAutre ? "autre" : actuel}
        onChange={(e) => {
          if (e.target.value === "autre") { setEnAutre(true); return; }
          setEnAutre(false);
          const v = lireModalite(e.target.value);
          if (v) onChange(v);
        }}
        title="Versements en % : le 1er à la signature, le dernier à la fin des travaux (3 versements : le 2e à mi-chantier)"
      >
        {MODALITES_PAIEMENT.map((m) => <option key={texteModalite(m)} value={texteModalite(m)}>{texteModalite(m)}</option>)}
        <option value="autre">Autre…</option>
      </select>
      {enAutre && (
        <input
          disabled={disabled}
          className={`h-8 w-28 rounded-md border bg-background px-2 text-sm ${erreur ? "border-destructive" : ""}`}
          placeholder="ex. 10/40/50"
          value={autre}
          aria-label="Modalités de paiement personnalisées"
          aria-invalid={erreur}
          onChange={(e) => { setAutre(e.target.value); const v = lireModalite(e.target.value); if (v) onChange(v); }}
        />
      )}
      {erreur && <span className="text-xs text-destructive">2 à 4 versements, total 100 %</span>}
    </span>
  );
}

export function ChoixGarantie({ valeur, onChange, disabled = false }: { valeur: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-center gap-1 text-sm" title="Imprime la garantie de 2 ans sur la main-d'œuvre dans la soumission">
      <input type="checkbox" disabled={disabled} checked={valeur} onChange={(e) => onChange(e.target.checked)} /> Garantie 2 ans
    </label>
  );
}

const DUREES_GARANTIE = [12, 24, 36, 60];

/** Garantie détaillée (estimateur V2) : active, durée en mois, phrase libre facultative. */
export function ChoixGarantieDetaillee({ valeur, onChange, disabled = false }: { valeur: GarantieSoumission; onChange: (v: GarantieSoumission) => void; disabled?: boolean }) {
  const [texte, setTexte] = useState(!!valeur.texte);
  const autre = !DUREES_GARANTIE.includes(valeur.dureeMois);
  return (
    <span className="flex flex-wrap items-center gap-1 text-sm" data-garantie>
      <label className="flex cursor-pointer items-center gap-1" title="Imprime la garantie sur la main-d'œuvre dans la soumission">
        <input type="checkbox" disabled={disabled} checked={valeur.active} onChange={(e) => onChange({ ...valeur, active: e.target.checked })} /> Garantie
      </label>
      {valeur.active && (
        <>
          <select className="h-8 rounded-md border bg-background px-1 text-sm" disabled={disabled} value={autre ? "autre" : String(valeur.dureeMois)}
            onChange={(e) => onChange({ ...valeur, dureeMois: e.target.value === "autre" ? 18 : Number(e.target.value) })}>
            {DUREES_GARANTIE.map((m) => <option key={m} value={m}>{libelleDureeGarantie(m)}</option>)}
            <option value="autre">autre…</option>
          </select>
          {autre && (
            <input type="number" min={1} max={240} className="h-8 w-16 rounded-md border bg-background px-1 text-sm" disabled={disabled} value={valeur.dureeMois}
              onChange={(e) => onChange({ ...valeur, dureeMois: Math.max(1, Math.min(240, Math.round(Number(e.target.value) || 1))) })} title="Durée en mois" />
          )}
          {autre && <span className="text-xs text-muted-foreground">mois</span>}
          {!texte ? (
            <button type="button" className="text-xs text-primary hover:underline" disabled={disabled} onClick={() => setTexte(true)}>phrase…</button>
          ) : (
            <input className="h-8 w-64 rounded-md border bg-background px-2 text-xs" disabled={disabled} placeholder={phraseGarantie({ active: true, dureeMois: valeur.dureeMois }) ?? ""}
              value={valeur.texte ?? ""} onChange={(e) => onChange({ ...valeur, texte: e.target.value || null })} title="Phrase imprimée dans la section Garantie (vide = phrase générée)" />
          )}
        </>
      )}
    </span>
  );
}
