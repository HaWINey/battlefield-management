"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createBankAccount } from "../treso-actions";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/**
 * `services` (plan 20) : montre le lien avec le téléchargement automatique du poste local (l'administrateur désigné seulement).
 * `numeroPortail` : indice du numéro du compte, lu dans les réglages de l'organisation (lib/banque/numero-compte-portail).
 */
export function BankAccountForm({ comptes, services = false, numeroPortail = null }: { comptes: { id: string; numero: string; nom: string }[]; services?: boolean; numeroPortail?: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [nom, setNom] = useState("");
  const [accountId, setAccountId] = useState(comptes[0]?.id ?? "");
  const [numeroCompte, setNumeroCompte] = useState("");
  const [source, setSource] = useState("");
  const [refExterne, setRefExterne] = useState("");

  const submit = () => start(async () => {
    setError(null);
    const r = await createBankAccount(nom, accountId, numeroCompte, source || undefined, source ? refExterne : undefined);
    if (r.ok) { setNom(""); setNumeroCompte(""); setSource(""); setRefExterne(""); router.refresh(); } else setError(r.error ?? "Erreur");
  });

  return (
    <Card>
      <CardHeader><CardTitle>Nouveau compte bancaire</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1"><Label>Nom</Label><Input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Ex. : Compte d'opérations" /></div>
        <div className="space-y-1">
          <Label>Compte GL de trésorerie</Label>
          <select className={selectCls} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {comptes.map((c) => <option key={c.id} value={c.id}>{c.numero} · {c.nom}</option>)}
          </select>
        </div>
        <div className="space-y-1"><Label>N° de compte (optionnel)</Label><Input value={numeroCompte} onChange={(e) => setNumeroCompte(e.target.value)} /></div>
        {services && (
          <>
            <div className="space-y-1">
              <Label>Import automatique des transactions</Label>
              <select className={selectCls} value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">Aucun (import manuel)</option>
                <option value="accesd">Banque en ligne (portail bancaire)</option>
                <option value="bnc">Banque Nationale</option>
              </select>
            </div>
            {source && (
              <div className="space-y-1">
                <Label>Numéro du compte dans le portail</Label>
                <Input value={refExterne} onChange={(e) => setRefExterne(e.target.value)} placeholder={numeroPortail ? `Ex. : ${numeroPortail}` : undefined} />
                <p className="text-xs text-muted-foreground">Exactement comme affiché dans AccèsD. Seul ce compte sera lu.</p>
              </div>
            )}
          </>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button onClick={submit} disabled={pending || !nom || !accountId || (!!source && !refExterne.trim())}>{pending ? "…" : "Créer"}</Button>
      </CardContent>
    </Card>
  );
}
