"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Check, Radio, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { afficherMesure } from "@/lib/fiches/mesure-libre";
import { lireRuban, UNITES_NUES, type FrappeFinie, type UniteNue } from "@/lib/fiches/ruban";
import { envoyerJournal, garderReglagesRuban, lireReglagesRuban, noterPrise, signalRuban, useEcouteRuban } from "../[id]/croquis/ruban";

interface Recu { brut: string; appareil: boolean; mm: number | null; lu: string | null; uniteSupposee: boolean; le: string }

const ETAPES: { titre: string; texte: string }[] = [
  { titre: "1. Mettre le ruban en mode clavier", texte: "Sur le ruban : menu → BT MODE → Keyboard. Dans ce mode, il ne parle plus à l'application BOLDR ; on revient au mode App par le même menu." },
  { titre: "2. Régler la fin de frappe", texte: "Menu → KBD ENDING → Enter. Clavier du ruban : US. Unité conseillée : pieds-pouces en fractions, ou millimètres." },
  { titre: "3. Jumeler avec le téléphone ou l'iPad", texte: "Réglages → Bluetooth : choisir l'appareil dont le nom finit par [HID]. Sur iPhone et iPad, le clavier à l'écran disparaît tant que le ruban est branché : c'est normal, le pavé du croquis le remplace." },
  { titre: "4. Essayer ici", texte: "Tirez la lame (ou visez au laser) et appuyez sur le bouton d'enregistrement du ruban : la mesure doit paraître ci-dessous, en gros." },
];

/** Écran d'essai : montre tel quel ce que le ruban tape, et comment le CRM le lit. */
export function EssaiRuban() {
  const [uniteNue, setUniteNue] = useState<UniteNue>("po");
  const [recus, setRecus] = useState<Recu[]>([]);
  const [enCours, setEnCours] = useState("");
  useEffect(() => { setUniteNue(lireReglagesRuban().uniteNue); void envoyerJournal(null); }, []);

  const recevoir = (f: FrappeFinie) => {
    const l = lireRuban(f.brut, uniteNue);
    signalRuban(l !== null);
    setRecus((r) => [{ brut: f.brut, appareil: f.appareil, mm: l?.mm ?? null, lu: l ? `${afficherMesure(l.mm, "pi-po")} · ${afficherMesure(l.mm, "cm")}` : null, uniteSupposee: l?.uniteSupposee ?? false, le: new Date().toLocaleTimeString("fr-CA") }, ...r].slice(0, 30));
    // Gardé au journal (cible « essai ») : sert à connaître le format réel de l'appareil.
    noterPrise(null, { cible: "essai", mm: l?.mm ?? null, texteBrut: f.brut, source: f.appareil ? "RUBAN" : "DOIGT", suite: l ? "ESSAI" : "ILLISIBLE" });
    void envoyerJournal(null);
  };
  useEcouteRuban(true, recevoir, setEnCours);
  const dernier = recus[0];

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24" data-essai-ruban>
      <button type="button" onClick={() => window.history.back()} className="inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Retour</button>
      <h1 className="flex items-center gap-2 text-2xl font-bold"><Radio className="h-6 w-6 text-primary" /> Ruban Bluetooth</h1>

      <div data-essai-recu={dernier ? (dernier.mm !== null ? "ok" : "refus") : "rien"}
        className={cn("rounded-2xl border-2 p-4 text-center", !dernier && "border-dashed", dernier?.mm != null && "border-success-bord bg-success-doux", dernier && dernier.mm === null && "border-destructive-bord bg-destructive-doux")}>
        <p className="text-sm font-medium text-muted-foreground">{enCours ? "Réception…" : dernier ? "Dernière mesure reçue" : "En attente du ruban : appuyez sur son bouton"}</p>
        <p className="min-h-16 break-all font-mono text-5xl font-bold leading-tight">{enCours || dernier?.brut || "—"}</p>
        {dernier && !enCours && (
          <p className={cn("mt-1 flex items-center justify-center gap-1 text-lg font-semibold", dernier.mm === null ? "text-destructive" : "text-success")}>
            {dernier.mm === null ? <><X className="h-5 w-5" /> Illisible pour le CRM</> : <><Check className="h-5 w-5" /> Lu : {dernier.lu}</>}
          </p>
        )}
        {dernier && dernier.mm !== null && dernier.uniteSupposee && !enCours && <p className="text-sm text-muted-foreground">Aucune unité reçue : lu selon le réglage ci-dessous.</p>}
        {dernier && !dernier.appareil && !enCours && <p className="text-sm text-muted-foreground">Tapé lentement : reconnu comme un clavier ordinaire, pas comme le ruban.</p>}
      </div>

      <label className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
        <span><span className="font-medium">Un nombre reçu sans unité vaut</span><span className="block text-sm text-muted-foreground">À régler comme l&apos;unité affichée sur le ruban.</span></span>
        <select data-ruban-unite-nue className="h-12 rounded-md border bg-background px-3 text-base font-medium" value={uniteNue} onChange={(e) => { const u = e.target.value as UniteNue; setUniteNue(u); garderReglagesRuban({ uniteNue: u }); }}>
          {UNITES_NUES.map((u) => <option key={u.v} value={u.v}>des {u.libelle}</option>)}
        </select>
      </label>

      <ol className="space-y-2">
        {ETAPES.map((e) => (
          <li key={e.titre} className="rounded-lg border p-3"><p className="font-semibold">{e.titre}</p><p className="text-sm text-muted-foreground">{e.texte}</p></li>
        ))}
      </ol>

      <div className="rounded-lg border p-3">
        <p className="font-semibold">Si rien ne paraît</p>
        <p className="text-sm text-muted-foreground">Touchez ce champ puis appuyez sur le bouton du ruban : si la mesure s&apos;y écrit, le ruban est bien branché.</p>
        <input data-essai-champ type="text" inputMode="none" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="Touchez ici, puis mesurez"
          className="mt-2 h-14 w-full rounded-md border bg-background px-3 font-mono text-xl"
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Tab") return;
            e.preventDefault();
            const brut = e.currentTarget.value.trim();
            e.currentTarget.value = "";
            if (brut) recevoir({ brut, appareil: true });
          }} />
      </div>

      {recus.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="font-semibold">Reçues pendant cet essai</p>
            <Button type="button" variant="outline" className="h-11" onClick={() => setRecus([])}><Trash2 className="h-4 w-4" /> Vider</Button>
          </div>
          <ul className="divide-y rounded-lg border" data-essai-liste>
            {recus.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="break-all font-mono text-lg">{r.brut}</span>
                <span className={cn("shrink-0 text-right text-sm", r.mm === null ? "text-destructive" : "text-muted-foreground")}>{r.lu ?? "illisible"}<span className="block text-xs">{r.le}{r.appareil ? " · ruban" : " · clavier"}</span></span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">Ces essais sont gardés au journal : ils servent à ajuster le lecteur au format exact de votre ruban.</p>
        </div>
      )}
    </div>
  );
}
