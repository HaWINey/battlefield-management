"use client";

/**
 * Bons de commande du projet (lot 6, fiche L6-03) — onglet Achats de la fiche : liste, nouveau bon à la main, émettre
 * (= approuver : coût engagé), réception complète ou partielle, liaison avec la facture fournisseur, annulation,
 * impression. Les bons des articles de la liste d'achat se créent par la sélection de la liste (« Bon de commande »).
 * Rien n'est envoyé au fournisseur. Montants : rôles des finances seulement.
 */
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Printer, Trash2 } from "lucide-react";
import type { BonVue } from "@/lib/achats/bons";
import { LIBELLE_STATUT_BON, LIBELLE_TYPE_BON, TYPES_BON, peutAnnuler, peutEmettre, peutLierFacture, peutRecevoir, type StatutBon } from "@/lib/achats/bons-regles";
import { annulerBonCommande, creerBonManuel, emettreBonCommande, lierFactureBonCommande, recevoirBonCommande } from "@/app/(app)/projets/bons-actions";
import { confirmer } from "@/components/ui/confirmation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCAD } from "@/lib/utils";
import { ChoixListe, CLASSE_SELECT } from "@/components/demarrage-projet/choix";
import { erreurDe, fmtQuantite } from "@/components/demarrage-projet/libelles";

interface Reference { id: string; libelle: string }

const VARIANTE: Record<string, "outline" | "warning" | "success" | "muted" | "info"> = { BROUILLON: "outline", ENVOYE: "info", RECU_PARTIEL: "warning", RECU: "success", ANNULE: "muted" };

