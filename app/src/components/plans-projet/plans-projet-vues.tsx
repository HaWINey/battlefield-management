"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Box, Link2, PencilRuler, Trees } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Vue3dCarte } from "@/app/(app)/fiches/[id]/vue-3d-carte";
import { rattacherFicheAuProjet } from "@/app/(app)/fiches/croquis-actions";
import type { FicheSaisie } from "@/lib/fiches/types";

export interface PlanAffiche {
  id: string;
  nom: string;
  type: string;
  exterieur: boolean;
  /** Rattaché à CE projet (sinon : plan du client ou du lead, pas encore rattaché). */
  duProjet: boolean;
  svg: string | null;
  saisie: FicheSaisie | null;
}

export function PlansProjetVues({ projectId, plans, peutModifier }: { projectId: string; plans: PlanAffiche[]; peutModifier: boolean }) {
  const router = useRouter();
  const [vue3d, setVue3d] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  return (
    <div className="grid gap-4 lg:grid-cols-2" data-plans-projet>
      {plans.map((p) => (
        <div key={p.id} className="overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
            <span className="font-medium">{p.nom}</span>
            <Badge variant="outline" className="gap-1">
              {p.exterieur && <Trees className="h-3 w-3" />}
              {p.exterieur ? "Extérieur" : "Intérieur"} · {p.type}
            </Badge>
            {!p.duProjet && <Badge variant="secondary">Plan du client</Badge>}
            <div className="ml-auto flex flex-wrap items-center gap-1">
              {p.saisie && (
                <Button type="button" size="sm" variant={vue3d === p.id ? "default" : "outline"} onClick={() => setVue3d(vue3d === p.id ? null : p.id)}>
                  <Box className="h-4 w-4" /> 3D
                </Button>
              )}
              {peutModifier && (
                <Button asChild size="sm" variant="outline">
                  <Link href={`/fiches/${p.id}`}><PencilRuler className="h-4 w-4" /> Ouvrir</Link>
                </Button>
              )}
              {peutModifier && !p.duProjet && (
                <Button
                  type="button" size="sm" variant="ghost" disabled={enCours} title="Rattacher ce plan à ce projet"
                  onClick={() => demarrer(async () => {
                    const r = await rattacherFicheAuProjet(p.id, projectId);
                    if (r.ok) { toast.success("Plan rattaché au projet"); router.refresh(); } else toast.error(r.error ?? "Erreur");
                  })}
                >
                  <Link2 className="h-4 w-4" /> Rattacher
                </Button>
              )}
            </div>
          </div>
          {p.svg ? (
            // Plan 2D : SVG de notre moteur de plan (fond blanc voulu, comme sur papier).
            <div className="bg-white p-2 [&>svg]:mx-auto [&>svg]:max-h-[26rem]" dangerouslySetInnerHTML={{ __html: p.svg }} />
          ) : (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">Plan pas encore dessiné : aucun mur relevé.</p>
          )}
          {vue3d === p.id && p.saisie && (
            <div className="border-t p-2">
              <Vue3dCarte fiche={p.saisie} unite="cm" />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
