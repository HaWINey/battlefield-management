"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CadreSignature, usePadSignature } from "../../../pad-signature";

export function FormulaireConsentement({ lid, sig, nomDefaut, declaration }: { lid: string; sig: string; nomDefaut: string; declaration: string }) {
  const router = useRouter();
  const [nom, setNom] = useState(nomDefaut);
  const [accepte, setAccepte] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erreurs, setErreurs] = useState<string[]>([]);
  const pad = usePadSignature();

  async function signer() {
    const e: string[] = [];
    if (nom.trim().length < 3) e.push("Votre nom complet est requis.");
    if (!accepte) e.push("Cochez la case pour confirmer votre accord.");
    if (!pad.encre) e.push("Signez dans le cadre avant de confirmer.");
    setErreurs(e);
    if (e.length) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/public/consentement/${lid}/${sig}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nom, accepte, signature: pad.png() }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; erreurs?: string[] };
      if (!res.ok || !j.ok) {
        setErreurs(j.erreurs?.length ? j.erreurs : ["Une erreur est survenue. Réessayez dans un instant."]);
        return;
      }
      router.refresh();
    } catch {
      setErreurs(["Connexion impossible. Réessayez dans un instant."]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-5 rounded-xl border bg-card p-4 shadow-sm sm:p-6">
      <p className="rounded-md bg-muted/60 p-3 text-sm leading-relaxed">{declaration}</p>
      <div className="space-y-1.5">
        <Label htmlFor="consent-nom">Votre nom complet</Label>
        <Input id="consent-nom" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={120} className="h-11" autoComplete="name" />
      </div>
      <CadreSignature pad={pad} />
      <label className="flex cursor-pointer items-start gap-2.5 text-sm">
        <input type="checkbox" checked={accepte} onChange={(e) => setAccepte(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" />
        <span>J&apos;ai lu la déclaration ci-dessus et j&apos;accepte que Exemple me contacte au sujet de mon projet.</span>
      </label>
      {erreurs.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm font-medium text-destructive" role="alert">
          {erreurs.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
      <button
        type="button"
        onClick={signer}
        disabled={busy}
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary text-base font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-60"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {busy ? "Envoi…" : "Confirmer mon accord"}
      </button>
      <p className="text-center text-xs text-muted-foreground">
        Votre signature électronique a la même valeur qu&apos;une signature manuscrite (Loi concernant le cadre juridique des technologies de l&apos;information, Québec).
      </p>
    </section>
  );
}
