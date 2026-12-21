"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleAlert, CloudOff, Loader2, Plus, RotateCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  CATALOGUE_ELEMENTS,
  ELEMENTS_DE_MUR,
  LIBELLE_DIRECTION,
  NON_MESUREE,
  type DirectionMur,
  type ElementSaisie,
  type FicheSaisie,
  type MurSaisie,
  type TypeElementPiece,
} from "@/lib/fiches/types";
import { validerFiche, type Probleme } from "@/lib/fiches/validation";
import { calculerPlan } from "@/lib/fiches/geometrie";
import { rendrePlanCalculeSvg, type RotationAffichage } from "@/lib/fiches/plan-svg";
import { uniteDepuisMemoire, CLE_UNITE_MEMORISEE, type UniteAffichage } from "@/lib/fiches/unites";
import { enregistrerFiche } from "../actions";
import { Vue3dCarte } from "./vue-3d-carte";
import { CarteElement, ChampMesure, nouvelleRef, selectCls } from "./element-formulaire";
import { RemplirDepuisPhotos } from "./remplir-photos";
import { appliquerProposition } from "@/lib/fiches/analyse-photos/proposition";
import { confirmer } from "@/components/ui/confirmation";

/** Remplace des refs par les ids attribués par le serveur (murs, éléments et liens entre eux). */
function reprendreIds(f: FicheSaisie, ids: Record<string, string>): FicheSaisie {
  const r = (x: string | null | undefined) => (x && ids[x] ? ids[x] : x ?? null);
  return {
    ...f,
    murs: f.murs.map((m) => ({ ...m, ref: r(m.ref)! })),
    elements: f.elements.map((e) => ({ ...e, ref: r(e.ref)!, murRef: r(e.murRef), referenceRef: r(e.referenceRef) })),
  };
}

/** Formes de départ (sens horaire, haut = fond de la pièce). */
const FORMES: Record<string, DirectionMur[]> = {
  Rectangle: ["E", "S", "O", "N"],
  "En L": ["E", "S", "E", "S", "O", "N"],
  "En U": ["E", "S", "E", "N", "E", "S", "O", "N"],
};

/** État de la sauvegarde automatique, affiché en permanence en haut de l'éditeur. */
type EtatSauvegarde =
  | { statut: "enregistre"; le: Date | null }
  | { statut: "en_attente" }
  | { statut: "enregistrement" }
  | { statut: "echec"; message: string }
  | { statut: "bloque"; message: string };

/** Délai après la dernière modification avant d'enregistrer. */
const DELAI_SAUVEGARDE_MS = 1000;
/** Nouvelles tentatives après une coupure réseau (chantier) : 3 s, 10 s, puis toutes les 30 s. */
const DELAIS_NOUVEL_ESSAI_MS = [3000, 10_000, 30_000];

const heureFr = (d: Date) => new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit" }).format(d).replace(":", " h ");

