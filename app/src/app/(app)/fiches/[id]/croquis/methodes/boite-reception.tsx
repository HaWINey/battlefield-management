"use client";

/**
 * Rafale libre / boîte de réception des mesures (lot E, plan mesures-reekon § 4.5).
 *   • useBoiteReception(ficheId) : l'état (gardé sur l'appareil) et ses opérations.
 *   • PastilleBoite : bouton avec le compteur.
 *   • TiroirBoite : la liste en gros ; toucher une mesure, puis une cible (en cours, suggérée, ou un mur du plan).
 * Calcul : lib/fiches/methodes/boite-reception.ts. Branchement : integration/E.md.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Inbox, MapPin, Radio, Trash2, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { afficherMesure, type UniteSaisie } from "@/lib/fiches/mesure-libre";
import type { FrappeFinie, UniteNue } from "@/lib/fiches/ruban";
import {
  ajouter as ajouterPur, annuler as annulerPur, BOITE_VIDE, cleStockageBoite, depuisFrappe, deserialiser, ecarter as ecarterPur, placer as placerPur, serialiser,
  suggestions, trier, viderFile, type ActionPlacement, type BoiteReception, type CibleEstimee, type Defaire, type MesureRecue, type OrdreFile,
} from "@/lib/fiches/methodes/boite-reception";
import { nouvelId } from "./commun";

export interface EtatBoite {
  boite: BoiteReception;
  /** Mesure touchée dans le tiroir, en attente d'une cible (null = aucune). */
  choisie: string | null;
  choisir: (id: string | null) => void;
  /** Ajoute des mesures (mémoire de l'outil, import) ; rend le nombre ajouté. */
  ajouterMesures: (m: unknown[]) => { ajoutees: number; doublons: number };
  /** Rafale : une frappe du ruban va dans la file ; rend la mesure (null si illisible). */
  ajouterFrappe: (f: FrappeFinie, uniteNue: UniteNue) => MesureRecue | null;
  /** Place la mesure `id` (défaut : la mesure choisie) sur `cible` ; `avantMm` = valeur actuelle de la cible. */
  placerSur: (cible: string, avantMm: number | null, id?: string) => ActionPlacement | null;
  ecarter: (id: string) => void;
  /** Annule la dernière opération ; un placement annulé rend la cible et sa valeur d'avant. */
  annuler: () => Defaire | null;
  toutEcarter: () => void;
}

/** État de la boîte de réception d'une fiche, gardé dans localStorage (clé `croquis:boite:v1:<ficheId>`). */
export function useBoiteReception(ficheId: string): EtatBoite {
  const [boite, setBoite] = useState<BoiteReception>(BOITE_VIDE);
  const [choisie, setChoisie] = useState<string | null>(null);
  const ref = useRef(boite); ref.current = boite;
  /** Fiche dont la boîte a été relue (on n'écrit rien avant : on écraserait ce qui est gardé). */
  const [chargee, setChargee] = useState<string | null>(null);
  useEffect(() => {
    let b = BOITE_VIDE;
    try { b = deserialiser(window.localStorage.getItem(cleStockageBoite(ficheId))); } catch { /* stockage refusé */ }
    ref.current = b;
    setBoite(b);
    setChargee(ficheId);
  }, [ficheId]);
  useEffect(() => {
    if (chargee !== ficheId) return;
    try { window.localStorage.setItem(cleStockageBoite(ficheId), serialiser(boite)); } catch { /* stockage plein : la boîte vit le temps de la visite */ }
  }, [boite, ficheId, chargee]);
  const changer = useCallback((b: BoiteReception) => { ref.current = b; setBoite(b); }, []);

  return {
    boite,
    choisie,
    choisir: setChoisie,
    ajouterMesures: (m) => { const r = ajouterPur(ref.current, m); changer(r.boite); return { ajoutees: r.ajoutees, doublons: r.doublons }; },
    ajouterFrappe: (f, uniteNue) => {
      const m = depuisFrappe(f, uniteNue, nouvelId(), new Date());
      if (m) changer(ajouterPur(ref.current, [m]).boite);
      return m;
    },
    placerSur: (cible, avantMm, id) => {
      const qui = id ?? choisie;
      if (!qui) return null;
      const r = placerPur(ref.current, qui, cible, avantMm);
      if (!r) return null;
      changer(r.boite);
      setChoisie(null);
      return r.action;
    },
    ecarter: (id) => { const b = ecarterPur(ref.current, id); if (b) changer(b); if (choisie === id) setChoisie(null); },
    annuler: () => { const r = annulerPur(ref.current); if (!r) return null; changer(r.boite); return r.defaire; },
    toutEcarter: () => { changer(viderFile(ref.current)); setChoisie(null); },
  };
}

