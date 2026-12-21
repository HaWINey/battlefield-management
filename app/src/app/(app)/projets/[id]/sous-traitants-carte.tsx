"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, HardHat, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import type { EtatConformite } from "@/lib/portail/conformite";
import {
  approuverAvancement,
  attribuerSousTraitant,
  confierTachesSousTraitant,
  refuserAvancement,
  repondreSignalementSt,
  resoudreSignalementSt,
  retirerSousTraitant,
} from "./sous-traitants-actions";
import { confirmer as demanderConfirmation } from "@/components/ui/confirmation";

type Attribution = {
  id: string;
  sousTraitantId: string;
  debutAcces: Date;
  finAcces: Date | null;
  retireLe: Date | null;
  motifNonConforme: string | null;
  etat: string;
  conformite: EtatConformite | null;
  sousTraitant: { nom: string; contactNom: string | null; specialite: string; comptes: { id: string; active: boolean }[] };
  creePar: { name: string } | null;
};

export interface DonneesCarte {
  attributions: Attribution[];
  /** Choix « Attitrer » : voyant et raisons seulement (vitesse : le détail par pièce × 700 sous-traitants pesait ~300 Ko). */
  sousTraitants: { id: string; nom: string; contactNom: string | null; specialite: string; ville: string | null; conformite: Pick<EtatConformite, "voyant" | "raisons"> }[];
  taches: { id: string; nom: string; sousTraitantId: string | null }[];
  declarations: {
    id: string; progression: number; terminee: boolean; note: string | null; createdAt: Date;
    sousTraitant: { nom: string }; scheduleTask: { nom: string; progression: number };
  }[];
  signalements: {
    id: string; titre: string; statut: string; createdAt: Date; sousTraitant: { nom: string };
    messages: { id: string; deOperatrice: boolean; texte: string; createdAt: Date }[];
  }[];
  dossier: { id: string; nbDocuments: number } | null;
}

