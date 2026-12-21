"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ServiceIntegration } from "@/lib/integrations/champs";
import {
  DESCRIPTION_TYPE,
  estVivante,
  LIBELLE_ETAT,
  numeroAffiche,
  peutVerifier,
  typesDe,
  type ConfigPartenaire,
  type EtatLiaisonPub,
  type PlateformeLiaison,
  type TypeLiaisonPub,
} from "@/lib/integrations/liaisons-pub";
import { demanderLiaisonPubAction, retirerLiaisonPubAction, testerLiaisonPubAction } from "./actions";
import { confirmer } from "@/components/ui/confirmation";

/** Liaison telle que montrée à l'entreprise (aucun secret ; rien de la plateforme au-delà de ses identifiants publics). */
export interface LiaisonEcran {
  id: string;
  type: TypeLiaisonPub;
  numero: string;
  etat: EtatLiaisonPub;
  nomCompte: string | null;
  motif: string | null;
  testLe: string | null;
  testOk: boolean | null;
  testMessage: string | null;
  leadgenAbonne: boolean | null;
}

const date = (iso: string) =>
  new Date(iso).toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" });

const VARIANTE: Record<EtatLiaisonPub, "success" | "muted" | "destructive" | "secondary"> = {
  ACTIVE: "success",
  DEMANDEE: "secondary",
  APPROUVEE: "secondary",
  INVITATION_ENVOYEE: "secondary",
  REFUSEE: "destructive",
  RETIREE: "muted",
};

function Etapes({ plateforme, config }: { plateforme: PlateformeLiaison; config: ConfigPartenaire }) {
  if (plateforme === "google_ads") {
    return (
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Inscrivez ci-dessous votre numéro client Google Ads et envoyez la demande.</li>
        <li>
          Battlefield approuve la demande et envoie une invitation depuis son compte gestionnaire « {config.nomGestionnaire} »
          {config.mccGoogle ? ` (${config.mccGoogle})` : ""}.
        </li>
        <li>
          Dans Google Ads : <strong>Admin → Accès et sécurité → onglet Gestionnaires</strong>, acceptez l&apos;invitation de{" "}
          {config.nomGestionnaire}. Battlefield n&apos;a qu&apos;un accès de lecture à vos rapports ; vous pouvez retirer l&apos;accès en tout temps.
        </li>
        <li>Vos campagnes apparaissent dans Marketing &amp; analyse à la synchronisation suivante (toutes les 3 heures).</li>
      </ol>
    );
  }
  return (
    <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
      <li>
        Dans Meta Business Suite : <strong>Paramètres de l&apos;entreprise → Partenaires → Ajouter → « Donner à un partenaire l&apos;accès à vos actifs »</strong>.{" "}
        {config.businessMeta ? (
          <>
            ID d&apos;entreprise du partenaire : <strong className="font-mono text-foreground">{config.businessMeta}</strong> ({config.nomGestionnaire}).
          </>
        ) : (
          <>L&apos;ID d&apos;entreprise de {config.nomGestionnaire} vous sera donné par le soutien.</>
        )}
      </li>
      <li>
        Partagez avec ce partenaire : votre <strong>compte publicitaire</strong> (voir les performances), votre <strong>page Facebook</strong>{" "}
        (accès aux prospects, pour les Lead Ads) et, si vous en avez un, votre <strong>pixel</strong> (conversions).
      </li>
      <li>Inscrivez ci-dessous le numéro de chaque actif partagé et envoyez la demande.</li>
      <li>Battlefield approuve et vérifie l&apos;accès : vos campagnes apparaissent dans Marketing &amp; analyse et les leads de vos formulaires arrivent dans le CRM.</li>
    </ol>
  );
}

