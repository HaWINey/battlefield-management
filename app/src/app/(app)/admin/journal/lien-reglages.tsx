"use client";

import { useRouter } from "next/navigation";

/**
 * Lien vers une adresse /reglages/… depuis le contenu d'un onglet.
 * - Dans la fenêtre Réglages (dialogue) : navigation douce en `replace` → l'historique ne grandit pas, un seul « retour »
 *   (✕, Échap) ferme toujours la fenêtre.
 * - En pleine page : lien ordinaire (une navigation douce y ouvrirait la fenêtre par-dessus la pleine page).
 */
export function LienReglages({ href, className, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const router = useRouter();
  return (
    <a
      {...rest}
      href={href}
      className={className}
      onClick={(e) => {
        rest.onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (!e.currentTarget.closest('[role="dialog"]')) return;
        e.preventDefault();
        router.replace(href, { scroll: false });
      }}
    >
      {children}
    </a>
  );
}
