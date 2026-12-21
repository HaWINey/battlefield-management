"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { chercherProduits, lierProduit } from "./actions";

type Resultat = Awaited<ReturnType<typeof chercherProduits>>[number];
const cad = (x: number) => x.toLocaleString("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 4 });

/** R50 — Chercher un produit d'un fournisseur et le relier au matériau (prix ÷ facteur = prix par unité du matériau). */
export function LierProduit({ materialId, nom, unite }: { materialId: string; nom: string; unite: string }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [q, setQ] = useState(nom);
  const [res, setRes] = useState<Resultat[] | null>(null);
  const [facteurs, setFacteurs] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();
  const chercher = () => start(async () => {
    const r = await chercherProduits(materialId, q);
    setRes(r);
    setFacteurs(Object.fromEntries(r.map((x) => [x.id, x.facteur === null ? "" : String(x.facteur)])));
  });
  if (!ouvert) return <button type="button" className="text-xs text-primary hover:underline" onClick={() => { setOuvert(true); chercher(); }}>Relier un produit du catalogue…</button>;
  return (
    <div className="mt-1 space-y-1 rounded border bg-muted/30 p-2 text-xs">
      <div className="flex gap-1">
        <input className="h-8 flex-1 rounded-md border border-input bg-background px-2" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && chercher()} />
        <button type="button" className="rounded-md border px-2" onClick={chercher}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Chercher"}</button>
        <button type="button" className="px-1 text-muted-foreground" onClick={() => setOuvert(false)}>fermer</button>
      </div>
      {res && !res.length && <p className="text-muted-foreground">Aucun produit ressemblant. Essayez d&apos;autres mots (ex. la marque).</p>}
      {res?.map((r) => {
        const f = Number((facteurs[r.id] ?? "").replace(",", "."));
        return (
          <div key={r.id} className="flex flex-wrap items-center gap-2 border-t pt-1">
            <span className="min-w-[14rem] flex-1">{r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="hover:underline">{r.nomProduit}</a> : r.nomProduit}<span className="block text-muted-foreground">{r.fournisseur} · {r.prix !== null ? cad(r.prix) : "—"} · {r.date}</span></span>
            <label className="flex items-center gap-1" title={`Combien de ${unite} dans une unité vendue`}>
              <input className="h-7 w-16 rounded border border-input bg-background px-1" inputMode="decimal" value={facteurs[r.id] ?? ""} onChange={(e) => setFacteurs((x) => ({ ...x, [r.id]: e.target.value }))} placeholder="?" /> {unite}/unité
            </label>
            <span className="w-24 text-right">{r.prix !== null && f > 0 ? `${cad(r.prix / f)}/${unite}` : "facteur ?"}</span>
            <button
              type="button" disabled={busy || !(f > 0)} className="rounded-md border px-2 py-0.5 hover:bg-muted disabled:opacity-50"
              onClick={() => start(async () => {
                const x = await lierProduit(r.id, materialId, f);
                if (!x.ok) { toast.error(x.error); return; }
                toast.success("Produit relié : son prix sert maintenant au calcul");
                setRes((l) => l?.filter((y) => y.id !== r.id) ?? null);
                router.refresh();
              })}
            >Relier</button>
          </div>
        );
      })}
    </div>
  );
}

export function DelierProduit({ listingId }: { listingId: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <button type="button" disabled={busy} className="ml-1 text-xs underline" onClick={() => start(async () => { await lierProduit(listingId, null, null); router.refresh(); })}>délier</button>
  );
}
