"use client";

/** Carte « Machine » de la fiche bureau (L9-04) : compteur d'heures, relevés, type d'équipement, entretien aux N heures. */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ajouterReleveCompteur, reglerMachine } from "../compteur-actions";

export interface ReleveAffiche {
  id: string;
  quand: string;
  heures: number | null;
  km: number | null;
  source: string;
  note: string | null;
}

interface Props {
  vehicleId: string;
  heures: number | null;
  heuresLe: string | null;
  releves: ReleveAffiche[];
  typesEquipement: { id: string; nom: string }[];
  equipmentTypeId: string | null;
  intervalleHeures: number | null;
  /** SUPERADMIN / ADMIN : peut corriger un compteur qui recule (motif). */
  admin: boolean;
}

const selectCls = "flex min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const nombreDe = (v: FormDataEntryValue | null): number | null => {
  const s = String(v ?? "").replace(/\s/g, "").replace(",", ".");
  const n = s ? Number(s) : NaN;
  return Number.isFinite(n) ? n : null;
};
const h = (n: number) => `${n.toLocaleString("fr-CA", { maximumFractionDigits: 1 })} h`;

export function CarteMachine(props: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const [corriger, setCorriger] = useState(false);

  function releve(fd: FormData) {
    setErreur(null);
    start(async () => {
      const r = await ajouterReleveCompteur({
        vehicleId: props.vehicleId,
        heures: nombreDe(fd.get("heures")),
        source: "MANUEL",
        motif: corriger ? String(fd.get("motif") ?? "").trim() || null : null,
      });
      if (!r.ok) {
        setErreur(r.error ?? "Erreur");
        if (props.admin && r.error?.includes("recul")) setCorriger(true);
        return;
      }
      toast.success("Relevé inscrit");
      setCorriger(false);
      router.refresh();
    });
  }

  function regler(fd: FormData) {
    setErreur(null);
    start(async () => {
      const r = await reglerMachine({
        vehicleId: props.vehicleId,
        equipmentTypeId: String(fd.get("equipmentTypeId") ?? "") || null,
        intervalleHeures: nombreDe(fd.get("intervalleHeures")),
      });
      if (!r.ok) {
        setErreur(r.error ?? "Erreur");
        return;
      }
      toast.success("Réglage enregistré");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4 text-sm">
      <p>
        <span className="text-2xl font-semibold">{props.heures != null ? h(props.heures) : "—"}</span>
        <span className="ml-2 text-muted-foreground">{props.heuresLe ? `au compteur, relevé ${props.heuresLe}` : "aucun relevé"}</span>
      </p>

      <form action={releve} className="space-y-2">
        <Label htmlFor="m-heures">Nouveau relevé (heures)</Label>
        <div className="flex gap-2">
          <Input id="m-heures" name="heures" inputMode="decimal" required placeholder={props.heures != null ? String(props.heures) : "0"} />
          <Button type="submit" disabled={pending}>Inscrire</Button>
        </div>
        {corriger && (
          <Input name="motif" required placeholder="Motif de la correction (le compteur recule)" />
        )}
      </form>

      <form action={regler} className="space-y-2 border-t pt-3">
        <div className="space-y-1">
          <Label htmlFor="m-type">Type d&apos;équipement (estimateur)</Label>
          <select id="m-type" name="equipmentTypeId" defaultValue={props.equipmentTypeId ?? ""} className={selectCls}>
            <option value="">Aucun</option>
            {props.typesEquipement.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="m-intervalle">Entretien aux (heures)</Label>
          <Input id="m-intervalle" name="intervalleHeures" inputMode="decimal" placeholder="250" defaultValue={props.intervalleHeures ?? ""} />
          <p className="text-muted-foreground">Une tâche « Entretien dû » est créée dès 90 % de l&apos;intervalle. Vide = aucun.</p>
        </div>
        <Button type="submit" variant="outline" disabled={pending}>Enregistrer le réglage</Button>
      </form>

      {erreur && <p className="text-destructive">{erreur}</p>}

      {props.releves.length > 0 && (
        <ul className="space-y-1 border-t pt-3">
          {props.releves.map((r) => (
            <li key={r.id} className="flex justify-between gap-2">
              <span>{r.quand} · {r.source}{r.note ? ` · ${r.note}` : ""}</span>
              <span className="font-medium">{[r.heures != null ? h(r.heures) : null, r.km != null ? `${r.km.toLocaleString("fr-CA")} km` : null].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
