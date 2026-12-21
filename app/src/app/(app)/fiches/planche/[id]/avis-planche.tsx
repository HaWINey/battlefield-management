"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Send, Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apercuAvisPlanche, envoyerAvisPlanche, retirerRenduPlanche } from "../../planches-actions";
import { confirmer } from "@/components/ui/confirmation";

interface Avis { statut: string; libelle: string; commentaire: string | null; envoyeLe: string | null; reponduLe: string | null }

/** Rendus IA de la planche et envoi au client pour avis (aperçu exact du courriel avant l'envoi). */
export function AvisPlanche({ id, rendus, lienRendu, avis }: { id: string; rendus: { id: string; nom: string }[]; lienRendu: string | null; avis: Avis }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [mot, setMot] = useState("");
  const [apercu, setApercu] = useState<{ a: string | null; sujet: string; html: string } | null>(null);
  const [pending, start] = useTransition();

  const voirApercu = () =>
    start(async () => {
      const r = await apercuAvisPlanche(id, mot);
      if (!r.ok) { toast.error(r.error); return; }
      setApercu(r);
      setOuvert(true);
    });
  const envoyer = () =>
    start(async () => {
      const r = await envoyerAvisPlanche(id, mot);
      if (!r.ok) { toast.error(r.error); return; }
      toast.success(`Envoyé à ${r.a}`);
      setOuvert(false);
      router.refresh();
    });
  const retirer = (docId: string) =>
    start(async () => {
      if (!(await confirmer("Retirer ce rendu de la planche ? Il reste dans le dossier du client."))) return;
      const r = await retirerRenduPlanche(id, docId);
      if (!r.ok) { toast.error(r.error); return; }
      router.refresh();
    });

  const couleur = avis.statut === "APPROUVEE" ? "success" : avis.statut === "CHANGEMENTS" ? "warning" : avis.statut === "ENVOYEE" ? "secondary" : "muted";

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">Rendus et avis du client <Badge variant={couleur}>{avis.libelle}</Badge></CardTitle>
        <div className="flex flex-wrap gap-2">
          {lienRendu && <Link href={lienRendu}><Button type="button" size="sm" variant="outline"><Wand2 className="h-4 w-4" /> Nouveau rendu</Button></Link>}
          <Button type="button" size="sm" disabled={pending || rendus.length === 0} onClick={voirApercu}><Send className="h-4 w-4" /> Envoyer au client pour avis</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {(avis.envoyeLe || avis.commentaire) && (
          <div className="rounded-md border bg-muted/30 p-3 text-sm">
            {avis.envoyeLe && <p className="text-muted-foreground">Envoyée le {avis.envoyeLe}{avis.reponduLe ? ` · réponse le ${avis.reponduLe}` : " · en attente de réponse"}</p>}
            {avis.commentaire && <p className="mt-1">« {avis.commentaire} »</p>}
          </div>
        )}
        {rendus.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun rendu pour cette planche. « Nouveau rendu » : les matériaux choisis sont repris dans le rendu IA, qui s&apos;attache ici.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {rendus.map((r) => (
              <div key={r.id} className="group relative overflow-hidden rounded-lg border">
                <a href={`/api/files/${r.id}`} target="_blank" rel="noreferrer" title={r.nom}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${r.id}?w=320`} alt={r.nom} className="aspect-square w-full object-cover" />
                </a>
                <button type="button" aria-label="Retirer de la planche" onClick={() => retirer(r.id)} className="absolute right-1 top-1 rounded-full bg-background/90 p-1 shadow">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        {ouvert && apercu && (
          <div className="space-y-3 rounded-md border p-3">
            <div className="space-y-1">
              <Label htmlFor="avis-mot">Mot personnel (facultatif, aucun prix)</Label>
              <Textarea id="avis-mot" rows={2} maxLength={1000} value={mot} onChange={(e) => setMot(e.target.value)} onBlur={voirApercu} />
            </div>
            <p className="text-sm"><span className="text-muted-foreground">À :</span> {apercu.a ?? <span className="text-destructive">aucun courriel au dossier</span>}</p>
            <p className="text-sm"><span className="text-muted-foreground">Sujet :</span> {apercu.sujet}</p>
            <div className="max-h-80 overflow-auto rounded border bg-white p-3 text-sm text-black" dangerouslySetInnerHTML={{ __html: apercu.html }} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOuvert(false)}>Annuler</Button>
              <Button type="button" disabled={pending || !apercu.a} onClick={envoyer}><Send className="h-4 w-4" /> Envoyer</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
