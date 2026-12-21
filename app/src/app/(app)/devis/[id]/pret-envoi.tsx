"use client";
/**
 * L4-10 — Panneau « Prêt à envoyer » de la fiche d'une soumission en BROUILLON : ce qui manque avant l'envoi (document,
 * contrat, garantie, modalités de paiement, destinataires, lien de signature), chaque manque avec son bouton pour le
 * régler sur place (tiroir à droite), puis l'aperçu du message et « Envoyer ». L'état vient de
 * lib/soumissions/pret-envoi.ts ; l'envoi est l'action EXISTANTE sendQuoteToClient (mêmes gardes : contrat validé exigé
 * avant le premier envoi, lien de signature inclus, aucun prix dans le message). Le panneau ne fait que les montrer AVANT
 * le clic. Confirmation qui nomme le client et les canaux, sans délai d'annulation (question 7 du plan non tranchée).
 */
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { CheckCircle2, CircleDot, ExternalLink, FileText, OctagonX, RefreshCw, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Encadre } from "@/components/ui/encadre";
import { confirmer } from "@/components/ui/confirmation";
import { Tiroir, FermerTiroir } from "@/components/ui/tiroir";
import { cn } from "@/lib/utils";
import { sendQuoteToClient } from "@/lib/actions/send-quote";
import { MODALITES_PAIEMENT, texteModalite } from "@/lib/soumission-versements";
import { telephoneAffiche } from "@/lib/telephone-affiche";
import type { CleEtape, EtatEtape, EtatPretEnvoi } from "@/lib/soumissions/pret-envoi";
import { regenererSoumissionDevis } from "../actions";
import { ApercuEnvoi, type DonneesApercuEnvoi } from "./courriel/apercu-envoi";

const PASTILLE: Record<EtatEtape, { Icone: typeof CheckCircle2; cls: string; libelle: string }> = {
  ok: { Icone: CheckCircle2, cls: "text-success", libelle: "Fait" },
  a_faire: { Icone: CircleDot, cls: "text-warning", libelle: "À faire" },
  bloquant: { Icone: OctagonX, cls: "text-destructive", libelle: "Bloquant" },
};

type Volet = "contrat" | "apercu" | null;

export interface PretEnvoiProps {
  quoteId: string;
  numero: string;
  etat: EtatPretEnvoi;
  destinataire: { nom: string; email: string | null; phone: string | null };
  /** Textos configurés et numéro non désabonné : la case texto peut se cocher. */
  textoPossible: boolean;
  apercu: DonneesApercuEnvoi;
  /** Onglet Contrat rendu par le serveur (null = entreprise sans contrat ou erreur). */
  contrat: ReactNode | null;
  /** Raison qui empêche de regénérer (null = permis). */
  refusRegeneration: string | null;
  /** Fiche où corriger les coordonnées (client, sinon lead). */
  lienCoordonnees: string | null;
  /** Arrivée depuis l'estimation (?envoi=1) : le panneau est amené à l'écran. */
  focus?: boolean;
}

