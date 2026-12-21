"use client";
/**
 * Carte « Plan de suivi » de la fiche lead (2026-12-05) : ce qui est parti, le prochain envoi automatique avec son texte
 * (envoyer maintenant, modifier, décaler, sauter), la suite prévue, les tâches de l'équipe ; ou « Aucun suivi prévu »
 * avec les choix pour la suite. Remplace l'ancienne liste « Relance 4j · date ».
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Bell, BellOff, CalendarDays, Check, Mail, MessageSquare, Phone } from "lucide-react";
import type { PlanSuivi, EnvoiPrevu } from "@/lib/leads/plan-suivi";
import { decalerSuivi, envoyerSuiviMaintenant, modifierTexteSuivi, sauterSuivi } from "../plan-suivi-actions";
import { setLeadSuivi } from "../actions";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { confirmer } from "@/components/ui/confirmation";
import { cn } from "@/lib/utils";

interface Props {
  leadId: string;
  plan: PlanSuivi;
  /** Lignes « l'IA / le bot répond tout seul » (déjà formulées par la fiche). */
  automatismes: string[];
  occupe: boolean;
  onArreter: () => void;
  onDemarrer: () => void;
  onClasser: (etape: "PLUS_TARD" | "PERDU") => void;
}

function IconeEnvoi({ genre, className }: { genre: string; className?: string }) {
  const c = cn("h-3.5 w-3.5", className);
  return genre === "courriel" ? <Mail aria-hidden className={c} /> : <MessageSquare aria-hidden className={c} />;
}

