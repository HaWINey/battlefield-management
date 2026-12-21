"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { chargerPlanche, enregistrerPlanche, reinitialiser } from "@/app/(app)/widgets/actions";
import { Tiroir, FermerTiroir } from "@/components/ui/tiroir";
import { confirmer } from "@/components/ui/confirmation";
import { LIBELLES_CATEGORIES, sansAccents } from "@/lib/widgets/aides";
import type { FicheWidget, WidgetCharge } from "@/lib/widgets/charger";
import type { OptionWidget, TailleWidget, WidgetPose } from "@/lib/widgets/types";
import { cn } from "@/lib/utils";
import { CarteWidget, GRILLE_TELEPHONE, GRILLE_WIDGETS } from "./carte";
import { RenduWidget } from "./rendu";

/**
 * Widgets (vague 18) — PLANCHE de la personne (client). Lecture : cartes rafraîchies selon `fraicheurS` quand la page est
 * visible. Mode « Modifier » (brouillon local, enregistré d'un coup) : ajouter depuis la galerie, retirer, taille,
 * monter / descendre (boutons), options, renommer, « Remettre par défaut ».
 */

type Ecran = "bureau" | "telephone";
const LIBELLE_TAILLE: Record<TailleWidget, string> = { petit: "Petit", moyen: "Moyen", grand: "Grand" };
const BOUTON = "inline-flex min-h-11 items-center justify-center rounded-md border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50";
const BOUTON_PRINCIPAL = "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50";

