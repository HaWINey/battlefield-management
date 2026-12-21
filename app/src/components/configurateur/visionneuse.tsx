"use client";

/**
 * Visionneuse 3D en LECTURE SEULE (lien sous-traitant H1, conception de référence signée I1) : la scène et ses choix
 * figés, les vues, le plan 2D coté, jour / soir, visite, ouvrir les armoires. Aucun choix à faire, aucune note, aucun
 * envoi, aucun suivi : la page n'appelle AUCUNE route (tout arrive dans les props).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { mesurer, type Point3 } from "@/lib/configurateur-3d/mesure";
import type { Pioche } from "@/lib/configurateur-3d/rendu/moteur";
import type { FiniCatalogueEntree } from "@/lib/configurateur-3d/materials/catalogue";
import { planSvg } from "@/lib/configurateur-3d/plan-svg";
import type { Choix, ConfigScene } from "@/lib/configurateur-3d/scene/schema";
import { Vue3d, type Vue3dPoignee } from "./vue-3d";
import type { MarqueClient } from "./page-client";
import { SelecteurPlan } from "./selecteur-plan";
import s from "./configurateur.module.css";

interface Props {
  scene: ConfigScene;
  catalogue: FiniCatalogueEntree[];
  choix: Choix;
  marque: MarqueClient;
  /** Récapitulatif des choix (une ligne par élément). */
  recap: string[];
  /** Titre du panneau (« Ce qui est prévu »). */
  titreRecap: string;
  /** Texte sous le récapitulatif (ex. « Version 7, signée le … »). */
  mention?: string | null;
  /** Ouvrir sur le plan 2D (sous-traitant). */
  planDabord?: boolean;
  /**
   * Vue TERRAIN (I2, équipe sur le chantier, iPhone) : gros boutons, outil de mesure entre deux points, onglets
   * « Spécifications » (par spécialité) et « Caissons » dans le panneau. Absent = rendu d'avant (client, sous-traitant).
   */
  terrain?: {
    sections: { cle: string; titre: string; lignes: string[] }[];
    caissons: { zone: string; type: string; largeur: number; hauteur: number; profondeur: number; vitree: boolean; nombre: number }[];
    retour?: { href: string; libelle: string } | null;
  } | null;
}

type OngletTerrain = "choix" | "specs" | "caissons";
const ZONES_CAISSONS: Record<string, string> = { haut: "Haut", bas: "Bas", ilot: "Îlot" };
const po = (n: number) => `${n.toLocaleString("fr-CA", { maximumFractionDigits: 1 })}`;

