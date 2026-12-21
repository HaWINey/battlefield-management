"use client";

/**
 * Barre d'outils de la 3D (page client). Une action = une entrée du tableau `actions` : ajouter un outil (Cotes,
 * Ouvrir les électros…) = ajouter un objet, rien d'autre.
 * Ordinateur : rangée discrète de petits boutons en bas à droite (les actions principales avec leur libellé court,
 * les autres en icône seule avec info-bulle). Cellulaire : rangée compacte en bas de la 3D, au-dessus du tiroir, avec
 * les actions principales (icône + libellé court) et « ⋯ » qui ouvre les autres dans une petite feuille.
 */

import { useEffect, useRef, useState } from "react";
import s from "./configurateur.module.css";

export interface ActionOutil {
  id: string;
  /** Libellé complet (info-bulle, feuille « ⋯ », aria-label). */
  libelle: string;
  /** Libellé court sous l'icône (cellulaire) ou à côté (ordinateur) ; défaut : libellé. */
  court?: string;
  /** Nom d'une icône de ICONES, ou un élément. */
  icone: keyof typeof ICONES | React.ReactNode;
  /** Toujours visible (cellulaire : dans la rangée ; ordinateur : avec son libellé). 3-4 au plus. */
  principal?: boolean;
  onClick: () => void;
  /** Bouton bascule : état (aria-pressed). Absent : bouton simple. */
  actif?: boolean;
  desactive?: boolean;
  /** Info-bulle (défaut : libellé). */
  titre?: string;
}

const svg = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

export const ICONES = {
  jour: svg(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>),
  soir: svg(<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />),
  visite: svg(<><circle cx="13" cy="4" r="2" /><path d="M10 21l2-6 3 3v3M9 11l3-3 3 3 3 1M12 8l-2 5" /></>),
  recentrer: svg(<><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /><circle cx="12" cy="12" r="2.5" /></>),
  armoires: svg(<><rect x="4" y="3" width="16" height="18" rx="1.5" /><path d="M12 3v18M9.5 11v2M14.5 11v2" /></>),
  suivre: svg(<><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>),
  note: svg(<><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><path d="M9.5 9.5h5M12 7v5" /></>),
  photo: svg(<><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>),
  plus: svg(<><circle cx="5" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="19" cy="12" r="1.3" fill="currentColor" /></>),
  cotes: svg(<path d="M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2" />),
};

function Icone({ i }: { i: ActionOutil["icone"] }) {
  return <span className={s.icone}>{typeof i === "string" && i in ICONES ? ICONES[i as keyof typeof ICONES] : i}</span>;
}

export function BarreOutils({ actions, className }: { actions: ActionOutil[]; className?: string }) {
  const [feuille, setFeuille] = useState(false);
  const boite = useRef<HTMLDivElement>(null);
  const principales = actions.filter((a) => a.principal);
  const autres = actions.filter((a) => !a.principal);

  // la feuille « ⋯ » se ferme par Échap ou un toucher ailleurs
  useEffect(() => {
    if (!feuille) return;
    const clavier = (e: KeyboardEvent) => { if (e.key === "Escape") setFeuille(false); };
    const ailleurs = (e: PointerEvent) => { if (!boite.current?.contains(e.target as Node)) setFeuille(false); };
    window.addEventListener("keydown", clavier);
    window.addEventListener("pointerdown", ailleurs);
    return () => { window.removeEventListener("keydown", clavier); window.removeEventListener("pointerdown", ailleurs); };
  }, [feuille]);

  const bouton = (a: ActionOutil, mode: "principal" | "icone" | "ligne") => (
    <button key={a.id} type="button" data-outil={a.id}
      className={`${mode === "ligne" ? s.ligneOutil : s.btnOutil} ${mode === "icone" ? s.iconeSeule : ""} ${a.actif ? s.on : ""}`}
      aria-label={mode === "ligne" ? undefined : a.libelle} aria-pressed={a.actif === undefined ? undefined : a.actif}
      title={a.titre ?? a.libelle} disabled={a.desactive}
      onClick={() => { if (mode === "ligne") setFeuille(false); a.onClick(); }}>
      <Icone i={a.icone} />
      {mode !== "icone" && <span className={s.courtOutil}>{mode === "ligne" ? a.libelle : a.court ?? a.libelle}</span>}
    </button>
  );

  return (
    <div ref={boite} className={`${s.barreOutils} ${className ?? ""}`} role="toolbar" aria-label="Outils de la 3D">
      {principales.map((a) => bouton(a, "principal"))}
      {/* ordinateur : les autres actions en petites icônes ; cellulaire : dans la feuille « ⋯ » */}
      <span className={s.outilsSecondaires}>{autres.map((a) => bouton(a, "icone"))}</span>
      {autres.length > 0 && (
        <span className={s.plusOutils}>
          <button type="button" className={`${s.btnOutil} ${feuille ? s.on : ""}`} aria-label="Plus d'outils" aria-expanded={feuille} aria-haspopup="true"
            onClick={() => setFeuille(!feuille)}>
            <Icone i="plus" /><span className={s.courtOutil}>Plus</span>
          </button>
          {feuille && <div className={s.feuilleOutils} role="group" aria-label="Plus d'outils">{autres.map((a) => bouton(a, "ligne"))}</div>}
        </span>
      )}
    </div>
  );
}