export function PretEnvoi({ quoteId, numero, etat, destinataire, textoPossible, apercu, contrat, refusRegeneration, lienCoordonnees, focus }: PretEnvoiProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [volet, setVolet] = useState<Volet>(null);
  const [courriel, setCourriel] = useState(etat.canaux.courriel);
  const [texto, setTexto] = useState(etat.canaux.texto);
  const [modalite, setModalite] = useState<string>("");
  const ref = useRef<HTMLElement>(null);

  // Les canaux suivent l'état recalculé (coordonnées ajoutées, désabonnement) après un rafraîchissement.
  useEffect(() => { setCourriel(etat.canaux.courriel); setTexto(etat.canaux.texto); }, [etat.canaux.courriel, etat.canaux.texto]);
  useEffect(() => { if (focus) ref.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, [focus]);

  const aucunCanal = !courriel && !texto;
  const raisons = [...etat.bloquants, ...(etat.pret && aucunCanal ? ["Cochez au moins un canal (courriel ou texto)."] : [])];
  const peutEnvoyer = raisons.length === 0 && !pending;

  function regenerer(choix: { versements?: number[] } = {}) {
    start(async () => {
      const r = await regenererSoumissionDevis(quoteId, choix);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      for (const a of r.avertissements ?? []) toast.warning(a);
      toast.success(`${numero} régénérée : relisez le PDF.`);
      router.refresh();
    });
  }

  async function envoyer() {
    const canaux = [
      courriel && destinataire.email ? `courriel (${destinataire.email})` : null,
      texto && destinataire.phone ? `texto (${telephoneAffiche(destinataire.phone)})` : null,
    ].filter(Boolean).join(" et ");
    const ok = await confirmer({
      titre: `Envoyer ${numero} à ${destinataire.nom} ?`,
      message: `Par ${canaux}. Le lien de signature est inclus ; aucun prix dans le message.`,
      action: "Envoyer",
    });
    if (!ok) return;
    start(async () => {
      const res = await sendQuoteToClient(quoteId, { viaEmail: courriel, viaSms: texto });
      if (!res.ok) { toast.error(res.error ?? "Erreur d'envoi"); return; }
      const partis = [res.emailSent && "courriel", res.smsSent && "texto"].filter(Boolean).join(" + ");
      toast.success(`${numero} envoyée au client (${partis})`);
      if (res.error) toast.warning(res.error);
      router.refresh();
    });
  }

  function boutons(cle: CleEtape): ReactNode {
    switch (cle) {
      case "document":
        return (
          <>
            <a href={`/api/export/devis/${quoteId}`} target="_blank" rel="noreferrer">
              <Button type="button" size="sm" variant="outline" className="gap-1.5"><FileText className="h-4 w-4" /> Voir le PDF</Button>
            </a>
            <Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={pending || !!refusRegeneration} title={refusRegeneration ?? "Refait le PDF (même numéro, même lien de signature). Rien n'est envoyé."} onClick={() => regenerer()}>
              <RefreshCw className="h-4 w-4" /> Regénérer
            </Button>
          </>
        );
      case "contrat":
      case "garantie":
        return contrat ? <Button type="button" size="sm" variant="outline" onClick={() => setVolet("contrat")}>{cle === "contrat" ? "Ouvrir le contrat" : "Voir les garanties"}</Button> : null;
      case "paiement":
        return refusRegeneration ? null : (
          <span className="flex flex-wrap items-center gap-1.5">
            <select aria-label="Modalités de paiement" className="h-8 rounded-md border bg-background px-2 text-sm" value={modalite} onChange={(e) => setModalite(e.target.value)} disabled={pending}>
              <option value="">Changer…</option>
              {MODALITES_PAIEMENT.map((m) => <option key={texteModalite(m)} value={texteModalite(m)}>{texteModalite(m)}</option>)}
            </select>
            {modalite && (
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => regenerer({ versements: modalite.split(" / ").map(Number) })}>Appliquer et regénérer</Button>
            )}
          </span>
        );
      case "destinataires":
        return (
          <>
            <Button type="button" size="sm" variant="outline" onClick={() => setVolet("apercu")}>Voir le message</Button>
            {lienCoordonnees && (
              <Link href={lienCoordonnees}><Button type="button" size="sm" variant="ghost">Modifier les coordonnées</Button></Link>
            )}
          </>
        );
      case "lien":
        return (
          <a href={apercu.lien} target="_blank" rel="noreferrer" title="Votre ouverture n'est pas comptée (connecté au CRM)">
            <Button type="button" size="sm" variant="ghost" className="gap-1.5"><ExternalLink className="h-4 w-4" /> Page du client</Button>
          </a>
        );
    }
  }

  return (
    <section ref={ref} id="pret-envoi" className={cn("mb-4 rounded-lg border bg-card p-4", focus && "ring-2 ring-primary/40")} data-pret-envoi aria-labelledby="pret-envoi-titre">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="pret-envoi-titre" className="text-base font-semibold">Prêt à envoyer ?</h2>
        <p className="text-sm text-muted-foreground">
          {etat.pret ? "Rien ne bloque l'envoi." : `${etat.bloquants.length} point${etat.bloquants.length > 1 ? "s" : ""} à régler avant l'envoi.`}
        </p>
      </div>

      <ol className="divide-y rounded-md border">
        {etat.etapes.map((e) => {
          const { Icone, cls, libelle } = PASTILLE[e.etat];
          return (
            <li key={e.cle} className="flex flex-wrap items-start gap-3 px-3 py-2.5 text-sm" data-etape={e.cle} data-etat={e.etat}>
              <Icone className={cn("mt-0.5 h-4 w-4 shrink-0", cls)} aria-label={libelle} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{e.titre}</p>
                <p className="text-muted-foreground">{e.phrase}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">{boutons(e.cle)}</div>
            </li>
          );
        })}
      </ol>

      <div className="mt-4 flex flex-wrap items-center gap-4 text-sm">
        <label className={cn("flex items-center gap-2", !destinataire.email && "opacity-60")}>
          <input type="checkbox" checked={courriel} disabled={!destinataire.email || pending} onChange={(e) => setCourriel(e.target.checked)} />
          Courriel
        </label>
        <label className={cn("flex items-center gap-2", !textoPossible && "opacity-60")}>
          <input type="checkbox" checked={texto} disabled={!textoPossible || pending} onChange={(e) => setTexto(e.target.checked)} />
          Texto
        </label>
        <Button type="button" size="sm" variant="ghost" onClick={() => setVolet("apercu")}>Aperçu du message</Button>
        <Button type="button" className="ml-auto gap-2" disabled={!peutEnvoyer} onClick={envoyer} data-envoyer-soumission>
          <Send className="h-4 w-4" /> {pending ? "Envoi…" : "Envoyer la soumission"}
        </Button>
      </div>
      {raisons.length > 0 && (
        <Encadre ton="warning" className="mt-3" titre="L'envoi attend :" data-raisons-envoi>
          <ul className="list-disc pl-4">
            {raisons.map((r) => <li key={r}>{r}</li>)}
          </ul>
        </Encadre>
      )}

      <Tiroir
        ouvert={volet !== null}
        surChangement={(o) => { if (!o) setVolet(null); }}
        titre={volet === "contrat" ? `Contrat de ${numero}` : `Message envoyé avec ${numero}`}
        classePanneau="left-auto right-0 w-full max-w-full overflow-y-auto sm:w-[46rem] data-[state=open]:slide-in-from-right"
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="font-semibold">{volet === "contrat" ? `Contrat et garantie — ${numero}` : `Aperçu du message — ${numero}`}</p>
          <FermerTiroir asChild>
            <Button type="button" size="sm" variant="ghost" aria-label="Fermer"><X className="h-4 w-4" /></Button>
          </FermerTiroir>
        </div>
        <div className="flex-1 p-4">
          {volet === "contrat" && contrat}
          {volet === "apercu" && <ApercuEnvoi d={apercu} courriel={courriel || !texto} texto={texto} />}
        </div>
      </Tiroir>
    </section>
  );
}
