"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Send } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CadreSignature, usePadSignature } from "../../../pad-signature";

const PROJETS = ["Cuisine", "Salle de bain", "Terrassement", "Autre"] as const;
const VIDE = { prenom: "", nom: "", telephone: "", courriel: "", adresse: "", autre: "", echeance: "", notes: "" };
type Texte = keyof typeof VIDE;

/** Formulaire de référence (annexe A) : client, projet, consentement signé sur place ou par lien. */
export function FormulaireReference({ rid, sig, declaration }: { rid: string; sig: string; declaration: string }) {
  const [c, setC] = useState(VIDE);
  const [projets, setProjets] = useState<string[]>([]);
  const [mode, setMode] = useState<"sur_place" | "lien">("lien");
  const [busy, setBusy] = useState(false);
  const [erreurs, setErreurs] = useState<string[]>([]);
  const [fait, setFait] = useState<null | { mode: string; lienEnvoye: boolean }>(null);
  const pad = usePadSignature();

  const maj = (k: Texte) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setC((v) => ({ ...v, [k]: e.target.value }));
  const basculer = (p: string) => setProjets((l) => (l.includes(p) ? l.filter((x) => x !== p) : [...l, p]));

  async function envoyer() {
    const e: string[] = [];
    if (!c.prenom.trim() && !c.nom.trim()) e.push("Le nom du client est requis.");
    if (c.telephone.replace(/\D/g, "").length < 10 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.courriel.trim())) e.push("Un téléphone ou un courriel du client est requis.");
    if (projets.length === 0) e.push("Cochez au moins un type de projet.");
    if (mode === "sur_place" && !pad.encre) e.push("Le client doit signer dans le cadre.");
    setErreurs(e);
    if (e.length) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/public/reference/${rid}/${sig}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ champs: { ...c, projets }, mode, signature: mode === "sur_place" ? pad.png() : "" }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; erreurs?: string[]; mode?: string; lienEnvoye?: boolean };
      if (!res.ok || !j.ok) {
        setErreurs(j.erreurs?.length ? j.erreurs : ["Une erreur est survenue. Réessayez dans un instant."]);
        return;
      }
      setFait({ mode: j.mode ?? mode, lienEnvoye: !!j.lienEnvoye });
    } catch {
      setErreurs(["Connexion impossible. Réessayez dans un instant."]);
    } finally {
      setBusy(false);
    }
  }

  if (fait) {
    return (
      <section data-reference="envoyee" className="space-y-4 rounded-xl bg-emerald-50 p-6 text-sm text-emerald-900">
        <p className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          <span>
            <strong>Merci, c&apos;est reçu!</strong>{" "}
            {fait.mode === "sur_place"
              ? "Le consentement est signé : nous contactons votre client dans les 2 jours ouvrables."
              : fait.lienEnvoye
                ? "Votre client vient de recevoir un lien pour confirmer son accord. Dès qu'il l'a signé, nous le contactons."
                : "Nous n'avons pas pu envoyer le lien au client : l'admin s'en occupe."}{" "}
            Une confirmation vous a été envoyée par courriel.
          </span>
        </p>
        <button
          type="button"
          onClick={() => { setFait(null); setC(VIDE); setProjets([]); pad.effacer(); }}
          className="font-semibold underline underline-offset-2"
        >
          Référer un autre client
        </button>
      </section>
    );
  }

  const champ = (k: Texte, libelle: string, o: { type?: string; facultatif?: boolean; auto?: string } = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`ref-${k}`}>
        {libelle}
        {o.facultatif && <span className="font-normal text-muted-foreground"> (facultatif)</span>}
      </Label>
      <Input id={`ref-${k}`} type={o.type ?? "text"} autoComplete={o.auto ?? "off"} value={c[k]} onChange={maj(k)} maxLength={k === "adresse" ? 240 : 160} className="h-11" />
    </div>
  );

  return (
    <section className="space-y-6 rounded-xl border bg-card p-4 shadow-sm sm:p-6">
      <div>
        <h2 className="mb-3 text-lg font-semibold">Le client</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {champ("prenom", "Prénom")}
          {champ("nom", "Nom")}
          {champ("telephone", "Téléphone", { type: "tel" })}
          {champ("courriel", "Courriel", { type: "email", facultatif: true })}
          <div className="sm:col-span-2">{champ("adresse", "Adresse des travaux", { facultatif: true })}</div>
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-lg font-semibold">Le projet</h2>
        <div className="flex flex-wrap gap-2">
          {PROJETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => basculer(p)}
              aria-pressed={projets.includes(p)}
              className={`h-10 rounded-full border px-4 text-sm font-medium transition-colors ${projets.includes(p) ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:border-primary/50"}`}
            >
              {p}
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {projets.includes("Autre") && <div className="sm:col-span-2">{champ("autre", "Précisez le projet")}</div>}
          {champ("echeance", "Échéance souhaitée (mois ou saison)", { facultatif: true })}
        </div>
        <div className="mt-4 space-y-1.5">
          <Label htmlFor="ref-notes">
            Notes pour Exemple <span className="font-normal text-muted-foreground">(facultatif)</span>
          </Label>
          <textarea id="ref-notes" value={c.notes} onChange={maj("notes")} maxLength={1500} rows={3} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
        </div>
      </div>

      <div>
        <h2 className="mb-2 text-lg font-semibold">Consentement du client</h2>
        <p className="mb-3 rounded-md bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">{declaration}</p>
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          {([
            ["lien", "Envoyer un lien au client", "Il reçoit un texto et signe lui-même."],
            ["sur_place", "Le client signe ici", "Il est avec vous : il signe au doigt."],
          ] as const).map(([v, titre, sous]) => (
            <label key={v} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${mode === v ? "border-primary ring-1 ring-primary/30" : ""}`}>
              <input type="radio" name="mode" checked={mode === v} onChange={() => setMode(v)} className="mt-0.5 accent-[hsl(var(--primary))]" />
              <span>
                <span className="block font-medium">{titre}</span>
                <span className="text-xs text-muted-foreground">{sous}</span>
              </span>
            </label>
          ))}
        </div>
        <div className={mode === "sur_place" ? "" : "hidden"}>
          <CadreSignature pad={pad} invite="✍️ Signature du client" />
        </div>
      </div>

      {erreurs.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm font-medium text-destructive" role="alert">
          {erreurs.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}

      <button
        type="button"
        onClick={envoyer}
        disabled={busy}
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary text-base font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        {busy ? "Envoi…" : "Envoyer la référence"}
      </button>
    </section>
  );
}
