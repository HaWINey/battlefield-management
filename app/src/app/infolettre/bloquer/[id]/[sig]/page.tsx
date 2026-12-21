import { notFound } from "next/navigation";
import { prismaOrg } from "@/lib/organisation/db";
import { verifier, lienApercu } from "@/lib/infolettre/liens";
import { dateLongue } from "@/lib/infolettre/temps";
import { bloquerInfolettre, debloquerInfolettre } from "../../../actions";
import { CadreInfolettre } from "../../../cadre";
import { BoutonAction } from "../../../bouton-action";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { getIdentite } from "@/lib/organisation/parametres";
import { pageIndisponible } from "@/components/organisation/page-indisponible";

export const dynamic = "force-dynamic";

/** Page de l'admin : bloquer (ou débloquer) le prochain envoi. Afficher la page ne change rien. */
async function BloquerPageOrg({ params }: { params: { id: string; sig: string } }) {
  if (!verifier(`bloquer:${params.id}`, params.sig)) notFound();
  const inf = await (await prismaOrg()).db.infolettre.findUnique({ where: { id: params.id } });
  if (!inf) notFound();
  const { id, sig } = params;
  const bloquer = bloquerInfolettre.bind(null, id, sig);
  const debloquer = debloquerInfolettre.bind(null, id, sig);
  const editions = [
    ["clients", "Clients"],
    ["referencement", "Partenaires · référencement"],
    ["soustraitants", "Partenaires · sous-traitants"],
  ] as const;

  return (
    <CadreInfolettre identite={await getIdentite(inf.organizationId)}>
      <section className="space-y-4 rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">Infolettre nº {inf.numero}</h1>
        <p className="text-sm text-muted-foreground">
          {inf.statut === "ENVOYEE"
            ? `Envoyée le ${dateLongue(inf.envoyeeAt ?? inf.envoiAt)}.`
            : inf.statut === "BLOQUEE"
              ? `Bloquée (${inf.raisonBlocage ?? "?"}) : elle ne partira pas.`
              : `Envoi automatique le ${dateLongue(inf.envoiAt)} à 9 h.`}
        </p>
        {inf.problemes.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
            {inf.problemes.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        {(inf.contenu as { projet?: unknown }).projet ? (
          <p className="text-sm">
            Voir :{" "}
            {editions.map(([e, nom], i) => (
              <span key={e}>
                {i > 0 && " · "}
                <a className="font-medium text-primary underline" href={lienApercu(inf.id, e)} target="_blank" rel="noreferrer">
                  {nom}
                </a>
              </span>
            ))}
          </p>
        ) : null}
        {inf.statut === "PRETE" && <BoutonAction action={bloquer} libelle="Bloquer l'envoi" fait="C'est bloqué : ce numéro ne partira pas." variante="destructive" />}
        {inf.statut === "BLOQUEE" && inf.problemes.length === 0 && inf.envoiAt.getTime() > Date.now() && (
          <BoutonAction action={debloquer} libelle="Débloquer (elle repartira à l'heure prévue)" fait="Débloquée : elle partira à l'heure prévue." variante="outline" />
        )}
      </section>
    </CadreInfolettre>
  );
}

export default async function BloquerPage(a0: Parameters<typeof BloquerPageOrg>[0]) {
  return dansOrgDeLigne("Infolettre", "id", a0.params.id, () => BloquerPageOrg(a0), pageIndisponible);
}
