"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Globe, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { importerLeadsParSite } from "./actions";

/**
 * Import de leads par site web — pour les métiers SANS licence RBQ (design
 * intérieur, peinture, paysagement résidentiel…) absents du registre RBQ.
 */
export function ImportWebLeads() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [urls, setUrls] = useState("");
  const [categorie, setCategorie] = useState("Design intérieur");
  const [pending, start] = useTransition();

  function lancer() {
    start(async () => {
      const r = await importerLeadsParSite(urls, categorie);
      if (r.ok) {
        const parts = [`${r.crees ?? 0} lead(s) importé(s)`];
        if (r.existants) parts.push(`${r.existants} déjà présent(s)`);
        toast.success(parts.join(" · ") + ` (${r.pages ?? 0} site(s))`);
        setOpen(false);
        setUrls("");
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Globe className="h-4 w-4" /> Importer par site (sans RBQ)
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importer des leads par site web</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Pour les métiers <strong>sans licence RBQ</strong> (design intérieur, peinture,
            paysagement résidentiel…) qui n&apos;apparaissent pas dans le registre. Colle des
            adresses de pages listant ces entreprises — page « Notre équipe / Nos designers »
            d&apos;un studio, ou le site d&apos;une entreprise (une URL par ligne, max 15). On lit
            chaque page en respectant son <code>robots.txt</code> et on crée un lead par courriel.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="wl-cat">Catégorie</Label>
            <Input id="wl-cat" list="wl-cats" value={categorie} onChange={(e) => setCategorie(e.target.value)} placeholder="Design intérieur" />
            <datalist id="wl-cats">
              <option value="Design intérieur" />
              <option value="Peinture" />
              <option value="Paysagement résidentiel" />
              <option value="Déneigement" />
            </datalist>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wl-urls">Adresses des sites</Label>
            <Textarea
              id="wl-urls"
              rows={7}
              className="font-mono text-xs"
              placeholder={"https://studio-design.com/notre-equipe\nhttps://designer-quebec.com/contact"}
              value={urls}
              onChange={(e) => setUrls(e.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            ⚠️ On ne scrape jamais Google ni les annuaires interdits. Noms/téléphones déduits au
            mieux — à compléter. Ces leads apparaissent avec la source « Site web » et sont scorés par l&apos;IA.
          </p>
        </div>
        <DialogFooter>
          <Button onClick={lancer} disabled={pending || !urls.trim()}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
            {pending ? "Lecture des sites…" : "Importer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
