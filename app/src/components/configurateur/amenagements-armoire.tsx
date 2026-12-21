"use client";

/**
 * Carte « Aménagement » d'une armoire (F3) : le client touche une armoire ouverte et choisit ce qu'il y a dedans
 * (poubelle sur glissière, tiroirs à l'anglaise, range-épices…). Seulement les aménagements offerts ET possibles dans
 * cette armoire (largeur, hauteur : scene/regles.ts) ; un seul par emplacement (intérieur, tiroir du haut), l'éclairage
 * en plus. Même carte dans l'éditeur (`equipe` : tous les aménagements, impossibles grisés avec la raison).
 */

import { optionsAmenagement } from "@/lib/configurateur-3d/scene/client";
import { avecAmenagement, sansAmenagement, type CleAmenagement } from "@/lib/configurateur-3d/scene/amenagements";
import type { Choix, ConfigScene } from "@/lib/configurateur-3d/scene/schema";
import s from "./configurateur.module.css";

interface Props {
  scene: ConfigScene;
  choix: Partial<Choix> | null;
  module: string;
  equipe?: boolean;
  /** Nouvelle liste complète de l'armoire. */
  onChange: (liste: CleAmenagement[]) => void;
  onFermer: () => void;
  desactive?: boolean;
}

export function CarteAmenagement({ scene, choix, module, equipe, onChange, onFermer, desactive }: Props) {
  const a = optionsAmenagement(scene, choix, module, { equipe });
  if (!a) return null;
  const choisir = (cle: CleAmenagement | null, emplacement: string) => {
    const sansGroupe = a.actuels.filter((k) => !a.groupes.find((g) => g.emplacement === emplacement)?.options.some((o) => o.cle === k));
    onChange(cle ? avecAmenagement(sansGroupe, cle) : sansGroupe);
  };
  return (
    <div className={s.carteAmenagement} role="dialog" aria-label={`Aménagement : ${a.titre}`}>
      <button type="button" className={s.fermer} aria-label="Fermer" onClick={onFermer}>×</button>
      <h4>Aménagement</h4>
      <p className={s.sousTitre}>{a.titre}</p>
      {!a.possible && <p className={s.note} style={{ margin: 0 }}>Aucun aménagement ne convient à cette armoire.</p>}
      {a.groupes.map((g) => {
        const visibles = equipe ? g.options : g.options.filter((o) => o.possible);
        if (!visibles.length) return null;
        if (g.emplacement === "lumiere") {
          const o = visibles[0];
          return (
            <div key={g.emplacement}>
              <p className={s.groupe}>{g.titre}</p>
              <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4, opacity: o.possible ? 1 : 0.5 }} title={o.raison ?? undefined}>
                <input type="checkbox" checked={o.choisi} disabled={desactive || !o.possible}
                  onChange={(e) => onChange(e.target.checked ? avecAmenagement(a.actuels, o.cle) : sansAmenagement(a.actuels, o.cle))} />
                {o.nom}
              </label>
            </div>
          );
        }
        const aucun = !visibles.some((o) => o.choisi);
        return (
          <div key={g.emplacement}>
            <p className={s.groupe}>{g.titre}</p>
            <div className={s.opts} style={{ marginTop: 4 }}>
              <button type="button" className={aucun ? s.on : undefined} disabled={desactive} onClick={() => choisir(null, g.emplacement)}>
                {g.emplacement === "tiroir" ? "Tiroir ordinaire" : "Tablette (standard)"}
              </button>
              {visibles.map((o) => (
                <button key={o.cle} type="button" className={o.choisi ? s.on : undefined} disabled={desactive || !o.possible} title={o.raison ?? undefined}
                  style={o.possible ? undefined : { opacity: 0.5 }} onClick={() => choisir(o.cle, g.emplacement)}>
                  {o.nom}{!o.possible && equipe ? <span style={{ display: "block", fontSize: 11, fontWeight: 400 }}>{o.raison}</span> : null}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {!equipe && <p className={s.note} style={{ margin: "10px 0 0" }}>Gardez l&apos;armoire ouverte pour voir l&apos;aménagement.</p>}
    </div>
  );
}