const nouvelleCle = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function Planche({
  ecran,
  initial,
  galerie,
  icones,
}: {
  ecran: Ecran;
  initial: { widgets: WidgetPose[]; charges: WidgetCharge[]; parDefaut: boolean };
  galerie: FicheWidget[];
  icones: Record<string, ReactNode>;
}) {
  const [widgets, setWidgets] = useState(initial.widgets);
  const [charges, setCharges] = useState(() => new Map(initial.charges.map((c) => [c.cle, c])));
  const [parDefaut, setParDefaut] = useState(initial.parDefaut);
  const [brouillon, setBrouillon] = useState<WidgetPose[] | null>(null);
  const [galerieOuverte, setGalerieOuverte] = useState(false);
  const [reglage, setReglage] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const fiches = useMemo(() => new Map(galerie.map((f) => [f.id, f])), [galerie]);
  const dernier = useRef(Date.now());

  const recharger = useCallback(async () => {
    const r = await chargerPlanche(ecran);
    if (!r.ok || !r.widgets || !r.charges) return;
    dernier.current = Date.now();
    setWidgets(r.widgets);
    setParDefaut(r.parDefaut === true);
    setCharges(new Map(r.charges.map((c) => [c.cle, c])));
  }, [ecran]);

  // Rafraîchissement : le plus court `fraicheurS` des widgets (30 s au moins), seulement page visible et hors modification.
  const periodeMs = useMemo(() => Math.max(30, Math.min(...[...charges.values()].map((c) => c.fraicheurS || 60), 600)) * 1000, [charges]);
  useEffect(() => {
    if (brouillon) return;
    const tic = () => {
      if (document.visibilityState === "visible" && Date.now() - dernier.current >= periodeMs) void recharger().catch(() => undefined);
    };
    const minuterie = setInterval(tic, 15_000);
    document.addEventListener("visibilitychange", tic);
    return () => {
      clearInterval(minuterie);
      document.removeEventListener("visibilitychange", tic);
    };
  }, [brouillon, periodeMs, recharger]);

  const liste = brouillon ?? widgets;
  const modifier = (f: (b: WidgetPose[]) => WidgetPose[]) => setBrouillon((b) => f(b ?? widgets));

  async function enregistrer() {
    if (!brouillon) return;
    setOccupe(true);
    setErreur(null);
    try {
      const r = await enregistrerPlanche(ecran, brouillon);
      if (!r.ok) return setErreur(r.error ?? "Enregistrement refusé.");
      setBrouillon(null);
      setReglage(null);
      await recharger();
    } catch {
      setErreur("Enregistrement impossible pour l'instant. Réessaie.");
    } finally {
      setOccupe(false);
    }
  }

  async function remettreParDefaut() {
    const ok = await confirmer({ titre: "Remettre par défaut ?", message: "Tes widgets et réglages de cet écran seront oubliés.", action: "Remettre par défaut", destructif: true });
    if (!ok) return;
    setOccupe(true);
    setErreur(null);
    try {
      const r = await reinitialiser(ecran);
      if (!r.ok) return setErreur(r.error ?? "Impossible de remettre par défaut.");
      setBrouillon(null);
      setReglage(null);
      await recharger();
    } catch {
      setErreur("Impossible pour l'instant. Réessaie.");
    } finally {
      setOccupe(false);
    }
  }

  function ajouter(f: FicheWidget) {
    const taille: TailleWidget = f.tailles.includes("moyen") ? "moyen" : f.tailles[0];
    modifier((b) => (b.length >= 40 ? b : [...b, { cle: nouvelleCle(), widgetId: f.id, taille, options: {} }]));
    setGalerieOuverte(false);
  }
  const deplacer = (i: number, d: -1 | 1) =>
    modifier((b) => {
      const j = i + d;
      if (j < 0 || j >= b.length) return b;
      const c = [...b];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
  const changer = (cle: string, p: Partial<WidgetPose>) => modifier((b) => b.map((w) => (w.cle === cle ? { ...w, ...p } : w)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {brouillon ? (
          <>
            <button type="button" className={BOUTON_PRINCIPAL} onClick={enregistrer} disabled={occupe}>Enregistrer</button>
            <button type="button" className={BOUTON} onClick={() => setGalerieOuverte(true)} disabled={occupe || brouillon.length >= 40}>+ Ajouter un widget</button>
            <button type="button" className={BOUTON} onClick={() => { setBrouillon(null); setReglage(null); setErreur(null); }} disabled={occupe}>Annuler</button>
            <button type="button" className={cn(BOUTON, "ml-auto")} onClick={remettreParDefaut} disabled={occupe}>Remettre par défaut</button>
          </>
        ) : (
          <>
            <button type="button" className={BOUTON} onClick={() => setBrouillon(widgets)}>Modifier</button>
            {parDefaut && <p className="text-xs text-muted-foreground">Planche par défaut de ton rôle : touche « Modifier » pour la personnaliser.</p>}
          </>
        )}
      </div>
      {erreur && <p role="alert" className="rounded-md border border-destructive-bord bg-destructive-doux p-3 text-sm text-destructive">{erreur}</p>}
      {brouillon && <p className="text-xs text-muted-foreground">{brouillon.length} / 40 widgets. Les données des nouveaux widgets s&apos;affichent après l&apos;enregistrement.</p>}

      {liste.length === 0 ? (
        <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Aucun widget. {brouillon ? "Ajoutes-en avec « + Ajouter un widget »." : "Touche « Modifier » pour en ajouter."}</p>
      ) : (
        <div className={ecran === "telephone" ? GRILLE_TELEPHONE : GRILLE_WIDGETS}>
          {liste.map((w, i) => {
            const fiche = fiches.get(w.widgetId);
            const charge = charges.get(w.cle);
            const titre = w.titre || fiche?.titre || charge?.titre || "Widget";
            const icone = icones[fiche?.icone ?? charge?.icone ?? ""];
            return (
              <CarteWidget
                key={w.cle}
                titre={titre}
                icone={icone}
                taille={w.taille}
                barre={
                  brouillon ? (
                    <BarreEdition
                      pose={w}
                      fiche={fiche}
                      premier={i === 0}
                      dernier={i === liste.length - 1}
                      onMonter={() => deplacer(i, -1)}
                      onDescendre={() => deplacer(i, 1)}
                      onRetirer={() => modifier((b) => b.filter((x) => x.cle !== w.cle))}
                      onTaille={(t) => changer(w.cle, { taille: t })}
                      ouvert={reglage === w.cle}
                      onRegler={() => setReglage(reglage === w.cle ? null : w.cle)}
                      onChanger={(p) => changer(w.cle, p)}
                    />
                  ) : undefined
                }
              >
                {charge && charge.widgetId === w.widgetId ? (
                  <RenduWidget donnees={charge.donnees} taille={w.taille} icones={icones} />
                ) : (
                  <p className="text-sm text-muted-foreground">{fiche?.description ?? "Enregistre pour voir les données."}</p>
                )}
              </CarteWidget>
            );
          })}
        </div>
      )}

      <Galerie ouvert={galerieOuverte} surChangement={setGalerieOuverte} galerie={galerie} icones={icones} onAjouter={ajouter} />
    </div>
  );
}

function BarreEdition(p: {
  pose: WidgetPose;
  fiche?: FicheWidget;
  premier: boolean;
  dernier: boolean;
  ouvert: boolean;
  onMonter: () => void;
  onDescendre: () => void;
  onRetirer: () => void;
  onTaille: (t: TailleWidget) => void;
  onRegler: () => void;
  onChanger: (p: Partial<WidgetPose>) => void;
}) {
  const petit = "inline-flex h-11 min-w-11 items-center justify-center rounded-md border px-2 text-sm hover:bg-muted disabled:opacity-40";
  return (
    <div className="mb-2 space-y-2 rounded-md border border-dashed p-2">
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" className={petit} onClick={p.onMonter} disabled={p.premier} aria-label="Monter">↑</button>
        <button type="button" className={petit} onClick={p.onDescendre} disabled={p.dernier} aria-label="Descendre">↓</button>
        {p.fiche && p.fiche.tailles.length > 1 && (
          <select className="h-11 rounded-md border bg-background px-2 text-sm" value={p.pose.taille} onChange={(e) => p.onTaille(e.target.value as TailleWidget)} aria-label="Taille">
            {p.fiche.tailles.map((t) => <option key={t} value={t}>{LIBELLE_TAILLE[t]}</option>)}
          </select>
        )}
        <button type="button" className={petit} onClick={p.onRegler} aria-expanded={p.ouvert}>Régler</button>
        <button type="button" className={cn(petit, "ml-auto text-destructive")} onClick={p.onRetirer}>Retirer</button>
      </div>
      {p.ouvert && <Reglages pose={p.pose} options={p.fiche?.options ?? []} onChanger={p.onChanger} />}
    </div>
  );
}

/** Formulaire généré depuis les `options` de la définition, plus le titre personnalisé. */
function Reglages({ pose, options, onChanger }: { pose: WidgetPose; options: OptionWidget[]; onChanger: (p: Partial<WidgetPose>) => void }) {
  const champ = "h-11 w-full rounded-md border bg-background px-2 text-sm";
  const poser = (cle: string, v: string | number | boolean | undefined) => {
    const o = { ...pose.options };
    if (v === undefined || v === "") delete o[cle];
    else o[cle] = v;
    onChanger({ options: o });
  };
  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium">
        Titre (facultatif)
        <input className={champ} maxLength={60} value={pose.titre ?? ""} onChange={(e) => onChanger({ titre: e.target.value || undefined })} />
      </label>
      {options.map((o) => {
        const v = pose.options[o.cle] ?? o.defaut;
        if (o.type === "bascule")
          return (
            <label key={o.cle} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="h-5 w-5" checked={v === true} onChange={(e) => poser(o.cle, e.target.checked)} />
              {o.libelle}
            </label>
          );
        return (
          <label key={o.cle} className="block text-xs font-medium">
            {o.libelle}
            {o.type === "choix" ? (
              <select className={champ} value={String(v)} onChange={(e) => poser(o.cle, e.target.value)}>
                {o.choix.map((c) => <option key={c.valeur} value={c.valeur}>{c.libelle}</option>)}
              </select>
            ) : o.type === "nombre" ? (
              <input
                type="number"
                inputMode="numeric"
                className={champ}
                min={o.min}
                max={o.max}
                value={String(v)}
                onChange={(e) => poser(o.cle, e.target.value === "" ? undefined : Number(e.target.value))}
              />
            ) : (
              <input className={champ} maxLength={o.max ?? 200} value={String(v)} onChange={(e) => poser(o.cle, e.target.value)} />
            )}
          </label>
        );
      })}
    </div>
  );
}

function Galerie({
  ouvert,
  surChangement,
  galerie,
  icones,
  onAjouter,
}: {
  ouvert: boolean;
  surChangement: (o: boolean) => void;
  galerie: FicheWidget[];
  icones: Record<string, ReactNode>;
  onAjouter: (f: FicheWidget) => void;
}) {
  const [texte, setTexte] = useState("");
  const [categorie, setCategorie] = useState<string>("");
  const categories = useMemo(() => [...new Set(galerie.map((f) => f.categorie))], [galerie]);
  const trouves = useMemo(() => {
    const mots = sansAccents(texte).split(/\s+/).filter(Boolean);
    return galerie.filter((f) => (!categorie || f.categorie === categorie) && mots.every((m) => sansAccents(`${f.titre} ${f.description}`).includes(m)));
  }, [galerie, texte, categorie]);
  const puce = (actif: boolean) => cn("min-h-11 shrink-0 rounded-full border px-3 text-sm", actif ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted");
  return (
    <Tiroir ouvert={ouvert} surChangement={surChangement} titre="Galerie de widgets" classePanneau="w-[26rem]">
      <div className="flex items-center gap-2 border-b p-3">
        <p className="flex-1 font-semibold">Galerie ({galerie.length})</p>
        <FermerTiroir className="inline-flex h-11 min-w-11 items-center justify-center rounded-md border text-sm hover:bg-muted">Fermer</FermerTiroir>
      </div>
      <div className="space-y-2 border-b p-3">
        <input
          type="search"
          className="h-11 w-full rounded-md border bg-background px-3 text-sm"
          placeholder="Chercher (ex. pointage, soumission)"
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          aria-label="Chercher un widget"
        />
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button type="button" className={puce(!categorie)} onClick={() => setCategorie("")}>Tous</button>
          {categories.map((c) => (
            <button key={c} type="button" className={puce(categorie === c)} onClick={() => setCategorie(c)}>{LIBELLES_CATEGORIES[c] ?? c}</button>
          ))}
        </div>
      </div>
      <ul className="flex-1 space-y-2 overflow-y-auto p-3">
        {trouves.map((f) => (
          <li key={f.id}>
            <button type="button" onClick={() => onAjouter(f)} className="flex w-full items-start gap-3 rounded-md border p-3 text-left hover:bg-muted">
              <span className="mt-0.5 shrink-0 text-muted-foreground">{icones[f.icone] ?? <span className="inline-block h-4 w-4 rounded-sm border-2 border-current opacity-60" aria-hidden />}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{f.titre}</span>
                <span className="block text-xs text-muted-foreground">{f.description}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{LIBELLES_CATEGORIES[f.categorie] ?? f.categorie} · {f.tailles.map((t) => LIBELLE_TAILLE[t]).join(", ")}</span>
              </span>
              <span className="shrink-0 text-sm font-medium text-primary">Ajouter</span>
            </button>
          </li>
        ))}
        {trouves.length === 0 && <li className="text-sm text-muted-foreground">Aucun widget ne correspond.</li>}
      </ul>
    </Tiroir>
  );
}
