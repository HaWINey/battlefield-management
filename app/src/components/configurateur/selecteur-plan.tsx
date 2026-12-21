"use client";

/**
 * Sélecteur du plan 2D : « Vue d'ensemble » ou une pièce de la scène (plan cadré sur elle, cotes plus grandes).
 * Montré seulement quand la scène a au moins deux pièces (hors pièces de contexte).
 */

import { piecesPlan } from "@/lib/configurateur-3d/plan-svg";
import type { ConfigScene } from "@/lib/configurateur-3d/scene/schema";
import s from "./configurateur.module.css";

export function SelecteurPlan({ scene, piece, onPiece, className }: { scene: ConfigScene; piece: string | null; onPiece: (id: string | null) => void; className?: string }) {
  const pieces = piecesPlan(scene);
  if (pieces.length < 2) return null;
  const choix = [{ id: null as string | null, nom: "Vue d'ensemble" }, ...pieces];
  return (
    <div className={`${s.selecteurPlan} ${className ?? ""}`} role="radiogroup" aria-label="Plan à afficher">
      {choix.map((p) => (
        <button key={p.id ?? "ensemble"} type="button" role="radio" aria-checked={piece === p.id} className={piece === p.id ? s.on : undefined} onClick={() => onPiece(p.id)}>{p.nom}</button>
      ))}
    </div>
  );
}
