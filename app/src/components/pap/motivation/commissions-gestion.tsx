"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.7) — gestion des commissions : filtres (statut, vendeur), totaux par statut,
 * sélection multiple → Approuver (DUE) / Marquer payée (DUE, APPROUVÉE, avec la période de paie), Forcer le calcul d'une
 * soumission signée sans commission (antériorité de l'adresse ignorée, décision de l'admin), export du rapport de paie CSV.
 * Actions de D réutilisées (server/pap/gestion.ts, ADMIN). iPad paysage : liste + panneau ; mobile : cartes.
 */
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { approuverCommissionAction, forcerCommissionAction, payerCommissionAction } from "@/server/pap/gestion";
import { cn, formatCAD } from "@/lib/utils";
import { confirmer } from "@/components/ui/confirmation";

interface Commission {
  id: string; vendeurId: string; vendeur: string; leadId: string; lead: string; quoteId: string; numero: string | null;
  base: number | null; taux: number; montant: number; statut: string; calculeeLe: string; dueLe: string | null; payeeLe: string | null; annuleeLe: string | null; note: string | null;
}
interface SansCommission { quoteId: string; numero: string; lead: string; vendeurId: string; vendeur: string; signeeLe: string | null; sousTotal: number }

const STATUTS = [
  { code: "CALCULEE", libelle: "Calculée", aide: "contrat pas encore payé", classe: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100" },
  { code: "DUE", libelle: "Due", aide: "à approuver", classe: "bg-warning-doux text-warning" },
  { code: "APPROUVEE", libelle: "Approuvée", aide: "à payer", classe: "bg-info-doux text-info" },
  { code: "PAYEE", libelle: "Payée", aide: "", classe: "bg-success-doux text-success" },
  { code: "ANNULEE", libelle: "Annulée", aide: "", classe: "bg-muted text-muted-foreground line-through" },
] as const;
const statutDe = (c: string) => STATUTS.find((s) => s.code === c);
const date = (iso: string | null) => (iso ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso)) : "—");
const pct = (t: number) => `${(t * 100).toLocaleString("fr-CA", { maximumFractionDigits: 2 })} %`;
const champ = "h-10 rounded-md border border-input bg-background px-3 text-sm";

function Pastille({ statut }: { statut: string }) {
  const s = statutDe(statut);
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium", s?.classe)}>{s?.libelle ?? statut}</span>;
}

