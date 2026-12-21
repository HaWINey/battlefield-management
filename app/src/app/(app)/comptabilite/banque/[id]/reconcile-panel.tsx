"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { importBankCsv } from "../../treso-actions";

/** Import manuel d'un relevé (CSV). Les comptes reliés au portail bancaire se remplissent tout seuls (plan 20). */
export function ImportCsvCard({ bankAccountId }: { bankAccountId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [csv, setCsv] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const doImport = () => start(async () => {
    setMsg(null);
    const r = await importBankCsv(bankAccountId, csv);
    if (r.ok) {
      // L2B-24 : les transactions déjà au compte (même jour, même montant) sont ignorées : on le dit.
      const ignorees = r.ignorees ? ` ${r.ignorees} déjà présente(s), ignorée(s) (doublons).` : "";
      const illisibles = r.lignesIllisibles ? ` ${r.lignesIllisibles} ligne(s) illisible(s).` : "";
      setCsv(""); setMsg(`${r.count ?? 0} transaction(s) importée(s).${ignorees}${illisibles}`); router.refresh();
    }
    else setMsg(r.error ?? "Erreur");
  });

  return (
    <Card>
      <CardHeader><CardTitle>Importer un relevé</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">Collez le relevé en CSV : <code>date, description, montant</code> (montant négatif = retrait), ou avec un en-tête (retrait / dépôt). Une transaction déjà au compte (même jour, même montant) n'est pas réimportée.</p>
        <Textarea rows={8} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"2026-06-01, Dépôt client, 1149.75\n2026-06-03, Essence, -85.40"} />
        <Button onClick={doImport} disabled={pending || !csv.trim()}>{pending ? "…" : "Importer"}</Button>
        {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
      </CardContent>
    </Card>
  );
}
