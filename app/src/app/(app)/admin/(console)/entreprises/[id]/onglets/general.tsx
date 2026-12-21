import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormulaireConsole } from "@/components/console/formulaire";
import { modifierGeneralConsole } from "../../../actions";
import { LIBELLE_STATUT } from "../../statuts";
import type { PropsOnglet } from "./index";
import { etatsIntegrations } from "@/lib/integrations/coffre";
import { SERVICES } from "@/lib/integrations/champs";
import { liaisonsDe } from "@/lib/integrations/liaisons-pub-db";
import { DESCRIPTION_TYPE, estVivante, LIBELLE_ETAT } from "@/lib/integrations/liaisons-pub";
import { BlocPostizConsole } from "./postiz";

/** Onglet Général : identité (lecture), statut, fin de l'essai, notes internes (plateforme seulement). */
export async function OngletGeneral({ organizationId }: PropsOnglet) {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { id: true, nom: true, statut: true, finEssaiLe: true, notesInternes: true, estOperateur: true, createdAt: true },
  });
  const bloquee = org.statut === "SUSPENDUE" || org.statut === "FERMEE";
  // Paramètres = table d'organisation : lus DANS l'organisation visée (RLS), jamais par une relation imbriquée.
  const s = await prismaPourOrg(prisma, organizationId).organizationSettings.findUnique({
    where: { organizationId },
    select: { raisonSociale: true, neq: true, licenceRbq: true, courriel: true, telephone: true },
  });
  // Intégrations (lot I0) : état seulement (rien n'est déchiffré, jamais un secret). Opératrice : configuration du serveur.
  const integrations = org.estOperateur ? [] : await etatsIntegrations(organizationId, SERVICES.map((x) => x.nom), { apercu: false });
  // Meta / Google Ads (accès partenaire) : état des liaisons vivantes (détail et décisions : /admin/liaisons-pub).
  const liaisons = org.estOperateur ? [] : (await liaisonsDe(organizationId)).filter((l) => estVivante(l.etat));
  const etatPub = (nom: string) => {
    const l = liaisons.filter((x) => DESCRIPTION_TYPE[x.type].plateforme === nom);
    return l.length ? l.map((x) => `${DESCRIPTION_TYPE[x.type].libelle} : ${LIBELLE_ETAT[x.etat].toLowerCase()}`).join(" · ") : "non";
  };
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-2 text-sm">
        <h2 className="text-base font-medium">Identité</h2>
        <dl className="grid grid-cols-[10rem_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted-foreground">Nom</dt><dd>{org.nom}</dd>
          <dt className="text-muted-foreground">Raison sociale</dt><dd>{s?.raisonSociale ?? "—"}</dd>
          <dt className="text-muted-foreground">NEQ</dt><dd>{s?.neq ?? "—"}</dd>
          <dt className="text-muted-foreground">Licence RBQ</dt><dd>{s?.licenceRbq ?? "—"}</dd>
          <dt className="text-muted-foreground">Contact</dt><dd>{[s?.courriel, s?.telephone].filter(Boolean).join(" · ") || "—"}</dd>
          <dt className="text-muted-foreground">Créée le</dt><dd>{org.createdAt.toISOString().slice(0, 10)}</dd>
        </dl>
        <h2 className="pt-4 text-base font-medium">Intégrations</h2>
        {org.estOperateur ? (
          <p className="text-muted-foreground">Configuration du serveur (.env).</p>
        ) : (
          <dl className="grid grid-cols-[10rem_1fr] gap-x-3 gap-y-1" data-integrations-console>
            {SERVICES.map((x, i) => (
              <div key={x.nom} className="contents">
                <dt className="text-muted-foreground">{x.titre}</dt>
                <dd>
                  {x.nom === "meta" || x.nom === "google_ads"
                    ? etatPub(x.nom)
                    : integrations[i]?.configuree ? `configurée${integrations[i].majLe ? ` le ${integrations[i].majLe!.slice(0, 10)}` : ""}` : "non"}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <BlocPostizConsole organizationId={org.id} />
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-medium">Statut et notes internes</h2>
        <FormulaireConsole action={modifierGeneralConsole.bind(null, org.id)} bouton="Enregistrer">
          <div className="space-y-1">
            <Label htmlFor="statut">Statut</Label>
            <select id="statut" name="statut" defaultValue={org.statut} disabled={org.estOperateur || bloquee} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
              {Object.entries(LIBELLE_STATUT)
                .filter(([k]) => bloquee ? k === org.statut : k === "ESSAI" || k === "ACTIVE")
                .map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            {(org.estOperateur || bloquee) && <input type="hidden" name="statut" value={org.statut} />}
            <p className="text-xs text-muted-foreground">Essai ou active. Suspendre, fermer ou réactiver : onglet « Cycle de vie ».</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="finEssaiLe">Fin de l&apos;essai</Label>
            <Input id="finEssaiLe" name="finEssaiLe" type="date" defaultValue={org.finEssaiLe ? org.finEssaiLe.toISOString().slice(0, 10) : ""} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="notesInternes">Notes internes (jamais visibles par l&apos;entreprise)</Label>
            <Textarea id="notesInternes" name="notesInternes" rows={5} defaultValue={org.notesInternes ?? ""} />
          </div>
        </FormulaireConsole>
      </section>
    </div>
  );
}
