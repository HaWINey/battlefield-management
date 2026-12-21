"use client";

/**
 * L4-02 / L4-03 / L4-04 — Fenêtre « Résultat de l'appel », bandeau « RDV : comment ça s'est passé ? » et carte
 * « Envoyer un texto ? ». Utilisable au téléphone d'une main : gros boutons (48 px), une colonne au téléphone, deux sur
 * ordinateur ; chaque issue fait l'étape suivante d'un geste (actions leads.resultatAppel / leads.resultatRdv) et un
 * toast dit ce qui a été fait. Les erreurs restent DANS la fenêtre.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { LeadStage } from "@prisma/client";
import { CalendarCheck, CalendarClock, CheckCircle2, ClipboardList, PhoneMissed, PhoneOff, ThumbsDown, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { resultatAppel, resultatRdv, updateLeadRdv } from "@/app/(app)/leads/actions";
import { sendLeadMessage, planifierEnvoiLeadAction } from "@/app/(app)/conversations/actions";
import { ChoixRdv, type RdvChoisi } from "@/app/(app)/leads/choix-rdv";
import { ChoixRappel } from "@/app/(app)/leads/choix-rappel";
import { ChoixPerdu } from "@/app/(app)/leads/choix-perdu";
import type { IssueAppel } from "@/lib/leads/appels";
import type { InfoPerte } from "@/lib/leads/perdu";
import { leadStageLabel } from "@/lib/labels";
import { telephoneAffiche } from "@/lib/telephone-affiche";
import { formatDateTime } from "@/lib/utils";
import { peutProposerTexto, prochainNeufHeures, texteEssaiAppel, texteRepriseRdv, textoPartMaintenant } from "@/lib/leads/modeles-texto";
import type { GenreRdv } from "@/lib/leads/rdv-types";

/** Ce que la fenêtre doit savoir du lead (préparé par la fiche, côté serveur). */
export interface LeadAppel {
  id: string;
  nom: string;
  telephone: string;
  etape: LeadStage;
  /** Appels sans réponse de suite (depuis le dernier appel rejoint). */
  appelsSansReponse: number;
  prenom: string;
  typeTravaux: string | null;
  signature: string;
  optOut: boolean;
  /** Dernier texto parti au lead (ISO) : pas de nouveau texto proposé dans les 24 h. */
  dernierTextoSortant: string | null;
  hasEmail: boolean;
  defaultEndroit: string;
}

const NOTE_MAX = 300;
const gros = "h-12 w-full justify-start gap-2 text-left text-sm";

function ordinal(n: number): string {
  return n === 1 ? "1re" : `${n}e`;
}

