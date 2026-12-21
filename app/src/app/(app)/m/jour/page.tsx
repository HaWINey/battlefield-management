import Link from "next/link";
import { Box, ClipboardList, MapPin, MessageSquare } from "lucide-react";
import { projetsAvecConception } from "@/lib/configurateur-3d/serveur/conception-projet";
import { requireUser } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { programmeDuJour } from "@/lib/projects/programme";
import { jourQuebec, plusJours } from "@/lib/projects/calendrier";
import { BoutonEnRoute } from "@/components/en-route";
import { evenementsAgendaVisibles } from "@/lib/agenda/serveur";
import { typeAgenda } from "@/lib/agenda/types";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { JourneeHorsLigne } from "./hors-ligne";

const heureQc = (d: Date) => d.toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" }).replace(":", " h ");
const debutJour = (j: string) => { const [a, m, d] = j.split("-").map(Number); return instantQuebec(a, m, d, 0, 0); };

export const dynamic = "force-dynamic";
export const metadata = { title: "Ma journée" };

const dateLongue = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/**
 * « Ma journée » (téléphone d'abord) : les chantiers et les tâches de la personne connectée, aujourd'hui et demain, avec
 * l'adresse (ouvre la carte), l'heure d'arrivée, l'équipement et le chat du chantier. Lecture seule, aucun prix.
 */
export default async function MaJournee({ searchParams }: { searchParams?: { d?: string } }) {
  const user = await requireUser();
  const { db } = await prismaOrg();
  const aujourdhui = jourQuebec(new Date());
  const premier = searchParams?.d && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.d) ? searchParams.d : aujourdhui;
  const jours = [premier, plusJours(premier, 1)];
  const programmes = await Promise.all(jours.map((j) => programmeDuJour(j)));
  const miens = programmes.map((p) => p.find((d) => d.type === "EMPLOYE" && d.userId === user.id) ?? null);
  const ids = [...new Set(miens.flatMap((m) => m?.chantiers.map((c) => c.projectId) ?? []))];
  const avec3d = await projetsAvecConception(ids).catch(() => new Set<string>());
  // Plan 27 : mes événements d'agenda (congé, réunion, indisponibilité…) et ceux de toute l'équipe, ces jours-là.
  const agenda = (await evenementsAgendaVisibles(user, debutJour(jours[0]), debutJour(plusJours(jours[1], 1))).catch(() => []))
    .filter((e) => e.participantIds.length === 0 || e.participantIds.includes(user.id));
  const agendaDu = (j: string) => agenda.filter((e) => e.debut < debutJour(plusJours(j, 1)) && e.fin > debutJour(j));
  const canaux = new Map((ids.length ? await db.project.findMany({ where: { id: { in: ids } }, select: { id: true, chatCanalId: true } }) : []).map((p) => [p.id, p.chatCanalId]));
  return (
    <div className="mx-auto w-full max-w-xl space-y-6 pb-24">
      <h1 className="text-xl font-semibold">Ma journée</h1>
      {/* L5-07 : copie hors ligne de cette page, préchargement de /m/urgence, mention « données de … » */}
      <JourneeHorsLigne genereLe={new Date().toISOString()} utilisateur={user.id} />
      {jours.map((j, i) => (
        <section key={j}>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{j === aujourdhui ? "Aujourd'hui" : j === plusJours(aujourdhui, 1) ? "Demain" : ""} {dateLongue(j)}</h2>
          {agendaDu(j).length > 0 && (
            <ul className="mb-3 space-y-2" data-agenda-equipe>
              {agendaDu(j).map((e) => (
                <li key={e.rawId} className="rounded-lg border bg-card p-3 text-sm" style={{ borderLeft: `4px solid ${e.couleur || typeAgenda(e.type).couleur}` }}>
                  <p className="font-medium">{e.titre}</p>
                  <p className="text-muted-foreground">
                    {e.journeeEntiere ? "Toute la journée" : `${heureQc(e.debut)} à ${heureQc(e.fin)}`} · {typeAgenda(e.type).label}{e.participantIds.length === 0 ? " · toute l'équipe" : ""}
                  </p>
                  {e.adresse && <p className="text-muted-foreground">{e.adresse}</p>}
                  {e.notes && <p className="mt-1 whitespace-pre-wrap">{e.notes}</p>}
                </li>
              ))}
            </ul>
          )}
          {!miens[i] ? (
            agendaDu(j).length ? null : <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Rien à ton nom ce jour-là.</p>
          ) : (
            <ul className="space-y-3">
              {miens[i]!.chantiers.map((c) => (
                <li key={c.projectId} className="rounded-lg border bg-card p-4">
                  <p className="text-lg font-semibold leading-tight">{c.projet}</p>
                  <p className="mt-0.5 text-sm">Arrivée {c.heure.replace(":", " h ")}</p>
                  {c.adresse && (
                    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.adresse)}`} target="_blank" rel="noreferrer" className="mt-2 flex min-h-12 items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted">
                      <MapPin className="h-4 w-4 shrink-0" /> {c.adresse}
                    </a>
                  )}
                  {c.taches.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">{c.taches.map((t) => <li key={t}>{t}</li>)}</ul>}
                  {c.equipement.length > 0 && <p className="mt-2 text-sm text-muted-foreground">Équipement : {c.equipement.join(", ")}</p>}
                  {c.aSurveiller && c.aSurveiller.length > 0 && (
                    <ul className="mt-3 space-y-1 rounded-md border border-warning-bord bg-warning-doux p-2 text-sm text-warning" data-a-surveiller>
                      {c.aSurveiller.map((a) => <li key={a}>⚠ {a}</li>)}
                    </ul>
                  )}
                  {c.responsable && <p className="mt-1 text-sm text-muted-foreground">Questions : {c.responsable}</p>}
                  <BoutonEnRoute cible={{ projectId: c.projectId }} gros className="mt-3" />
                  {canaux.get(c.projectId) && (
                    <Link href={`/chat?c=${canaux.get(c.projectId)}`} className="mt-3 flex min-h-12 items-center justify-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground">
                      <MessageSquare className="h-4 w-4" /> Chat du chantier
                    </Link>
                  )}
                  {avec3d.has(c.projectId) && (
                    <Link href={`/m/conception/${c.projectId}`} className="mt-2 flex min-h-12 items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted" data-bouton-conception>
                      <Box className="h-4 w-4" /> Conception 3D
                    </Link>
                  )}
                  {j === aujourdhui && (
                    <Link href={`/m/rapport/${c.projectId}`} className="mt-2 flex min-h-12 items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted">
                      <ClipboardList className="h-4 w-4" /> Rapport de fin de journée · Imprévu · Retouches
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
