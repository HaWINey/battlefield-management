"use client";

/**
 * Module 16 — onglet « Démarrage » de la fiche projet : état du plan, date de début, dépôt, courriel de confirmation,
 * et les gestes (démarrer avec aperçu, régénérer avec diff, changer la date, dépôt reçu, demandes d'envoi au client).
 * Aucun envoi au client ne part d'ici : « Renvoyer » et « Rappeler » créent une demande d'approbation.
 */
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, Eye, Loader2, Mail, PiggyBank, Play, RefreshCw } from "lucide-react";
import type { PlanProjet } from "@/lib/projects/lecture";
import type { DonneesDemarrage, ResumeDemarrage } from "@/lib/projects/start";
import type { Apercu } from "@/lib/projects/envoi-confirmation";
import type { DiffPlan } from "@/lib/projects/regenerer";
import { changerDateDebutProjet, demanderEnvoiClient, demarrerProjet, marquerDepot, regenererPlan } from "@/app/(app)/projets/demarrage-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { formatCAD, formatDateTime } from "@/lib/utils";
import {
  LIBELLE_ACTION_DIFF, LIBELLE_COURRIEL, LIBELLE_MODE_ACHAT, LIBELLE_MODE_EQUIPEMENT, LIBELLE_TYPE_DIFF,
  erreurDe, fmtJour, fmtPeriode, fmtQuantite,
} from "./libelles";
import { confirmer as demanderConfirmation } from "@/components/ui/confirmation";

const MESSAGE_APPROBATION = "Demande créée : l'envoi part après approbation dans Réglages → Approbations.";

