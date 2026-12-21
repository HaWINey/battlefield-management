"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.5, §11, chantier F) — statistiques du porte-à-porte (GET /api/pap/stats) :
 * période, regroupement (vendeur, territoire, jour, heure), filtres vendeur / territoire ; tableau des KPI ; graphique
 * par HEURE (barres en SVG, sans dépendance) pour voir les meilleures heures de cognage.
 */
import { useEffect, useMemo, useState } from "react";
import type { Groupement, Kpi } from "@/lib/pap/stats";
import { cn } from "@/lib/utils";
import { formatPourcent } from "./unites";

interface Reponse {
  periode: { debut: string; fin: string };
  groupe: Groupement;
  lignes: Kpi[];
  total: Kpi | null;
}

const jourQc = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);
const moinsJours = (n: number) => jourQc(new Date(Date.now() - n * 86_400_000));

const PERIODES = [
  { cle: "jour", libelle: "Aujourd'hui", debut: () => moinsJours(0) },
  { cle: "7", libelle: "7 jours", debut: () => moinsJours(6) },
  { cle: "30", libelle: "30 jours", debut: () => moinsJours(29) },
  { cle: "mois", libelle: "Ce mois-ci", debut: () => `${jourQc(new Date()).slice(0, 8)}01` },
] as const;

const GROUPES: { g: Groupement; libelle: string }[] = [
  { g: "vendeur", libelle: "Vendeur" },
  { g: "territoire", libelle: "Territoire" },
  { g: "jour", libelle: "Jour" },
  { g: "heure", libelle: "Heure" },
  { g: "total", libelle: "Total" },
];

const nb = (n: number | null, d = 0) => (n == null ? "—" : new Intl.NumberFormat("fr-CA", { maximumFractionDigits: d, minimumFractionDigits: 0 }).format(n));
const cad = (n: number | null) => (n == null ? "—" : new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: n >= 100 ? 0 : 2 }).format(n));

const COLONNES: { cle: string; libelle: string; titre?: string; val: (k: Kpi) => string }[] = [
  { cle: "portes", libelle: "Portes", val: (k) => nb(k.portes) },
  { cle: "cognages", libelle: "Cognages", val: (k) => nb(k.cognages) },
  { cle: "pph", libelle: "Portes / h", titre: "Portes par heure de quart", val: (k) => nb(k.portesParHeure, 1) },
  { cle: "contact", libelle: "Contact", titre: "Taux de contact (quelqu'un a répondu)", val: (k) => formatPourcent(k.tauxContact) },
  { cle: "rdv", libelle: "RDV", val: (k) => nb(k.rdv) },
  { cle: "rdv100", libelle: "RDV / 100", titre: "RDV pour 100 portes", val: (k) => nb(k.rdvPour100Portes, 1) },
  { cle: "presence", libelle: "Présence", titre: "RDV faits ÷ (faits + absents)", val: (k) => formatPourcent(k.presenceRdv) },
  { cle: "soum", libelle: "Soumissions", val: (k) => nb(k.soumissionsEnvoyees) },
  { cle: "ventes", libelle: "Ventes", val: (k) => (k.ventes ? `${k.ventes} · ${cad(k.montantVentes)}` : "0") },
  { cle: "rpp", libelle: "Revenu / porte", val: (k) => cad(k.revenuParPorte) },
  { cle: "cpr", libelle: "Coût / RDV", titre: "Heures du pointage × coût horaire + commissions, ÷ RDV", val: (k) => cad(k.coutParRdv) },
  { cle: "dist", libelle: "À distance", titre: "Cognages enregistrés à plus de 75 m de la porte", val: (k) => nb(k.aDistance) },
];

type Metrique = "portes" | "tauxContact" | "rdvPour100Portes";
const METRIQUES: { m: Metrique; libelle: string }[] = [
  { m: "portes", libelle: "Portes" },
  { m: "tauxContact", libelle: "Taux de contact" },
  { m: "rdvPour100Portes", libelle: "RDV pour 100 portes" },
];

async function lire(q: URLSearchParams, signal: AbortSignal): Promise<Reponse> {
  const r = await fetch(`/api/pap/stats?${q.toString()}`, { signal, cache: "no-store" });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `HTTP ${r.status}`);
  return r.json();
}

