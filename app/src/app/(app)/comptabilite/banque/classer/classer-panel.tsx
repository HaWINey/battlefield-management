"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ListeCherchable, type OptionCherchable } from "@/components/ui/liste-cherchable";
import { formatCAD } from "@/lib/utils";
import { classerBanqueAuto, classerGroupeBanque } from "../classement-actions";
import { confirmer } from "@/components/ui/confirmation";

interface Groupe {
  cle: string; bankAccountId: string; compteBancaire: string; nature: string; compteSuggere: string | null; taxe: "QC" | "AUCUNE";
  raison: string; n: number; sorties: number; entrees: number; du: string; au: string; exemples: string[];
}

const NATURE: Record<string, string> = { ENTREPRISE: "Entreprise", PERSONNEL: "Personnel", A_VOIR: "À décider" };
const selectCls = "h-9 rounded-md border border-input bg-background px-2 text-sm";

export function ClasserPanel({ groupes, comptes, numeroVersId, nomEntreprise = null }: {
  groupes: Groupe[];
  comptes: OptionCherchable[];
  numeroVersId: Record<string, string>;
  /** « Exemple » pour l'opératrice (libellés d'origine) ; autre entreprise : null → « Entreprise ». */
  nomEntreprise?: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [filtre, setFiltre] = useState("");
  const visibles = useMemo(() => {
    const f = filtre.trim().toLowerCase();
    return f ? groupes.filter((g) => `${g.cle} ${g.exemples.join(" ")} ${g.compteBancaire}`.toLowerCase().includes(f)) : groupes;
  }, [groupes, filtre]);
  const comptesBancaires = [...new Map(groupes.map((g) => [g.bankAccountId, g.compteBancaire])).entries()];

  const lancer = (fn: () => Promise<unknown>, ok: (r: Record<string, unknown>) => string) =>
    start(async () => {
      const r = (await fn()) as { ok: boolean; error?: string } & Record<string, unknown>;
      setMessage(r.ok ? ok(r) : `Erreur : ${r.error}`);
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-6 text-sm">
          <Button size="sm" disabled={pending} onClick={() => lancer(() => classerBanqueAuto(true), (r) => `${r.recusCorriges} reçus reliés, ${r.depensesCreees} dépenses créées, ${r.personnelles} personnelles, ${r.restantes} restantes.`)}>
            Classer automatiquement (règles sûres)
          </Button>
          {comptesBancaires.map(([id, nom]) => (
            <Button key={id} size="sm" variant="outline" disabled={pending}
              onClick={async () => { if ((await confirmer(`Tous les marchands INCONNUS de « ${nom} » → personnel ?`))) lancer(() => classerGroupeBanque(id, "__inconnus__", { type: "PERSONNEL" }), (r) => `${r.ignorees} transactions marquées personnelles.`); }}>
              Inconnus de {nom.replace(/^.*— /, "")} → personnel
            </Button>
          ))}
          <input className={`${selectCls} ml-auto w-56`} placeholder="Filtrer (marchand…)" value={filtre} onChange={(e) => setFiltre(e.target.value)} />
        </CardContent>
      </Card>
      {message && <p className="text-sm">{message}</p>}
      <div className="space-y-2">
        {visibles.map((g) => (
          <LigneGroupe key={`${g.bankAccountId}|${g.cle}`} nomEntreprise={nomEntreprise} g={g} comptes={comptes} compteDefaut={g.compteSuggere ? numeroVersId[g.compteSuggere] ?? "" : ""} pending={pending}
            onDecider={(d) => lancer(() => classerGroupeBanque(g.bankAccountId, g.cle, d), (r) => `« ${g.cle} » : ${r.classees} dépenses créées, ${r.ignorees} personnelles${Number(r.erreurs) ? `, ${r.erreurs} à faire à la main (entrées d'argent)` : ""}.`)} />
        ))}
        {visibles.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Rien à classer.</p>}
      </div>
    </div>
  );
}

function LigneGroupe({ g, comptes, compteDefaut, pending, onDecider, nomEntreprise = null }: {
  g: Groupe; comptes: OptionCherchable[]; compteDefaut: string; pending: boolean; nomEntreprise?: string | null;
  onDecider: (d: { type: "PERSONNEL" } | { type: "DEPENSE"; compteId: string; taxe: "QC" | "AUCUNE" }) => void;
}) {
  const [compteId, setCompteId] = useState(compteDefaut);
  const [taxe, setTaxe] = useState<"QC" | "AUCUNE">(g.taxe);
  const virement = /^(VIREMENT|PAIE|DEPOT|TRANSFERT|PAIEMENT_CARTE|GOUVERNEMENT|RETRAIT|CHEQUE)/.test(g.cle);
  return (
    <Card>
      <CardContent className="grid gap-3 pt-4 text-sm lg:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{g.cle}</span>
            <Badge variant={g.nature === "A_VOIR" ? "secondary" : "default"}>{g.nature === "ENTREPRISE" && nomEntreprise ? nomEntreprise : NATURE[g.nature] ?? g.nature}</Badge>
            <span className="text-muted-foreground">{g.n} transaction{g.n > 1 ? "s" : ""} · {g.sorties ? `${formatCAD(g.sorties)} sortis` : ""}{g.entrees ? ` · ${formatCAD(g.entrees)} entrés` : ""} · {g.du} → {g.au}</span>
          </div>
          <p className="truncate text-xs text-muted-foreground">{g.compteBancaire} · {g.raison} · ex. : {g.exemples.join(" | ")}</p>
        </div>
        {virement ? (
          <p className="self-center text-xs text-muted-foreground">Virement / paie : à relier dans la fiche du compte (facture, paie, actionnaire).</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <ListeCherchable options={comptes} value={compteId} onChange={setCompteId} placeholder="Compte de charge" className="w-64" aria-label="Compte de charge" />
            <select className={selectCls} value={taxe} onChange={(e) => setTaxe(e.target.value as "QC" | "AUCUNE")} aria-label="Taxes">
              <option value="QC">TPS + TVQ incluses</option>
              <option value="AUCUNE">Sans taxes</option>
            </select>
            <Button size="sm" disabled={pending || !compteId || !g.sorties} onClick={() => onDecider({ type: "DEPENSE", compteId, taxe })}>{nomEntreprise ? `Dépenses de ${nomEntreprise}` : "Dépenses de l'entreprise"}</Button>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => onDecider({ type: "PERSONNEL" })}>Personnel</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