export function OngletDemarrage({ projectId, plan, peutModifier, showFinance, aujourdhui }: {
  projectId: string;
  plan: PlanProjet;
  /** Rôles qui écrivent sur les projets (actions du module). */
  peutModifier: boolean;
  /** Montants (dépôt, prix, courriel qui contient les montants) : rôles qui voient déjà les finances du projet. */
  showFinance: boolean;
  /** Jour de Québec (AAAA-MM-JJ), lu par le serveur. */
  aujourdhui: string;
}) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [dialogue, setDialogue] = useState<null | "demarrer" | "regenerer" | "date" | "courriel">(null);
  const d = plan.demarrage;

  const demander = (type: "confirmation" | "depot") =>
    demarrer(async () => {
      const r = await demanderEnvoiClient(projectId, type);
      const e = erreurDe(r);
      if (e) return void toast.error(e);
      toast.success(MESSAGE_APPROBATION);
      router.refresh();
    });

  const depotRecu = async () => {
    if (!(await demanderConfirmation("Confirmer que le dépôt est reçu ?"))) return;
    demarrer(async () => {
      const r = await marquerDepot(projectId);
      const e = erreurDe(r);
      if (e) return void toast.error(e);
      toast.success("Dépôt marqué reçu.");
      router.refresh();
    });
  };

  if (!d) {
    return (
      <Card>
        <CardContent className="space-y-3 pt-6">
          {plan.soumissionAcceptee ? (
            <>
              <p className="text-sm">
                Le plan de ce projet n&apos;est pas encore généré. La soumission acceptée{" "}
                <Link href={`/devis/${plan.soumissionAcceptee.id}`} className="font-medium text-primary hover:underline">{plan.soumissionAcceptee.numero}</Link>{" "}
                peut produire les tâches datées, la liste d&apos;achat, l&apos;équipement et les tâches administratives.
              </p>
              {peutModifier && (
                <Button size="sm" onClick={() => setDialogue("demarrer")} data-demarrer-projet>
                  <Play className="h-4 w-4" /> Démarrer le projet
                </Button>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Aucune soumission acceptée sur ce projet : le plan se génère à la signature d&apos;une soumission.
            </p>
          )}
          {dialogue === "demarrer" && (
            <DialogueDemarrer projectId={projectId} showFinance={showFinance} onClose={() => setDialogue(null)} />
          )}
        </CardContent>
      </Card>
    );
  }

  const resume = (d.resume ?? null) as Partial<ResumeDemarrage> | null;
  const depotEnRetard = d.depot.montant != null && !d.depot.recuLe && !!d.depot.dateLimite && d.depot.dateLimite < aujourdhui;
  const depotAttendu = d.depot.montant != null && !d.depot.recuLe;

  return (
    <Card data-onglet-demarrage>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          Plan du projet
          <span className="text-xs font-normal text-muted-foreground">
            généré le {formatDateTime(d.genereLe)}
            {d.regenereLe ? ` · régénéré le ${formatDateTime(d.regenereLe)}` : ""}
            {plan.soumissionAcceptee ? " · soumission " : ""}
            {plan.soumissionAcceptee && <Link href={`/devis/${plan.soumissionAcceptee.id}`} className="text-primary hover:underline">{plan.soumissionAcceptee.numero}</Link>}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">Date de début</dt>
            <dd className="mt-0.5 font-medium">
              {fmtJour(d.dateDebutPrevue, "long")}{" "}
              {d.dateDebutStatut === "CONFIRMEE" ? <Badge variant="success">confirmée</Badge> : <Badge variant="warning">à confirmer</Badge>}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Durée et fin prévue</dt>
            <dd className="mt-0.5 font-medium">
              {d.joursOuvrables != null ? `${d.joursOuvrables} jour${d.joursOuvrables > 1 ? "s" : ""} ouvrable${d.joursOuvrables > 1 ? "s" : ""}` : "—"}
              <span className="block text-xs font-normal text-muted-foreground">fin le {fmtJour(d.dateFinPrevue, "long")}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Dépôt</dt>
            <dd className="mt-0.5 font-medium" data-depot>
              {d.depot.montant == null ? (
                <span className="font-normal text-muted-foreground">Aucun dépôt prévu à la soumission</span>
              ) : d.depot.recuLe ? (
                <>
                  <Badge variant="success">reçu</Badge> <span className="text-xs font-normal text-muted-foreground">le {formatDateTime(d.depot.recuLe)}</span>
                  {showFinance && <span className="block">{formatCAD(d.depot.montant)}</span>}
                </>
              ) : (
                <>
                  <Badge variant={depotEnRetard ? "destructive" : "warning"}>{depotEnRetard ? "en retard" : "attendu"}</Badge>
                  {showFinance && <span className="ml-1">{formatCAD(d.depot.montant)}</span>}
                  <span className={`block text-xs font-normal ${depotEnRetard ? "text-destructive" : "text-muted-foreground"}`}>d&apos;ici le {fmtJour(d.depot.dateLimite, "long")}</span>
                </>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Courriel de confirmation</dt>
            <dd className="mt-0.5 font-medium">
              <Badge variant={d.courriel.statut === "ENVOYE" ? "success" : d.courriel.statut === "ECHEC" ? "destructive" : d.courriel.statut === "EN_ATTENTE_APPROBATION" ? "warning" : "muted"}>
                {LIBELLE_COURRIEL[d.courriel.statut] ?? d.courriel.statut}
              </Badge>
              {(d.courriel.le || d.courriel.a) && (
                <span className="block text-xs font-normal text-muted-foreground">
                  {d.courriel.le ? `le ${formatDateTime(d.courriel.le)}` : ""}{d.courriel.le && d.courriel.a ? " · " : ""}{d.courriel.a ? `à ${d.courriel.a}` : ""}
                </span>
              )}
            </dd>
          </div>
        </dl>

        {d.optionsRetenues.length > 0 && (
          <p className="text-sm text-muted-foreground">Option{d.optionsRetenues.length > 1 ? "s" : ""} retenue{d.optionsRetenues.length > 1 ? "s" : ""} : n° {d.optionsRetenues.join(", ")}</p>
        )}

        {resume && (
          <p className="text-sm" data-resume-demarrage>
            {[
              resume.taches != null && `${resume.taches} tâche${resume.taches > 1 ? "s" : ""}`,
              resume.jalons != null && `${resume.jalons} jalon${resume.jalons > 1 ? "s" : ""}`,
              resume.achats != null && `${resume.achats} article${resume.achats > 1 ? "s" : ""} à acheter`,
              resume.equipements != null && `${resume.equipements} équipement${resume.equipements > 1 ? "s" : ""}${resume.locations ? ` (dont ${resume.locations} en location)` : ""}`,
              resume.todos != null && `${resume.todos} tâche${resume.todos > 1 ? "s" : ""} administrative${resume.todos > 1 ? "s" : ""}`,
            ].filter(Boolean).join(" · ")}
          </p>
        )}
        <Avertissements liste={resume?.avertissements ?? []} />

        {peutModifier && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Button size="sm" variant="outline" onClick={() => setDialogue("regenerer")} disabled={enCours} data-regenerer>
              <RefreshCw className="h-4 w-4" /> Régénérer
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDialogue("date")} disabled={enCours} data-changer-date>
              <CalendarClock className="h-4 w-4" /> Changer la date de début
            </Button>
            {showFinance && depotAttendu && (
              <>
                <Button size="sm" variant="outline" onClick={depotRecu} disabled={enCours} data-depot-recu>
                  <PiggyBank className="h-4 w-4" /> Dépôt reçu
                </Button>
                <Button size="sm" variant="outline" onClick={() => demander("depot")} disabled={enCours} data-rappel-depot>
                  <Mail className="h-4 w-4" /> Rappeler le dépôt au client
                </Button>
              </>
            )}
            {showFinance && (
              <>
                <Button size="sm" variant="outline" onClick={() => demander("confirmation")} disabled={enCours || d.courriel.statut === "EN_ATTENTE_APPROBATION"} data-renvoyer-confirmation>
                  <Mail className="h-4 w-4" /> Renvoyer le courriel de confirmation
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDialogue("courriel")} data-apercu-courriel>
                  <Eye className="h-4 w-4" /> Aperçu du courriel
                </Button>
              </>
            )}
            {enCours && <Loader2 className="h-4 w-4 animate-spin self-center text-muted-foreground" />}
          </div>
        )}
        {peutModifier && showFinance && (
          <p className="text-xs text-muted-foreground">« Renvoyer » et « Rappeler » ne font rien partir : ils créent une demande qui part après approbation (Réglages → Approbations).</p>
        )}
      </CardContent>

      {dialogue === "regenerer" && <DialogueRegenerer projectId={projectId} onClose={() => setDialogue(null)} />}
      {dialogue === "date" && <DialogueDate projectId={projectId} actuelle={d.dateDebutPrevue} onClose={() => setDialogue(null)} />}
      {dialogue === "courriel" && <DialogueCourriel projectId={projectId} onClose={() => setDialogue(null)} />}
    </Card>
  );
}