/** Graphique par heure (8 h à 20 h au moins, plus les heures où il y a eu des cognages). */
export function GraphiqueHeures({ lignes, metrique }: { lignes: Kpi[]; metrique: Metrique }) {
  const parHeure = new Map(lignes.map((k) => [Number(k.cle), k]));
  const heures = [...new Set([...Array.from({ length: 13 }, (_, i) => i + 8), ...parHeure.keys()])].sort((a, b) => a - b);
  const val = (h: number) => {
    const k = parHeure.get(h);
    if (!k) return 0;
    return metrique === "portes" ? k.portes : metrique === "tauxContact" ? (k.tauxContact ?? 0) * 100 : (k.rdvPour100Portes ?? 0);
  };
  const max = Math.max(1, ...heures.map(val));
  // Meilleure heure : au moins 10 portes pour un taux (sinon le hasard d'une seule porte gagne).
  const admissibles = heures.filter((h) => metrique === "portes" || (parHeure.get(h)?.portes ?? 0) >= 10);
  const meilleure = admissibles.length ? admissibles.reduce((a, b) => (val(b) > val(a) ? b : a)) : null;
  const L = 36;
  const H = 160;
  return (
    <figure>
      <svg viewBox={`0 0 ${heures.length * L} ${H + 34}`} className="h-auto w-full" role="img" aria-label="Graphique par heure">
        {heures.map((h, i) => {
          const v = val(h);
          const hauteur = (v / max) * H;
          const top = meilleure === h && v > 0;
          return (
            <g key={h} transform={`translate(${i * L},0)`}>
              <title>{`${h} h : ${metrique === "portes" ? `${v} portes` : metrique === "tauxContact" ? `${v.toFixed(0)} %` : `${v.toFixed(1)} RDV / 100 portes`}`}</title>
              <rect x={6} y={H - hauteur} width={L - 12} height={Math.max(hauteur, v > 0 ? 2 : 0)} rx={4} className={top ? "fill-primary" : "fill-primary/40"} />
              {v > 0 && (
                <text x={L / 2} y={Math.max(12, H - hauteur - 4)} textAnchor="middle" className="fill-foreground text-xs tabular-nums">
                  {metrique === "portes" ? Math.round(v) : metrique === "tauxContact" ? `${Math.round(v)}` : v.toFixed(1)}
                </text>
              )}
              <text x={L / 2} y={H + 16} textAnchor="middle" className="fill-muted-foreground text-xs">
                {h} h
              </text>
            </g>
          );
        })}
        <line x1={0} x2={heures.length * L} y1={H} y2={H} className="stroke-border" />
      </svg>
      <figcaption className="mt-1 text-sm text-muted-foreground">
        {meilleure != null && val(meilleure) > 0 ? (
          <>
            Meilleure heure : <strong className="text-foreground">{meilleure} h</strong>
            {metrique !== "portes" && " (au moins 10 portes)"}.
          </>
        ) : (
          "Pas encore assez de cognages pour comparer les heures."
        )}
      </figcaption>
    </figure>
  );
}

