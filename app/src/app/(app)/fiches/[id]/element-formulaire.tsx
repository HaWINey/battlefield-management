"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  CATALOGUE_ELEMENTS,
  ELEMENTS_DE_MUR,
  ELEMENTS_LIBRES,
  LIBELLE_RELATION,
  NON_MESUREE,
  type ElementSaisie,
  type Mesure,
  type RelationPlacement,
  type TypeElementPiece,
} from "@/lib/fiches/types";
import { saisieEnMm, mmEnSaisie, type UniteAffichage } from "@/lib/fiches/unites";

/**
 * Formulaire d'un élément — LE MÊME pour la Pièce (mesures) et pour une variante
 * (dimensions « proposées »). Sorti de fiche-editeur.tsx sans changer son balisage.
 */

export const selectCls = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

/**
 * Identifiant d'un mur ou d'un élément NOUVEAU : un UUID v4, qui devient son id en base
 * (la sauvegarde conserve les identifiants). crypto.randomUUID n'existe qu'en contexte
 * sécurisé (HTTPS) ; repli sur getRandomValues ailleurs.
 */
export function nouvelleRef(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const o = crypto.getRandomValues(new Uint8Array(16));
  o[6] = (o[6] & 0x0f) | 0x40;
  o[8] = (o[8] & 0x3f) | 0x80;
  const h = [...o].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export type ModePlacement = "mesure" | "coin_debut" | "coin_fin" | "relatif" | "inconnu" | "libre";

export function modeDe(e: ElementSaisie): ModePlacement {
  // Libre = champs x/y présents (même vides) : l'îlot attend ses coordonnées.
  if (!e.murRef && (e.x !== undefined || e.y !== undefined)) return "libre";
  if (e.relation) return "relatif";
  if (e.coin === "DEBUT") return "coin_debut";
  if (e.coin === "FIN") return "coin_fin";
  if (e.position.mm !== null) return "mesure";
  return "inconnu";
}

/** Vrai si `candidat` dépend (directement ou non) de `ref` : le choisir comme référence créerait une boucle. */
export function creeraitBoucle(elements: ElementSaisie[], ref: string, candidat: string): boolean {
  const suivant = new Map(elements.filter((e) => e.relation && e.referenceRef).map((e) => [e.ref, e.referenceRef!]));
  let c: string | undefined = candidat;
  const vus = new Set<string>();
  while (c && !vus.has(c)) {
    if (c === ref) return true;
    vus.add(c);
    c = suivant.get(c);
  }
  return false;
}

/** Nouvel élément vide (même valeurs de départ dans la Pièce et dans une variante). */
export function elementVide(ref: string, type: TypeElementPiece, murRef: string | null): ElementSaisie {
  return {
    ref, type, nom: null, murRef, position: NON_MESUREE, coin: null, relation: null, referenceRef: null,
    largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, note: null,
  };
}

/**
 * Champ de mesure : saisie en cm ou po → mm entier, + état (une valeur vide est « non mesurée »).
 * `propose` (variante) : pas d'état confirmée/estimée — la valeur est PROPOSÉE, affichée comme telle.
 */
export function ChampMesure({
  label, mesure, unite, onChange, onFocus, aide, propose = false,
}: {
  label: string;
  mesure: Mesure;
  unite: UniteAffichage;
  onChange: (m: Mesure) => void;
  onFocus?: () => void;
  aide?: string;
  propose?: boolean;
}) {
  const [texte, setTexte] = useState(mmEnSaisie(mesure.mm, unite));
  const [invalide, setInvalide] = useState(false);
  return (
    <div className="space-y-1">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <div className="flex gap-1">
        <div className="relative flex-1">
          <Input
            aria-label={label}
            value={texte}
            onFocus={onFocus}
            inputMode="decimal"
            placeholder="?"
            className={cn("h-9 pr-8", invalide && "border-destructive", propose && "text-fuchsia-700 dark:text-fuchsia-400")}
            onChange={(ev) => {
              const t = ev.target.value;
              setTexte(t);
              const mm = saisieEnMm(t, unite);
              const vide = !t.trim();
              setInvalide(!vide && mm === null);
              if (vide) onChange(NON_MESUREE);
              // Nouvelle valeur : « estimée » par défaut — on ne déclare jamais « confirmée » à la place de l'utilisateur.
              else if (mm !== null) onChange({ mm, etat: mesure.etat === "NON_MESUREE" ? "ESTIMEE" : mesure.etat });
            }}
          />
          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{unite}</span>
        </div>
        {propose ? (
          <span
            className={cn(
              "flex h-9 w-28 items-center justify-center rounded-md border text-xs",
              mesure.mm === null ? "text-muted-foreground" : "border-fuchsia-500/40 bg-fuchsia-500/10 font-medium text-fuchsia-700 dark:text-fuchsia-400",
            )}
            title="Dimension proposée dans cette variante (pas une mesure)"
            aria-label={`${label} — état`}
          >
            {mesure.mm === null ? "à proposer" : "◇ proposé"}
          </span>
        ) : (
          <select
            className={cn(selectCls, "w-28", mesure.etat === "CONFIRMEE" ? "text-foreground" : mesure.etat === "ESTIMEE" ? "text-warning" : "text-muted-foreground")}
            value={mesure.etat}
            disabled={mesure.mm === null}
            onFocus={onFocus}
            onChange={(ev) => onChange({ mm: mesure.mm, etat: ev.target.value as Mesure["etat"] })}
            title="État de la mesure"
            aria-label={`${label} — état`}
          >
            {mesure.mm === null ? <option value="NON_MESUREE">non mesurée</option> : (
              <>
                <option value="CONFIRMEE">confirmée</option>
                <option value="ESTIMEE">~ estimée</option>
              </>
            )}
          </select>
        )}
      </div>
      {aide && <p className="text-xs text-muted-foreground">{aide}</p>}
    </div>
  );
}

export interface ChoixMur {
  ref: string;
  libelle: string;
  /** Raison pour laquelle on ne peut pas le choisir (ex. retiré dans cette variante). */
  indisponible?: string;
}

/** Carte d'un élément : type, nom, mur, placement, dimensions, note, problèmes. */
export function CarteElement({
  e,
  murs,
  references,
  tousElements,
  typesPermis,
  unite,
  selectionne,
  onFocus,
  majEl,
  onRetirer,
  problemes,
  propose = false,
  etiquetteReference,
}: {
  e: ElementSaisie;
  murs: ChoixMur[];
  /** Éléments par rapport auxquels celui-ci peut se placer (même mur). */
  references: ElementSaisie[];
  /** Tous les éléments visibles, pour détecter une boucle de placement. */
  tousElements: ElementSaisie[];
  typesPermis: TypeElementPiece[];
  unite: UniteAffichage;
  selectionne: boolean;
  onFocus: () => void;
  majEl: (p: Partial<ElementSaisie>) => void;
  onRetirer: () => void;
  problemes?: React.ReactNode;
  propose?: boolean;
  etiquetteReference?: (x: ElementSaisie) => string;
}) {
  // Le mode est DÉDUIT des données (modeDe) : « mesuré » n'existe que si la position a une valeur.
  // Juste après avoir choisi « Mesuré », la position est encore vide → la déduction donnerait
  // « inconnue » et masquerait le champ. On retient donc ce choix tant que la valeur manque ;
  // dès qu'elle est saisie, la déduction suffit (rechargement compris).
  const [mesureVoulue, setMesureVoulue] = useState(false);
  const deduit = modeDe(e);
  const mode: ModePlacement = mesureVoulue && e.murRef && deduit === "inconnu" ? "mesure" : deduit;
  const info = CATALOGUE_ELEMENTS[e.type];
  const focus = onFocus;

  function changerMode(m: ModePlacement) {
    setMesureVoulue(m === "mesure");
    const base = { position: NON_MESUREE, coin: null, relation: null, referenceRef: null, x: undefined, y: undefined, rotation: null };
    if (m === "coin_debut") majEl({ ...base, coin: "DEBUT" });
    else if (m === "coin_fin") majEl({ ...base, coin: "FIN" });
    else if (m === "relatif") majEl({ ...base, relation: "CENTRE_SUR" });
    else if (m === "libre") majEl({ ...base, murRef: null, x: NON_MESUREE, y: NON_MESUREE, rotation: 0 });
    else majEl(base);
  }

  return (
    <div id={`element-${e.ref}`} className={cn("space-y-2 rounded-md border p-3", propose && "border-fuchsia-500/40", selectionne && "border-info ring-1 ring-info")} onFocus={focus}>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Type</Label>
          <select className={selectCls} value={e.type} onChange={(ev) => majEl({ type: ev.target.value as TypeElementPiece })}>
            {typesPermis.map((t) => <option key={t} value={t}>{CATALOGUE_ELEMENTS[t].libelle}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Nom (facultatif)</Label>
          <Input className="h-9" value={e.nom ?? ""} placeholder={info.libelle} onChange={(ev) => majEl({ nom: ev.target.value })} />
        </div>
        <div className="flex items-end">
          <Button type="button" variant="ghost" size="icon" title="Retirer" onClick={onRetirer}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Mur</Label>
          <select className={selectCls} value={mode === "libre" ? "__libre" : e.murRef ?? ""} onChange={(ev) => {
            const v = ev.target.value;
            if (v === "__libre") changerMode("libre");
            else majEl({ murRef: v || null, x: undefined, y: undefined, relation: null, referenceRef: null, ...(v ? {} : { position: NON_MESUREE, coin: null }) });
          }}>
            <option value="">— non placé (à relever) —</option>
            {murs.map((m) => (
              <option key={m.ref} value={m.ref} disabled={!!m.indisponible && m.ref !== e.murRef}>
                {m.libelle}{m.indisponible ? ` (${m.indisponible})` : ""}
              </option>
            ))}
            {ELEMENTS_LIBRES.has(e.type) && <option value="__libre">Libre (îlot, x / y)</option>}
          </select>
        </div>
        {e.murRef && (
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Placement</Label>
            <select className={selectCls} value={mode} onChange={(ev) => changerMode(ev.target.value as ModePlacement)}>
              <option value="mesure">{propose ? "Depuis le début du mur" : "Mesuré depuis le début du mur"}</option>
              <option value="coin_debut">Collé au coin du début</option>
              <option value="coin_fin">Collé au coin de la fin</option>
              <option value="relatif">Par rapport à un autre élément</option>
              <option value="inconnu">Position inconnue</option>
            </select>
          </div>
        )}
      </div>

      {e.murRef && mode === "mesure" && (
        <ChampMesure key={`${e.ref}-pos-${unite}`} label="Position" aide="Depuis le DÉBUT du mur (point vert ● sur le plan) jusqu'au bord de l'élément."
          mesure={e.position} unite={unite} onFocus={focus} onChange={(v) => majEl({ position: v })} propose={propose} />
      )}
      {e.murRef && mode === "relatif" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <select className={selectCls} value={e.relation ?? "CENTRE_SUR"} onChange={(ev) => majEl({ relation: ev.target.value as RelationPlacement })}>
            {(Object.keys(LIBELLE_RELATION) as RelationPlacement[]).map((r) => <option key={r} value={r}>{LIBELLE_RELATION[r]}</option>)}
          </select>
          <select className={selectCls} value={e.referenceRef ?? ""} onChange={(ev) => majEl({ referenceRef: ev.target.value || null })}>
            <option value="">— choisir l&apos;élément —</option>
            {references.map((x) => {
              const boucle = creeraitBoucle(tousElements, e.ref, x.ref);
              return (
                <option key={x.ref} value={x.ref} disabled={boucle}>
                  {etiquetteReference ? etiquetteReference(x) : x.nom || CATALOGUE_ELEMENTS[x.type].libelle}{boucle ? " (créerait une boucle)" : ""}
                </option>
              );
            })}
          </select>
          <p className="text-xs text-muted-foreground sm:col-span-2">« À gauche » = vers le début du mur, vu de l&apos;intérieur face au mur.</p>
        </div>
      )}
      {mode === "libre" && (
        <div className="grid gap-2 sm:grid-cols-3">
          <ChampMesure key={`${e.ref}-x-${unite}`} label="x (depuis le début du mur 1)" mesure={e.x ?? NON_MESUREE} unite={unite} onChange={(v) => majEl({ x: v })} propose={propose} />
          <ChampMesure key={`${e.ref}-y-${unite}`} label="y (vers l'avant)" mesure={e.y ?? NON_MESUREE} unite={unite} onChange={(v) => majEl({ y: v })} propose={propose} />
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Rotation</Label>
            <select className={selectCls} value={e.rotation ?? 0} onChange={(ev) => majEl({ rotation: Number(ev.target.value) as 0 | 90 | 180 | 270 })}>
              {[0, 90, 180, 270].map((r) => <option key={r} value={r}>{r}°</option>)}
            </select>
          </div>
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <ChampMesure key={`${e.ref}-l-${unite}`} label="Largeur (le long du mur)" mesure={e.largeur} unite={unite} onFocus={focus} onChange={(v) => majEl({ largeur: v })} propose={propose} />
        {!(ELEMENTS_DE_MUR.has(e.type) && e.type !== "RADIATEUR") && (
          <ChampMesure key={`${e.ref}-p-${unite}`} label="Profondeur" mesure={e.profondeur} unite={unite} onFocus={focus} onChange={(v) => majEl({ profondeur: v })} propose={propose} />
        )}
        <ChampMesure key={`${e.ref}-h-${unite}`} label="Hauteur" mesure={e.hauteur} unite={unite} onFocus={focus} onChange={(v) => majEl({ hauteur: v })} propose={propose} />
        <ChampMesure key={`${e.ref}-hs-${unite}`} label="Hauteur au sol" mesure={e.hauteurSol} unite={unite} onFocus={focus} onChange={(v) => majEl({ hauteurSol: v })}
          aide={e.type === "FENETRE" ? "Allège : du plancher au bas de la fenêtre." : undefined} propose={propose} />
      </div>
      <Input className="h-9" value={e.note ?? ""} placeholder={propose ? "Note (ex. modèle, fini, à valider avec le client)" : "Note (ex. à confirmer sur place)"} onChange={(ev) => majEl({ note: ev.target.value })} />
      {problemes}
    </div>
  );
}
