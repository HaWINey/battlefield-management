import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { modelePour, verifierSignatureEnvoi } from "@/lib/partenaires/entente";
import { CadrePartenaire } from "../../../../cadre";
import { BoutonEnvoyer } from "./bouton-envoyer";
import { getIdentite } from "@/lib/organisation/parametres";
import { identiteDeLigne, pageDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";

export const dynamic = "force-dynamic";
// Audit M3 : titre au nom de l'organisation de la LIGNE (lien vérifié) ; inconnue → titre neutre (ni 500 ni Exemple).
export async function generateMetadata({ params }: { params: { rid: string; sig: string } }): Promise<Metadata> {
  const identite = await identiteDeLigne("Referrer", "id", params.rid, verifierSignatureEnvoi(params.rid, params.sig));
  return { title: identite ? `Envoyer l'entente — ${identite.nom}` : "Envoyer l'entente", robots: { index: false, follow: false } };
}

const dateLongue = (d: Date) =>
  new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "long", timeStyle: "short" }).format(d);

/**
 * Page ouverte par l'admin depuis un texto (« ✅ Envoyer l'entente : <lien> »), sur téléphone.
 * Afficher la page n'envoie RIEN (les aperçus de liens font des GET) : seul le bouton envoie.
 */
async function EnvoyerEntentePageOrg({ params }: { params: { rid: string; sig: string } }) {
  if (!verifierSignatureEnvoi(params.rid, params.sig)) notFound();
  const identite = await getIdentite();
  const r = await (await prismaOrg()).db.referrer.findUnique({
    where: { id: params.rid },
    select: { nom: true, agence: true, type: true, email: true, emailOptOut: true },
  });
  if (!r) notFound();
  const [signee, envoyee] = await Promise.all([
    (await prismaOrg()).db.ententePartenaire.findFirst({ where: { referrerId: params.rid, statut: "SIGNEE" }, orderBy: { signeeAt: "desc" }, select: { signeeAt: true } }),
    (await prismaOrg()).db.ententePartenaire.findFirst({ where: { referrerId: params.rid, statut: "ENVOYEE" }, orderBy: { envoyeeAt: "desc" }, select: { envoyeeAt: true } }),
  ]);

  // Empêchements connus d'avance (envoyerEntente les revérifie de toute façon).
  const blocage = !r.email
    ? "Ce partenaire n'a pas de courriel : envoie l'entente à la main."
    : r.emailOptOut
      ? "Ce partenaire est désabonné des courriels."
      : !modelePour(r.type)
        ? `Aucun modèle d'entente pour le métier « ${r.type} ».`
        : null;

  return (
    <CadrePartenaire identite={identite}>
      <section className="space-y-5 rounded-xl border bg-card p-5 shadow-sm">
        <h1 className="text-xl font-bold tracking-tight">Envoyer l&apos;entente de référencement</h1>

        <dl className="space-y-2 text-base">
          <Ligne terme="Partenaire" valeur={r.nom} />
          {r.agence && <Ligne terme="Agence" valeur={r.agence} />}
          <Ligne terme="Métier" valeur={r.type} />
          <Ligne terme="Courriel" valeur={r.email ?? "—"} />
        </dl>

        {signee ? (
          <div className="flex items-start gap-3 rounded-xl bg-emerald-50 p-4 text-base text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" />
            <p>
              <strong>Entente déjà signée</strong>
              {signee.signeeAt ? ` le ${dateLongue(signee.signeeAt)}` : ""}. Rien à faire.
            </p>
          </div>
        ) : blocage ? (
          <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-sm font-medium text-destructive">
            {blocage}
          </p>
        ) : (
          <>
            {envoyee && (
              <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
                Déjà envoyée le {dateLongue(envoyee.envoyeeAt)}, pas encore signée. La renvoyer? (même lien, nouveau
                courriel)
              </p>
            )}
            <BoutonEnvoyer rid={params.rid} sig={params.sig} />
          </>
        )}
      </section>
    </CadrePartenaire>
  );
}

function Ligne({ terme, valeur }: { terme: string; valeur: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{terme}</dt>
      <dd className="break-words font-medium">{valeur}</dd>
    </div>
  );
}

export default async function EnvoyerEntentePage(a0: Parameters<typeof EnvoyerEntentePageOrg>[0]) {
  return pageDeLigne("Referrer", "id", a0.params.rid, () => EnvoyerEntentePageOrg(a0), pageIndisponible);
}
