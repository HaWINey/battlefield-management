"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.2, T3.3, chantier F) — fiche d'une porte EN LECTURE pour le gestionnaire
 * (toucher une épingle) : mêmes données que GET /api/pap/porte/[id] (lib/pap/portes.ts fichePorte) + lien vers le lead.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, X } from "lucide-react";
import type { FichePorte } from "@/lib/pap/portes";
import { formatPi2, formatValeurCourte } from "./unites";

const dateQc = (iso: string | null | undefined, heure = false) =>
  iso
    ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", year: "numeric", ...(heure ? { hour: "2-digit", minute: "2-digit" } : {}) }).format(new Date(iso))
    : "—";

function Ligne({ libelle, valeur }: { libelle: string; valeur: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <dt className="text-muted-foreground">{libelle}</dt>
      <dd className="text-right font-medium tabular-nums">{valeur}</dd>
    </div>
  );
}

export function FichePorteGestion({ id, statuts, onFermer }: { id: string; statuts: { code: string; libelle: string; couleur: string }[]; onFermer: () => void }) {
  const [fiche, setFiche] = useState<FichePorte | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    setFiche(null);
    setErreur(null);
    fetch(`/api/pap/porte/${encodeURIComponent(id)}`, { signal: ctl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `HTTP ${r.status}`);
        return r.json() as Promise<FichePorte>;
      })
      .then(setFiche)
      .catch((e) => {
        if (!ctl.signal.aborted) setErreur(e instanceof Error ? e.message : "Erreur");
      });
    return () => ctl.abort();
  }, [id]);

  const statut = fiche?.porte.statutCode ? statuts.find((s) => s.code === fiche.porte.statutCode) : null;

  return (
    <section aria-label="Fiche de la porte" className="space-y-4 p-4">
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-2xs font-medium uppercase tracking-[0.2em] text-muted-foreground">Porte</p>
          <h2 className="truncate text-lg font-semibold">{fiche ? fiche.porte.adresse || "Adresse inconnue" : "Chargement…"}</h2>
          {fiche?.porte.ville && <p className="text-sm text-muted-foreground">{fiche.porte.ville}</p>}
        </div>
        <button type="button" onClick={onFermer} aria-label="Fermer la fiche" className="flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted">
          <X className="h-5 w-5" />
        </button>
      </header>

      {erreur && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{erreur}</p>}

      {fiche && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm">
              <span className="h-3 w-3 rounded-full border border-black/20" style={{ background: statut?.couleur ?? "#ffffff" }} />
              {statut?.libelle ?? "Jamais cognée"}
            </span>
            {fiche.porte.categorie && (
              <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm">
                <span className="h-3 w-3 rounded-full" style={{ background: fiche.porte.categorie.couleur }} />
                {fiche.porte.categorie.libelle}
              </span>
            )}
            {(fiche.porte.bloquee || fiche.porte.bloqueeSansFin) && (
              <span className="rounded-full bg-warning-doux px-3 py-1 text-sm text-warning">
                {fiche.porte.bloqueeSansFin ? "Ne pas cogner" : `Bloquée jusqu'au ${dateQc(fiche.porte.bloqueeJusqua)}`}
              </span>
            )}
          </div>

          {fiche.lead && (
            <Link href={`/leads/${fiche.lead.id}`} className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg border bg-primary/5 px-3 py-2 text-sm hover:bg-primary/10">
              <span className="min-w-0">
                <span className="block truncate font-medium">{fiche.lead.titre}</span>
                <span className="text-xs text-muted-foreground">
                  Étape : {fiche.lead.etape}
                  {fiche.lead.rdvAt ? ` · RDV ${dateQc(fiche.lead.rdvAt, true)}` : ""}
                </span>
              </span>
              <ExternalLink className="h-4 w-4 flex-none" />
            </Link>
          )}

          <dl className="divide-y rounded-lg border px-3">
            <Ligne libelle="Tentatives" valeur={fiche.porte.tentatives} />
            <Ligne libelle="Dernière visite" valeur={dateQc(fiche.porte.derniereVisite, true)} />
            <Ligne libelle="Prochaine visite" valeur={dateQc(fiche.porte.prochaineVisite, true)} />
            {fiche.porte.accrocheLaisse && <Ligne libelle="Accroche-porte" valeur="laissé" />}
            {fiche.batiment.logements.length > 1 && <Ligne libelle="Logements du bâtiment" valeur={fiche.batiment.logements.length} />}
          </dl>

          {fiche.role && (
            <div>
              <h3 className="mb-1 text-sm font-semibold">Rôle d&apos;évaluation</h3>
              <dl className="divide-y rounded-lg border px-3">
                <Ligne libelle="Valeur totale" valeur={formatValeurCourte(fiche.role.valeur)} />
                <Ligne libelle="Terrain" valeur={formatValeurCourte(fiche.role.valeurTerrain)} />
                <Ligne libelle="Bâtiment" valeur={formatValeurCourte(fiche.role.valeurBatiment)} />
                <Ligne libelle="Superficie du terrain" valeur={formatPi2(fiche.role.aireTerrainM2)} />
                <Ligne libelle="Année de construction" valeur={fiche.role.anneeConstruction ?? "—"} />
                <Ligne libelle="Logements / étages" valeur={`${fiche.role.nbLogements ?? "—"} / ${fiche.role.etages ?? "—"}`} />
                <Ligne libelle="Achat (inscription)" valeur={fiche.role.dateInscription ?? "—"} />
                {fiche.role.utilisation && <Ligne libelle="Utilisation" valeur={fiche.role.utilisation} />}
              </dl>
            </div>
          )}

          <div>
            <h3 className="mb-1 text-sm font-semibold">Historique</h3>
            {fiche.historique.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucun cognage.</p>
            ) : (
              <ol className="space-y-1.5">
                {fiche.historique.map((h, i) => (
                  <li key={i} className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                    <span className="font-medium">{h.statut.libelle}</span>
                    <span className="text-muted-foreground"> · {h.vendeur} · {dateQc(h.faitLe, true)}</span>
                    {h.aDistance && <span className="ml-1 rounded bg-warning-doux px-1.5 text-xs text-warning">à distance</span>}
                    {h.note && <p className="mt-0.5 text-xs text-muted-foreground">{h.note}</p>}
                  </li>
                ))}
              </ol>
            )}
          </div>

          {fiche.permisProches.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-semibold">Permis de la Ville à moins de 100 m (2 ans)</h3>
              <ul className="space-y-1 text-sm">
                {fiche.permisProches.slice(0, 6).map((p, i) => (
                  <li key={i} className="text-muted-foreground">
                    {p.date} · {p.raison ?? p.domaine ?? "permis"}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {fiche.presDIci.length > 0 && <p className="text-sm text-muted-foreground">{fiche.presDIci.length} chantier(s) de référence près d&apos;ici.</p>}
          {fiche.collegueRecent && (
            <p className="text-sm text-muted-foreground">
              Cognée par {fiche.collegueRecent.vendeur} le {dateQc(fiche.collegueRecent.faitLe)}.
            </p>
          )}
        </>
      )}
    </section>
  );
}