/** Demain (AAAA-MM-JJ, heure locale du navigateur = Québec pour l'équipe) : valeur par défaut des dates. */
function demain(): string {
  const d = new Date(Date.now() + 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function ProchainEnvoi({ envoi, occupe }: { envoi: EnvoiPrevu; occupe: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"lire" | "modifier" | "decaler">("lire");
  const [texte, setTexte] = useState(envoi.texte ?? "");
  const [jour, setJour] = useState(demain());
  const bloque = occupe || pending;

  function lancer(f: () => Promise<{ ok: boolean; error?: string; message?: string }>, succes: string) {
    start(async () => {
      const r = await f();
      if (r.ok) {
        toast.success(r.message ?? succes);
        setMode("lire");
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  return (
    <li className="space-y-2.5 rounded-lg border border-info-bord bg-info-doux p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-info text-info-foreground">
          <IconeEnvoi genre={envoi.genre} />
        </span>
        <span className="text-sm font-semibold">Prochain : {envoi.libelle}</span>
        <span className="text-xs font-medium text-info">{envoi.quandTexte}</span>
        {envoi.modifie && <span className="rounded-full bg-background px-2 py-0.5 text-2xs text-muted-foreground">texte modifié</span>}
      </div>
      {mode === "modifier" ? (
        <div className="space-y-2">
          <Textarea value={texte} onChange={(e) => setTexte(e.target.value)} rows={4} aria-label="Texte de l'envoi" className="bg-background text-sm" />
          <p className="text-2xs text-muted-foreground">Jamais de prix. Vide = revenir au texte habituel.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={bloque} onClick={() => lancer(() => modifierTexteSuivi(envoi.id, texte), "Texte enregistré")}>Enregistrer</Button>
            <Button size="sm" variant="outline" disabled={bloque} onClick={() => { setTexte(envoi.texte ?? ""); setMode("lire"); }}>Annuler</Button>
          </div>
        </div>
      ) : (
        envoi.texte && <blockquote className="whitespace-pre-line rounded-md bg-background px-3 py-2 text-sm">{envoi.texte}</blockquote>
      )}
      {mode === "decaler" && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">Nouveau jour (part à 10 h)</span>
            <input type="date" value={jour} min={demain()} onChange={(e) => setJour(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm" />
          </label>
          <Button size="sm" disabled={bloque || !jour} onClick={() => lancer(() => decalerSuivi(envoi.id, jour), "Envoi décalé")}>Décaler</Button>
          <Button size="sm" variant="outline" disabled={bloque} onClick={() => setMode("lire")}>Annuler</Button>
        </div>
      )}
      {mode === "lire" && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={bloque}
            onClick={async () => {
              if (await confirmer(`Envoyer ce ${envoi.genre === "courriel" ? "courriel" : "message"} au client maintenant ?`)) lancer(() => envoyerSuiviMaintenant(envoi.id), "Envoi avancé");
            }}
          >
            Envoyer maintenant
          </Button>
          {envoi.texte !== null && <Button size="sm" variant="outline" className="bg-background" disabled={bloque} onClick={() => setMode("modifier")}>Modifier le texte</Button>}
          <Button size="sm" variant="outline" className="bg-background" disabled={bloque} onClick={() => setMode("decaler")}>Décaler</Button>
          <Button
            size="sm"
            variant="outline"
            className="bg-background"
            disabled={bloque}
            onClick={async () => {
              if (await confirmer("Sauter cet envoi ? Les suivants restent prévus.")) lancer(() => sauterSuivi(envoi.id), "Envoi sauté");
            }}
          >
            Sauter
          </Button>
        </div>
      )}
    </li>
  );
}

function Ligne({ icone, quand, children, etat, classe }: { icone: React.ReactNode; quand: string; children: React.ReactNode; etat?: string; classe?: string }) {
  return (
    <li className="grid grid-cols-[1.5rem_6.5rem_minmax(0,1fr)_auto] items-center gap-2 border-b border-border/60 py-2 text-sm last:border-0">
      {icone}
      <span className="text-xs text-muted-foreground">{quand}</span>
      <span className={cn("min-w-0", classe)}>{children}</span>
      {etat ? <span className="text-xs text-muted-foreground">{etat}</span> : <span />}
    </li>
  );
}

const ROND_FAIT = (
  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-success-doux text-success">
    <Check aria-hidden className="h-3.5 w-3.5" />
  </span>
);
const ROND_PREVU = <span className="h-6 w-6 rounded-full border-[1.5px] border-dashed border-muted-foreground/60" />;

function AucunSuivi({ leadId, occupe, onDemarrer, onClasser }: Pick<Props, "leadId" | "occupe" | "onDemarrer" | "onClasser">) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState<string | null>(null);
  const bloque = occupe || pending;
  return (
    <div className="space-y-3 rounded-lg border-2 border-destructive/40 p-3">
      <div>
        <p className="flex items-center gap-1.5 text-sm font-semibold text-destructive">
          <AlertTriangle aria-hidden className="h-4 w-4" /> Aucun suivi prévu
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">Aucun message, tâche ni rendez-vous à venir : rien ne va se passer tant que tu ne choisis pas la suite.</p>
      </div>
      {date !== null ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">Me rappeler de l'appeler le</span>
            <input type="date" value={date} min={demain()} onChange={(e) => setDate(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm" />
          </label>
          <Button
            size="sm"
            disabled={bloque || !date}
            onClick={() =>
              start(async () => {
                const r = await setLeadSuivi(leadId, new Date(`${date}T09:00:00`).toISOString(), "Appeler");
                if (r.ok) { toast.success("Rappel ajouté à tes tâches"); setDate(null); router.refresh(); }
                else toast.error(r.error ?? "Erreur");
              })
            }
          >
            Ajouter le rappel
          </Button>
          <Button size="sm" variant="outline" disabled={bloque} onClick={() => setDate(null)}>Annuler</Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={bloque} onClick={() => setDate(demain())}><Phone className="h-4 w-4" /> Me rappeler de l'appeler le…</Button>
          <Button size="sm" variant="outline" disabled={bloque} onClick={onDemarrer}><Bell className="h-4 w-4" /> Démarrer les relances automatiques</Button>
          <Button size="sm" variant="outline" disabled={bloque} onClick={() => onClasser("PLUS_TARD")}>Classer Plus tard</Button>
          <Button size="sm" variant="outline" disabled={bloque} onClick={() => onClasser("PERDU")}>Classer Perdu</Button>
        </div>
      )}
    </div>
  );
}

export function PlanSuiviCarte({ leadId, plan, automatismes, occupe, onArreter, onDemarrer, onClasser }: Props) {
  const [premier, ...suivants] = plan.prevus;
  const actif = plan.prevus.length > 0 || automatismes.length > 0;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Plan de suivi</p>
          {plan.prevus.length > 0 && (
            <p className="mt-0.5 text-xs text-muted-foreground">Relances automatiques en cours. Tout s'arrête dès que le client répond. Rien ne part après 20 h.</p>
          )}
        </div>
        {actif && (
          <Button size="sm" variant="outline" onClick={onArreter} disabled={occupe}>
            <BellOff className="h-4 w-4" /> Arrêter le suivi
          </Button>
        )}
      </div>

      {automatismes.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {automatismes.map((a) => <li key={a}>{a}</li>)}
        </ul>
      )}

      {plan.prochain?.niveau === "aucun" ? (
        <AucunSuivi leadId={leadId} occupe={occupe} onDemarrer={onDemarrer} onClasser={onClasser} />
      ) : null}

      {(plan.faits.length > 0 || plan.prevus.length > 0 || plan.taches.length > 0 || plan.rdv) && (
        <ol className="space-y-0">
          {plan.faits.map((f, i) => (
            <Ligne key={`f${i}`} icone={ROND_FAIT} quand={f.quandTexte} etat="Envoyé" classe="truncate text-muted-foreground">
              <span className="text-foreground">{f.canal === "courriel" ? "Courriel" : "Texto"}</span> · {f.extrait}
            </Ligne>
          ))}
          {premier && <ProchainEnvoi key={premier.id} envoi={premier} occupe={occupe} />}
          {suivants.map((p) => (
            <Ligne key={p.id} icone={ROND_PREVU} quand={p.quandTexte} etat="Prévu" classe="text-muted-foreground">
              {p.libelle}
            </Ligne>
          ))}
          {plan.rdv && (
            <Ligne icone={<span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-muted"><CalendarDays aria-hidden className="h-3.5 w-3.5" /></span>} quand={plan.rdvTexte ?? ""} etat="RDV">
              Rendez-vous
            </Ligne>
          )}
          {plan.taches.map((t) => (
            <Ligne
              key={t.id}
              icone={<span className={cn("h-6 w-6 rounded-full border-[1.5px] border-dashed", t.enRetard ? "border-destructive" : "border-primary")} />}
              quand={t.echeanceTexte ?? "dès que possible"}
              etat={t.enRetard ? "En retard" : "Tâche"}
              classe={cn("font-medium", t.enRetard ? "text-destructive" : "text-primary")}
            >
              À toi : {t.titre}
            </Ligne>
          ))}
        </ol>
      )}
    </div>
  );
}