export function PosteStats({ vendeurs, territoires }: { vendeurs: { id: string; nom: string }[]; territoires: { id: string; nom: string }[] }) {
  const [periode, setPeriode] = useState<string>("7");
  const [debut, setDebut] = useState(moinsJours(6));
  const [fin, setFin] = useState(moinsJours(0));
  const [groupe, setGroupe] = useState<Groupement>("vendeur");
  const [vendeurId, setVendeurId] = useState("");
  const [territoireId, setTerritoireId] = useState("");
  const [metrique, setMetrique] = useState<Metrique>("rdvPour100Portes");
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [heures, setHeures] = useState<Reponse | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [charge, setCharge] = useState(false);

  const base = useMemo(() => {
    const q = new URLSearchParams({ debut, fin });
    if (vendeurId) q.set("vendeurId", vendeurId);
    if (territoireId) q.set("territoireId", territoireId);
    return q;
  }, [debut, fin, vendeurId, territoireId]);

  useEffect(() => {
    const ctl = new AbortController();
    setCharge(true);
    const q1 = new URLSearchParams(base);
    q1.set("groupe", groupe);
    const q2 = new URLSearchParams(base);
    q2.set("groupe", "heure");
    Promise.all([lire(q1, ctl.signal), groupe === "heure" ? null : lire(q2, ctl.signal)])
      .then(([a, b]) => {
        setDonnees(a);
        setHeures(b ?? a);
        setErreur(null);
      })
      .catch((e) => {
        if (!ctl.signal.aborted) setErreur(e instanceof Error ? e.message : "Erreur");
      })
      .finally(() => {
        if (!ctl.signal.aborted) setCharge(false);
      });
    return () => ctl.abort();
  }, [base, groupe]);

  const choisirPeriode = (cle: string) => {
    setPeriode(cle);
    const p = PERIODES.find((x) => x.cle === cle);
    if (p) {
      setDebut(p.debut());
      setFin(moinsJours(0));
    }
  };

  const SELECT = "h-11 rounded-md border border-input bg-background px-2 text-base";
  const lignes = donnees?.lignes ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Période">
          {PERIODES.map((p) => (
            <button key={p.cle} type="button" onClick={() => choisirPeriode(p.cle)} className={cn("min-h-[44px] rounded-lg border px-3 text-sm", periode === p.cle ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
              {p.libelle}
            </button>
          ))}
        </div>
        <label className="flex flex-col text-xs text-muted-foreground">
          Du
          <input type="date" className={SELECT} value={debut} max={fin} onChange={(e) => {
              setDebut(e.target.value);
              setPeriode("");
            }} />
        </label>
        <label className="flex flex-col text-xs text-muted-foreground">
          Au
          <input type="date" className={SELECT} value={fin} min={debut} onChange={(e) => {
              setFin(e.target.value);
              setPeriode("");
            }} />
        </label>
        <label className="flex flex-col text-xs text-muted-foreground">
          Regrouper par
          <select className={SELECT} value={groupe} onChange={(e) => setGroupe(e.target.value as Groupement)}>
            {GROUPES.map((g) => (
              <option key={g.g} value={g.g}>
                {g.libelle}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs text-muted-foreground">
          Vendeur
          <select className={SELECT} value={vendeurId} onChange={(e) => setVendeurId(e.target.value)}>
            <option value="">Tous</option>
            {vendeurs.map((v) => (
              <option key={v.id} value={v.id}>
                {v.nom}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs text-muted-foreground">
          Territoire
          <select className={SELECT} value={territoireId} onChange={(e) => setTerritoireId(e.target.value)}>
            <option value="">Tous</option>
            {territoires.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nom}
              </option>
            ))}
          </select>
        </label>
        {charge && <span className="pb-3 text-xs text-muted-foreground">Chargement…</span>}
      </div>

      {erreur && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{erreur}</p>}

      <section className="rounded-xl border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="sticky left-0 bg-card px-3 py-2">{GROUPES.find((g) => g.g === groupe)?.libelle}</th>
                {COLONNES.map((c) => (
                  <th key={c.cle} title={c.titre} className="px-2 py-2 text-right font-medium">
                    {c.libelle}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lignes.length === 0 && (
                <tr>
                  <td colSpan={COLONNES.length + 1} className="px-3 py-6 text-center text-muted-foreground">
                    Aucun cognage dans cette période.
                  </td>
                </tr>
              )}
              {lignes.map((k) => (
                <tr key={k.cle} className="border-b last:border-0 hover:bg-muted/40">
                  <td className="sticky left-0 bg-card px-3 py-2 font-medium">{k.libelle}</td>
                  {COLONNES.map((c) => (
                    <td key={c.cle} className="px-2 py-2 text-right tabular-nums">
                      {c.val(k)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {donnees?.total && lignes.length > 1 && (
              <tfoot>
                <tr className="border-t-2 font-semibold">
                  <td className="sticky left-0 bg-card px-3 py-2">Total</td>
                  {COLONNES.map((c) => (
                    <td key={c.cle} className="px-2 py-2 text-right tabular-nums">
                      {c.val(donnees.total!)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <p className="border-t px-3 py-2 text-xs text-muted-foreground">
          Heures et coût viennent du pointage des quarts (non disponibles par territoire ou par heure). Présence aux RDV : l&apos;estimateur confirme « RDV fait » ou « client absent » dans la fiche du RDV (Planification).
        </p>
      </section>

      <section className="space-y-2 rounded-xl border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Par heure de la journée</h2>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Mesure du graphique">
            {METRIQUES.map((m) => (
              <button key={m.m} type="button" onClick={() => setMetrique(m.m)} className={cn("min-h-[40px] rounded-lg border px-3 text-xs", metrique === m.m ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted")}>
                {m.libelle}
              </button>
            ))}
          </div>
        </div>
        <GraphiqueHeures lignes={heures?.lignes ?? []} metrique={metrique} />
      </section>
    </div>
  );
}
