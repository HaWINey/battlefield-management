"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.1, T7.2) — vue de /porte-a-porte/classements : onglets jour / semaine /
 * mois (4 classements), objectifs (barre de progression, CRUD ADMIN), compétitions (classement en direct, CRUD ADMIN),
 * badges et fil des victoires. Rafraîchie toutes les 60 s. iPad paysage : 2 colonnes ; téléphone : 1.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { LIBELLES_MESURE, LIBELLES_PERIODE, MESURES, PERIODES, texteVictoire, type Mesure, type Periode } from "@/lib/pap/motivation";
import type { CompetitionVue, ObjectifVue, TableauMotivation } from "@/lib/pap/motivation-donnees";
import { enregistrerCompetitionAction, enregistrerObjectifAction, supprimerCompetitionAction, supprimerObjectifAction } from "@/server/pap/motivation";
import { ClassementListe } from "./classement-liste";
import { BarreProgression } from "./barre-progression";
import { confirmer } from "@/components/ui/confirmation";

const champ = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const quand = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const jourCourt = (j: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${j}T00:00:00Z`));
const ETAT = { A_VENIR: "À venir", EN_COURS: "En cours", TERMINEE: "Terminée" } as const;

function Carte({ titre, children, actions, className }: { titre: string; children: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border bg-card p-4", className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{titre}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function ClassementsVue({ tableau, admin }: { tableau: TableauMotivation; admin: boolean }) {
  const router = useRouter();
  const [periode, setPeriode] = useState<Periode>("JOUR");
  const [objectif, setObjectif] = useState<Partial<ObjectifVue> | null>(null);
  const [competition, setCompetition] = useState<Partial<CompetitionVue> | null>(null);

  useEffect(() => {
    const t = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(t);
  }, [router]);

  const p = tableau.periodes.find((x) => x.periode === periode)!;

  return (
    <div className="space-y-6">
      <div className="inline-flex rounded-full border p-1" role="tablist" aria-label="Période">
        {PERIODES.map((x) => (
          <button key={x} role="tab" aria-selected={periode === x} type="button" onClick={() => setPeriode(x)} className={cn("rounded-full px-4 py-2 text-sm font-medium", periode === x ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
            {LIBELLES_PERIODE[x]}
          </button>
        ))}
      </div>
      <p className="-mt-4 text-xs text-muted-foreground">{p.debut === p.fin ? jourCourt(p.debut) : `Du ${jourCourt(p.debut)} au ${jourCourt(p.fin)}`}</p>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {MESURES.map((m) => (
          <Carte key={m} titre={LIBELLES_MESURE[m]}>
            <ClassementListe lignes={p.classements[m]} />
          </Carte>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Carte titre="Objectifs" actions={admin && <Button size="sm" variant="outline" onClick={() => setObjectif({ vendeurId: null, mesure: "PORTES", periode: "JOUR", cible: 50, actif: true })}>Ajouter</Button>}>
          {tableau.objectifs.length ? (
            <ul className="space-y-4">
              {tableau.objectifs.map((o) => (
                <li key={o.id} className={cn(!o.actif && "opacity-50")}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                    <span><strong>{o.vendeur}</strong> · {o.libelle}{o.actif ? "" : " (inactif)"}</span>
                    <span className="flex shrink-0 items-center gap-2 tabular-nums">
                      {o.progression.atteint ? "✅ " : ""}{o.progression.valeur} / {o.progression.cible}
                      {admin && <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setObjectif(o)}>Modifier</button>}
                    </span>
                  </div>
                  <BarreProgression pourcentage={o.progression.pourcentage} atteint={o.progression.atteint} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Aucun objectif. {admin ? "Ajoutez-en un, par vendeur ou pour toute l'équipe." : ""}</p>
          )}
        </Carte>

        <Carte titre="Compétitions" actions={admin && <Button size="sm" variant="outline" onClick={() => setCompetition({ nom: "", mesure: "RDV", debut: tableau.periodes[1].debut, fin: tableau.periodes[1].fin, prix: "", actif: true })}>Ajouter</Button>}>
          {tableau.competitions.length ? (
            <ul className="space-y-5">
              {tableau.competitions.map((c) => (
                <li key={c.id} className={cn(!c.actif && "opacity-50")}>
                  <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium">{c.nom} <span className="text-xs font-normal text-muted-foreground">· {LIBELLES_MESURE[c.mesure]} · {jourCourt(c.debut)} au {jourCourt(c.fin)} · {ETAT[c.etat]}</span></p>
                    {admin && <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setCompetition(c)}>Modifier</button>}
                  </div>
                  {c.prix && <p className="mb-1 text-sm">🎁 {c.prix}</p>}
                  {c.etat === "A_VENIR" ? <p className="text-sm text-muted-foreground">Commence le {jourCourt(c.debut)}.</p> : <ClassementListe lignes={c.classement} />}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Aucune compétition. {admin ? "Lancez un défi : dates, mesure et prix." : ""}</p>
          )}
        </Carte>

        <Carte titre="Badges">
          {tableau.badges.length ? (
            <ul className="space-y-3">
              {tableau.badges.map((b) => (
                <li key={b.vendeurId}>
                  <p className="text-sm font-medium">{b.nom} <span className="text-xs font-normal text-muted-foreground">· {b.obtenus.length} / {b.total}</span></p>
                  {b.obtenus.length ? (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {b.obtenus.map((x) => <span key={x.code} title={x.description} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs">{x.icone} {x.libelle}</span>)}
                    </div>
                  ) : <p className="text-xs text-muted-foreground">Aucun badge pour l&apos;instant.</p>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Aucun vendeur actif.</p>}
        </Carte>

        <Carte titre="Fil des victoires (7 jours)">
          {tableau.victoires.length ? (
            <ul className="divide-y text-sm">
              {tableau.victoires.map((v) => (
                <li key={v.id} className="flex items-center gap-2 py-2">
                  <span aria-hidden>{v.type === "VENTE" ? "🤝" : "📅"}</span>
                  <span className="flex-1">{texteVictoire(v)}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{quand(v.le)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">Aucun RDV ni vente dans les 7 derniers jours.</p>}
        </Carte>
      </div>

      {objectif && <DialogueObjectif objectif={objectif} vendeurs={tableau.vendeurs} fermer={() => setObjectif(null)} />}
      {competition && <DialogueCompetition competition={competition} fermer={() => setCompetition(null)} />}
    </div>
  );
}

function DialogueObjectif({ objectif, vendeurs, fermer }: { objectif: Partial<ObjectifVue>; vendeurs: { id: string; nom: string }[]; fermer: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [v, setV] = useState({ vendeurId: objectif.vendeurId ?? "", mesure: (objectif.mesure ?? "PORTES") as Mesure, periode: (objectif.periode ?? "JOUR") as Periode, cible: String(objectif.cible ?? 50), actif: objectif.actif ?? true });
  const [erreur, setErreur] = useState<string | null>(null);
  const enregistrer = () => demarrer(async () => {
    const r = await enregistrerObjectifAction(objectif.id ?? null, { vendeurId: v.vendeurId || null, mesure: v.mesure, periode: v.periode, cible: Number(v.cible), actif: v.actif });
    if (!r.ok) return setErreur((r as { error?: string }).error ?? "Refusé.");
    router.refresh();
    fermer();
  });
  const supprimer = async () => objectif.id && (await confirmer("Supprimer cet objectif ?")) && demarrer(async () => {
    const r = await supprimerObjectifAction(objectif.id!);
    if (!r.ok) return setErreur((r as { error?: string }).error ?? "Refusé.");
    router.refresh();
    fermer();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && fermer()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{objectif.id ? "Modifier l'objectif" : "Nouvel objectif"}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm sm:col-span-2">Pour
            <select className={champ} value={v.vendeurId} onChange={(e) => setV({ ...v, vendeurId: e.target.value })}>
              <option value="">Toute l&apos;équipe</option>
              {vendeurs.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
            </select>
          </label>
          <label className="text-sm">Mesure
            <select className={champ} value={v.mesure} onChange={(e) => setV({ ...v, mesure: e.target.value as Mesure })}>
              {MESURES.map((m) => <option key={m} value={m}>{LIBELLES_MESURE[m]}</option>)}
            </select>
          </label>
          <label className="text-sm">Période
            <select className={champ} value={v.periode} onChange={(e) => setV({ ...v, periode: e.target.value as Periode })}>
              <option value="JOUR">Par jour</option><option value="SEMAINE">Par semaine</option><option value="MOIS">Par mois</option>
            </select>
          </label>
          <label className="text-sm">Cible
            <input type="number" min={1} step={1} inputMode="numeric" className={champ} value={v.cible} onChange={(e) => setV({ ...v, cible: e.target.value })} />
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={v.actif} onChange={(e) => setV({ ...v, actif: e.target.checked })} /> Actif</label>
        </div>
        {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}
        <DialogFooter className="gap-2">
          {objectif.id && <Button variant="outline" onClick={supprimer} disabled={enCours}>Supprimer</Button>}
          <Button onClick={enregistrer} disabled={enCours}>Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogueCompetition({ competition, fermer }: { competition: Partial<CompetitionVue>; fermer: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [v, setV] = useState({ nom: competition.nom ?? "", mesure: (competition.mesure ?? "RDV") as Mesure, debut: competition.debut ?? "", fin: competition.fin ?? "", prix: competition.prix ?? "", actif: competition.actif ?? true });
  const [erreur, setErreur] = useState<string | null>(null);
  const enregistrer = () => demarrer(async () => {
    const r = await enregistrerCompetitionAction(competition.id ?? null, { ...v, prix: v.prix || null });
    if (!r.ok) return setErreur((r as { error?: string }).error ?? "Refusé.");
    router.refresh();
    fermer();
  });
  const supprimer = async () => competition.id && (await confirmer("Supprimer cette compétition ?")) && demarrer(async () => {
    const r = await supprimerCompetitionAction(competition.id!);
    if (!r.ok) return setErreur((r as { error?: string }).error ?? "Refusé.");
    router.refresh();
    fermer();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && fermer()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{competition.id ? "Modifier la compétition" : "Nouvelle compétition"}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm sm:col-span-2">Nom
            <input className={champ} maxLength={80} value={v.nom} onChange={(e) => setV({ ...v, nom: e.target.value })} placeholder="Défi de novembre" />
          </label>
          <label className="text-sm">Mesure
            <select className={champ} value={v.mesure} onChange={(e) => setV({ ...v, mesure: e.target.value as Mesure })}>
              {MESURES.map((m) => <option key={m} value={m}>{LIBELLES_MESURE[m]}</option>)}
            </select>
          </label>
          <label className="text-sm">Prix
            <input className={champ} maxLength={200} value={v.prix} onChange={(e) => setV({ ...v, prix: e.target.value })} placeholder="Souper pour deux" />
          </label>
          <label className="text-sm">Début<input type="date" className={champ} value={v.debut} onChange={(e) => setV({ ...v, debut: e.target.value })} /></label>
          <label className="text-sm">Fin (incluse)<input type="date" className={champ} value={v.fin} onChange={(e) => setV({ ...v, fin: e.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.actif} onChange={(e) => setV({ ...v, actif: e.target.checked })} /> Active</label>
        </div>
        {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}
        <DialogFooter className="gap-2">
          {competition.id && <Button variant="outline" onClick={supprimer} disabled={enCours}>Supprimer</Button>}
          <Button onClick={enregistrer} disabled={enCours}>Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
