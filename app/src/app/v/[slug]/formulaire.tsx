"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.3) — formulaire « Je veux une estimation » de la carte QR : nom, téléphone,
 * courriel, type de travaux, message, consentement Loi 25. Champ piège « website », durée de remplissage, Turnstile
 * (action « pap_carte ») si une clé de site est configurée.
 */
import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { demanderEstimationCarte } from "./actions";

declare global {
  interface Window {
    turnstile?: { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id?: string) => void };
  }
}

interface Props {
  slug: string;
  porte: string | null;
  types: { code: string; libelle: string }[];
  consentement: string;
  cleTurnstile: string;
  telephone: string;
  telLien: string;
}

const champ = "mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-ring";

export function FormulaireCarte({ slug, porte, types, consentement, cleTurnstile, telephone, telLien }: Props) {
  const affiche = useRef(Date.now());
  const zone = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [jeton, setJeton] = useState("");
  const [scriptPret, setScriptPret] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fini, setFini] = useState(false);

  useEffect(() => {
    if (!cleTurnstile || !scriptPret || !zone.current || widget.current || !window.turnstile) return;
    widget.current = window.turnstile.render(zone.current, { sitekey: cleTurnstile, action: "pap_carte", callback: (t: string) => setJeton(t), "expired-callback": () => setJeton("") });
  }, [cleTurnstile, scriptPret]);

  async function envoyer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await demanderEstimationCarte(slug, {
        nom: f.get("nom"), telephone: f.get("telephone"), courriel: f.get("courriel"), typeCode: f.get("typeCode"), message: f.get("message"),
        consentement: f.get("consentement") === "on", website: f.get("website"), dureeMs: Date.now() - affiche.current, jeton, p: porte,
      });
      if (r.ok) setFini(true);
      else {
        setErreur(r.error ?? "Un pépin est survenu.");
        if (widget.current) window.turnstile?.reset(widget.current);
        setJeton("");
      }
    } catch {
      setErreur(`Un pépin est survenu. Réessayez ou appelez-nous${telephone ? ` au ${telephone}` : ""}.`);
    } finally {
      setEnvoi(false);
    }
  }

  if (fini) {
    return (
      <div className="mt-4 rounded-md border border-border bg-background p-4" role="status">
        <p className="font-semibold">Merci, c&apos;est reçu.</p>
        <p className="mt-1 text-sm">On vous rappelle sous peu pour fixer le moment de l&apos;estimation.</p>
      </div>
    );
  }

  return (
    <form onSubmit={envoyer} className="mt-4 space-y-4">
      {cleTurnstile && <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={() => setScriptPret(true)} />}
      <div className="hidden" aria-hidden="true">
        <label>Site web <input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <label className="block text-sm font-medium">Nom
        <input name="nom" required maxLength={100} autoComplete="name" className={champ} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">Téléphone
          <input name="telephone" type="tel" inputMode="tel" required maxLength={30} autoComplete="tel" className={champ} />
        </label>
        <label className="block text-sm font-medium">Courriel <span className="font-normal text-muted-foreground">(facultatif)</span>
          <input name="courriel" type="email" maxLength={120} autoComplete="email" className={champ} />
        </label>
      </div>
      <label className="block text-sm font-medium">Type de travaux
        <select name="typeCode" defaultValue="TERRASSEMENT" className={champ}>
          {types.map((t) => <option key={t.code} value={t.code}>{t.libelle}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium">Votre projet <span className="font-normal text-muted-foreground">(facultatif)</span>
        <textarea name="message" rows={3} maxLength={1000} className={champ} />
      </label>
      <label className="flex items-start gap-3 text-sm">
        <input name="consentement" type="checkbox" required className="mt-1 h-5 w-5 shrink-0" />
        <span>{consentement}</span>
      </label>
      {cleTurnstile && <div ref={zone} />}
      {erreur && <p className="text-sm font-medium text-destructive" role="alert">{erreur}</p>}
      <button type="submit" disabled={envoi || (!!cleTurnstile && !jeton)} className="w-full rounded-md bg-primary px-4 py-3 text-base font-semibold text-primary-foreground disabled:opacity-60">
        {envoi ? "Envoi…" : "Je veux une estimation"}
      </button>
      {telephone && <p className="text-center text-sm text-muted-foreground">Vous préférez parler à quelqu&apos;un ? <a href={telLien} className="font-semibold underline">{telephone}</a></p>}
    </form>
  );
}
