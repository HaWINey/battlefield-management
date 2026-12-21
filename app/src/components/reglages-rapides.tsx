"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Flame, Hourglass, PhoneCall, UserRound, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Réglages rapides communs (docs/plan/17) : Responsable et Prochain suivi, un clic, pas de formulaire.
 * Utilisés par les fiches client, lead et projet ; l'action serveur est passée déjà liée à la fiche.
 */

type Resultat = { ok: boolean; error?: string };

const pastille = "rounded-full px-3 py-1 text-xs font-medium transition-all disabled:opacity-50";
const pastilleInactive = "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground";

const initiales = (nom: string) => nom.split(/\s+/).filter(Boolean).slice(0, 2).map((m) => m[0]!.toUpperCase()).join("");

export function TitreReglage({ icone: Icone, children }: { icone: typeof UserRound; children: React.ReactNode }) {
  return (
    <p className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
      <Icone className="h-3.5 w-3.5" /> {children}
    </p>
  );
}

function useLancer() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const lancer = (fn: () => Promise<Resultat>, ok?: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error ?? "Erreur");
      else {
        if (ok) toast.success(ok);
        router.refresh();
      }
    });
  return { pending, lancer };
}

export function ChoixResponsable({
  users,
  actuel,
  action,
}: {
  users: { id: string; label: string }[];
  actuel: string | null;
  action: (userId: string | null) => Promise<Resultat>;
}) {
  const { pending, lancer } = useLancer();
  return (
    <div>
      <TitreReglage icone={UserRound}>Responsable</TitreReglage>
      <div className="flex flex-wrap gap-1.5">
        <button
          disabled={pending}
          onClick={() => lancer(() => action(null))}
          className={cn(pastille, actuel === null ? "bg-muted text-foreground ring-2 ring-primary" : pastilleInactive)}
        >
          Personne
        </button>
        {users.map((u) => (
          <button
            key={u.id}
            disabled={pending}
            title={u.label}
            onClick={() => lancer(() => action(u.id), `Responsable → ${u.label}`)}
            className={cn(pastille, actuel === u.id ? "bg-primary text-primary-foreground ring-2 ring-primary" : pastilleInactive)}
          >
            {users.length > 4 ? initiales(u.label) : u.label.split(" ")[0]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Dans N jours à 9 h (heure locale du navigateur = Québec). */
function dansJours(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}

export function ChoixSuivi({
  le,
  note,
  action,
}: {
  le: Date | string | null;
  note: string | null;
  action: (le: string | null, note: string | null) => Promise<Resultat>;
}) {
  const { pending, lancer } = useLancer();
  const [choisirDate, setChoisirDate] = useState(false);
  const [dateSuivi, setDateSuivi] = useState("");
  const suivi = le ? new Date(le) : null;
  const enRetard = suivi && suivi.getTime() < Date.now();

  return (
    <div>
      <TitreReglage icone={PhoneCall}>Prochain suivi</TitreReglage>
      {suivi && (
        <div className="mb-2 flex items-center gap-2 text-sm">
          <span className={cn("rounded-md px-2 py-0.5", enRetard ? "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200" : "bg-muted")}>
            {enRetard ? "En retard · " : ""}
            {new Intl.DateTimeFormat("fr-CA", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Toronto" }).format(suivi)}
            {note ? ` — ${note}` : ""}
          </span>
          <button
            disabled={pending}
            onClick={() => lancer(() => action(null, null), "Suivi retiré")}
            className="text-muted-foreground transition-colors hover:text-destructive"
            aria-label="Retirer le suivi"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {choisirDate ? (
        <div className="flex items-center gap-2">
          <Input type="date" value={dateSuivi} onChange={(e) => setDateSuivi(e.target.value)} className="h-8 text-sm" autoFocus />
          <Button
            size="sm"
            disabled={pending || !dateSuivi}
            onClick={() => {
              lancer(() => action(new Date(`${dateSuivi}T09:00:00`).toISOString(), note), "Suivi fixé");
              setChoisirDate(false);
            }}
          >
            OK
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setChoisirDate(false)}>Annuler</Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {[
            { lib: "Demain", n: 1 },
            { lib: "Dans 3 j", n: 3 },
            { lib: "Dans 1 sem.", n: 7 },
            { lib: "Dans 2 sem.", n: 14 },
          ].map((c) => (
            <button
              key={c.n}
              disabled={pending}
              onClick={() => lancer(() => action(dansJours(c.n), note), `Suivi : ${c.lib.toLowerCase()}`)}
              className={cn(pastille, pastilleInactive)}
            >
              {c.lib}
            </button>
          ))}
          <button disabled={pending} onClick={() => setChoisirDate(true)} className={cn(pastille, pastilleInactive)}>
            Date…
          </button>
        </div>
      )}
    </div>
  );
}

export type Attente = "CLIENT" | "FOURNISSEUR" | "NOUS" | null;
export type Priorite = "NORMALE" | "HAUTE" | "CHAUD";

const ATTENTES: { de: Attente; lib: string; actif: string }[] = [
  { de: null, lib: "Rien", actif: "bg-muted text-foreground ring-2 ring-primary" },
  { de: "CLIENT", lib: "Client", actif: "bg-sky-600 text-white ring-2 ring-sky-600" },
  { de: "FOURNISSEUR", lib: "Fournisseur", actif: "bg-amber-600 text-white ring-2 ring-amber-600" },
  { de: "NOUS", lib: "Nous", actif: "bg-violet-600 text-white ring-2 ring-violet-600" },
];

const PRIORITES: { p: Priorite; lib: string; actif: string }[] = [
  { p: "NORMALE", lib: "Normale", actif: "bg-muted text-foreground ring-2 ring-primary" },
  { p: "HAUTE", lib: "Haute", actif: "bg-orange-500 text-white ring-2 ring-orange-500" },
  { p: "CHAUD", lib: "🔥 Chaud", actif: "bg-red-600 text-white ring-2 ring-red-600" },
];

const joursDepuis = (d: Date | string) => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000));

/** En attente de : Rien / Client / Fournisseur / Nous + note courte (enregistrée en quittant le champ). */
export function ChoixAttente({
  de,
  note,
  depuis,
  action,
}: {
  de: Attente;
  note: string | null;
  depuis: Date | string | null;
  action: (de: Attente, note: string | null) => Promise<Resultat>;
}) {
  const { pending, lancer } = useLancer();
  const [texte, setTexte] = useState(note ?? "");
  return (
    <div>
      <TitreReglage icone={Hourglass}>
        En attente de
        {de && depuis && (
          <span className="normal-case tracking-normal">
            · depuis {joursDepuis(depuis) === 0 ? "aujourd'hui" : `${joursDepuis(depuis)} j`}
          </span>
        )}
      </TitreReglage>
      <div className="flex flex-wrap gap-1.5">
        {ATTENTES.map((a) => (
          <button
            key={a.lib}
            disabled={pending}
            onClick={() => {
              if (a.de === null) setTexte("");
              lancer(() => action(a.de, a.de ? texte : null));
            }}
            className={cn(pastille, de === a.de ? a.actif : pastilleInactive)}
          >
            {a.lib}
          </button>
        ))}
      </div>
      {de && (
        <Input
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          onBlur={() => {
            if ((note ?? "") !== texte) lancer(() => action(de, texte));
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
          placeholder="Ce qu'on attend (ex. plan de cuisine, prix armoires)…"
          className="mt-2 h-8 text-sm"
          maxLength={300}
        />
      )}
    </div>
  );
}

export function ChoixPriorite({ actuelle, action }: { actuelle: Priorite; action: (p: Priorite) => Promise<Resultat> }) {
  const { pending, lancer } = useLancer();
  return (
    <div>
      <TitreReglage icone={Flame}>Priorité</TitreReglage>
      <div className="flex flex-wrap gap-1.5">
        {PRIORITES.map((p) => (
          <button
            key={p.p}
            disabled={pending}
            onClick={() => lancer(() => action(p.p))}
            className={cn(pastille, actuelle === p.p ? p.actif : pastilleInactive)}
          >
            {p.lib}
          </button>
        ))}
      </div>
    </div>
  );
}
