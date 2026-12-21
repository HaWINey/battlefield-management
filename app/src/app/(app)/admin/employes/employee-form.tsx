"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil } from "lucide-react";
import { saveEmployee } from "@/lib/actions/timeclock";
import type { SelectOption } from "@/lib/queries";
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

export interface EmployeeRow {
  id: string;
  nom: string;
  coutHoraire: number | null;
  userId: string | null;
  actif: boolean;
  hasPin: boolean;
  telephone?: string | null;
}

const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

export function EmployeeForm({
  employee,
  users,
}: {
  employee?: EmployeeRow;
  users: SelectOption[];
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const editing = !!employee;

  const [nom, setNom] = useState(employee?.nom ?? "");
  // Un formulaire par employé sur la page (modification) : identifiants propres pour relier les libellés.
  const uid = useId();
  const [cout, setCout] = useState(employee?.coutHoraire?.toString() ?? "");
  const [userId, setUserId] = useState(employee?.userId ?? "");
  const [pin, setPin] = useState("");
  const [telephone, setTelephone] = useState(employee?.telephone ?? "");
  const [actif, setActif] = useState(employee?.actif ?? true);

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await saveEmployee(employee?.id ?? null, {
        nom,
        coutHoraire: cout || null,
        userId: userId || null,
        pin: pin || null,
        actif,
        telephone,
      });
      if (res.ok) {
        toast.success(editing ? "Employé mis à jour" : "Employé créé");
        setOpen(false);
        setPin("");
        router.refresh();
      } else {
        setError(res.error ?? "Erreur");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {editing ? (
          <Button variant="outline" size="sm">
            <Pencil className="h-4 w-4" /> Modifier
          </Button>
        ) : (
          <Button>
            <Plus className="h-4 w-4" /> Nouvel employé
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? "Modifier l'employé" : "Nouvel employé"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={`${uid}-nom`}>Nom *</Label>
            <Input id={`${uid}-nom`} autoComplete="off" value={nom} onChange={(e) => setNom(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`${uid}-cout`}>Coût horaire ($)</Label>
              <Input
                id={`${uid}-cout`}
                type="number"
                step="0.01"
                value={cout}
                onChange={(e) => setCout(e.target.value)}
                placeholder="ex. 32.50"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${uid}-nip`}>NIP kiosque {editing && "(laisser vide = inchangé)"}</Label>
              <Input
                id={`${uid}-nip`}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="4 à 6 chiffres"
                inputMode="numeric"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${uid}-cell`}>Cellulaire (texto du programme de chantier)</Label>
            <Input id={`${uid}-cell`} type="tel" autoComplete="off" inputMode="tel" placeholder="418 555-0123" value={telephone} onChange={(e) => setTelephone(e.target.value)} />
            <p className="text-xs text-muted-foreground">Sert seulement si l&apos;employé n&apos;a pas de compte : avec un compte, il reçoit son programme dans le chat du chantier.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${uid}-compte`}>Compte lié (poinçon mobile)</Label>
            <select id={`${uid}-compte`} value={userId} onChange={(e) => setUserId(e.target.value)} className={selectCls}>
              <option value="">— Aucun (kiosque seulement) —</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
          {editing && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={actif}
                onChange={(e) => setActif(e.target.checked)}
                className="h-4 w-4"
              />
              Employé actif
            </label>
          )}
          {error && <p className="text-sm font-medium text-destructive">{error}</p>}
          <DialogFooter>
            <Button onClick={submit} disabled={pending}>
              {pending ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
