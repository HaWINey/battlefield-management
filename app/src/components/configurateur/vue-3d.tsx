"use client";

/**
 * Vue 3D du configurateur (React). Charge le moteur three.js en différé (jamais dans le bundle serveur) et
 * expose une poignée : capture, vues, pioche, projection des notes.
 */

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { FiniCatalogueEntree } from "@/lib/configurateur-3d/materials/catalogue";
import type { Choix, ConfigScene, ModeMurs, Vue } from "@/lib/configurateur-3d/scene/schema";
import type { Ambiance, CibleCadrage, Glisseur, MoteurConfigurateur, Pioche, PointEcran } from "@/lib/configurateur-3d/rendu/moteur";
import type { Cote, Regard } from "@/lib/configurateur-3d/scene/mesures";

export interface Epingle {
  id: string;
  numero: number;
  point: [number, number, number];
  texte?: string;
  statut?: "OUVERTE" | "APPLIQUEE" | "REJETEE";
  /** Couleur de la pastille (sinon : selon le statut). Ex. notes du client dans l'éditeur. */
  couleur?: string;
}

export interface Vue3dPoignee {
  capturer(opts?: { legende?: string }): Promise<Blob | null>;
  setVue(v: Vue | string): void;
  cadrerSur(c: CibleCadrage): void;
  /** Gros plan sur un détail (style ou rôle) ; faux s'il n'y a rien à montrer de près. */
  cadrerDetail(q: { style?: string; role?: string }, opts?: { basLibre?: number }): boolean;
  recentrer(): void;
  presentation(actif: boolean): void;
  /** Visite à hauteur d'yeux. */
  visite(actif: boolean): void;
  deplacer(avant: number, cote?: number, tourner?: number): void;
  vueCourante(): ReturnType<MoteurConfigurateur["vueCourante"]> | null;
  /** Ouvre ou ferme toutes les portes et tous les tiroirs. */
  ouvrirTout(ouvert: boolean): void;
  moteur(): MoteurConfigurateur | null;
}

interface Props {
  scene: ConfigScene;
  catalogue: FiniCatalogueEntree[];
  choix?: Partial<Choix>;
  realiste?: boolean;
  murs?: ModeMurs;
  /** Zone à mettre en surbrillance. */
  surligne?: string | null;
  epingles?: Epingle[];
  onClic?: (p: Pioche | null) => void;
  /** Libellé au survol (null = pas d'info-bulle). */
  libelleSurvol?: (p: Pioche) => string | null;
  className?: string;
  style?: React.CSSProperties;
  fond?: string;
  ambiance?: Ambiance;
  /** La caméra va vers ce qui change (option, fini, mur). */
  suivre?: boolean;
  /** La caméra vient de faire un gros plan sur un détail (« Suivre ») : la page peut baisser son tiroir. */
  onGrosPlan?: (c: CibleCadrage) => void;
  /** Pixels cachés en bas de la 3D pendant un gros plan (tiroir du cellulaire, barre d'outils) : l'objet est centré au-dessus. */
  basLibre?: number;
  occlusion?: boolean;
  /** Rotation lente à l'ouverture (s'arrête au premier geste). */
  presentation?: boolean;
  /** Image montrée pendant le chargement de la 3D (capture de la première vue). */
  apercu?: string | null;
  /** Entrée ou sortie de la visite à hauteur d'yeux (bouton, Échap, changement de vue). */
  onVisite?: (actif: boolean) => void;
  /** Un clic sur une porte ou un tiroir l'ouvre / le ferme (défaut vrai ; faux en mode « Poser une note »). */
  ouvrirAuClic?: boolean;
  /** Portes et tiroirs ouverts / total de la scène (après chaque changement). */
  onOuverture?: (ouverts: number, total: number) => void;
  /**
   * Cotes dessinées PAR-DESSUS la 3D (calque HTML : jamais dans les captures ni l'image réaliste), recalculées à
   * chaque mouvement de caméra. null = aucune.
   */
  cotes?: ((r: Regard) => Cote[]) | null;
  /** Glisser-déposer (éditeur, onglet Mesures) ; null = la souris tourne la caméra. */
  glisseur?: Glisseur | null;
}

