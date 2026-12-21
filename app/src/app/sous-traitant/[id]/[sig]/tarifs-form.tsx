"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ArticlePrix } from "@/lib/sous-traitants/articles-prix";

const GAMMES = [
  { v: "ECONOMIQUE", l: "Économique", d: "bon travail au meilleur prix" },
  { v: "MILIEU", l: "Milieu de gamme", d: "le bon équilibre qualité-prix" },
  { v: "HAUT_DE_GAMME", l: "Haut de gamme", d: "finition soignée, projets exigeants" },
];

export function TarifsForm({ id, sig, articles, dejaRempli }: { id: string; sig: string; articles: ArticlePrix[]; dejaRempli: boolean }) {
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState(false);
  const [fichiers, setFichiers] = useState<File[]>([]);

  if (fait) {
    return (
      <div data-tarifs="envoye" className="flex items-start gap-3 rounded-xl border bg-card p-6 text-sm shadow-sm">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
        <p>Merci! Vos tarifs sont bien reçus. l'admin vous contactera dès qu&apos;un projet correspond à votre travail.</p>
      </div>
    );
  }

  async function envoyer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErreur(null);
    const fd = new FormData(e.currentTarget);
    fd.delete("fichiers");
    for (const f of fichiers) fd.append("fichiers", f);
    fd.set("id", id);
    fd.set("sig", sig);
    try {
      const r = await fetch("/api/sous-traitant/tarifs", { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (r.ok && j.ok) setFait(true);
      else setErreur(j.error ?? "Une erreur est survenue.");
    } catch {
      setErreur("Connexion impossible. Réessayez dans un instant.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={envoyer} className="space-y-6 rounded-xl border bg-card p-6 shadow-sm">
      {dejaRempli && <p className="rounded-md bg-muted p-3 text-sm">Vous avez déjà envoyé vos tarifs : vous pouvez les compléter ou les mettre à jour ici.</p>}
      <div className="space-y-3">
        <h2 className="font-semibold">Vos prix (avant taxes)</h2>
        <p className="text-xs text-muted-foreground">Remplissez ce que vous pouvez : un prix, ou une fourchette dans « Précisions » (ex. « 6 à 8 $ selon le format »).</p>
        {articles.map((a) => (
          <div key={a.cle} className="grid gap-2 sm:grid-cols-[1fr_9rem]">
            <div>
              <Label htmlFor={`prix_${a.cle}`}>{a.libelle}</Label>
              {a.aide && <p className="text-xs text-muted-foreground">{a.aide}</p>}
              <Input name={`note_${a.cle}`} placeholder="Précisions (inclus, minimum…)" className="mt-1" />
            </div>
            <div className="flex items-end gap-1">
              <Input id={`prix_${a.cle}`} name={`prix_${a.cle}`} inputMode="decimal" placeholder="0,00" />
              <span className="whitespace-nowrap pb-2 text-xs text-muted-foreground">$ / {a.unite}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <h2 className="font-semibold">Votre service</h2>
        <p className="text-sm text-muted-foreground">Comment décririez-vous votre service?</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {GAMMES.map((g) => (
            <label key={g.v} className="flex cursor-pointer gap-2 rounded-md border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
              <input type="radio" name="gamme" value={g.v} className="mt-1" />
              <span><strong>{g.l}</strong><span className="block text-xs text-muted-foreground">{g.d}</span></span>
            </label>
          ))}
        </div>
        <Textarea name="description" maxLength={500} placeholder="En une phrase, votre spécialité ou ce qui vous distingue (facultatif)" />
      </div>

      <div className="space-y-2">
        <h2 className="font-semibold">Votre liste de prix (facultatif)</h2>
        <p className="text-sm text-muted-foreground">PDF, photo ou Excel : jusqu&apos;à 5 fichiers de 15 Mo.</p>
        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed p-3 text-sm">
          <Paperclip className="h-4 w-4" />
          <span>{fichiers.length ? fichiers.map((f) => f.name).join(", ") : "Choisir des fichiers"}</span>
          <input
            type="file"
            name="fichiers"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.xlsx,.xls,.csv,.doc,.docx"
            className="hidden"
            onChange={(e) => setFichiers(Array.from(e.target.files ?? []).slice(0, 5))}
          />
        </label>
      </div>

      <div className="space-y-2">
        <h2 className="font-semibold">Autres infos</h2>
        <Input name="delai" placeholder="Délai habituel avant de commencer (ex. 2 semaines)" />
        <Input name="zone" placeholder="Secteurs desservis (ex. Québec, Lévis, Rive-Nord)" />
        <Textarea name="commentaire" maxLength={2000} placeholder="Commentaire (facultatif)" />
        <label className="flex items-start gap-2 rounded-md bg-muted/60 p-3 text-sm">
          <input type="checkbox" name="referencement" value="oui" className="mt-1" />
          <span>Je veux aussi rejoindre le <strong>programme de référencement</strong> : une commission pour chaque client que je réfère à Exemple (entente écrite envoyée par l'admin).</span>
        </label>
      </div>

      {erreur && <p className="text-sm text-destructive">{erreur}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={busy} data-tarifs="envoyer">
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Envoyer mes tarifs
      </Button>
    </form>
  );
}