/** Carte Google Ads ou Meta : étapes, une ligne par type de compte (état, test, retrait) ou son formulaire de demande. */
export function CartePub({ service, plateforme, liaisons, config }: { service: ServiceIntegration; plateforme: PlateformeLiaison; liaisons: LiaisonEcran[]; config: ConfigPartenaire }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const executer = (f: () => Promise<{ ok: boolean; error?: string; message?: string }>, succes: string) =>
    start(async () => {
      const r = await f();
      if (r.ok) toast.success(r.message ?? succes);
      else toast.error(r.error ?? "Erreur");
      router.refresh();
    });
  const actives = liaisons.filter((l) => l.etat === "ACTIVE").length;

  return (
    <section className="space-y-4 rounded-lg border bg-card p-5" data-integration={service.nom}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-medium">{service.titre}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{service.description}</p>
        </div>
        {actives > 0 ? <Badge variant="success">Liée</Badge> : liaisons.some((l) => estVivante(l.etat)) ? <Badge variant="secondary">En cours</Badge> : <Badge variant="muted">Non liée</Badge>}
      </div>

      <Etapes plateforme={plateforme} config={config} />

      <div className="space-y-3">
        {typesDe(plateforme).map((type) => {
          const d = DESCRIPTION_TYPE[type];
          const vivante = liaisons.find((l) => l.type === type && estVivante(l.etat));
          const derniere = vivante ?? liaisons.find((l) => l.type === type);
          return (
            <div key={type} className="space-y-2 rounded-md border p-3" data-liaison-type={type}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">{d.libelle}</p>
                {derniere && <Badge variant={VARIANTE[derniere.etat]}>{LIBELLE_ETAT[derniere.etat]}</Badge>}
              </div>
              {derniere && (
                <p className="text-xs text-muted-foreground">
                  {numeroAffiche(type, derniere.numero)}
                  {derniere.nomCompte ? ` — ${derniere.nomCompte}` : ""}
                  {derniere.etat === "REFUSEE" && derniere.motif ? ` — motif : ${derniere.motif}` : ""}
                  {type === "META_PAGE" && derniere.etat === "ACTIVE" && derniere.leadgenAbonne !== null
                    ? derniere.leadgenAbonne ? " — Lead Ads reçus dans le CRM" : " — Lead Ads pas encore branchés (Battlefield s'en occupe)"
                    : ""}
                  {derniere.testLe && ` — dernier test (${date(derniere.testLe)}) : ${derniere.testOk ? "réussi" : "échec"}${derniere.testMessage ? `, ${derniere.testMessage}` : ""}`}
                </p>
              )}
              {vivante ? (
                <div className="flex flex-wrap gap-2">
                  {peutVerifier(vivante.etat) && (
                    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => executer(() => testerLiaisonPubAction(vivante.id), "Accès confirmé")}>
                      Tester l&apos;accès
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={pending}
                    onClick={async () => {
                      if ((await confirmer(`Retirer la liaison « ${d.libelle} » ? Le CRM cessera aussitôt de lire ce compte.`))) executer(() => retirerLiaisonPubAction(vivante.id), "Liaison retirée");
                    }}
                  >
                    {vivante.etat === "DEMANDEE" ? "Annuler la demande" : "Retirer"}
                  </Button>
                </div>
              ) : (
                <form className="flex flex-wrap items-end gap-2" action={(fd) => executer(() => demanderLiaisonPubAction(type, fd), "Demande envoyée")}>
                  <div className="min-w-[14rem] flex-1 space-y-1">
                    <Label htmlFor={`liaison-${type}`}>{d.champ}</Label>
                    <Input id={`liaison-${type}`} name="numero" inputMode="numeric" autoComplete="off" placeholder={d.aide} required />
                  </div>
                  <Button type="submit" size="sm" disabled={pending}>Demander la liaison</Button>
                </form>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        Chaque demande est vérifiée par Battlefield avant que quoi que ce soit soit lu. Un compte ne peut être lié qu&apos;à une seule entreprise.
      </p>
    </section>
  );
}