export function VisionneuseConfigurateur({ scene, catalogue, choix, marque, recap, titreRecap, mention, planDabord, terrain }: Props) {
  const vue = useRef<Vue3dPoignee>(null);
  const [plan, setPlan] = useState(!!planDabord);
  const [soir, setSoir] = useState(false);
  const [visite, setVisite] = useState(false);
  const [armoires, setArmoires] = useState({ ouverts: 0, total: 0 });
  const [panneau, setPanneau] = useState(!terrain);
  const [onglet, setOnglet] = useState<OngletTerrain>("specs");
  // Mesure (terrain) : deux points touchés dans la 3D, ligne dessinée par-dessus (reprojetée à chaque image)
  const [mesure, setMesure] = useState(false);
  const [points, setPoints] = useState<Point3[]>([]);
  const calque = useRef<SVGSVGElement>(null);
  const resultat = points.length === 2 ? mesurer(points[0], points[1]) : null;
  useEffect(() => {
    if (points.length !== 2) return;
    let id = 0;
    const tour = () => {
      const m = vue.current?.moteur();
      if (m && calque.current) {
        const a = m.projeter(points[0]), b = m.projeter(points[1]);
        calque.current.querySelectorAll("line").forEach((l) => { l.setAttribute("x1", String(a.x)); l.setAttribute("y1", String(a.y)); l.setAttribute("x2", String(b.x)); l.setAttribute("y2", String(b.y)); });
      }
      id = requestAnimationFrame(tour);
    };
    id = requestAnimationFrame(tour);
    return () => cancelAnimationFrame(id);
  }, [points]);
  const surClic = (p: Pioche | null) => {
    if (!mesure || !p) return;
    setPoints((l) => (l.length >= 2 ? [p.point] : [...l, p.point]));
  };
  const effacer = () => setPoints([]);
  const epingles = useMemo(() => points.map((pt, i) => ({ id: `m${i}`, numero: i + 1, point: pt, couleur: "#1a1718" })), [points]);
  // plan 2D : vue d'ensemble ou une pièce
  const [planPiece, setPlanPiece] = useState<string | null>(null);
  const svgPlan = useMemo(() => (plan ? planSvg(scene, choix, { client: true, catalogue, largeurPx: 1100, piece: planPiece }) : ""), [plan, scene, choix, catalogue, planPiece]);
  const repete = useRef<ReturnType<typeof setInterval> | null>(null);
  const appui = (avant: number, tourner: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      vue.current?.deplacer(avant, 0, tourner);
      if (repete.current) clearInterval(repete.current);
      repete.current = setInterval(() => vue.current?.deplacer(avant, 0, tourner), 50);
    },
    onPointerUp: () => { if (repete.current) clearInterval(repete.current); repete.current = null; },
    onPointerCancel: () => { if (repete.current) clearInterval(repete.current); repete.current = null; },
  });
  const style = {
    "--cfg-ink": marque.couleurs.ink, "--cfg-bg": marque.couleurs.bg, "--cfg-accent": marque.couleurs.accent,
    "--cfg-accent-l": marque.couleurs.accentLeger, "--cfg-line": marque.couleurs.ligne, "--cfg-mute": marque.couleurs.attenue,
    "--tiroir-h": panneau ? "34dvh" : "0dvh",
    ...(marque.police ? { "--cfg-police": marque.police } : {}),
  } as React.CSSProperties;
  const vues = scene.vues.filter((v) => v.visibleClient !== false).slice(0, 5);

  return (
    <div className={`${s.page} ${terrain ? s.terrain : ""}`} style={style} data-visionneuse data-terrain={terrain ? "" : undefined}>
      <header className={s.entete}>
        <div className={s.marque}>
          {terrain?.retour && <a className={s.retour} href={terrain.retour.href} aria-label={terrain.retour.libelle} title={terrain.retour.libelle}>←</a>}
          {marque.logoSvg ? (
            <svg viewBox={marque.logoSvg.viewBox} className={s.logoSvg} fill="currentColor" role="img" aria-label={marque.nom} dangerouslySetInnerHTML={{ __html: marque.logoSvg.svg }} />
          ) : marque.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo servi par /api/marque (taille inconnue)
            <img className={s.logoImg} src={marque.logoUrl} alt={marque.nom} />
          ) : <span className={s.logo}>{marque.logoTexte ?? marque.nom}</span>}
          <span className={s.barre} />
          <div>
            <div className={s.kick}>{scene.client.sousTitre ?? "Conception 3D"}</div>
            <h1 className={s.titre}>{scene.client.titre}</h1>
          </div>
        </div>
        <div className={s.vues}>
          {vues.map((v) => <button key={v.id} type="button" onClick={() => { setPlan(false); vue.current?.setVue(v); }}>{v.titre}</button>)}
          <button type="button" className={`${s.outil} ${plan ? s.on : ""}`} aria-pressed={plan} onClick={() => setPlan(!plan)}>Plan 2D coté</button>
          <button type="button" className={`${s.outil} ${panneau ? s.on : ""}`} aria-pressed={panneau} onClick={() => setPanneau(!panneau)}>{terrain ? "Fiche technique" : titreRecap}</button>
        </div>
      </header>
      <div className={s.corps}>
        <div className={s.scene}>
          <Vue3d ref={vue} scene={scene} catalogue={catalogue} choix={choix} murs="auto" ambiance={soir ? "soir" : "jour"}
            onClic={surClic} ouvrirAuClic={!mesure}
            epingles={epingles}
            onVisite={setVisite} onOuverture={(ouverts, total) => setArmoires({ ouverts, total })} style={{ position: "absolute", inset: 0 }}
            libelleSurvol={(p) => (p.zone ? scene.zones.find((x) => x.id === p.zone)?.titre ?? null : null)} />
          {points.length === 2 && !plan && (
            <svg ref={calque} className={s.mesureCalque} aria-hidden>
              <line stroke="#fff" strokeWidth={7} strokeLinecap="round" />
              <line stroke="#1a1718" strokeWidth={3} strokeDasharray="8 6" strokeLinecap="round" />
            </svg>
          )}
          {mesure && !plan && (
            <div className={s.mesureBandeau} role="status" data-mesure>
              {resultat ? <span><b>{resultat.texte}</b>{resultat.detail && <small>{resultat.detail}</small>}</span>
                : <span>{points.length ? "Touchez le 2e point" : "Touchez le 1er point"}</span>}
              {points.length > 0 && <button type="button" onClick={effacer}>Effacer</button>}
            </div>
          )}
          {plan && (
            <div className={s.planCadre}>
              <SelecteurPlan scene={scene} piece={planPiece} onPiece={setPlanPiece} />
              <div className={s.planDessin} dangerouslySetInnerHTML={{ __html: svgPlan }} />
            </div>
          )}
          <div className={s.flotte}>
            <button type="button" className={`${s.outil} ${soir ? s.on : ""}`} aria-pressed={soir} onClick={() => setSoir(!soir)}>{soir ? "☾ Soir" : "☀ Jour"}</button>
            <button type="button" className={`${s.outil} ${visite ? s.on : ""}`} aria-pressed={visite} title="Marcher dans la pièce à hauteur d'yeux"
              onClick={() => { setPlan(false); vue.current?.visite(!visite); }}>{visite ? "Quitter la visite" : "Visite"}</button>
            <button type="button" className={s.outil} onClick={() => { setPlan(false); vue.current?.recentrer(); }}>Recentrer</button>
            {terrain && (
              <button type="button" className={`${s.outil} ${mesure ? s.on : ""}`} aria-pressed={mesure} title="Touchez deux points dans la 3D pour mesurer la distance"
                onClick={() => { setPlan(false); setMesure(!mesure); setPoints([]); }}>{mesure ? "Fin de la mesure" : "Mesurer"}</button>
            )}
            {armoires.total > 0 && (
              <button type="button" className={`${s.outil} ${armoires.ouverts ? s.on : ""}`} aria-pressed={armoires.ouverts > 0} title="Ouvre les portes, les tiroirs et les électroménagers. Vous pouvez aussi en toucher un."
                onClick={() => { setPlan(false); vue.current?.ouvrirTout(!armoires.ouverts); }}>{armoires.ouverts ? "Tout fermer" : "Tout ouvrir"}</button>
            )}
          </div>
          {visite ? (
            <>
              <div className={s.bandeauVisite}>Visite : glissez pour regarder autour, flèches pour marcher<button type="button" onClick={() => vue.current?.visite(false)}>Quitter</button></div>
              <div className={s.pave} aria-label="Marcher">
                <button type="button" className={s.haut} aria-label="Avancer" {...appui(4, 0)}>↑</button>
                <button type="button" className={s.gauche} aria-label="Tourner à gauche" {...appui(0, 0.05)}>↺</button>
                <button type="button" className={s.bas} aria-label="Reculer" {...appui(-4, 0)}>↓</button>
                <button type="button" className={s.droite} aria-label="Tourner à droite" {...appui(0, -0.05)}>↻</button>
              </div>
            </>
          ) : <div className={s.astuce}>{mesure ? "Mesure : touchez deux points (murs, comptoirs, armoires)" : "Glissez pour tourner · pincez ou molette pour zoomer · touchez une porte pour l'ouvrir"}</div>}
        </div>
        {panneau && (
          <aside className={`${s.panneau} ${s.tiroir}`} aria-label={titreRecap}>
            {terrain ? (
              <div className={s.onglets} role="tablist">
                {([["specs", "Spécifications"], ["caissons", `Caissons (${terrain.caissons.reduce((n, c) => n + c.nombre, 0)})`], ["choix", titreRecap]] as [OngletTerrain, string][]).map(([o, l]) => (
                  <button key={o} type="button" role="tab" aria-selected={onglet === o} className={onglet === o ? s.on : ""} onClick={() => setOnglet(o)}>{l}</button>
                ))}
              </div>
            ) : <h3 style={{ margin: "4px 0 10px", fontSize: 15 }}>{titreRecap}</h3>}
            {terrain && onglet === "specs" && (
              <div className={s.specs} data-specifications>
                {terrain.sections.length ? terrain.sections.map((sec) => (
                  <section key={sec.cle}><h4>{sec.titre}</h4><ul>{sec.lignes.map((l, i) => <li key={i}>{l.replace(/^\s*[·-]\s*/, "")}</li>)}</ul></section>
                )) : <p className={s.note}>Aucune spécification tirée de la 3D.</p>}
              </div>
            )}
            {terrain && onglet === "caissons" && (
              <div className={s.caissons} data-caissons>
                {terrain.caissons.length ? terrain.caissons.map((c, i) => (
                  <div key={i}>
                    <b>{ZONES_CAISSONS[c.zone] ?? c.zone} · {c.type}{c.vitree ? " (vitrée)" : ""}</b><b>× {c.nombre}</b>
                    <span>{po(c.largeur)} × {po(c.hauteur)} × {po(c.profondeur)} po (L × H × P)</span>
                  </div>
                )) : <p className={s.note}>Aucun caisson dans cette conception.</p>}
              </div>
            )}
            {(!terrain || onglet === "choix") && (recap.length ? <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>{recap.map((l) => <li key={l}>{l}</li>)}</ul> : <p className={s.note}>Aucun choix particulier.</p>)}
            {mention && <p className={s.fin}>{mention}</p>}
            <p className={s.fin}>Maquette d&apos;intention : couleurs et proportions approximatives ; les mesures prises sur place font foi.</p>
          </aside>
        )}
      </div>
      <footer className={s.pied}>
        <span>{marque.pied}</span>
        <span>Lecture seule</span>
      </footer>
    </div>
  );
}
