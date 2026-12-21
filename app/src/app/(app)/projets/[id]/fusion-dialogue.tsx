"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { GitMerge, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Encadre } from "@/components/ui/encadre";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ordonnerCandidats, presenterApercu, SEUIL_LISTE_CHERCHABLE, type ApercuFusionOk, type CandidatFusion } from "@/lib/projects/fusion-apercu";
import { projetsFusionner } from "../fusion-actions";

/**
 * « Fusionner avec un autre projet… » (fiche projet, ADMIN) : choix de l'autre projet, du projet GARDÉ, aperçu complet
 * du moteur (projets.fusionner, dryRun), puis fusion réelle après « J'ai lu l'aperçu ». Le projet absorbé est supprimé ;
 * rien n'est envoyé au client. Refus et erreurs du moteur affichés tels quels.
 */
export function FusionDialogue({ projectId, nom, clientId, candidats }: { projectId: string; nom: string; clientId: string | null; candidats: CandidatFusion[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [autreId, setAutreId] = useState("");
  const [garderCourant, setGarderCourant] = useState(true);
  const [apercu, setApercu] = useState<ApercuFusionOk | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [lu, setLu] = useState(false);
  const [pending, start] = useTransition();

  const choix = useMemo(() => ordonnerCandidats(candidats, { id: projectId, clientId }), [candidats, projectId, clientId]);
  const autre = choix.find((c) => c.id === autreId) ?? null;
  const garderId = garderCourant ? projectId : autreId;
  const absorberId = garderCourant ? autreId : projectId;
  const nomGarde = garderCourant ? nom : autre?.name ?? "";
  const nomAbsorbe = garderCourant ? autre?.name ?? "" : nom;

  function reinitialiser() {
    setApercu(null);
    setErreur(null);
    setLu(false);
  }

  function voirApercu() {
    if (!autreId) return;
    reinitialiser();
    start(async () => {
      const r = await projetsFusionner(garderId, absorberId, true);
      if (!r.ok) { setErreur(r.error ?? "Erreur"); return; }
      setApercu(r);
    });
  }

  function fusionner() {
    if (!apercu || !lu) return;
    start(async () => {
      const r = await projetsFusionner(garderId, absorberId, false);
      if (!r.ok) { setErreur(r.error ?? "Erreur"); setApercu(null); setLu(false); return; }
      setOpen(false);
      toast.success(`« ${r.absorbe.nom} » fusionné dans « ${r.garde.nom} »`);
      router.push(`/projets/${r.garde.id}`);
      router.refresh();
    });
  }

  const vue = apercu ? presenterApercu(apercu) : null;
  const libelleChoix = (c: (typeof choix)[number]) => `${c.name}${c.memeClient ? "" : ` (autre client${c.clientNom ? ` : ${c.clientNom}` : ""})`}`;

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reinitialiser(); }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm"><GitMerge className="h-4 w-4" /> Fusionner avec un autre projet…</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Fusionner « {nom} » avec un autre projet</DialogTitle>
          <DialogDescription>
            Tout passe dans le projet gardé ; l&apos;autre projet est ensuite SUPPRIMÉ. Montants signés, PDF et liens de signature ne changent pas. Rien n&apos;est envoyé au client.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <p className="font-medium">1. Autre projet</p>
            {choix.length === 0 ? (
              <p className="text-muted-foreground">Aucun autre projet.</p>
            ) : choix.length > SEUIL_LISTE_CHERCHABLE ? (
              <ListeCherchable
                aria-label="Autre projet"
                value={autreId}
                onChange={(v) => { setAutreId(v); reinitialiser(); }}
                disabled={pending}
                placeholder="— Choisir un projet —"
                options={choix.map((c) => ({ valeur: c.id, libelle: libelleChoix(c), detail: c.memeClient ? "même client" : undefined, recherche: c.clientNom ?? undefined }))}
              />
            ) : (
              <select
                aria-label="Autre projet"
                className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                value={autreId}
                disabled={pending}
                onChange={(e) => { setAutreId(e.target.value); reinitialiser(); }}
              >
                <option value="">— Choisir un projet —</option>
                {choix.map((c) => <option key={c.id} value={c.id}>{libelleChoix(c)}</option>)}
              </select>
            )}
            {autre && !autre.memeClient && <p className="text-xs text-muted-foreground">Ce projet est d&apos;un autre client : la fusion sera refusée.</p>}
          </div>

          {autre && (
            <fieldset className="space-y-1.5">
              <legend className="font-medium">2. Projet à GARDER</legend>
              <label className="flex items-center gap-2">
                <input type="radio" name="garder" checked={garderCourant} disabled={pending} onChange={() => { setGarderCourant(true); reinitialiser(); }} />
                <span>« {nom} » (ce projet) — « {autre.name} » sera supprimé</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="garder" checked={!garderCourant} disabled={pending} onChange={() => { setGarderCourant(false); reinitialiser(); }} />
                <span>« {autre.name} » — ce projet-ci sera supprimé</span>
              </label>
            </fieldset>
          )}

          {autre && !apercu && (
            <Button variant="outline" size="sm" onClick={voirApercu} disabled={pending}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />} 3. Voir l&apos;aperçu
            </Button>
          )}

          {erreur && <Encadre ton="destructive" annonce titre="Fusion refusée">{erreur}</Encadre>}

          {vue && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="font-medium">Aperçu : « {nomAbsorbe} » fusionné dans « {nomGarde} »</p>
              {vue.alertesCritiques.map((a) => (
                <Encadre key={a} ton="destructive" titre="Lien de suivi du client">{a}</Encadre>
              ))}
              <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-3">
                <div><dt className="text-muted-foreground">Revenu HT</dt><dd className="font-semibold tabular-nums">{vue.revenu}</dd></div>
                <div>
                  <dt className="text-muted-foreground">Coût prévu</dt>
                  <dd className="font-semibold tabular-nums">{vue.coutPrevu}</dd>
                  {vue.coutPrevuNote && <dd className="text-xs text-muted-foreground">{vue.coutPrevuNote}</dd>}
                </div>
                <div><dt className="text-muted-foreground">Dates</dt><dd className="font-semibold">{vue.periode}</dd></div>
              </dl>
              <div>
                <p className="font-medium">Éléments déplacés ({vue.totalDeplaces})</p>
                {vue.deplaces.length ? (
                  <ul className="ml-5 mt-1 list-disc">
                    {vue.deplaces.map((d) => <li key={d.libelle}><span className="font-semibold tabular-nums">{d.n}</span> {d.libelle}</li>)}
                  </ul>
                ) : <p className="text-muted-foreground">Rien à déplacer.</p>}
              </div>
              {vue.todosRetires.length > 0 && (
                <div>
                  <p className="font-medium">À-faire retirés (en double)</p>
                  <ul className="ml-5 mt-1 list-disc">
                    {vue.todosRetires.map((t, i) => <li key={i}>{t.titre} <span className="text-muted-foreground">— {t.raison}</span></li>)}
                  </ul>
                </div>
              )}
              {vue.envoisAnnules.length > 0 && (
                <div>
                  <p className="font-medium">Envois au client annulés</p>
                  <ul className="ml-5 mt-1 list-disc">
                    {vue.envoisAnnules.map((e, i) => <li key={i}>{e.libelle}{e.prevu && <span className="text-muted-foreground"> (prévu le {e.prevu})</span>}</li>)}
                  </ul>
                </div>
              )}
              {vue.alertes.length > 0 && (
                <Encadre ton="warning" titre="Alertes">
                  <ul className="ml-4 list-disc space-y-1">
                    {vue.alertes.map((a) => <li key={a}>{a}</li>)}
                  </ul>
                </Encadre>
              )}
              <label className="flex items-center gap-2 font-medium">
                <Checkbox checked={lu} onCheckedChange={(v) => setLu(v === true)} disabled={pending} />
                J&apos;ai lu l&apos;aperçu
              </label>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>Annuler</Button>
          {vue && (
            <Button variant="destructive" onClick={fusionner} disabled={pending || !lu}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />} Fusionner et supprimer « {nomAbsorbe} »
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
