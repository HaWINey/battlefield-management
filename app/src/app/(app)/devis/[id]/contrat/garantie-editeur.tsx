"use client";
/**
 * Plan 22 — section « Garantie » de l'onglet Contrat : une ligne par type de travaux. Les valeurs proposées sont des
 * SUGGESTIONS : l'équipe confirme chaque ligne. L'enregistrement envoie la liste COMPLÈTE (elle remplace les lignes).
 */
import { useMemo, useState } from "react";
import { Check, GitMerge, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { DUREES_PROPOSEES, dureeTexte, erreurLigne, exclusionsDeLigne } from "@/lib/contrat/garantie";
import type { LigneGarantie } from "@/lib/contrat/types";
import { contratModifierGaranties } from "../../contrat-actions";
import { useActionContrat } from "./utiliser-action";

/** Ligne en cours d'édition : clé d'affichage stable et mode « durée personnalisée ». */
type LigneEdition = LigneGarantie & { cle: string; perso: boolean };

const MAX_LIGNES = 12;
const proposee = (mois: number) => (DUREES_PROPOSEES as readonly number[]).includes(mois);
let compteur = 0;
const nouvelleCle = () => `l${++compteur}`;

const versEdition = (l: LigneGarantie): LigneEdition => ({
  typeTravaux: l.typeTravaux, libelle: l.libelle, dureeMois: l.dureeMois, couverture: l.couverture, exclusions: l.exclusions,
  visitesMax: l.visitesMax, ordre: l.ordre, confirmee: l.confirmee, cle: nouvelleCle(), perso: !proposee(l.dureeMois),
});

/** Ce que le serveur reçoit (l'ordre suit la liste affichée). */
const versSaisie = (l: LigneEdition, i: number) => ({
  typeTravaux: l.typeTravaux, libelle: l.libelle, dureeMois: l.dureeMois, couverture: l.couverture, exclusions: l.exclusions,
  visitesMax: l.visitesMax, ordre: i, confirmee: l.confirmee,
});

const nombre = (v: string) => (v.trim() === "" ? NaN : Number(v));
const unique = (items: string[]) => items.filter((x, i) => items.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);

/** Deux lignes en une : types joints par « + », libellés par « et », la plus longue durée (l'équipe ajuste). */
function fusionner(a: LigneEdition, b: LigneEdition): LigneEdition {
  const codes = unique([...a.typeTravaux.split("+"), ...b.typeTravaux.split("+")].map((c) => c.trim()).filter(Boolean));
  const dureeMois = Math.max(Number.isFinite(a.dureeMois) ? a.dureeMois : 0, Number.isFinite(b.dureeMois) ? b.dureeMois : 0);
  const couvertures = unique([a.couverture.trim(), b.couverture.trim()].filter(Boolean));
  return {
    typeTravaux: codes.join("+") || "PERSO",
    libelle: [a.libelle.trim(), b.libelle.trim()].filter(Boolean).join(" et ").slice(0, 120),
    dureeMois,
    couverture: couvertures.join(" ").slice(0, 600),
    exclusions: unique([...a.exclusions.split("\n"), ...b.exclusions.split("\n")].map((x) => x.trim()).filter(Boolean)).join("\n"),
    visitesMax: Math.max(Number.isFinite(a.visitesMax) ? a.visitesMax : 0, Number.isFinite(b.visitesMax) ? b.visitesMax : 0),
    ordre: a.ordre,
    confirmee: false,
    cle: nouvelleCle(),
    perso: !proposee(dureeMois),
  };
}

const empreinte = (lignes: LigneEdition[]) => JSON.stringify(lignes.map(versSaisie));

export function GarantieEditeur({ quoteId, lignes: initiales, couvertureDefaut }: { quoteId: string; lignes: LigneGarantie[]; couvertureDefaut: string }) {
  const depart = useMemo(() => initiales.map(versEdition), [initiales]);
  const [lignes, setLignes] = useState<LigneEdition[]>(depart);
  const { enCours, lancer } = useActionContrat();

  const modifiee = empreinte(lignes) !== empreinte(depart);
  const erreurs = lignes.map((l) => erreurLigne(l));
  const erreur = erreurs.find(Boolean) ?? (lignes.length ? null : "Gardez au moins une ligne de garantie (durée « Aucune » si aucune garantie n'est offerte).");
  const nonConfirmees = lignes.filter((l) => !l.confirmee).length;

  /** Toute modification d'un champ remet la ligne « à confirmer ». */
  const changer = (cle: string, champs: Partial<LigneEdition>, garderConfirmation = false) =>
    setLignes((ls) => ls.map((l) => (l.cle === cle ? { ...l, ...champs, confirmee: garderConfirmation ? (champs.confirmee ?? l.confirmee) : false } : l)));

  const enregistrer = (liste: LigneEdition[]) =>
    lancer(() => contratModifierGaranties(quoteId, liste.map(versSaisie)), "Garantie enregistrée");

  const ajouter = () =>
    setLignes((ls) => [...ls, { typeTravaux: "PERSO", libelle: "", dureeMois: 12, couverture: couvertureDefaut, exclusions: "", visitesMax: 2, ordre: ls.length, confirmee: false, cle: nouvelleCle(), perso: false }]);

  return (
    <section className="space-y-4 rounded-lg border p-4" aria-labelledby="titre-garantie">
      <div className="space-y-1">
        <h3 id="titre-garantie" className="text-base font-semibold">Garantie <span className="text-xs font-normal text-muted-foreground">(obligatoire)</span></h3>
        <p className="text-sm text-muted-foreground">
          Une ligne par type de travaux. Les durées, couvertures et nombres de visites sont <strong className="text-foreground">SUGGÉRÉS</strong> :
          vérifiez chaque ligne et cochez « Je confirme cette ligne » avant d&apos;enregistrer. Une ligne modifiée redevient à confirmer.
        </p>
      </div>

      {lignes.length === 0 && <p className="text-sm text-muted-foreground">Aucune ligne. Ajoutez-en une (durée « Aucune » si aucune garantie n&apos;est offerte).</p>}

      <ul className="space-y-4">
        {lignes.map((l, i) => {
          const modele = exclusionsDeLigne({ ...l, exclusions: "", dureeMois: Number.isFinite(l.dureeMois) ? l.dureeMois : 0 });
          const id = (champ: string) => `gar-${l.cle}-${champ}`;
          return (
            <li key={l.cle} className="space-y-3 rounded-md border bg-muted/30 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Ligne {i + 1}{l.typeTravaux !== "PERSO" ? ` · ${l.typeTravaux.split("+").join(" + ")}` : " · ligne ajoutée"}
                </span>
                {l.confirmee ? <Badge variant="success">Confirmée</Badge> : <Badge variant="warning">Suggérée, à confirmer</Badge>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={id("libelle")}>Travaux couverts</Label>
                <Input id={id("libelle")} value={l.libelle} maxLength={120} onChange={(e) => changer(l.cle, { libelle: e.target.value })} />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={id("duree")}>Durée</Label>
                  <select
                    id={id("duree")}
                    value={l.perso ? "perso" : String(l.dureeMois)}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === "perso") changer(l.cle, { perso: true });
                      else changer(l.cle, { perso: false, dureeMois: Number(v) });
                    }}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {DUREES_PROPOSEES.map((m) => <option key={m} value={String(m)}>{dureeTexte(m)}</option>)}
                    <option value="perso">Personnalisée…</option>
                  </select>
                  {l.perso && (
                    <div className="flex items-center gap-2">
                      <Input
                        aria-label="Durée personnalisée en mois"
                        type="number" inputMode="numeric" min={0} max={240} step={1}
                        value={Number.isFinite(l.dureeMois) ? l.dureeMois : ""}
                        onChange={(e) => changer(l.cle, { dureeMois: nombre(e.target.value) })}
                        className="w-28"
                      />
                      <span className="text-sm text-muted-foreground">mois{Number.isInteger(l.dureeMois) && l.dureeMois > 0 ? ` (${dureeTexte(l.dureeMois)})` : ""}</span>
                    </div>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={id("visites")}>Visites de retour (maximum)</Label>
                  <Input
                    id={id("visites")} type="number" inputMode="numeric" min={0} max={20} step={1}
                    value={Number.isFinite(l.visitesMax) ? l.visitesMax : ""}
                    onChange={(e) => changer(l.cle, { visitesMax: nombre(e.target.value) })}
                    className="w-28"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={id("couverture")}>Couverture</Label>
                <Textarea id={id("couverture")} rows={3} maxLength={600} value={l.couverture} onChange={(e) => changer(l.cle, { couverture: e.target.value })} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={id("exclusions")}>Exclusions ajoutées (une par ligne)</Label>
                <Textarea id={id("exclusions")} rows={2} maxLength={1200} placeholder="Ex. : les fissures capillaires du béton" value={l.exclusions} onChange={(e) => changer(l.cle, { exclusions: e.target.value })} />
                <div className="text-xs text-muted-foreground">
                  {modele.length ? (
                    <>
                      <p>Exclusions du modèle, toujours incluses :</p>
                      <ul className="ml-4 list-disc">
                        {modele.map((x) => <li key={x}>{x}</li>)}
                      </ul>
                    </>
                  ) : (
                    <p>Aucune garantie sur cette ligne : pas d&apos;exclusions.</p>
                  )}
                </div>
              </div>

              {erreurs[i] && <p className="text-sm text-destructive" role="alert">{erreurs[i]}</p>}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <Checkbox checked={l.confirmee} disabled={!!erreurs[i]} onCheckedChange={(v) => changer(l.cle, { confirmee: v === true }, true)} />
                  Je confirme cette ligne
                </label>
                <div className="flex flex-wrap gap-2">
                  {i < lignes.length - 1 && (
                    <Button
                      type="button" variant="outline" size="sm"
                      title="Réunit cette ligne et la suivante (types joints, la plus longue durée) : ajustez ensuite."
                      onClick={() => setLignes((ls) => [...ls.slice(0, i), fusionner(ls[i], ls[i + 1]), ...ls.slice(i + 2)])}
                    >
                      <GitMerge className="h-4 w-4" /> Fusionner avec la suivante
                    </Button>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={() => setLignes((ls) => ls.filter((x) => x.cle !== l.cle))}>
                    <Trash2 className="h-4 w-4" /> Retirer
                  </Button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={ajouter} disabled={lignes.length >= MAX_LIGNES}>
          <Plus className="h-4 w-4" /> Ajouter une ligne
        </Button>
        {modifiee && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setLignes(initiales.map(versEdition))} disabled={enCours}>
            <RotateCcw className="h-4 w-4" /> Annuler les changements
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Button type="button" size="sm" onClick={() => enregistrer(lignes)} disabled={enCours || !!erreur || !modifiee}>
          <Save className="h-4 w-4" /> {enCours ? "Enregistrement…" : "Enregistrer la garantie"}
        </Button>
        {nonConfirmees > 0 && (
          <Button
            type="button" variant="outline" size="sm" disabled={enCours || !!erreur}
            title="Confirme toutes les lignes telles qu'affichées, puis enregistre."
            onClick={() => {
              const toutes = lignes.map((l) => ({ ...l, confirmee: true }));
              setLignes(toutes);
              enregistrer(toutes);
            }}
          >
            <Check className="h-4 w-4" /> Tout confirmer et enregistrer
          </Button>
        )}
        <p className="text-xs text-muted-foreground">
          {erreur
            ? erreur
            : modifiee
              ? "Changements non enregistrés."
              : nonConfirmees
                ? `${nonConfirmees} ligne${nonConfirmees > 1 ? "s" : ""} à confirmer.`
                : "Toutes les lignes sont confirmées."}
        </p>
      </div>
    </section>
  );
}
