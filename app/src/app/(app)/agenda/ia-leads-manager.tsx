"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { OBJECTIFS, type ObjectifIa } from "@/lib/ia-leads/objectif";
import { CHOIX_HEURES_RAPPEL, MAX_RAPPELS, libelleHeures, type TypeRappel } from "@/lib/jobs/rappels-delais";
import { enregistrerObjectifIa, enregistrerRappelsRdv } from "./ia-leads-actions";

export interface FichierChoix {
  id: string;
  nom: string;
}

const puce = (actif: boolean) =>
  cn(
    "rounded-full border px-3 py-1 text-sm transition-colors disabled:opacity-50",
    actif ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background hover:bg-muted",
  );

function Objectif({ valeur }: { valeur: ObjectifIa }) {
  const router = useRouter();
  const [choisi, setChoisi] = useState(valeur);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  const choisir = (o: ObjectifIa) =>
    start(async () => {
      setMessage(null);
      const avant = choisi;
      setChoisi(o);
      const r = await enregistrerObjectifIa(o);
      if (!r.ok) {
        setChoisi(avant);
        setMessage(r.error ?? "Erreur");
        return;
      }
      setMessage(r.agentDmAJour ? "Enregistré (textos et Messenger/Instagram)." : "Enregistré pour les textos. Messenger/Instagram : consigne non poussée à ChatbotX, réessayez plus tard.");
      router.refresh();
    });

  return (
    <Card>
      <CardHeader><CardTitle>Objectif de l'IA avec les nouveaux leads</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">Ce que l'IA cherche à réserver quand elle contacte un nouveau lead, par texto et par Messenger/Instagram.</p>
        <div className="space-y-2" role="radiogroup">
          {OBJECTIFS.map((o) => (
            <label key={o.id} className={cn("flex cursor-pointer gap-3 rounded-md border p-3", choisi === o.id ? "border-primary bg-primary/5" : "border-input")}>
              <input type="radio" name="objectif-ia" className="mt-1" checked={choisi === o.id} disabled={pending} onChange={() => choisir(o.id)} />
              <span>
                <span className="block text-sm font-medium">{o.label}</span>
                <span className="block text-sm text-muted-foreground">{o.aide}</span>
              </span>
            </label>
          ))}
        </div>
        {message && <p className="text-sm text-muted-foreground">{message}</p>}
      </CardContent>
    </Card>
  );
}

function Rappels({ type, valeur }: { type: TypeRappel; valeur: number[] }) {
  const router = useRouter();
  const [heures, setHeures] = useState(valeur);
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);

  const basculer = (h: number) =>
    start(async () => {
      setErreur(null);
      const suivantes = heures.includes(h) ? heures.filter((x) => x !== h) : [...heures, h];
      if (suivantes.length > MAX_RAPPELS) {
        setErreur(`${MAX_RAPPELS} rappels au maximum.`);
        return;
      }
      const avant = heures;
      setHeures(suivantes);
      const r = await enregistrerRappelsRdv(type, suivantes);
      if (!r.ok) {
        setHeures(avant);
        setErreur(r.error ?? "Erreur");
        return;
      }
      setHeures(r.heures ?? suivantes);
      router.refresh();
    });

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{type === "appel" ? "Avant un appel" : "Avant une visite"}</p>
      <div className="flex flex-wrap gap-2">
        {CHOIX_HEURES_RAPPEL.map((h) => (
          <button key={h} type="button" disabled={pending} className={puce(heures.includes(h))} onClick={() => basculer(h)}>
            {libelleHeures(h)}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {heures.length ? `Rappel envoyé ${[...heures].sort((a, b) => b - a).map(libelleHeures).join(", ")} avant.` : "Aucun rappel automatique."}
      </p>
      {erreur && <p className="text-sm text-destructive">{erreur}</p>}
    </div>
  );
}

export function IaLeadsManager({ objectif, rappelsVisite, rappelsAppel }: { objectif: ObjectifIa; rappelsVisite: number[]; rappelsAppel: number[] }) {
  return (
    <>
      <Objectif valeur={objectif} />
      <Card>
        <CardHeader><CardTitle>Rappels automatiques au client</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Texto et courriel envoyés au client avant son rendez-vous. Les nouveaux réglages s'appliquent aux rendez-vous pris ou déplacés à partir de maintenant.</p>
          <Rappels type="visite" valeur={rappelsVisite} />
          <Rappels type="appel" valeur={rappelsAppel} />
          <p className="border-t pt-3 text-xs text-muted-foreground">La vidéo jointe au rappel de 24 h d'une première visite se choisit dans la Vidéothèque, plus bas.</p>
        </CardContent>
      </Card>
    </>
  );
}
