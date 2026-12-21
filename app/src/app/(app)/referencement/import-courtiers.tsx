"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Loader2 } from "lucide-react";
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
import { importerCourtiers } from "./actions";

/** Importe des courtiers en collant des URLs de pages « équipe/courtiers » d'agences. */
export function ImportCourtiers() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [urls, setUrls] = useState("");
  const [type, setType] = useState("Courtier immobilier");
  const [pending, start] = useTransition();

  function lancer() {
    start(async () => {
      const r = await importerCourtiers(urls, type);
      if (r.ok) {
        const parts = [`${r.crees ?? 0} partenaire(s) importé(s)`];
        if (r.existants) parts.push(`${r.existants} déjà présent(s)`);
        toast.success(parts.join(" · ") + ` (${r.pages ?? 0} site(s) lus)`);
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
          <Download className="h-4 w-4" /> Importer des courtiers (par site)
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importer des courtiers depuis des sites</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Collez les adresses de pages qui listent des courtiers — par exemple la page
            « Notre équipe / Nos courtiers » d&apos;une agence, ou le site d&apos;un courtier
            (une URL par ligne, max 15). On lit chaque page (en respectant son <code>robots.txt</code>)
            et on crée un référenceur par courriel trouvé. Quand la page a une fiche par courtier, on
            lit aussi son nom, son cellulaire, son agence et sa ville.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="import-type">Type de partenaire</Label>
            <Input
              id="import-type"
              list="import-types"
              value={type}
              onChange={(e) => setType(e.target.value)}
              placeholder="Courtier immobilier"
            />
            <datalist id="import-types">
              <option value="Courtier immobilier" />
              <option value="Designer d'intérieur" />
              <option value="Architecte" />
              <option value="Notaire" />
            </datalist>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="urls">Adresses des sites</Label>
            <Textarea
              id="urls"
              rows={7}
              className="font-mono text-xs"
              placeholder={"https://www.courtiers.exemple.ca/fr/qc/quebec/agents/\nhttps://www.courtiers.exemple.ca/fr/qc/quebec/agents/2/\nhttps://agence-immobiliere.com/notre-equipe"}
              value={urls}
              onChange={(e) => setUrls(e.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            ⚠️ On ne scrape jamais Google ni Centris (conditions d&apos;utilisation). Vérifiez les fiches
            importées et complétez au besoin. Vérifiez le droit de contacter avant d&apos;envoyer une campagne.
          </p>
        </div>
        <DialogFooter>
          <Button onClick={lancer} disabled={pending || !urls.trim()}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {pending ? "Lecture des sites…" : "Importer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
