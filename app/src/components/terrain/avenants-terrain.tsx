"use client";

/**
 * L6-06 — avenants du chantier sur le téléphone (/m/rapport/<projet>). Tout le monde voit l'état de chaque avenant
 * (à chiffrer, à faire signer, signé : travaux permis, refusé) SANS montant. Les rôles des finances (montant non null)
 * chiffrent sur place, puis :
 *  - « Faire signer sur place » : l'avenant est présenté (ENVOYE, rien n'est envoyé) et l'écran de signature s'ouvre
 *    (/m/avenant/<id>) pour le tendre au client ;
 *  - « Envoyer au client » : la demande d'approbation existante (courriel sans montant après ton approbation).
 * Un avenant signé ne se modifie plus. Aucune fenêtre native : confirmer() de components/ui/confirmation.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, FileSignature, Loader2, Send } from "lucide-react";
import { chiffrerAvenantProjet, demanderEnvoiAvenant, presenterAvenantSurPlaceProjet } from "@/app/(app)/projets/terrain-actions";
import { confirmer } from "@/components/ui/confirmation";
import { Input } from "@/components/ui/input";
import { formatCAD } from "@/lib/utils";
import { etatAvenantTerrain, type AvenantTerrainVue } from "@/lib/projects/avenant-terrain";

const TON = { a_chiffrer: "text-warning", a_signer: "text-warning", envoye: "text-muted-foreground", signe: "text-primary", refuse: "text-destructive" } as const;

function Ligne({ a }: { a: AvenantTerrainVue }) {
  const router = useRouter();
  const [montant, setMontant] = useState(a.montant != null && a.montant > 0 ? String(a.montant) : "");
  const [enCours, lancer] = useTransition();
  const etat = etatAvenantTerrain(a);
  const finance = a.montant != null;
  const signe = a.statut === "ACCEPTE";

  const chiffrer = () =>
    lancer(async () => {
      const m = Number(montant.replace(/\s/g, "").replace(",", "."));
      if (!montant.trim() || !Number.isFinite(m) || m < 0) { toast.error("Montant invalide."); return; }
      const r = await chiffrerAvenantProjet(a.id, m);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success("Avenant chiffré.");
      router.refresh();
    });
  const surPlace = () =>
    lancer(async () => {
      let sansFrais = false;
      if (!a.montant) {
        if (!(await confirmer({ titre: "Avenant sans frais ?", message: `L'avenant ${a.numero} est à 0 $. Le client signera une modification sans frais supplémentaires. Pour le facturer, chiffre-le d'abord.`, action: "Faire signer sans frais" }))) return;
        sansFrais = true;
      }
      const r = await presenterAvenantSurPlaceProjet(a.id, sansFrais);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      router.push(r.url);
    });
  const envoyer = () =>
    lancer(async () => {
      if (!(await confirmer({ titre: "Envoyer au client ?", message: "Un courriel sans montant avec le lien de sa page de suivi partira après ton approbation (Réglages → Approbations). Il y signera en ligne.", action: "Demander l'envoi" }))) return;
      const r = await demanderEnvoiAvenant(a.id);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success(r.message);
      router.refresh();
    });

  return (
    <li className="space-y-2 px-3 py-3" data-avenant-terrain={a.id}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-muted-foreground">{a.numero}</span>
        <span className={`text-sm font-medium ${TON[etat.cle]}`}>{signe && <CheckCircle2 className="mr-1 inline h-4 w-4" />}{etat.libelle}</span>
        {a.impactJours > 0 && <span className="text-xs text-muted-foreground">+{a.impactJours} j</span>}
        {finance && <span className="ml-auto text-sm font-medium">{a.montant! > 0 ? `${formatCAD(a.montant!)} avant taxes` : "à chiffrer"}</span>}
      </div>
      <p className="whitespace-pre-line text-sm">{a.description}</p>
      {finance && etat.actions && (
        <div className="space-y-2">
          <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); chiffrer(); }}>
            <Input inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value)} placeholder="Montant avant taxes" className="h-12 flex-1 text-base" />
            <button type="submit" disabled={enCours} className="h-12 rounded-md border px-4 text-sm font-medium hover:bg-muted disabled:opacity-50">Chiffrer</button>
          </form>
          <button type="button" disabled={enCours} onClick={surPlace} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-base font-semibold text-primary-foreground disabled:opacity-60">
            {enCours ? <Loader2 className="h-5 w-5 animate-spin" /> : <FileSignature className="h-5 w-5" />} Faire signer sur place
          </button>
          <button type="button" disabled={enCours} onClick={envoyer} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-md border px-4 text-sm font-medium hover:bg-muted disabled:opacity-60">
            <Send className="h-4 w-4" /> {a.envoyeLe ? "Renvoyer le lien au client" : "Envoyer au client pour signature"}
          </button>
        </div>
      )}
    </li>
  );
}

export function AvenantsTerrain({ avenants }: { avenants: AvenantTerrainVue[] }) {
  if (!avenants.length) return null;
  return (
    <section className="space-y-2" data-avenants-terrain>
      <h2 className="text-base font-semibold">Avenants du chantier</h2>
      <ul className="divide-y rounded-md border">{avenants.map((a) => <Ligne key={a.id} a={a} />)}</ul>
      <p className="text-sm text-muted-foreground">Pas de travaux d&apos;un avenant avant sa signature par le client.</p>
    </section>
  );
}
