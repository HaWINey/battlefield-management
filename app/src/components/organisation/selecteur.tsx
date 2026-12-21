"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Building2 } from "lucide-react";
import { changerOrganisation } from "@/lib/actions/organisation";
import { selecteurVisible } from "@/lib/organisation/active";

/**
 * Sélecteur d'organisation (étape 7 T7.9, R5) : affiché SEULEMENT si l'utilisateur est membre actif d'au
 * moins 2 organisations (Exemple seule : rien n'est rendu). Changer = action serveur (Membership vérifié,
 * jeton ré-émis) puis rechargement complet de l'app sur l'accueil du rôle.
 */
export function SelecteurOrganisation({ organisations, active }: { organisations?: { id: string; nom: string }[]; active?: string }) {
  const [pending, start] = useTransition();
  if (!organisations || !selecteurVisible(organisations)) return null;
  return (
    <label className="flex items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-sm">
      <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="sr-only">Entreprise active</span>
      <select
        className="min-w-0 flex-1 truncate bg-transparent outline-none"
        value={active}
        disabled={pending}
        aria-label="Entreprise active"
        onChange={(e) => {
          const id = e.target.value;
          start(async () => {
            const r = await changerOrganisation(id);
            if (r.ok) window.location.assign((r as { accueil?: string }).accueil ?? "/dashboard");
            else toast.error(r.error ?? "Changement refusé");
          });
        }}
      >
        {organisations.map((o) => (
          <option key={o.id} value={o.id}>{o.nom}</option>
        ))}
      </select>
    </label>
  );
}
