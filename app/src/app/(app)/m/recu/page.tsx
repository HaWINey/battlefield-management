import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { can, filtreProjetsVisibles } from "@/lib/securite/permissions";
import { prismaOrg } from "@/lib/organisation/db";
import { programmeDuJour } from "@/lib/projects/programme";
import { aujourdhuiQuebec, debutJourQuebec } from "@/lib/fuseau-quebec";
import { LIMITE_RECUS_PAR_JOUR, depotsVisibles } from "@/lib/scan/terrain";
import { EnvoiRecu, type ChantierChoix } from "./envoi-recu";

export const dynamic = "force-dynamic";
export const metadata = { title: "Envoyer un reçu" };

const heureQc = (iso: string) =>
  new Date(iso).toLocaleString("fr-CA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" });

const COULEUR_ETAT = { "Reçu": "border-info-bord bg-info-doux text-info", "Traité": "border-success-bord bg-success-doux text-success", "Refusé": "border-destructive-bord bg-destructive-doux text-destructive" } as const;

/**
 * Reçus du terrain (téléphone d'abord) : photo du reçu + chantier + note → file du bureau. L'employé ne voit que SES
 * dépôts (date, chantier, état), jamais un montant, un fournisseur lu ni la comptabilité.
 */
export default async function PageRecu() {
  const user = await requireUser();
  if (!can(user, "lire", "projets")) notFound();
  const { db } = await prismaOrg();
  const jour = aujourdhuiQuebec();

  const [programme, projets, lignes, aujourdhui] = await Promise.all([
    programmeDuJour(jour).catch(() => []),
    db.project.findMany({
      where: { status: { in: ["PLANIFIE", "EN_COURS"] }, archivedAt: null, ...filtreProjetsVisibles(user) },
      select: { id: true, name: true, address: true, city: true },
      orderBy: { name: "asc" },
      take: 300,
    }),
    db.recuScan.findMany({
      where: { soumisParId: user.id, origine: "TERRAIN" },
      select: { id: true, creeLe: true, statut: true, soumisParId: true, projetIndiqueId: true, noteTerrain: true, nomFichier: true },
      orderBy: { creeLe: "desc" },
      take: 30,
    }),
    db.recuScan.count({ where: { soumisParId: user.id, origine: "TERRAIN", creeLe: { gte: debutJourQuebec(jour) } } }),
  ]);

  // Chantiers du jour (programme de la personne) d'abord, présélectionné s'il n'y en a qu'un ; puis les chantiers actifs.
  const visibles = new Set(projets.map((p) => p.id));
  const duJour = (programme.find((d) => d.type === "EMPLOYE" && d.userId === user.id)?.chantiers ?? []).filter((c) => visibles.has(c.projectId));
  const idsDuJour = new Set(duJour.map((c) => c.projectId));
  const chantiers: ChantierChoix[] = [
    ...duJour.map((c) => ({ id: c.projectId, nom: c.projet, detail: `Aujourd'hui${c.adresse ? ` · ${c.adresse}` : ""}` })),
    ...projets.filter((p) => !idsDuJour.has(p.id)).map((p) => ({ id: p.id, nom: p.name, detail: [p.address, p.city].filter(Boolean).join(", ") || undefined })),
  ];

  const ids = [...new Set(lignes.map((l) => l.projetIndiqueId).filter((x): x is string => !!x))];
  const noms = new Map((ids.length ? await db.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((p) => [p.id, p.name]));
  const depots = depotsVisibles(lignes, user.id, noms);

  return (
    <div className="mx-auto w-full max-w-xl space-y-6 pb-24">
      <div>
        <h1 className="text-xl font-semibold">Envoyer un reçu</h1>
        <p className="text-sm text-muted-foreground">Une photo par reçu, bien à plat et lisible. Le bureau s&apos;occupe du reste.</p>
      </div>
      <EnvoiRecu chantiers={chantiers} chantierDuJour={duJour.length === 1 ? duJour[0].projectId : null} restants={Math.max(0, LIMITE_RECUS_PAR_JOUR - aujourdhui)} />
      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Mes reçus envoyés</h2>
        {depots.length === 0 ? (
          <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Aucun reçu envoyé pour l&apos;instant.</p>
        ) : (
          <ul className="space-y-2" data-mes-recus>
            {depots.map((d) => (
              <li key={d.id} className="flex items-start justify-between gap-3 rounded-lg border bg-card p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{heureQc(d.creeLe)}</p>
                  <p className="truncate text-muted-foreground">{d.chantier ?? "Sans chantier"}</p>
                  {d.note && <p className="mt-1 whitespace-pre-wrap break-words">{d.note}</p>}
                </div>
                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${COULEUR_ETAT[d.etat]}`}>{d.etat}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
