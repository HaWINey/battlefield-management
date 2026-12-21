"use client";

/**
 * Plan 20 étape 3 — transactions du relevé : catégorie, contrepartie, et lien avec la dépense ou le paiement déjà
 * saisi. Une transaction liée ne peut pas donner une 2e pièce ; « Créer la dépense » relie d'office.
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ListeCherchable, type OptionCherchable } from "@/components/ui/liste-cherchable";
import { formatCAD } from "@/lib/utils";
import {
  candidatsTransaction, creerDepenseDepuisTransaction, delierTransaction, ignorerTransaction, lierTransaction, rapprocherCompteBancaire,
} from "../rapprochement-actions";

export interface TxLigne {
  id: string;
  date: string;
  description: string;
  montant: number;
  categorie: string | null;
  libelleCategorie: string | null;
  contrepartie: string | null;
  statut: string;
  lienAuto: boolean;
  /** Pièce liée : « DEP-0123 · Canac », et son adresse dans le CRM. */
  lienLibelle: string | null;
  lienHref: string | null;
  /** Une sortie qui peut devenir une dépense (pas un transfert ni un paiement de carte). */
  depensePossible: boolean;
}

interface Candidat { type: string; id: string; numero: string; date: string; nom: string | null; score: number }

const FILTRES = [
  { cle: "A_CLASSER", libelle: "À classer" },
  { cle: "PROPOSE", libelle: "Proposées" },
  { cle: "LIE", libelle: "Liées" },
  { cle: "IGNORE", libelle: "Ignorées" },
  { cle: "TOUT", libelle: "Tout" },
] as const;

const selectCls = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