function Avertissements({ liste }: { liste: string[] }) {
  if (!liste.length) return null;
  return (
    <ul className="space-y-1 rounded-md border border-warning-bord bg-warning-doux px-3 py-2 text-sm text-warning" data-avertissements>
      {liste.map((a, i) => (
        <li key={i} className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{a}</li>
      ))}
    </ul>
  );
}

/** Courriel rendu dans un cadre ISOLÉ (sandbox sans script : le HTML ne touche jamais la page du CRM). */
function ApercuCourriel({ c }: { c: Pick<Apercu, "a" | "sujet" | "html" | "texto"> & { pieceJointe?: boolean } }) {
  return (
    <div className="space-y-2" data-apercu-courriel-rendu>
      <div className="text-sm">
        <p><span className="text-muted-foreground">À :</span> {c.a ?? <span className="text-destructive">aucune adresse courriel au dossier</span>}</p>
        <p><span className="text-muted-foreground">Sujet :</span> {c.sujet}</p>
        {c.pieceJointe && <p className="text-xs text-muted-foreground">Copie signée de la soumission jointe (PDF).</p>}
      </div>
      <iframe title="Aperçu du courriel" srcDoc={c.html} sandbox="" className="h-[28rem] w-full rounded-md border bg-white" />
      {c.texto && (
        <p className="rounded-md bg-muted/50 p-2 text-xs"><span className="font-medium">Texto d&apos;accompagnement :</span> {c.texto}</p>
      )}
    </div>
  );
}

