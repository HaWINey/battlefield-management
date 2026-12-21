"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmer as demanderConfirmation } from "@/components/ui/confirmation";

export interface ResultatMotDePasse {
  ok: boolean;
  error?: string;
  message?: string;
  courriel?: string;
  motDePasse?: string;
}

/**
 * Bouton qui lance une action Postiz (création d'espace, nouveau mot de passe) et montre le mot de passe UNE fois :
 * gardé seulement dans l'état du composant (jamais dans l'URL ni le stockage du navigateur), effacé à la fermeture.
 */
export function ActionMotDePasse({
  action,
  bouton,
  confirmer,
  variante = "default",
  children,
}: {
  action: (fd: FormData) => Promise<ResultatMotDePasse>;
  bouton: string;
  confirmer?: string;
  variante?: "default" | "outline" | "secondary" | "destructive";
  children?: React.ReactNode;
}) {
  const [pending, start] = useTransition();
  const [secret, setSecret] = useState<{ courriel?: string; motDePasse: string } | null>(null);
  const router = useRouter();

  return (
    <div className="space-y-3">
      <form
        className="space-y-3"
        action={async (fd) => {
          if (confirmer && !(await demanderConfirmation(confirmer))) return;
          start(async () => {
            const r = await action(fd);
            if (!r?.ok) {
              toast.error(r?.error ?? "Erreur");
              return;
            }
            toast.success(r.message ?? "Fait");
            if (r.motDePasse) setSecret({ courriel: r.courriel, motDePasse: r.motDePasse });
            router.refresh();
          });
        }}
      >
        {children}
        <Button type="submit" size="sm" variant={variante} disabled={pending}>
          {bouton}
        </Button>
      </form>
      {secret && (
        <div role="alert" className="space-y-2 rounded-md border border-warning-bord bg-warning-doux p-3 text-sm text-warning" data-mot-de-passe-une-fois="">
          <p className="font-medium">Mot de passe Postiz — affiché une seule fois. Notez-le maintenant.</p>
          {secret.courriel && <p>Courriel : <span className="font-mono">{secret.courriel}</span></p>}
          <p>
            Mot de passe : <span className="select-all font-mono">{secret.motDePasse}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(secret.motDePasse).then(() => toast.success("Copié"), () => undefined)}>
              Copier
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setSecret(null)}>
              J&apos;ai noté le mot de passe
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