const fmt = (d: Date | null) => (d ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium" }).format(new Date(d)) : "—");
const ETAT: Record<string, string> = { active: "accès actif", "a-venir": "accès à venir", terminee: "accès terminé", retiree: "accès retiré" };

export function Voyant({ c }: { c: Pick<EtatConformite, "voyant" | "raisons"> }) {
  if (c.voyant === "conforme") return <Badge variant="success" className="gap-1"><ShieldCheck className="h-3 w-3" />En règle</Badge>;
  if (c.voyant === "bientot") return <Badge variant="warning" className="gap-1" title={c.raisons.join("\n")}><AlertTriangle className="h-3 w-3" />Expire bientôt</Badge>;
  return <Badge variant="destructive" className="gap-1" title={c.raisons.join("\n")}><ShieldAlert className="h-3 w-3" />Pas en règle</Badge>;
}

export function SousTraitantsCarte({ projectId, d, gestion, nomEntreprise = "Exemple" }: { projectId: string; d: DonneesCarte; gestion: boolean; /** Auteur des messages de l'entreprise (Exemple : « Exemple »). */ nomEntreprise?: string }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [choix, setChoix] = useState("");
  const [debut, setDebut] = useState(new Date().toISOString().slice(0, 10));
  const [fin, setFin] = useState("");
  const st = d.sousTraitants.find((s) => s.id === choix);
  // Recherche dans l'entreprise, le contact ET la spécialité (« marco » trouve « Finitions Essai — Marco Essai »).
  const optionsSousTraitants = useMemo(
    () => d.sousTraitants.map((s) => ({
      valeur: s.id,
      libelle: `${s.nom} (${s.specialite})`,
      detail: [s.contactNom, s.ville].filter(Boolean).join(" · ") || undefined,
    })),
    [d.sousTraitants],
  );
  const actives = d.attributions.filter((a) => a.etat === "active" || a.etat === "a-venir");
  const passees = d.attributions.filter((a) => a.etat === "terminee" || a.etat === "retiree");

  const faire = (p: Promise<{ ok: boolean; error?: string }>, succes: string) =>
    demarrer(async () => {
      const r = await p;
      if (!r.ok) return void toast.error(r.error ?? "Impossible.");
      toast.success(succes);
      router.refresh();
    });

  return (
    <Card className="mb-6" data-carte-sous-traitants>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <HardHat className="h-4 w-4" /> Sous-traitants attitrés
          <span className="ml-auto text-xs font-normal text-muted-foreground">
            {d.dossier ? `Dossier « Partagé avec les sous-traitants » : ${d.dossier.nbDocuments} document${d.dossier.nbDocuments > 1 ? "s" : ""}` : "Le dossier partagé sera créé à la première attribution ou au premier partage"}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {actives.length === 0 && <p className="text-sm text-muted-foreground">Aucun sous-traitant n&apos;a accès à ce projet.</p>}
        {actives.map((a) => (
          <AttributionLigne key={a.id} a={a} taches={d.taches} projectId={projectId} gestion={gestion} occupe={enCours}
            onRetirer={async () => (await demanderConfirmation(`Retirer l'accès de ${a.sousTraitant.nom} à ce projet ? L'accès est coupé immédiatement.`)) && faire(retirerSousTraitant(a.id), "Accès retiré.")}
          />
        ))}

        {gestion && (
          <form
            className="space-y-2 rounded-md border bg-muted/30 p-3"
            data-form-attribuer
            onSubmit={(e) => {
              e.preventDefault();
              if (!choix) return void toast.error("Choisissez un sous-traitant.");
              faire(attribuerSousTraitant(projectId, choix, debut, fin), "Sous-traitant attitré.");
            }}
          >
            <p className="text-sm font-medium">Attitrer un sous-traitant</p>
            <div className="grid gap-2 sm:grid-cols-[1fr_9rem_9rem]">
              <ListeCherchable
                value={choix}
                onChange={setChoix}
                vide="— Sous-traitant —"
                placeholder="— Sous-traitant —"
                aria-label="Sous-traitant"
                options={optionsSousTraitants}
                data-choix-sous-traitant=""
              />
              <div><Label className="text-xs">Début</Label><Input type="date" value={debut} onChange={(e) => setDebut(e.target.value)} /></div>
              <div><Label className="text-xs">Fin (facultatif)</Label><Input type="date" value={fin} onChange={(e) => setFin(e.target.value)} /></div>
            </div>
            {st && (
              <div className="space-y-2 text-sm" data-conformite-choisi={st.conformite.voyant}>
                <div className="flex items-center gap-2"><Voyant c={st.conformite} /><Link href={`/sous-traitants/${st.id}`} className="text-xs text-primary hover:underline">voir la fiche</Link></div>
                {st.conformite.raisons.length > 0 && <ul className="list-disc pl-5 text-xs text-muted-foreground">{st.conformite.raisons.map((r) => <li key={r}>{r}</li>)}</ul>}
              </div>
            )}
            <Button type="submit" size="sm" disabled={enCours} data-bouton-attribuer>{enCours && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Attitrer</Button>
          </form>
        )}

        {d.declarations.length > 0 && (
          <div className="space-y-2" data-declarations-en-attente>
            <p className="text-sm font-medium">Avancements déclarés à confirmer</p>
            {d.declarations.map((x) => (
              <DeclarationLigne key={x.id} x={x} occupe={enCours} faire={faire} />
            ))}
          </div>
        )}

        {d.signalements.length > 0 && (
          <div className="space-y-2" data-signalements-rose>
            <p className="text-sm font-medium">Problèmes signalés</p>
            {d.signalements.map((s) => <SignalementLigne key={s.id} s={s} occupe={enCours} faire={faire} nomEntreprise={nomEntreprise} />)}
          </div>
        )}

        {passees.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Accès passés ({passees.length})</summary>
            <ul className="mt-2 space-y-1">
              {passees.map((a) => (
                <li key={a.id}>{a.sousTraitant.nom} — {fmt(a.debutAcces)} → {fmt(a.retireLe ?? a.finAcces)} ({ETAT[a.etat]})</li>
              ))}
            </ul>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

function AttributionLigne({ a, taches, projectId, gestion, occupe, onRetirer }: {
  a: Attribution; taches: DonneesCarte["taches"]; projectId: string; gestion: boolean; occupe: boolean; onRetirer: () => void;
}) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [coches, setCoches] = useState<string[]>(taches.filter((t) => t.sousTraitantId === a.sousTraitantId).map((t) => t.id));
  const [enCours, demarrer] = useTransition();
  const sansCompte = a.sousTraitant.comptes.filter((c) => c.active).length === 0;
  return (
    <div className="rounded-md border p-3" data-attribution={a.id}>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/sous-traitants/${a.sousTraitantId}`} className="font-medium hover:underline">{a.sousTraitant.nom}</Link>
        <span className="text-xs text-muted-foreground">{a.sousTraitant.specialite}</span>
        {a.conformite && <Voyant c={a.conformite} />}
        <Badge variant="outline">{ETAT[a.etat]}</Badge>
        {gestion && <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={onRetirer} disabled={occupe} data-retirer-attribution={a.id}>Retirer l&apos;accès</Button>}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Du {fmt(a.debutAcces)}{a.finAcces ? ` au ${fmt(a.finAcces)}` : " (sans date de fin)"} · attitré par {a.creePar?.name ?? "—"}
        {a.motifNonConforme ? ` · attitré malgré la conformité : « ${a.motifNonConforme} »` : ""}
        {sansCompte ? " · ⚠ aucun compte du portail actif (voir la fiche du sous-traitant)" : ""}
      </p>
      <p className="mt-1 text-xs">
        Tâches confiées : {taches.filter((t) => t.sousTraitantId === a.sousTraitantId).map((t) => t.nom).join(", ") || "aucune"}
        {gestion && taches.length > 0 && <button type="button" className="ml-2 text-primary hover:underline" onClick={() => setOuvert(!ouvert)} data-ouvrir-taches={a.id}>modifier</button>}
      </p>
      {ouvert && (
        <div className="mt-2 space-y-1 rounded border p-2">
          {taches.map((t) => (
            <label key={t.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={coches.includes(t.id)} onChange={(e) => setCoches(e.target.checked ? [...coches, t.id] : coches.filter((x) => x !== t.id))} />
              {t.nom}
              {t.sousTraitantId && t.sousTraitantId !== a.sousTraitantId && <span className="text-xs text-muted-foreground">(confiée à un autre)</span>}
            </label>
          ))}
          <Button size="sm" disabled={enCours} onClick={() => demarrer(async () => {
            const r = await confierTachesSousTraitant(projectId, a.sousTraitantId, coches);
            if (!r.ok) return void toast.error(r.error ?? "Impossible.");
            toast.success("Tâches confiées.");
            setOuvert(false);
            router.refresh();
          })} data-enregistrer-taches>Enregistrer</Button>
        </div>
      )}
    </div>
  );
}

function DeclarationLigne({ x, occupe, faire }: { x: DonneesCarte["declarations"][number]; occupe: boolean; faire: (p: Promise<{ ok: boolean; error?: string }>, s: string) => void }) {
  const [refus, setRefus] = useState<string | null>(null);
  return (
    <div className="rounded-md border p-3 text-sm" data-declaration={x.id}>
      <p><span className="font-medium">{x.sousTraitant.nom}</span> — « {x.scheduleTask.nom} » : {x.scheduleTask.progression} % → <b>{x.terminee ? "terminée (100 %)" : `${x.progression} %`}</b> <span className="text-xs text-muted-foreground">({fmt(x.createdAt)})</span></p>
      {x.note && <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">« {x.note} »</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" className="gap-1" disabled={occupe} onClick={() => faire(approuverAvancement(x.id), "Avancement confirmé.")} data-approuver={x.id}><CheckCircle2 className="h-4 w-4" />Confirmer</Button>
        {refus === null ? (
          <Button size="sm" variant="outline" onClick={() => setRefus("")} data-ouvrir-refus={x.id}>Refuser</Button>
        ) : (
          <div className="flex flex-1 gap-2">
            <Input value={refus} onChange={(e) => setRefus(e.target.value)} placeholder="Pourquoi (le sous-traitant le verra)" maxLength={500} />
            <Button size="sm" variant="destructive" disabled={occupe} onClick={() => faire(refuserAvancement(x.id, refus), "Avancement refusé.")}>Refuser</Button>
          </div>
        )}
      </div>
    </div>
  );
}

function SignalementLigne({ s, occupe, faire, nomEntreprise }: { s: DonneesCarte["signalements"][number]; occupe: boolean; faire: (p: Promise<{ ok: boolean; error?: string }>, m: string) => void; nomEntreprise: string }) {
  const [texte, setTexte] = useState("");
  return (
    <details className="rounded-md border p-3 text-sm" open={s.statut === "OUVERT"}>
      <summary className="cursor-pointer">
        <span className="font-medium">{s.titre}</span> — {s.sousTraitant.nom} · {fmt(s.createdAt)}{" "}
        <Badge variant={s.statut === "OUVERT" ? "warning" : "outline"}>{s.statut === "OUVERT" ? "ouvert" : "réglé"}</Badge>
      </summary>
      <ul className="mt-2 space-y-1">
        {s.messages.map((m) => (
          <li key={m.id} className={`rounded p-2 ${m.deOperatrice ? "bg-primary/5" : "bg-muted/50"}`}>
            <span className="text-xs text-muted-foreground">{m.deOperatrice ? nomEntreprise : s.sousTraitant.nom} · {fmt(m.createdAt)}</span>
            <p className="whitespace-pre-wrap">{m.texte}</p>
          </li>
        ))}
      </ul>
      {s.statut === "OUVERT" && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Input value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Répondre au sous-traitant" className="flex-1" maxLength={4000} />
          <Button size="sm" disabled={occupe || !texte.trim()} onClick={() => { faire(repondreSignalementSt(s.id, texte), "Réponse envoyée."); setTexte(""); }}>Répondre</Button>
          <Button size="sm" variant="outline" disabled={occupe} onClick={() => faire(resoudreSignalementSt(s.id), "Signalement réglé.")}>Marquer réglé</Button>
        </div>
      )}
    </details>
  );
}
