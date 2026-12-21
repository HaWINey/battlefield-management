"use client";

import { useState, useTransition } from "react";
import { Check, Loader2 } from "lucide-react";
import type { BrandProfile } from "@/lib/marketing/brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveBrandAction } from "./actions";

export function BrandForm({ initial, nomEntreprise }: { initial: BrandProfile; nomEntreprise: string }) {
  const [profile, setProfile] = useState<BrandProfile>(initial);
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function set<K extends keyof BrandProfile>(key: K, value: BrandProfile[K]) {
    setSaved(false);
    setProfile((p) => ({ ...p, [key]: value }));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profil de marque</CardTitle>
        <p className="text-sm text-muted-foreground">
          Ce profil est injecté dans tous les assistants marketing IA pour garder le contenu
          généré aligné sur l&apos;identité de {nomEntreprise}.
        </p>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            startTransition(async () => {
              const res = await saveBrandAction(profile);
              if (!res.ok) setError(res.error ?? "Erreur");
              else setSaved(true);
            });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="b-nom">Nom d&apos;affichage</Label>
              <Input
                id="b-nom"
                value={profile.nomAffichage}
                onChange={(e) => set("nomAffichage", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="b-slogan">Slogan</Label>
              <Input
                id="b-slogan"
                value={profile.slogan}
                onChange={(e) => set("slogan", e.target.value)}
                placeholder="À définir…"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="b-couleurs">Couleurs (hex, séparées par des virgules)</Label>
            <div className="flex items-center gap-2">
              <Input
                id="b-couleurs"
                value={profile.couleurs.join(", ")}
                onChange={(e) => set("couleurs", e.target.value.split(","))}
              />
              <div className="flex shrink-0 gap-1">
                {profile.couleurs
                  .map((c) => c.trim())
                  .filter((c) => /^#[0-9a-fA-F]{3,8}$/.test(c))
                  .map((c) => (
                    <span
                      key={c}
                      className="h-8 w-8 rounded-md border"
                      style={{ backgroundColor: c }}
                      title={c}
                    />
                  ))}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="b-polices">Polices</Label>
            <Input
              id="b-polices"
              value={profile.polices}
              onChange={(e) => set("polices", e.target.value)}
              placeholder="Ex. Inter pour le web, gras pour les titres"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="b-ton">Ton de voix</Label>
              <Textarea
                id="b-ton"
                rows={3}
                value={profile.tonVoix}
                onChange={(e) => set("tonVoix", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="b-valeurs">Valeurs</Label>
              <Textarea
                id="b-valeurs"
                rows={3}
                value={profile.valeurs}
                onChange={(e) => set("valeurs", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="b-public">Public cible</Label>
            <Textarea
              id="b-public"
              rows={2}
              value={profile.publicCible}
              onChange={(e) => set("publicCible", e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="b-interdits">Interdits (jamais dans le contenu)</Label>
            <Textarea
              id="b-interdits"
              rows={2}
              value={profile.interdits}
              onChange={(e) => set("interdits", e.target.value)}
            />
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Enregistrer
            </Button>
            {saved && (
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <Check className="h-4 w-4 text-primary" /> Profil enregistré
              </span>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
