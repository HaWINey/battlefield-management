"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { ContactLien } from "@prisma/client";
import { contactLienLabel } from "@/lib/labels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface ContactRow {
  nom: string;
  lien: ContactLien;
  email: string;
  telephone: string;
}

const selectCls =
  "col-span-4 sm:col-span-2 h-10 rounded-md border border-input bg-background px-2 text-sm";

export function ContactsEditor({ initial }: { initial?: ContactRow[] }) {
  const [rows, setRows] = useState<ContactRow[]>(
    initial && initial.length
      ? initial
      : [{ nom: "", lien: "PRINCIPAL", email: "", telephone: "" }],
  );

  function update(i: number, patch: Partial<ContactRow>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }
  function add() {
    setRows((prev) => [
      ...prev,
      { nom: "", lien: prev.length === 0 ? "PRINCIPAL" : "CONJOINT", email: "", telephone: "" },
    ]);
  }
  function remove(i: number) {
    setRows((prev) => prev.filter((_, idx) => idx !== i));
  }

  const json = JSON.stringify(rows.filter((r) => r.nom.trim().length > 0));

  return (
    <div className="space-y-2">
      <input type="hidden" name="contactsJson" value={json} />
      <Label>Personnes / contacts</Label>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-12 items-center gap-2">
          <Input
            className="col-span-12 sm:col-span-4"
            placeholder="Nom"
            value={r.nom}
            onChange={(e) => update(i, { nom: e.target.value })}
          />
          <select
            className={selectCls}
            value={r.lien}
            onChange={(e) => update(i, { lien: e.target.value as ContactLien })}
          >
            {Object.entries(contactLienLabel).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <Input
            className="col-span-4 sm:col-span-3"
            placeholder="Téléphone"
            value={r.telephone}
            onChange={(e) => update(i, { telephone: e.target.value })}
          />
          <Input
            className="col-span-3 sm:col-span-2"
            placeholder="Courriel"
            value={r.email}
            onChange={(e) => update(i, { email: e.target.value })}
          />
          <button
            type="button"
            className="col-span-1 flex justify-center text-muted-foreground hover:text-destructive"
            onClick={() => remove(i)}
            aria-label="Retirer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={add}>
        <Plus className="h-4 w-4" /> Ajouter une personne
      </Button>
    </div>
  );
}
