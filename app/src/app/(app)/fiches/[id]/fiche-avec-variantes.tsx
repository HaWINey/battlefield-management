"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FicheSaisie } from "@/lib/fiches/types";
import type { UniteAffichage } from "@/lib/fiches/unites";
import { impactRetrait, messageImpact, type VarianteSaisie } from "@/lib/fiches/variantes";
import { creerVariante } from "../variantes-actions";
import { FicheEditeur } from "./fiche-editeur";
import { OngletVariante } from "./onglet-variante";
import { Comparer } from "./comparer";
import { cleValide, colonnesParDefaut } from "@/lib/fiches/comparaison";
import { useSauvegardeVariantes } from "./sauvegarde-variantes";
import { confirmer } from "@/components/ui/confirmation";

/**
 * Onglets « Pièce — mesures | Option A | Option B | + Variante ».
 * L'onglet Pièce est l'éditeur d'origine, SEUL endroit où l'on modifie une mesure.
 * Il reste monté (masqué) pendant qu'on regarde une variante : l'enregistrement
 * automatique et la saisie en cours ne sont jamais interrompus.
 *
 * Onglet actif lié à l'adresse, comme la page Clients : ?tab=<id de la variante> ;
 * absent ou inconnu (ex. variante supprimée) → Pièce. Changer d'onglet écrit ?tab= SANS
 * recharger (history.pushState, synchronisé par Next 14.2 avec useSearchParams) : le
 * rechargement et le bouton Précédent retombent sur le bon onglet.
 */
