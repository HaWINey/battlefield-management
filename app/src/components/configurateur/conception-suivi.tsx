"use client";

/**
 * « Votre conception » sur la page de suivi du client (I5) : la 3D de la version signée en LECTURE SEULE, encadrée
 * dans la page (vues, armoires qui s'ouvrent au toucher, jour / soir), un lien plein écran vers la conception de
 * référence et les choix en mots. Aucune route appelée, aucun prix : tout arrive dans les props.
 */

import { useMemo, useRef, useState } from "react";
import type { FiniCatalogueEntree } from "@/lib/configurateur-3d/materials/catalogue";
import { ROLES_FINIS, type Choix, type ConfigScene, type RoleFini } from "@/lib/configurateur-3d/scene/schema";
import { Vue3d, type Epingle, type Vue3dPoignee } from "./vue-3d";
import { FormulaireSignalement } from "./signaler-probleme";
import { libelleElement, type ElementTouche } from "@/lib/configurateur-3d/signalement";

interface Props {
  scene: ConfigScene;
  catalogue: FiniCatalogueEntree[];
  choix: Choix;
  recap: string[];
  /** Page plein écran (/conception/signee/…). */
  lien: string;
  mention: string;
  /** J2 : « Signaler un problème » (route publique du projet) ; absent = pas de bouton. */
  signalement?: { url: string; telephone?: string };
}

const bouton = "inline-flex min-h-10 items-center rounded-full border bg-card px-3.5 text-sm font-medium hover:border-primary hover:text-primary";

export function ConceptionSuivi({ scene, catalogue, choix, recap, lien, mention, signalement }: Props) {
  const vue = useRef<Vue3dPoignee>(null);
  // J2 : « pioche » = le prochain toucher dans la 3D choisit l'endroit ; « formulaire » = description + photos
  const [signaler, setSignaler] = useState<null | "pioche" | "formulaire">(null);
  const [touche, setTouche] = useState<Omit<ElementTouche, "libelle"> | null>(null);
  const epingles: Epingle[] = useMemo(() => (touche?.point ? [{ id: "signalement", numero: 1, point: touche.point, couleur: "#dc2626" }] : []), [touche]);
  const [armoires, setArmoires] = useState({ ouverts: 0, total: 0 });
  const [soir, setSoir] = useState(false);
  const vues = scene.vues.filter((v) => v.visibleClient !== false).slice(0, 4);
  return (
    <div className="space-y-3">
      <div className="relative h-[58vh] min-h-[320px] overflow-hidden rounded-lg border bg-muted" data-conception-3d>
        <Vue3d ref={vue} scene={scene} catalogue={catalogue} choix={choix} murs="auto" ambiance={soir ? "soir" : "jour"}
          ouvrirAuClic={signaler !== "pioche"} epingles={epingles}
          onClic={(p) => {
            if (signaler !== "pioche" || !p) return;
            setTouche({ module: p.module ?? null, zone: p.zone ?? null, role: p.role ?? ((ROLES_FINIS as readonly string[]).includes(p.materiau) ? (p.materiau as RoleFini) : null), ouvrant: p.ouvrant ?? null, point: p.point });
            setSignaler("formulaire");
          }}
          libelleSurvol={signaler === "pioche" ? () => "Touchez l'endroit du problème" : undefined}
          onOuverture={(ouverts, total) => setArmoires({ ouverts, total })} style={{ position: "absolute", inset: 0 }} />
        {signaler === "pioche" && (
          <div className="absolute inset-x-2 top-2 z-10 rounded-md bg-card/95 px-3 py-2 text-sm shadow" data-signalement-pioche>
            Touchez l&apos;endroit du problème dans la 3D (une porte, un tiroir, le comptoir…). <button type="button" className="underline" onClick={() => setSignaler("formulaire")}>Passer</button>
          </div>
        )}
        <div className="absolute bottom-2 right-2 z-10 flex flex-col items-end gap-1.5">
          {armoires.total > 0 && (
            <button type="button" className={bouton} aria-pressed={armoires.ouverts > 0} onClick={() => vue.current?.ouvrirTout(!armoires.ouverts)}>
              {armoires.ouverts ? "Tout fermer" : "Tout ouvrir"}
            </button>
          )}
          <button type="button" className={bouton} aria-pressed={soir} onClick={() => setSoir(!soir)}>{soir ? "☾ Soir" : "☀ Jour"}</button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {vues.map((v) => <button key={v.id} type="button" className={bouton} onClick={() => vue.current?.setVue(v)}>{v.titre}</button>)}
        <button type="button" className={bouton} onClick={() => vue.current?.recentrer()}>Recentrer</button>
        <a className={bouton} href={lien} target="_blank" rel="noreferrer">Plein écran et plan coté</a>
        {signalement && !signaler && <button type="button" className={bouton} onClick={() => { setTouche(null); setSignaler("pioche"); }} data-signaler>Signaler un problème</button>}
      </div>
      {signalement && signaler === "formulaire" && (
        <FormulaireSignalement url={signalement.url} telephone={signalement.telephone} element={touche} libelle={touche ? libelleElement(scene, touche) : null}
          onAnnuler={() => { setSignaler(null); setTouche(null); }} onRetoucher={() => setSignaler("pioche")} />
      )}
      <p className="text-xs text-muted-foreground">Glissez pour tourner, pincez pour zoomer, touchez une porte ou un tiroir pour l&apos;ouvrir.</p>
      {recap.length > 0 && (
        <details className="rounded-lg border bg-card p-4 text-sm">
          <summary className="cursor-pointer font-medium">Vos choix</summary>
          <ul className="mt-2 list-disc space-y-0.5 pl-5">{recap.map((l) => <li key={l}>{l}</li>)}</ul>
        </details>
      )}
      <p className="text-xs text-muted-foreground">{mention} Maquette d&apos;intention : les mesures prises sur place font foi.</p>
    </div>
  );
}
