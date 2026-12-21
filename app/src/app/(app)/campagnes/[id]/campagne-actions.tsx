"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Send, UserX, Trash2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { lancerCampagne, annulerPlanification, exclureDestinataire, deleteCampagne } from "../actions";
import { confirmer } from "@/components/ui/confirmation";

export function LancerButton({ id, nbDestinataires }: { id: string; nbDestinataires: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [planifier, setPlanifier] = useState(false);
  const [quand, setQuand] = useState("");

  const lancer = (envoiAtIso?: string | null) => {
    start(async () => {
      const r = await lancerCampagne(id, envoiAtIso);
      if (r.ok) {
        toast.success(envoiAtIso ? "Campagne planifiée — elle partira à l'heure choisie." : "Campagne lancée — l'envoi démarre dans la minute.");
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={pending}
          onClick={async () => {
            if (!(await confirmer(`Envoyer maintenant à ${nbDestinataires} destinataire(s)? L'envoi est étalé (~16 courriels/minute).`))) return;
            lancer(null);
          }}
        >
          <Send className="h-4 w-4" /> {pending ? "…" : "Envoyer maintenant"}
        </Button>
        <Button variant="outline" disabled={pending} onClick={() => setPlanifier((v) => !v)}>
          <Clock className="h-4 w-4" /> Planifier l&apos;envoi
        </Button>
      </div>
      {planifier && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <Input
            type="datetime-local"
            value={quand}
            min={new Date(Date.now() + 60_000).toISOString().slice(0, 16)}
            onChange={(e) => setQuand(e.target.value)}
            className="h-9 w-auto"
          />
          <Button
            size="sm"
            disabled={pending || !quand}
            onClick={() => {
              const iso = new Date(quand).toISOString();
              if (new Date(iso).getTime() <= Date.now()) { toast.error("Choisissez une date future."); return; }
              lancer(iso);
            }}
          >
            Confirmer la planification
          </Button>
        </div>
      )}
    </div>
  );
}

/** Affiché quand la campagne est PLANIFIEE : rappel de l'heure + annulation. */
export function PlanificationBanner({ id, envoiAtIso }: { id: string; envoiAtIso: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const quand = new Date(envoiAtIso).toLocaleString("fr-CA", { dateStyle: "full", timeStyle: "short" });
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm">
      <span className="flex items-center gap-2 font-medium"><Clock className="h-4 w-4 text-primary" /> Envoi planifié : {quand}</span>
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={async () => {
          if (!(await confirmer("Annuler l'envoi planifié? La campagne repasse en brouillon."))) return;
          start(async () => {
            const r = await annulerPlanification(id);
            if (r.ok) { toast.success("Planification annulée — retour au brouillon."); router.refresh(); }
            else toast.error(r.error ?? "Erreur");
          });
        }}
      >
        Annuler la planification
      </Button>
    </div>
  );
}

export function SupprimerButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      className="text-destructive hover:text-destructive"
      disabled={pending}
      onClick={async () => {
        if (!(await confirmer("Supprimer cette campagne?"))) return;
        start(async () => {
          const r = await deleteCampagne(id);
          if (r.ok) {
            toast.success("Campagne supprimée");
            router.push("/campagnes");
          } else toast.error(r.error ?? "Erreur");
        });
      }}
    >
      <Trash2 className="h-4 w-4" /> Supprimer
    </Button>
  );
}

export function ExclureButton({ destinataireId, nom }: { destinataireId: string; nom: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon"
      title="Exclure (a répondu / désabonner)"
      disabled={pending}
      onClick={async () => {
        const desabonner = await confirmer({
          titre: `Exclure ${nom} de cette campagne ?`,
          message: "« Exclure et désabonner » : il a demandé à être désabonné, plus aucune campagne future.\n« Exclure seulement » : il a répondu, pas besoin de relance dans cette campagne.",
          action: "Exclure et désabonner",
          annuler: "Exclure seulement",
          destructif: false,
        });
        start(async () => {
          const r = await exclureDestinataire(destinataireId, desabonner);
          if (r.ok) {
            toast.success(desabonner ? "Exclu et désabonné" : "Exclu de la campagne");
            router.refresh();
          } else toast.error(r.error ?? "Erreur");
        });
      }}
    >
      <UserX className="h-4 w-4" />
    </Button>
  );
}