export function FicheAvecVariantes({
  id,
  initiale,
  enregistreeLe,
  variantesInitiales,
  entete,
}: {
  id: string;
  initiale: FicheSaisie;
  enregistreeLe: string | null;
  variantesInitiales: VarianteSaisie[];
  /** Pour l'en-tête de la page Comparer (et son PDF). */
  entete: { titre: string; client: string | null };
}) {
  const [piece, setPiece] = useState<FicheSaisie>(initiale);
  // Unité de la Pièce : les variantes s'affichent TOUJOURS dans la même.
  const [unite, setUnite] = useState<UniteAffichage>("cm");
  const [variantes, setVariantes] = useState<VarianteSaisie[]>(variantesInitiales);
  // Éléments PROPRES aux variantes : état local + sauvegarde automatique (toujours monté ici).
  const sv = useSauvegardeVariantes(Object.fromEntries(variantesInitiales.map((v) => [v.id, v.elements])));
  const variantesRef = useRef(variantes);
  variantesRef.current = variantes;
  const avecElements = variantes.map((v) => ({ ...v, elements: sv.elements[v.id] ?? [] }));
  const pathname = usePathname();
  const params = useSearchParams();
  // L'adresse SEULE décide de l'onglet, y compris après « Précédent ».
  const demande = params.get("tab");
  const onglet = demande === "comparer" ? "comparer" : demande && variantes.some((v) => v.id === demande) ? demande : "piece";
  const setOnglet = useCallback(
    (v: string, remplacer = false) => {
      const suivants = new URLSearchParams(window.location.search);
      if (v === "piece") suivants.delete("tab"); else suivants.set("tab", v);
      // Les colonnes de « Comparer » (g, d) ne valent que pour cet onglet.
      if (v !== "comparer") { suivants.delete("g"); suivants.delete("d"); }
      const q = suivants.toString();
      window.history[remplacer ? "replaceState" : "pushState"](null, "", q ? `${pathname}?${q}` : pathname);
    },
    [pathname],
  );
  const [cible, setCible] = useState<{ mur?: string; element?: string; jeton: number } | null>(null);
  const [pending, start] = useTransition();

  const surVariantes = useCallback((vs: VarianteSaisie[], selection?: string | null) => {
    // Nouvelle variante : ses éléments (aucun) ; supprimée : on oublie les siens.
    for (const v of vs) sv.declarer(v.id, v.elements);
    for (const v of variantesRef.current) if (!vs.some((x) => x.id === v.id)) sv.declarer(v.id, null);
    setVariantes(vs);
    // Variante supprimée : on remplace l'entrée (Précédent ne ramène pas vers un onglet disparu).
    if (selection === null) setOnglet("piece", true);
    else if (selection) setOnglet(selection);
  }, [setOnglet, sv.declarer]);

  // Confirmation avant de retirer, dans la Pièce, ce qu'une variante utilise.
  // Aucune variante concernée → true tout de suite, sans fenêtre.
  const confirmerRetrait = useCallback(
    async (quoi: { mur?: string; element?: string; forme?: boolean }): Promise<boolean> => {
      if (quoi.forme) {
        const touchees = avecElements.filter((v) => v.mursRetires.length > 0).map((v) => `« ${v.nom} »`);
        const surMurs = avecElements
          .map((v) => ({ nom: v.nom, n: v.elements.filter((e) => e.murRef).length }))
          .filter((x) => x.n > 0);
        if (!touchees.length && !surMurs.length) return true;
        const total = surMurs.reduce((t, x) => t + x.n, 0);
        const parties = [
          touchees.length ? `les murs retirés dans ${touchees.join(", ")} ne le seront plus` : "",
          surMurs.length
            ? `${surMurs.map((x) => `${x.n} élément${x.n > 1 ? "s" : ""} de « ${x.nom} »`).join(", ")} deviendr${total > 1 ? "ont" : "a"} non placé${total > 1 ? "s" : ""}`
            : "",
        ].filter(Boolean);
        return (await confirmer(`Changer la forme remplace tous les murs : ${parties.join(" et ")}. Continuer ?`));
      }
      const nom = quoi.mur
        ? (() => { const i = piece.murs.findIndex((m) => m.ref === quoi.mur); return piece.murs[i]?.nom || `Le mur ${i + 1}`; })()
        : piece.elements.find((e) => e.ref === quoi.element)?.nom || "Cet élément";
      const msg = messageImpact(nom, impactRetrait(avecElements, quoi), quoi.mur ? "mur" : "element");
      if (!msg) return true;
      return (await confirmer(`${msg} Le retirer de la pièce le retire de toutes les variantes. Continuer ?`));
    },
    [avecElements, piece],
  );

  const ajouter = () =>
    start(async () => {
      const r = await creerVariante(id);
      if (!r.ok || !r.variantes) { toast.error(r.error ?? "Erreur"); return; }
      surVariantes(r.variantes, r.id);
    });

  const active = variantes.find((v) => v.id === onglet) ?? null;

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Pièce et variantes" className="flex flex-wrap items-center gap-1 border-b print:hidden">
        <Onglet actif={onglet === "piece"} onClick={() => setOnglet("piece")}>Pièce — mesures</Onglet>
        {variantes.map((v) => (
          <Onglet key={v.id} actif={onglet === v.id} onClick={() => setOnglet(v.id)}>{v.nom}</Onglet>
        ))}
        {/* Créer une variante écrit en base : jamais depuis la page Comparer (lecture seule). */}
        {onglet !== "comparer" && (
          <button
            type="button" onClick={ajouter} disabled={pending}
            className="ml-1 inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-primary hover:bg-muted disabled:opacity-50"
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Variante
          </button>
        )}
        <Onglet actif={onglet === "comparer"} onClick={() => setOnglet("comparer")}>Comparer</Onglet>
      </div>

      <div className={cn(onglet !== "piece" && "hidden")}>
        <FicheEditeur
          id={id}
          initiale={initiale}
          enregistreeLe={enregistreeLe}
          surChangement={setPiece}
          surChangementUnite={setUnite}
          // Sans variante, pas de confirmation branchée : le retrait se comporte exactement comme avant.
          confirmerRetrait={variantes.length ? confirmerRetrait : undefined}
          cible={cible}
        />
      </div>

      {onglet === "comparer" && (() => {
        const [defG, defD] = colonnesParDefaut(variantes);
        const g = cleValide(params.get("g"), variantes, defG)!;
        const d = params.has("d") && params.get("d") === "" ? null : cleValide(params.get("d"), variantes, defD);
        return (
          <Comparer
            piece={piece}
            variantes={avecElements}
            unite={unite}
            gauche={g}
            droite={d}
            entete={entete}
            surChoix={(ng, nd) => {
              const suivants = new URLSearchParams(window.location.search);
              suivants.set("g", ng);
              suivants.set("d", nd ?? "");
              // Choisir les colonnes ne crée pas d'entrée d'historique (Précédent = onglet d'avant).
              window.history.replaceState(null, "", `${pathname}?${suivants.toString()}`);
            }}
          />
        );
      })()}

      {active && (
        <OngletVariante
          key={active.id}
          variante={active}
          piece={piece}
          elements={sv.elements[active.id] ?? []}
          etatSauvegarde={sv.etats[active.id] ?? { statut: "enregistre", le: null }}
          surElements={(maj) => sv.modifier(active.id, maj)}
          reessayer={() => sv.reessayer(active.id)}
          unite={unite}
          surVariantes={surVariantes}
          surCorriger={(c) => { setOnglet("piece"); setCible({ ...c, jeton: Date.now() }); }}
        />
      )}
    </div>
  );
}

function Onglet({ actif, onClick, children }: { actif: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button" role="tab" aria-selected={actif} onClick={onClick}
      className={cn(
        "-mb-px border-b-2 px-3 py-1.5 text-sm transition-colors",
        actif ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