// ── Démarrer le projet (aperçu, puis génération) ──────────────────────────────────────────────────────────────

type ApercuDemarrage = DonneesDemarrage & { courriel: Apercu | null };

function DialogueDemarrer({ projectId, showFinance, onClose }: { projectId: string; showFinance: boolean; onClose: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [date, setDate] = useState("");
  const [offertes, setOffertes] = useState<{ numero: number; titre: string }[] | null>(null);
  const [choix, setChoix] = useState<number[]>([]);
  const [apercu, setApercu] = useState<ApercuDemarrage | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const options = offertes ? choix : null;

  const voir = () =>
    demarrer(async () => {
      setErreur(null);
      if (offertes && !choix.length) return void setErreur("Cochez au moins une option.");
      const r = await demarrerProjet({ projectId, dateDebut: date || null, options, dryRun: true });
      if (!r.ok) return void setErreur(erreurDe(r));
      if (r.etat === "DEJA_GENERE") {
        toast.info("Le plan de ce projet est déjà généré.");
        onClose();
        return void router.refresh();
      }
      if (r.etat === "OPTIONS_A_PRECISER") {
        setOffertes(r.optionsOffertes);
        setApercu(null);
        return;
      }
      if (r.etat === "APERCU") setApercu({ ...r, courriel: "courriel" in r ? r.courriel ?? null : null });
    });

  const generer = () =>
    demarrer(async () => {
      setErreur(null);
      const r = await demarrerProjet({ projectId, dateDebut: date || null, options, dryRun: false });
      if (!r.ok) return void setErreur(erreurDe(r));
      if (r.etat === "OPTIONS_A_PRECISER") {
        setOffertes(r.optionsOffertes);
        setApercu(null);
        return void setErreur(r.message);
      }
      toast.success(r.etat === "GENERE" ? "Plan du projet généré." : "Le plan de ce projet est déjà généré.");
      onClose();
      router.refresh();
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Démarrer le projet</DialogTitle>
          <DialogDescription>Aperçu du plan tiré de la soumission acceptée. Rien n&apos;est écrit avant « Générer le plan », et aucun courriel ne part d&apos;ici.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-[12rem_1fr] sm:items-end">
          <div className="space-y-1">
            <Label htmlFor="demarrage-date" className="text-xs">Date de début (facultative)</Label>
            <Input id="demarrage-date" type="date" value={date} onChange={(e) => { setDate(e.target.value); setApercu(null); }} />
          </div>
          <p className="text-xs text-muted-foreground">Vide : date convenue sur la soumission, sinon premier créneau libre du responsable (date « à confirmer »). Une date saisie ici est « confirmée ».</p>
        </div>

        {offertes && (
          <fieldset className="space-y-1 rounded-md border p-3" data-options-a-preciser>
            <legend className="px-1 text-sm font-medium">Options retenues par le client</legend>
            <p className="text-xs text-muted-foreground">La signature ne permet pas de savoir quelles options sont retenues : cochez-les.</p>
            {offertes.map((o) => (
              <label key={o.numero} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4" checked={choix.includes(o.numero)} onChange={(e) => { setChoix(e.target.checked ? [...choix, o.numero] : choix.filter((x) => x !== o.numero)); setApercu(null); }} />
                Option {o.numero} — {o.titre}
              </label>
            ))}
          </fieldset>
        )}

        {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}

        {apercu && <ApercuPlan a={apercu} showFinance={showFinance} />}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={enCours}>Fermer</Button>
          <Button variant={apercu ? "outline" : "default"} onClick={voir} disabled={enCours} data-voir-apercu>
            {enCours && !apercu && <Loader2 className="h-4 w-4 animate-spin" />}
            {apercu ? "Recalculer l'aperçu" : "Voir l'aperçu"}
          </Button>
          {apercu && (
            <Button onClick={generer} disabled={enCours} data-generer-plan>
              {enCours && <Loader2 className="h-4 w-4 animate-spin" />}Générer le plan
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Section({ titre, nombre, children }: { titre: string; nombre: number; children: React.ReactNode }) {
  return (
    <details className="rounded-md border" open={nombre > 0 && nombre <= 25}>
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{titre} ({nombre})</summary>
      <div className="overflow-x-auto border-t px-3 py-2">{nombre ? children : <p className="text-sm text-muted-foreground">Aucun.</p>}</div>
    </details>
  );
}

function ApercuPlan({ a, showFinance }: { a: ApercuDemarrage; showFinance: boolean }) {
  const p = a.plan;
  return (
    <div className="space-y-3" data-apercu-plan>
      <div className="rounded-md bg-muted/40 p-3 text-sm">
        <p className="font-medium">{a.nomProjet} — {a.numero}</p>
        {a.titresOptions.length > 0 && <p className="text-muted-foreground">Options : {a.titresOptions.join(" · ")}</p>}
        <p>
          Début le <strong>{fmtJour(p.dateDebut, "long")}</strong>{" "}
          {a.dateDebutStatut === "CONFIRMEE" ? <Badge variant="success">confirmée</Badge> : <Badge variant="warning">à confirmer</Badge>}
          {" · "}{p.joursOuvrables} jour{p.joursOuvrables > 1 ? "s" : ""} ouvrable{p.joursOuvrables > 1 ? "s" : ""} · fin le {fmtJour(p.dateFin, "long")}
        </p>
        {showFinance && <p>Dépôt : {a.acompteMontant != null ? formatCAD(a.acompteMontant) : "aucun (pas de modalités de paiement sur la soumission)"}</p>}
      </div>
      <Avertissements liste={a.resume.avertissements} />

      <Section titre="Tâches et jalons" nombre={p.taches.length}>
        <table className="w-full text-sm">
          <tbody className="divide-y">
            {p.taches.map((t) => (
              <tr key={t.sourceRef}>
                <td className="py-1 pr-2">{t.nom}{t.isMilestone && <Badge variant="outline" className="ml-2">jalon</Badge>}</td>
                <td className="whitespace-nowrap py-1 text-right text-muted-foreground">{fmtPeriode(t.debut, t.fin)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section titre="Liste d'achat" nombre={p.achats.length}>
        <TableauDonnees
          dense
          colonnes={[
            { cle: "article", titre: "Article" },
            { cle: "quantite", titre: "Quantité", type: "nombre" },
            { cle: "fournisseur", titre: "Fournisseur" },
            { cle: "requis", titre: "Requis le", type: "date" },
            { cle: "commander", titre: "Commander au plus tard", type: "date" },
            { cle: "mode", titre: "Mode" },
            ...(showFinance ? [{ cle: "montant", titre: "Montant", type: "montant" as const, total: "somme" as const }] : []),
          ]}
          lignes={p.achats.map((x) => ({
            id: x.sourceRef,
            cellules: {
              article: x.description,
              quantite: { v: x.quantite, aff: <span className="whitespace-nowrap">{fmtQuantite(x.quantite)} {x.unite}</span> },
              fournisseur: x.vendorNom ?? { v: "à choisir", aff: <span className="text-warning">à choisir</span> },
              requis: x.dateRequise,
              commander: x.dateCommandeAuPlusTard,
              mode: LIBELLE_MODE_ACHAT[x.mode] ?? x.mode,
              ...(showFinance ? { montant: Number(x.montant) } : {}),
            },
          }))}
        />
      </Section>

      <Section titre="Équipement" nombre={p.equipements.length}>
        <TableauDonnees
          dense
          colonnes={[
            { cle: "equipement", titre: "Équipement" },
            { cle: "mode", titre: "Mode" },
            { cle: "periode", titre: "Période" },
            ...(showFinance ? [{ cle: "cout", titre: "Coût", type: "montant" as const, total: "somme" as const }] : []),
          ]}
          lignes={p.equipements.map((e) => ({
            id: e.sourceRef,
            cellules: {
              equipement: e.description,
              mode: `${LIBELLE_MODE_EQUIPEMENT[e.mode] ?? e.mode}${e.loueurNom ? ` · ${e.loueurNom}` : ""}`,
              // Tri sur le jour de début ; affichage « du … au … » comme avant.
              periode: { v: e.debut, aff: <span className="whitespace-nowrap text-muted-foreground">{fmtPeriode(e.debut, e.fin)}</span> },
              ...(showFinance ? { cout: Number(e.cout) } : {}),
            },
          }))}
        />
      </Section>

      <Section titre="Tâches administratives" nombre={p.todos.length}>
        <table className="w-full text-sm">
          <tbody className="divide-y">
            {p.todos.map((t) => (
              <tr key={t.sourceRef}>
                <td className="py-1 pr-2">{t.titre}{t.priorite === "HAUTE" && <Badge variant="warning" className="ml-2">haute</Badge>}</td>
                <td className="whitespace-nowrap py-1 text-right text-muted-foreground">{fmtJour(t.echeance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      {showFinance && (
        a.courriel ? (
          <details className="rounded-md border">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Courriel de confirmation au client (aperçu)</summary>
            <div className="border-t p-3"><ApercuCourriel c={a.courriel} /></div>
          </details>
        ) : <p className="text-xs text-muted-foreground">Aperçu du courriel indisponible.</p>
      )}
    </div>
  );
}

// ── Régénérer (diff puis application) ─────────────────────────────────────────────────────────────────────────

const VARIANTE_DIFF: Record<string, "success" | "warning" | "destructive" | "muted" | "outline"> = {
  AJOUTER: "success", MODIFIER: "warning", ANNULER: "destructive", RETIRER: "destructive", GARDER: "muted",
};

function DialogueRegenerer({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [diff, setDiff] = useState<DiffPlan | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  // Aperçu du diff à l'ouverture (rien n'est écrit sans « Appliquer »).
  useEffect(() => {
    let annule = false;
    regenererPlan(projectId)
      .then((r) => {
        if (annule) return;
        if (!r.ok) return void setErreur(erreurDe(r));
        setDiff({ lignes: r.lignes, avertissements: r.avertissements, ajouts: r.ajouts, modifications: r.modifications, annulations: r.annulations });
      })
      .catch(() => !annule && setErreur("Calcul impossible (réseau)."));
    return () => { annule = true; };
  }, [projectId]);

  const appliquer = () =>
    demarrer(async () => {
      const r = await regenererPlan(projectId, { confirmer: true });
      if (!r.ok) return void setErreur(erreurDe(r));
      toast.success(`Plan régénéré : ${r.ajouts} ajout(s), ${r.modifications} modification(s), ${r.annulations} retrait(s).`);
      onClose();
      router.refresh();
    });

  const aChanger = diff ? diff.lignes.filter((l) => l.action !== "GARDER").length : 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Régénérer le plan</DialogTitle>
          <DialogDescription>Le plan est recalculé depuis l&apos;estimation à jour. Seuls les éléments générés et jamais modifiés à la main changent ; ce qui est commandé, reçu ou ajouté à la main reste.</DialogDescription>
        </DialogHeader>
        {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}
        {!diff && !erreur && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Calcul des changements…</p>}
        {diff && (
          <div className="space-y-3">
            <p className="text-sm">{diff.ajouts} ajout(s), {diff.modifications} modification(s), {diff.annulations} retrait(s).</p>
            <Avertissements liste={diff.avertissements} />
            {diff.lignes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Rien à changer : le plan est à jour.</p>
            ) : (
              <ul className="max-h-80 divide-y overflow-y-auto rounded-md border text-sm" data-diff>
                {diff.lignes.map((l, i) => (
                  <li key={i} className="flex flex-wrap items-baseline gap-2 px-3 py-1.5">
                    <Badge variant={VARIANTE_DIFF[l.action] ?? "outline"}>{LIBELLE_ACTION_DIFF[l.action] ?? l.action}</Badge>
                    <span className="text-xs text-muted-foreground">{LIBELLE_TYPE_DIFF[l.type] ?? l.type}</span>
                    <span>{l.libelle}</span>
                    {l.detail && <span className="text-xs text-muted-foreground">{l.detail}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={enCours}>Fermer</Button>
          <Button onClick={appliquer} disabled={enCours || !diff || aChanger === 0} data-appliquer-regeneration>
            {enCours && diff && <Loader2 className="h-4 w-4 animate-spin" />}Appliquer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Changer la date de début ──────────────────────────────────────────────────────────────────────────────────

function DialogueDate({ projectId, actuelle, onClose }: { projectId: string; actuelle: string | null; onClose: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [date, setDate] = useState(actuelle ?? "");
  const [aviser, setAviser] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [resultat, setResultat] = useState<{ texte: string; alertes: string[]; approbation: boolean } | null>(null);

  const enregistrer = () =>
    demarrer(async () => {
      setErreur(null);
      if (!date) return void setErreur("Choisissez une date.");
      const r = await changerDateDebutProjet(projectId, date, aviser);
      if (!r.ok) return void setErreur(erreurDe(r));
      const d = r.decalageJoursOuvrables;
      setResultat({
        texte: `Début le ${fmtJour(r.dateDebut, "long")}, fin prévue le ${fmtJour(r.dateFin, "long")} (${d === 0 ? "aucun décalage" : `${d > 0 ? "+" : ""}${d} jour(s) ouvrable(s)`}) : ${r.taches} tâche(s), ${r.achats} achat(s), ${r.equipements} équipement(s) et ${r.todos} tâche(s) administrative(s) ajustés.`,
        alertes: r.alertes,
        approbation: !!r.approbation,
      });
      toast.success("Date de début enregistrée (confirmée).");
      router.refresh();
    });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Changer la date de début</DialogTitle>
          <DialogDescription>Tout ce qui n&apos;est pas terminé ou commandé glisse du même nombre de jours ouvrables. La date devient « confirmée ».</DialogDescription>
        </DialogHeader>
        {!resultat ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="nouvelle-date" className="text-xs">Nouvelle date de début</Label>
              <Input id="nouvelle-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={aviser} onChange={(e) => setAviser(e.target.checked)} />
              Aviser le client (après approbation)
            </label>
            {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}
          </div>
        ) : (
          <div className="space-y-2 text-sm" data-resultat-date>
            <p>{resultat.texte}</p>
            <Avertissements liste={resultat.alertes} />
            {resultat.approbation && <p className="text-muted-foreground">Avis au client : {MESSAGE_APPROBATION.toLowerCase()}</p>}
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={enCours}>{resultat ? "Fermer" : "Annuler"}</Button>
          {!resultat && <Button onClick={enregistrer} disabled={enCours || !date}>{enCours && <Loader2 className="h-4 w-4 animate-spin" />}Enregistrer</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Aperçu du courriel de confirmation (état réel du projet) ──────────────────────────────────────────────────

function DialogueCourriel({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [etat, setEtat] = useState<{ c: Apercu | null; erreur: string | null } | null>(null);
  useEffect(() => {
    let annule = false;
    fetch(`/api/projets/${encodeURIComponent(projectId)}/apercu-courriel`, { cache: "no-store" })
      .then(async (res) => {
        const j = (await res.json().catch(() => null)) as (Partial<Apercu> & { ok?: boolean; error?: string }) | null;
        if (annule) return;
        if (!res.ok || !j?.ok || typeof j.html !== "string") return setEtat({ c: null, erreur: j?.error ?? "Aperçu indisponible." });
        setEtat({ c: { a: j.a ?? null, sujet: j.sujet ?? "", html: j.html, texto: j.texto ?? null, pieceJointe: !!j.pieceJointe }, erreur: null });
      })
      .catch(() => !annule && setEtat({ c: null, erreur: "Aperçu indisponible (réseau)." }));
    return () => { annule = true; };
  }, [projectId]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Courriel de confirmation</DialogTitle>
          <DialogDescription>Exactement ce que le client reçoit s&apos;il est envoyé maintenant.</DialogDescription>
        </DialogHeader>
        {!etat && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Chargement…</p>}
        {etat?.erreur && <p className="text-sm text-destructive" role="alert">{etat.erreur}</p>}
        {etat?.c && <ApercuCourriel c={etat.c} />}
      </DialogContent>
    </Dialog>
  );
}
