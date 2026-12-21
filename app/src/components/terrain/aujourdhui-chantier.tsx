/**
 * Lot 6 — « Aujourd'hui sur le chantier » (fiche du projet, composant SERVEUR, lecture seule) : qui est pointé en ce
 * moment, tâches du jour (Gantt), dernier rapport de journée (texte + 3 dernières photos), déficiences ouvertes, avenants
 * en attente. Aucun montant.
 */
import Link from "next/link";
import { AlertTriangle, Clock, ClipboardList, HardHat, Wrench } from "lucide-react";
import { requireUser } from "@/lib/session";
import { can } from "@/lib/securite/permissions";
import { projetVisible } from "@/lib/securite/acces-projet";
import { aujourdhuiSurLeChantier } from "@/lib/projects/terrain";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const heure = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit" }).format(d).replace(":", " h ");
const dateCourte = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

function Bloc({ icone, titre, children }: { icone: React.ReactNode; titre: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{icone} {titre}</p>
      {children}
    </div>
  );
}

export async function AujourdhuiChantier({ projectId }: { projectId: string }) {
  const user = await requireUser();
  if (!can(user, "lire", "projets") || !(await projetVisible(user, projectId))) return null;
  const a = await aujourdhuiSurLeChantier(projectId);
  const vide = <p className="text-sm text-muted-foreground">—</p>;
  const r = a.dernierRapport;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between gap-2 text-base">
          <span>Aujourd&apos;hui sur le chantier</span>
          <Link href={`/m/rapport/${projectId}`} className="text-xs font-normal text-primary hover:underline">Rapport de fin de journée</Link>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Bloc icone={<Clock className="h-3.5 w-3.5" />} titre="Pointés en ce moment">
          {a.pointes.length ? <ul className="text-sm">{a.pointes.map((p) => <li key={p.id}>{p.nom} <span className="text-muted-foreground">depuis {heure(p.depuis)}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">Personne n&apos;est pointé.</p>}
        </Bloc>
        <Bloc icone={<HardHat className="h-3.5 w-3.5" />} titre="Tâches du jour">
          {a.taches.length ? (
            <ul className="text-sm">{a.taches.map((t) => <li key={t.id} className={t.terminee ? "text-muted-foreground line-through" : ""}>{t.nom}{t.qui ? <span className="text-muted-foreground"> — {t.qui}</span> : null}{!t.terminee && t.progression > 0 ? <span className="text-muted-foreground"> ({t.progression} %)</span> : null}</li>)}</ul>
          ) : <p className="text-sm text-muted-foreground">Aucune tâche prévue aujourd&apos;hui.</p>}
        </Bloc>
        <div className="sm:col-span-2">
          <Bloc icone={<ClipboardList className="h-3.5 w-3.5" />} titre={r ? `Dernier rapport — ${r.jour === a.jour ? "aujourd'hui" : dateCourte(r.jour)}${r.auteur ? `, ${r.auteur}` : ""}` : "Dernier rapport"}>
            {r ? (
              <div className="space-y-2">
                <p className="whitespace-pre-line text-sm">{r.fait || "—"}</p>
                {r.bloque && <p className="flex items-start gap-1 text-sm text-warning"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Bloqué : {r.bloque}</p>}
                {r.photos.length > 0 && (
                  <div className="flex gap-2">
                    {r.photos.map((p) => (
                      <a key={p.id} href={`/api/files/${p.id}`} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/api/files/${p.id}?w=240`} alt={p.nom} className="h-20 w-20 rounded object-cover" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ) : <p className="text-sm text-muted-foreground">Aucun rapport pour l&apos;instant.</p>}
          </Bloc>
        </div>
        <Bloc icone={<Wrench className="h-3.5 w-3.5" />} titre={`Déficiences ouvertes (${a.deficiences.length})`}>
          {a.deficiences.length ? <ul className="list-disc pl-4 text-sm">{a.deficiences.slice(0, 6).map((d) => <li key={d.id}>{d.description}{d.assigne ? <span className="text-muted-foreground"> — {d.assigne}</span> : null}</li>)}</ul> : vide}
          {a.deficiences.length > 6 && <p className="text-xs text-muted-foreground">+ {a.deficiences.length - 6} autres</p>}
        </Bloc>
        <Bloc icone={<AlertTriangle className="h-3.5 w-3.5" />} titre={`Avenants en attente (${a.avenants.length})`}>
          {a.avenants.length ? <ul className="text-sm">{a.avenants.map((x) => <li key={x.id}><span className="font-mono text-xs">{x.numero}</span> {x.description.slice(0, 80)}{x.description.length > 80 ? "…" : ""} <span className="text-muted-foreground">({x.statut === "ENVOYE" ? "envoyé, en attente du client" : "à chiffrer"})</span></li>)}</ul> : vide}
        </Bloc>
      </CardContent>
    </Card>
  );
}