/** Bouton « Boîte de réception » avec le nombre de mesures en attente en pastille. */
export function PastilleBoite({ nombre, rafale, surOuvrir }: { nombre: number; rafale: boolean; surOuvrir: () => void }) {
  return (
    <Button type="button" variant="outline" className={cn("relative h-14 text-base", rafale && "border-2 border-primary")} onClick={surOuvrir} data-boite-pastille={nombre}>
      <Inbox className="h-5 w-5" /> {rafale ? "Rafale libre" : "Boîte de réception"}
      {nombre > 0 && (
        <span className="absolute -right-2 -top-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-1.5 text-sm font-bold text-primary-foreground tabular-nums">{nombre}</span>
      )}
    </Button>
  );
}

const heure = (iso: string) => new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(iso));
const LIBELLE_SOURCE: Record<MesureRecue["source"], string> = { RUBAN: "ruban", LASER: "laser", DOIGT: "pavé", MEMOIRE: "mémoire de l'outil" };

export interface CibleBoite extends CibleEstimee {
  /** Nom affiché (« 3. Mur du fond », « Hauteur du plafond »). */
  libelle: string;
  /** Valeur actuelle de la cible (mm ; null = pas mesurée) : remise en place si on annule le placement. */
  valeurMm: number | null;
}

/**
 * Tiroir de la boîte de réception. Toucher une mesure la choisit ; ensuite « Sur la cible en cours »,
 * une suggestion, ou « Choisir sur le plan » (le tiroir se ferme, le prochain toucher sur un mur la place).
 */
