"use client";
/**
 * Plan 22 — précisions de l'équipe sur le bâtiment et la durée (onglet Contrat). Champ vide / « Automatique » = la
 * valeur détectée par le CRM s'applique ; une valeur saisie la remplace pour les règles des clauses.
 */
import { useState } from "react";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { contratCorriger } from "../../contrat-actions";
import type { PrecisionsVue } from "./types";
import { useActionContrat } from "./utiliser-action";

type TroisEtats = "auto" | "oui" | "non";
const versTrois = (v: boolean | null): TroisEtats => (v === true ? "oui" : v === false ? "non" : "auto");
const deTrois = (v: TroisEtats): boolean | null => (v === "oui" ? true : v === "non" ? false : null);
const versTexte = (v: number | null) => (v == null ? "" : String(v));
const jours = (j: number) => `${String(Math.round(j * 10) / 10).replace(".", ",")} jour${j > 1 ? "s" : ""} ouvrable${j > 1 ? "s" : ""}`;

export function Precisions({ quoteId, vue }: { quoteId: string; vue: PrecisionsVue }) {
  const { detecte, corrections } = vue;
  const [annee, setAnnee] = useState(versTexte(corrections.anneeConstruction));
  const [copro, setCopro] = useState<TroisEtats>(versTrois(corrections.copropriete));
  const [neuf, setNeuf] = useState<TroisEtats>(versTrois(corrections.constructionNeuve));
  const [duree, setDuree] = useState(versTexte(corrections.dureeJours));
  const { enCours, lancer } = useActionContrat();

  const anneeNombre = annee.trim() === "" ? null : Number(annee);
  const dureeNombre = duree.trim() === "" ? null : Number(duree.replace(",", "."));
  const anneeMax = new Date().getFullYear() + 1;
  const erreur =
    anneeNombre != null && (!Number.isInteger(anneeNombre) || anneeNombre < 1600 || anneeNombre > anneeMax) ? `Année de construction invalide (1600 à ${anneeMax}).`
      : dureeNombre != null && (!(dureeNombre > 0) || dureeNombre > 2000) ? "Durée en jours ouvrables invalide."
        : null;
  const modifiee =
    anneeNombre !== corrections.anneeConstruction || deTrois(copro) !== corrections.copropriete || deTrois(neuf) !== corrections.constructionNeuve || dureeNombre !== corrections.dureeJours;

  const enregistrer = () =>
    lancer(
      () => contratCorriger(quoteId, { anneeConstruction: anneeNombre, copropriete: deTrois(copro), constructionNeuve: deTrois(neuf), dureeJours: dureeNombre }),
      "Précisions enregistrées",
    );

  const choix = (id: string, valeur: TroisEtats, set: (v: TroisEtats) => void, auto: { active: boolean; raison: string } | null) => (
    <>
      <select id={id} value={valeur} onChange={(e) => set(e.target.value as TroisEtats)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
        <option value="auto">{auto ? `Automatique (${auto.active ? "oui" : "non"})` : "Automatique"}</option>
        <option value="oui">Oui</option>
        <option value="non">Non</option>
      </select>
      {valeur === "auto" && auto && <p className="text-xs text-muted-foreground">Détecté : {auto.raison}</p>}
    </>
  );

  return (
    <section className="space-y-4 rounded-lg border p-4" aria-labelledby="titre-precisions">
      <div className="space-y-1">
        <h3 id="titre-precisions" className="text-base font-semibold">Précisions</h3>
        <p className="text-sm text-muted-foreground">Laissez vide ou « Automatique » pour garder ce que le CRM a détecté.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="ct-annee">Année de construction</Label>
          <Input id="ct-annee" type="number" inputMode="numeric" min={1600} max={anneeMax} step={1} value={annee} onChange={(e) => setAnnee(e.target.value)} placeholder={detecte.anneeConstruction != null ? String(detecte.anneeConstruction) : "Inconnue"} />
          {annee.trim() === "" && (
            <p className="text-xs text-muted-foreground">Détectée : {detecte.anneeConstruction ?? "inconnue (rôle d'évaluation sans correspondance)"}</p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ct-duree">Durée prévue (jours ouvrables)</Label>
          <Input id="ct-duree" type="number" inputMode="decimal" min={0.5} max={2000} step={0.5} value={duree} onChange={(e) => setDuree(e.target.value)} placeholder={detecte.dureeJours != null ? String(detecte.dureeJours) : "Inconnue"} />
          {duree.trim() === "" && <p className="text-xs text-muted-foreground">Détectée : {detecte.dureeJours != null ? jours(detecte.dureeJours) : "inconnue (aucune durée dans l'estimation)"}</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ct-copro">Copropriété ou immeuble à logements</Label>
          {choix("ct-copro", copro, setCopro, detecte.copropriete)}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ct-neuf">Construction résidentielle neuve</Label>
          {choix("ct-neuf", neuf, setNeuf, detecte.constructionNeuve)}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" onClick={enregistrer} disabled={enCours || !!erreur || !modifiee}>
          <Save className="h-4 w-4" /> {enCours ? "Enregistrement…" : "Enregistrer les précisions"}
        </Button>
        {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}
      </div>
    </section>
  );
}
