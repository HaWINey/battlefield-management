"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRightCircle } from "lucide-react";
import { convertLead } from "../actions";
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

export function ConvertLeadButton({ leadId }: { leadId: string }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [dateDebut, setDateDebut] = useState("");
  const [dateFin, setDateFin] = useState("");
  const [heureArrivee, setHeureArrivee] = useState("07:00");
  const [aviser, setAviser] = useState(true);
  const router = useRouter();

  function submit() {
    startTransition(async () => {
      const res = await convertLead(leadId, {
        dateDebut: dateDebut || undefined,
        dateFin: dateFin || dateDebut || undefined,
        heureArrivee,
        aviserClient: aviser && !!dateDebut,
      });
      if (res.ok && res.id) {
        if (res.error) toast.warning(res.error);
        else
          toast.success(
            dateDebut
              ? aviser
                ? "Projet créé, planifié et client avisé 🎉"
                : "Projet créé et planifié 🎉"
              : "Lead converti en projet",
          );
        setOpen(false);
        router.push(`/projets/${res.id}`);
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <ArrowRightCircle className="h-4 w-4" /> Convertir en projet
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Convertir en projet</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Le client et le projet sont créés à partir du lead (budget = soumission).
            Choisissez le moment des travaux : ils apparaîtront à la planification et le
            client peut être avisé automatiquement.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="conv-debut">Début des travaux</Label>
              <Input
                id="conv-debut"
                type="date"
                value={dateDebut}
                onChange={(e) => setDateDebut(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="conv-fin">Fin prévue</Label>
              <Input
                id="conv-fin"
                type="date"
                min={dateDebut || undefined}
                value={dateFin}
                onChange={(e) => setDateFin(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="conv-heure">Heure d&apos;arrivée annoncée</Label>
              <Input
                id="conv-heure"
                type="time"
                value={heureArrivee}
                onChange={(e) => setHeureArrivee(e.target.value)}
                className="w-32"
              />
            </div>
          </div>
          <label
            className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm ${!dateDebut ? "opacity-50" : ""}`}
          >
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
              checked={aviser}
              disabled={!dateDebut}
              onChange={(e) => setAviser(e.target.checked)}
            />
            <span>
              <span className="font-medium">Aviser le client (texto + courriel)</span>
              <span className="block text-xs text-muted-foreground">
                « Vos travaux sont planifiés du … au …, notre équipe arrivera vers {heureArrivee}. »
                Aucun montant n&apos;est mentionné. Choisissez une date de début pour activer.
              </span>
            </span>
          </label>
          <p className="text-xs text-muted-foreground">
            Sans date, le projet est créé en statut « Planifié » et vous pourrez planifier plus tard.
          </p>
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Conversion…" : "Créer le projet"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
