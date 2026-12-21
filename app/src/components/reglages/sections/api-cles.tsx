"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Champ } from "@/components/ui/champ";
import { confirmer } from "@/components/ui/confirmation";
import { formatDateTime } from "@/lib/utils";
import { creerCleApi, revoquerCleApi } from "@/lib/actions/cles-api";

export interface CleAffichee {
  id: string;
  nom: string;
  prefixe: string;
  createur: string;
  creeeLe: string;
  derniereUtilisation: string | null;
  revoqueeLe: string | null;
  expireLe: string | null;
}

function etat(c: CleAffichee, maintenant: number): { libelle: string; actif: boolean } {
  if (c.revoqueeLe) return { libelle: `révoquée le ${formatDateTime(c.revoqueeLe)}`, actif: false };
  if (c.expireLe && new Date(c.expireLe).getTime() <= maintenant) return { libelle: `expirée le ${formatDateTime(c.expireLe)}`, actif: false };
  return { libelle: c.expireLe ? `active, expire le ${formatDateTime(c.expireLe)}` : "active, sans expiration", actif: true };
}

/** Création (clé montrée UNE fois, bouton Copier), liste et révocation des clés de l'API publique. */
export function GestionClesApi({ cles, base, limite }: { cles: CleAffichee[]; base: string; limite: number }) {
  const router = useRouter();
  const [nom, setNom] = useState("");
  const [jours, setJours] = useState("");
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [nouvelle, setNouvelle] = useState<{ nom: string; cle: string } | null>(null);
  const [enCours, demarrer] = useTransition();
  const maintenant = Date.now();

  function creer() {
    setErreurs({});
    demarrer(async () => {
      const r = await creerCleApi({ nom, expirationJours: jours.trim() || null });
      if (!r.ok || !r.cle) {
        setErreurs(r.champs ?? {});
        if (!r.champs) toast.error(r.error ?? "Création impossible.");
        return;
      }
      setNouvelle({ nom: nom.trim(), cle: r.cle });
      setNom("");
      setJours("");
      router.refresh();
    });
  }

  async function revoquer(c: CleAffichee) {
    if (!(await confirmer(`Révoquer la clé « ${c.nom} » (${c.prefixe}…) ? Les intégrations qui l'utilisent cesseront de fonctionner tout de suite.`))) return;
    demarrer(async () => {
      const r = await revoquerCleApi(c.id);
      if (!r.ok) toast.error(r.error ?? "Révocation impossible.");
      else toast.success(`Clé « ${c.nom} » révoquée`);
      router.refresh();
    });
  }

  return (
    <section className="space-y-4 rounded-lg border bg-card p-4" data-cles-api>
      <div>
        <h2 className="flex items-center gap-2 font-semibold"><KeyRound className="h-4 w-4" /> Clés de l&apos;API</h2>
        <p className="text-sm text-muted-foreground">
          API REST pour Zapier, Make, n8n, un GPT personnalisé ou vos propres scripts : <code>{base}/api/v1</code>. Une clé agit
          en votre nom (votre rôle, cette entreprise seulement) et cesse de marcher si votre compte perd son rôle d&apos;administrateur.
          Limite : {limite} appels par minute par clé. Les envois, l&apos;argent et les suppressions attendent l&apos;approbation.
        </p>
      </div>

      {nouvelle && (
        <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-3" data-cle-nouvelle>
          <p className="text-sm font-medium">Clé « {nouvelle.nom} » créée. Copiez-la maintenant : elle ne sera plus jamais affichée.</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1 text-sm">{nouvelle.cle}</code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(nouvelle.cle);
                  toast.success("Clé copiée");
                } catch {
                  toast.error("Copie impossible : sélectionnez la clé et copiez-la à la main.");
                }
              }}
            >
              <Copy className="mr-1 h-4 w-4" /> Copier
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setNouvelle(null)}>J&apos;ai copié la clé</Button>
          </div>
        </div>
      )}

      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); creer(); }}>
        <Champ id="cle-api-nom" libelle="Nom de la clé" erreur={erreurs.nom} className="w-64">
          <Input value={nom} maxLength={80} placeholder="ex. Zapier" onChange={(e) => setNom(e.target.value)} />
        </Champ>
        <Champ id="cle-api-expiration" libelle="Expire après (jours)" erreur={erreurs.expirationJours} aide="Vide = jamais (1 à 730)." className="w-48">
          <Input inputMode="numeric" value={jours} onChange={(e) => setJours(e.target.value)} />
        </Champ>
        <Button type="submit" size="sm" disabled={enCours || !nom.trim()} className="mb-6">
          {enCours ? "Création…" : "Créer une clé"}
        </Button>
      </form>

      {cles.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune clé pour l&apos;instant.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {cles.map((c) => {
            const e = etat(c, maintenant);
            return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium">
                    {c.nom} <code className="ml-1 rounded bg-muted px-1 text-xs">{c.prefixe}…</code>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Créée par {c.createur} le {formatDateTime(c.creeeLe)} · dernière utilisation : {c.derniereUtilisation ? formatDateTime(c.derniereUtilisation) : "jamais"} · {e.libelle}
                  </p>
                </div>
                {e.actif && (
                  <Button type="button" size="sm" variant="outline" disabled={enCours} onClick={() => revoquer(c)}>
                    Révoquer
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