interface CoteEcran { a: PointEcran; b: PointEcran; c: Cote }

/** Lignes de cote et étiquettes en pieds-pouces (SVG au-dessus du canevas). */
function CalqueCotes({ cotes }: { cotes: CoteEcran[] }) {
  if (!cotes.length) return null;
  const couleur = (c: Cote) => (c.erreur ? "#dc2626" : c.genre === "contour" ? "#e0245e" : c.genre === "glisse" ? "#2563eb" : c.genre === "mur" ? "#1a1718" : "#7a2a48");
  return (
    <svg data-cotes style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 3, overflow: "visible" }}>
      {cotes.map(({ a, b, c }, i) => {
        const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
        const nx = (-dy / L) * 5, ny = (dx / L) * 5;
        const coul = couleur(c);
        return (
          <g key={i}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={coul} strokeWidth={c.genre === "contour" ? 2 : 1.4} strokeDasharray={c.genre === "contour" ? "5 3" : undefined} />
            {c.genre !== "contour" && <>
              <line x1={a.x - nx} y1={a.y - ny} x2={a.x + nx} y2={a.y + ny} stroke={coul} strokeWidth={1.4} />
              <line x1={b.x - nx} y1={b.y - ny} x2={b.x + nx} y2={b.y + ny} stroke={coul} strokeWidth={1.4} />
            </>}
          </g>
        );
      })}
      {cotes.filter(({ c }) => c.texte).map(({ a, b, c }, i) => {
        const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, w = c.texte.length * 6.4 + 10;
        return (
          <g key={`t${i}`} transform={`translate(${x},${y})`}>
            <rect x={-w / 2} y={-9} width={w} height={18} rx={4} fill={c.erreur ? "#dc2626" : c.genre === "glisse" ? "#2563eb" : "#fffffff0"} stroke={c.erreur || c.genre === "glisse" ? "none" : "#0003"} />
            <text textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={600} fill={c.erreur || c.genre === "glisse" ? "#fff" : "#1a1718"} style={{ fontFamily: "system-ui, sans-serif" }}>{c.texte}</text>
          </g>
        );
      })}
    </svg>
  );
}

