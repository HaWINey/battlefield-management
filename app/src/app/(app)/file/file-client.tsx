"use client";

/**
 * L4-07 — File du jour : une carte à la fois. Barre du bas (zone du pouce) : Appeler (fenêtre « Résultat de l'appel »,
 * actions existantes), Texto (conversation de la fiche, nouvel onglet), Passer (remis en fin de file), Ouvrir la fiche.
 * Barre collante (sticky, pas fixed : parent animé, voir CLAUDE.md). Après un résultat enregistré et la fenêtre fermée : « Suivant : … » puis passage automatique au lead suivant (1 s).
 * Rien n'est envoyé au client par cette page ; seuls les gestes de la fenêtre (mêmes règles que la fiche) agissent.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ExternalLink, MessageSquare, PhoneOff, SkipForward, Timer, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { EtatVide } from "@/components/ui/etat-vide";
import { BoutonAppeler } from "@/components/leads/bouton-appeler";
import { avancerFile } from "@/lib/tableau-bord/file";
import type { IssueAppel } from "@/lib/leads/appels";
import { cn, formatDateTime } from "@/lib/utils";
import type { CarteFile } from "./donnees";

const DELAI_SUIVANT_MS = 1_000;

export function PastilleChrono({ minutes, enRetard }: { minutes: number; enRetard: boolean }) {
  return (
    <span
      title="Temps ouvrable (8 h – 20 h) depuis l'arrivée du lead, sans premier appel. Cible : 5 min."
      className={cn("inline-flex items-center gap-1 rounded px-1.5 py-px text-xs font-semibold tabular-nums",
        enRetard ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground")}
    >
      <Timer className="h-3 w-3" aria-hidden />
      {minutes} min sans appel
    </span>
  );
}

export function FileClient({ cartes }: { cartes: CarteFile[] }) {
  const parId = new Map(cartes.map((c) => [c.id, c]));
  const [ids, setIds] = useState<string[]>(() => cartes.map((c) => c.id));
  const [faits, setFaits] = useState<{ id: string; issue: IssueAppel }[]>([]);
  const [passes, setPasses] = useState(0);
  const [suivant, setSuivant] = useState(false);
  const enregistre = useRef<string | null>(null);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (minuterie.current) clearTimeout(minuterie.current); }, []);

  const total = cartes.length;
  const courante = ids.length ? parId.get(ids[0]) ?? null : null;
  const prochaine = ids.length > 1 ? parId.get(ids[1]) ?? null : null;

  function passer() {
    if (suivant) return;
    setPasses((n) => n + 1);
    setIds((x) => avancerFile(x, "passe"));
  }
  function surEnregistre(id: string, issue: IssueAppel) {
    enregistre.current = id;
    setFaits((f) => [...f.filter((x) => x.id !== id), { id, issue }]);
  }
  function surFerme(id: string) {
    if (enregistre.current !== id) return; // fermée sans noter : on reste sur ce lead
    enregistre.current = null;
    setSuivant(true);
    minuterie.current = setTimeout(() => {
      setIds((x) => (x[0] === id ? avancerFile(x, "fait") : x.filter((y) => y !== id)));
      setSuivant(false);
    }, DELAI_SUIVANT_MS);
  }

  if (!total) {
    return (
      <EtatVide cadre titre="Rien à traiter" phrase="Aucun lead urgent ni à appeler pour l'instant."
        action={{ libelle: "Retour au tableau de bord", href: "/dashboard" }} />
    );
  }

  if (!courante) {
    const rdv = faits.filter((f) => f.issue === "RDV").length;
    const rejoints = faits.filter((f) => f.issue !== "SANS_REPONSE" && f.issue !== "MAUVAIS_NUMERO").length;
    return (
      <EtatVide cadre titre="File terminée"
        phrase={`${faits.length} appel${faits.length > 1 ? "s" : ""} noté${faits.length > 1 ? "s" : ""} · ${rejoints} rejoint${rejoints > 1 ? "s" : ""} · ${rdv} RDV pris.`}
        action={{ libelle: "Retour au tableau de bord", href: "/dashboard" }} />
    );
  }

  const position = Math.min(total, faits.length + 1);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-semibold tabular-nums">{position} / {total}</span>
        <span className="text-muted-foreground tabular-nums">Fait : {faits.length}{passes ? ` · passés : ${passes}` : ""}</span>
        <Link href="/dashboard" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "gap-1")}><X className="h-4 w-4" /> Quitter</Link>
      </div>

      <article key={courante.id} className="space-y-3 rounded-xl border bg-card p-4 sm:p-5" aria-live="polite">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">{courante.titre}</h2>
            {courante.chronoAppel && <PastilleChrono minutes={courante.chronoAppel.minutes} enRetard={courante.chronoAppel.enRetard} />}
          </div>
          <p className="text-sm text-muted-foreground">{[courante.typeTravaux, courante.ville].filter(Boolean).join(" · ") || "Type de travaux et ville inconnus"}</p>
        </div>
        <p className="rounded-md bg-muted px-3 py-2 text-sm">{courante.pourquoi}</p>
        {courante.demande && <p className="line-clamp-2 text-sm">{courante.demande}</p>}
        {courante.prochainPas && <p className="text-xs text-muted-foreground">Prochain pas : {courante.prochainPas}</p>}
        {courante.messages.length > 0 && (
          <ul className="space-y-1.5 border-t pt-3">
            {courante.messages.map((m, i) => (
              <li key={i} className="text-sm">
                <span className="font-medium">{m.sortant ? (m.ia ? "IA" : "Nous") : "Client"}</span>
                <span className="text-muted-foreground"> · {m.canal === "EMAIL" ? "courriel" : "texto"} · {formatDateTime(m.le)}</span>
                <p className="line-clamp-2 text-muted-foreground">{m.texte}</p>
              </li>
            ))}
          </ul>
        )}
        {suivant && (
          <p className="rounded-md border px-3 py-2 text-sm font-medium" role="status">
            {prochaine ? `Suivant : ${prochaine.titre}` : "Dernier lead de la file."}
          </p>
        )}
      </article>

      <div className="sticky bottom-0 z-30 -mx-1 rounded-t-xl border-t bg-background/95 p-2 backdrop-blur">
        <div className="grid grid-cols-4 gap-2">
          {courante.appel ? (
            <BoutonAppeler
              key={courante.id}
              lead={courante.appel}
              ecoute
              className="col-span-1 h-12 w-full px-2 text-sm"
              onEnregistre={(issue) => surEnregistre(courante.id, issue)}
              onFerme={() => surFerme(courante.id)}
            />
          ) : (
            <span className="col-span-1 inline-flex h-12 items-center justify-center gap-1 rounded-md border text-xs text-muted-foreground"><PhoneOff className="h-4 w-4" /> Aucun numéro</span>
          )}
          <Link href={`/leads/${courante.id}?onglet=conversation`} target="_blank" className={cn(buttonVariants({ variant: "outline" }), "h-12 gap-1 px-2")}>
            <MessageSquare className="h-4 w-4" /> Texto
          </Link>
          <Button type="button" variant="outline" className="h-12 gap-1 px-2" disabled={suivant} onClick={passer}>
            <SkipForward className="h-4 w-4" /> Passer
          </Button>
          <Link href={`/leads/${courante.id}`} target="_blank" className={cn(buttonVariants({ variant: "outline" }), "h-12 gap-1 px-2")}>
            <ExternalLink className="h-4 w-4" /> Fiche
          </Link>
        </div>
      </div>
    </div>
  );
}
