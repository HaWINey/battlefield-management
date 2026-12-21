"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmer } from "@/components/ui/confirmation";
import { revoquerMcpAction } from "./actions";

export interface MembreConnecteur {
  id: string;
  nom: string;
  moi: boolean;
  /** Dernière révocation (ISO) ou null. */
  revoqueLe: string | null;
}

const date = (iso: string) =>
  new Date(iso).toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" });

/**
 * Carte « Connecteur Claude » : les comptes qui peuvent relier Claude au CRM (administrateurs) et le bouton qui coupe
 * leurs accès (jetons émis avant maintenant refusés ; la personne se reconnecte ensuite depuis Claude).
 */
export function ConnecteurClaude({ membres }: { membres: MembreConnecteur[] }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const couper = (m: MembreConnecteur) =>
    start(async () => {
      const ok = await confirmer({
        titre: m.moi ? "Couper vos accès du connecteur Claude ?" : `Couper les accès du connecteur Claude de ${m.nom} ?`,
        message: "Les connexions Claude déjà établies cessent tout de suite de fonctionner. Il faudra reconnecter le connecteur depuis Claude.",
        action: "Couper l'accès",
        destructif: true,
      });
      if (!ok) return;
      const r = await revoquerMcpAction(m.moi ? null : m.id);
      if (r.ok) {
        toast.success("Accès du connecteur coupés.");
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  return (
    <section className="rounded-lg border bg-card p-6 text-sm space-y-3" data-connecteur-claude="">
      <div>
        <h2 className="text-base font-medium">Connecteur Claude</h2>
        <p className="text-muted-foreground">
          Claude se connecte au CRM avec le compte d&apos;un administrateur. Couper l&apos;accès d&apos;un compte arrête aussitôt ses connexions
          Claude existantes (sans toucher aux autres comptes).
        </p>
      </div>
      <ul className="divide-y rounded-md border">
        {membres.length === 0 && <li className="px-4 py-3 text-muted-foreground">Aucun administrateur.</li>}
        {membres.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <span>
              {m.nom}
              {m.moi && <span className="text-muted-foreground"> (vous)</span>}
              {m.revoqueLe && <span className="text-muted-foreground"> · accès coupés le {date(m.revoqueLe)}</span>}
            </span>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => couper(m)}>
              {m.moi ? "Couper mes accès" : "Couper l'accès"}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
