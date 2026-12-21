import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { PageHeader } from "@/components/page-header";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormulaireConsole } from "@/components/console/formulaire";
import { formatDateTime } from "@/lib/utils";
import { creerAnnonceConsole, retirerAnnonceConsole } from "../actions";

export const dynamic = "force-dynamic";

/** Annonces de la plateforme (module 13 §3.6) : bandeau dans l'app, toutes les entreprises ou une seule. */
export default async function ConsoleAnnonces() {
  await exigerConsole();
  const [annonces, orgs] = await Promise.all([
    prisma.annonce.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.organization.findMany({ orderBy: { nom: "asc" }, select: { id: true, nom: true } }),
  ]);
  const nom = new Map(orgs.map((o) => [o.id, o.nom]));
  const maintenant = new Date();
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Console de la plateforme" title="Annonces" description="Bandeau affiché en haut de l'app (l'utilisateur peut le fermer sur son appareil)." />
      <section className="max-w-2xl space-y-2">
        <h2 className="text-base font-medium">Nouvelle annonce</h2>
        <FormulaireConsole action={creerAnnonceConsole} bouton="Publier" succes="Annonce publiée" vider>
          <div className="space-y-1">
            <Label htmlFor="message">Message</Label>
            <Textarea id="message" name="message" required minLength={3} maxLength={500} rows={3} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="orgCibleId">Pour</Label>
              <select id="orgCibleId" name="orgCibleId" className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                <option value="">Toutes les entreprises</option>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.nom}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="niveau">Niveau</Label>
              <select id="niveau" name="niveau" className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                <option value="INFO">Information</option>
                <option value="ATTENTION">Attention</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="finLe">Jusqu&apos;au (facultatif)</Label>
              <Input id="finLe" name="finLe" type="date" />
            </div>
          </div>
        </FormulaireConsole>
      </section>
      <ul className="divide-y rounded-md border text-sm">
        {annonces.length === 0 && <li className="px-4 py-3 text-muted-foreground">Aucune annonce.</li>}
        {annonces.map((a) => {
          const visible = a.active && a.debutLe <= maintenant && (!a.finLe || a.finLe > maintenant);
          return (
            <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
              <div className="space-y-1">
                <p className="whitespace-pre-line">{a.message}</p>
                <p className="text-xs text-muted-foreground">
                  {a.niveau} · {a.orgCibleId ? nom.get(a.orgCibleId) ?? a.orgCibleId : "toutes les entreprises"} · {formatDateTime(a.createdAt)}
                  {a.finLe ? ` → ${formatDateTime(a.finLe)}` : ""} · {visible ? "affichée" : a.active ? "hors période" : "retirée"}
                </p>
              </div>
              {a.active && <FormulaireConsole action={retirerAnnonceConsole.bind(null, a.id)} bouton="Retirer" variante="outline" succes="Annonce retirée" />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
