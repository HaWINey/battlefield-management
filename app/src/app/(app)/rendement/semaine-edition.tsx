"use client";

/**
 * L7-05 — Petits composants client de l'onglet Semaine : cible modifiable en place (crayon, admins) et « La correction
 * de la semaine ». Les actions sont dans actions-semaine.ts ; rien n'est envoyé à personne.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { noterCorrection, reglerCibles } from "./actions-semaine";

export function CelluleCible({ cle, libelle, texte, valeur, depart, admin, suffixe }: {
  cle: string;
  libelle: string;
  /** Cible mise en forme (« ≥ 70 % »). */
  texte: string;
  valeur: number | null;
  depart: boolean;
  admin: boolean;
  /** Unité affichée à côté du champ (%, min, $, j, sem.). */
  suffixe: string;
}) {
  const router = useRouter();
  const [edition, setEdition] = useState(false);
  const [saisie, setSaisie] = useState(valeur == null ? "" : String(valeur).replace(".", ","));
  const [enCours, demarrer] = useTransition();

  const enregistrer = (v: string | null) =>
    demarrer(async () => {
      const r = await reglerCibles({ [cle]: v === null || v.trim() === "" ? null : v });
      if (!r.ok) {
        toast.error(r.error ?? "Cible non enregistrée.");
        return;
      }
      toast.success(v === null || v.trim() === "" ? `Cible retirée : ${libelle}.` : `Cible réglée : ${libelle}.`);
      setEdition(false);
      router.refresh();
    });

  if (edition) {
    return (
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          enregistrer(saisie);
        }}
      >
        <Input
          autoFocus
          inputMode="decimal"
          aria-label={`Cible : ${libelle}`}
          className="h-8 w-20"
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
          disabled={enCours}
        />
        <span className="text-xs text-muted-foreground">{suffixe}</span>
        <Button type="submit" size="icon" variant="ghost" className="h-8 w-8" disabled={enCours} aria-label="Enregistrer la cible">
          <Check className="h-4 w-4" />
        </Button>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" disabled={enCours} aria-label="Annuler" onClick={() => setEdition(false)}>
          <X className="h-4 w-4" />
        </Button>
      </form>
    );
  }

  return (
    <span className="inline-flex items-center gap-1">
      <span className="tabular-nums">{texte}</span>
      {depart && valeur != null ? <span className="text-xs text-muted-foreground">(cible de départ)</span> : null}
      {admin ? (
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Modifier la cible : ${libelle}`} onClick={() => setEdition(true)}>
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      ) : null}
    </span>
  );
}

export function CorrectionSemaine({ semaine, libelleSemaine, texte, admin, longueurMax }: {
  /** Clé AAAA-Www. */
  semaine: string;
  libelleSemaine: string;
  texte: string | null;
  admin: boolean;
  longueurMax: number;
}) {
  const router = useRouter();
  const [saisie, setSaisie] = useState(texte ?? "");
  const [enCours, demarrer] = useTransition();
  const change = saisie.trim() !== (texte ?? "").trim();

  if (!admin) {
    return <p className="text-sm">{texte ? texte : <span className="text-muted-foreground">Aucune correction notée pour cette semaine.</span>}</p>;
  }

  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-center"
      onSubmit={(e) => {
        e.preventDefault();
        demarrer(async () => {
          const r = await noterCorrection(semaine, saisie);
          if (!r.ok) {
            toast.error(r.error ?? "Correction non enregistrée.");
            return;
          }
          toast.success(saisie.trim() ? "Correction de la semaine enregistrée." : "Correction effacée.");
          router.refresh();
        });
      }}
    >
      <Input
        aria-label={`La correction de la semaine (${libelleSemaine})`}
        placeholder="Une phrase : ce qu'on change la semaine prochaine"
        maxLength={longueurMax}
        value={saisie}
        onChange={(e) => setSaisie(e.target.value)}
        disabled={enCours}
      />
      <Button type="submit" disabled={enCours || !change}>
        {enCours ? "Enregistrement…" : "Enregistrer"}
      </Button>
    </form>
  );
}
