"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ServiceIntegration } from "@/lib/integrations/champs";
import type { EtatIntegration } from "@/lib/integrations/coffre";
import { enregistrerIntegrationAction, retirerIntegrationAction, testerIntegrationAction } from "./actions";
import { confirmer } from "@/components/ui/confirmation";

const date = (iso: string) =>
  new Date(iso).toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" });

/** Carte d'un service : état, champs (secret : jamais prérempli, vide = garder), Enregistrer / Tester / Retirer. */
export function CarteIntegration({ service, etat, avant, saisieRepliee = false }: {
  service: ServiceIntegration;
  etat: EtatIntegration;
  /** Bloc affiché avant la saisie (Postiz : espace créé par la plateforme, lot I2). */
  avant?: React.ReactNode;
  /** Saisie manuelle repliée (« Saisie manuelle (avancé) ») : espace déjà configuré par la plateforme. */
  saisieRepliee?: boolean;
}) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const oauth = service.champs.length === 0;

  const executer = (f: () => Promise<{ ok: boolean; error?: string; message?: string }>, succes: string) =>
    start(async () => {
      const r = await f();
      if (r.ok) toast.success(r.message ?? succes);
      else toast.error(r.error ?? "Erreur");
      router.refresh();
    });

  return (
    <section className="space-y-4 rounded-lg border bg-card p-5" data-integration={service.nom}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-medium">{service.titre}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{service.description}</p>
        </div>
        {oauth ? (
          <Badge variant="muted">Bientôt</Badge>
        ) : etat.configuree ? (
          <Badge variant="success">Configurée</Badge>
        ) : (
          <Badge variant="muted">Non connectée</Badge>
        )}
      </div>

      {avant}

      {oauth ? (
        <p className="text-sm text-muted-foreground">Bientôt — connexion par OAuth, sans clé à copier.</p>
      ) : (
        <details open={!saisieRepliee} className="space-y-3">
          <summary className={saisieRepliee ? "cursor-pointer text-sm text-muted-foreground" : "hidden"}>Saisie manuelle (avancé)</summary>
          <p className="text-xs text-muted-foreground">
            {etat.configuree && etat.majLe ? `Configurée le ${date(etat.majLe)}${etat.parNom ? ` par ${etat.parNom}` : ""}.` : "Non connectée."}
            {etat.dernierTest && ` Dernier test (${date(etat.dernierTest.le)}) : ${etat.dernierTest.ok ? "réussi" : "échec"} — ${etat.dernierTest.message}`}
          </p>
          {etat.illisible && <p className="text-xs text-destructive">Configuration illisible : ressaisissez les clés.</p>}
          <form
            className="space-y-3"
            action={(fd) => executer(() => enregistrerIntegrationAction(service.nom, fd), "Intégration enregistrée")}
          >
            {service.champs.map((c) => {
              const apercu = etat.apercu[c.cle];
              return (
                <div key={c.cle} className="space-y-1">
                  <Label htmlFor={`${service.nom}-${c.cle}`}>{c.libelle}</Label>
                  <Input
                    id={`${service.nom}-${c.cle}`}
                    name={c.cle}
                    type={c.secret ? "password" : c.type === "url" ? "url" : c.type === "tel" ? "tel" : "text"}
                    autoComplete="off"
                    defaultValue={c.secret ? "" : apercu ?? ""}
                    placeholder={c.secret && apercu ? `${apercu} (laisser vide pour garder)` : c.aide}
                    required={c.requis && !(c.secret && apercu)}
                  />
                </div>
              );
            })}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending}>Enregistrer</Button>
              {etat.configuree && (
                <>
                  <Button type="button" variant="outline" disabled={pending} onClick={() => executer(() => testerIntegrationAction(service.nom), "Connexion réussie")}>
                    Tester
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={pending}
                    onClick={async () => {
                      if ((await confirmer(`Retirer l'intégration « ${service.titre} » ? Les envois par ce service s'arrêtent aussitôt.`)))
                        executer(() => retirerIntegrationAction(service.nom), "Intégration retirée");
                    }}
                  >
                    Retirer
                  </Button>
                </>
              )}
            </div>
          </form>
        </details>
      )}
    </section>
  );
}
