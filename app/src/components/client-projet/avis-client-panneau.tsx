"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, Loader2, Star } from "lucide-react";
import { photoAvisClient } from "@/app/(app)/projets/client-actions";
import { sendReviewRequest } from "@/app/(app)/projets/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Moment = "AVANT" | "APRES" | null;
interface Photo { id: string; nom: string; date: string; moment: Moment }

export function AvisClientPanneau({ projectId, photos, lien, aContact, googleConfigure, peutEnvoyer }: { projectId: string; photos: Photo[]; lien: string; aContact: boolean; googleConfigure: boolean; peutEnvoyer: boolean }) {
  const router = useRouter();
  const [choix, setChoix] = useState<Record<string, Moment>>(() => Object.fromEntries(photos.map((p) => [p.id, p.moment])));
  const [enCours, demarrer] = useTransition();
  const [confirmer, setConfirmer] = useState(false);
  const nb = Object.values(choix).filter(Boolean).length;

  function choisir(id: string, moment: Moment) {
    const avant = choix[id] ?? null;
    const nouveau = avant === moment ? null : moment;
    setChoix((c) => ({ ...c, [id]: nouveau })); // optimiste
    demarrer(async () => {
      const r = await photoAvisClient(id, nouveau);
      if (!r.ok) { setChoix((c) => ({ ...c, [id]: avant })); toast.error(("error" in r && r.error) || "Erreur"); }
    });
  }

  return (
    <Card data-avis-client>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <Star className="h-4 w-4" /> Demande d&apos;avis avec photos avant / après
          <span className="text-xs font-normal text-muted-foreground">{nb} photo{nb > 1 ? "s" : ""} choisie{nb > 1 ? "s" : ""}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Marque les photos « Avant » et « Après » : le client les retrouve sur sa page d&apos;avis, les enregistre et les publie avec son avis Google. Sans photo choisie, la demande d&apos;avis part avec le lien Google seul, comme avant.
        </p>
        {photos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune photo sur ce projet pour l&apos;instant (onglet Résumé, chronologie).</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {photos.map((p) => {
              const m = choix[p.id] ?? null;
              return (
                <div key={p.id} className={cn("overflow-hidden rounded-md border", m && "ring-2 ring-primary")}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${p.id}?w=480`} alt={p.nom} loading="lazy" className="aspect-square w-full object-cover" />
                  <div className="grid grid-cols-2 text-xs">
                    {(["AVANT", "APRES"] as const).map((x) => (
                      <button key={x} type="button" aria-pressed={m === x} onClick={() => choisir(p.id, x)} className={cn("min-h-9 border-t font-medium", x === "APRES" && "border-l", m === x ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                        {x === "AVANT" ? "Avant" : "Après"}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {nb > 0 && (
            <Button asChild variant="outline" size="sm">
              <a href={lien} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /> Voir la page du client</a>
            </Button>
          )}
          {peutEnvoyer && !confirmer && (
            <Button type="button" size="sm" disabled={enCours || !aContact || !googleConfigure} onClick={() => setConfirmer(true)}>
              <Star className="h-4 w-4" /> Envoyer la demande d&apos;avis
            </Button>
          )}
          {peutEnvoyer && confirmer && (
            <>
              <span className="text-sm">Envoyer au client par texto et courriel{nb > 0 ? `, avec ses ${nb} photo${nb > 1 ? "s" : ""}` : ""} ?</span>
              <Button
                type="button" size="sm" disabled={enCours}
                onClick={() => demarrer(async () => {
                  const r = await sendReviewRequest(projectId);
                  setConfirmer(false);
                  // Envoi partiel (ex. texto refusé : client désabonné) : avertissement en clair, pas un succès vert (L2B-05).
                  if (r.ok) { if (r.error) toast.warning(r.error); else toast.success("Demande d'avis envoyée"); router.refresh(); } else toast.error(r.error ?? "Erreur");
                })}
              >
                {enCours && <Loader2 className="h-4 w-4 animate-spin" />} Oui, envoyer
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmer(false)}>Annuler</Button>
            </>
          )}
          {!aContact && <span className="text-xs text-destructive">Le client n&apos;a ni téléphone ni courriel.</span>}
          {!googleConfigure && <span className="text-xs text-destructive">Lien de l&apos;avis Google non configuré (GOOGLE_REVIEW_URL).</span>}
        </div>
      </CardContent>
    </Card>
  );
}
