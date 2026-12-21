"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function EnvoyerPieceConformite({ types, nomEntreprise }: { types: { cle: string; libelle: string }[]; nomEntreprise: string }) {
  const [type, setType] = useState(types[0]?.cle ?? "RBQ");
  const [numero, setNumero] = useState("");
  const [assureur, setAssureur] = useState("");
  const [expireLe, setExpireLe] = useState("");
  const [enCours, setEnCours] = useState(false);
  const fichier = useRef<HTMLInputElement>(null);
  const router = useRouter();

  return (
    <form
      className="space-y-3 rounded-lg border bg-card p-4"
      data-form-conformite
      onSubmit={async (e) => {
        e.preventDefault();
        const f = fichier.current?.files?.[0];
        if (!f) return void toast.error("Choisissez le fichier de l'attestation (PDF ou photo).");
        const fd = new FormData();
        fd.set("type", type);
        fd.set("numero", numero);
        fd.set("assureur", assureur);
        fd.set("expireLe", expireLe);
        fd.set("fichier", f);
        setEnCours(true);
        try {
          const r = await fetch("/api/portail/conformite", { method: "POST", body: fd });
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          if (!r.ok) return void toast.error(j.error ?? "Envoi refusé.");
          toast.success(`Pièce envoyée. ${nomEntreprise} va la vérifier.`);
          setNumero("");
          setAssureur("");
          setExpireLe("");
          if (fichier.current) fichier.current.value = "";
          router.refresh();
        } catch {
          toast.error("Connexion perdue, réessayez.");
        } finally {
          setEnCours(false);
        }
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="type-piece">Pièce</Label>
        <select id="type-piece" value={type} onChange={(e) => setType(e.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
          {types.map((t) => <option key={t.cle} value={t.cle}>{t.libelle}</option>)}
        </select>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label>Numéro (licence, attestation ou police)</Label><Input value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={80} /></div>
        <div className="space-y-1"><Label>Date d&apos;échéance</Label><Input type="date" value={expireLe} onChange={(e) => setExpireLe(e.target.value)} /></div>
      </div>
      {type === "ASSURANCE" && (
        <div className="space-y-1"><Label>Assureur</Label><Input value={assureur} onChange={(e) => setAssureur(e.target.value)} maxLength={120} /></div>
      )}
      <div className="space-y-1">
        <Label htmlFor="fichier-piece">Fichier (PDF ou photo, 15 Mo au plus)</Label>
        <input id="fichier-piece" ref={fichier} type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic" className="block w-full text-sm" />
      </div>
      <Button type="submit" disabled={enCours} className="gap-1.5">
        {enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Envoyer la pièce
      </Button>
    </form>
  );
}
