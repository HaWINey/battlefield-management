"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn, formatCAD } from "@/lib/utils";
import { ecritureManuelle, paiementCarte, remiseTaxes, transfertComptes, type ResultatOperation } from "../operations-actions";

export type OngletOperation = "remise" | "transfert" | "carte" | "manuelle";

export interface CompteChoix { id: string; libelle: string; numero: string }

export interface TrimestreRemise {
  periode: string;
  label: string;
  au: string;
  tpsPercue: number;
  cti: number;
  tvqPercue: number;
  rti: number;
  aRemettre: number;
  dejaRemise: string | null;
}

const ONGLETS: { cle: OngletOperation; label: string }[] = [
  { cle: "remise", label: "Remise TPS/TVQ" },
  { cle: "transfert", label: "Transfert entre comptes" },
  { cle: "carte", label: "Paiement de carte" },
  { cle: "manuelle", label: "Écriture manuelle" },
];

const num = (s: string) => {
  const n = Number(String(s).replace(",", ".").trim());
  return Number.isFinite(n) ? n : 0;
};

function Choix({ label, valeur, onChange, comptes }: { label: string; valeur: string; onChange: (v: string) => void; comptes: CompteChoix[] }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={valeur} onChange={(e) => onChange(e.target.value)}>
        <option value="">— choisir —</option>
        {comptes.map((c) => <option key={c.id} value={c.id}>{c.libelle}</option>)}
      </select>
    </div>
  );
}

function Montant({ label, valeur, onChange }: { label: string; valeur: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <Input inputMode="decimal" value={valeur} onChange={(e) => onChange(e.target.value)} placeholder="0,00" className="tabular-nums" />
    </div>
  );
}

interface LigneSaisie { accountId: string; debit: string; credit: string; description: string }
const ligneVide = (): LigneSaisie => ({ accountId: "", debit: "", credit: "", description: "" });

