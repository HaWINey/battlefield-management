"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, DollarSign, Hammer, Receipt, TrendingUp, User as UserIcon } from "lucide-react";
import { cn, formatCAD } from "@/lib/utils";

export interface CoutTx {
  id: string;
  href: string;
  titre: string;
  sousTitre?: string;
  /** Date déjà formatée côté serveur. */
  date?: string;
  montant: number;
  badge?: string;
}

interface Props {
  revenueHT: number;
  /** D'où vient le revenu : « factures », « soumission SOU-… », « aucune soumission acceptée ». */
  sourceRevenu: string;
  invoices: CoutTx[];
  laborRows: CoutTx[];
  laborCost: number;
  laborHeures: number;
  bills: CoutTx[];
  billsCost: number;
  expenses: CoutTx[];
  expensesCost: number;
}

type Section = "revenu" | "mo" | "materiaux" | "depenses";

/**
 * Coûts RÉELS du projet (heures pointées, factures fournisseurs, dépenses) et marge réelle : sommaire cliquable — chaque catégorie déplie la liste
 * de ses transactions (factures, dépenses, heures) avec lien vers chaque pièce.
 */
export function ProjectCosts({
  revenueHT, sourceRevenu, invoices, laborRows, laborCost, laborHeures, bills, billsCost, expenses, expensesCost,
}: Props) {
  const [open, setOpen] = useState<Section | null>(null);
  const totalCosts = laborCost + billsCost + expensesCost;
  const marge = revenueHT - totalCosts;

  const sections: { key: Section; icon: React.ReactNode; label: string; value: number; txs: CoutTx[]; vide: string }[] = [
    { key: "revenu", icon: <DollarSign className="h-4 w-4" />, label: "Revenu HT", value: revenueHT, txs: invoices, vide: `Aucune facture client sur ce projet (revenu : ${sourceRevenu}).` },
    { key: "mo", icon: <UserIcon className="h-4 w-4" />, label: "Main-d'œuvre", value: laborCost, txs: laborRows, vide: "Aucune heure pointée." },
    { key: "materiaux", icon: <Hammer className="h-4 w-4" />, label: "Matériaux / fournisseurs", value: billsCost, txs: bills, vide: "Aucune facture fournisseur rattachée." },
    { key: "depenses", icon: <Receipt className="h-4 w-4" />, label: "Dépenses", value: expensesCost, txs: expenses, vide: "Aucune dépense rattachée." },
  ];
  const active = sections.find((s) => s.key === open) ?? null;

  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {sections.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setOpen(open === s.key ? null : s.key)}
            className={cn(
              "rounded-md p-2 -m-2 text-left transition hover:bg-muted/50",
              open === s.key && "bg-muted/50",
            )}
          >
            <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
              {s.icon}
              {s.label}
              <ChevronDown className={cn("h-3 w-3 transition", open === s.key && "rotate-180")} />
            </div>
            <p className="text-lg font-semibold">{formatCAD(s.value)}</p>
            {s.key === "revenu" && <p className="text-xs text-muted-foreground" data-source-revenu>{sourceRevenu}</p>}
          </button>
        ))}
        <div className="p-2 -m-2">
          <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
            <TrendingUp className="h-4 w-4" />
            Marge réelle
          </div>
          <p className={cn("text-lg font-semibold", marge >= 0 ? "text-success" : "text-destructive")}>
            {formatCAD(marge)}
          </p>
        </div>
      </div>

      {active && (
        <div className="mt-4 rounded-md border">
          {active.txs.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{active.vide}</p>
          ) : (
            <ul className="divide-y">
              {active.txs.map((t) => (
                <li key={t.id}>
                  <Link href={t.href} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-muted/50">
                    <span className="min-w-0">
                      <span className="font-medium">{t.titre}</span>
                      {t.sousTitre && <span className="text-muted-foreground"> · {t.sousTitre}</span>}
                      {t.date && <span className="text-muted-foreground"> · {t.date}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {t.badge && (
                        <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{t.badge}</span>
                      )}
                      <span className="tabular-nums font-medium">{formatCAD(t.montant)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {active.key === "mo" && laborRows.length > 0 && (
            <p className="border-t px-4 py-2 text-xs text-muted-foreground">
              {laborHeures.toFixed(2)} h au total — taux = coût horaire de chaque employé.
            </p>
          )}
        </div>
      )}

      <div className="mt-3 flex items-center justify-between border-t pt-3 text-sm">
        <span className="text-muted-foreground">Total des coûts</span>
        <span className="font-semibold">{formatCAD(totalCosts)}</span>
      </div>
    </div>
  );
}
