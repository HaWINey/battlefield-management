"use client";

/** Doublons : un groupe de fiches en double ; on choisit celle qu'on garde, les autres y sont fusionnées. */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmer } from "@/components/ui/confirmation";
import { doublonsFusionnerClients, doublonsFusionnerLeads, doublonsRelierLead } from "@/app/(app)/clients/doublons/actions";
import { cn } from "@/lib/utils";

export interface FicheAffichee { id: string; nom: string; detail: string; lien: string }

export function GroupeDoublons({ type, raison, fiches, defaut }: { type: "client" | "lead"; raison: string; fiches: FicheAffichee[]; defaut: string }) {
  const [garder, setGarder] = useState(defaut);
  const [pending, start] = useTransition();
  const router = useRouter();
  const gardee = fiches.find((f) => f.id === garder)!;
  const autres = fiches.filter((f) => f.id !== garder);

  async function fusionner() {
    const ok = await confirmer({
      titre: `Fusionner ${autres.length === 1 ? `« ${autres[0].nom} »` : `${autres.length} fiches`} dans « ${gardee.nom} » ?`,
      message: `Tout ce qui est relié (${type === "client" ? "leads, projets, soumissions, factures, fichiers, messages" : "messages, soumissions, tâches, RDV, photos"}) passe à « ${gardee.nom} », puis ${autres.length === 1 ? "l'autre fiche disparaît" : "les autres fiches disparaissent"}. On ne peut pas défaire une fusion. Rien n'est envoyé au client.`,
      action: "Fusionner",
      destructif: true,
    });
    if (!ok) return;
    start(async () => {
      let total = 0;
      for (const a of autres) {
        const r = type === "client" ? await doublonsFusionnerClients(garder, a.id) : await doublonsFusionnerLeads(garder, a.id);
        if (!r.ok) { toast.error(r.error); router.refresh(); return; }
        total += r.deplaces;
      }
      toast.success(`Fusionné dans « ${gardee.nom} » (${total} élément${total > 1 ? "s" : ""} déplacé${total > 1 ? "s" : ""})`);
      router.refresh();
    });
  }

  return (
    <div className="rounded-lg border bg-card p-3" data-groupe-doublons>
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{raison}</p>
      <ul className="space-y-1.5">
        {fiches.map((f) => (
          <li key={f.id}>
            <label className={cn("flex cursor-pointer items-start gap-2.5 rounded-md border px-2.5 py-2 text-sm", garder === f.id ? "border-primary bg-primary/5" : "border-transparent hover:bg-muted/50")}>
              <input type="radio" name={`garder-${defaut}`} checked={garder === f.id} onChange={() => setGarder(f.id)} className="mt-1" />
              <span className="min-w-0 flex-1">
                <Link href={f.lien} className="font-medium hover:underline" target="_blank">{f.nom}</Link>
                <span className="block text-xs text-muted-foreground">{f.detail}</span>
              </span>
              {garder === f.id && <span className="text-xs font-medium text-primary">gardée</span>}
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex justify-end">
        <Button size="sm" variant="outline" disabled={pending} onClick={fusionner} data-fusionner>{pending ? "Fusion…" : `Fusionner dans « ${gardee.nom} »`}</Button>
      </div>
    </div>
  );
}

export function BoutonRelierLead({ leadId, clientId, client }: { leadId: string; clientId: string; client: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => {
      const r = await doublonsRelierLead(leadId, clientId);
      if (r.ok) { toast.success(`Relié à « ${client} »`); router.refresh(); } else toast.error(r.error);
    })}>
      Relier à « {client} »
    </Button>
  );
}
