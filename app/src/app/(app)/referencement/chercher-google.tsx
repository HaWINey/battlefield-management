"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, MapPin } from "lucide-react";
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
import { chercherPartenairesGoogle } from "./actions";

/** Requête proposée selon le type choisi (modifiable). */
const REQUETE_PAR_TYPE: Record<string, string> = {
  "Designer intérieur": "designer d'intérieur",
  "Courtier immobilier": "courtier immobilier",
  Architecte: "architecte résidentiel",
};

const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

/**
 * Recherche de designers / courtiers par Google Places (API officielle, payante).
 * Chaque page de 20 résultats = 1 appel compté sur le plafond du mois.
 */
export function ChercherGoogle({
  types,
  cleConfiguree,
  appelsMois,
  plafondMois,
}: {
  types: string[];
  cleConfiguree: boolean;
  appelsMois: number;
  plafondMois: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("Designer intérieur");
  const [quoi, setQuoi] = useState(REQUETE_PAR_TYPE["Designer intérieur"]);
  const [ou, setOu] = useState("Québec");
  const [pages, setPages] = useState(1);
  const [pending, start] = useTransition();

  const restants = Math.max(0, plafondMois - appelsMois);
  const requete = `${quoi.trim()} ${ou.trim()}`.trim();
  const choixTypes = Array.from(new Set(["Designer intérieur", "Courtier immobilier", "Architecte", ...types]));

  function changerType(t: string) {
    setType(t);
    if (REQUETE_PAR_TYPE[t]) setQuoi(REQUETE_PAR_TYPE[t]);
  }

  function lancer() {
    start(async () => {
      const r = await chercherPartenairesGoogle({ type, requete, pages });
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      const morceaux = [`${r.crees} ajouté(s)`];
      if (r.existants) morceaux.push(`${r.existants} déjà présent(s)`);
      if (r.avecSite) morceaux.push(`courriel cherché sur ${r.avecSite} site(s) dans les prochaines minutes`);
      if (r.arretQuota) morceaux.push("arrêt : plafond du mois atteint");
      toast.success(`${r.trouves} résultat(s) Google — ${morceaux.join(" · ")}`);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" data-google="ouvrir">
          <MapPin className="h-4 w-4" /> Chercher sur Google
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Chercher des partenaires sur Google</DialogTitle>
        </DialogHeader>
        {!cleConfiguree ? (
          <p data-google="sans-cle" className="rounded-md border border-warning-bord bg-warning-doux p-3 text-sm text-warning">
            La recherche Google n&apos;est pas encore configurée : il manque la clé de l&apos;API Google Places
            (GOOGLE_PLACES_API_KEY).
          </p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Recherche officielle Google Maps. On récupère le nom, le téléphone, la ville et le site ; le courriel
              est ensuite cherché sur le site de chaque entreprise (quelques minutes).
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="g-type">Type de partenaire</Label>
              <select id="g-type" className={selectCls} value={type} onChange={(e) => changerType(e.target.value)}>
                {choixTypes.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="g-quoi">Quoi</Label>
                <Input id="g-quoi" value={quoi} onChange={(e) => setQuoi(e.target.value)} maxLength={120} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="g-ou">Où</Label>
                <Input id="g-ou" value={ou} onChange={(e) => setOu(e.target.value)} maxLength={60} placeholder="Québec, Lévis…" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="g-pages">Nombre de résultats</Label>
              <select id="g-pages" className={selectCls} value={pages} onChange={(e) => setPages(Number(e.target.value))}>
                <option value={1}>Jusqu&apos;à 20 (1 recherche)</option>
                <option value={2}>Jusqu&apos;à 40 (2 recherches)</option>
                <option value={3}>Jusqu&apos;à 60 (3 recherches)</option>
              </select>
            </div>
            <p data-google="quota" className="text-xs text-muted-foreground">
              Ce mois-ci : {appelsMois} recherche(s) sur {plafondMois} permises ({restants} restante{restants > 1 ? "s" : ""}).
              Les fiches déjà présentes ne sont pas recréées.
            </p>
          </div>
        )}
        <DialogFooter>
          <Button
            data-google="lancer"
            onClick={lancer}
            disabled={pending || !cleConfiguree || restants === 0 || requete.length < 3}
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
            {pending ? "Recherche…" : `Chercher « ${requete} »`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
