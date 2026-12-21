"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.2, T3.3, T5.1, T5.1b, §9 iPad, chantier F) — carte de gestion
 * /porte-a-porte : carte à gauche, panneau à droite (couleur des épingles au choix + légende, couches, ciblage par
 * valeur, fiche d'une porte en lecture). Un seul panneau à la fois en portrait et en Split View.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Map as CarteMaplibre } from "maplibre-gl";
import { CartePapDynamique } from "@/components/pap/carte/carte-pap-dynamique";
import type { ElementCarte, MembreEquipeCarte, PointCarte, PolygoneCarte } from "@/lib/pap/carte/types";
import { cn } from "@/lib/utils";
import { DeuxPanneaux, type VuePanneau } from "./deux-panneaux";
import { couleurPour, legendePour, MODES_COULEUR, type DonneesCouleur, type ModeCouleur } from "./echelles";
import { FichePorteGestion } from "./fiche-porte";
import { filtreActif, type FiltreCarte } from "./filtres";
import { Legende } from "./legende";
import { PanneauCiblage } from "./panneau-ciblage";
import { creerSourcePortes, type EtatChargement } from "./source-portes";
import {
  COUCHE_CHALEUR,
  COUCHE_CHANTIERS,
  COUCHE_CHANTIERS_CONTOUR,
  cadrerSurTerritoires,
  installerCouchesGestion,
  majChaleur,
  majChantiers,
  visibilite,
  type ChantierCarte,
} from "./couches-gestion";
import { useEquipe } from "./use-equipe";

export interface PosteCarteProps {
  statuts: { code: string; libelle: string; couleur: string }[];
  categories: { code: string; libelle: string; couleur: string }[];
  territoires: PolygoneCarte[];
  chantiers: ChantierCarte[];
}

const CLE_MODE = "pap:gestion:mode-couleur";

function lireMode(): ModeCouleur {
  try {
    const m = window.localStorage.getItem(CLE_MODE);
    return MODES_COULEUR.some((x) => x.mode === m) ? (m as ModeCouleur) : "statut";
  } catch {
    return "statut";
  }
}

function Interrupteur({ libelle, actif, onChange, detail }: { libelle: string; actif: boolean; onChange: (v: boolean) => void; detail?: string }) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-lg px-1">
      <span className="text-sm">
        {libelle}
        {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
      </span>
      <input type="checkbox" checked={actif} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 accent-primary" />
    </label>
  );
}

