"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, ClipboardList, Copy, Truck, Users, Wrench, X } from "lucide-react";
import { assignResource, unassignResource } from "@/lib/actions/schedule";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { confirmer, montrerACopier } from "@/components/ui/confirmation";
import { cn } from "@/lib/utils";
import type { AffectationVue, TableauJour } from "@/lib/planification/jour";
import type { ResumeFeuille } from "@/lib/terrain/feuille-equipe-serveur";

const STATUT_FEUILLE: Record<string, { libelle: string; variant: "muted" | "info-doux" | "success-doux" }> = {
  BROUILLON: { libelle: "brouillon", variant: "muted" },
  SOUMISE: { libelle: "à approuver", variant: "info-doux" },
  APPROUVEE: { libelle: "approuvée", variant: "success-doux" },
};

const STATUT_BESOIN: Record<string, string> = { A_RESERVER: "à réserver", RESERVE: "réservé", SUR_CHANTIER: "sur le chantier" };

/** Ressource à affecter (employé, équipe ou équipement du Gantt). */
interface Cible { resourceId: string; nom: string }

export function TableauJourClient({ tableau, feuilles = {} }: { tableau: TableauJour; feuilles?: Record<string, ResumeFeuille> }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [cible, setCible] = useState<Cible | null>(null);
  const t = tableau;

  function affecter(taskId: string) {
    if (!cible) return;
    const c = cible;
    demarrer(async () => {
      const r = await assignResource(taskId, c.resourceId);
      if (r.ok) {
        toast.success(`${c.nom} affecté`);
        setCible(null);
        router.refresh();
      } else toast.error(r.error ?? "Affectation refusée");
    });
  }

  async function retirer(nom: string, a: AffectationVue) {
    if (!(await confirmer({ titre: `Retirer ${nom} de « ${a.tache} » ?`, message: "La barre du Gantt reste en place ; seule l'affectation est retirée.", action: "Retirer", destructif: true }))) return;
    demarrer(async () => {
      const r = await unassignResource(a.assignmentId);
      if (r.ok) { toast.success("Affectation retirée"); router.refresh(); }
      else toast.error(r.error ?? "Retrait refusé");
    });
  }

  async function copier(nom: string, texte: string) {
    try {
      await navigator.clipboard.writeText(texte);
      toast.success(`Horaire de ${nom} copié`);
    } catch {
      await montrerACopier(`Horaire de ${nom}`, texte);
    }
  }

  const boutonAffecter = (r: Cible) => (
    <Button type="button" size="sm" variant="outline" className="min-h-10" disabled={enCours} onClick={() => setCible(r)}>
      Affecter à…
    </Button>
  );

  return (
    <div className="space-y-4">
      {t.conflits.length > 0 && (
        <div role="alert" className="rounded-lg border border-destructive-bord bg-destructive-doux p-3 text-sm text-destructive">
          <p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" />{t.conflits.length} conflit{t.conflits.length > 1 ? "s" : ""} (signal seulement, rien n&apos;est bloqué)</p>
          <ul className="mt-1 list-disc pl-6">
            {t.conflits.map((c, i) => <li key={`${c.genre}-${c.cle}-${i}`}>{c.texte}</li>)}
          </ul>
        </div>
      )}

      {t.chantiers.length === 0 ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">Aucune tâche du Gantt sur un chantier planifié ou en cours ce jour-là. Pour placer quelqu&apos;un, crée d&apos;abord une barre dans le Gantt du projet.</CardContent></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {t.chantiers.map((c) => (
            <Card key={c.projectId}>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  <Link href={`/projets/${c.projectId}`} className="hover:underline">{c.projet}</Link>
                </CardTitle>
                <p className="text-sm text-muted-foreground">Arrivée {c.heure.replace(":", " h ")}{c.adresse ? ` · ${c.adresse}` : ""}{c.responsable ? ` · resp. ${c.responsable}` : ""}</p>
                <p className="text-xs text-muted-foreground">{c.taches.map((x) => x.nom).join(" ; ")}</p>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <section>
                  <h3 className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase text-muted-foreground"><Users className="h-3.5 w-3.5" />Employés</h3>
                  {c.employes.length === 0 && <p className="text-muted-foreground">Personne</p>}
                  <ul className="space-y-1">
                    {c.employes.map((p) => (
                      <li key={p.cle} className={cn("flex flex-wrap items-center gap-2 rounded-md px-2 py-1", p.conflit ? "bg-destructive-doux text-destructive" : "bg-muted/50")}>
                        <span className="font-medium">{p.nom}</span>
                        {p.indispo && <Badge variant="destructive-doux">absent : {p.indispo}</Badge>}
                        {p.affectations.map((a) => (
                          <button key={a.assignmentId} type="button" disabled={enCours} onClick={() => retirer(p.nom, a)} className="inline-flex min-h-8 items-center gap-1 rounded border px-2 text-xs hover:bg-background" aria-label={`Retirer ${p.nom} de ${a.tache}`}>
                            {a.tache}<X className="h-3 w-3" />
                          </button>
                        ))}
                        {p.resourceId && <span className="ml-auto">{boutonAffecter({ resourceId: p.resourceId, nom: p.nom })}</span>}
                      </li>
                    ))}
                  </ul>
                  {c.sousTraitants.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Sous-traitants : {c.sousTraitants.join(", ")}</p>}
                </section>
                <section>
                  <h3 className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase text-muted-foreground"><Wrench className="h-3.5 w-3.5" />Machines et équipement</h3>
                  {c.machines.length === 0 && c.besoins.length === 0 && <p className="text-muted-foreground">Aucune</p>}
                  <ul className="space-y-1">
                    {c.machines.map((m) => (
                      <li key={m.resourceId} className={cn("flex flex-wrap items-center gap-2 rounded-md px-2 py-1", m.conflit ? "bg-destructive-doux text-destructive" : "bg-muted/50")}>
                        <span className="font-medium">{m.nom}</span>
                        {m.affectations.map((a) => (
                          <button key={a.assignmentId} type="button" disabled={enCours} onClick={() => retirer(m.nom, a)} className="inline-flex min-h-8 items-center gap-1 rounded border px-2 text-xs hover:bg-background" aria-label={`Retirer ${m.nom} de ${a.tache}`}>
                            {a.tache}<X className="h-3 w-3" />
                          </button>
                        ))}
                      </li>
                    ))}
                    {c.besoins.map((b, i) => (
                      <li key={`b${i}`} className="rounded-md bg-muted/50 px-2 py-1">{b.description} <span className="text-xs text-muted-foreground">({b.mode === "LOCATION" ? "location" : b.mode === "PETIT_OUTIL" ? "petit outil" : "à nous"}, {STATUT_BESOIN[b.statut] ?? b.statut.toLowerCase()})</span></li>
                    ))}
                  </ul>
                </section>
                <section data-feuille-equipe-resume>
                  <h3 className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase text-muted-foreground"><ClipboardList className="h-3.5 w-3.5" />Feuille d&apos;équipe</h3>
                  <div className="flex flex-wrap items-center gap-2">
                    {feuilles[c.projectId] ? (
                      <>
                        <Badge variant={STATUT_FEUILLE[feuilles[c.projectId].statut]?.variant ?? "muted"}>{STATUT_FEUILLE[feuilles[c.projectId].statut]?.libelle ?? feuilles[c.projectId].statut}</Badge>
                        <span className="text-muted-foreground">{feuilles[c.projectId].heures.toLocaleString("fr-CA")} h · {feuilles[c.projectId].quantites} quantité{feuilles[c.projectId].quantites > 1 ? "s" : ""}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Pas encore remplie</span>
                    )}
                    <Link href={`/m/feuille?d=${t.jour}&p=${c.projectId}`} className="ml-auto inline-flex min-h-10 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted">Feuille d&apos;équipe</Link>
                  </div>
                </section>
                <section>
                  <h3 className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase text-muted-foreground"><Truck className="h-3.5 w-3.5" />Camions</h3>
                  {c.vehicules.length === 0 && <p className="text-muted-foreground">Aucun (un camion suit son conducteur habituel)</p>}
                  <ul className="space-y-1">
                    {c.vehicules.map((v) => (
                      <li key={v.vehicleId} className={cn("rounded-md px-2 py-1", v.conflit ? "bg-destructive-doux text-destructive" : "bg-muted/50")}>
                        <Link href={`/equipe/vehicules/${v.vehicleId}`} className={cn("font-medium hover:underline", v.horsService && "line-through")}>{v.nom}</Link>
                        <span className="text-xs text-muted-foreground"> · avec {v.conducteur}{v.horsService ? " · hors service" : ""}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Disponibles</CardTitle></CardHeader>
        <CardContent className="grid gap-4 text-sm md:grid-cols-3">
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Employés</h3>
            {t.disponibles.employes.length === 0 && <p className="text-muted-foreground">Tout le monde est placé</p>}
            <ul className="space-y-1">
              {t.disponibles.employes.map((e) => (
                <li key={e.resourceId} className="flex items-center gap-2 rounded-md bg-success-doux px-2 py-1"><span className="font-medium">{e.nom}</span><span className="ml-auto">{boutonAffecter(e)}</span></li>
              ))}
            </ul>
            {t.absents.length > 0 && (
              <>
                <h3 className="mb-1 mt-3 text-xs font-semibold uppercase text-muted-foreground">Absents</h3>
                <ul className="space-y-1">{t.absents.map((a) => <li key={a.cle} className="rounded-md bg-muted px-2 py-1 text-muted-foreground line-through decoration-1">{a.nom} <span className="no-underline">({a.titre})</span></li>)}</ul>
              </>
            )}
          </div>
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Machines et équipes</h3>
            {t.disponibles.machines.length === 0 && <p className="text-muted-foreground">Aucune libre</p>}
            <ul className="space-y-1">
              {t.disponibles.machines.map((m) => (
                <li key={m.resourceId} className="flex items-center gap-2 rounded-md bg-success-doux px-2 py-1"><span className="font-medium">{m.nom}</span><span className="text-xs text-muted-foreground">{m.type === "EQUIPE" ? "équipe" : "équipement"}</span><span className="ml-auto">{boutonAffecter(m)}</span></li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Camions</h3>
            {t.disponibles.vehicules.length === 0 && <p className="text-muted-foreground">Aucun libre</p>}
            <ul className="space-y-1">
              {t.disponibles.vehicules.map((v) => (
                <li key={v.vehicleId} className={cn("rounded-md px-2 py-1", v.horsService ? "bg-muted text-muted-foreground" : "bg-success-doux")}>
                  <Link href={`/equipe/vehicules/${v.vehicleId}`} className={cn("font-medium hover:underline", v.horsService && "line-through")}>{v.nom}</Link>
                  <span className="text-xs text-muted-foreground"> · {v.horsService ? "hors service" : v.conducteur ? `conducteur habituel : ${v.conducteur} (libre)` : "sans conducteur habituel"}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">Un camion va là où va son conducteur habituel : pour le changer, ouvre la fiche du camion.</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Horaire par employé (aperçu)</CardTitle>
          <p className="text-sm text-muted-foreground">Rien n&apos;est envoyé d&apos;ici : « Copier » met le texte dans le presse-papiers. L&apos;envoi reste celui du programme du chantier (le soir, dans le canal de chaque chantier).</p>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {t.horaires.length === 0 && <p className="text-sm text-muted-foreground">Personne n&apos;est placé ce jour-là.</p>}
          {t.horaires.map((h) => (
            <div key={h.cle} className="rounded-md border p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="font-medium">{h.nom}</span>
                <Button type="button" size="sm" variant="outline" className="ml-auto min-h-10" onClick={() => copier(h.nom, h.texte)}><Copy className="mr-1 h-4 w-4" />Copier</Button>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-sm text-muted-foreground">{h.texte}</pre>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Heures pointées ce jour-là</CardTitle>
          <p className="text-sm text-muted-foreground">Lecture du pointage (heures seulement). Total : {t.pointage.total.toLocaleString("fr-CA")} h.</p>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {t.pointage.parChantier.length === 0 && <p className="text-muted-foreground">Aucun pointage ce jour-là.</p>}
          {t.pointage.parChantier.map((g) => (
            <div key={g.projectId ?? "aucun"}>
              <p className="font-medium">{g.projet} · {g.heures.toLocaleString("fr-CA")} h</p>
              <ul className="pl-4 text-muted-foreground">
                {g.personnes.map((p) => <li key={p.resourceId}>{p.nom} : {p.heures.toLocaleString("fr-CA")} h{p.enCours ? " + quart en cours" : ""}</li>)}
              </ul>
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={!!cible} onOpenChange={(o) => { if (!o) setCible(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Affecter {cible?.nom} à…</DialogTitle>
            <DialogDescription>Choisis une tâche du jour : l&apos;affectation se fait dans le Gantt (toute la durée de la barre).</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-3 overflow-y-auto">
            {t.chantiers.length === 0 && <p className="text-sm text-muted-foreground">Aucun chantier ce jour-là.</p>}
            {t.chantiers.map((c) => (
              <div key={c.projectId}>
                <p className="mb-1 text-sm font-medium">{c.projet}</p>
                <div className="flex flex-col gap-1">
                  {c.taches.map((x) => (
                    <Button key={x.id} type="button" variant="outline" className="min-h-11 justify-start" disabled={enCours} onClick={() => affecter(x.id)}>{x.nom}</Button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
