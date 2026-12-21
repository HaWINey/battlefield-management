"use client";

import { useState, useTransition } from "react";
import type { ArticleDemande, ReponseFournisseur } from "@/lib/fournisseurs/demande-prix";
import { repondreDemandePrix } from "@/app/fournisseur/actions";

const nb = (x: number) => x.toLocaleString("fr-CA", { maximumFractionDigits: 2 });
const champ = "h-10 w-full rounded-md border border-neutral-300 bg-white px-3 text-sm";

export function FormulairePrix({ id, sig, articles, deja, couleur = "#b23a58" }: { id: string; sig: string; articles: ArticleDemande[]; deja: ReponseFournisseur | null; couleur?: string }) {
  const [etat, setEtat] = useState<{ ok: boolean; message: string } | null>(deja ? { ok: true, message: "Merci, nous avons bien vos prix. Vous pouvez les mettre à jour ci-dessous au besoin." } : null);
  const [busy, start] = useTransition();
  const L = deja?.livraison;
  return (
    <form
      className="mt-5 space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const r = await repondreDemandePrix(id, sig, fd).catch(() => ({ ok: false as const, error: "L'envoi a échoué (fichier trop lourd ou connexion). Réessayez, ou répondez simplement au courriel avec votre soumission.", prix: 0 }));
          setEtat(r.ok ? { ok: true, message: `Merci! ${r.prix ? `${r.prix} prix reçus. ` : ""}l'admin vous revient rapidement.` } : { ok: false, message: r.error ?? "Erreur" });
          if (r.ok) window.scrollTo({ top: 0, behavior: "smooth" });
        });
      }}
    >
      {etat && <p className={`rounded-md p-3 text-sm ${etat.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-800"}`}>{etat.message}</p>}
      <div className="space-y-3">
        <p className="text-sm font-semibold">Prix unitaires avant taxes (votre prix entrepreneur)</p>
        {articles.map((a) => (
          <div key={a.materialId} className="grid grid-cols-[1fr_8rem] items-center gap-2 border-b pb-3 sm:grid-cols-[1fr_8rem_12rem]">
            <span className="text-sm">{a.nom}<span className="block text-xs text-neutral-500">{a.quantite ? `environ ${nb(a.quantite)} ${a.unite}` : ""}</span></span>
            <label className="text-xs text-neutral-600">$ / {a.unite}
              <input name={`prix_${a.materialId}`} inputMode="decimal" className={champ} defaultValue={deja?.prix[a.materialId]?.prix ?? ""} placeholder="0,00" />
            </label>
            <input name={`note_${a.materialId}`} className={`${champ} col-span-2 sm:col-span-1`} placeholder="Précision (produit, format…)" defaultValue={deja?.prix[a.materialId]?.note ?? ""} />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <p className="text-sm font-semibold">Livraison</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-neutral-600">Frais par voyage ($)<input name="fraisFixe" inputMode="decimal" className={champ} defaultValue={L?.fraisFixe ?? ""} /></label>
          <label className="text-xs text-neutral-600">Ou par tonne ($)<input name="fraisParTonne" inputMode="decimal" className={champ} defaultValue={L?.fraisParTonne ?? ""} /></label>
          <label className="text-xs text-neutral-600">Capacité d&apos;un voyage (tonnes)<input name="capaciteTonnes" inputMode="decimal" className={champ} defaultValue={L?.capaciteTonnes ?? ""} /></label>
          <label className="text-xs text-neutral-600">Livraison gratuite à partir de ($)<input name="gratuitAuDela" inputMode="decimal" className={champ} defaultValue={L?.gratuitAuDela ?? ""} /></label>
          <label className="text-xs text-neutral-600">Délai habituel (jours)<input name="delaiJours" inputMode="numeric" className={champ} defaultValue={L?.delaiJours ?? ""} /></label>
        </div>
      </div>
      <label className="block text-xs text-neutral-600">Votre soumission ou liste de prix (PDF, image, Excel — facultatif)
        <input type="file" name="fichier" accept=".pdf,.png,.jpg,.jpeg,.xls,.xlsx,.csv,.doc,.docx" className="mt-1 block text-sm" />
      </label>
      <label className="block text-xs text-neutral-600">Note (conditions, minimum de commande…)
        <textarea name="note" rows={3} className="mt-1 w-full rounded-md border border-neutral-300 bg-white p-3 text-sm" defaultValue={deja?.note ?? ""} />
      </label>
      <label className="block text-xs text-neutral-600">Votre nom et téléphone (facultatif)
        <input name="contact" className={champ} defaultValue={deja?.contact ?? ""} />
      </label>
      <button type="submit" disabled={busy} className="h-11 w-full rounded-full text-sm font-semibold text-white disabled:opacity-60" style={{ background: couleur }}>
        {busy ? "Envoi…" : deja ? "Mettre à jour mes prix" : "Envoyer mes prix"}
      </button>
    </form>
  );
}
