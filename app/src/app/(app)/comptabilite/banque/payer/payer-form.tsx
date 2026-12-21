"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ListeCherchable, type OptionCherchable } from "@/components/ui/liste-cherchable";
import { demanderOperationBancaire } from "../operations-actions";

type Type = "interac" | "facture" | "virement";
const champ = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

export function PayerForm({ interac, fournisseurs, virements, factures }: {
  interac: string[]; fournisseurs: string[]; virements: { cle: string; libelle: string }[]; factures: OptionCherchable[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [type, setType] = useState<Type>("interac");
  const [pour, setPour] = useState("");
  const [montant, setMontant] = useState("");
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState("");
  const [question, setQuestion] = useState("");
  const [reponse, setReponse] = useState("");
  const [billId, setBillId] = useState("");
  const [retour, setRetour] = useState<string | null>(null);

  const choix: OptionCherchable[] = type === "interac" ? interac.map((n) => ({ valeur: n, libelle: n }))
    : type === "facture" ? fournisseurs.map((f) => ({ valeur: f.replace(/\s*\(QC\).*$/, "").replace(/ - Payment code$/, ""), libelle: f }))
    : virements.map((v) => ({ valeur: v.cle, libelle: v.libelle }));

  const envoyer = () => start(async () => {
    const m = Number(montant.replace(",", "."));
    const r = await demanderOperationBancaire({
      type, montant: m,
      ...(type === "interac" ? { destinataire: pour, question, reponse } : type === "facture" ? { fournisseur: pour, reference } : { vers: pour }),
      message, billId: billId || null,
    });
    setRetour(r.ok ? "Demande créée : rien n'est envoyé tant que vous ne l'avez pas approuvée dans Approbations." : `Erreur : ${r.error}`);
    if (r.ok) { setMontant(""); setMessage(""); setQuestion(""); setReponse(""); setBillId(""); }
    router.refresh();
  });

  return (
    <Card>
      <CardHeader><CardTitle>Nouvelle opération</CardTitle></CardHeader>
      <CardContent className="grid gap-3 text-sm md:grid-cols-2">
        <label className="space-y-1">
          <span>Type</span>
          <select className={champ} value={type} onChange={(e) => { setType(e.target.value as Type); setPour(""); }}>
            <option value="interac">Virement Interac</option>
            <option value="facture">Paiement de facture (Revenu Québec, SAAQ…)</option>
            <option value="virement">Virement vers une carte de crédit de l'entreprise</option>
          </select>
        </label>
        <label className="space-y-1">
          <span>{type === "interac" ? "Destinataire (déjà inscrit)" : type === "facture" ? "Fournisseur (déjà inscrit)" : "Vers"}</span>
          <ListeCherchable options={choix} value={pour} onChange={setPour} aria-label="Bénéficiaire" />
        </label>
        <label className="space-y-1">
          <span>Montant ($)</span>
          <input className={champ} inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value)} placeholder="0.00" />
        </label>
        {type === "facture" && (
          <label className="space-y-1"><span>Référence (facultatif)</span><input className={champ} value={reference} onChange={(e) => setReference(e.target.value)} /></label>
        )}
        {type === "interac" && (
          <>
            <label className="space-y-1"><span>Message (facultatif)</span><input className={champ} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
            <label className="space-y-1"><span>Question de sécurité (si pas de dépôt automatique)</span><input className={champ} value={question} onChange={(e) => setQuestion(e.target.value)} /></label>
            <label className="space-y-1"><span>Réponse</span><input className={champ} value={reponse} onChange={(e) => setReponse(e.target.value)} /></label>
          </>
        )}
        <label className="space-y-1 md:col-span-2">
          <span>Facture fournisseur payée (facultatif : le paiement sera comptabilisé)</span>
          <ListeCherchable options={factures} value={billId} onChange={setBillId} vide="— Aucune —" aria-label="Facture fournisseur" />
        </label>
        <div className="flex items-center gap-3 md:col-span-2">
          <Button disabled={pending || !pour || !(Number(montant.replace(",", ".")) > 0)} onClick={envoyer}>Demander l&apos;approbation</Button>
          {retour && <span>{retour}</span>}
        </div>
      </CardContent>
    </Card>
  );
}
