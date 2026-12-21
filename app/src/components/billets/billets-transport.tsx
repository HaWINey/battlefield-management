"use client";

/**
 * L9-09 (vague 22) — « Billets de transport et de pesée » du projet (onglet Travaux) : saisie, totaux par matériau,
 * confirmation, et rapprochement PROPOSÉ avec une facture fournisseur (lien seulement, aucune écriture comptable).
 * La photo du billet = un document déjà téléversé (numéro du document ou reçu du Scanner via le connecteur).
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Paperclip, Plus, Truck } from "lucide-react";
import { LIBELLE_STATUT_BILLET, type EntreeBillet, type TotalMateriau } from "@/lib/terrassement/billets";
import type { BilletLu, PropositionFacture } from "@/lib/terrassement/billets-serveur";
import { ajouterBillet, detacherBillet, modifierBillet, propositionBillets, rapprocherBillets } from "@/lib/terrassement/billets-actions";
import { confirmer } from "@/components/ui/confirmation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { jourQuebec } from "@/lib/projects/calendrier";

const choix = "h-9 rounded-md border bg-background px-2 text-sm";
const t3 = (n: number) => n.toLocaleString("fr-CA", { maximumFractionDigits: 3 });

interface Props {
  projectId: string;
  billets: BilletLu[];
  totaux: TotalMateriau[];
  sansBordereau: string[];
  fournisseurs: { id: string; nom: string }[];
  factures: { id: string; libelle: string }[];
  peutModifier: boolean;
  peutRapprocher: boolean;
}

export function BilletsTransport({ projectId, billets, totaux, sansBordereau, fournisseurs, factures, peutModifier, peutRapprocher }: Props) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const vide: EntreeBillet = { date: jourQuebec(new Date()), sens: "ENTRANT", numero: "", vendorId: "", materiau: "", tonnes: "", m3: "", provenance: "", destination: "", bordereauTraces: "" };
  const [e, setE] = useState<EntreeBillet>(vide);
  const [factureId, setFactureId] = useState("");
  const [prop, setProp] = useState<PropositionFacture | null>(null);
  const [coches, setCoches] = useState<string[]>([]);

  const lancer = (fn: () => Promise<{ ok: boolean; error?: string }>, apres?: () => void) =>
    demarrer(async () => {
      const r = await fn();
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      apres?.();
      router.refresh();
    });
  const champ = (k: keyof EntreeBillet) => ({ value: (e[k] as string | undefined) ?? "", onChange: (ev: { target: { value: string } }) => setE({ ...e, [k]: ev.target.value }) });

  const voirProposition = (id: string) => {
    setFactureId(id);
    setProp(null);
    if (!id) return;
    demarrer(async () => {
      const r = await propositionBillets(id);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      setProp(r.proposition);
      setCoches(r.proposition.candidats.map((b) => b.id));
    });
  };

  return (
    <div className="space-y-4" data-billets-transport>
      {totaux.length > 0 && (
        <div className="flex flex-wrap gap-2 text-sm">
          {totaux.map((t) => (
            <span key={`${t.sens}-${t.materiau}`} className="rounded-md border bg-muted/40 px-2.5 py-1">
              {t.sens === "SORTANT" ? "Sorti" : "Reçu"} · {t.materiau} : <strong>{t3(t.tonnes)} t</strong>{t.m3 > 0 ? ` / ${t3(t.m3)} m³` : ""} ({t.nb} billet{t.nb > 1 ? "s" : ""})
            </span>
          ))}
        </div>
      )}

      {billets.length > 0 ? (
        <ul className="space-y-1.5">
          {billets.map((b) => (
            <li key={b.id} className={cn("flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm", sansBordereau.includes(b.id) ? "border-destructive-bord bg-destructive-doux text-destructive" : b.statut === "A_CONFIRMER" ? "border-warning-bord bg-warning-doux" : "")}>
              <Truck className="h-4 w-4 shrink-0 opacity-60" />
              <span className="min-w-0 flex-1">
                {b.date}{b.numero ? ` · n° ${b.numero}` : ""} · {b.vendorNom ?? "fournisseur ?"} · {b.materiau ?? "matériau ?"} · {b.tonnes != null ? `${t3(b.tonnes)} t` : "— t"}{b.m3 != null ? ` · ${t3(b.m3)} m³` : ""}
                {(b.provenance || b.destination) && <span className="opacity-70"> · {b.provenance ?? "?"} → {b.destination ?? "?"}</span>}
                {sansBordereau.includes(b.id) && <strong> · sols contaminés : bordereau Traces Québec manquant</strong>}
              </span>
              <span className="text-xs opacity-70">{b.sens === "SORTANT" ? "Sortant" : "Entrant"} · {LIBELLE_STATUT_BILLET[b.statut]}</span>
              {b.documentId && <a href={`/api/files/${b.documentId}`} target="_blank" rel="noreferrer" aria-label="Photo du billet"><Paperclip className="h-4 w-4" /></a>}
              {peutModifier && b.statut === "A_CONFIRMER" && (
                <button type="button" disabled={enCours} className="text-xs underline-offset-2 hover:underline" onClick={() => lancer(() => modifierBillet(b.id, { confirmer: true }))}>Confirmer</button>
              )}
              {peutRapprocher && b.billId && (
                <button type="button" disabled={enCours} className="text-xs underline-offset-2 hover:underline" onClick={() => lancer(() => detacherBillet(b.id))}>Détacher</button>
              )}
              {peutModifier && !b.billId && (
                <button type="button" disabled={enCours} className="text-xs underline-offset-2 hover:underline" onClick={async () => { if (await confirmer("Retirer ce billet ?")) lancer(() => modifierBillet(b.id, { retirer: true })); }}>Retirer</button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Aucun billet de transport ou de pesée pour ce projet.</p>
      )}

      {peutModifier && (
        <form className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6" onSubmit={(ev) => { ev.preventDefault(); lancer(() => ajouterBillet(projectId, e), () => setE({ ...vide, date: e.date, vendorId: e.vendorId })); }}>
          <Input type="date" aria-label="Date" {...champ("date")} />
          <Input aria-label="N° du billet" placeholder="N° du billet" {...champ("numero")} maxLength={60} />
          <select className={choix} aria-label="Fournisseur" {...champ("vendorId")}>
            <option value="">Fournisseur…</option>
            {fournisseurs.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
          </select>
          <Input aria-label="Matériau" placeholder="Matériau (ex. MG-20)" {...champ("materiau")} maxLength={120} />
          <Input aria-label="Tonnes" placeholder="Tonnes" inputMode="decimal" {...champ("tonnes")} />
          <Input aria-label="m³" placeholder="m³" inputMode="decimal" {...champ("m3")} />
          <select className={choix} aria-label="Sens" {...champ("sens")}>
            <option value="ENTRANT">Entrant (livré)</option>
            <option value="SORTANT">Sortant (évacué)</option>
          </select>
          <Input aria-label="Provenance" placeholder="Provenance" {...champ("provenance")} maxLength={120} />
          <Input aria-label="Destination" placeholder="Destination" {...champ("destination")} maxLength={120} />
          <Input aria-label="Bordereau Traces Québec" placeholder="Bordereau Traces Québec" {...champ("bordereauTraces")} maxLength={60} />
          <Button type="submit" size="sm" disabled={enCours} className="sm:col-span-1">{enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Ajouter le billet</Button>
        </form>
      )}

      {peutRapprocher && factures.length > 0 && (
        <div className="rounded-md border p-3 text-sm">
          <p className="mb-2 font-medium">Rapprocher d&apos;une facture fournisseur <span className="font-normal text-muted-foreground">(lien seulement : aucune écriture comptable)</span></p>
          <select className={choix} value={factureId} onChange={(ev) => voirProposition(ev.target.value)} aria-label="Facture fournisseur">
            <option value="">Choisir une facture…</option>
            {factures.map((f) => <option key={f.id} value={f.id}>{f.libelle}</option>)}
          </select>
          {prop && (
            <div className="mt-2 space-y-2">
              {prop.candidats.length === 0 ? (
                <p className="text-muted-foreground">Aucun billet non rattaché de ce fournisseur dans les 45 jours avant la facture.</p>
              ) : (
                <ul className="space-y-1">
                  {prop.candidats.map((b) => (
                    <li key={b.id}>
                      <label className="flex items-center gap-2">
                        <input type="checkbox" className="h-4 w-4" checked={coches.includes(b.id)} onChange={(ev) => setCoches(ev.target.checked ? [...coches, b.id] : coches.filter((x) => x !== b.id))} />
                        {b.date}{b.numero ? ` · n° ${b.numero}` : ""} · {b.materiau ?? "?"} · {b.tonnes != null ? `${t3(b.tonnes)} t` : "— t"}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <p className={cn(prop.ecartSignale && "font-medium text-destructive")}>
                Billets (tous les candidats et ceux déjà rattachés) : {t3(prop.tonnesBillets)} t
                {prop.tonnesFacturees != null ? ` · facturé : ${t3(prop.tonnesFacturees)} t · écart : ${t3(prop.ecartTonnes ?? 0)} t (${prop.ecartPourcent ?? 0} %)` : " · aucune ligne en tonnes sur la facture"}
              </p>
              {coches.length > 0 && (
                <Button type="button" size="sm" disabled={enCours} onClick={() => lancer(() => rapprocherBillets(prop.facture.id, coches), () => { setProp(null); setFactureId(""); })}>
                  Rattacher {coches.length} billet{coches.length > 1 ? "s" : ""} à {prop.facture.numero}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
