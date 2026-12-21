"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { declarerAvancement, repondreSignalement, signalerProbleme, soumettrePrix } from "./actions";

/** Déclarer l'avancement d'une tâche : EN ATTENTE jusqu'à l'approbation de Exemple. */
export function DeclarerAvancement({ tacheId, progressionActuelle, nomEntreprise }: { tacheId: string; progressionActuelle: number; nomEntreprise: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [progression, setProgression] = useState(progressionActuelle);
  const [terminee, setTerminee] = useState(false);
  const [note, setNote] = useState("");
  const [enCours, demarrer] = useTransition();
  const router = useRouter();

  if (!ouvert) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOuvert(true)} data-ouvrir-declaration={tacheId}>
        Déclarer l&apos;avancement
      </Button>
    );
  }
  return (
    <form
      className="mt-3 space-y-3 rounded-md border bg-muted/30 p-3"
      data-form-declaration={tacheId}
      onSubmit={(e) => {
        e.preventDefault();
        demarrer(async () => {
          const r = await declarerAvancement(tacheId, progression, terminee, note);
          if (!r.ok) return void toast.error(r.error ?? "Envoi impossible.");
          toast.success(`Envoyé. ${nomEntreprise} va confirmer votre avancement.`);
          setOuvert(false);
          setNote("");
          router.refresh();
        });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor={`p-${tacheId}`}>Avancement : {terminee ? 100 : progression} %</Label>
        <input
          id={`p-${tacheId}`}
          type="range"
          min={0}
          max={100}
          step={5}
          value={terminee ? 100 : progression}
          disabled={terminee}
          onChange={(e) => setProgression(Number(e.target.value))}
          className="w-full accent-primary"
          data-curseur-progression
        />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={terminee} onChange={(e) => setTerminee(e.target.checked)} data-case-terminee />
        Travail terminé
      </label>
      <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (facultatif)" rows={2} maxLength={2000} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={enCours} data-envoyer-declaration>
          {enCours && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Envoyer
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOuvert(false)}>Annuler</Button>
      </div>
    </form>
  );
}

/** Photos du chantier : une requête par photo (limite de taille par requête du tunnel). */
export function EnvoyerPhotos({ projetId }: { projetId: string }) {
  const entree = useRef<HTMLInputElement>(null);
  const [etat, setEtat] = useState<string | null>(null);
  const router = useRouter();

  async function envoyer(fichiers: FileList) {
    const liste = Array.from(fichiers).slice(0, 10);
    let reussies = 0;
    for (const [i, f] of liste.entries()) {
      setEtat(`Envoi ${i + 1} sur ${liste.length}…`);
      const fd = new FormData();
      fd.set("projetId", projetId);
      fd.set("fichier", f);
      try {
        const r = await fetch("/api/portail/photos", { method: "POST", body: fd });
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        if (r.ok) reussies++;
        else toast.error(`${f.name} : ${j.error ?? "envoi refusé"}`);
      } catch {
        toast.error(`${f.name} : connexion perdue, réessayez.`);
      }
    }
    setEtat(null);
    if (entree.current) entree.current.value = "";
    if (reussies) {
      toast.success(`${reussies} photo${reussies > 1 ? "s" : ""} envoyée${reussies > 1 ? "s" : ""}.`);
      router.refresh();
    }
  }

  return (
    <div>
      <input
        ref={entree}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        multiple
        className="hidden"
        onChange={(e) => e.target.files?.length && void envoyer(e.target.files)}
        data-entree-photos
      />
      <Button size="sm" onClick={() => entree.current?.click()} disabled={etat !== null} className="gap-1.5" data-bouton-photos>
        {etat ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
        {etat ?? "Envoyer des photos"}
      </Button>
      <p className="mt-1 text-xs text-muted-foreground">JPEG, PNG, WebP ou HEIC (iPhone) · 15 Mo par photo · 30 par jour.</p>
    </div>
  );
}

export function SignalerProbleme({ projetId, nomEntreprise }: { projetId: string; nomEntreprise: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [titre, setTitre] = useState("");
  const [texte, setTexte] = useState("");
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  if (!ouvert) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOuvert(true)} data-ouvrir-signalement>
        Signaler un problème
      </Button>
    );
  }
  return (
    <form
      className="space-y-2 rounded-md border bg-muted/30 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        demarrer(async () => {
          const r = await signalerProbleme(projetId, titre, texte);
          if (!r.ok) return void toast.error(r.error ?? "Envoi impossible.");
          toast.success(`Problème signalé. ${nomEntreprise} est avertie.`);
          setOuvert(false);
          setTitre("");
          setTexte("");
          router.refresh();
        });
      }}
      data-form-signalement
    >
      <Input value={titre} onChange={(e) => setTitre(e.target.value)} placeholder="En quelques mots (ex. mur pas droit)" maxLength={160} required />
      <Textarea value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Décrivez le problème" rows={3} maxLength={4000} required />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={enCours}>{enCours && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Envoyer</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOuvert(false)}>Annuler</Button>
      </div>
    </form>
  );
}

export function RepondreSignalement({ signalementId }: { signalementId: string }) {
  const [texte, setTexte] = useState("");
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        demarrer(async () => {
          const r = await repondreSignalement(signalementId, texte);
          if (!r.ok) return void toast.error(r.error ?? "Envoi impossible.");
          setTexte("");
          router.refresh();
        });
      }}
    >
      <Textarea value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Votre message" rows={2} maxLength={4000} required className="flex-1" />
      <Button type="submit" size="icon" disabled={enCours} aria-label="Envoyer">
        {enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
      </Button>
    </form>
  );
}

export function FormulairePrix({ nomEntreprise }: { nomEntreprise: string }) {
  const [v, setV] = useState({ libelle: "", unite: "", prix: "", prixMin: "", prixMax: "", note: "" });
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  const champ = (k: keyof typeof v) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value }) });
  return (
    <form
      className="space-y-3 rounded-lg border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        demarrer(async () => {
          const r = await soumettrePrix(v.libelle, v.unite, v.prix, v.prixMin, v.prixMax, v.note);
          if (!r.ok) return void toast.error(r.error ?? "Envoi impossible.");
          toast.success(`Prix envoyé. ${nomEntreprise} va le confirmer.`);
          setV({ libelle: "", unite: "", prix: "", prixMin: "", prixMax: "", note: "" });
          router.refresh();
        });
      }}
      data-form-prix
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
        <div className="space-y-1"><Label>Travail</Label><Input {...champ("libelle")} placeholder="ex. Pose de céramique au mur" maxLength={160} required /></div>
        <div className="space-y-1"><Label>Unité</Label><Input {...champ("unite")} placeholder="pi², heure…" maxLength={40} required /></div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1"><Label>Prix ($)</Label><Input {...champ("prix")} inputMode="decimal" placeholder="12,50" /></div>
        <div className="space-y-1"><Label>ou de</Label><Input {...champ("prixMin")} inputMode="decimal" /></div>
        <div className="space-y-1"><Label>à</Label><Input {...champ("prixMax")} inputMode="decimal" /></div>
      </div>
      <Textarea {...champ("note")} placeholder="Conditions (matériaux en sus, minimum…)" rows={2} maxLength={500} />
      <Button type="submit" disabled={enCours}>{enCours && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Envoyer ce prix</Button>
    </form>
  );
}
