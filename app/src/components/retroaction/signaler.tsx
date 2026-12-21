"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { MessageSquareWarning } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/**
 * « Signaler un problème » (module 13 R26) : discret, dans le menu utilisateur. Message + page courante + capture
 * d'écran facultative (image) → /api/retroaction. Toutes les organisations, Exemple comprise.
 */
export function SignalerProbleme({ compact = false }: { compact?: boolean }) {
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const pathname = usePathname();
  async function envoyer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("url", `${pathname}${typeof window !== "undefined" ? window.location.search : ""}`);
    setEnvoi(true);
    try {
      const r = await fetch("/api/retroaction", { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !j.ok) {
        toast.error(j.error ?? "Envoi impossible.");
        return;
      }
      toast.success("Merci ! Votre signalement a été envoyé.");
      setOuvert(false);
    } finally {
      setEnvoi(false);
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOuvert(true)}
        data-signaler-probleme=""
        title="Signaler un problème"
        aria-label="Signaler un problème"
        className={compact ? "flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" : "mb-2 flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"}
      >
        <MessageSquareWarning className={compact ? "h-4 w-4" : "h-3.5 w-3.5"} />
        {!compact && "Signaler un problème"}
      </button>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent>
          <DialogTitle>Signaler un problème</DialogTitle>
          <form onSubmit={envoyer} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="retroaction-message">Que s&apos;est-il passé ?</Label>
              <Textarea id="retroaction-message" name="message" rows={5} required minLength={3} maxLength={4000} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="retroaction-capture">Capture d&apos;écran (facultative)</Label>
              <input id="retroaction-capture" name="capture" type="file" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm" />
            </div>
            <p className="text-xs text-muted-foreground">La page où vous êtes ({pathname}) est jointe automatiquement.</p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOuvert(false)}>Annuler</Button>
              <Button type="submit" size="sm" disabled={envoi}>{envoi ? "Envoi…" : "Envoyer"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
