"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BellOff, ExternalLink, Loader2, MessageSquare, Mail, Play, RefreshCw, Send, Smartphone, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { arreterSuiviPartenaire, deleteReferrer, etatSuivisPartenaire, messagesPartenaire, repondreTextoPartenaire, reprendreIaPartenaire, type MessagePartenaire } from "./actions";
import { confirmer } from "@/components/ui/confirmation";

const quand = (iso: string) =>
  new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" }).format(new Date(iso));

/** Lien Gmail du message (boîte de l'entreprise), si on a son identifiant. */
const lienGmail = (providerId: string | null, boite: string | null) =>
  providerId?.startsWith("gmail:")
    ? `https://mail.google.com/mail/u/${boite ? `?authuser=${boite}` : ""}#all/${providerId.slice(6)}`
    : null;

/**
 * « Échanges » : toute la conversation texto + courriel avec un partenaire (suivi automatique,
 * réponses reçues, réponses de l'IA), dans l'ordre. `declencheur` remplace l'icône par défaut
 * (ex. le nom du partenaire cliquable dans Ventes & partenaires).
 */
export function Echanges({ id, nom, nbReponses, declencheur, telephone, boiteCourriel }: { id: string; nom: string; nbReponses: number; declencheur?: ReactNode; telephone?: string | null; boiteCourriel: string | null }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<MessagePartenaire[] | null>(null);
  const [charge, setCharge] = useState(false);
  const router = useRouter();
  const [etat, setEtat] = useState<{ relances: number; iaCoupee: boolean } | null>(null);
  const [action, setAction] = useState(false);
  const [brouillon, setBrouillon] = useState("");

  async function arreter() {
    setAction(true);
    try {
      await arreterSuiviPartenaire(id, { ia: true });
      toast.success(`Suivis arrêtés pour ${nom} : plus de relances ni de réponses de l'IA`);
      setEtat(await etatSuivisPartenaire(id));
      router.refresh();
    } finally {
      setAction(false);
    }
  }
  async function reprendre() {
    setAction(true);
    try {
      await reprendreIaPartenaire(id);
      toast.success("L'IA répondra de nouveau à ce partenaire");
      setEtat(await etatSuivisPartenaire(id));
      router.refresh();
    } finally {
      setAction(false);
    }
  }
  async function supprimer() {
    if (!(await confirmer(`Supprimer ${nom} et tout son historique? Les suivis sont arrêtés. Cette action est définitive.`))) return;
    setAction(true);
    try {
      await deleteReferrer(id);
      toast.success(`${nom} supprimé`);
      setOpen(false);
      router.refresh();
    } finally {
      setAction(false);
    }
  }
  const [envoi, setEnvoi] = useState(false);

  async function envoyerTexto() {
    const texte = brouillon.trim();
    if (!texte) return;
    setEnvoi(true);
    try {
      const r = await repondreTextoPartenaire(id, texte);
      if (!r.ok) {
        toast.error(r.error ?? "Texto non envoyé");
        return;
      }
      setBrouillon("");
      toast.success("Texto envoyé");
      await charger();
    } finally {
      setEnvoi(false);
    }
  }

  async function charger() {
    setCharge(true);
    try {
      const [m, e] = await Promise.all([messagesPartenaire(id), etatSuivisPartenaire(id)]);
      setMessages(m);
      setEtat(e);
    } finally {
      setCharge(false);
    }
  }
  function ouvrir(o: boolean) {
    setOpen(o);
    if (o) void charger();
  }
  // Fenêtre ouverte : nouvelles réponses toutes les 30 s (l'IA répond en ~1 min).
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => void messagesPartenaire(id).then(setMessages).catch(() => {}), 30_000);
    return () => clearInterval(t);
  }, [open, id]);
  const premiereReponse = messages?.find((m) => m.sens === "ENTRANT")?.createdAt ?? null;

  return (
    <Dialog open={open} onOpenChange={ouvrir}>
      <DialogTrigger asChild>
        {declencheur ?? (
        <Button variant="ghost" size="icon" title="Échanges (courriels, textos, réponses)" className="relative" data-echanges={id}>
          <MessageSquare className={cn("h-4 w-4", nbReponses > 0 ? "text-warning" : "text-muted-foreground")} />
          {nbReponses > 0 && (
            <span className="absolute -right-0.5 -top-0.5 rounded-full bg-warning px-1 text-2xs font-semibold leading-4 text-white">{nbReponses}</span>
          )}
        </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            Échanges avec {nom}
            <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" title="Actualiser" disabled={charge} onClick={() => void charger()}>
              <RefreshCw className={cn("h-3.5 w-3.5", charge && "animate-spin")} />
            </Button>
          </DialogTitle>
          <p className="text-xs text-muted-foreground">Textos et courriels{boiteCourriel ? ` (boîte ${boiteCourriel})` : ""}, du plus ancien au plus récent.</p>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs" data-etat-suivis>
            {etat && (
              <span className={cn("rounded-full px-2 py-0.5 font-medium", etat.iaCoupee ? "bg-muted text-muted-foreground" : "bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-100")}>
                {etat.iaCoupee ? "Suivis arrêtés · l'IA ne répond plus" : `${etat.relances ? `${etat.relances} relance(s) prévue(s)` : "Aucune relance prévue"} · l'IA répond`}
              </span>
            )}
            {etat?.iaCoupee ? (
              <Button size="sm" variant="outline" className="h-7" disabled={action} onClick={() => void reprendre()} data-reprendre-ia>
                <Play className="mr-1 h-3.5 w-3.5" /> Reprendre l&apos;IA
              </Button>
            ) : (
              <Button size="sm" variant="outline" className="h-7" disabled={action || !etat} onClick={() => void arreter()} data-arreter-suivis>
                <BellOff className="mr-1 h-3.5 w-3.5" /> Arrêter les suivis
              </Button>
            )}
            <Button size="sm" variant="ghost" className="ml-auto h-7 text-destructive hover:text-destructive" disabled={action} onClick={() => void supprimer()} data-supprimer-partenaire>
              <Trash2 className="mr-1 h-3.5 w-3.5" /> Supprimer
            </Button>
          </div>
        </DialogHeader>
        {messages === null ? (
          <p className="text-sm text-muted-foreground">Chargement…</p>
        ) : messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun échange enregistré pour l&apos;instant.</p>
        ) : (
          <ol className="space-y-3">
            {messages.map((m) => {
              const entrant = m.sens === "ENTRANT";
              // Avant la 1re réponse : suivi automatique ; après : réponse de l'IA (au nom de l'admin).
              const auteur = entrant
                ? "Réponse reçue"
                : m.providerId?.startsWith("manuel:")
                  ? "Envoyé par vous (CRM)"
                  : premiereReponse && m.createdAt > premiereReponse
                    ? "Réponse envoyée (IA, au nom de l'admin)"
                    : "Suivi automatique";
              const gmail = m.canal === "EMAIL" ? lienGmail(m.providerId, boiteCourriel) : null;
              return (
                <li
                  key={m.id}
                  className={cn(
                    "rounded-lg border p-3 text-sm",
                    // Couleurs de texte explicites : en thème sombre, le texte clair sur fond ambré clair était illisible.
                    entrant
                      ? "mr-8 border-warning-bord bg-warning-doux text-warning"
                      : "ml-8 border-border bg-muted text-foreground",
                  )}
                >
                  <div className={cn("mb-1 flex items-center gap-1.5 text-xs", entrant ? "text-warning" : "text-muted-foreground")}>
                    {m.canal === "SMS" ? <Smartphone className="h-3 w-3" /> : <Mail className="h-3 w-3" />}
                    <span className={cn(entrant && "font-semibold")}>
                      {auteur} · {m.canal === "SMS" ? "texto" : "courriel"}
                    </span>
                    {gmail && (
                      <a href={gmail} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-primary hover:underline" title="Ouvrir dans Gmail">
                        Gmail <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <span className="ml-auto">{quand(m.createdAt)}</span>
                  </div>
                  {m.sujet && <p className="mb-1 font-medium">{m.sujet}</p>}
                  <p className={cn("whitespace-pre-wrap", !entrant && m.sujet && "line-clamp-6 opacity-80")}>{m.corps}</p>
                </li>
              );
            })}
          </ol>
        )}
        <div className="mt-4 border-t pt-3" data-repondre-texto>
          {telephone === null ? (
            <p className="text-xs text-muted-foreground">Pas de numéro de cellulaire : répondez par courriel.</p>
          ) : (
            <>
              <label htmlFor={`texto-${id}`} className="mb-1 flex items-center gap-1.5 text-xs font-medium">
                <Smartphone className="h-3 w-3" /> Répondre par texto (envoyé du numéro texto de l&apos;entreprise)
              </label>
              <textarea
                id={`texto-${id}`}
                value={brouillon}
                onChange={(e) => setBrouillon(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void envoyerTexto();
                }}
                rows={3}
                maxLength={1200}
                placeholder="Votre message… (Ctrl+Entrée pour envoyer)"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">{brouillon.length}/1200 · l&apos;IA ne répond pas à ce tour-ci</span>
                <Button size="sm" onClick={() => void envoyerTexto()} disabled={envoi || !brouillon.trim()}>
                  {envoi ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
                  Envoyer le texto
                </Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
