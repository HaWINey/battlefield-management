"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Champ, useErreursChamps } from "@/components/ui/champ";
import { regles, toutes } from "@/components/ui/champ-logique";
import { TYPES_FOURNISSEUR } from "@/lib/fournisseurs/types";
import { majFournisseur } from "../actions";

/** L11-10 : vérifiés à la sortie du champ et avant l'envoi (le serveur garde sa validation). */
const REGLES = {
  nom: toutes(regles.requis("Le nom est requis.")),
  telephone: regles.telephone(),
  courriel: regles.courriel(),
};

const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

export interface FicheFournisseurVue {
  id: string; nom: string; typeFournisseur: string | null; telephone: string | null; courriel: string | null;
  siteWeb: string | null; ville: string | null; adresse: string | null; notes: string | null; actif: boolean;
}

/** Modifier la fiche (type, coordonnées, notes) — la fiche est partagée avec la comptabilité. */
export function FicheFournisseurForm({ v }: { v: FicheFournisseurVue }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const { erreurs, surSortie, verifierAvantEnvoi, formRef } = useErreursChamps(REGLES);
  return (
    <form
      ref={formRef}
      noValidate
      action={(fd) => {
        if (!verifierAvantEnvoi(fd)) return;
        start(async () => {
          const r = await majFournisseur(v.id, fd);
          if (r.ok) { toast.success("Fournisseur mis à jour"); router.refresh(); } else toast.error(r.error ?? "Erreur");
        });
      }}
      className="grid gap-3 sm:grid-cols-2"
    >
      <Champ id="fournisseur-nom" libelle="Nom" requis erreur={erreurs.nom}>
        <Input name="nom" defaultValue={v.nom} required onBlur={surSortie} />
      </Champ>
      <div className="space-y-1">
        <Label htmlFor="fournisseur-type">Type</Label>
        <select id="fournisseur-type" name="typeFournisseur" defaultValue={v.typeFournisseur ?? ""} className={selectCls}>
          <option value="">—</option>
          {TYPES_FOURNISSEUR.map((t) => <option key={t.cle} value={t.cle}>{t.libelle}</option>)}
        </select>
      </div>
      <Champ id="fournisseur-telephone" libelle="Téléphone" erreur={erreurs.telephone}>
        <Input name="telephone" type="tel" inputMode="tel" autoComplete="tel" defaultValue={v.telephone ?? ""} onBlur={surSortie} />
      </Champ>
      <Champ id="fournisseur-courriel" libelle="Courriel" erreur={erreurs.courriel}>
        <Input name="courriel" type="email" inputMode="email" autoComplete="email" defaultValue={v.courriel ?? ""} onBlur={surSortie} />
      </Champ>
      <Champ id="fournisseur-site" libelle="Site web">
        <Input name="siteWeb" inputMode="url" autoComplete="url" defaultValue={v.siteWeb ?? ""} />
      </Champ>
      <Champ id="fournisseur-ville" libelle="Ville">
        <Input name="ville" autoComplete="address-level2" defaultValue={v.ville ?? ""} />
      </Champ>
      <Champ id="fournisseur-adresse" libelle="Adresse" className="sm:col-span-2">
        <Input name="adresse" autoComplete="street-address" defaultValue={v.adresse ?? ""} />
      </Champ>
      <Champ id="fournisseur-notes" libelle="Notes" className="sm:col-span-2">
        <Textarea name="notes" defaultValue={v.notes ?? ""} rows={3} />
      </Champ>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="actif" defaultChecked={v.actif} /> Actif</label>
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enregistrer</Button>
      </div>
    </form>
  );
}

/** Import d'une liste de prix (CSV / Excel exporté d'un compte entrepreneur). */
export function ImportListe({ id }: { id: string }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function envoyer(f: File) {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("fichier", f);
      const r = await fetch(`/api/fournisseurs/${id}/import`, { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; crees?: number; maj?: number; ignorees?: number };
      if (j.ok) {
        toast.success(`Liste importée : ${j.crees} nouveau(x), ${j.maj} mis à jour${j.ignorees ? `, ${j.ignorees} ligne(s) ignorée(s)` : ""}`);
        router.refresh();
      } else toast.error(j.error ?? "Import impossible");
    } finally {
      setBusy(false);
    }
  }
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
      Importer une liste de prix (CSV / Excel)
      <input type="file" accept=".csv,.xlsx,.xls,text/csv" className="hidden" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void envoyer(f); e.target.value = ""; }} />
    </label>
  );
}
