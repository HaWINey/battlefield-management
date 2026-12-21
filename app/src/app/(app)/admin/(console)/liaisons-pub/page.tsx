import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { FormulaireConsole } from "@/components/console/formulaire";
import { listerLiaisonsPlateforme } from "@/lib/integrations/liaisons-pub-db";
import { configPartenaire, DESCRIPTION_TYPE, LIBELLE_ETAT, numeroAffiche, peutApprouver, peutRefuser, peutRetirer, peutVerifier } from "@/lib/integrations/liaisons-pub";
import { abonnerLeadAdsConsoleAction, approuverLiaisonConsole, refuserLiaisonConsole, retirerLiaisonConsole, verifierLiaisonConsoleAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liaisons pub" };

type ActionFormulaire = (fd: FormData) => Promise<{ ok: boolean; error?: string }>;
const f = (a: unknown) => a as ActionFormulaire;
const date = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" }) : "—";

/**
 * Console → Liaisons pub (lots I4 Google Ads / I3 Meta, accès partenaire). L'opératrice voit chaque demande d'entreprise,
 * l'approuve (Google : invitation du MCC ; Meta : vérification de l'accès), la refuse ou la retire. Rien n'est lu chez
 * Google / Meta pour une entreprise avant l'approbation. Les secrets de la plateforme ne sont jamais affichés (présence
 * seulement).
 */
export default async function ConsoleLiaisonsPub() {
  await exigerConsole();
  const [liaisons, journalPub] = await Promise.all([
    listerLiaisonsPlateforme({ limite: 300 }),
    prisma.platformAccessLog.findMany({ where: { ressource: "liaison-pub" }, orderBy: { createdAt: "desc" }, take: 60 }),
  ]);
  const cfg = configPartenaire(process.env);
  const present = (v: string | undefined) => (v ? "configuré" : "ABSENT");
  const enAttente = liaisons.filter((l) => l.etat === "DEMANDEE").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Console de la plateforme"
        title="Liaisons pub"
        description="Comptes Google Ads et Meta que les entreprises demandent à lier par accès partenaire. Vérifiez que le compte appartient bien à l'entreprise avant d'approuver."
      />

      <section className="grid gap-2 rounded-lg border p-4 text-sm sm:grid-cols-2">
        <p>MCC Google (gestionnaire) : <strong>{cfg.mccGoogle ?? "ABSENT (GOOGLE_ADS_LOGIN_CUSTOMER_ID)"}</strong></p>
        <p>Nom montré aux entreprises : <strong>{cfg.nomGestionnaire}</strong></p>
        <p>ID d&apos;entreprise Meta (partenaire) : <strong>{cfg.businessMeta ?? "ABSENT (META_BUSINESS_ID)"}</strong></p>
        <p>Jeton système Meta : <strong>{present(process.env.META_SYSTEM_USER_TOKEN)}</strong> · App Meta : <strong>{present(process.env.META_APP_ID)}</strong></p>
        <p className="text-muted-foreground sm:col-span-2">
          Meta : après le partage d&apos;un actif par l&apos;entreprise, attribuez-le à l&apos;utilisateur système dans le Business Manager de la plateforme
          (Paramètres de l&apos;entreprise → Utilisateurs système → Attribuer des actifs), sinon « Vérifier » échoue. Google : l&apos;approbation envoie
          l&apos;invitation du MCC ; la liaison devient active quand l&apos;entreprise l&apos;accepte (suivi automatique à chaque synchro).
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-medium">Demandes et liaisons {enAttente > 0 && <Badge variant="warning">{enAttente} à traiter</Badge>}</h2>
        {liaisons.length === 0 && <p className="text-sm text-muted-foreground">Aucune demande pour l&apos;instant.</p>}
        {liaisons.map((l) => (
          <article key={l.id} className="space-y-2 rounded-lg border p-4 text-sm" data-liaison={l.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>
                <strong>{l.organisationNom}</strong> — {DESCRIPTION_TYPE[l.type].libelle} <span className="font-mono">{numeroAffiche(l.type, l.numero)}</span>
              </p>
              <Badge variant={l.etat === "ACTIVE" ? "success" : l.etat === "DEMANDEE" ? "warning" : l.etat === "REFUSEE" ? "destructive" : "secondary"}>{LIBELLE_ETAT[l.etat]}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Demandée le {date(l.createdAt)}{l.demandeParNom ? ` par ${l.demandeParNom}` : ""}
              {l.decideLe ? ` · décision le ${date(l.decideLe)}${l.decideParNom ? ` (${l.decideParNom})` : ""}` : ""}
              {l.nomCompte ? ` · compte : ${l.nomCompte}` : ""}
              {l.proprietaire ? ` · propriétaire chez Meta : ${l.proprietaire}` : ""}
              {l.motif ? ` · motif : ${l.motif}` : ""}
              {l.type === "META_PAGE" && l.leadgenAbonne !== null ? ` · Lead Ads ${l.leadgenAbonne ? "abonnés" : "NON abonnés"}` : ""}
            </p>
            {l.testLe && (
              <p className={`text-xs ${l.testOk ? "text-muted-foreground" : "text-destructive"}`}>
                Dernière vérification ({date(l.testLe)}) : {l.testMessage}
              </p>
            )}
            <div className="flex flex-wrap items-end gap-2">
              {peutApprouver(l.etat) && (
                <FormulaireConsole action={f(approuverLiaisonConsole.bind(null, l.id))} bouton={l.type === "GOOGLE_ADS_CLIENT" ? "Approuver et inviter" : "Approuver"} succes="Approuvée" className="flex items-end gap-2">
                  {l.type === "GOOGLE_ADS_CLIENT" && (
                    <label className="flex items-center gap-1 text-xs">
                      <input type="checkbox" name="confirmerDejaLie" value="oui" /> déjà lié au MCC : confirmé qu&apos;il est à eux
                    </label>
                  )}
                </FormulaireConsole>
              )}
              {peutVerifier(l.etat) && <FormulaireConsole action={f(verifierLiaisonConsoleAction.bind(null, l.id))} bouton="Vérifier l'accès" succes="Accès confirmé" variante="outline" />}
              {l.type === "META_PAGE" && l.etat === "ACTIVE" && !l.leadgenAbonne && (
                <FormulaireConsole action={f(abonnerLeadAdsConsoleAction.bind(null, l.id))} bouton="Abonner les Lead Ads" succes="Lead Ads abonnés" variante="outline" />
              )}
              {peutRefuser(l.etat) && (
                <FormulaireConsole action={f(refuserLiaisonConsole.bind(null, l.id))} bouton="Refuser" succes="Refusée" variante="destructive" className="flex items-end gap-2" confirmer="Refuser cette demande ? L'entreprise verra le motif.">
                  <Input name="motif" placeholder="Motif (visible par l'entreprise)" className="h-8 w-64" required />
                </FormulaireConsole>
              )}
              {peutRetirer(l.etat) && !peutRefuser(l.etat) && (
                <FormulaireConsole action={f(retirerLiaisonConsole.bind(null, l.id))} bouton="Retirer" succes="Retirée" variante="destructive" confirmer="Retirer cette liaison ? Le CRM cesse aussitôt de lire ce compte (le lien chez Google / Meta reste à défaire à la main)." />
              )}
            </div>
          </article>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-medium">Journal des liaisons</h2>
        {journalPub.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune entrée.</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {journalPub.map((j) => (
              <li key={j.id}>
                <span className="text-muted-foreground">{date(j.createdAt)}</span> — {j.adminNom} : {j.details}
                {j.motif ? ` (motif : ${j.motif})` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