export const Vue3d = forwardRef<Vue3dPoignee, Props>(function Vue3d(props, ref) {
  const hote = useRef<HTMLDivElement>(null);
  const moteurRef = useRef<MoteurConfigurateur | null>(null);
  const [pret, setPret] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [bulle, setBulle] = useState<{ x: number; y: number; texte: string } | null>(null);
  const [positions, setPositions] = useState<Record<string, PointEcran>>({});
  const [cotesEcran, setCotesEcran] = useState<CoteEcran[]>([]);
  const propsRef = useRef(props);
  propsRef.current = props;

  /** Cotes à l'écran : segments projetés (un segment derrière la caméra est omis). */
  function majCotes() {
    const m = moteurRef.current, f = propsRef.current.cotes;
    if (!m || !f) { setCotesEcran((x) => (x.length ? [] : x)); return; }
    let liste: Cote[] = [];
    try { liste = f(m.regard()); } catch { liste = []; }
    const out: CoteEcran[] = [];
    for (const c of liste) {
      const a = m.projeter(c.a), b = m.projeter(c.b);
      if (a.devant && b.devant && (a.visible || b.visible || c.genre !== "contour")) out.push({ a, b, c });
    }
    setCotesEcran(out);
  }

  // création du moteur (une fois)
  useEffect(() => {
    let annule = false;
    (async () => {
      try {
        const { MoteurConfigurateur } = await import("@/lib/configurateur-3d/rendu/moteur");
        if (annule || !hote.current) return;
        const m = new MoteurConfigurateur(hote.current, { catalogue: propsRef.current.catalogue, realiste: propsRef.current.realiste ?? true, fond: propsRef.current.fond, ...(propsRef.current.occlusion !== undefined ? { occlusion: propsRef.current.occlusion } : {}) });
        moteurRef.current = m;
        m.onClic((p) => propsRef.current.onClic?.(p));
        m.onVisite((a) => propsRef.current.onVisite?.(a));
        m.onOuverture((o, t) => propsRef.current.onOuverture?.(o, t));
        if (propsRef.current.ouvrirAuClic === false) m.setOuvrirAuClic(false);
        m.onSurvol((p, e) => {
          const f = propsRef.current.libelleSurvol;
          const texte = p && f ? f(p) : null;
          if (!texte || !hote.current) { setBulle(null); return; }
          const r = hote.current.getBoundingClientRect();
          setBulle({ x: e.clientX - r.left + 14, y: e.clientY - r.top + 10, texte });
        });
        m.onCamera(() => {
          majCotes();
          const ep = propsRef.current.epingles ?? [];
          if (!ep.length) return;
          const pos: Record<string, PointEcran> = {};
          for (const e of ep) pos[e.id] = m.projeter(e.point);
          setPositions(pos);
        });
        m.setScene(propsRef.current.scene, propsRef.current.choix);
        if (propsRef.current.murs) m.setMurs(propsRef.current.murs);
        { const c = m.compteOuverture(); propsRef.current.onOuverture?.(c.ouverts, c.total); }
        setPret(true);
      } catch (e) {
        setErreur(e instanceof Error && /WebGL/i.test(e.message)
          ? "Votre navigateur ne peut pas afficher la 3D (WebGL désactivé)."
          : "La 3D n'a pas pu se charger. Rechargez la page.");
      }
    })();
    return () => { annule = true; moteurRef.current?.detruire(); moteurRef.current = null; };
  }, []);

  useEffect(() => { if (pret) moteurRef.current?.setScene(props.scene, props.choix); }, [pret, props.scene]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const m = moteurRef.current;
    if (!pret || !props.choix || !m) return;
    const cible = m.setChoix(props.choix);
    // « Suivre » : gros plan sur le détail qui change (porte, poignée, évier…), sinon le cadrage large
    if (cible && propsRef.current.suivre && !m.estEnVisite()) {
      if (m.cadrerDetail(cible, { basLibre: propsRef.current.basLibre })) propsRef.current.onGrosPlan?.(cible);
      else m.cadrerSur(cible);
    }
  }, [pret, props.choix]);
  useEffect(() => { if (pret && props.ambiance) moteurRef.current?.setAmbiance(props.ambiance); }, [pret, props.ambiance]);
  useEffect(() => { if (pret && props.fond) moteurRef.current?.setFond(props.fond); }, [pret, props.fond]);
  useEffect(() => { if (pret && props.occlusion !== undefined) moteurRef.current?.setOcclusion(props.occlusion); }, [pret, props.occlusion]);
  useEffect(() => { if (pret) moteurRef.current?.setCatalogue(props.catalogue); }, [pret, props.catalogue]);
  useEffect(() => { if (pret && props.realiste !== undefined) moteurRef.current?.setRealiste(props.realiste); }, [pret, props.realiste]);
  useEffect(() => { if (pret && props.murs) moteurRef.current?.setMurs(props.murs); }, [pret, props.murs]);
  useEffect(() => { if (pret) moteurRef.current?.surligner(props.surligne ?? null); }, [pret, props.surligne]);
  useEffect(() => { if (pret) moteurRef.current?.setOuvrirAuClic(props.ouvrirAuClic !== false); }, [pret, props.ouvrirAuClic]);
  useEffect(() => { if (pret) majCotes(); }, [pret, props.cotes]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (pret) moteurRef.current?.setGlisseur(props.glisseur ?? null); }, [pret, props.glisseur]);
  useEffect(() => { if (pret && props.presentation !== undefined) moteurRef.current?.presentation(props.presentation); }, [pret, props.presentation]);
  useEffect(() => {
    const m = moteurRef.current;
    if (!pret || !m) return;
    const pos: Record<string, PointEcran> = {};
    for (const e of props.epingles ?? []) pos[e.id] = m.projeter(e.point);
    setPositions(pos);
  }, [pret, props.epingles]);

  useImperativeHandle(ref, () => ({
    capturer: async (opts) => (moteurRef.current ? moteurRef.current.capturer(opts) : null),
    setVue: (v) => moteurRef.current?.setVue(v),
    cadrerSur: (c) => { moteurRef.current?.cadrerSur(c); },
    cadrerDetail: (q, o) => moteurRef.current?.cadrerDetail(q, { basLibre: o?.basLibre ?? propsRef.current.basLibre }) ?? false,
    recentrer: () => moteurRef.current?.recentrer(),
    presentation: (a) => moteurRef.current?.presentation(a),
    visite: (a) => moteurRef.current?.setVisite(a),
    deplacer: (a, c, t) => moteurRef.current?.deplacer(a, c, t),
    vueCourante: () => moteurRef.current?.vueCourante() ?? null,
    ouvrirTout: (o) => moteurRef.current?.ouvrirTout(o),
    moteur: () => moteurRef.current,
  }), []);

  return (
    <div className={props.className} style={{ position: "relative", overflow: "hidden", touchAction: "none", ...props.style }}>
      <div ref={hote} style={{ position: "absolute", inset: 0 }} />
      {props.apercu && !erreur && (
        // eslint-disable-next-line @next/next/no-img-element -- capture du projet (API publique), affichée pendant le chargement
        <img src={props.apercu} alt="" aria-hidden style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", pointerEvents: "none", zIndex: 1, opacity: pret ? 0 : 1, transition: "opacity 500ms ease-out" }} />
      )}
      {!pret && !erreur && (
        <div style={{ position: "absolute", left: 0, right: 0, bottom: props.apercu ? 56 : 0, top: props.apercu ? "auto" : 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, zIndex: 2 }}>
          <span style={{ background: props.apercu ? "#fffe" : "transparent", padding: "6px 12px", borderRadius: 999, opacity: props.apercu ? 1 : 0.6 }}>Chargement de la 3D…</span>
        </div>
      )}
      {erreur && (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center", fontSize: 14 }}>
          {erreur}
        </div>
      )}
      <CalqueCotes cotes={cotesEcran} />
      {(props.epingles ?? []).map((e) => {
        const p = positions[e.id];
        if (!p?.visible) return null;
        const couleur = e.couleur ?? (e.statut === "APPLIQUEE" ? "#2f7d4f" : e.statut === "REJETEE" ? "#777" : "#e0245e");
        return (
          <div key={e.id} style={{ position: "absolute", left: p.x, top: p.y, transform: "translate(-50%,-50%)", pointerEvents: "none", zIndex: 3 }}>
            <div style={{ width: 26, height: 26, borderRadius: "50%", background: couleur, color: "#fff", border: "2px solid #fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 12, boxShadow: "0 1px 4px #0005" }}>
              {e.numero}
            </div>
            {e.texte && (
              <div style={{ position: "absolute", left: 30, top: 2, background: "#fffe", color: "#1f1f1f", fontSize: 12, padding: "3px 8px", borderRadius: 6, whiteSpace: "nowrap", maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis" }}>
                {e.texte}
              </div>
            )}
          </div>
        );
      })}
      {bulle && (
        <div style={{ position: "absolute", left: bulle.x, top: bulle.y, pointerEvents: "none", background: "#1a1718", color: "#fff", fontSize: 12, padding: "5px 9px", borderRadius: 6, whiteSpace: "nowrap", zIndex: 4 }}>
          {bulle.texte}
        </div>
      )}
    </div>
  );
});
