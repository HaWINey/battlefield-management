"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";

/**
 * L11-11 : tiroir latéral accessible (menu du téléphone), sur Radix Dialog : annoncé comme une fenêtre (role="dialog",
 * aria-modal), focus piégé dedans puis RENDU au bouton qui l'a ouvert (☰), Échap et clic sur le voile le ferment,
 * la page du dessous ne défile plus. Même apparence que l'ancien tiroir d'AppShell (glisse depuis la gauche,
 * 18 rem, marges des zones sûres de l'iPhone). Le branchement dans AppShell est fait par le groupe « coque ».
 *
 *   <Tiroir ouvert={ouvert} surChangement={setOuvert} titre="Menu" className="md:hidden">…</Tiroir>
 */
export interface TiroirProps {
  ouvert: boolean;
  surChangement: (ouvert: boolean) => void;
  /** Nom de la fenêtre pour les lecteurs d'écran (non affiché). */
  titre: string;
  children: React.ReactNode;
  /** Classes du voile ET du panneau (p. ex. « md:hidden »). */
  className?: string;
  /** Classes du panneau seulement. */
  classePanneau?: string;
}

export function Tiroir({ ouvert, surChangement, titre, children, className, classePanneau }: TiroirProps) {
  return (
    <DialogPrimitive.Root open={ouvert} onOpenChange={surChangement}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn("fixed inset-0 z-50 bg-black/50 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-200", className)}
        />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          data-tiroir
          className={cn(
            "fixed left-0 top-0 z-50 flex h-full w-72 max-w-[85vw] flex-col bg-card pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)] shadow-xl focus:outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=open]:duration-200",
            className,
            classePanneau,
          )}
        >
          <DialogPrimitive.Title className="sr-only">{titre}</DialogPrimitive.Title>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Bouton qui ferme le tiroir (à mettre dans son en-tête) : garde le comportement Radix (focus rendu). */
export const FermerTiroir = DialogPrimitive.Close;
