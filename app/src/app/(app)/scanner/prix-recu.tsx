"use client";
/**
 * Scanner de factures — encart « Prix à mettre à jour » après l'enregistrement d'un reçu de matériaux : une ligne par
 * matériau reconnu avec certitude sur la facture (prix de la facture, prix actuel, écart). Les « sûres » sont cochées
 * d'office, sauf un écart de plus de 30 % (avertissement). Rien n'est écrit sans le clic. Prix INTERNES (coût).
 * Sans proposition, l'encart ne s'affiche pas et `onTermine` est appelé tout de suite.
 */
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Encadre } from "@/components/ui/encadre";
import { cocheeParDefaut, ECART_ALERTE_PCT, type PrixPropose } from "@/lib/scan/prix-materiaux-commun";
import { prixDepuisRecu, prixProposes } from "./actions-prix";

/** Prix par unité du matériau : 2 à 4 décimales (ex. 0,4425 $ le pi²). */
const prix = (n: number) => `${n.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $`;
const ecart = (p: number | null) => (p == null ? "—" : `${p > 0 ? "+" : ""}${p.toFixed(1).replace(".", ",")} %`);

export function PrixRecu({ recuScanId, expenseId, onTermine }: { recuScanId?: string | null; expenseId?: string | null; onTermine: () => void }) {
  const [etat, setEtat] = useState<"chargement" | "pret" | "erreur">("chargement");
  const [erreur, setErreur] = useState<string | null>(null);
  const [propositions, setPropositions] = useState<PrixPropose[]>([]);
  const [coches, setCoches] = useState<Set<string>>(new Set());
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    let actif = true;
    prixProposes({ recuScanId: recuScanId ?? null, expenseId: expenseId ?? null })
      .then((r) => {
        if (!actif) return;
        const aFaire = r.ok ? r.propositions.filter((p) => !p.dejaEnregistre) : [];
        if (r.ok && aFaire.length === 0) {
          onTermine();
          return;
        }
        if (!r.ok) {
          setErreur(r.error ?? "Propositions de prix indisponibles.");
          setEtat("erreur");
          return;
        }
        setPropositions(aFaire);
        setCoches(new Set(aFaire.filter(cocheeParDefaut).map((p) => p.materialId)));
        setEtat("pret");
      })
      .catch((e) => {
        if (!actif) return;
        setErreur(`Propositions de prix indisponibles : ${(e as Error).message}`);
        setEtat("erreur");
      });
    return () => {
      actif = false;
    };
    // Une seule lecture par reçu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recuScanId, expenseId]);

  const basculer = (id: string, oui: boolean) =>
    setCoches((c) => {
      const n = new Set(c);
      if (oui) n.add(id);
      else n.delete(id);
      return n;
    });

  async function mettreAJour() {
    if (coches.size === 0) return;
    setEnvoi(true);
    try {
      const r = await prixDepuisRecu({ recuScanId: recuScanId ?? null, expenseId: expenseId ?? null }, [...coches].map((materialId) => ({ materialId })));
      if (!r.ok) {
        setErreur(r.error ?? "Prix non enregistrés.");
        return;
      }
      toast.success(r.ecrits ? `${r.ecrits} prix de matériau${r.ecrits > 1 ? "x" : ""} mis à jour` : "Prix déjà à jour");
      onTermine();
    } catch (e) {
      setErreur(`La mise à jour n'a pas pu se rendre au serveur : ${(e as Error).message}`);
    } finally {
      setEnvoi(false);
    }
  }

  if (etat === "chargement") {
    return (
      <div className="flex items-center gap-2 rounded-lg border p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Recherche des prix de matériaux sur la facture…
      </div>
    );
  }
  if (etat === "erreur") {
    return (
      <div className="space-y-3">
        <Encadre ton="warning" titre="Prix des matériaux">{erreur}</Encadre>
        <Button type="button" variant="outline" onClick={onTermine}>Continuer</Button>
      </div>
    );
  }

  const alertes = propositions.filter((p) => p.ecartPct != null && Math.abs(p.ecartPct) > ECART_ALERTE_PCT).length;
  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby="prix-recu-titre">
      <div>
        <h3 id="prix-recu-titre" className="font-semibold">Prix à mettre à jour ({propositions.length})</h3>
        <p className="text-xs text-muted-foreground">Coûts internes de l&apos;estimateur (jamais montrés au client). Rien n&apos;est changé sans « Mettre à jour les prix ».</p>
      </div>
      {alertes > 0 && (
        <Encadre ton="warning">
          {alertes === 1 ? "Un prix s'écarte" : `${alertes} prix s'écartent`} de plus de {ECART_ALERTE_PCT} % du prix actuel : vérifiez l&apos;unité et la ligne avant de cocher.
        </Encadre>
      )}
      <ul className="divide-y">
        {propositions.map((p) => {
          const fort = p.ecartPct != null && Math.abs(p.ecartPct) > ECART_ALERTE_PCT;
          const id = `prix-${p.materialId}`;
          return (
            <li key={p.materialId} className="flex items-start gap-3 py-2">
              <Checkbox id={id} className="mt-1" checked={coches.has(p.materialId)} onCheckedChange={(v) => basculer(p.materialId, v === true)} />
              <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer text-sm">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{p.materialNom}</span>
                  <Badge variant={p.confiance === "sure" ? "success-doux" : "warning-doux"}>{p.confiance === "sure" ? "sûr" : "à vérifier"}</Badge>
                </span>
                <span className="block truncate text-xs text-muted-foreground" title={p.ligne.description}>
                  « {p.ligne.description} » · {p.raison}
                </span>
                <span className="mt-0.5 flex flex-wrap gap-x-4 text-xs">
                  <span>Facture : <strong>{prix(p.prixUnitaire)}</strong> / {p.unite}</span>
                  <span>Actuel : {p.prixActuel != null ? `${prix(p.prixActuel)} / ${p.unite}` : "aucun"}</span>
                  <span className={cn(fort ? "font-semibold text-warning" : "text-muted-foreground")}>Écart : {ecart(p.ecartPct)}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {erreur && <Encadre ton="destructive" annonce>{erreur}</Encadre>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={mettreAJour} disabled={envoi || coches.size === 0}>
          {envoi && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
          Mettre à jour les prix ({coches.size})
        </Button>
        <Button type="button" variant="outline" onClick={onTermine} disabled={envoi}>Plus tard</Button>
      </div>
    </section>
  );
}
