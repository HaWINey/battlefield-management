"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, DoorOpen, Plus, Radio, SkipForward, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { hauteurDuMur, type ElementSaisie, type FicheSaisie } from "@/lib/fiches/types";
import { afficherMesure, type UniteSaisie } from "@/lib/fiches/mesure-libre";
import type { UniteNue } from "@/lib/fiches/ruban";
import {
  allerA, annulerEtape, autresOuvertures, changerDepuis, changerSorte, choisirSens, demarrerRafale, estTerminee, etapeCourante, etapesRafale,
  LIBELLE_SENS, LIBELLE_SORTE, passerEtape, peutAjouter, rafaleDepuisElement, recevoirMesure, sensPossibles, SORTES_OUVERTURE, verifierRafale, versElement,
  type ContexteMur, type DepuisCoin, type EtatRafale, type SorteOuverture,
} from "@/lib/fiches/guide/rafale-ouvertures";
import { envoyerJournal, noterPrise, signalRuban } from "../ruban";
import { PanneauGuide, PaveGuide, useMesuresGuide, uuid, type MesureRecue } from "./panneau-guide";

const nomMur = (f: FicheSaisie, i: number) => f.murs[i].nom?.trim() || `Mur ${i + 1}`;

/**
 * OUVERTURES EN RAFALE : on choisit le mur et la sorte en gros boutons, puis chaque mesure reçue du ruban
 * remplit l'étape en cours et passe à la suivante, sans toucher l'écran. Résumé, puis « Ajouter au plan » :
 * l'élément est rendu à l'écran parent (`surAjouter`) qui l'enregistre comme tout autre élément.
 *
 * Mesures : `mesureRecue` (poussée par le parent) ou `ecouterRuban` (le composant écoute lui-même le ruban).
 * Chaque mesure retenue est notée au journal brut (cible « element:<ref>:<champ> »).
 */
