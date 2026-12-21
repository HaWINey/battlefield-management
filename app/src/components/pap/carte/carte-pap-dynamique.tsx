"use client";
/**
 * Porte-à-porte : <CartePap> chargée sans rendu serveur (plan 18, ticket T1.5, chantier B).
 * MapLibre exige window et WebGL ; le paquet de la carte (≈ 1 Mo) n'est téléchargé que sur les pages qui l'affichent.
 *
 *   import { CartePapDynamique } from "@/components/pap/carte/carte-pap-dynamique";
 *   <CartePapDynamique sourcePoints={…} couleur={…} … />
 */
import dynamic from "next/dynamic";

export const CartePapDynamique = dynamic(() => import("./carte-pap").then((m) => m.CartePap), {
  ssr: false,
  loading: () => (
    <div
      style={{ width: "100%", height: "100%", minHeight: 240, background: "#e2dfda", display: "grid", placeItems: "center", color: "#6b7280", fontSize: 14 }}
    >
      Chargement de la carte…
    </div>
  ),
});