export function CommissionsGestion({ commissions, vendeurs, sansCommission, admin, periodeDefaut }: {
  commissions: Commission[];
  vendeurs: { id: string; nom: string; actif: boolean }[];
  sansCommission: SansCommission[];
  admin: boolean;
  periodeDefaut: { debut: string; fin: string };
}) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [statut, setStatut] = useState<string>("");
  const [vendeur, setVendeur] = useState<string>("");
  const [choisies, setChoisies] = useState<Set<string>>(new Set());
  const [periode, setPeriode] = useState(periodeDefaut);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  const visibles = useMemo(() => commissions.filter((c) => (!statut || c.statut === statut) && (!vendeur || c.vendeurId === vendeur)), [commissions, statut, vendeur]);
  const totaux = useMemo(() => STATUTS.map((s) => {
    const l = visibles.filter((c) => c.statut === s.code);
    return { ...s, n: l.length, montant: Math.round(l.reduce((t, c) => t + c.montant * 100, 0)) / 100 };
  }), [visibles]);
  const selection = visibles.filter((c) => choisies.has(c.id));
  const approuvables = selection.filter((c) => c.statut === "DUE");
  const payables = selection.filter((c) => c.statut === "DUE" || c.statut === "APPROUVEE");
  const periodeValide = /^\d{4}-\d{2}-\d{2}$/.test(periode.debut) && /^\d{4}-\d{2}-\d{2}$/.test(periode.fin) && periode.debut <= periode.fin;
  const selectionnables = visibles.filter((c) => c.statut === "DUE" || c.statut === "APPROUVEE");

  const basculer = (id: string) => setChoisies((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const toutBasculer = () => setChoisies((s) => (selectionnables.every((c) => s.has(c.id)) ? new Set() : new Set(selectionnables.map((c) => c.id))));

  function lot(nom: string, ids: string[], f: (id: string) => Promise<{ ok: boolean; error?: string }>) {
    setMessage(null);
    demarrer(async () => {
      let ok = 0;
      let derniere = "";
      for (const id of ids) {
        const r = await f(id).catch((e: Error) => ({ ok: false, error: e.message }));
        if (r.ok) ok++;
        else derniere = r.error ?? "";
      }
      setMessage({ ok: ok === ids.length, texte: `${ok} commission(s) ${nom}${ok < ids.length ? `, ${ids.length - ok} refusée(s)${derniere ? ` : ${derniere}` : ""}` : "."}` });
      setChoisies(new Set());
      router.refresh();
    });
  }

  async function forcer(s: SansCommission) {
    if (!(await confirmer(`Forcer la commission de ${s.vendeur} sur la soumission ${s.numero} ? L'antériorité de l'adresse (lead ou soumission dans les 12 mois) sera ignorée.`))) return;
    setMessage(null);
    demarrer(async () => {
      const r = await forcerCommissionAction(s.quoteId);
      setMessage(r.ok ? { ok: true, texte: `Commission calculée : ${formatCAD((r as { montant?: number }).montant ?? 0)}.` } : { ok: false, texte: (r as { error?: string }).error ?? "Refusé." });
      router.refresh();
    });
  }

  const lienRapport = periodeValide ? `/api/pap/commissions/rapport?debut=${periode.debut}&fin=${periode.fin}` : undefined;

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block text-xs text-muted-foreground">Statut</span>
            <select className={champ} value={statut} onChange={(e) => setStatut(e.target.value)}>
              <option value="">Tous</option>
              {STATUTS.map((s) => <option key={s.code} value={s.code}>{s.libelle}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-muted-foreground">Vendeur</span>
            <select className={champ} value={vendeur} onChange={(e) => setVendeur(e.target.value)}>
              <option value="">Tous</option>
              {vendeurs.map((v) => <option key={v.id} value={v.id}>{v.nom}{v.actif ? "" : " (inactif)"}</option>)}
            </select>
          </label>
          <p className="ml-auto text-sm text-muted-foreground">{visibles.length} commission(s)</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {totaux.filter((t) => t.n > 0).map((t) => (
            <button key={t.code} type="button" onClick={() => setStatut(statut === t.code ? "" : t.code)} className={cn("rounded-md border px-3 py-1.5 text-left text-sm", statut === t.code && "ring-2 ring-ring")}>
              <span className="block text-xs text-muted-foreground">{t.libelle} ({t.n})</span>
              <span className="font-semibold tabular-nums">{formatCAD(t.montant)}</span>
            </button>
          ))}
        </div>

        {message && <p role="status" className={cn("rounded-md border px-3 py-2 text-sm", message.ok ? "border-success-bord bg-success-doux text-success" : "border-warning-bord bg-warning-doux text-warning")}>{message.texte}</p>}

        {visibles.length === 0 ? (
          <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">Aucune commission{statut || vendeur ? " pour ces filtres" : " pour l'instant : elles naissent à la signature d'une soumission d'un lead porte-à-porte"}.</p>
        ) : (
          <>
            {/* iPad et ordinateur : tableau */}
            <div className="hidden overflow-x-auto rounded-md border md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    {admin && <TableHead className="w-10"><Checkbox aria-label="Tout choisir" checked={selectionnables.length > 0 && selectionnables.every((c) => choisies.has(c.id))} onCheckedChange={toutBasculer} disabled={!selectionnables.length} /></TableHead>}
                    <TableHead>Vendeur</TableHead>
                    <TableHead>Lead / soumission</TableHead>
                    <TableHead className="text-right">Base</TableHead>
                    <TableHead className="text-right">Taux</TableHead>
                    <TableHead className="text-right">Commission</TableHead>
                    <TableHead>Statut</TableHead>
                    <TableHead>Dates</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibles.map((c) => {
                    const choix = c.statut === "DUE" || c.statut === "APPROUVEE";
                    return (
                      <TableRow key={c.id} data-state={choisies.has(c.id) ? "selected" : undefined}>
                        {admin && <TableCell>{choix && <Checkbox aria-label={`Choisir ${c.lead}`} checked={choisies.has(c.id)} onCheckedChange={() => basculer(c.id)} />}</TableCell>}
                        <TableCell className="whitespace-nowrap">{c.vendeur}</TableCell>
                        <TableCell>
                          <Link href={`/leads/${c.leadId}`} className="block font-medium hover:underline">{c.lead}</Link>
                          <Link href={`/devis/${c.quoteId}`} className="text-xs text-muted-foreground hover:underline">{c.numero ?? "Soumission"}</Link>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{c.base != null ? formatCAD(c.base) : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{pct(c.taux)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{formatCAD(c.montant)}</TableCell>
                        <TableCell><Pastille statut={c.statut} />{c.note && <p className="mt-1 max-w-[14rem] text-xs text-muted-foreground">{c.note}</p>}</TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          Signée {date(c.calculeeLe)}
                          {c.dueLe && <><br />Due {date(c.dueLe)}</>}
                          {c.payeeLe && <><br />Payée {date(c.payeeLe)}</>}
                          {c.annuleeLe && <><br />Annulée {date(c.annuleeLe)}</>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {/* Téléphone : cartes */}
            <ul className="space-y-2 md:hidden">
              {visibles.map((c) => {
                const choix = admin && (c.statut === "DUE" || c.statut === "APPROUVEE");
                return (
                  <li key={c.id} className="flex gap-3 rounded-md border p-3">
                    {choix && <Checkbox className="mt-1 h-5 w-5" aria-label={`Choisir ${c.lead}`} checked={choisies.has(c.id)} onCheckedChange={() => basculer(c.id)} />}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <Link href={`/leads/${c.leadId}`} className="truncate font-medium">{c.lead}</Link>
                        <span className="shrink-0 font-semibold tabular-nums">{formatCAD(c.montant)}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">{c.vendeur} · <Link href={`/devis/${c.quoteId}`} className="underline">{c.numero ?? "Soumission"}</Link> · {pct(c.taux)}{c.base != null ? ` de ${formatCAD(c.base)}` : ""}</p>
                      <div className="mt-1 flex items-center gap-2"><Pastille statut={c.statut} /><span className="text-xs text-muted-foreground">{date(c.payeeLe ?? c.dueLe ?? c.calculeeLe)}</span></div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      <aside className="space-y-4">
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">Période de paie</h2>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Du</span><input type="date" className={cn(champ, "w-full")} value={periode.debut} onChange={(e) => setPeriode({ ...periode, debut: e.target.value })} /></label>
            <label className="text-sm"><span className="mb-1 block text-xs text-muted-foreground">Au</span><input type="date" className={cn(champ, "w-full")} value={periode.fin} onChange={(e) => setPeriode({ ...periode, fin: e.target.value })} /></label>
          </div>
          <Button asChild variant="outline" className="w-full" disabled={!periodeValide}>
            <a href={lienRapport} aria-disabled={!periodeValide}>Exporter le rapport de paie (CSV)</a>
          </Button>
          <p className="text-xs text-muted-foreground">Heures du pointage × taux horaire, plus les commissions dues ou approuvées à la fin de la période.</p>
        </section>

        {admin ? (
          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="font-semibold">Sélection ({selection.length})</h2>
            <Button className="w-full" disabled={enCours || !approuvables.length} onClick={() => lot("approuvée(s)", approuvables.map((c) => c.id), approuverCommissionAction)}>
              Approuver ({approuvables.length})
            </Button>
            <Button className="w-full" variant="secondary" disabled={enCours || !payables.length || !periodeValide}
              onClick={async () => (await confirmer(`Marquer ${payables.length} commission(s) payée(s) avec la paie du ${periode.debut} au ${periode.fin} ?`)) && lot("payée(s)", payables.map((c) => c.id), (id) => payerCommissionAction(id, periode))}>
              Marquer payée ({payables.length})
            </Button>
            <p className="text-xs text-muted-foreground">Seules les commissions dues s&apos;approuvent ; dues ou approuvées se marquent payées.</p>
          </section>
        ) : (
          <p className="rounded-lg border p-4 text-sm text-muted-foreground">Approuver et payer : réservé aux administrateurs.</p>
        )}

        {sansCommission.length > 0 && (
          <section className="space-y-2 rounded-lg border bg-card p-4">
            <h2 className="font-semibold">Signées sans commission</h2>
            <p className="text-xs text-muted-foreground">Soumissions signées d&apos;un lead porte-à-porte sans commission (adresse déjà connue dans les 12 mois, ou commission annulée).</p>
            <ul className="divide-y text-sm">
              {sansCommission.map((s) => (
                <li key={s.quoteId} className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <Link href={`/devis/${s.quoteId}`} className="block truncate font-medium hover:underline">{s.numero} · {s.lead}</Link>
                    <p className="text-xs text-muted-foreground">{s.vendeur} · {date(s.signeeLe)} · {formatCAD(s.sousTotal)} av. taxes</p>
                  </div>
                  {admin && <Button size="sm" variant="outline" disabled={enCours} onClick={() => forcer(s)}>Forcer le calcul</Button>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}
