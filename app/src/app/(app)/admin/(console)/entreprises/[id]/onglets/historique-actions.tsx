"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { definirAccesOrganisation, rechargerHistoriqueOrganisation } from "../../../organisations/[id]/acces/actions";
import { confirmer, demander } from "@/components/ui/confirmation";

/** Activer / désactiver la fonction pour cette entreprise (surcharge « Accès aux modules », journalisée). */
export function ActiverHistorique({ organizationId, active }: { organizationId: string; active: boolean }) {
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  return (
    <Button type="button" size="sm" variant={active ? "outline" : "default"} disabled={attente} data-basculer-historique onClick={async () => {
      const motif = await demander(active
        ? { titre: "Désactiver la fonction (lecture seule)", libelle: "Motif", action: "Désactiver" }
        : { titre: "Activer la fonction", libelle: "Motif", aide: "Ex. frais d'activation payés.", action: "Activer" });
      if (motif === null) return;
      demarrer(async () => {
        const r = await definirAccesOrganisation(organizationId, "import_historique", !active, motif);
        if (r.ok) { toast.success(active ? "Fonction désactivée (lecture seule)." : "Fonction activée."); router.refresh(); } else toast.error(r.error ?? "Erreur");
      });
    }}>{active ? "Désactiver la fonction" : "Activer la fonction"}</Button>
  );
}

/** « Recharger l'enveloppe » : + pages et / ou + $ US, motif journalisé ; le lot en pause reprend. */
export function RechargerHistorique({ organizationId, pages, usd }: { organizationId: string; pages: boolean; usd: boolean }) {
  const [p, setP] = useState(pages ? "1000" : "0");
  const [u, setU] = useState(usd ? "30" : "0");
  const [motif, setMotif] = useState("");
  const [attente, demarrer] = useTransition();
  const router = useRouter();
  const champ = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
  return (
    <form className="grid gap-2 rounded border p-2 sm:grid-cols-4" data-recharger-historique onSubmit={async (ev) => {
      ev.preventDefault();
      const np = Number(p.replace(",", ".")) || 0, nu = Number(u.replace(",", ".")) || 0;
      if (!(await confirmer(`Recharger l'enveloppe : +${np} pages, +${nu} $ US ?`))) return;
      demarrer(async () => {
        const r = await rechargerHistoriqueOrganisation(organizationId, np, nu, motif);
        if (r.ok) { toast.success(`Enveloppe rechargée${"lotRepris" in r && r.lotRepris ? " ; le lot en pause reprend" : ""}.`); setMotif(""); router.refresh(); } else toast.error(("error" in r && r.error) || "Erreur");
      });
    }}>
      <label className="space-y-1"><span className="text-xs text-muted-foreground">+ pages</span><input className={champ} inputMode="numeric" value={p} disabled={!pages} onChange={(e) => setP(e.target.value)} /></label>
      <label className="space-y-1"><span className="text-xs text-muted-foreground">+ $ US d&apos;IA</span><input className={champ} inputMode="decimal" value={u} disabled={!usd} onChange={(e) => setU(e.target.value)} /></label>
      <label className="space-y-1 sm:col-span-2"><span className="text-xs text-muted-foreground">Motif (journal de l&apos;entreprise)</span><input className={champ} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="ex. recharge payée, facture 2026-123" /></label>
      <div className="sm:col-span-4"><Button type="submit" size="sm" disabled={attente}>{attente ? "Recharge…" : "Recharger l'enveloppe"}</Button></div>
    </form>
  );
}