export function BonsCommande(p: {
  projectId: string;
  bons: BonVue[];
  fournisseurs: Reference[];
  /** Factures fournisseurs du projet (finances seulement). */
  factures: Reference[];
  showFinance: boolean;
  peutGerer: boolean;
  /** Émettre (approuver) : ADMIN seulement (décision D-L6-C en attente). */
  peutEmettre: boolean;
}) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [nouveau, setNouveau] = useState(false);
  const [reception, setReception] = useState<BonVue | null>(null);
  const [annules, setAnnules] = useState(false);

  const faire = (fn: () => Promise<{ ok: boolean; error?: string; avertissement?: string | null }>, succes: string, apres?: () => void) =>
    demarrer(async () => {
      const r = await fn();
      const e = erreurDe(r);
      if (e) return void toast.error(e);
      toast.success(succes);
      if (r.avertissement) toast.warning(r.avertissement);
      apres?.();
      router.refresh();
    });

  const visibles = p.bons.filter((b) => annules || b.statut !== "ANNULE");
  const nbAnnules = p.bons.length - p.bons.filter((b) => b.statut !== "ANNULE").length;
  const engage = p.bons.reduce((s, b) => s + b.engage, 0);

  return (
    <Card data-bons-commande>
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm">
            {visibles.length === 0 ? "Aucun bon de commande. Sélectionnez des articles de la liste d'achat, ou créez un bon à la main." : `${p.bons.filter((b) => b.statut !== "ANNULE").length} bon(s)`}
            {p.showFinance && engage > 0 && <span className="font-medium"> · engagé non facturé {formatCAD(engage)}</span>}
          </p>
          {nbAnnules > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setAnnules((v) => !v)}>{annules ? "Cacher" : "Voir"} les annulés ({nbAnnules})</Button>
          )}
          {p.peutGerer && <Button size="sm" onClick={() => setNouveau(true)}><Plus className="h-4 w-4" /> Nouveau bon</Button>}
        </div>

        {visibles.map((b) => {
          const recues = b.lignes.filter((l) => l.quantiteRecue >= l.quantite - 1e-9).length;
          const facturesLibres = p.factures.filter((f) => !b.factures.some((x) => x.id === f.id));
          return (
            <div key={b.id} className="space-y-2 rounded-md border p-3" data-bon={b.numero}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{b.numero}</span>
                <span className="text-sm">{b.fournisseur}</span>
                <Badge variant="outline">{LIBELLE_TYPE_BON[b.type]}</Badge>
                <Badge variant={VARIANTE[b.statut] ?? "outline"}>{LIBELLE_STATUT_BON[b.statut as StatutBon] ?? b.statut}</Badge>
                <span className="text-xs text-muted-foreground">{recues}/{b.lignes.length} ligne(s) reçue(s)</span>
                <span className="ml-auto" />
                {p.showFinance && (
                  <span className="text-sm">
                    {formatCAD(b.montant)}
                    {b.facture > 0 && <span className="text-muted-foreground"> · facturé {formatCAD(b.facture)}</span>}
                    {b.engage > 0 && <span className="font-medium"> · engagé {formatCAD(b.engage)}</span>}
                  </span>
                )}
                <Button asChild size="sm" variant="outline">
                  <Link href={`/projets/${p.projectId}/bons/${b.id}`} target="_blank"><Printer className="h-4 w-4" /> Imprimer</Link>
                </Button>
              </div>
              {b.avertissement && <p className="text-sm text-warning">{b.avertissement}</p>}
              <div className="flex flex-wrap items-center gap-2">
                {p.peutEmettre && peutEmettre(b.statut) && (
                  <Button size="sm" disabled={enCours} onClick={async () => {
                    if (await confirmer({ titre: `Émettre ${b.numero} ?`, message: "Le montant du bon devient un coût engagé du projet et ses articles passent « commandé ». Rien n'est envoyé au fournisseur : imprimez le bon.", action: "Émettre" })) faire(() => emettreBonCommande(b.id), `${b.numero} émis.`);
                  }}>Émettre (approuver)</Button>
                )}
                {p.peutGerer && peutRecevoir(b.statut) && (
                  <>
                    <Button size="sm" variant="outline" disabled={enCours} onClick={() => faire(() => recevoirBonCommande(b.id, "tout"), `${b.numero} reçu au complet.`)}>Tout reçu</Button>
                    <Button size="sm" variant="outline" disabled={enCours} onClick={() => setReception(b)}>Réception partielle</Button>
                  </>
                )}
                {p.showFinance && peutLierFacture(b.statut) && facturesLibres.length > 0 && (
                  <LierFacture factures={facturesLibres} disabled={enCours} onLier={(billId) => faire(() => lierFactureBonCommande(b.id, billId), "Facture liée : l'engagé baisse d'autant.")} />
                )}
                {p.showFinance && peutAnnuler(b.statut, { recu: b.lignes.some((l) => l.quantiteRecue > 0), factures: b.factures.length }) && (
                  <Button size="sm" variant="ghost" disabled={enCours} onClick={async () => {
                    if (await confirmer({ titre: `Annuler ${b.numero} ?`, message: "Le bon reste dans l'historique ; ses articles redeviennent « à acheter ».", action: "Annuler le bon", annuler: "Garder" })) faire(() => annulerBonCommande(b.id), `${b.numero} annulé.`);
                  }}>Annuler le bon</Button>
                )}
              </div>
              {p.showFinance && b.factures.length > 0 && (
                <ul className="text-sm text-muted-foreground">
                  {b.factures.map((f) => (
                    <li key={f.id} className="flex items-center gap-2">
                      Facture {f.numero} ({f.statut.toLowerCase()}) · {formatCAD(f.sousTotal)}
                      <button type="button" className="text-primary hover:underline" disabled={enCours} onClick={() => faire(() => lierFactureBonCommande(b.id, f.id, true), "Facture déliée.")}>délier</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </CardContent>

      {nouveau && (
        <NouveauBon fournisseurs={p.fournisseurs} showFinance={p.showFinance} enCours={enCours} onFermer={() => setNouveau(false)}
          onCreer={(c) => faire(() => creerBonManuel(p.projectId, c), "Bon créé en brouillon.", () => setNouveau(false))} />
      )}
      {reception && (
        <Reception bon={reception} enCours={enCours} onFermer={() => setReception(null)}
          onRecevoir={(recu) => faire(() => recevoirBonCommande(reception.id, recu), "Réception enregistrée.", () => setReception(null))} />
      )}
    </Card>
  );
}

function LierFacture({ factures, disabled, onLier }: { factures: Reference[]; disabled: boolean; onLier: (billId: string) => void }) {
  const [billId, setBillId] = useState("");
  return (
    <span className="flex items-center gap-2">
      <ChoixListe value={billId} onChange={setBillId} options={factures.map((f) => ({ valeur: f.id, libelle: f.libelle }))} vide="Lier une facture…" aria-label="Facture fournisseur à lier" className="h-9 w-64" />
      <Button size="sm" variant="outline" disabled={disabled || !billId} onClick={() => { onLier(billId); setBillId(""); }}>Lier</Button>
    </span>
  );
}

interface LigneForm { description: string; quantite: string; prixUnitaire: string }

function NouveauBon({ fournisseurs, showFinance, enCours, onFermer, onCreer }: {
  fournisseurs: Reference[]; showFinance: boolean; enCours: boolean; onFermer: () => void;
  onCreer: (c: { vendorId: string | null; fournisseur: string | null; type: string; note: string | null; lignes: LigneForm[] }) => void;
}) {
  const [vendorId, setVendorId] = useState("");
  const [fournisseur, setFournisseur] = useState("");
  const [type, setType] = useState<string>("MATERIAUX");
  const [note, setNote] = useState("");
  const [lignes, setLignes] = useState<LigneForm[]>([{ description: "", quantite: "1", prixUnitaire: "" }]);
  const maj = (i: number, champ: keyof LigneForm, v: string) => setLignes((ls) => ls.map((l, j) => (j === i ? { ...l, [champ]: v } : l)));
  return (
    <Dialog open onOpenChange={(o) => !o && onFermer()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Nouveau bon de commande</DialogTitle>
          <DialogDescription>Créé en brouillon (pas encore engagé). Aucune information du client n'y figure ; rien n'est envoyé au fournisseur.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="bon-fournisseur">Fournisseur</Label>
            <ChoixListe id="bon-fournisseur" value={vendorId} onChange={setVendorId} options={fournisseurs.map((f) => ({ valeur: f.id, libelle: f.libelle }))} vide="Autre (texte libre)" />
            {!vendorId && <Input aria-label="Nom du fournisseur" placeholder="Nom du fournisseur" value={fournisseur} onChange={(e) => setFournisseur(e.target.value)} />}
          </div>
          <div className="space-y-1">
            <Label htmlFor="bon-type">Type</Label>
            <select id="bon-type" className={CLASSE_SELECT} value={type} onChange={(e) => setType(e.target.value)}>
              {TYPES_BON.map((t) => <option key={t} value={t}>{LIBELLE_TYPE_BON[t]}</option>)}
            </select>
          </div>
        </div>
        <div className="space-y-2">
          <Label>Lignes</Label>
          {lignes.map((l, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input aria-label="Description" placeholder="Description" value={l.description} onChange={(e) => maj(i, "description", e.target.value)} className="flex-1" />
              <Input aria-label="Quantité" inputMode="decimal" value={l.quantite} onChange={(e) => maj(i, "quantite", e.target.value)} className="w-24" />
              {showFinance && <Input aria-label="Prix unitaire" inputMode="decimal" placeholder="Prix unit." value={l.prixUnitaire} onChange={(e) => maj(i, "prixUnitaire", e.target.value)} className="w-28" />}
              <Button size="icon" variant="ghost" aria-label="Retirer la ligne" disabled={lignes.length === 1} onClick={() => setLignes((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button size="sm" variant="outline" onClick={() => setLignes((ls) => [...ls, { description: "", quantite: "1", prixUnitaire: "" }])}><Plus className="h-4 w-4" /> Ligne</Button>
        </div>
        <div className="space-y-1">
          <Label htmlFor="bon-note">Note interne</Label>
          <Input id="bon-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFermer}>Fermer</Button>
          <Button disabled={enCours} onClick={() => onCreer({ vendorId: vendorId || null, fournisseur: vendorId ? null : fournisseur || null, type, note: note || null, lignes })}>Créer le brouillon</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Reception({ bon, enCours, onFermer, onRecevoir }: { bon: BonVue; enCours: boolean; onFermer: () => void; onRecevoir: (recu: { ligneId: string; quantiteRecue: number }[]) => void }) {
  const [qte, setQte] = useState<Record<string, string>>(() => Object.fromEntries(bon.lignes.map((l) => [l.id, String(l.quantiteRecue)])));
  return (
    <Dialog open onOpenChange={(o) => !o && onFermer()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Réception de {bon.numero}</DialogTitle>
          <DialogDescription>Quantité reçue À CE JOUR pour chaque ligne (cumul).</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {bon.lignes.map((l) => (
            <div key={l.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1">{l.description}</span>
              <span className="text-muted-foreground">sur {fmtQuantite(l.quantite)}</span>
              <Input aria-label={`Reçu : ${l.description}`} inputMode="decimal" className="w-24" value={qte[l.id] ?? ""} onChange={(e) => setQte((q) => ({ ...q, [l.id]: e.target.value }))} />
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFermer}>Fermer</Button>
          <Button disabled={enCours} onClick={() => onRecevoir(bon.lignes.map((l) => ({ ligneId: l.id, quantiteRecue: Number((qte[l.id] ?? "0").replace(",", ".")) || 0 })))}>Enregistrer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
