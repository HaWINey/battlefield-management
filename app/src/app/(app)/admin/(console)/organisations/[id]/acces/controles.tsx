"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { attribuerPlanOrganisation, definirAccesOrganisation, recalculerStockageOrganisation } from "./actions";

function useEnvoi() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const envoyer = (f: () => Promise<{ ok: boolean; error?: string }>, succes = "Enregistré") =>
    start(async () => {
      const r = await f();
      if (r.ok) {
        toast.success(succes);
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  return { pending, envoyer };
}

const SELECT = "h-8 rounded-md border bg-background px-2 text-sm";

/** Interrupteur d'une fonction : héritée du plan, ou surchargée (oui / non) avec un motif. */
export function ChoixFonction({ orgId, cle, surchargee, effective, motif }: { orgId: string; cle: string; surchargee: boolean; effective: boolean; motif: string | null }) {
  const { pending, envoyer } = useEnvoi();
  const [valeur, setValeur] = useState(surchargee ? (effective ? "oui" : "non") : "plan");
  const [texte, setTexte] = useState(motif ?? "");
  return (
    <div className="flex flex-wrap items-center gap-2" data-choix-fonction={cle}>
      <select className={SELECT} value={valeur} onChange={(e) => setValeur(e.target.value)} disabled={pending} aria-label={`Accès ${cle}`}>
        <option value="plan">Hériter du plan</option>
        <option value="oui">Activée (surcharge)</option>
        <option value="non">Désactivée (surcharge)</option>
      </select>
      {valeur !== "plan" && <Input className="h-8 w-48" placeholder="Motif" value={texte} onChange={(e) => setTexte(e.target.value)} disabled={pending} />}
      <Button size="sm" variant="outline" disabled={pending} onClick={() => envoyer(() => definirAccesOrganisation(orgId, cle, valeur === "plan" ? "plan" : valeur === "oui", texte))}>
        OK
      </Button>
    </div>
  );
}

/** Limite : héritée du plan, ou surchargée (nombre, ou « aucune limite » si la clé n'a pas de plafond absolu). */
export function ChoixLimite({ orgId, cle, surchargee, effective, plafond, motif }: { orgId: string; cle: string; surchargee: boolean; effective: number | null; plafond: number | null; motif: string | null }) {
  const { pending, envoyer } = useEnvoi();
  const [mode, setMode] = useState(surchargee ? (effective === null ? "aucune" : "valeur") : "plan");
  const [nombre, setNombre] = useState(effective === null ? "" : String(effective));
  const [texte, setTexte] = useState(motif ?? "");
  const valeur = (): number | null | "plan" => (mode === "plan" ? "plan" : mode === "aucune" ? null : Number(nombre.replace(",", ".")));
  return (
    <div className="flex flex-wrap items-center gap-2" data-choix-limite={cle}>
      <select className={SELECT} value={mode} onChange={(e) => setMode(e.target.value)} disabled={pending} aria-label={`Limite ${cle}`}>
        <option value="plan">Hériter du plan</option>
        <option value="valeur">Valeur (surcharge)</option>
        {plafond === null && <option value="aucune">Aucune limite (surcharge)</option>}
      </select>
      {mode === "valeur" && <Input className="h-8 w-24" inputMode="decimal" value={nombre} onChange={(e) => setNombre(e.target.value)} disabled={pending} />}
      {mode !== "plan" && <Input className="h-8 w-48" placeholder="Motif" value={texte} onChange={(e) => setTexte(e.target.value)} disabled={pending} />}
      <Button size="sm" variant="outline" disabled={pending} onClick={() => envoyer(() => definirAccesOrganisation(orgId, cle, valeur(), texte))}>
        OK
      </Button>
    </div>
  );
}

export function ChoixPlan({ orgId, planId, plans }: { orgId: string; planId: string | null; plans: { id: string; code: string; nom: string }[] }) {
  const { pending, envoyer } = useEnvoi();
  const [choix, setChoix] = useState(planId ?? "");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className={SELECT} value={choix} onChange={(e) => setChoix(e.target.value)} disabled={pending} aria-label="Plan">
        {!planId && <option value="">(aucun)</option>}
        {plans.map((p) => (
          <option key={p.id} value={p.id}>{p.code} — {p.nom}</option>
        ))}
      </select>
      <Button size="sm" variant="outline" disabled={pending || !choix || choix === planId} onClick={() => envoyer(() => attribuerPlanOrganisation(orgId, choix), "Plan attribué")}>
        Attribuer
      </Button>
    </div>
  );
}

export function BoutonRecalcul({ orgId }: { orgId: string }) {
  const { pending, envoyer } = useEnvoi();
  return (
    <Button size="sm" variant="outline" disabled={pending} onClick={() => envoyer(() => recalculerStockageOrganisation(orgId), "Stockage recalculé")}>
      Recalculer maintenant
    </Button>
  );
}
