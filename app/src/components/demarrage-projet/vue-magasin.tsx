"use client";

/**
 * Module 16 — vue magasin de la liste d'achat (téléphone, une main). Un toucher sur un article « à acheter » le
 * marque reçu (acheté au comptoir ou livraison reçue) ; dans « Fait », un toucher le remet à acheter. Mise à jour
 * optimiste : l'écran change tout de suite, l'enregistrement suit (retour en arrière si le serveur refuse).
 */
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { statutAchats } from "@/app/(app)/projets/demarrage-actions";
import { cn } from "@/lib/utils";
import { LIBELLE_MODE_ACHAT, erreurDe, fmtJour, fmtQuantite } from "./libelles";

export interface LigneMagasin {
  id: string;
  description: string;
  quantite: number;
  unite: string;
  vendorId: string | null;
  fournisseur: string | null;
  dateRequise: string | null;
  mode: string;
  statut: string;
  note: string | null;
  enRetard: boolean;
}

const fait = (statut: string) => statut === "RECU";

export function VueMagasin({ lignes, peutModifier }: { lignes: LigneMagasin[]; peutModifier: boolean }) {
  const router = useRouter();
  const [onglet, setOnglet] = useState<"a-faire" | "fait">("a-faire");
  /** Statuts changés à l'écran, en attente de la confirmation du serveur. */
  const [local, setLocal] = useState<Record<string, string>>({});

  // Données fraîches du serveur : on oublie les changements locaux qu'elles confirment.
  useEffect(() => {
    setLocal((o) => {
      const reste = Object.fromEntries(Object.entries(o).filter(([id, s]) => lignes.find((l) => l.id === id)?.statut !== s));
      return Object.keys(reste).length === Object.keys(o).length ? o : reste;
    });
  }, [lignes]);

  const vues = useMemo(() => lignes.map((l) => ({ ...l, statut: local[l.id] ?? l.statut })), [lignes, local]);
  const aFaire = vues.filter((l) => !fait(l.statut));
  const faits = vues.filter((l) => fait(l.statut));
  const affichees = onglet === "a-faire" ? aFaire : faits;

  const groupes = useMemo(() => {
    const m = new Map<string, { nom: string; lignes: typeof affichees }>();
    for (const l of affichees) {
      const k = l.vendorId ?? "";
      const g = m.get(k) ?? { nom: l.vendorId ? l.fournisseur ?? "Fournisseur" : "Fournisseur à préciser", lignes: [] };
      g.lignes.push(l);
      m.set(k, g);
    }
    return [...m.entries()].sort(([a, x], [b, y]) => (a ? 0 : 1) - (b ? 0 : 1) || x.nom.localeCompare(y.nom, "fr")).map(([k, g]) => ({ k, ...g }));
  }, [affichees]);

  const basculer = (l: (typeof vues)[number]) => {
    if (!peutModifier) return;
    const avant = l.statut;
    const apres = fait(avant) ? "A_ACHETER" : "RECU";
    setLocal((o) => ({ ...o, [l.id]: apres }));
    try { navigator.vibrate?.(12); } catch { /* sans vibreur */ }
    statutAchats([l.id], apres)
      .then((r) => {
        const e = erreurDe(r);
        if (e) {
          setLocal((o) => ({ ...o, [l.id]: avant }));
          toast.error(e);
          return;
        }
        router.refresh();
      })
      .catch(() => {
        setLocal((o) => ({ ...o, [l.id]: avant }));
        toast.error("Pas de réseau : l'article n'est pas enregistré. Réessayez.");
      });
  };

  return (
    <div data-vue-magasin>
      <div className="sticky top-0 z-10 -mx-4 mb-3 grid grid-cols-2 gap-1 bg-background/95 px-4 py-2 backdrop-blur" role="tablist">
        {([["a-faire", `À acheter (${aFaire.length})`], ["fait", `Fait (${faits.length})`]] as const).map(([id, libelle]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={onglet === id}
            onClick={() => setOnglet(id)}
            className={cn("h-12 rounded-full text-base font-medium transition-colors", onglet === id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}
          >
            {libelle}
          </button>
        ))}
      </div>

      {!peutModifier && <p className="mb-3 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">Lecture seule : le bureau coche les articles.</p>}

      {lignes.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">Aucun article sur la liste d&apos;achat de ce projet.</p>
      ) : affichees.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">{onglet === "a-faire" ? "Tout est acheté ✔" : "Rien de coché pour l'instant."}</p>
      ) : (
        <div className="space-y-5">
          {groupes.map((g) => (
            <section key={g.k} aria-label={g.nom}>
              <h2 className="mb-1.5 px-1 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{g.nom} <span className="font-normal">({g.lignes.length})</span></h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {g.lignes.map((l) => {
                  const coche = fait(l.statut);
                  return (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => basculer(l)}
                        disabled={!peutModifier}
                        aria-pressed={coche}
                        className="flex min-h-[64px] w-full items-center gap-3 px-3 py-3 text-left active:bg-muted disabled:cursor-default"
                        data-article-magasin={l.id}
                      >
                        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2", coche ? "border-success bg-success text-white" : "border-muted-foreground/50")}>
                          {coche && <Check className="h-5 w-5" strokeWidth={3} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn("block text-base font-medium leading-snug", coche && "text-muted-foreground line-through")}>{l.description}</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {l.dateRequise ? `requis le ${fmtJour(l.dateRequise, "jour")}` : ""}
                            {l.statut === "COMMANDE" ? " · commandé, à recevoir" : l.mode !== "RAMASSAGE" ? ` · ${(LIBELLE_MODE_ACHAT[l.mode] ?? l.mode).toLowerCase()}` : ""}
                            {l.enRetard && !coche ? <span className="font-medium text-destructive"> · en retard</span> : null}
                          </span>
                          {l.note && <span className="mt-0.5 block text-xs italic text-muted-foreground">{l.note}</span>}
                        </span>
                        <span className={cn("shrink-0 text-right text-lg font-semibold tabular-nums leading-tight", coche && "text-muted-foreground")}>
                          {fmtQuantite(l.quantite)}
                          <span className="block text-xs font-normal text-muted-foreground">{l.unite}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