export function OperationsForm({
  ongletInitial, periodeInitiale, aujourdhui, comptes, tresorerie, cartes, trimestres,
}: {
  ongletInitial: OngletOperation;
  periodeInitiale: string | null;
  aujourdhui: string;
  comptes: CompteChoix[];
  tresorerie: CompteChoix[];
  cartes: CompteChoix[];
  trimestres: TrimestreRemise[];
}) {
  const router = useRouter();
  const [onglet, setOnglet] = useState<OngletOperation>(ongletInitial);
  const [pending, start] = useTransition();
  const [resultat, setResultat] = useState<ResultatOperation | null>(null);
  const [date, setDate] = useState(aujourdhui);
  const [description, setDescription] = useState("");

  // Remise
  const tInitial = trimestres.find((t) => t.periode === periodeInitiale) ?? trimestres.find((t) => !t.dejaRemise) ?? trimestres[0];
  const [periode, setPeriode] = useState(tInitial?.periode ?? "");
  const [rm, setRm] = useState(() => ({
    tpsPercue: String(tInitial?.tpsPercue ?? ""), cti: String(tInitial?.cti ?? ""), tvqPercue: String(tInitial?.tvqPercue ?? ""), rti: String(tInitial?.rti ?? ""),
  }));
  const trimestre = trimestres.find((t) => t.periode === periode);
  const choisirTrimestre = (p: string) => {
    setPeriode(p);
    const t = trimestres.find((x) => x.periode === p);
    if (t) setRm({ tpsPercue: String(t.tpsPercue), cti: String(t.cti), tvqPercue: String(t.tvqPercue), rti: String(t.rti) });
  };
  const netRemise = num(rm.tpsPercue) - num(rm.cti) + num(rm.tvqPercue) - num(rm.rti);

  // Transfert / carte
  const [banqueId, setBanqueId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [carteId, setCarteId] = useState("");
  const [montant, setMontant] = useState("");

  // Écriture manuelle
  const [lignes, setLignes] = useState<LigneSaisie[]>([ligneVide(), ligneVide()]);
  const totaux = useMemo(() => {
    const d = lignes.reduce((s, l) => s + num(l.debit), 0);
    const c = lignes.reduce((s, l) => s + num(l.credit), 0);
    return { d, c, ecart: Math.round((d - c) * 100) / 100 };
  }, [lignes]);
  const changerLigne = (i: number, champ: keyof LigneSaisie, v: string) => setLignes((ls) => ls.map((l, j) => (j === i ? { ...l, [champ]: v } : l)));

  const soumettre = () => start(async () => {
    setResultat(null);
    let r: ResultatOperation;
    const desc = description.trim() || null;
    if (onglet === "remise") {
      r = await remiseTaxes({ periode, date, banqueId, tpsPercue: num(rm.tpsPercue), cti: num(rm.cti), tvqPercue: num(rm.tvqPercue), rti: num(rm.rti), description: desc });
    } else if (onglet === "transfert") {
      r = await transfertComptes({ date, sourceId: banqueId, destinationId, montant: num(montant), description: desc });
    } else if (onglet === "carte") {
      r = await paiementCarte({ date, carteId, banqueId, montant: num(montant), description: desc });
    } else {
      r = await ecritureManuelle({
        date,
        description: description.trim(),
        lignes: lignes.filter((l) => l.accountId || num(l.debit) || num(l.credit)).map((l) => ({ accountId: l.accountId, debit: num(l.debit), credit: num(l.credit), description: l.description || null })),
      });
    }
    setResultat(r);
    if (r.ok) {
      setMontant("");
      setDescription("");
      if (onglet === "manuelle") setLignes([ligneVide(), ligneVide()]);
      router.refresh();
    }
  });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap gap-1">
            {ONGLETS.map((o) => (
              <button
                key={o.cle}
                type="button"
                onClick={() => { setOnglet(o.cle); setResultat(null); }}
                className={cn("rounded-full px-3 py-1 text-sm", onglet === o.cle ? "bg-primary text-primary-foreground" : "bg-muted hover:text-foreground")}
              >
                {o.label}
              </button>
            ))}
          </div>
          <CardTitle className="text-base">{ONGLETS.find((o) => o.cle === onglet)?.label}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label>Date</Label><Input type="date" value={date} max={aujourdhui} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="space-y-1">
              <Label>Description{onglet === "manuelle" ? "" : " (facultatif)"}</Label>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={onglet === "manuelle" ? "Ex. : reclassement de frais" : ""} />
            </div>
          </div>

          {onglet === "remise" && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Trimestre</Label>
                  <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={periode} onChange={(e) => choisirTrimestre(e.target.value)}>
                    {trimestres.length === 0 && <option value="">Aucun trimestre terminé</option>}
                    {trimestres.map((t) => <option key={t.periode} value={t.periode}>{t.label}{t.dejaRemise ? ` (déjà remis : ${t.dejaRemise})` : ""}</option>)}
                  </select>
                </div>
                <Choix label="Payé depuis" valeur={banqueId} onChange={setBanqueId} comptes={tresorerie} />
              </div>
              {trimestre?.dejaRemise && (
                <p className="text-sm text-destructive">Une remise est déjà enregistrée pour ce trimestre ({trimestre.dejaRemise}). Pour la corriger, contrepassez-la d&apos;abord depuis le journal.</p>
              )}
              <div className="grid gap-3 sm:grid-cols-4">
                <Montant label="TPS perçue (2200)" valeur={rm.tpsPercue} onChange={(v) => setRm({ ...rm, tpsPercue: v })} />
                <Montant label="CTI (1300)" valeur={rm.cti} onChange={(v) => setRm({ ...rm, cti: v })} />
                <Montant label="TVQ perçue (2210)" valeur={rm.tvqPercue} onChange={(v) => setRm({ ...rm, tvqPercue: v })} />
                <Montant label="RTI (1310)" valeur={rm.rti} onChange={(v) => setRm({ ...rm, rti: v })} />
              </div>
              <p className="text-sm">
                {netRemise >= 0 ? "Net payé" : "Remboursement reçu"} : <strong className="tabular-nums">{formatCAD(Math.abs(netRemise))}</strong>
                <span className="text-muted-foreground"> — montants tirés du grand livre pour le trimestre, à ajuster selon la déclaration produite.</span>
              </p>
            </>
          )}

          {onglet === "transfert" && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Choix label="Depuis" valeur={banqueId} onChange={setBanqueId} comptes={tresorerie} />
              <Choix label="Vers" valeur={destinationId} onChange={setDestinationId} comptes={tresorerie} />
              <Montant label="Montant" valeur={montant} onChange={setMontant} />
            </div>
          )}

          {onglet === "carte" && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Choix label="Carte de crédit" valeur={carteId} onChange={setCarteId} comptes={cartes} />
              <Choix label="Payé depuis" valeur={banqueId} onChange={setBanqueId} comptes={tresorerie} />
              <Montant label="Montant" valeur={montant} onChange={setMontant} />
            </div>
          )}

          {onglet === "manuelle" && (
            <div className="space-y-2">
              {lignes.map((l, i) => (
                <div key={i} className="grid grid-cols-[1fr_110px_110px_1fr_36px] items-end gap-2">
                  <Choix label={i === 0 ? "Compte" : ""} valeur={l.accountId} onChange={(v) => changerLigne(i, "accountId", v)} comptes={comptes} />
                  <Montant label={i === 0 ? "Débit" : ""} valeur={l.debit} onChange={(v) => changerLigne(i, "debit", v)} />
                  <Montant label={i === 0 ? "Crédit" : ""} valeur={l.credit} onChange={(v) => changerLigne(i, "credit", v)} />
                  <div className="space-y-1">{i === 0 && <Label>Note</Label>}<Input value={l.description} onChange={(e) => changerLigne(i, "description", e.target.value)} /></div>
                  <Button type="button" variant="ghost" size="icon" disabled={lignes.length <= 2} onClick={() => setLignes((ls) => ls.filter((_, j) => j !== i))} aria-label="Retirer la ligne">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <div className="flex items-center justify-between text-sm">
                <Button type="button" variant="outline" size="sm" className="gap-1" onClick={() => setLignes((ls) => [...ls, ligneVide()])}><Plus className="h-4 w-4" /> Ligne</Button>
                <span className={cn("tabular-nums", totaux.ecart !== 0 ? "text-destructive" : "text-muted-foreground")}>
                  Débits {formatCAD(totaux.d)} · Crédits {formatCAD(totaux.c)}{totaux.ecart !== 0 ? ` · écart ${formatCAD(totaux.ecart)}` : " · équilibrée"}
                </span>
              </div>
            </div>
          )}

          {resultat && !resultat.ok && <p className="text-sm text-destructive">{resultat.error ?? "Erreur"}</p>}
          {resultat?.ok && (
            <p className="text-sm text-success">
              Écriture <Link className="font-medium underline" href={`/comptabilite/journal/${resultat.id}`}>{resultat.numero}</Link> comptabilisée.
            </p>
          )}
          <Button onClick={soumettre} disabled={pending || (onglet === "manuelle" && totaux.ecart !== 0)}>Comptabiliser</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Bon à savoir</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p><strong className="text-foreground">Aucun paiement réel n&apos;est émis.</strong> Ces écritures inscrivent dans les livres un mouvement déjà fait à la banque ou chez Revenu Québec. Pour faire un vrai virement : Banque → Virements et paiements.</p>
          <p>Une écriture comptabilisée ne se modifie pas : on la corrige par une contrepassation (bouton sur la fiche de l&apos;écriture).</p>
          <p>La date doit tomber dans une période ouverte (voir Clôture) et pas dans le futur.</p>
          <p>Les comptes 1100 (clients) et 2000 (fournisseurs) suivent leurs pièces : passez par la facture ou le paiement.</p>
        </CardContent>
      </Card>
    </div>
  );
}
