"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send, MessageSquare, Mail, Clock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { annulerEnvoiPlanifieAction, planifierEnvoiLeadAction, sendLeadMessage, sendLeadEmail } from "../actions";
import type { EnvoiPlanifie } from "@/lib/conversations/envoi-lead";
import { confirmer } from "@/components/ui/confirmation";

const quandQuebec = (iso: string) => new Date(iso).toLocaleString("fr-CA", { timeZone: "America/Toronto", weekday: "short", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

type Channel = "sms" | "email";

export function ConversationBox({
  leadId,
  initialDraft,
  hasPhone,
  hasEmail,
  leadEmail,
  canalImpose,
  planifies = [],
}: {
  leadId: string;
  initialDraft: string;
  hasPhone?: boolean;
  hasEmail?: boolean;
  leadEmail?: string;
  /** Canal décidé par l'onglet choisi en haut (fiche lead) : plus de bouton SMS/Courriel dans la boîte. */
  canalImpose?: Channel;
  /** Textos / courriels planifiés en attente pour ce lead (annulables). */
  planifies?: EnvoiPlanifie[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState(initialDraft);
  const [subject, setSubject] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [canalLibre, setChannel] = useState<Channel>(hasPhone ? "sms" : "email");
  const channel = canalImpose ?? canalLibre;
  // Envoi planifié : date et heure (heure de Québec, champ « datetime-local »). Vide = tout de suite.
  const [planifier, setPlanifier] = useState(false);
  const [quand, setQuand] = useState("");

  const send = () =>
    start(async () => {
      setError(null);
      if (planifier) {
        const r = await planifierEnvoiLeadAction(leadId, { canal: channel === "sms" ? "SMS" : "COURRIEL", objet: subject, texte: text, quand });
        if (r.ok) { setText(""); setSubject(""); setQuand(""); setPlanifier(false); router.refresh(); } else setError(r.error ?? "Erreur");
        return;
      }
      if (channel === "sms") {
        const r = await sendLeadMessage(leadId, text);
        if (r.ok) { setText(""); router.refresh(); } else setError(r.error ?? "Erreur");
      } else {
        const r = await sendLeadEmail(leadId, subject, text);
        if (r.ok) { setText(""); setSubject(""); router.refresh(); } else setError(r.error ?? "Erreur");
      }
    });

  if (canalImpose === "sms" && !hasPhone) {
    return <p className="text-sm text-muted-foreground">Aucun numéro de téléphone sur ce lead : impossible d&apos;envoyer un texto.</p>;
  }
  if (canalImpose === "email" && !hasEmail) {
    return <p className="text-sm text-muted-foreground">Aucun courriel sur ce lead : impossible d&apos;envoyer un courriel.</p>;
  }

  return (
    <div className="space-y-2">
      {initialDraft && (
        <p className="text-xs text-warning">
          💡 Brouillon proposé par l&apos;IA — modifiez puis envoyez.
        </p>
      )}

      {/* Choix du canal (seulement quand aucun onglet ne l'impose) */}
      {!canalImpose && (
      <div className="flex gap-1 rounded-md border p-1 w-fit">
        {hasPhone && (
          <button
            type="button"
            onClick={() => setChannel("sms")}
            className={`flex items-center gap-1.5 rounded px-3 py-1 text-xs font-medium transition-colors ${
              channel === "sms" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" /> SMS
          </button>
        )}
        {hasEmail && (
          <button
            type="button"
            onClick={() => setChannel("email")}
            className={`flex items-center gap-1.5 rounded px-3 py-1 text-xs font-medium transition-colors ${
              channel === "email" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
            }`}
          >
            <Mail className="h-3.5 w-3.5" /> Email{leadEmail ? ` (${leadEmail})` : ""}
          </button>
        )}
      </div>
      )}

      {channel === "email" && (
        <input
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Objet du courriel"
          className="w-full rounded-md border bg-background px-3 py-2 text-sm"
        />
      )}

      <Textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={channel === "sms" ? "Votre texto…" : `Votre courriel${leadEmail ? ` à ${leadEmail}` : ""}…`}
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={send}
          disabled={pending || !text.trim() || (channel === "email" && !subject.trim()) || (planifier && !quand)}
          className="gap-2"
        >
          {planifier ? <Clock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
          {pending ? "Envoi…" : planifier ? (channel === "sms" ? "Planifier le SMS" : "Planifier le courriel") : channel === "sms" ? "Envoyer le SMS" : "Envoyer le courriel"}
        </Button>
        <label className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground" title="Envoi automatique à la date et l'heure choisies (heure de Québec). Texto : entre 8 h et 20 h.">
          <input type="checkbox" checked={planifier} onChange={(e) => setPlanifier(e.target.checked)} /> Plus tard
        </label>
        {planifier && (
          <input type="datetime-local" value={quand} onChange={(e) => setQuand(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm" aria-label="Date et heure d'envoi" />
        )}
      </div>
      {planifies.length > 0 && (
        <ul className="space-y-1 rounded-md border p-2 text-xs" data-envois-planifies>
          <li className="font-medium">Planifiés</li>
          {planifies.map((e) => (
            <li key={e.id} className="flex items-start gap-2">
              {e.canal === "SMS" ? <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
              <span className="flex-1"><strong>{quandQuebec(e.quand)}</strong> · {e.objet ? `${e.objet} — ` : ""}{e.texte.length > 120 ? `${e.texte.slice(0, 120)}…` : e.texte}</span>
              <button type="button" className="text-muted-foreground hover:text-destructive" title="Annuler cet envoi" disabled={pending}
                onClick={async () => (await confirmer("Annuler cet envoi planifié?")) && start(async () => { const r = await annulerEnvoiPlanifieAction(e.id); if (r.ok) router.refresh(); else setError(r.error ?? "Erreur"); })}>
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
