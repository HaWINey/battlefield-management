"use client";
// Réglage des types de travaux (plan 18 « Porte-à-porte », ticket T1.6) : onglet « Types de travaux » des Réglages.
// Une carte par type, enregistrée à part ; on désactive un type (les leads le gardent), on ne le supprime pas.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ICONES_TYPES } from "@/lib/leads/categorie-regles";
import { ajouterCategorie, enregistrerCategorie, type SaisieCategorie } from "@/app/(app)/leads/categorie-actions";
import { PastilleType } from "./pastille-type";

export interface TypeReglage {
  id: string;
  code: string;
  libelle: string;
  couleur: string;
  icone: string | null;
  ordre: number;
  actif: boolean;
  motsCles: string[];
}

const NOMS_ICONES: Record<string, string> = {
  shovel: "Pelle", trees: "Arbres", "cooking-pot": "Chaudron", "chef-hat": "Toque", bath: "Bain", "shower-head": "Douche",
  "paint-roller": "Rouleau", sofa: "Sofa", hammer: "Marteau", wrench: "Clé", house: "Maison", tag: "Étiquette",
};

const versSaisie = (t: Omit<TypeReglage, "id" | "code">): SaisieCategorie => ({ ...t, motsCles: t.motsCles.join(", ") });

function CarteType({ id, code, initial, onAnnuler }: { id?: string; code?: string; initial: SaisieCategorie; onAnnuler?: () => void }) {
  const router = useRouter();
  const [v, setV] = useState<SaisieCategorie>(initial);
  const [pending, start] = useTransition();
  const modifie = JSON.stringify(v) !== JSON.stringify(initial);
  const set = <K extends keyof SaisieCategorie>(k: K, x: SaisieCategorie[K]) => setV((p) => ({ ...p, [k]: x }));
  const enregistrer = () =>
    start(async () => {
      const r = id ? await enregistrerCategorie(id, v) : await ajouterCategorie(v);
      if (!r.ok) return void toast.error(r.error ?? "Erreur");
      toast.success(id ? "Type enregistré" : "Type ajouté");
      onAnnuler?.();
      router.refresh();
    });
  return (
    <div className={`rounded-lg border bg-card p-4 ${v.actif ? "" : "opacity-70"}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PastilleType categorie={{ libelle: v.libelle || "Nouveau type", couleur: /^#[0-9a-f]{6}$/i.test(v.couleur) ? v.couleur : "#6b7280", icone: v.icone }} />
          {code && <span className="font-mono text-xs text-muted-foreground">{code}</span>}
          {!v.actif && <span className="text-xs text-muted-foreground">désactivé</span>}
        </div>
        <label className="flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={v.actif} onChange={(e) => set("actif", e.target.checked)} className="h-3.5 w-3.5" /> Actif
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
        <label className="text-xs font-medium">
          Libellé
          <Input value={v.libelle} maxLength={60} onChange={(e) => set("libelle", e.target.value)} className="mt-1" />
        </label>
        <label className="text-xs font-medium">
          Couleur
          <input type="color" value={v.couleur} onChange={(e) => set("couleur", e.target.value)} className="mt-1 block h-9 w-14 cursor-pointer rounded-md border bg-background p-1" />
        </label>
        <label className="text-xs font-medium">
          Pictogramme
          <select value={v.icone ?? "tag"} onChange={(e) => set("icone", e.target.value)} className="mt-1 block h-9 rounded-md border bg-background px-2 text-sm">
            {ICONES_TYPES.map((i) => (
              <option key={i} value={i}>{NOMS_ICONES[i] ?? i}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium">
          Ordre
          <Input type="number" min={0} max={999} value={v.ordre} onChange={(e) => set("ordre", Number(e.target.value))} className="mt-1 w-20" />
        </label>
      </div>
      <label className="mt-3 block text-xs font-medium">
        Mots-clés du classement automatique <span className="font-normal text-muted-foreground">(séparés par des virgules ; accents et majuscules ignorés)</span>
        <Textarea value={v.motsCles} rows={3} onChange={(e) => set("motsCles", e.target.value)} className="mt-1 text-xs" />
      </label>
      <div className="mt-3 flex justify-end gap-2">
        {onAnnuler && (
          <Button type="button" variant="ghost" size="sm" onClick={onAnnuler} disabled={pending}>
            Annuler
          </Button>
        )}
        <Button type="button" size="sm" onClick={enregistrer} disabled={pending || (!!id && !modifie)}>
          {id ? "Enregistrer" : "Ajouter"}
        </Button>
      </div>
    </div>
  );
}

export function ReglageTypesTravaux({ types }: { types: TypeReglage[] }) {
  const [ajout, setAjout] = useState(false);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold">Types de travaux</h2>
        <p className="text-sm text-muted-foreground">
          Chaque lead prend la couleur et le pictogramme de son type (tableau des leads, liste, fiche, carte du porte-à-porte).
          Le type est choisi par les mots-clés de la demande, puis par l&apos;IA si c&apos;est ambigu ; un choix fait à la main sur la fiche n&apos;est jamais remplacé.
        </p>
      </div>
      {types.map((t) => (
        <CarteType key={`${t.id}:${t.libelle}:${t.couleur}:${t.ordre}:${t.actif}`} id={t.id} code={t.code} initial={versSaisie(t)} />
      ))}
      {ajout ? (
        <CarteType initial={{ libelle: "", couleur: "#475569", icone: "tag", ordre: (types.at(-1)?.ordre ?? 0) + 1, actif: true, motsCles: "" }} onAnnuler={() => setAjout(false)} />
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => setAjout(true)}>
          <Plus className="h-4 w-4" /> Ajouter un type
        </Button>
      )}
    </div>
  );
}
