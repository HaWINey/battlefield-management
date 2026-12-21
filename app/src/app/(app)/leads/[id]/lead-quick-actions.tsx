"use client";

import { useTransition, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Upload } from "lucide-react";
import type { LeadStage } from "@prisma/client";
import { moveLeadStage, demarrerSuiviLead, arreterSuivisLead } from "../actions";
import { BoutonAppeler } from "@/components/leads/bouton-appeler";
import type { LeadAppel } from "@/components/leads/resultat-appel";
import { libelleAppels, type ResumeAppels } from "@/lib/leads/appels-format";
import { sendQuoteToClient } from "@/lib/actions/send-quote";
import { leadStageLabel, leadStageOrder } from "@/lib/labels";
import type { PlanSuivi } from "@/lib/leads/plan-suivi";
import { PlanSuiviCarte } from "./plan-suivi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AjouterRdvDialog } from "./ajouter-rdv-dialog";
import { ChoixRappel, ETAPES_AVEC_DATE } from "../choix-rappel";
import { ChoixPerdu } from "../choix-perdu";
import { ChoixRdv, type RdvChoisi } from "../choix-rdv";
import type { InfoPerte } from "@/lib/leads/perdu";
import { NomAssistant, nomAssistant } from "@/lib/organisation/voix";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { confirmer } from "@/components/ui/confirmation";
import { formatCAD } from "@/lib/utils";

const STAGES: LeadStage[] = leadStageOrder;

const stageColor: Record<LeadStage, string> = {
  NOUVEAU:    "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
  CONTACTE:  "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200",
  APPEL_SANS_REPONSE: "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-200",
  RDV_BOOKE: "bg-violet-100 text-violet-800 dark:bg-violet-900 dark:text-violet-200",
  SOUMISSION_A_FAIRE: "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-900 dark:text-fuchsia-200",
  PROPOSITION_3D: "bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200",
  SOUMISSION:"bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200",
  CORRECTION_SOUMISSION: "bg-rose-100 text-rose-800 dark:bg-rose-900 dark:text-rose-200",
  EN_ATTENTE:"bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  PAS_SUR:   "bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200",
  PLUS_TARD: "bg-stone-200 text-stone-800 dark:bg-stone-800 dark:text-stone-200",
  A_RELANCER:"bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-900 dark:text-fuchsia-200",
  GAGNE:     "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200",
  EN_COURS:  "bg-cyan-100 text-cyan-800 dark:bg-cyan-900 dark:text-cyan-200",
  FINI:      "bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-200",
  PERDU:     "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200",
};

interface Props {
  leadId: string;
  /** Appels sans réponse déjà notés (nombre + dernier). */
  appels?: ResumeAppels | null;
  /** L4-02 : lead à appeler (bouton « Appeler » + fenêtre « Résultat de l'appel ») ; null = aucun numéro. */
  appel?: LeadAppel | null;
  currentStage: LeadStage;
  currentRdvAt: Date | null;
  currentRdvType: string | null;
  hasEmail: boolean;
  defaultEndroit?: string;
  /** Plan de suivi (2026-12-05) : envois faits et prévus, tâches, RDV, prochain pas. */
  plan: PlanSuivi;
  /** Jean (IA) répond-il encore automatiquement à ce lead ? */
  botActif: boolean;
  /** Bots Messenger / Instagram (ChatbotX) des conversations du client. */
  botsSociaux?: { canal: string; botActif: boolean }[];
  /** Organisation opératrice (Exemple) : libellés « Jean » d'origine ; sinon « l'assistant IA ». */
  operatrice?: boolean;
  /** Signature des communications (« Exemple ») — confirmation de RDV. */
  signature?: string;
}

