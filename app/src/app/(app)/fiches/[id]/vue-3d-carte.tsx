"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Box, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { FicheSaisie } from "@/lib/fiches/types";
import type { ChoixFinis } from "@/lib/fiches/finis";
import type { UniteAffichage } from "@/lib/fiches/unites";

// three.js (~ quelques centaines de Ko) n'est téléchargé QUE lorsque ce composant
// est rendu, c'est-à-dire quand l'utilisateur clique « Ouvrir la vue 3D ».
const Vue3d = dynamic(() => import("./vue-3d"), {
  ssr: false,
  loading: () => (
    <p className="flex h-[420px] items-center justify-center gap-2 rounded-md border text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" /> Chargement de la vue 3D…
    </p>
  ),
});

export function Vue3dCarte({
  fiche,
  unite,
  mursRetires,
  elementsProposes,
  finis,
  noteFinis,
}: {
  fiche: FicheSaisie;
  unite: UniteAffichage;
  mursRetires?: ReadonlySet<string>;
  elementsProposes?: ReadonlySet<string>;
  finis?: ChoixFinis;
  noteFinis?: string;
}) {
  const [ouverte, setOuverte] = useState(false);
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base"><Box className="h-4 w-4 text-primary" /> Vue 3D</CardTitle>
        {ouverte && <Button type="button" size="sm" variant="ghost" onClick={() => setOuverte(false)}>Fermer</Button>}
      </CardHeader>
      <CardContent>
        {ouverte ? (
          <Vue3d fiche={fiche} unite={unite} mursRetires={mursRetires} elementsProposes={elementsProposes} finis={finis} noteFinis={noteFinis} />
        ) : (
          <Button type="button" variant="outline" className="w-full" onClick={() => setOuverte(true)}>
            <Box className="h-4 w-4" /> Ouvrir la vue 3D
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
