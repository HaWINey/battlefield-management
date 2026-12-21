import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { FormulaireConsole } from "@/components/console/formulaire";
import { listerCanauxPlateforme } from "@/lib/organisation/canaux-console";
import { LIBELLE_CANAL, TYPES_CANAL, valeursOperatrice } from "@/lib/organisation/canaux-valeurs";
import { attribuerCanalConsole, basculerCanalConsole, retirerCanalConsole } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Canaux entrants" };

type ActionFormulaire = (fd: FormData) => Promise<{ ok: boolean; error?: string }>;
const f = (a: unknown) => a as ActionFormulaire;
const SELECT = "h-9 rounded-md border bg-background px-2 text-sm";

/**
 * Console → Canaux entrants (lot 11) : quel numéro de textos, site, compte ChatbotX, page Facebook ou boîte appartient
 * à quelle compagnie. Un message reçu sur un canal absent de cette liste est REJETÉ (rien créé). Exception (semis) :
 * tant que l'opératrice n'a aucune ligne d'un type, ses canaux du serveur (.env) lui restent attribués.
 */
export default async function ConsoleCanauxEntrants() {
  await exigerConsole();
  const [canaux, orgs] = await Promise.all([
    listerCanauxPlateforme(),
    prisma.organization.findMany({ orderBy: { nom: "asc" }, select: { id: true, nom: true, estOperateur: true } }),
  ]);
  const operatrice = orgs.find((o) => o.estOperateur);
  const semis = TYPES_CANAL.filter((t) => !canaux.some((c) => c.type === t && c.organizationId === operatrice?.id) && valeursOperatrice(t).length > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Console de la plateforme"
        title="Canaux entrants"
        description="Numéros de textos, sites, comptes ChatbotX, pages Facebook et boîtes : chacun appartient à UNE compagnie. Un message reçu sur un canal inconnu est rejeté."
      />

      {semis.length > 0 && (
        <section className="rounded-lg border p-4 text-sm">
          <p className="font-medium">Canaux du serveur attribués d&apos;office à {operatrice?.nom ?? "l'opératrice"}</p>
          <p className="mt-1 text-muted-foreground">
            Tant qu&apos;aucune ligne de ce type n&apos;est posée pour elle ici, ces valeurs (configuration du serveur) lui restent attribuées :
          </p>
          <ul className="mt-2 space-y-1">
            {semis.map((t) => (
              <li key={t}>
                {LIBELLE_CANAL[t]} : <span className="font-mono">{valeursOperatrice(t).join(", ")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="text-base font-medium">Attribuer un canal</h2>
        <FormulaireConsole action={f(attribuerCanalConsole)} bouton="Attribuer" succes="Canal attribué" className="flex flex-wrap items-end gap-2" vider>
          <select name="organizationId" required className={SELECT} aria-label="Compagnie">
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nom}
              </option>
            ))}
          </select>
          <select name="type" required className={SELECT} aria-label="Type de canal">
            {TYPES_CANAL.map((t) => (
              <option key={t} value={t}>
                {LIBELLE_CANAL[t]}
              </option>
            ))}
          </select>
          <Input name="valeur" required placeholder="418 555-0199, site.ca, id de page ou de compte, courriel" className="h-9 w-80" />
        </FormulaireConsole>
        <p className="text-sm text-muted-foreground">
          Vérifiez que le canal appartient bien à la compagnie. Textos : le numéro doit aussi pointer son webhook vers le CRM. Site : l&apos;hôte qui poste
          le formulaire (Origin). ChatbotX : l&apos;espace de travail, ajouté à l&apos;URL du serveur d&apos;outils (<span className="font-mono">?compte=</span>).
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-medium">Canaux attribués</h2>
        {canaux.length === 0 && <p className="text-sm text-muted-foreground">Aucun canal attribué pour l&apos;instant.</p>}
        {canaux.map((c) => (
          <article key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm" data-canal={c.id}>
            <p>
              <strong>{c.organisationNom}</strong> — {LIBELLE_CANAL[c.type]} <span className="font-mono">{c.valeur}</span>{" "}
              <Badge variant={c.actif ? "success" : "secondary"}>{c.actif ? "actif" : "inactif"}</Badge>
            </p>
            <div className="flex gap-2">
              <FormulaireConsole action={f(basculerCanalConsole.bind(null, c.id, !c.actif))} bouton={c.actif ? "Désactiver" : "Activer"} succes="Fait" variante="outline" />
              <FormulaireConsole
                action={f(retirerCanalConsole.bind(null, c.id))}
                bouton="Retirer"
                succes="Retiré"
                variante="destructive"
                confirmer="Retirer ce canal ? Ses messages seront rejetés tant qu'il n'est pas réattribué."
              />
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