export function PosteCarte({ statuts, categories, territoires, chantiers }: PosteCarteProps) {
  const [mode, setMode] = useState<ModeCouleur>("statut");
  const [filtre, setFiltreBrut] = useState<FiltreCarte>({});
  // <CartePap> garde la dernière `sourcePoints` sans recharger : `rafraichir` relance le chargement au changement de filtre.
  const [versionFiltre, setVersionFiltre] = useState(0);
  const setFiltre = useCallback((f: FiltreCarte) => {
    setFiltreBrut(f);
    setVersionFiltre((v) => v + 1);
  }, []);
  const [selection, setSelection] = useState<string | null>(null);
  const [vue, setVue] = useState<VuePanneau>("carte");
  const [etat, setEtat] = useState<EtatChargement | null>(null);
  const [voirTerritoires, setVoirTerritoires] = useState(true);
  const [voirChaleur, setVoirChaleur] = useState(false);
  const [voirChantiers, setVoirChantiers] = useState(false);
  const [voirEquipe, setVoirEquipe] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const carteRef = useRef<CarteMaplibre | null>(null);
  const elementsRef = useRef<ElementCarte[]>([]);
  const equipe = useEquipe(voirEquipe);

  useEffect(() => setMode(lireMode()), []);
  const changerMode = (m: ModeCouleur) => {
    setMode(m);
    try {
      window.localStorage.setItem(CLE_MODE, m);
    } catch {
      /* stockage bloqué : le choix vaut pour la visite */
    }
  };

  const contexte = useMemo(() => ({ statuts, categories, maintenant: new Date() }), [statuts, categories]);
  const couleur = useCallback((p: PointCarte) => couleurPour(mode, p.donnees as DonneesCouleur, contexte), [mode, contexte]);
  const legende = useMemo(() => legendePour(mode, contexte), [mode, contexte]);

  const sourcePoints = useMemo(
    () =>
      creerSourcePortes(filtre, (e, elements) => {
        setEtat(e);
        setErreur(null);
        elementsRef.current = elements;
        majChaleur(carteRef.current, elements);
      }),
    [filtre],
  );

  const onPrete = useCallback(
    (carte: CarteMaplibre) => {
      carteRef.current = carte;
      installerCouchesGestion(carte);
      cadrerSurTerritoires(carte, territoires);
      majChantiers(carte, chantiers);
      majChaleur(carte, elementsRef.current);
      (window as unknown as { __carteGestion?: CarteMaplibre }).__carteGestion = carte;
    },
    [chantiers, territoires],
  );

  // Visibilité des couches propres à la gestion (posées après que la carte est prête).
  useEffect(() => visibilite(carteRef.current, [COUCHE_CHALEUR], voirChaleur), [voirChaleur, etat]);
  useEffect(() => visibilite(carteRef.current, [COUCHE_CHANTIERS, COUCHE_CHANTIERS_CONTOUR], voirChantiers), [voirChantiers, etat]);

  useEffect(() => {
    const echap = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelection(null);
    };
    window.addEventListener("keydown", echap);
    return () => window.removeEventListener("keydown", echap);
  }, []);

  const membres: MembreEquipeCarte[] = useMemo(
    () => (voirEquipe ? (equipe.donnees?.membres ?? []).filter((m) => m.position).map((m) => ({ id: m.id, nom: m.nom, lat: m.position!.lat, lng: m.position!.lng, at: m.position!.at })) : []),
    [equipe.donnees, voirEquipe],
  );

  const carte = (
    <>
      <CartePapDynamique
        sourcePoints={sourcePoints}
        couleur={couleur}
        onPoint={(p) => {
          setSelection(p.id);
          setVue("panneau");
        }}
        polygones={voirTerritoires ? territoires : []}
        equipe={membres}
        selection={selection}
        rafraichir={versionFiltre}
        onPrete={onPrete}
        onErreur={(e) => setErreur(e instanceof Error ? e.message : "Erreur de chargement des portes")}
      />
      <div className="pointer-events-none absolute left-2 top-2 flex max-w-[calc(100%-1rem)] flex-wrap gap-2">
        {etat?.tropLoin && <span className="rounded-full bg-background/95 px-3 py-1.5 text-sm shadow">Rapprochez-vous pour voir les portes.</span>}
        {etat?.regroupe && <span className="rounded-full bg-background/95 px-3 py-1.5 text-sm shadow">{etat.total} portes : regroupées, rapprochez-vous.</span>}
        {filtreActif(filtre) && <span className="rounded-full bg-primary px-3 py-1.5 text-sm text-primary-foreground shadow">Ciblage actif</span>}
        {erreur && <span className="rounded-full bg-destructive px-3 py-1.5 text-sm text-destructive-foreground shadow">{erreur}</span>}
      </div>
    </>
  );

  const panneau = selection ? (
    <FichePorteGestion id={selection} statuts={statuts} onFermer={() => setSelection(null)} />
  ) : (
    <div className="space-y-5 p-4">
      <section className="space-y-2">
        <label htmlFor="mode-couleur" className="text-sm font-semibold">
          Couleur des épingles
        </label>
        <select id="mode-couleur" value={mode} onChange={(e) => changerMode(e.target.value as ModeCouleur)} className="h-11 w-full rounded-md border border-input bg-background px-2 text-base">
          {MODES_COULEUR.map((m) => (
            <option key={m.mode} value={m.mode}>
              {m.libelle}
            </option>
          ))}
        </select>
        <Legende entrees={legende} titre="Légende" />
        {mode === "lead" && <p className="text-xs text-muted-foreground">Type de travaux du lead né à la porte (l&apos;étape du lead est dans sa fiche).</p>}
      </section>

      <section className="space-y-1 border-t pt-4">
        <h2 className="text-sm font-semibold">Couches</h2>
        <Interrupteur libelle="Territoires" actif={voirTerritoires} onChange={setVoirTerritoires} />
        <Interrupteur libelle="Chaleur des cognages" detail="Portes déjà cognées de la zone visible" actif={voirChaleur} onChange={setVoirChaleur} />
        <Interrupteur libelle="Nos clients et nos chantiers" detail={`${chantiers.length} chantier(s) géolocalisé(s)`} actif={voirChantiers} onChange={setVoirChantiers} />
        <Interrupteur libelle="Équipe en direct" detail="Positions pendant les quarts (toutes les 15 s)" actif={voirEquipe} onChange={setVoirEquipe} />
        {voirChantiers && (
          <ul className="flex flex-wrap gap-3 pl-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border border-black/40 bg-[#16a34a]" />en cours</li>
            <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border border-black/40 bg-[#2563eb]" />planifié</li>
            <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border border-black/40 bg-[#d4a017]" />terminé (client)</li>
          </ul>
        )}
      </section>

      <details className={cn("group border-t pt-4")} open>
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between text-sm font-semibold">
          Ciblage
          {filtreActif(filtre) && <span className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">actif</span>}
        </summary>
        <div className="pt-2">
          <PanneauCiblage filtre={filtre} onAppliquer={setFiltre} total={etat && !etat.tropLoin ? etat.total : null} />
        </div>
      </details>
    </div>
  );

  return <DeuxPanneaux carte={carte} panneau={panneau} vue={vue} onVue={setVue} libellePanneau={selection ? "Fiche" : "Couleurs et ciblage"} />;
}
