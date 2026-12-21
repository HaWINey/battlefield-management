"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, KeyRound, Loader2, Mail } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LIBELLE_CONFORMITE, type EtatConformite } from "@/lib/portail/conformite";
import { Voyant } from "../../projets/[id]/sous-traitants-carte";
import {
  activerComptePortail,
  ajouterPieceConformite,
  creerComptePortail,
  nouveauLienPortail,
  refuserPieceConformite,
  validerPieceConformite,
} from "./portail-actions";
import { faireAvecAnnuler } from "@/components/ui/annuler";

type Compte = { id: string; name: string; email: string; active: boolean; createdAt: Date; jetonsActivation: { utiliseLe: Date | null; expireLe: Date }[] };
type Piece = {
  id: string; type: "RBQ" | "CNESST" | "ASSURANCE"; numero: string | null; assureur: string | null; expireLe: Date | null;
  statut: "A_VERIFIER" | "VALIDE" | "REFUSE"; motifRefus: string | null; createdAt: Date; documentId: string | null;
  soumisPar: { name: string; role: string } | null;
};
type Attribution = { id: string; debutAcces: Date; finAcces: Date | null; retireLe: Date | null; project: { id: string; name: string } };

const fmt = (d: Date | null) => (d ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium" }).format(new Date(d)) : "—");
const jourIso = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");

function LienAffiche({ lien }: { lien: string }) {
  return (
    <div className="space-y-1 rounded-md border border-warning-bord bg-warning-doux p-3 text-sm" data-lien-activation>
      <p className="font-medium">Lien d&apos;activation (affiché une seule fois, valide 72 h, usage unique) :</p>
      <div className="flex gap-2">
        <Input readOnly value={lien} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
        <Button type="button" size="icon" variant="outline" aria-label="Copier" onClick={() => navigator.clipboard?.writeText(lien).then(() => toast.success("Lien copié."))}><Copy className="h-4 w-4" /></Button>
      </div>
      <p className="text-xs text-muted-foreground">Envoyez-le par texto ou par courriel. Un nouveau lien annule celui-ci.</p>
    </div>
  );
}

export function PortailCarte({ sousTraitantId, contactNom, courriel, comptes, pieces, attributions, conformite }: {
  sousTraitantId: string; contactNom: string | null; courriel: string | null;
  comptes: Compte[]; pieces: Piece[]; attributions: Attribution[]; conformite: EtatConformite;
}) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [nom, setNom] = useState(contactNom ?? "");
  const [mail, setMail] = useState(courriel ?? "");
  const [lien, setLien] = useState<string | null>(null);
  const [ajout, setAjout] = useState({ type: "RBQ", numero: "", assureur: "", expireLe: "" });
  const [validation, setValidation] = useState<Record<string, { expireLe: string; numero: string; motif: string }>>({});
  const maintenant = Date.now();

  const faire = <T extends { ok: boolean; error?: string }>(p: Promise<T>, succes: string, apres?: (r: T) => void) =>
    demarrer(async () => {
      const r = await p;
      if (!r.ok) return void toast.error(r.error ?? "Impossible.");
      toast.success(succes);
      apres?.(r);
      router.refresh();
    });

  return (
    <div className="space-y-6" data-carte-portail>
      {/* ── Conformité ── */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">Conformité</h3>
          <Voyant c={conformite} />
        </div>
        <ul className="grid gap-2 sm:grid-cols-3">
          {(["RBQ", "CNESST", "ASSURANCE"] as const).map((t) => {
            const e = conformite.parType[t];
            return (
              <li key={t} className="rounded-md border p-2 text-sm" data-conformite-type={t}>
                <p className="font-medium">{LIBELLE_CONFORMITE[t]}</p>
                <p className={e.etat === "valide" ? "text-success" : e.etat === "bientot" ? "text-warning" : "text-destructive"}>
                  {e.etat === "manquant" ? "aucune pièce validée" : e.etat === "expire" ? `expirée le ${fmt(e.expireLe)}` : `valide jusqu'au ${fmt(e.expireLe)}`}
                </p>
              </li>
            );
          })}
        </ul>

        {pieces.length > 0 && (
          <ul className="divide-y rounded-md border text-sm" data-pieces>
            {pieces.map((p) => {
              const v = validation[p.id] ?? { expireLe: jourIso(p.expireLe), numero: p.numero ?? "", motif: "" };
              const maj = (x: Partial<typeof v>) => setValidation({ ...validation, [p.id]: { ...v, ...x } });
              return (
                <li key={p.id} className="space-y-2 p-2" data-piece={p.id}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{LIBELLE_CONFORMITE[p.type]}</span>
                    {p.numero && <span className="text-muted-foreground">n° {p.numero}</span>}
                    {p.assureur && <span className="text-muted-foreground">{p.assureur}</span>}
                    <span className="text-muted-foreground">échéance {fmt(p.expireLe)}</span>
                    <Badge variant={p.statut === "VALIDE" ? "success" : p.statut === "REFUSE" ? "destructive" : "warning"}>{p.statut === "VALIDE" ? "validée" : p.statut === "REFUSE" ? "refusée" : "à vérifier"}</Badge>
                    <span className="ml-auto text-xs text-muted-foreground">{p.soumisPar?.role === "SOUS_TRAITANT" ? "envoyée par le sous-traitant" : `ajoutée par ${p.soumisPar?.name ?? "—"}`} · {fmt(p.createdAt)}</span>
                    {p.documentId && <a className="text-xs text-primary hover:underline" href={`/api/files/${p.documentId}`} target="_blank" rel="noreferrer">voir la pièce</a>}
                  </div>
                  {p.motifRefus && <p className="text-xs text-destructive">Refusée : {p.motifRefus}</p>}
                  {p.statut === "A_VERIFIER" && (
                    <div className="flex flex-wrap items-end gap-2">
                      <div><Label htmlFor={`piece-${p.id}-echeance`} className="text-xs">Échéance lue sur la pièce</Label><Input id={`piece-${p.id}-echeance`} type="date" value={v.expireLe} onChange={(e) => maj({ expireLe: e.target.value })} /></div>
                      <div><Label htmlFor={`piece-${p.id}-numero`} className="text-xs">Numéro</Label><Input id={`piece-${p.id}-numero`} value={v.numero} onChange={(e) => maj({ numero: e.target.value })} /></div>
                      <Button size="sm" disabled={enCours} onClick={() => faire(validerPieceConformite(p.id, v.expireLe, v.numero), "Pièce validée.")} data-valider-piece={p.id}>Valider</Button>
                      <Input value={v.motif} onChange={(e) => maj({ motif: e.target.value })} placeholder="Motif du refus" aria-label="Motif du refus" className="w-48" />
                      <Button size="sm" variant="outline" disabled={enCours} onClick={() => faire(refuserPieceConformite(p.id, v.motif), "Pièce refusée.")}>Refuser</Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <form
          className="flex flex-wrap items-end gap-2 rounded-md border bg-muted/30 p-2"
          onSubmit={(e) => {
            e.preventDefault();
            faire(ajouterPieceConformite(sousTraitantId, ajout.type, ajout.numero, ajout.assureur, ajout.expireLe), "Pièce ajoutée.", () => setAjout({ type: "RBQ", numero: "", assureur: "", expireLe: "" }));
          }}
          data-form-ajout-piece
        >
          <div>
            <Label htmlFor="ajout-piece-type" className="text-xs">Ajouter une pièce vérifiée</Label>
            <select id="ajout-piece-type" value={ajout.type} onChange={(e) => setAjout({ ...ajout, type: e.target.value })} className="h-10 rounded-md border bg-background px-2 text-sm">
              <option value="RBQ">Licence RBQ</option>
              <option value="CNESST">Attestation CNESST</option>
              <option value="ASSURANCE">Assurance responsabilité</option>
            </select>
          </div>
          <div><Label htmlFor="ajout-piece-numero" className="text-xs">Numéro</Label><Input id="ajout-piece-numero" value={ajout.numero} onChange={(e) => setAjout({ ...ajout, numero: e.target.value })} className="w-40" /></div>
          {ajout.type === "ASSURANCE" && <div><Label htmlFor="ajout-piece-assureur" className="text-xs">Assureur</Label><Input id="ajout-piece-assureur" value={ajout.assureur} onChange={(e) => setAjout({ ...ajout, assureur: e.target.value })} className="w-40" /></div>}
          <div><Label htmlFor="ajout-piece-echeance" className="text-xs">Échéance</Label><Input id="ajout-piece-echeance" type="date" value={ajout.expireLe} onChange={(e) => setAjout({ ...ajout, expireLe: e.target.value })} required /></div>
          <Button type="submit" size="sm" disabled={enCours}>Ajouter</Button>
        </form>
      </div>

      {/* ── Compte du portail ── */}
      <div className="space-y-3">
        <h3 className="flex items-center gap-2 font-semibold"><KeyRound className="h-4 w-4" />Compte du portail</h3>
        {lien && <LienAffiche lien={lien} />}
        {comptes.length === 0 ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              faire(creerComptePortail(sousTraitantId, nom, mail), "Compte créé : transmettez le lien d'activation.", (r) => setLien((r as { lien?: string }).lien ?? null));
            }}
            data-form-compte
          >
            <div><Label htmlFor="compte-portail-nom" className="text-xs">Nom de la personne</Label><Input id="compte-portail-nom" autoComplete="off" value={nom} onChange={(e) => setNom(e.target.value)} required className="w-48" /></div>
            <div><Label htmlFor="compte-portail-courriel" className="text-xs">Courriel (identifiant)</Label><Input id="compte-portail-courriel" type="email" inputMode="email" autoComplete="off" value={mail} onChange={(e) => setMail(e.target.value)} required className="w-64" /></div>
            <Button type="submit" size="sm" disabled={enCours} data-creer-compte>{enCours && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Créer le compte</Button>
            <p className="w-full text-xs text-muted-foreground">Vous créez le compte ; le sous-traitant choisit seulement son mot de passe, par un lien à usage unique valide 72 h.</p>
          </form>
        ) : (
          <ul className="space-y-2">
            {comptes.map((c) => {
              const j = c.jetonsActivation[0];
              const etatMdp = j?.utiliseLe ? `mot de passe choisi le ${fmt(j.utiliseLe)}` : j && new Date(j.expireLe).getTime() > maintenant ? `lien envoyé, valide jusqu'au ${fmt(j.expireLe)}` : "lien expiré : générez-en un nouveau";
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm" data-compte={c.id}>
                  <span className="font-medium">{c.name}</span>
                  <span className="text-muted-foreground">{c.email}</span>
                  <Badge variant={c.active ? "success" : "destructive"}>{c.active ? "actif" : "désactivé"}</Badge>
                  <span className="text-xs text-muted-foreground">{etatMdp}</span>
                  <span className="ml-auto flex flex-wrap gap-1">
                    <Button size="sm" variant="outline" disabled={enCours || !c.active} onClick={() => faire(nouveauLienPortail(sousTraitantId, c.id, false), "Nouveau lien créé.", (r) => setLien((r as { lien?: string }).lien ?? null))} data-nouveau-lien={c.id}>Nouveau lien</Button>
                    <Button size="sm" variant="outline" className="gap-1" disabled={enCours || !c.active} onClick={() => faire(nouveauLienPortail(sousTraitantId, c.id, true), "Lien envoyé par courriel.")}><Mail className="h-3.5 w-3.5" />Envoyer par courriel</Button>
                    <Button size="sm" variant={c.active ? "destructive" : "outline"} disabled={enCours} onClick={() => (c.active
                      // L11-13 : désactiver se fait tout de suite, avec « Annuler » (réactive le compte) au lieu d'une confirmation.
                      ? demarrer(async () => { await faireAvecAnnuler({ faire: () => activerComptePortail(sousTraitantId, c.id, false), defaire: () => activerComptePortail(sousTraitantId, c.id, true), message: `Compte de ${c.name} désactivé : l'accès est coupé.`, messageAnnule: "Compte réactivé.", apres: () => router.refresh(), surAnnule: () => router.refresh() }); })
                      : faire(activerComptePortail(sousTraitantId, c.id, true), "Compte réactivé."))} data-basculer-compte={c.id}>
                      {c.active ? "Désactiver" : "Réactiver"}
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* ── Projets ── */}
      <div className="space-y-2">
        <h3 className="font-semibold">Accès aux projets</h3>
        {attributions.length === 0 ? (
          <p className="text-sm text-muted-foreground">Attitré à aucun projet. On l&apos;attitre depuis la fiche du projet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {attributions.map((a) => (
              <li key={a.id}>
                <Link href={`/projets/${a.project.id}`} className="text-primary hover:underline">{a.project.name}</Link>{" "}
                <span className="text-muted-foreground">— du {fmt(a.debutAcces)}{a.finAcces ? ` au ${fmt(a.finAcces)}` : ""}{a.retireLe ? ` · retiré le ${fmt(a.retireLe)}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
