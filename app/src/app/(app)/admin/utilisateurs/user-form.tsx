"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil } from "lucide-react";
import type { User } from "@prisma/client";
import { createUser, updateUser, setUserPassword } from "./actions";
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
import { Champ, useErreursChamps } from "@/components/ui/champ";
import { regles, toutes, type RegleChamp } from "@/components/ui/champ-logique";

const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

/** L11-10 : mêmes règles que le serveur (createSchema), vérifiées à la sortie du champ et avant l'envoi. */
const REGLES_MODIF: Record<string, RegleChamp> = { name: regles.requis("Le nom est requis.") };
const REGLES_CREATION: Record<string, RegleChamp> = {
  ...REGLES_MODIF,
  email: toutes(regles.requis("Le courriel est requis."), regles.courriel()),
  password: (v) => (v.length >= 6 ? null : "Mot de passe : 6 caractères minimum."),
};

interface RoleOption {
  value: string;
  label: string;
}

export function UserForm({
  user,
  roleOptions,
}: {
  /** Champs affichés et édités seulement : jamais l'objet User complet (empreinte du mot de passe — L1-05). */
  user?: Pick<User, "id" | "name" | "email" | "role" | "active">;
  roleOptions: RoleOption[];
}) {
  const [open, setOpen] = useState(false);
  // Identifiants propres à ce formulaire : ouvert dans la fenêtre Réglages, la page du dessous peut avoir un « name ».
  const uid = useId();
  const ids = { name: `${uid}-name`, email: `${uid}-email`, password: `${uid}-password`, role: `${uid}-role`, active: `${uid}-active`, newPassword: `${uid}-newPassword` };
  const [error, setError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const editing = !!user;
  const reglesForm = useMemo(() => (editing ? REGLES_MODIF : REGLES_CREATION), [editing]);
  const { erreurs, surSortie, verifierAvantEnvoi, formRef, viderErreurs } = useErreursChamps(reglesForm);

  function onSubmit(formData: FormData) {
    setError(null);
    if (!verifierAvantEnvoi(formData)) return;
    startTransition(async () => {
      const res = editing ? await updateUser(user!.id, formData) : await createUser(formData);
      if (res.ok) {
        toast.success(editing ? "Utilisateur mis à jour" : "Utilisateur créé");
        setOpen(false);
        router.refresh();
      } else {
        setError(res.error ?? "Erreur");
      }
    });
  }

  function resetPassword() {
    startTransition(async () => {
      const res = await setUserPassword(user!.id, newPassword);
      if (res.ok) {
        toast.success("Mot de passe réinitialisé");
        setNewPassword("");
      } else {
        setError(res.error ?? "Erreur");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { viderErreurs(); setError(null); } }}>
      <DialogTrigger asChild>
        {editing ? (
          <Button variant="outline" size="sm">
            <Pencil className="h-4 w-4" /> Modifier
          </Button>
        ) : (
          <Button>
            <Plus className="h-4 w-4" /> Nouvel utilisateur
          </Button>
        )}
      </DialogTrigger>
      {/* Ouverte par-dessus la fenêtre Réglages (z-50) : portail dans <body>, Échap ne ferme que celle-ci. */}
      <DialogContent className="z-[60]">
        <DialogHeader>
          <DialogTitle>{editing ? "Modifier l'utilisateur" : "Nouvel utilisateur"}</DialogTitle>
        </DialogHeader>
        <form ref={formRef} noValidate action={onSubmit} className="space-y-4">
          <Champ id={ids.name} libelle="Nom" requis erreur={erreurs.name} className="space-y-2">
            <Input name="name" autoComplete="name" defaultValue={user?.name ?? ""} required onBlur={surSortie} />
          </Champ>
          {!editing && (
            <>
              <Champ id={ids.email} libelle="Courriel" requis erreur={erreurs.email} className="space-y-2">
                <Input name="email" type="email" inputMode="email" autoComplete="off" required onBlur={surSortie} />
              </Champ>
              <Champ id={ids.password} libelle="Mot de passe" requis erreur={erreurs.password} aide="6 caractères minimum." className="space-y-2">
                <Input name="password" type="text" autoComplete="new-password" required onBlur={surSortie} />
              </Champ>
            </>
          )}
          <div className="space-y-2">
            <Label htmlFor={ids.role}>Rôle</Label>
            <select id={ids.role} name="role" defaultValue={user?.role ?? "OFFICE"} className={selectCls}>
              {roleOptions.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          {editing && (
            <div className="flex items-center gap-2">
              <input
                id={ids.active}
                name="active"
                type="checkbox"
                defaultChecked={user?.active ?? true}
                className="h-4 w-4"
              />
              <Label htmlFor={ids.active}>Compte actif</Label>
            </div>
          )}
          {error && <p className="text-sm font-medium text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </form>

        {editing && (
          <div className="space-y-2 border-t pt-4">
            <Label htmlFor={ids.newPassword}>Réinitialiser le mot de passe</Label>
            <div className="flex gap-2">
              <Input
                id={ids.newPassword}
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Nouveau mot de passe"
              />
              <Button
                type="button"
                variant="outline"
                onClick={resetPassword}
                disabled={pending || newPassword.length < 6}
              >
                Réinitialiser
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
