"use client";

import { useMemo, useState } from "react";

interface Creneau { iso: string; texte: string; jour: string }

export function ChoixCreneau({ creneaux, type, adresseConnue, action, telephone, telLien }: { creneaux: Creneau[]; type: "visite" | "appel"; adresseConnue: string; action: string; telephone: string; telLien: string }) {
  const [choisi, setChoisi] = useState<string | null>(null);
  const [adresse, setAdresse] = useState(adresseConnue);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirme, setConfirme] = useState<string | null>(null);

  const parJour = useMemo(() => {
    const m = new Map<string, Creneau[]>();
    for (const c of creneaux) m.set(c.jour, [...(m.get(c.jour) ?? []), c]);
    return [...m.entries()];
  }, [creneaux]);
  const heure = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)).replace(":", " h ");

  if (confirme) {
    return (
      <div className="mt-6 rounded-md border border-border bg-card p-5" role="status">
        <p className="text-lg font-semibold">C&apos;est confirmé.</p>
        <p className="mt-1">On se {type === "visite" ? "voit" : "parle"} {confirme}. Un rappel vous sera envoyé avant le rendez-vous.</p>
      </div>
    );
  }
  if (creneaux.length === 0) {
    return <p className="mt-6 rounded-md border border-border bg-card p-5">Aucun créneau n&apos;est libre en ligne pour les deux prochaines semaines. Appelez-nous au <a className="font-semibold underline" href={telLien}>{telephone}</a> et on trouve un moment ensemble.</p>;
  }

  async function reserver() {
    if (!choisi) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch(action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ creneau: choisi, adresse }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Un pépin est survenu. Réessayez ou appelez-nous au ${telephone}.`);
      setConfirme(data.texte);
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="mt-6 space-y-6">
      {parJour.map(([jour, liste]) => (
        <fieldset key={jour}>
          <legend className="mb-2 text-sm font-semibold capitalize">{jour}</legend>
          <div className="flex flex-wrap gap-2">
            {liste.map((c) => (
              <button
                key={c.iso}
                type="button"
                aria-pressed={choisi === c.iso}
                onClick={() => setChoisi(c.iso)}
                className={`min-h-[44px] rounded-md border px-4 text-sm font-medium transition-colors ${choisi === c.iso ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-primary"}`}
              >
                {heure(c.iso)}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      {type === "visite" && (
        <label className="block text-sm font-medium">
          Adresse de la visite
          <input value={adresse} onChange={(e) => setAdresse(e.target.value)} autoComplete="street-address" className="mt-1 block min-h-[44px] w-full rounded-md border border-input bg-card px-3 text-base" placeholder="Numéro, rue, ville" />
        </label>
      )}
      {erreur && <p className="text-sm font-medium text-red-700" role="alert">{erreur}</p>}
      <button type="button" disabled={!choisi || envoi || (type === "visite" && adresse.trim().length < 5)} onClick={reserver} className="min-h-[48px] w-full rounded-md bg-primary px-5 text-base font-semibold text-primary-foreground disabled:opacity-50">
        {envoi ? "Réservation…" : "Confirmer mon rendez-vous"}
      </button>
      <p className="text-xs text-muted-foreground">Gratuit et sans obligation.</p>
    </div>
  );
}
