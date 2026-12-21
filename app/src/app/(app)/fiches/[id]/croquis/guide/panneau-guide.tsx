"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DELAI_APPAREIL_MS, lireRuban, type UniteNue } from "@/lib/fiches/ruban";
import { signalRuban, useEcouteRuban } from "../ruban";

/**
 * Panneau plein écran du relevé guidé (iPad et téléphone). Rendu dans <body> par un portail : un élément
 * `position: fixed` dans un parent animé serait mal placé (piège connu du CRM).
 */
export function PanneauGuide({ titre, sousTitre, surFermer, children, pied, data }: {
  titre: string;
  sousTitre?: string;
  surFermer: () => void;
  children: React.ReactNode;
  /** Barre d'actions collée en bas (gros boutons). */
  pied?: React.ReactNode;
  /** Valeur de l'attribut data-guide (repère pour les essais). */
  data: string;
}) {
  const [monte, setMonte] = useState(false);
  useEffect(() => { setMonte(true); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape" && !(e.target instanceof HTMLInputElement)) surFermer(); };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [surFermer]);
  if (!monte) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-background" role="dialog" aria-modal="true" aria-label={titre} data-guide={data}>
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{titre}</p>
          {sousTitre && <p className="truncate text-sm text-muted-foreground">{sousTitre}</p>}
        </div>
        <Button type="button" variant="outline" className="h-14 w-14 shrink-0" aria-label="Fermer" data-guide-fermer onClick={surFermer}><X className="h-6 w-6" /></Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="mx-auto max-w-2xl space-y-3">{children}</div>
      </div>
      {pied && <div className="border-t bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"><div className="mx-auto max-w-2xl">{pied}</div></div>}
    </div>,
    document.body,
  );
}

/** Mesure envoyée à un composant du guide par l'écran parent (ruban écouté ailleurs, pavé…). */
export interface MesureRecue {
  /** Change à chaque nouvelle mesure (compteur ou UUID) : la même valeur deux fois de suite compte deux fois. */
  id: string | number;
  mm: number;
  source?: "RUBAN" | "LASER" | "DOIGT";
  texteBrut?: string | null;
}

/**
 * Mesures du guide, de deux sources au choix :
 *  - `mesureRecue` : l'écran parent pousse chaque mesure (un nouvel `id` = une nouvelle mesure ; celle déjà
 *    présente à l'ouverture est ignorée, elle appartenait à autre chose) ;
 *  - `ecouterRuban` : le composant écoute lui-même le ruban en mode clavier (le parent coupe alors la sienne).
 */
export function useMesuresGuide({ mesureRecue, ecouterRuban = false, uniteNue, surMesure }: {
  mesureRecue?: MesureRecue | null;
  ecouterRuban?: boolean;
  uniteNue: UniteNue;
  surMesure: (m: MesureRecue) => void;
}) {
  const rappel = useRef(surMesure); rappel.current = surMesure;
  const vue = useRef<string | number | null>(mesureRecue?.id ?? null);
  useEffect(() => {
    if (!mesureRecue || mesureRecue.id === vue.current) return;
    vue.current = mesureRecue.id;
    rappel.current(mesureRecue);
  }, [mesureRecue]);
  const [enCours, setEnCours] = useState("");
  useEcouteRuban(ecouterRuban, (f) => {
    const l = lireRuban(f.brut, uniteNue);
    if (!l) { signalRuban(false); toast.error(`Mesure illisible (« ${f.brut.slice(0, 14)} ») : rien n'est changé.`); return; }
    rappel.current({ id: uuid(), mm: l.mm, source: f.appareil ? "RUBAN" : "DOIGT", texteBrut: f.brut });
  }, setEnCours);
  return { enCours };
}

/** Pavé de secours : on tape la mesure (12' 7 1/2", 151 1/2, 383 cm…). Le ruban peut aussi y taper. */
export function PaveGuide({ surValider, uniteNue, etiquette = "Mesure", zeroPermis = false }: {
  surValider: (mm: number) => void;
  uniteNue: UniteNue;
  etiquette?: string;
  zeroPermis?: boolean;
}) {
  const [texte, setTexte] = useState("");
  // Comme le pavé du croquis : tapé à la vitesse d'un appareil = le ruban (nombre nu lu dans son unité) ;
  // tapé au doigt = un nombre nu est en pouces (habitude du chantier).
  const instants = useRef<number[]>([]);
  const parAppareil = () => { const t = instants.current; return t.length >= 2 && (t[t.length - 1] - t[0]) / (t.length - 1) <= DELAI_APPAREIL_MS; };
  const zero = zeroPermis && /^\s*0+(?:[.,]0*)?\s*("|po|cm|mm|m|')?\s*$/i.test(texte);
  const lue = zero ? { mm: 0 } : texte.trim() ? lireRuban(texte, parAppareil() ? uniteNue : "po") : null;
  const valider = () => { if (!lue) return; surValider(lue.mm); setTexte(""); instants.current = []; };
  return (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); valider(); }} data-guide-pave>
      <Input aria-label={etiquette} inputMode="text" autoComplete="off" placeholder={`${etiquette} : 12' 7 1/2"`} className="h-14 flex-1 text-lg tabular-nums" value={texte}
        onKeyDown={(e) => { if (e.key.length === 1) instants.current = texte ? [...instants.current, e.timeStamp].slice(-40) : [e.timeStamp]; }}
        onChange={(e) => setTexte(e.target.value)} />
      <Button type="submit" className="h-14 px-5 text-base" disabled={!lue}><Check className="h-5 w-5" /> Valider</Button>
    </form>
  );
}

/** UUID v4 : crypto.randomUUID n'existe qu'en https ; getRandomValues existe partout. */
export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const o = crypto.getRandomValues(new Uint8Array(16));
  o[6] = (o[6] & 0x0f) | 0x40;
  o[8] = (o[8] & 0x3f) | 0x80;
  const h = Array.from(o, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