export function TiroirBoite({ etat, cibles, cibleEnCours, unite = "pi-po", rafale, surRafale, surPlacer, surDefaire, surChoisirSurPlan, surFermer }: {
  etat: EtatBoite;
  cibles: CibleBoite[];
  cibleEnCours: string | null;
  unite?: UniteSaisie;
  /** Mode rafale : les mesures du ruban vont dans la boîte au lieu de la cible en cours. */
  rafale: boolean;
  surRafale: (actif: boolean) => void;
  /** Une mesure a quitté la file pour une cible : l'appelant la pose sur la fiche (poserMesure + journal). */
  surPlacer: (a: ActionPlacement) => void;
  /** « Annuler » a défait un placement : l'appelant remet l'ancienne valeur de la cible. */
  surDefaire: (d: Defaire) => void;
  surChoisirSurPlan: () => void;
  surFermer: () => void;
}) {
  const [ordre, setOrdre] = useState<OrdreFile>("recent");
  const [monte, setMonte] = useState(false);
  useEffect(() => setMonte(true), []);
  if (!monte) return null;
  const file = trier(etat.boite.file, ordre);
  const choisie = etat.boite.file.find((m) => m.id === etat.choisie) ?? null;
  const parCle = new Map(cibles.map((c) => [c.cle, c]));
  const avantDe = (cle: string) => parCle.get(cle)?.valeurMm ?? null;
  const placer = (cle: string) => {
    if (!choisie) return;
    const a = etat.placerSur(cle, avantDe(cle), choisie.id);
    if (a) surPlacer(a);
  };
  const sugg = choisie ? suggestions(choisie, cibles, cibleEnCours) : [];
  const enCours = cibleEnCours ? parCle.get(cibleEnCours) : undefined;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={surFermer} role="dialog" aria-label="Boîte de réception des mesures">
      <div className="max-h-[90dvh] w-full max-w-xl space-y-3 overflow-y-auto rounded-t-2xl border bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl" onClick={(e) => e.stopPropagation()} data-boite-tiroir>
        <div className="flex items-center gap-2">
          <Inbox className="h-6 w-6 text-primary" />
          <p className="flex-1 text-lg font-semibold">Boîte de réception · {etat.boite.file.length}</p>
          <Button type="button" variant="ghost" className="h-14 w-14" aria-label="Fermer" onClick={surFermer}><X className="h-6 w-6" /></Button>
        </div>

        <Button type="button" variant={rafale ? "default" : "outline"} className="h-14 w-full text-base" onClick={() => surRafale(!rafale)} data-boite-rafale={rafale ? "oui" : "non"}>
          <Radio className="h-5 w-5" /> {rafale ? "Rafale libre ACTIVE : les mesures du ruban tombent ici" : "Rafale libre : mesurer sans viser, placer après"}
        </Button>

        {choisie && (
          <div className="space-y-2 rounded-2xl border-2 border-primary p-3" data-boite-choisie={choisie.id}>
            <p className="text-center text-4xl font-bold tabular-nums">{afficherMesure(choisie.mm, unite)}</p>
            <p className="text-center text-sm text-muted-foreground">Où la placer ?</p>
            {enCours && (
              <Button type="button" className="h-14 w-full text-base" onClick={() => placer(enCours.cle)} data-boite-sur-cible>
                Sur la cible en cours : {enCours.libelle}
              </Button>
            )}
            {sugg.filter((s) => s.cle !== cibleEnCours).map((s) => (
              <Button key={s.cle} type="button" variant="outline" className="h-14 w-full justify-between text-base" onClick={() => placer(s.cle)} data-boite-suggestion={s.cle}>
                <span>{parCle.get(s.cle)?.libelle ?? s.cle}</span>
                <span className="text-sm text-muted-foreground">{s.raison === "proche" ? `attendu à ${afficherMesure(Math.abs(s.ecartMm ?? 0), unite)} près` : "prochaine à mesurer"}</span>
              </Button>
            ))}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" className="h-14 text-base" onClick={surChoisirSurPlan} data-boite-sur-plan><MapPin className="h-5 w-5" /> Choisir sur le plan</Button>
              <Button type="button" variant="outline" className="h-14 text-base text-destructive" onClick={() => etat.ecarter(choisie.id)} data-boite-ecarter><Trash2 className="h-5 w-5" /> Écarter</Button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          <select className="h-14 flex-1 rounded-md border bg-background px-2 text-base" value={ordre} onChange={(e) => setOrdre(e.target.value as OrdreFile)} data-boite-ordre>
            <option value="recent">Plus récentes d&apos;abord</option>
            <option value="ancien">Plus anciennes d&apos;abord</option>
            <option value="groupe">Par groupe et lettre (mémoire)</option>
          </select>
          <Button type="button" variant="outline" className="h-14" disabled={!etat.boite.historique.length} onClick={() => { const d = etat.annuler(); if (d) surDefaire(d); }} data-boite-annuler><Undo2 className="h-5 w-5" /> Annuler</Button>
        </div>

        {file.length === 0 ? (
          <p className="rounded-xl border bg-muted/40 p-4 text-center text-muted-foreground">Aucune mesure en attente.{rafale ? " Appuyez sur le bouton du ruban : chaque mesure arrive ici." : ""}</p>
        ) : (
          <ul className="divide-y rounded-xl border" data-boite-liste>
            {file.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => etat.choisir(etat.choisie === m.id ? null : m.id)} data-boite-mesure={m.id}
                  className={cn("flex min-h-16 w-full items-center gap-3 px-3 text-left", etat.choisie === m.id && "bg-primary/10")}>
                  <span className="flex-1 text-3xl font-bold tabular-nums">{afficherMesure(m.mm, unite)}</span>
                  <span className="text-right text-sm text-muted-foreground">
                    {m.groupe || m.lettre ? <span className="block font-semibold text-foreground">{[m.groupe && `groupe ${m.groupe}`, m.lettre].filter(Boolean).join(" · ")}</span> : null}
                    {heure(m.recueLe)} · {LIBELLE_SOURCE[m.source]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {file.length > 1 && (
          <Button type="button" variant="ghost" className="h-14 w-full text-destructive" onClick={etat.toutEcarter}><Trash2 className="h-5 w-5" /> Tout écarter</Button>
        )}
      </div>
    </div>,
    document.body,
  );
}