export function TransactionsPanel({
  bankAccountId, transactions, comptesCharge, taxes, fournisseurs,
}: {
  bankAccountId: string;
  transactions: TxLigne[];
  comptesCharge: OptionCherchable[];
  taxes: { id: string; libelle: string }[];
  fournisseurs: OptionCherchable[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const compte = useMemo(() => {
    const c: Record<string, number> = { A_CLASSER: 0, PROPOSE: 0, LIE: 0, IGNORE: 0 };
    for (const t of transactions) c[t.statut] = (c[t.statut] ?? 0) + 1;
    return c;
  }, [transactions]);
  const [filtre, setFiltre] = useState<string>(compte.PROPOSE ? "PROPOSE" : compte.A_CLASSER ? "A_CLASSER" : "TOUT");
  const [msg, setMsg] = useState<string | null>(null);
  const [ouverte, setOuverte] = useState<{ id: string; mode: "candidats" | "depense" } | null>(null);
  const [candidats, setCandidats] = useState<Candidat[] | null>(null);
  const [form, setForm] = useState({ compteId: "", taxCodeId: taxes[0]?.id ?? "", vendorId: "" });

  const visibles = filtre === "TOUT" ? transactions : transactions.filter((t) => t.statut === filtre);

  const faire = (fn: () => Promise<{ ok: boolean; error?: string }>, succes?: string) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      if (!r.ok) setMsg(r.error ?? "Erreur");
      else {
        if (succes) setMsg(succes);
        setOuverte(null);
        setCandidats(null);
        router.refresh();
      }
    });

  const rapprocher = () =>
    start(async () => {
      setMsg(null);
      const r = (await rapprocherCompteBancaire(bankAccountId)) as { ok: boolean; error?: string; liees?: number; proposees?: number; aClasser?: number };
      setMsg(r.ok ? `${r.liees ?? 0} liée(s) d'office, ${r.proposees ?? 0} à confirmer, ${r.aClasser ?? 0} à classer.` : r.error ?? "Erreur");
      router.refresh();
    });

  const voirCandidats = (id: string) =>
    start(async () => {
      setMsg(null);
      setOuverte({ id, mode: "candidats" });
      setCandidats(null);
      const r = (await candidatsTransaction(id)) as { ok: boolean; error?: string; candidats?: Candidat[] };
      if (!r.ok) setMsg(r.error ?? "Erreur");
      setCandidats(r.candidats ?? []);
    });

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle>Transactions du relevé</CardTitle>
        <Button onClick={rapprocher} disabled={pending || transactions.length === 0}>{pending ? "…" : "Rapprocher automatiquement"}</Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {FILTRES.map((f) => (
            <button
              key={f.cle}
              type="button"
              onClick={() => setFiltre(f.cle)}
              className={`rounded-full border px-3 py-1 text-xs ${filtre === f.cle ? "border-primary bg-primary text-primary-foreground" : "border-input text-muted-foreground"}`}
            >
              {f.libelle}{f.cle !== "TOUT" ? ` (${compte[f.cle] ?? 0})` : ` (${transactions.length})`}
            </button>
          ))}
        </div>
        {msg && <p className="text-sm text-muted-foreground">{msg}</p>}

        {visibles.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune transaction ici.</p>
        ) : (
          <ul className="divide-y">
            {visibles.map((t) => (
              <li key={t.id} className="space-y-2 py-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {t.date} · {t.contrepartie ?? t.description}
                      {t.libelleCategorie && <Badge variant="secondary" className="ml-2 align-middle">{t.libelleCategorie}</Badge>}
                    </p>
                    {t.contrepartie && <p className="truncate text-xs text-muted-foreground">{t.description}</p>}
                    {t.statut === "LIE" && (
                      <p className="text-xs text-success">
                        Liée{t.lienAuto ? " d'office" : ""} à{" "}
                        {t.lienHref && t.lienLibelle ? <Link className="underline" href={t.lienHref}>{t.lienLibelle}</Link> : t.lienLibelle ?? "une pièce (rapprochement manuel)"}
                      </p>
                    )}
                    {t.statut === "PROPOSE" && <p className="text-xs text-warning">Une ou plusieurs pièces au même montant : à confirmer.</p>}
                  </div>
                  <span className={`shrink-0 tabular-nums ${t.montant < 0 ? "text-destructive" : "text-success"}`}>{formatCAD(t.montant)}</span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(t.statut === "PROPOSE" || t.statut === "A_CLASSER") && (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => voirCandidats(t.id)}>
                      {t.statut === "PROPOSE" ? "Voir les correspondances" : "Chercher une pièce"}
                    </Button>
                  )}
                  {t.statut !== "LIE" && t.statut !== "IGNORE" && t.depensePossible && (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => { setOuverte({ id: t.id, mode: "depense" }); setCandidats(null); setMsg(null); }}>
                      Créer la dépense
                    </Button>
                  )}
                  {(t.statut === "PROPOSE" || t.statut === "A_CLASSER") && (
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => faire(() => ignorerTransaction(t.id, true))}>Ignorer</Button>
                  )}
                  {t.statut === "LIE" && (
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => faire(() => delierTransaction(t.id))}>Délier</Button>
                  )}
                  {t.statut === "IGNORE" && (
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => faire(() => ignorerTransaction(t.id, false))}>Remettre à classer</Button>
                  )}
                </div>

                {ouverte?.id === t.id && ouverte.mode === "candidats" && (
                  <div className="rounded-md border bg-muted/40 p-3">
                    {candidats === null ? (
                      <p className="text-xs text-muted-foreground">Recherche…</p>
                    ) : candidats.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Aucune dépense ni paiement au même montant autour de cette date.</p>
                    ) : (
                      <ul className="space-y-2">
                        {candidats.map((c) => (
                          <li key={`${c.type}:${c.id}`} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span>{c.numero} · {c.date}{c.nom ? ` · ${c.nom}` : ""} <span className="text-muted-foreground">(ressemblance {c.score} %)</span></span>
                            <Button size="sm" disabled={pending} onClick={() => faire(() => lierTransaction(t.id, c.type, c.id), "Transaction liée.")}>Lier</Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {ouverte?.id === t.id && ouverte.mode === "depense" && (
                  <div className="grid gap-2 rounded-md border bg-muted/40 p-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Compte de charge</p>
                      <ListeCherchable options={comptesCharge} value={form.compteId} onChange={(v) => setForm((f) => ({ ...f, compteId: v }))} placeholder="— Choisir —" aria-label="Compte de charge" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Taxes (le montant du relevé les inclut)</p>
                      <select className={selectCls} value={form.taxCodeId} onChange={(e) => setForm((f) => ({ ...f, taxCodeId: e.target.value }))} aria-label="Taxes">
                        <option value="">Aucune taxe</option>
                        {taxes.map((x) => <option key={x.id} value={x.id}>{x.libelle}</option>)}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Fournisseur (optionnel)</p>
                      <ListeCherchable options={fournisseurs} value={form.vendorId} onChange={(v) => setForm((f) => ({ ...f, vendorId: v }))} vide="— Aucun —" aria-label="Fournisseur" />
                    </div>
                    <div className="sm:col-span-3">
                      <Button
                        size="sm"
                        disabled={pending || !form.compteId}
                        onClick={() => faire(() => creerDepenseDepuisTransaction(t.id, { compteId: form.compteId, taxCodeId: form.taxCodeId || null, vendorId: form.vendorId || null }), "Dépense créée et liée.")}
                      >
                        Créer la dépense de {formatCAD(-t.montant)} et la lier
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
