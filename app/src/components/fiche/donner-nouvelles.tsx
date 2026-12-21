"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Eye, MessageSquareText, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apercuDonnerNouvelles, donnerNouvelles } from "@/app/(app)/leads/nouvelles-actions";

const quand = (iso: string) => new Date(iso).toLocaleString("fr-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" });

/**
 * Bouton « Donner des nouvelles » (parcours matériaux, lot 5) : courriel « votre soumission avance » signé de
 * l'entreprise, sans prix, date de réception facultative. Aperçu exact avant l'envoi ; après 20 h, part à 8 h.
 */
export function DonnerNouvelles({ leadId, clientId, dernierEnvoi }: { leadId?: string | null; clientId?: string | null; dernierEnvoi?: string | null }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [date, setDate] = useState("");
  const [mot, setMot] = useState("");
  const [apercu, setApercu] = useState<{ a: string | null; refus: string | null; sujet: string; html: string; planifie: string | null } | null>(null);
  const [pending, start] = useTransition();
  const entree = () => ({ leadId: leadId ?? null, clientId: clientId ?? null, date: date || null, mot: mot || null });

  const voir = () => start(async () => {
    const r = await apercuDonnerNouvelles(entree());
    if (!r.ok || !r.html) { toast.error(r.error ?? "Aperçu impossible"); return; }
    setApercu({ a: r.a ?? null, refus: r.refus ?? null, sujet: r.sujet!, html: r.html, planifie: r.planifie ?? null });
  });
  const envoyer = () => start(async () => {
    const r = await donnerNouvelles(entree());
    if (!r.ok) { toast.error(r.error ?? "Envoi impossible"); return; }
    toast.success(r.planifie ? `Il est passé 20 h : le courriel partira à ${quand(r.planifie)}` : `Courriel envoyé à ${r.a}`);
    setOuvert(false);
    setApercu(null);
    router.refresh();
  });

  if (!ouvert) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-donner-nouvelles>
        <Button variant="outline" size="sm" className="h-8" onClick={() => setOuvert(true)}><MessageSquareText className="mr-1 h-4 w-4" /> Donner des nouvelles</Button>
        <span>{dernierEnvoi ? `Dernières nouvelles : ${quand(dernierEnvoi)}` : "Courriel « votre soumission avance », sans prix."}</span>
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-lg border bg-card p-3 text-sm" data-donner-nouvelles="ouvert">
      <div className="flex items-center justify-between">
        <p className="font-medium">Donner des nouvelles au client</p>
        <button type="button" aria-label="Fermer" className="rounded p-1 hover:bg-muted" onClick={() => { setOuvert(false); setApercu(null); }}><X className="h-4 w-4" /></button>
      </div>
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <div className="space-y-1">
          <Label htmlFor="nouvelles-date">Soumission d&apos;ici le (facultatif)</Label>
          <Input id="nouvelles-date" type="date" value={date} onChange={(e) => { setDate(e.target.value); setApercu(null); }} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="nouvelles-mot">Mot personnel (facultatif, jamais de prix)</Label>
          <Textarea id="nouvelles-mot" rows={2} value={mot} onChange={(e) => { setMot(e.target.value); setApercu(null); }} maxLength={600} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={pending} onClick={voir}><Eye className="mr-1 h-4 w-4" /> Aperçu</Button>
        <Button size="sm" disabled={pending || !apercu || !!apercu.refus} onClick={envoyer}><Send className="mr-1 h-4 w-4" /> {apercu?.planifie ? "Planifier pour 8 h" : "Envoyer"}</Button>
      </div>
      {apercu && (
        <div className="space-y-1 rounded-md border p-2">
          {apercu.refus ? <p className="text-xs text-destructive">{apercu.refus}</p> : <p className="text-xs text-muted-foreground">À : {apercu.a}{apercu.planifie ? ` · il est passé 20 h, envoi à ${quand(apercu.planifie)}` : ""}</p>}
          <p className="text-xs font-medium">Sujet : {apercu.sujet}</p>
          <div className="max-h-72 overflow-auto rounded border bg-white p-2 text-sm text-black" dangerouslySetInnerHTML={{ __html: apercu.html }} />
        </div>
      )}
    </div>
  );
}
