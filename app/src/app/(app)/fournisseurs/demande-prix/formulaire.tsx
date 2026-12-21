"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { envoyerDemande } from "./actions";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { confirmer } from "@/components/ui/confirmation";

const champ = "h-9 rounded-md border border-input bg-background px-2 text-sm";

export function FormDemande({ fournisseurs, materiaux, fournisseurInitial, prerempli, estimateId, adresseInitiale }: {
  fournisseurs: { id: string; nom: string; courriel: string | null; typeFournisseur: string | null }[];
  materiaux: { id: string; code: string; nom: string; unite: string; categorie: string }[];
  fournisseurInitial: string; prerempli: Record<string, number>; estimateId: string | null; adresseInitiale: string;
}) {
  const router = useRouter();
  const [vendorId, setVendorId] = useState(fournisseurInitial);
  const v = fournisseurs.find((f) => f.id === vendorId);
  const [courriel, setCourriel] = useState(v?.courriel ?? "");
  const [contact, setContact] = useState("");
  const [choix, setChoix] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(prerempli).map(([k, q]) => [k, String(q)])));
  const [filtre, setFiltre] = useState("");
  const [adresse, setAdresse] = useState(adresseInitiale);
  const [date, setDate] = useState("");
  const [message, setMessage] = useState("");
  const [busy, start] = useTransition();
  const categories = useMemo(() => [...new Set(materiaux.map((m) => m.categorie))], [materiaux]);
  const visibles = materiaux.filter((m) => !filtre || m.categorie === filtre || `${m.nom} ${m.code}`.toLowerCase().includes(filtre.toLowerCase()));
  const choisis = Object.keys(choix);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <section className="space-y-2 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold">Matériaux ({choisis.length})</p>
          <select className={`${champ} ml-auto`} value={categories.includes(filtre) ? filtre : ""} onChange={(e) => setFiltre(e.target.value)}>
            <option value="">Toutes les catégories</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <Input className="h-9 w-48" placeholder="Chercher" value={categories.includes(filtre) ? "" : filtre} onChange={(e) => setFiltre(e.target.value)} />
        </div>
        <div className="max-h-[60vh] divide-y overflow-y-auto rounded border">
          {visibles.map((m) => (
            <label key={m.id} className="flex items-center gap-2 px-2 py-1.5 text-sm">
              <input type="checkbox" checked={m.id in choix} onChange={(e) => setChoix((c) => { const n = { ...c }; if (e.target.checked) n[m.id] = ""; else delete n[m.id]; return n; })} />
              <span className="flex-1">{m.nom}<span className="ml-1 text-xs text-muted-foreground">{m.categorie}</span></span>
              {m.id in choix && <><Input className="h-8 w-24" inputMode="decimal" placeholder="quantité" value={choix[m.id]} onChange={(e) => setChoix((c) => ({ ...c, [m.id]: e.target.value }))} /><span className="w-16 text-xs text-muted-foreground">{m.unite}</span></>}
            </label>
          ))}
        </div>
      </section>
      <section className="space-y-3 rounded-lg border bg-card p-4 text-sm">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Fournisseur
          <ListeCherchable value={vendorId} onChange={(v) => { setVendorId(v); setCourriel(fournisseurs.find((f) => f.id === v)?.courriel ?? ""); }} vide="— choisir —" options={fournisseurs.map((f) => ({ valeur: f.id, libelle: `${f.nom}${f.courriel ? "" : " (sans courriel)"}`, recherche: f.courriel ?? "" }))} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Courriel du destinataire
          <Input value={courriel} onChange={(e) => setCourriel(e.target.value)} placeholder="ventes@fournisseur.ca" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Nom du contact (facultatif)
          <Input value={contact} onChange={(e) => setContact(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Adresse de livraison (facultatif)
          <Input value={adresse} onChange={(e) => setAdresse(e.target.value)} placeholder="Ville ou adresse du chantier" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Date souhaitée (facultatif)
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Message (facultatif)
          <Textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <Button
          className="w-full" disabled={busy || !vendorId || !courriel || !choisis.length}
          onClick={async () => {
            if (!(await confirmer(`Envoyer la demande de prix (${choisis.length} matériaux) à ${courriel}?`))) return;
            start(async () => {
              const r = await envoyerDemande({
                vendorId, courriel, contactNom: contact.trim() || null, adresseLivraison: adresse.trim() || null, dateSouhaitee: date || null, message: message.trim() || null, estimateId,
                materiaux: choisis.map((id) => ({ materialId: id, quantite: Number(String(choix[id]).replace(",", ".")) || null })),
              });
              if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
              toast.success("Demande envoyée");
              router.push(`/fournisseurs/${vendorId}`);
            });
          }}
        >Envoyer la demande</Button>
        <p className="text-xs text-muted-foreground">Signée au nom de l&apos;entreprise. Aucun de nos prix n&apos;est montré. Le fournisseur peut se désabonner.</p>
      </section>
    </div>
  );
}
