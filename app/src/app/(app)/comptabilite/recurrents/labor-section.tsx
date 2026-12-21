"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { HardHat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { postLaborPeriode } from "./actions";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";

function debutMois(): string {
  return `${aujourdhuiQuebec().slice(0, 7)}-01`;
}

export function LaborSection({
  nbNonPostes,
  heuresNonPostees,
}: {
  nbNonPostes: number;
  heuresNonPostees: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [from, setFrom] = useState(debutMois());
  const [to, setTo] = useState(aujourdhuiQuebec());

  function submit() {
    start(async () => {
      const res = await postLaborPeriode(from, to);
      if (res.ok) { toast.success(res.message ?? "Fait"); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HardHat className="h-4 w-4" /> Coût de main-d&apos;œuvre
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Comptabilise les pointages <strong>approuvés</strong> (Dr 5050 Main-d&apos;œuvre par
          projet / Cr 2150 Salaires à payer). Rejouer une période ne crée pas de doublons.
          {nbNonPostes > 0 ? (
            <>
              {" "}En attente : <strong>{nbNonPostes} pointage{nbNonPostes > 1 ? "s" : ""}</strong>{" "}
              ({heuresNonPostees.toFixed(2)} h), toutes périodes confondues.
            </>
          ) : (
            <> Tous les pointages approuvés sont comptabilisés. ✓</>
          )}
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label>Du</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
          </div>
          <div className="space-y-1">
            <Label>Au</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </div>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Comptabilisation…" : "Comptabiliser la période"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
