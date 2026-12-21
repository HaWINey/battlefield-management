"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.7, §8) — <MesCommissions> : les commissions du vendeur connecté, pour
 * /terrain (chantier E l'affiche). Lit GET /api/pap/commissions (vendeur : SES commissions, sans la base de la
 * soumission). Trois totaux : en attente du paiement du client (CALCULEE), dues (DUE + APPROUVEE), payées ce mois-ci.
 */
import { useEffect, useState } from "react";
import { cn, formatCAD } from "@/lib/utils";

interface CommissionVendeur { id: string; lead: string; montant: number; taux: number; statut: string; calculeeLe: string; dueLe: string | null; payeeLe: string | null }

const LIBELLES: Record<string, string> = { CALCULEE: "En attente du paiement du client", DUE: "Due", APPROUVEE: "Approuvée", PAYEE: "Payée", ANNULEE: "Annulée" };
const moisQuebec = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit" }).format(d);
const jour = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short" }).format(new Date(iso));

/** Totaux (purs) : calculées, dues (DUE + APPROUVEE), payées pendant le mois de `maintenant` (Québec). */
function totaux(cs: CommissionVendeur[], maintenant: Date) {
  const mois = moisQuebec(maintenant);
  const somme = (f: (c: CommissionVendeur) => boolean) => Math.round(cs.filter(f).reduce((s, c) => s + c.montant * 100, 0)) / 100;
  return {
    calculees: somme((c) => c.statut === "CALCULEE"),
    dues: somme((c) => c.statut === "DUE" || c.statut === "APPROUVEE"),
    payeesMois: somme((c) => c.statut === "PAYEE" && !!c.payeeLe && moisQuebec(new Date(c.payeeLe)) === mois),
  };
}

export interface MesCommissionsProps {
  className?: string;
  /** Nombre de lignes récentes affichées (défaut 5 ; 0 = totaux seulement). */
  limite?: number;
}

export function MesCommissions({ className, limite = 5 }: MesCommissionsProps) {
  const [cs, setCs] = useState<CommissionVendeur[] | null>(null);
  const [erreur, setErreur] = useState(false);

  useEffect(() => {
    let vivant = true;
    fetch("/api/pap/commissions", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { commissions: CommissionVendeur[] }) => vivant && setCs(d.commissions))
      .catch(() => vivant && setErreur(true));
    return () => {
      vivant = false;
    };
  }, []);

  if (erreur) return <div className={cn("rounded-lg border p-4 text-sm text-muted-foreground", className)}>Commissions indisponibles pour le moment.</div>;
  if (!cs) return <div className={cn("h-28 animate-pulse rounded-lg border bg-muted/40", className)} aria-busy="true" />;
  const t = totaux(cs, new Date());
  const recentes = cs.filter((c) => c.statut !== "ANNULEE").slice(0, limite);

  return (
    <section className={cn("rounded-lg border bg-card p-4", className)} aria-label="Mes commissions">
      <h2 className="text-base font-semibold">Mes commissions</h2>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[
          ["À venir", t.calculees, "contrat pas encore payé"],
          ["Dues", t.dues, "versées avec la paie"],
          ["Payées ce mois", t.payeesMois, ""],
        ].map(([l, v, d]) => (
          <div key={l as string} className="rounded-md bg-muted/50 p-2">
            <p className="text-xs text-muted-foreground">{l}</p>
            <p className="text-lg font-semibold tabular-nums">{formatCAD(v as number)}</p>
            {d && <p className="text-xs leading-tight text-muted-foreground">{d}</p>}
          </div>
        ))}
      </div>
      {limite > 0 && (
        recentes.length ? (
          <ul className="mt-3 divide-y text-sm">
            {recentes.map((c) => (
              <li key={c.id} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1 truncate">{c.lead}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{LIBELLES[c.statut] ?? c.statut} · {jour(c.payeeLe ?? c.dueLe ?? c.calculeeLe)}</span>
                <span className="shrink-0 font-medium tabular-nums">{formatCAD(c.montant)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">Aucune commission pour l&apos;instant. La première vient avec votre première vente !</p>
        )
      )}
    </section>
  );
}