/** Carte « Envoyer un texto ? » (L4-04) : texte modifiable ; après 20 h, planifié à 9 h. */
function CarteTexto({ leadId, texteInitial, onFini }: { leadId: string; texteInitial: string; onFini: () => void }) {
  const [texte, setTexte] = useState(texteInitial);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const maintenant = textoPartMaintenant();
  const neuf = prochainNeufHeures();

  function envoyer() {
    setErreur(null);
    start(async () => {
      const r = await sendLeadMessage(leadId, texte);
      if (!r.ok) return setErreur(r.error ?? "Texto non envoyé.");
      toast.success("Texto envoyé");
      onFini();
    });
  }
  function planifier() {
    setErreur(null);
    start(async () => {
      const r = await planifierEnvoiLeadAction(leadId, { canal: "SMS", texte, quand: neuf.quand });
      if (!r.ok) return setErreur(r.error ?? "Texto non planifié.");
      toast.success(`Texto planifié à 9 h${neuf.demain ? " demain" : ""}`);
      onFini();
    });
  }

  return (
    <div className="space-y-3 rounded-md border p-3">
      <p className="text-sm font-medium">Envoyer un texto ?</p>
      <Textarea value={texte} onChange={(e) => setTexte(e.target.value)} rows={4} aria-label="Texte du texto" />
      {erreur && <p className="text-sm text-destructive">{erreur}</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {maintenant ? (
          <>
            <Button type="button" className="h-12" disabled={pending || !texte.trim()} onClick={envoyer}>{pending ? "Envoi…" : "Envoyer"}</Button>
            <Button type="button" variant="outline" className="h-12" disabled={pending || !texte.trim()} onClick={planifier}>
              Plus tard (9 h{neuf.demain ? " demain" : ""})
            </Button>
          </>
        ) : (
          <Button type="button" className="h-12" disabled={pending || !texte.trim()} onClick={planifier}>{pending ? "Planification…" : "Planifier à 9 h"}</Button>
        )}
        <Button type="button" variant="ghost" className="h-12" disabled={pending} onClick={onFini}>Non merci</Button>
      </div>
    </div>
  );
}

/** Fenêtre « Résultat de l'appel ». `enCours` : ouverte au clic sur ordinateur, pendant l'appel. */
/** `onEnregistre` (L4-07, file du jour) : appelé après chaque résultat enregistré, avant la carte texto éventuelle. */
export function ResultatAppel({ lead, ouvert, enCours = false, onFermer, onEnregistre }: { lead: LeadAppel; ouvert: boolean; enCours?: boolean; onFermer: () => void; onEnregistre?: (issue: IssueAppel) => void }) {
  const router = useRouter();
  const [etape, setEtape] = useState<"choix" | "rdv" | "rappel" | "perdu" | "texto">("choix");
  const [note, setNote] = useState("");
  const [vocal, setVocal] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [issueEnCours, setIssueEnCours] = useState<IssueAppel | null>(null);
  const [, start] = useTransition();
  const occupe = issueEnCours !== null;

  function fermer() {
    setEtape("choix");
    setNote("");
    setVocal(false);
    setErreur(null);
    onFermer();
  }

  function enregistrer(issue: IssueAppel, extra: { rdv?: RdvChoisi; rappelLe?: string; perdu?: InfoPerte } = {}) {
    setEtape("choix");
    setErreur(null);
    setIssueEnCours(issue);
    start(async () => {
      const r = await resultatAppel(lead.id, issue, { note, vocal: issue === "SANS_REPONSE" && vocal, ...extra });
      setIssueEnCours(null);
      if (!r.ok) {
        setErreur(r.error ?? "Erreur");
        return;
      }
      const etapeApres = r.etape ? leadStageLabel[r.etape] : null;
      const messages: Record<IssueAppel, string> = {
        SANS_REPONSE: `Appel sans réponse noté (${r.appels ?? 1} de suite)`,
        RDV: "Rendez-vous pris et mis à l'horaire",
        SOUMISSION_A_FAIRE: "Client rejoint : étape « Soumission à faire »",
        RAPPEL: `Client rejoint : à rappeler${etapeApres ? ` (étape « ${etapeApres} »)` : ""}, tâche de rappel créée`,
        PERDU: "Client pas intéressé : lead classé perdu",
        MAUVAIS_NUMERO: "Mauvais numéro noté : tâche « Trouver le bon numéro » créée",
      };
      toast.success(messages[issue]);
      onEnregistre?.(issue);
      router.refresh();
      if (issue === "SANS_REPONSE" && peutProposerTexto({ optOut: lead.optOut, aTelephone: !!lead.telephone, dernierTextoSortant: lead.dernierTextoSortant })) {
        setEtape("texto");
        return;
      }
      fermer();
    });
  }

  const libelle = (issue: IssueAppel, texte: string) => (issueEnCours === issue ? `${texte} · Enregistrement…` : texte);
  const tentative = lead.appelsSansReponse > 0 ? ` · ${ordinal(lead.appelsSansReponse + 1)} tentative` : "";

  return (
    <>
      <Dialog open={ouvert && (etape === "choix" || etape === "texto")} onOpenChange={(o) => !o && !occupe && fermer()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Résultat de l&apos;appel · {lead.nom}</DialogTitle>
            <DialogDescription>
              {telephoneAffiche(lead.telephone)} · {leadStageLabel[lead.etape]}
              {tentative}
            </DialogDescription>
          </DialogHeader>
          {enCours && etape === "choix" && (
            <p className="rounded-md bg-muted px-3 py-2 text-sm">Appel en cours avec {lead.nom} — note le résultat quand tu raccroches.</p>
          )}
          {erreur && <p className="rounded-md border border-destructive-bord bg-destructive-doux px-3 py-2 text-sm text-destructive">{erreur}</p>}

          {etape === "texto" ? (
            <CarteTexto
              leadId={lead.id}
              texteInitial={texteEssaiAppel({ prenom: lead.prenom, typeTravaux: lead.typeTravaux, signature: lead.signature })}
              onFini={fermer}
            />
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Button type="button" variant="outline" className={gros} disabled={occupe} onClick={() => enregistrer("SANS_REPONSE")}>
                    <PhoneMissed className="h-5 w-5 shrink-0" /> {libelle("SANS_REPONSE", "Pas répondu")}
                  </Button>
                  <label className="flex cursor-pointer items-center gap-2 px-1 text-xs text-muted-foreground">
                    <input type="checkbox" checked={vocal} onChange={(e) => setVocal(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" />
                    J&apos;ai laissé un message vocal
                  </label>
                </div>
                <Button type="button" variant="outline" className={gros} disabled={occupe} onClick={() => setEtape("rdv")}>
                  <CalendarCheck className="h-5 w-5 shrink-0" /> {libelle("RDV", "Rejoint : RDV pris")}
                </Button>
                <Button type="button" variant="outline" className={gros} disabled={occupe} onClick={() => enregistrer("SOUMISSION_A_FAIRE")}>
                  <ClipboardList className="h-5 w-5 shrink-0" /> {libelle("SOUMISSION_A_FAIRE", "Rejoint : visite / soumission à faire")}
                </Button>
                <Button type="button" variant="outline" className={gros} disabled={occupe} onClick={() => setEtape("rappel")}>
                  <CalendarClock className="h-5 w-5 shrink-0" /> {libelle("RAPPEL", "Rejoint : rappeler plus tard")}
                </Button>
                <Button type="button" variant="outline" className={gros} disabled={occupe} onClick={() => setEtape("perdu")}>
                  <ThumbsDown className="h-5 w-5 shrink-0" /> {libelle("PERDU", "Pas intéressé")}
                </Button>
                <Button type="button" variant="outline" className={gros} disabled={occupe} onClick={() => enregistrer("MAUVAIS_NUMERO")}>
                  <PhoneOff className="h-5 w-5 shrink-0" /> {libelle("MAUVAIS_NUMERO", "Mauvais numéro")}
                </Button>
              </div>
              <div className="space-y-1">
                <label htmlFor="note-appel" className="text-xs font-medium text-muted-foreground">Note de l&apos;appel (facultative)</label>
                <Textarea id="note-appel" value={note} maxLength={NOTE_MAX} rows={2} onChange={(e) => setNote(e.target.value)} placeholder="Ce qui s'est dit" />
              </div>
              <button type="button" className="text-xs text-muted-foreground underline-offset-2 hover:underline" disabled={occupe} onClick={fermer}>
                Fermer sans noter
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ChoixRdv
        ouvert={ouvert && etape === "rdv"}
        nom={lead.nom}
        leadId={lead.id}
        titre="Rejoint : RDV pris"
        hasEmail={lead.hasEmail}
        defaultEndroit={lead.defaultEndroit}
        onAnnuler={() => setEtape("choix")}
        onConfirmer={(rdv) => enregistrer("RDV", { rdv })}
      />
      <ChoixRappel
        stage={ouvert && etape === "rappel" ? "A_RELANCER" : null}
        nom={lead.nom}
        onAnnuler={() => setEtape("choix")}
        onConfirmer={(rappelLe) => enregistrer("RAPPEL", { rappelLe })}
      />
      <ChoixPerdu ouvert={ouvert && etape === "perdu"} nom={lead.nom} onAnnuler={() => setEtape("choix")} onConfirmer={(perdu) => enregistrer("PERDU", { perdu })} />
    </>
  );
}

/**
 * L4-03 — Bandeau de la fiche quand l'heure du RDV est passée et que le lead est encore à « RDV booké » :
 * Fait (pour un appel : « Visite à planifier » ou « Soumission à faire ») / Client absent / Reporter.
 */
export function BandeauRdvPasse({ lead, genre, quand }: { lead: LeadAppel; genre: GenreRdv; quand: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const [choixFait, setChoixFait] = useState(false);
  const [fenetre, setFenetre] = useState<"visite" | "reporter" | "absent" | "creneau" | null>(null);

  function apres(message: string) {
    toast.success(message);
    router.refresh();
  }

  function fait(suite: "SOUMISSION_A_FAIRE" | "VISITE", rdv?: RdvChoisi) {
    setErreur(null);
    start(async () => {
      const r = await resultatRdv(lead.id, "FAIT", { suite, rdv: rdv ?? null });
      if (!r.ok) return setErreur(r.error ?? "Erreur");
      setFenetre(null);
      apres(suite === "VISITE" ? "RDV fait : visite mise à l'horaire" : "RDV fait : étape « Soumission à faire »");
    });
  }
  function absent() {
    setErreur(null);
    start(async () => {
      const r = await resultatRdv(lead.id, "ABSENT");
      if (!r.ok) return setErreur(r.error ?? "Erreur");
      toast.success("Client absent noté : la date quitte la fiche");
      // La fiche est rafraîchie à la fermeture de la fenêtre (le bandeau disparaît alors).
      setFenetre("absent");
    });
  }
  function reporter(rdv: RdvChoisi) {
    setErreur(null);
    start(async () => {
      const r = await resultatRdv(lead.id, "REPORTER", { rdv });
      if (!r.ok) return setErreur(r.error ?? "Erreur");
      setFenetre(null);
      apres("RDV reporté à la nouvelle date");
    });
  }
  function nouveauCreneau(rdv: RdvChoisi) {
    setErreur(null);
    start(async () => {
      const r = await updateLeadRdv(lead.id, rdv.quand, { type: rdv.type, endroit: rdv.endroit, envoyerConfirmation: rdv.envoyerConfirmation });
      if (!r.ok) {
        setFenetre("absent");
        return setErreur(r.error ?? "Erreur");
      }
      setFenetre(null);
      apres("Nouveau rendez-vous mis à l'horaire");
    });
  }
  function fermerAbsent() {
    setFenetre(null);
    router.refresh();
  }

  const texto = peutProposerTexto({ optOut: lead.optOut, aTelephone: !!lead.telephone, dernierTextoSortant: lead.dernierTextoSortant });

  return (
    <div className="mb-4 space-y-3 rounded-md border border-primary/30 bg-primary/5 px-4 py-3">
      <p className="text-sm font-medium">
        RDV {genre === "Appel" ? "d'appel" : "de visite"} du {formatDateTime(quand)} : comment ça s&apos;est passé ?
      </p>
      {erreur && fenetre !== "absent" && <p className="text-sm text-destructive">{erreur}</p>}
      {choixFait ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Button type="button" className="h-12" disabled={pending} onClick={() => setFenetre("visite")}>Visite à planifier</Button>
          <Button type="button" className="h-12" disabled={pending} onClick={() => fait("SOUMISSION_A_FAIRE")}>Soumission à faire</Button>
          <Button type="button" variant="ghost" className="h-12" disabled={pending} onClick={() => setChoixFait(false)}>Retour</Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Button type="button" className="h-12 gap-2" disabled={pending} onClick={() => (genre === "Appel" ? setChoixFait(true) : fait("SOUMISSION_A_FAIRE"))}>
            <CheckCircle2 className="h-5 w-5" /> Fait
          </Button>
          <Button type="button" variant="outline" className="h-12 gap-2" disabled={pending} onClick={absent}>
            <UserX className="h-5 w-5" /> Client absent
          </Button>
          <Button type="button" variant="outline" className="h-12 gap-2" disabled={pending} onClick={() => setFenetre("reporter")}>
            <CalendarClock className="h-5 w-5" /> Reporter
          </Button>
        </div>
      )}

      <ChoixRdv
        ouvert={fenetre === "visite"}
        nom={lead.nom}
        leadId={lead.id}
        titre="Visite à planifier"
        genreDefaut="Visite"
        hasEmail={lead.hasEmail}
        defaultEndroit={lead.defaultEndroit}
        onAnnuler={() => setFenetre(null)}
        onConfirmer={(rdv) => fait("VISITE", rdv)}
      />
      <ChoixRdv
        ouvert={fenetre === "reporter"}
        nom={lead.nom}
        leadId={lead.id}
        titre="Reporter le RDV"
        genreDefaut={genre}
        defaultEndroit={lead.defaultEndroit}
        action="Reporter"
        onAnnuler={() => setFenetre(null)}
        onConfirmer={reporter}
      />
      <ChoixRdv
        ouvert={fenetre === "creneau"}
        nom={lead.nom}
        leadId={lead.id}
        titre="Nouveau créneau"
        genreDefaut={genre}
        hasEmail={lead.hasEmail}
        defaultEndroit={lead.defaultEndroit}
        onAnnuler={() => setFenetre("absent")}
        onConfirmer={nouveauCreneau}
      />
      <Dialog open={fenetre === "absent"} onOpenChange={(o) => !o && !pending && fermerAbsent()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Client absent · {lead.nom}</DialogTitle>
            <DialogDescription>Le lead reste à « {leadStageLabel[lead.etape]} ». Proposer un nouveau créneau ?</DialogDescription>
          </DialogHeader>
          {erreur && <p className="rounded-md border border-destructive-bord bg-destructive-doux px-3 py-2 text-sm text-destructive">{erreur}</p>}
          <Button type="button" className="h-12 gap-2" disabled={pending} onClick={() => setFenetre("creneau")}>
            <CalendarCheck className="h-5 w-5" /> Nouveau créneau
          </Button>
          {texto && <CarteTexto leadId={lead.id} texteInitial={texteRepriseRdv({ prenom: lead.prenom, signature: lead.signature })} onFini={fermerAbsent} />}
          {!texto && (
            <Button type="button" variant="ghost" className="h-12" onClick={fermerAbsent}>Fermer</Button>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
