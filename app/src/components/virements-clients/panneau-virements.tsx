"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { formatCAD } from "@/lib/utils";
import type { LigneVirement } from "@/lib/banque/virements-clients";
import { analyserVirements, confirmerVirement, ecarterVirement, encaisserVirement } from "@/app/(app)/comptabilite/banque/virements-clients/actions";
import { confirmer } from "@/components/ui/confirmation";

interface AttenduChoix { id: string; type: string; clientNom: string; libelle: string; montant: number; projectNom: string | null }

const NIVEAU: Record<string, { libelle: string; variant: "success" | "warning" | "muted" }> = {
  SUR: { libelle: "Sûr", variant: "success" },
  PROBABLE: { libelle: "Probable", variant: "warning" },
  INCERTAIN: { libelle: "Incertain", variant: "muted" },
};

type Resultat = { ok: boolean; error?: string; message?: string } & Record<string, unknown>;

/** Liste des virements entrants récents : client et somme proposés, Confirmer / Encaisser / Ce n'est pas ça / Choisir. */
export function PanneauVirements({ virements, attendus }: { virements: LigneVirement[]; attendus: AttenduChoix[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [choix, setChoix] = useState<Record<string, string>>({});
  const [ouvert, setOuvert] = useState<string | null>(null);
  const parId = new Map(attendus.map((a) => [a.id, a]));

  const lancer = (fn: () => Promise<Resultat>) =>
    start(async () => {
      const r = await fn();
      setMessage(r.ok ? String(r.message ?? "Fait.") : `Erreur : ${r.error}`);
      router.refresh();
    });

  const aTraiter = virements.filter((v) => v.etat !== "CONFIRME");
  const confirmes = virements.filter((v) => v.etat === "CONFIRME");
  const options = attendus.map((a) => ({ valeur: a.id, libelle: `${a.clientNom} — ${a.libelle} — ${formatCAD(a.montant)}`, detail: a.projectNom ?? undefined }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" disabled={pending} onClick={() => lancer(async () => {
          const r = (await analyserVirements()) as Resultat;
          return r.ok ? { ...r, message: `Analyse faite : ${r.auto ?? 0} dépôt(s) marqué(s) reçu(s), ${r.nouvelles ?? 0} nouvelle(s) proposition(s).` } : r;
        })}>
          Analyser maintenant
        </Button>
        {message && <p className="text-sm" role="status">{message}</p>}
      </div>

      <Card>
        <CardHeader><CardTitle>Virements entrants à associer</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {aTraiter.length === 0 && <p className="text-sm text-muted-foreground">Aucun virement entrant à associer dans les 45 derniers jours.</p>}
          {aTraiter.map((v) => {
            const p = v.proposition;
            const facture = p?.attendus.some((a) => a.type === "FACTURE");
            const choisi = choix[v.txId];
            const attChoisi = choisi ? parId.get(choisi) : undefined;
            return (
              <div key={v.txId} className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <span className="font-medium tabular-nums">{formatCAD(v.montant)}</span>
                    <span className="text-muted-foreground"> · {v.date} · {v.compteBancaire}</span>
                    <p className="text-xs text-muted-foreground">{v.description}</p>
                  </div>
                  {p && <Badge variant={NIVEAU[p.niveau]?.variant ?? "muted"}>{NIVEAU[p.niveau]?.libelle ?? p.niveau}</Badge>}
                </div>
                {p ? (
                  <div className="mt-2 space-y-1">
                    {p.attendus.map((a) => (
                      <p key={a.id}>
                        <span className="font-medium">{a.clientNom}</span> — {a.libelle}{a.numero && a.type !== "FACTURE" ? ` (${a.numero})` : ""} — {formatCAD(a.montant)}
                        {a.projectNom && <span className="text-muted-foreground"> · {a.projectNom}</span>}
                      </p>
                    ))}
                    <p className="text-xs text-muted-foreground">{p.raison}</p>
                  </div>
                ) : (
                  <p className="mt-2 text-muted-foreground">Aucun client trouvé par le montant ou le nom.{v.ecartes ? ` (${v.ecartes} proposition(s) écartée(s))` : ""}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {p && !facture && (
                    <Button size="sm" disabled={pending} onClick={() => lancer(() => confirmerVirement(v.txId) as Promise<Resultat>)}>Confirmer</Button>
                  )}
                  {p && facture && (
                    <Button size="sm" disabled={pending} onClick={async () => {
                      if (!(await confirmer("Enregistrer le paiement de la facture avec ce virement (écriture comptable) ?"))) return;
                      lancer(() => encaisserVirement(v.txId) as Promise<Resultat>);
                    }}>Encaisser la facture</Button>
                  )}
                  {p && (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => lancer(() => ecarterVirement(v.txId) as Promise<Resultat>)}>Ce n&apos;est pas ça</Button>
                  )}
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOuvert(ouvert === v.txId ? null : v.txId)}>
                    Choisir un autre client / attendu
                  </Button>
                </div>
                {ouvert === v.txId && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <ListeCherchable className="min-w-[18rem] flex-1" options={options} value={choisi ?? ""} onChange={(x) => setChoix({ ...choix, [v.txId]: x })} placeholder="— Somme attendue —" aria-label="Somme attendue" />
                    <Button size="sm" disabled={pending || !attChoisi} onClick={async () => {
                      if (!attChoisi) return;
                      if (attChoisi.type === "FACTURE") {
                        if (!(await confirmer("Enregistrer le paiement de la facture avec ce virement (écriture comptable) ?"))) return;
                        lancer(() => encaisserVirement(v.txId, [attChoisi.id]) as Promise<Resultat>);
                      } else lancer(() => confirmerVirement(v.txId, [attChoisi.id]) as Promise<Resultat>);
                    }}>
                      {attChoisi?.type === "FACTURE" ? "Encaisser ce choix" : "Confirmer ce choix"}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {confirmes.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Confirmés</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {confirmes.map((v) => (
                <li key={v.txId} className="flex flex-wrap justify-between gap-2 border-b pb-1 last:border-0">
                  <span>
                    {v.date} · <span className="tabular-nums">{formatCAD(v.montant)}</span> — {v.confirmation?.attendus.map((a) => `${a.clientNom} (${a.libelle})`).join(" + ")}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {v.confirmation?.auto ? "dépôt marqué reçu automatiquement" : v.confirmation?.paiements?.length ? "paiement enregistré" : "confirmé"}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
