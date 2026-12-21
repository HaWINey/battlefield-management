"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { updateCampagne } from "../actions";
import { HtmlMailEditor } from "../html-mail-editor";
import { TestEmailForm } from "../test-email-form";

export interface CampagneInitial {
  id: string;
  nom: string;
  objectif: string;
  sujet: string;
  corps: string;
  estHtml: boolean;
  relanceJours: number | null;
  relanceSujet: string;
  relanceCorps: string;
}

const checkboxCls = "h-4 w-4 accent-[hsl(var(--primary))]";

export function CampagneEditForm({ campagne, nomEntreprise }: { campagne: CampagneInitial; nomEntreprise: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [nom, setNom] = useState(campagne.nom);
  const [objectif, setObjectif] = useState(campagne.objectif);
  const [sujet, setSujet] = useState(campagne.sujet);
  const [corps, setCorps] = useState(campagne.corps);
  const [estHtml, setEstHtml] = useState(campagne.estHtml);
  const [avecRelance, setAvecRelance] = useState(campagne.relanceJours != null);
  const [relanceJours, setRelanceJours] = useState(campagne.relanceJours ?? 7);
  const [relanceSujet, setRelanceSujet] = useState(campagne.relanceSujet);
  const [relanceCorps, setRelanceCorps] = useState(campagne.relanceCorps);

  function submit() {
    start(async () => {
      const res = await updateCampagne(campagne.id, {
        nom,
        objectif: objectif || undefined,
        sujet,
        corps,
        estHtml,
        relanceJours: avecRelance ? relanceJours : undefined,
        relanceSujet: avecRelance ? relanceSujet || undefined : undefined,
        relanceCorps: avecRelance ? relanceCorps || undefined : undefined,
      });
      if (res.ok) {
        toast.success("Brouillon mis à jour");
        router.push(`/campagnes/${campagne.id}`);
      } else toast.error(res.error ?? "Erreur");
    });
  }

  return (
    <Card>
      <CardHeader><CardTitle>Modifier le brouillon</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="e-nom">Nom de la campagne *</Label>
            <Input id="e-nom" value={nom} onChange={(e) => setNom(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="e-objectif">Objectif</Label>
            <Input id="e-objectif" value={objectif} onChange={(e) => setObjectif(e.target.value)} />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="e-sujet">Sujet du courriel *</Label>
          <Input id="e-sujet" value={sujet} onChange={(e) => setSujet(e.target.value)} />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="e-corps">Message *</Label>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input type="checkbox" className={checkboxCls} checked={estHtml} onChange={(e) => setEstHtml(e.target.checked)} />
              Courriel HTML brandé
            </label>
          </div>
          {estHtml ? (
            <HtmlMailEditor value={corps} onChange={setCorps} nomEntreprise={nomEntreprise} />
          ) : (
            <Textarea id="e-corps" rows={8} value={corps} onChange={(e) => setCorps(e.target.value)} />
          )}
          <p className="text-xs text-muted-foreground">
            {"{prenom}"} et {"{nom}"} sont remplacés pour chaque destinataire. Pied de désabonnement ajouté
            automatiquement. Jamais de prix par courriel.
          </p>
        </div>

        <div className="space-y-3 rounded-md border p-3">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" className={checkboxCls} checked={avecRelance} onChange={(e) => setAvecRelance(e.target.checked)} />
            <span className="font-medium">Relance automatique</span>
          </label>
          {avecRelance && (
            <div className="space-y-3 border-l-2 border-primary/20 pl-4">
              <div className="flex items-center gap-2 text-sm">
                Relance
                <Input type="number" min={1} max={60} value={relanceJours} onChange={(e) => setRelanceJours(Number(e.target.value) || 7)} className="h-8 w-20" />
                jours après l&apos;envoi
              </div>
              <div className="space-y-2">
                <Label>Sujet de la relance (vide = même sujet)</Label>
                <Input value={relanceSujet} onChange={(e) => setRelanceSujet(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Message de relance (vide = même message)</Label>
                {estHtml ? (
                  <HtmlMailEditor value={relanceCorps} onChange={setRelanceCorps} nomEntreprise={nomEntreprise} />
                ) : (
                  <Textarea rows={5} value={relanceCorps} onChange={(e) => setRelanceCorps(e.target.value)} />
                )}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2 rounded-md border border-dashed p-3">
          <p className="text-sm font-medium">Envoyer un test</p>
          <p className="text-xs text-muted-foreground">
            Reçois le courriel tel qu&apos;il partira (destinataire exemple, pied de désabonnement inclus).
            Teste le contenu ci-dessus même avant d&apos;enregistrer.
          </p>
          <TestEmailForm sujet={sujet} corps={corps} estHtml={estHtml} />
        </div>

        <div className="flex gap-2">
          <Button onClick={submit} disabled={pending || !nom.trim() || !sujet.trim() || !corps.trim()}>
            {pending ? "Enregistrement…" : "Enregistrer les modifications"}
          </Button>
          <Button variant="outline" onClick={() => router.push(`/campagnes/${campagne.id}`)}>Annuler</Button>
        </div>
      </CardContent>
    </Card>
  );
}
