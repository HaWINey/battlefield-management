"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { lancerScrapeRbq } from "./actions";
import { metiersParGroupe, codesPourMetiers } from "@/lib/scrapers/rbq-metiers";

const REGIONS = [
  "Capitale-Nationale",
  "Chaudière-Appalaches",
  "Montérégie",
  "Estrie",
  "Centre-du-Québec",
  "Mauricie",
  "Lanaudière",
  "Laurentides",
  "Montréal",
  "Laval",
  "Outaouais",
  "Bas-Saint-Laurent",
  "Saguenay--Lac-Saint-Jean",
];

export function ScrapeButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [regions, setRegions] = useState<Set<string>>(new Set(["Capitale-Nationale", "Chaudière-Appalaches"]));
  const [metiers, setMetiers] = useState<Set<string>>(new Set());
  const [rechercheMetier, setRechercheMetier] = useState("");
  const [type, setType] = useState<"" | "GENERALE" | "SPECIALISEE">("");
  const [limit, setLimit] = useState(200);

  const groupes = useMemo(() => {
    const q = rechercheMetier
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .trim();
    return metiersParGroupe()
      .map((g) => ({
        groupe: g.groupe,
        metiers: q
          ? g.metiers.filter((m) =>
              m.nom.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q),
            )
          : g.metiers,
      }))
      .filter((g) => g.metiers.length > 0);
  }, [rechercheMetier]);

  function toggle<T>(set: Set<T>, v: T, setter: (s: Set<T>) => void) {
    const n = new Set(set);
    n.has(v) ? n.delete(v) : n.add(v);
    setter(n);
  }

  function lancer() {
    const sousCategories = codesPourMetiers(Array.from(metiers));
    start(async () => {
      const r = await lancerScrapeRbq({
        regions: Array.from(regions),
        sousCategories,
        typeEntrepreneur: type || undefined,
        limit,
      });
      if (r.ok) {
        toast.success("Scrape lancé — les leads apparaîtront d'ici quelques minutes.");
        setOpen(false);
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  const cb = "h-4 w-4 accent-[hsl(var(--primary))]";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Download className="h-4 w-4" /> Lancer un scrape
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Trouver des entreprises par métier (RBQ)</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Choisissez un ou plusieurs corps de métier : on trouve les entreprises qui
            détiennent la licence RBQ correspondante, dédoublonnées puis scorées par l&apos;IA.
          </p>

          <div className="space-y-2">
            <Label>Régions</Label>
            <div className="grid grid-cols-2 gap-1.5">
              {REGIONS.map((r) => (
                <label key={r} className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" className={cb} checked={regions.has(r)} onChange={() => toggle(regions, r, setRegions)} />
                  {r}
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Corps de métier {metiers.size > 0 && <span className="text-muted-foreground">({metiers.size})</span>}</Label>
              {metiers.size > 0 && (
                <button type="button" className="text-xs text-primary hover:underline" onClick={() => setMetiers(new Set())}>
                  Tout décocher
                </button>
              )}
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Rechercher un métier (couvreur, maçon, électricien…)"
                value={rechercheMetier}
                onChange={(e) => setRechercheMetier(e.target.value)}
              />
            </div>
            <div className="max-h-64 space-y-3 overflow-y-auto rounded-md border p-3">
              {groupes.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted-foreground">
                  Aucun métier RBQ ne correspond. La peinture, le paysagement résidentiel et
                  le déneigement ne sont pas des métiers licenciés RBQ.
                </p>
              ) : (
                groupes.map((g) => (
                  <div key={g.groupe} className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">{g.groupe}</p>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {g.metiers.map((m) => (
                        <label key={m.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <input type="checkbox" className={cb} checked={metiers.has(m.id)} onChange={() => toggle(metiers, m.id, setMetiers)} />
                          {m.nom}
                        </label>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
            <p className="text-xs text-muted-foreground">Aucun métier coché = toutes les entreprises des régions choisies.</p>
          </div>

          <div className="space-y-2">
            <Label>Type d&apos;entrepreneur</Label>
            <div className="flex flex-wrap gap-3 text-sm">
              {[
                { v: "", l: "Tous" },
                { v: "GENERALE", l: "Entrepreneur général" },
                { v: "SPECIALISEE", l: "Métiers spécialisés" },
              ].map((o) => (
                <label key={o.v} className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="type-entrepreneur"
                    className={cb}
                    checked={type === o.v}
                    onChange={() => setType(o.v as "" | "GENERALE" | "SPECIALISEE")}
                  />
                  {o.l}
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="scr-limit">Nombre maximal d&apos;entreprises</Label>
            <Input id="scr-limit" type="number" min={10} max={5000} value={limit} onChange={(e) => setLimit(Number(e.target.value) || 200)} className="w-32" />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={lancer} disabled={pending || regions.size === 0}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {pending ? "Lancement…" : "Lancer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