export function RafaleOuvertures({ ficheId, fiche, murRef: murInitial = null, reprendre = null, unite, uniteNue, mesureRecue = null, ecouterRuban = false, continuer = true, surAjouter, surFermer }: {
  ficheId: string;
  fiche: FicheSaisie;
  /** Mur déjà choisi (ouvert depuis le « + » d'un mur) ; null = on le choisit ici. */
  murRef?: string | null;
  /** Ouverture déjà posée à corriger (mêmes étapes, valeurs reprises). */
  reprendre?: ElementSaisie | null;
  unite: UniteSaisie;
  uniteNue: UniteNue;
  mesureRecue?: MesureRecue | null;
  ecouterRuban?: boolean;
  /** Vrai (défaut) : après « Ajouter au plan », une nouvelle rafale démarre sur le même mur (même sorte). */
  continuer?: boolean;
  /** Élément au format de la fiche ; le parent le pose par sa fonction habituelle (enregistrerElement). */
  surAjouter: (e: ElementSaisie) => void;
  surFermer: () => void;
}) {
  const [ref, setRef] = useState(() => reprendre?.ref ?? uuid());
  const [ajoutees, setAjoutees] = useState(0);
  const [etat, setEtat] = useState<EtatRafale | null>(() => (reprendre ? rafaleDepuisElement(reprendre) : null));
  const [mur, setMur] = useState<string | null>(reprendre?.murRef ?? murInitial);
  const [sorte, setSorte] = useState<SorteOuverture>("PORTE");
  const [depuis, setDepuis] = useState<DepuisCoin>("gauche");
  const [dernier, setDernier] = useState<string | null>(null);
  const etatRef = useRef(etat); etatRef.current = etat;

  const iMur = fiche.murs.findIndex((m) => m.ref === (etat?.murRef ?? mur));
  const ctx: ContexteMur = useMemo(() => {
    const m = fiche.murs[iMur];
    const plafond = fiche.hauteurPlafond.mm;
    return {
      longueurMm: m?.longueur.mm ?? null,
      // Hauteur disponible : celle du mur s'il en a une, sinon le plafond ; rien de mesuré → pas de contrôle.
      hauteurMm: !m ? null : plafond !== null ? hauteurDuMur(m, plafond) : m.hauteur?.mm ?? null,
      autres: m ? autresOuvertures(fiche.elements, m.ref, ref) : [],
    };
  }, [fiche, iMur, ref]);

  const recevoir = (m: MesureRecue) => {
    const e = etatRef.current;
    const etape = e && etapeCourante(e);
    if (!e || !etape) { signalRuban(false); setDernier("Rien à mesurer : choisissez d'abord le mur et la sorte, ou touchez une ligne à reprendre."); return; }
    const suivant = recevoirMesure(e, m.mm);
    etatRef.current = suivant; // deux prises rapprochées : la 2e voit déjà l'étape suivante
    setEtat(suivant);
    noterPrise(ficheId, { cible: `element:${ref}:${etape.champ}`, mm: Math.round(m.mm), texteBrut: m.texteBrut ?? null, source: m.source ?? "DOIGT", suite: "RETENUE" });
    void envoyerJournal(ficheId);
    const probleme = verifierRafale(suivant, ctx).find((p) => p.champ === etape.champ && p.gravite === "erreur");
    signalRuban(!probleme);
    setDernier(`${etape.libelle} : ${afficherMesure(Math.round(m.mm), unite)}${probleme ? ` — ${probleme.message}` : ""}`);
  };
  const { enCours } = useMesuresGuide({ mesureRecue, ecouterRuban: ecouterRuban && !!etat, uniteNue, surMesure: recevoir });

  // ── 1. Choix du mur, de la sorte et du coin ──
  if (!etat) {
    return (
      <PanneauGuide data="rafale-choix" titre="Ouvertures en rafale" sousTitre="Choisissez le mur et ce que vous relevez" surFermer={surFermer}
        pied={<Button type="button" className="h-14 w-full text-lg" data-rafale-commencer disabled={!mur} onClick={() => mur && setEtat(demarrerRafale(mur, sorte, depuis))}><Radio className="h-5 w-5" /> Commencer au ruban</Button>}>
        <p className="text-sm font-medium text-muted-foreground">Mur</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-rafale-murs>
          {fiche.murs.map((m, i) => m.genre === "OUVERT" ? null : (
            <button key={m.ref} type="button" data-rafale-mur={m.ref} onClick={() => setMur(m.ref)}
              className={cn("min-h-14 rounded-lg border px-3 text-left text-base font-medium", mur === m.ref ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
              {i + 1}. {nomMur(fiche, i)}
              <span className="block text-xs font-normal opacity-80">{m.longueur.mm === null ? "pas mesuré" : afficherMesure(m.longueur.mm, unite)}</span>
            </button>
          ))}
        </div>
        <p className="pt-2 text-sm font-medium text-muted-foreground">Sorte</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-rafale-sortes>
          {SORTES_OUVERTURE.map((s) => (
            <button key={s} type="button" data-rafale-sorte={s} onClick={() => setSorte(s)}
              className={cn("flex min-h-14 items-center gap-2 rounded-lg border px-3 text-base font-medium", sorte === s ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
              <DoorOpen className="h-5 w-5 shrink-0" /> {LIBELLE_SORTE[s]}
            </button>
          ))}
        </div>
        <p className="pt-2 text-sm font-medium text-muted-foreground">Compter depuis le coin (face au mur, depuis l&apos;intérieur)</p>
        <div className="grid grid-cols-2 gap-2" data-rafale-coin>
          {(["gauche", "droite"] as const).map((c) => (
            <button key={c} type="button" data-rafale-depuis={c} onClick={() => setDepuis(c)}
              className={cn("min-h-14 rounded-lg border px-3 text-base font-medium", depuis === c ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
              Coin de {c}
            </button>
          ))}
        </div>
        {depuis === "droite" && mur && fiche.murs.find((m) => m.ref === mur)?.longueur.mm === null && (
          <p className="rounded-md bg-warning-doux px-3 py-2 text-sm text-warning">Depuis la droite : il faut d&apos;abord la longueur de ce mur.</p>
        )}
        <p className="text-sm text-muted-foreground">Ensuite, appuyez sur le bouton du ruban à chaque mesure : l&apos;écran avance tout seul ({etapesRafale(sorte, depuis).map((x) => x.libelle.toLowerCase()).join(", ")}).</p>
      </PanneauGuide>
    );
  }

  // ── 2. La rafale ──
  const etapes = etapesRafale(etat.sorte, etat.depuis);
  const courante = etapeCourante(etat);
  const fini = estTerminee(etat);
  const problemes = verifierRafale(etat, ctx);
  const sens = sensPossibles(etat.sorte);
  const ajoutable = peutAjouter(etat, ctx);
  const ajouter = () => {
    const el = versElement(etat, ref, ctx.longueurMm, reprendre?.note ?? null);
    if (!el) return;
    surAjouter(reprendre ? { ...reprendre, ...el } : el);
    if (reprendre || !continuer) return;
    // Rafale suivante sur le même mur : nouvelle référence, mêmes réglages.
    setAjoutees((n) => n + 1);
    setRef(uuid());
    setEtat(demarrerRafale(etat.murRef, etat.sorte, etat.depuis));
    setDernier(`${LIBELLE_SORTE[etat.sorte]} ajoutée au plan. Suivante : mesurez, ou fermez.`);
    signalRuban(true);
  };

  return (
    <PanneauGuide data="rafale" titre={`${LIBELLE_SORTE[etat.sorte]} · ${iMur >= 0 ? `${iMur + 1}. ${nomMur(fiche, iMur)}` : "Mur"}`}
      sousTitre={`Depuis le coin de ${etat.depuis}${ctx.longueurMm !== null ? ` · mur de ${afficherMesure(ctx.longueurMm, unite)}` : ""}${ajoutees ? ` · ${ajoutees} ajoutée${ajoutees > 1 ? "s" : ""}` : ""}`} surFermer={surFermer}
      pied={
        <div className="grid grid-cols-3 gap-2">
          <Button type="button" variant="outline" className="h-14 text-base" data-rafale-annuler disabled={!etat.historique.length} onClick={() => { setEtat(annulerEtape(etat)); setDernier("Dernière mesure annulée : reprenez-la."); }}><Undo2 className="h-5 w-5" /> Annuler</Button>
          {fini
            ? <Button type="button" className="col-span-2 h-14 text-base" data-rafale-ajouter disabled={!ajoutable} onClick={ajouter}><Plus className="h-5 w-5" /> {reprendre ? "Corriger sur le plan" : "Ajouter au plan"}</Button>
            : <Button type="button" variant="outline" className="col-span-2 h-14 text-base" data-rafale-passer disabled={!courante?.facultative} onClick={() => setEtat(passerEtape(etat))}><SkipForward className="h-5 w-5" /> Passer (facultatif)</Button>}
        </div>
      }>
      {/* Sorte : on peut se raviser en cours de route. */}
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" data-rafale-sorte-courante={etat.sorte}>
        {SORTES_OUVERTURE.map((s) => (
          <button key={s} type="button" data-rafale-sorte={s} onClick={() => setEtat(changerSorte(etat, s))}
            className={cn("h-14 shrink-0 rounded-full border px-4 text-base font-medium", etat.sorte === s ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>{LIBELLE_SORTE[s]}</button>
        ))}
      </div>

      {/* L'étape en cours, en très gros : on la lit de loin, le ruban à la main. */}
      <div className={cn("rounded-2xl border-2 p-4 text-center", fini ? "border-success-bord bg-success-doux" : "border-primary bg-primary/5")} data-rafale-etape={courante?.champ ?? "fini"} aria-live="polite">
        {courante ? (
          <>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">Étape {etapes.indexOf(courante) + 1} sur {etapes.length}{courante.facultative ? " · facultative" : ""}</p>
            <p className="text-3xl font-bold leading-tight">{courante.libelle}</p>
            <p className="mt-1 text-base text-muted-foreground">{courante.consigne}</p>
            <p className="mt-2 min-h-10 text-4xl font-bold tabular-nums text-primary">{enCours || "—"}</p>
          </>
        ) : (
          <p className="flex items-center justify-center gap-2 text-2xl font-bold text-success"><Check className="h-7 w-7" /> Tout est relevé</p>
        )}
        {dernier && <p className="mt-1 text-sm" data-rafale-dernier>{dernier}</p>}
      </div>

      {/* Résumé : toucher une ligne pour la reprendre. */}
      <ul className="divide-y rounded-lg border" data-rafale-resume>
        {etapes.map((x) => {
          const v = etat.valeurs[x.champ];
          const passee = etat.passees.includes(x.champ);
          const erreur = problemes.find((p) => p.champ === x.champ && p.gravite === "erreur");
          return (
            <li key={x.champ}>
              <button type="button" data-rafale-ligne={x.champ} onClick={() => setEtat(allerA(etat, x.champ))}
                className={cn("flex min-h-14 w-full items-center justify-between gap-2 px-3 text-left", courante?.champ === x.champ && "bg-primary/10")}>
                <span className="text-base">{x.libelle}</span>
                <span className={cn("text-lg font-semibold tabular-nums", v === undefined && !passee && "text-warning", erreur && "text-destructive")}>
                  {v !== undefined ? afficherMesure(v, unite) : passee ? "passé" : "à mesurer"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {sens.length > 0 && (
        <div className="space-y-2" data-rafale-sens>
          <p className="text-sm font-medium text-muted-foreground">Sens d&apos;ouverture (vu de l&apos;intérieur, face au mur)</p>
          <div className="grid grid-cols-2 gap-2">
            {sens.map((s) => (
              <button key={s} type="button" data-rafale-sens-choix={s} onClick={() => setEtat(choisirSens(etat, s))}
                className={cn("min-h-14 rounded-lg border px-3 text-left text-sm font-medium", etat.sens === s ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>{LIBELLE_SENS[s]}</button>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-2 text-sm" data-rafale-coin-courant={etat.depuis}>
        <span className="self-center text-muted-foreground">Compter depuis le coin</span>
        {(["gauche", "droite"] as const).map((c) => (
          <button key={c} type="button" onClick={() => setEtat(changerDepuis(etat, c))}
            className={cn("h-11 rounded-full border px-4", c === etat.depuis ? "border-primary bg-primary/10 font-semibold" : "")}>{c}</button>
        ))}
      </div>

      {problemes.length > 0 && (
        <ul className="space-y-1" data-rafale-problemes>
          {problemes.map((p) => (
            <li key={p.message} className={cn("rounded-md px-3 py-2 text-sm font-medium", p.gravite === "erreur" ? "bg-destructive-doux text-destructive" : "bg-warning-doux text-warning")}>{p.message}</li>
          ))}
        </ul>
      )}

      {courante && <PaveGuide uniteNue={uniteNue} etiquette={courante.libelle} zeroPermis={courante.champ === "distance" || courante.champ === "allege"} surValider={(mm) => recevoir({ id: uuid(), mm, source: "DOIGT" })} />}

      <Button type="button" variant="ghost" className="h-12 w-full" data-rafale-retour onClick={() => setEtat(null)} disabled={!!reprendre}><ArrowLeft className="h-4 w-4" /> Changer de mur</Button>
    </PanneauGuide>
  );
}
