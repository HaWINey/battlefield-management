"use client";

import { useState, useTransition } from "react";
import { CalendarDays, Plus, Trash2 } from "lucide-react";
import type { ContentPlateforme, ContentPostStatus } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createContentPost, deleteContentPost, setContentPostStatus } from "./actions";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

export interface ContentPostRow {
  id: string;
  titre: string;
  plateforme: ContentPlateforme;
  statut: ContentPostStatus;
  datePrevue: string | null;
  contenu: string | null;
  hashtags: string | null;
  projectName: string | null;
}

const STATUTS: { id: ContentPostStatus; label: string }[] = [
  { id: "IDEE", label: "Idées" },
  { id: "BROUILLON", label: "Brouillons" },
  { id: "PLANIFIE", label: "Planifiés" },
  { id: "PUBLIE", label: "Publiés" },
];

const PLATEFORMES: { id: ContentPlateforme; label: string }[] = [
  { id: "FACEBOOK", label: "Facebook" },
  { id: "INSTAGRAM", label: "Instagram" },
  { id: "GOOGLE_BUSINESS", label: "Google Business" },
  { id: "SITE_WEB", label: "Site web" },
  { id: "AUTRE", label: "Autre" },
];

const PLATEFORME_LABEL = Object.fromEntries(PLATEFORMES.map((p) => [p.id, p.label]));

export function ContentBoard({
  posts,
  projets,
}: {
  posts: ContentPostRow[];
  projets: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit(form: FormData) {
    setError(null);
    startTransition(async () => {
      const res = await createContentPost({
        titre: String(form.get("titre") ?? ""),
        plateforme: (String(form.get("plateforme")) || "FACEBOOK") as ContentPlateforme,
        datePrevue: String(form.get("datePrevue") ?? "") || undefined,
        contenu: String(form.get("contenu") ?? "") || undefined,
        hashtags: String(form.get("hashtags") ?? "") || undefined,
        projectId: String(form.get("projectId") ?? "") || undefined,
      });
      if (!res.ok) setError(res.error ?? "Erreur");
      else setOpen(false);
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {posts.length} publication{posts.length > 1 ? "s" : ""} au calendrier
        </p>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <Plus className="h-4 w-4" /> Nouvelle publication
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Nouvelle publication</DialogTitle>
            </DialogHeader>
            <form action={submit} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="cp-titre">Titre</Label>
                <Input id="cp-titre" name="titre" required placeholder="Avant/après — pavé uni à Lévis" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cp-plateforme">Plateforme</Label>
                  <select
                    id="cp-plateforme"
                    name="plateforme"
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {PLATEFORMES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cp-date">Date prévue</Label>
                  <Input id="cp-date" name="datePrevue" type="date" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cp-projet">Projet lié (avant/après)</Label>
                <ListeCherchable id="cp-projet" name="projectId" vide="— Aucun —" options={projets.map((p) => ({ valeur: p.id, libelle: p.name }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cp-contenu">Texte</Label>
                <Textarea id="cp-contenu" name="contenu" rows={4} placeholder="Texte de la publication…" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cp-hashtags">Hashtags</Label>
                <Input id="cp-hashtags" name="hashtags" placeholder="#paveuni #levis #amenagement" />
              </div>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <div className="flex justify-end">
                <Button type="submit" disabled={pending}>
                  Créer
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {STATUTS.map((s) => {
          const items = posts.filter((p) => p.statut === s.id);
          return (
            <Card key={s.id}>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between text-sm">
                  {s.label}
                  <Badge variant="secondary">{items.length}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {items.length === 0 && (
                  <p className="text-xs text-muted-foreground">Rien pour l&apos;instant.</p>
                )}
                {items.map((p) => (
                  <div key={p.id} className="rounded-lg border bg-card p-3 text-sm">
                    <p className="font-medium leading-snug">{p.titre}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>{PLATEFORME_LABEL[p.plateforme]}</span>
                      {p.datePrevue && (
                        <span className="flex items-center gap-1">
                          <CalendarDays className="h-3 w-3" /> {p.datePrevue}
                        </span>
                      )}
                      {p.projectName && <span>· {p.projectName}</span>}
                    </p>
                    <div className="mt-2 flex items-center gap-1">
                      {s.id !== "PUBLIE" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={pending}
                          onClick={() =>
                            startTransition(async () => {
                              const next: ContentPostStatus =
                                s.id === "IDEE" ? "BROUILLON" : s.id === "BROUILLON" ? "PLANIFIE" : "PUBLIE";
                              await setContentPostStatus(p.id, next);
                            })
                          }
                        >
                          {s.id === "IDEE" ? "→ Brouillon" : s.id === "BROUILLON" ? "→ Planifié" : "→ Publié"}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                        disabled={pending}
                        onClick={() => startTransition(async () => void (await deleteContentPost(p.id)))}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
