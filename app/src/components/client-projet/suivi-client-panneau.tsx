"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, ExternalLink, Eye, EyeOff, Loader2, Send } from "lucide-react";
import { demanderEnvoiLienSuivi, photoVisibleClient } from "@/app/(app)/projets/client-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { montrerACopier } from "@/components/ui/confirmation";

interface Photo { id: string; nom: string; date: string; visibleClient: boolean }

const jour = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short", timeZone: "UTC" });

/** Partie interactive de « Suivi du client » : lien, envoi par approbation, photos visibles au client. */
export function PanneauSuiviClient({ projectId, lien, photos }: { projectId: string; lien: string; photos: Photo[] }) {
  const router = useRouter();
  const [visibles, setVisibles] = useState<Record<string, boolean>>(() => Object.fromEntries(photos.map((p) => [p.id, p.visibleClient])));
  const [envoi, lancerEnvoi] = useTransition();
  const [enCours, setEnCours] = useState<string | null>(null);
  const nb = Object.values(visibles).filter(Boolean).length;

  async function copier() {
    try {
      await navigator.clipboard.writeText(lien);
      toast.success("Lien copié");
    } catch {
      await montrerACopier("Copier le lien", lien);
    }
  }

  function envoyer() {
    lancerEnvoi(async () => {
      const r = await demanderEnvoiLienSuivi(projectId);
      if (r.ok) toast.success("message" in r && r.message ? r.message : "Demande créée.");
      else toast.error(r.error ?? "Erreur");
      router.refresh();
    });
  }

  async function basculer(id: string) {
    const voulu = !visibles[id];
    setEnCours(id);
    setVisibles((v) => ({ ...v, [id]: voulu }));
    const r = await photoVisibleClient(id, voulu);
    setEnCours(null);
    if (!r.ok) {
      setVisibles((v) => ({ ...v, [id]: !voulu }));
      toast.error(r.error ?? "Erreur");
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          Le client y voit l&apos;étape, les dates, le déroulement, les photos cochées ci-dessous et ce qu&apos;il doit préparer. Jamais de coût, d&apos;heures ni de fournisseur.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Input readOnly value={lien} className="min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Lien de suivi du client" />
          <Button type="button" variant="outline" size="sm" onClick={copier}><Copy className="mr-1 h-4 w-4" /> Copier</Button>
          <Button type="button" variant="outline" size="sm" asChild>
            <a href={lien} target="_blank" rel="noreferrer"><ExternalLink className="mr-1 h-4 w-4" /> Ouvrir</a>
          </Button>
          <Button type="button" size="sm" onClick={envoyer} disabled={envoi} title="Crée une demande d'approbation : rien ne part avant l'approbation">
            {envoi ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />} Envoyer au client
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">« Envoyer au client » crée une demande d&apos;approbation (courriel sans montant) ; rien ne part avant l&apos;approbation.</p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Photos visibles au client <span className="font-normal text-muted-foreground">({nb} sur {photos.length})</span></p>
        {photos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune photo rattachée au projet pour le moment.</p>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6" data-photos-suivi>
            {photos.map((p) => {
              const v = !!visibles[p.id];
              return (
                <li key={p.id}>
                  <label className={`relative block cursor-pointer overflow-hidden rounded-md border-2 ${v ? "border-primary" : "border-transparent opacity-70"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- vignette servie par /api/files */}
                    <img src={`/api/files/${encodeURIComponent(p.id)}?w=320`} alt={p.nom} loading="lazy" className="aspect-square w-full object-cover" />
                    <span className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-black/55 px-1.5 py-1 text-xs text-white">
                      <span className="flex items-center gap-1">
                        <input type="checkbox" checked={v} disabled={enCours === p.id} onChange={() => basculer(p.id)} className="h-3.5 w-3.5" aria-label={`Visible au client : ${p.nom}`} />
                        {v ? <Eye className="h-3 w-3" aria-hidden /> : <EyeOff className="h-3 w-3" aria-hidden />}
                      </span>
                      <span>{jour(p.date)}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
