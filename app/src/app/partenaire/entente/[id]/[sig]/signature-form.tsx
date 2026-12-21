"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Eraser, Loader2, PenLine } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ChampsEntente } from "@/lib/partenaires/entente";
import { usePadSignature } from "../../../pad-signature";

/**
 * Coordonnées du partenaire + signature au doigt (canvas + pointer events, comme la
 * soumission). Validation légère ici; le serveur (signerEntente) reste la référence.
 */
export function SignatureEntenteForm({
  ententeId,
  sig,
  defaut,
  permisLibelle,
  permisRequis,
}: {
  ententeId: string;
  sig: string;
  defaut: ChampsEntente;
  permisLibelle: string;
  permisRequis: boolean;
}) {
  const router = useRouter();
  const [champs, setChamps] = useState<ChampsEntente>(defaut);
  const [consentement, setConsentement] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erreurs, setErreurs] = useState<string[]>([]);
  const [fait, setFait] = useState(false);
  const pad = usePadSignature();

  const maj = (cle: keyof ChampsEntente) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setChamps((c) => ({ ...c, [cle]: e.target.value }));

  function verifier(): string[] {
    const e: string[] = [];
    if (champs.nom.trim().length < 3) e.push("Votre nom complet est requis.");
    if (!champs.adresse.trim()) e.push("L'adresse est requise.");
    if (champs.telephone.replace(/\D/g, "").length < 10) e.push("Un numéro de téléphone valide est requis.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(champs.courriel.trim())) e.push("Un courriel valide est requis.");
    if (permisRequis && !champs.permis.trim()) e.push(`${permisLibelle} : requis.`);
    if (!consentement) e.push("Cochez la case pour confirmer que vous acceptez l'entente.");
    if (!pad.encre) e.push("Signez dans le cadre avant de confirmer.");
    return e;
  }

  async function signer() {
    const e = verifier();
    setErreurs(e);
    if (e.length) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/public/entente/${ententeId}/${sig}/signer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ champs, consentement, signature: pad.png() }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; erreurs?: string[] };
      if (!res.ok || !j.ok) {
        setErreurs(j.erreurs?.length ? j.erreurs : ["Une erreur est survenue. Réessayez dans un instant."]);
        return;
      }
      setFait(true);
      setTimeout(() => router.refresh(), 1500);
    } catch {
      setErreurs(["Connexion impossible. Réessayez dans un instant."]);
    } finally {
      setBusy(false);
    }
  }

  if (fait) {
    return (
      <div data-entente="signee" className="flex items-start gap-3 rounded-xl bg-emerald-50 p-6 text-sm text-emerald-900">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
        <p>
          <strong>C&apos;est signé, merci!</strong> Votre copie signée s&apos;affiche dans un instant et vous la recevrez
          aussi par courriel.
        </p>
      </div>
    );
  }

  const champ = (cle: keyof ChampsEntente, libelle: string, opts: { type?: string; autoComplete?: string; requis?: boolean } = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`entente-${cle}`}>
        {libelle}
        {opts.requis === false && <span className="font-normal text-muted-foreground"> (facultatif)</span>}
      </Label>
      <Input
        id={`entente-${cle}`}
        type={opts.type ?? "text"}
        autoComplete={opts.autoComplete}
        value={champs[cle]}
        onChange={maj(cle)}
        maxLength={cle === "adresse" ? 240 : 160}
        className="h-11"
      />
    </div>
  );

  return (
    <section className="rounded-xl border bg-card p-4 shadow-sm sm:p-6">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold">
        <PenLine className="h-4 w-4 text-primary" /> Vos coordonnées et votre signature
      </h2>
      <p className="mb-5 text-sm text-muted-foreground">Ces renseignements seront inscrits dans l&apos;entente signée.</p>

      <div className="grid gap-4 sm:grid-cols-2">
        {champ("nom", "Nom complet", { autoComplete: "name" })}
        {champ("entreprise", "Entreprise, agence ou cabinet", { autoComplete: "organization", requis: false })}
        {champ("permis", permisLibelle, { requis: permisRequis })}
        {champ("telephone", "Téléphone", { type: "tel", autoComplete: "tel" })}
        <div className="sm:col-span-2">{champ("adresse", "Adresse professionnelle", { autoComplete: "street-address" })}</div>
        <div className="sm:col-span-2">{champ("courriel", "Courriel (pour recevoir votre copie)", { type: "email", autoComplete: "email" })}</div>
      </div>

      <p className="mb-2 mt-6 text-sm font-medium">Signature</p>
      <div className="relative mb-2 rounded-md border-2 border-dashed bg-white">
        <canvas ref={pad.ref} className="h-40 w-full touch-none rounded-md" {...pad.evenements} />
        {!pad.encre && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-gray-400">
            ✍️ Signez ici
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={pad.effacer}
        className="mb-5 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <Eraser className="h-3.5 w-3.5" /> Effacer
      </button>

      <label className="mb-5 flex cursor-pointer items-start gap-2.5 text-sm">
        <input
          type="checkbox"
          checked={consentement}
          onChange={(e) => setConsentement(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
        />
        <span>J&apos;ai lu l&apos;entente et je l&apos;accepte.</span>
      </label>

      {erreurs.length > 0 && (
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm font-medium text-destructive" role="alert">
          {erreurs.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      <button
        type="button"
        onClick={signer}
        disabled={busy}
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary text-base font-semibold text-primary-foreground shadow-sm transition-all hover:bg-primary/90 active:scale-[0.99] disabled:opacity-60"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {busy ? "Signature en cours…" : "Signer l'entente"}
      </button>

      <p className="mt-3 text-center text-xs text-muted-foreground">
        Votre signature électronique a la même valeur qu&apos;une signature manuscrite (Loi concernant le cadre
        juridique des technologies de l&apos;information, Québec).
      </p>
    </section>
  );
}
