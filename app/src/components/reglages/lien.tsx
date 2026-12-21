"use client";

import Link from "next/link";
import { useMagasinReglages } from "./magasin";

/**
 * Lien vers un autre onglet (/reglages/…) depuis le contenu d'un onglet.
 * - Fenêtre : navigation douce en `replace` (un seul « retour » ferme la fenêtre ; changements gardés).
 * - Pleine page : lien ordinaire (une navigation douce y ouvrirait la fenêtre par-dessus) ; changements gardés aussi.
 * - Hors Réglages : lien ordinaire de Next.
 */
export function LienOnglet({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  const magasin = useMagasinReglages();
  if (magasin?.mode === "fenetre") return <Link href={href} replace scroll={false} className={className}>{children}</Link>;
  if (magasin?.mode === "page") return <a href={href} className={className} onClick={() => magasin.navigationInterne()}>{children}</a>;
  return <Link href={href} className={className}>{children}</Link>;
}
