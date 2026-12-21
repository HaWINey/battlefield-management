import Link from "next/link";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { COOKIE_CONFORMITE, sessionConformite } from "@/lib/console/conformite";
import { PageHeader } from "@/components/page-header";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormulaireConsole } from "@/components/console/formulaire";
import { formatDateTime } from "@/lib/utils";
import { fermerConformiteConsole, ouvrirConformiteConsole } from "../actions";

export const dynamic = "force-dynamic";

/**
 * Mode Conformité (module 13 R5) : lecture seule des données d'une entreprise, pour vérifier le respect de la loi et des
 * conditions. Code 2FA redemandé, 30 min, chaque consultation journalisée (immuable).
 */
export default async function ConsoleConformite() {
  const admin = await exigerConsole();
  const session = await sessionConformite(admin.id, cookies().get(COOKIE_CONFORMITE)?.value);
  if (!session) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Console de la plateforme" title="Mode Conformité" description="Accès en lecture seule aux données d'une entreprise : chaque consultation est journalisée, sans exception." />
        <FormulaireConsole action={ouvrirConformiteConsole} bouton="Ouvrir le mode Conformité (30 min)" succes="Mode Conformité ouvert" className="max-w-md space-y-3">
          <div className="space-y-1">
            <Label htmlFor="motif">Motif (obligatoire)</Label>
            <Input id="motif" name="motif" required minLength={5} placeholder="Ex. : signalement reçu le …, vérification des conditions" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="code">Code de vérification (2FA)</Label>
            <Input id="code" name="code" required autoComplete="one-time-code" inputMode="numeric" />
          </div>
        </FormulaireConsole>
      </div>
    );
  }
  const orgs = await prisma.organization.findMany({ orderBy: { nom: "asc" }, select: { id: true, nom: true, estOperateur: true } });
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Console de la plateforme" title="Mode Conformité" description={`Ouvert jusqu'à ${formatDateTime(session.expireLe)} · motif : ${session.motif}`}>
        <FormulaireConsole action={fermerConformiteConsole} bouton="Fermer" variante="outline" succes="Mode Conformité fermé" />
      </PageHeader>
      <form action="/admin/conformite/recherche" className="flex max-w-xl gap-2">
        <Input name="q" required minLength={3} placeholder="Mot-clé dans les documents et messages de toutes les entreprises" />
        <button type="submit" className="rounded-md border px-3 text-sm">Rechercher</button>
      </form>
      <ul className="divide-y rounded-md border text-sm">
        {orgs.map((o) => (
          <li key={o.id} className="px-4 py-2">
            <Link href={`/admin/conformite/${o.id}`} className="hover:underline">{o.nom}</Link>
            {o.estOperateur && <span className="ml-2 text-xs text-muted-foreground">(opératrice)</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