export function LeadQuickActions({ leadId, appels = null, appel = null, currentStage, currentRdvAt, currentRdvType, hasEmail, defaultEndroit, plan, botActif, botsSociaux = [], operatrice = true, signature = "Exemple" }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [showPdfDialog, setShowPdfDialog] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [envoyerAuClient, setEnvoyerAuClient] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const [etapeDate, setEtapeDate] = useState<LeadStage | null>(null);
  const [demandePerdu, setDemandePerdu] = useState(false);
  const [demandeRdv, setDemandeRdv] = useState(false);

  function handleStage(stage: LeadStage) {
    if (stage === currentStage) return;
    if (stage === "SOUMISSION") {
      // Ouvrir le dialog pour uploader un PDF avant de changer l'étape
      setShowPdfDialog(true);
      return;
    }
    // Pas sûr / Plus tard : on demande la date du rappel avant de déplacer.
    if (ETAPES_AVEC_DATE.includes(stage)) {
      setEtapeDate(stage);
      return;
    }
    if (stage === "PERDU") {
      setDemandePerdu(true);
      return;
    }
    // « RDV booké » sans RDV à venir : la date d'abord, le RDV est mis à l'horaire (2026-11-25).
    if (stage === "RDV_BOOKE" && !(currentRdvAt && new Date(currentRdvAt).getTime() >= Date.now())) {
      setDemandeRdv(true);
      return;
    }
    // L2A-05 : Gagné / En cours / Fini créent client, projet et achat Meta : un clic de travers ne doit pas le faire.
    if (stage === "GAGNE" || stage === "EN_COURS" || stage === "FINI") {
      void confirmer({
        titre: `Passer ce lead à « ${leadStageLabel[stage]} » ?`,
        message: "Crée le client et le projet (s'ils n'existent pas), et signale la vente à Meta.",
        action: `Oui, ${leadStageLabel[stage]}`,
      }).then((ok) => {
        if (ok) deplacer(stage);
      });
      return;
    }
    deplacer(stage);
  }

  function deplacer(stage: LeadStage, rappelLe?: string, perdu?: InfoPerte, rdv?: RdvChoisi) {
    startTransition(async () => {
      const res = await moveLeadStage(leadId, stage, { rappelLe, perdu, rdv });
      if (res.ok) { toast.success(`Étape → ${leadStageLabel[stage]}`); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }

  function handleSoumissionSansPdf() {
    setShowPdfDialog(false);
    startTransition(async () => {
      const res = await moveLeadStage(leadId, "SOUMISSION");
      if (res.ok) { toast.success("Étape → Soumission envoyée"); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }

  async function handleSoumissionAvecPdf() {
    const file = fileRef.current?.files?.[0];
    if (!file) { toast.error("Choisissez un fichier PDF"); return; }

    setUploading(true);
    try {
      // Envoyer le PDF + leadId → le serveur extrait les montants via IA
      const fd = new FormData();
      fd.append("file", file);
      fd.append("leadId", leadId);
      const res = await fetch("/api/devis/quick-create", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Erreur création devis");

      // Passer à l'étape Soumission
      await moveLeadStage(leadId, "SOUMISSION");

      const msg = data.extracted
        ? `Soumission créée — ${formatCAD(Number(data.total))} détecté`
        : "Soumission créée avec PDF";
      toast.success(msg);

      // Envoi direct au client (courriel avec PDF + texto)
      if (envoyerAuClient && data.id) {
        const envoi = await sendQuoteToClient(data.id, { viaEmail: true, viaSms: true });
        if (envoi.ok) {
          const canaux = [envoi.emailSent && "courriel", envoi.smsSent && "texto"].filter(Boolean).join(" + ");
          toast.success(`Envoyée au client par ${canaux} — suivis automatiques démarrés`);
          if (envoi.error) toast.warning(envoi.error);
        } else {
          toast.error(envoi.error ?? "Échec de l'envoi au client");
        }
      }

      setShowPdfDialog(false);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function handleArret() {
    if (!(await confirmer(`Arrêter tous les suivis automatiques de ce lead ?\n\nLes relances prévues sont annulées, ${nomAssistant(operatrice)} ne répondra plus tout seul à ses textos et le bot Messenger / Instagram est coupé.`))) return;
    startTransition(async () => {
      const res = await arreterSuivisLead(leadId);
      if (res.ok) { toast.success("Suivis automatiques arrêtés"); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }

  function handleSuivi() {
    startTransition(async () => {
      const res = await demarrerSuiviLead(leadId);
      if (res.ok) { toast.success("Relances automatiques démarrées : un message à la fois, par texto ou courriel"); router.refresh(); }
      else toast.error(res.error ?? "Erreur");
    });
  }


  return (
    <div className="space-y-4 border-t pt-4">
      {/* Étape rapide */}
      <div>
        <p className="mb-2 text-xs font-medium text-muted-foreground uppercase tracking-wide">Étape</p>
        <div className="flex flex-wrap gap-1.5">
          {STAGES.map((s) => (
            <button
              key={s}
              onClick={() => handleStage(s)}
              disabled={pending || uploading}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-all ${stageColor[s]} ${
                s === currentStage
                  ? "ring-2 ring-offset-1 ring-primary scale-105"
                  : "opacity-60 hover:opacity-100"
              }`}
            >
              {leadStageLabel[s]}
            </button>
          ))}
        </div>
      </div>

      {/* L4-02 : « Appeler » compose le numéro et ouvre la fenêtre « Résultat de l'appel » (remplace « Appel sans
          réponse », qui en est devenu une issue) ; le compte des appels sans réponse repart à zéro après un appel rejoint. */}
      <div>
        <p className="mb-2 text-xs font-medium text-muted-foreground uppercase tracking-wide">Appels</p>
        <div className="flex flex-wrap items-center gap-2">
          {appel ? <BoutonAppeler lead={appel} variant="outline" /> : <span className="text-xs text-muted-foreground">Aucun numéro de téléphone</span>}
          <span className="text-xs text-muted-foreground">{appels ? libelleAppels(appels) : "Aucun appel sans réponse"}</span>
        </div>
      </div>

      {/* Plan de suivi (2026-12-05) : prochain pas, envois faits et prévus, tâches ; « Aucun suivi prévu » sinon. */}
      <PlanSuiviCarte
        leadId={leadId}
        plan={plan}
        automatismes={[
          ...(botActif ? [`${NomAssistant(operatrice)} répond automatiquement aux textos`] : []),
          ...botsSociaux.filter((b) => b.botActif).map((b) => `Le bot répond automatiquement sur ${b.canal}`),
        ]}
        occupe={pending || uploading}
        onArreter={handleArret}
        onDemarrer={handleSuivi}
        onClasser={handleStage}
      />

      <ChoixRappel
        stage={etapeDate}
        onAnnuler={() => setEtapeDate(null)}
        onConfirmer={(d) => {
          const s = etapeDate;
          setEtapeDate(null);
          if (s) deplacer(s, d);
        }}
      />
      <ChoixPerdu
        ouvert={demandePerdu}
        onAnnuler={() => setDemandePerdu(false)}
        onConfirmer={(p) => {
          setDemandePerdu(false);
          deplacer("PERDU", undefined, p);
        }}
      />
      <ChoixRdv
        ouvert={demandeRdv}
        hasEmail={hasEmail}
        defaultEndroit={defaultEndroit ?? ""}
        onAnnuler={() => setDemandeRdv(false)}
        onConfirmer={(r) => {
          setDemandeRdv(false);
          deplacer("RDV_BOOKE", undefined, undefined, r);
        }}
      />

      {/* Rendez-vous */}
      <AjouterRdvDialog
        leadId={leadId}
        currentRdvAt={currentRdvAt}
        currentRdvType={currentRdvType}
        hasEmail={hasEmail}
        defaultEndroit={defaultEndroit}
        signature={signature}
      />

      {/* Dialog PDF soumission */}
      <Dialog open={showPdfDialog} onOpenChange={setShowPdfDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Passer en Soumission</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Vous pouvez joindre votre PDF de soumission ou passer sans document.
            </p>
            <div className="space-y-2">
              <Label>PDF de soumission (optionnel)</Label>
              <Input ref={fileRef} type="file" accept="application/pdf" />
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm transition-colors hover:bg-muted/40">
              <input
                type="checkbox"
                checked={envoyerAuClient}
                onChange={(e) => setEnvoyerAuClient(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
              />
              <span>
                <span className="font-medium">Envoyer au client tout de suite</span>
                <span className="block text-xs text-muted-foreground">
                  Courriel avec le PDF joint + texto de notification, et les suivis
                  automatiques (J+2, J+5, J+10) démarrent.
                </span>
              </span>
            </label>
          </div>
          <DialogFooter className="flex gap-2 sm:gap-0">
            <Button variant="outline" onClick={handleSoumissionSansPdf} disabled={uploading}>
              Sans PDF
            </Button>
            <Button onClick={handleSoumissionAvecPdf} disabled={uploading} className="gap-2">
              <Upload className="h-4 w-4" /> {uploading ? "Envoi…" : "Avec PDF"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