export function FicheEditeur({
  id,
  initiale,
  enregistreeLe,
  surChangement,
  surChangementUnite,
  confirmerRetrait,
  cible,
}: {
  id: string;
  initiale: FicheSaisie;
  enregistreeLe: string | null;
  /** Variantes : la saisie courante de la pièce, pour les vues des variantes. */
  surChangement?: (f: FicheSaisie) => void;
  /** Variantes : l'unité choisie dans la Pièce (cm ou po), pour afficher les variantes dans la même. */
  surChangementUnite?: (u: UniteAffichage) => void;
  /** Variantes : confirmation avant de retirer un mur/élément UTILISÉ par une variante (sinon true tout de suite). */
  confirmerRetrait?: (quoi: { mur?: string; element?: string; forme?: boolean }) => Promise<boolean>;
  /** « Corriger dans Pièce » : mur ou élément à mettre en évidence (jeton = nouvelle demande). */
  cible?: { mur?: string; element?: string; jeton: number } | null;
}) {
  const [fiche, setFiche] = useState<FicheSaisie>(initiale);
  const [unite, setUnite] = useState<UniteAffichage>("cm");
  const [rotation, setRotation] = useState<RotationAffichage>(0);
  const [murSel, setMurSel] = useState<string | null>(null);
  const [elSel, setElSel] = useState<string | null>(null);
  const maj = (f: (x: FicheSaisie) => FicheSaisie) => setFiche((x) => f(x));

  // Variantes : elles se recalculent depuis la saisie COURANTE de la pièce.
  useEffect(() => { surChangement?.(fiche); }, [fiche, surChangement]);
  useEffect(() => { surChangementUnite?.(unite); }, [unite, surChangementUnite]);
  // Unité mémorisée par navigateur. Lue APRÈS le montage (le serveur ne connaît pas
  // localStorage) ; écrite seulement quand l'utilisateur choisit. Stockage indisponible → cm.
  useEffect(() => {
    try { setUnite(uniteDepuisMemoire(window.localStorage.getItem(CLE_UNITE_MEMORISEE))); } catch { /* cm */ }
  }, []);
  const choisirUnite = (u: UniteAffichage) => {
    setUnite(u);
    try { window.localStorage.setItem(CLE_UNITE_MEMORISEE, u); } catch { /* non mémorisé */ }
  };
  // « Corriger dans Pièce » : on sélectionne et on fait défiler jusqu'au mur ou à l'élément.
  useEffect(() => {
    if (!cible) return;
    if (cible.mur) { setMurSel(cible.mur); setElSel(null); }
    if (cible.element) { setElSel(cible.element); setMurSel(null); }
    const noeud = document.getElementById(cible.mur ? `mur-${cible.mur}` : `element-${cible.element}`);
    noeud?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [cible]);

  // ── Sauvegarde automatique ─────────────────────────────────────────────────
  // Chaque modification incrémente la version ; on enregistre DELAI_SAUVEGARDE_MS
  // après la dernière. Un seul enregistrement à la fois : si la saisie change
  // pendant l'envoi, on renvoie la dernière version juste après.
  const [sauvegarde, setSauvegarde] = useState<EtatSauvegarde>({ statut: "enregistre", le: enregistreeLe ? new Date(enregistreeLe) : null });
  const ficheRef = useRef(fiche);
  ficheRef.current = fiche;
  const versionRef = useRef(0);
  const versionEnregistreeRef = useRef(0);
  const enCoursRef = useRef(false);
  const essaisRef = useRef(0);
  const minuterieRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nonEnregistre = () => enCoursRef.current || versionRef.current !== versionEnregistreeRef.current;

  const sauver = useCallback(async (): Promise<void> => {
    if (minuterieRef.current) { clearTimeout(minuterieRef.current); minuterieRef.current = null; }
    if (enCoursRef.current) return; // relancée à la fin de l'envoi en cours
    const version = versionRef.current;
    if (version === versionEnregistreeRef.current) return;
    const aEnvoyer = ficheRef.current;
    if (!aEnvoyer.nom.trim()) {
      setSauvegarde({ statut: "bloque", message: "Donnez un nom à la pièce pour enregistrer." });
      return;
    }
    enCoursRef.current = true;
    setSauvegarde({ statut: "enregistrement" });
    try {
      const res = await enregistrerFiche(id, aEnvoyer);
      enCoursRef.current = false;
      if (!res.ok) {
        // Refus du serveur (saisie hors bornes…) : réessayer ne servirait à rien tant que la saisie ne change pas.
        setSauvegarde({ statut: "bloque", message: res.error ?? "Enregistrement refusé." });
        return;
      }
      versionEnregistreeRef.current = version;
      essaisRef.current = 0;
      // Rare : le serveur a dû attribuer d'autres ids (ancien format local, collision) → on les reprend
      // (ce changement relance une sauvegarde, identique et sans effet).
      if (res.idsAttribues && Object.keys(res.idsAttribues).length) setFiche((f) => reprendreIds(f, res.idsAttribues!));
      if (versionRef.current !== version) {
        minuterieRef.current = setTimeout(() => void sauver(), 0); // modifiée pendant l'envoi
      } else {
        setSauvegarde({ statut: "enregistre", le: res.enregistreLe ? new Date(res.enregistreLe) : new Date() });
      }
    } catch {
      // Réseau coupé ou serveur injoignable : nouvel essai automatique.
      enCoursRef.current = false;
      const attente = DELAIS_NOUVEL_ESSAI_MS[Math.min(essaisRef.current, DELAIS_NOUVEL_ESSAI_MS.length - 1)];
      essaisRef.current += 1;
      setSauvegarde({ statut: "echec", message: `Non enregistré — pas de connexion. Nouvel essai dans ${attente / 1000} s.` });
      minuterieRef.current = setTimeout(() => void sauver(), attente);
    }
  }, [id]);

  // Toute modification de la saisie déclenche une sauvegarde différée (pas au premier rendu).
  // ⚠️ On compare à la saisie du PREMIER rendu, figée : après chaque sauvegarde, Next renvoie
  // la page (revalidation) avec un NOUVEL objet `initiale` ; s'en servir ici relançait une
  // sauvegarde à chaque retour serveur → boucle d'environ une sauvegarde par seconde.
  const saisieDeDepartRef = useRef(initiale);
  useEffect(() => {
    if (fiche === saisieDeDepartRef.current) return;
    versionRef.current += 1;
    if (!enCoursRef.current) setSauvegarde({ statut: "en_attente" });
    if (minuterieRef.current) clearTimeout(minuterieRef.current);
    minuterieRef.current = setTimeout(() => void sauver(), DELAI_SAUVEGARDE_MS);
  }, [fiche, sauver]);

  // Téléphone verrouillé / onglet caché : on enregistre tout de suite.
  // Fermeture ou rechargement avec des modifications non enregistrées : le navigateur demande confirmation.
  useEffect(() => {
    const surVisibilite = () => { if (document.visibilityState === "hidden" && nonEnregistre()) void sauver(); };
    const avantDechargement = (e: BeforeUnloadEvent) => {
      if (!nonEnregistre()) return;
      void sauver();
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", surVisibilite);
    window.addEventListener("beforeunload", avantDechargement);
    return () => {
      document.removeEventListener("visibilitychange", surVisibilite);
      window.removeEventListener("beforeunload", avantDechargement);
    };
  }, [sauver]);
  const majMur = (ref: string, p: Partial<MurSaisie>) => maj((x) => ({ ...x, murs: x.murs.map((m) => (m.ref === ref ? { ...m, ...p } : m)) }));
  const majEl = (ref: string, p: Partial<ElementSaisie>) => maj((x) => ({ ...x, elements: x.elements.map((e) => (e.ref === ref ? { ...e, ...p } : e)) }));

  const validation = useMemo(() => validerFiche(fiche), [fiche]);
  const plan = useMemo(() => calculerPlan(fiche), [fiche]);
  // Mur mis en évidence : celui qu'on édite, ou celui de l'élément qu'on édite (son « Début » est alors visible).
  const murActif = murSel ?? fiche.elements.find((e) => e.ref === elSel)?.murRef ?? null;
  const svg = useMemo(
    () => rendrePlanCalculeSvg(plan, { unite, rotation, murSelectionne: murActif, elementSelectionne: elSel }),
    [plan, unite, rotation, murActif, elSel],
  );
  const typesPermis = (Object.keys(CATALOGUE_ELEMENTS) as TypeElementPiece[]).filter((t) => {
    const p = CATALOGUE_ELEMENTS[t].pieces;
    return p === "toutes" || p.includes(fiche.type);
  });
  const problemesDe = (cible: string) => [...validation.erreurs, ...validation.avertissements].filter((p) => p.cible === cible);

  async function appliquerForme(nom: string) {
    if (confirmerRetrait && !(await confirmerRetrait({ forme: true }))) return;
    const avecValeurs = fiche.murs.some((m) => m.longueur.mm !== null);
    if (avecValeurs && !(await confirmer(`Remplacer les ${fiche.murs.length} murs par une forme « ${nom} » ? Les longueurs saisies seront perdues.`))) return;
    const murs = FORMES[nom].map((direction) => ({ ref: nouvelleRef(), direction, longueur: NON_MESUREE, nom: null, note: null }));
    maj((x) => ({ ...x, murs, elements: x.elements.map((e) => ({ ...e, murRef: null, position: NON_MESUREE, coin: null, relation: null, referenceRef: null })) }));
  }

  function ajouterElement() {
    const type = typesPermis.find((t) => !ELEMENTS_DE_MUR.has(t)) ?? "FENETRE";
    const ref = nouvelleRef();
    maj((x) => ({
      ...x,
      elements: [...x.elements, {
        ref, type, nom: null, murRef: murActif, position: NON_MESUREE, coin: null, relation: null, referenceRef: null,
        largeur: NON_MESUREE, profondeur: NON_MESUREE, hauteur: NON_MESUREE, hauteurSol: NON_MESUREE, note: null,
      }],
    }));
    setElSel(ref);
    setMurSel(null);
  }

  const ListeProblemes = ({ liste }: { liste: Probleme[] }) =>
    liste.length ? (
      <ul className="mt-1 space-y-0.5">
        {liste.map((p, i) => (
          <li key={i} className={cn("text-xs", validation.erreurs.includes(p) ? "text-destructive" : "text-warning")}>{p.message}</li>
        ))}
      </ul>
    ) : null;

  return (
    <div className="space-y-4">
    {/* Indicateur de sauvegarde automatique : pastille FIXE, visible quel que soit le défilement
        (un « sticky » ne colle pas ici : le <main> du CRM est un conteneur overflow qui ne défile pas
        lui-même). Sur mobile, au-dessus de la barre de navigation du bas. */}
    <div
      role="status"
      aria-live="polite"
      data-sauvegarde={sauvegarde.statut}
      className={cn(
        "fixed bottom-20 right-4 z-40 flex max-w-[calc(100vw-2rem)] flex-wrap items-center justify-end gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm shadow-lg backdrop-blur md:bottom-6 md:right-6 md:max-w-md",
        sauvegarde.statut === "echec" ? "border-warning/50 bg-warning-doux/95 text-warning"
          : sauvegarde.statut === "bloque" ? "border-destructive/50 bg-destructive/10 text-destructive"
          : "bg-background/95",
      )}
    >
      <span className="flex items-center gap-2">
        {sauvegarde.statut === "enregistre" && (<><CheckCircle2 className="h-4 w-4 text-success" /> Enregistré{sauvegarde.le ? ` à ${heureFr(sauvegarde.le)}` : ""}</>)}
        {sauvegarde.statut === "en_attente" && (<><span className="h-2 w-2 rounded-full bg-warning" /> Modifications en attente…</>)}
        {sauvegarde.statut === "enregistrement" && (<><Loader2 className="h-4 w-4 animate-spin" /> Enregistrement…</>)}
        {sauvegarde.statut === "echec" && (<><CloudOff className="h-4 w-4" /> {sauvegarde.message}</>)}
        {sauvegarde.statut === "bloque" && (<><CircleAlert className="h-4 w-4" /> Non enregistré — {sauvegarde.message}</>)}
      </span>
      <span className="flex items-center gap-2">
        {validation.erreurs.length > 0 && (
          <span className="text-xs text-warning" title="La saisie est enregistrée quand même ; détail sous le plan.">
            {validation.erreurs.length} incohérence{validation.erreurs.length > 1 ? "s" : ""}
          </span>
        )}
        {sauvegarde.statut === "echec" && (
          <Button type="button" size="sm" variant="outline" onClick={() => { essaisRef.current = 0; void sauver(); }}>Réessayer</Button>
        )}
      </span>
    </div>
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* ─────────────── Saisie ─────────────── */}
      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle className="text-base">Pièce</CardTitle></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Nom</Label>
              <Input value={fiche.nom} onChange={(e) => maj((x) => ({ ...x, nom: e.target.value }))} className="h-9" />
            </div>
            <ChampMesure key={`plafond-${unite}`} label="Hauteur de plafond" mesure={fiche.hauteurPlafond} unite={unite} onChange={(m) => maj((x) => ({ ...x, hauteurPlafond: m }))} />
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs text-muted-foreground">Notes</Label>
              <Textarea rows={2} value={fiche.notes ?? ""} onChange={(e) => maj((x) => ({ ...x, notes: e.target.value }))} />
            </div>
            <ListeProblemes liste={problemesDe("piece")} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Murs</CardTitle>
              <div className="flex flex-wrap gap-1">
                {Object.keys(FORMES).map((n) => (
                  <Button key={n} type="button" variant="outline" size="sm" onClick={() => appliquerForme(n)}>{n}</Button>
                ))}
              </div>
            </div>
            <p className="rounded-md border border-success/30 bg-success/10 p-2 text-xs text-success">
              Murs dans le sens des aiguilles d&apos;une montre, vus de dessus. Le <strong>point vert ●</strong> sur le plan marque le
              <strong> DÉBUT</strong> de chaque mur : toutes les positions se mesurent depuis ce point. Le mur que vous éditez passe en
              bleu avec « Début » et une flèche — vérifiez-le avant de saisir une position.
            </p>
          </CardHeader>
          <CardContent className="space-y-2">
            {fiche.murs.map((m, i) => (
              <div
                key={m.ref}
                id={`mur-${m.ref}`}
                className={cn("grid gap-2 rounded-md border p-2 sm:grid-cols-[2rem_minmax(0,1fr)_7rem_minmax(0,1.4fr)_auto]", murActif === m.ref && "border-info ring-1 ring-info")}
                onFocus={() => { setMurSel(m.ref); setElSel(null); }}
              >
                <span className="flex h-9 items-center justify-center rounded-full bg-muted text-sm font-bold">{i + 1}</span>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Nom</Label>
                  <Input className="h-9" value={m.nom ?? ""} placeholder={`Mur ${i + 1}`} onChange={(e) => majMur(m.ref, { nom: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Direction</Label>
                  <select className={selectCls} value={m.direction} onChange={(e) => majMur(m.ref, { direction: e.target.value as DirectionMur })}>
                    {(Object.keys(LIBELLE_DIRECTION) as DirectionMur[]).map((d) => <option key={d} value={d}>{LIBELLE_DIRECTION[d]}</option>)}
                  </select>
                </div>
                <ChampMesure key={`${m.ref}-${unite}`} label="Longueur" mesure={m.longueur} unite={unite} onChange={(v) => majMur(m.ref, { longueur: v })} />
                <div className="flex items-end">
                  <Button type="button" variant="ghost" size="icon" title="Retirer ce mur"
                    onClick={async () => { if (confirmerRetrait && !(await confirmerRetrait({ mur: m.ref }))) return; maj((x) => ({ ...x, murs: x.murs.filter((y) => y.ref !== m.ref), elements: x.elements.map((e) => (e.murRef === m.ref ? { ...e, murRef: null, position: NON_MESUREE, coin: null, relation: null, referenceRef: null } : e)) })); }}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="sm:col-span-5"><ListeProblemes liste={problemesDe(`mur:${m.ref}`)} /></div>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => {
              const dernier = fiche.murs[fiche.murs.length - 1]?.direction ?? "N";
              const suivant: DirectionMur = { E: "S", S: "O", O: "N", N: "E" }[dernier] as DirectionMur;
              maj((x) => ({ ...x, murs: [...x.murs, { ref: nouvelleRef(), direction: suivant, longueur: NON_MESUREE, nom: null, note: null }] }));
            }}>
              <Plus className="h-4 w-4" /> Ajouter un mur
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">Éléments</CardTitle>
            <div className="flex flex-wrap justify-end gap-2">
              {/* Les éléments acceptés entrent dans CET éditeur ; la sauvegarde automatique habituelle les enregistre. */}
              <RemplirDepuisPhotos ficheId={id} fiche={fiche} unite={unite}
                ajouter={(choix) => { const r = appliquerProposition(ficheRef.current, choix); if (r.saisie !== ficheRef.current && (r.ajoutes || r.saisie.murs !== ficheRef.current.murs)) setFiche(r.saisie); return r; }} />
              <Button type="button" variant="outline" size="sm" onClick={ajouterElement}><Plus className="h-4 w-4" /> Ajouter</Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {fiche.elements.length === 0 && <p className="text-sm text-muted-foreground">Aucun élément. Fenêtres, portes, armoires, appareils…</p>}
            {fiche.elements.map((e) => (
              <CarteElement
                key={e.ref}
                e={e}
                murs={fiche.murs.map((m, i) => ({ ref: m.ref, libelle: `${i + 1}. ${m.nom || `Mur ${i + 1}`}` }))}
                references={fiche.elements.filter((x) => x.ref !== e.ref && x.murRef === e.murRef)}
                tousElements={fiche.elements}
                typesPermis={typesPermis}
                unite={unite}
                selectionne={elSel === e.ref}
                onFocus={() => { setElSel(e.ref); setMurSel(null); }}
                majEl={(p) => majEl(e.ref, p)}
                onRetirer={async () => { if (confirmerRetrait && !(await confirmerRetrait({ element: e.ref }))) return; maj((x) => ({ ...x, elements: x.elements.filter((y) => y.ref !== e.ref).map((y) => (y.referenceRef === e.ref ? { ...y, relation: null, referenceRef: null } : y)) })); }}
                problemes={<ListeProblemes liste={problemesDe(`element:${e.ref}`)} />}
              />
            ))}
          </CardContent>
        </Card>
      </div>

      {/* ─────────────── Plan ─────────────── */}
      <div className="space-y-3 xl:sticky xl:top-4 xl:self-start">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">Plan</CardTitle>
            <div className="flex flex-wrap items-center gap-1">
              <div className="flex rounded-md border p-0.5">
                {(["cm", "po"] as const).map((u) => (
                  <button key={u} type="button" onClick={() => choisirUnite(u)}
                    className={cn("rounded px-2 py-1 text-xs", unite === u ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>{u}</button>
                ))}
              </div>
              <Button type="button" variant="outline" size="sm" title="Tourner l'affichage (pour suivre l'orientation d'un croquis — ne change pas les données)"
                onClick={() => setRotation((r) => (((r + 90) % 360) as RotationAffichage))}>
                <RotateCw className="h-4 w-4" /> {rotation}°
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* SVG produit par notre propre code (textes échappés) — pas de contenu tiers. */}
            <div className="overflow-hidden rounded-md border bg-white" dangerouslySetInnerHTML={{ __html: svg }} />
            {plan.nonPlaces.length > 0 && (
              <div className="rounded-md border border-dashed p-2 text-xs">
                <p className="font-medium">Non placés (mur à relever sur place) :</p>
                <ul className="ml-4 list-disc text-muted-foreground">
                  {plan.nonPlaces.map((e) => <li key={e.ref}>{e.nom || CATALOGUE_ELEMENTS[e.type].libelle}{e.note ? ` — ${e.note}` : ""}</li>)}
                </ul>
              </div>
            )}
            {validation.erreurs.length > 0 && (
              <div className="space-y-1 rounded-md border border-destructive/40 bg-destructive/5 p-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-destructive"><CircleAlert className="h-3.5 w-3.5" /> {validation.erreurs.length} incohérence{validation.erreurs.length > 1 ? "s" : ""} — à corriger (la saisie est enregistrée quand même)</p>
                <ul className="ml-5 list-disc text-xs text-destructive">{validation.erreurs.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
              </div>
            )}
            {validation.avertissements.length > 0 && (
              <div className="space-y-1 rounded-md border border-warning/40 bg-warning/10 p-2">
                <p className="flex items-center gap-1.5 text-xs font-medium text-warning"><AlertTriangle className="h-3.5 w-3.5" /> À vérifier</p>
                <ul className="ml-5 list-disc text-xs text-warning">{validation.avertissements.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
              </div>
            )}
          </CardContent>
        </Card>
        {/* Vue 3D : composant séparé, three.js chargé seulement à l'ouverture. */}
        <Vue3dCarte fiche={fiche} unite={unite} />
      </div>
    </div>
    </div>
  );
}
