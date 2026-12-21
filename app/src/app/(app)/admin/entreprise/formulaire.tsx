"use client";

import { AFFICHAGES_PRIX, LIBELLE_AFFICHAGE_PRIX } from "@/lib/soumission-affichage-prix";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { OrganizationSettings } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useValeursSection } from "@/components/reglages/magasin";
import { enregistrerEntreprise } from "./actions";

const CHAMPS: { nom: keyof OrganizationSettings; libelle: string; requis?: boolean }[] = [
  { nom: "nomCommercial", libelle: "Nom commercial", requis: true },
  { nom: "raisonSociale", libelle: "Raison sociale", requis: true },
  { nom: "neq", libelle: "NEQ" },
  { nom: "licenceRbq", libelle: "Licence RBQ" },
  { nom: "numeroTps", libelle: "Numéro de TPS" },
  { nom: "numeroTvq", libelle: "Numéro de TVQ" },
  { nom: "adresse", libelle: "Adresse" },
  { nom: "ville", libelle: "Ville" },
  { nom: "province", libelle: "Province", requis: true },
  { nom: "codePostal", libelle: "Code postal" },
  { nom: "telephone", libelle: "Téléphone (général)" },
  { nom: "telephoneSoumissions", libelle: "Téléphone des soumissions" },
  { nom: "courriel", libelle: "Courriel" },
  { nom: "siteWeb", libelle: "Site web" },
  { nom: "couleurPrimaire", libelle: "Couleur principale (#RRGGBB)" },
  { nom: "signatureCommunications", libelle: "Signature des communications" },
  { nom: "representant", libelle: "Représentant légal" },
  { nom: "debutExercice", libelle: "Début d'exercice (MM-JJ)", requis: true },
  { nom: "conditionsPaiementJours", libelle: "Conditions de paiement (jours)", requis: true },
  { nom: "interacCourriel", libelle: "Virement Interac — courriel (vide = courriel de l'entreprise)" },
  { nom: "interacQuestion", libelle: "Virement Interac — question de sécurité (imprimée sur les factures)" },
  { nom: "interacReponse", libelle: "Virement Interac — réponse (imprimée sur les factures)" },
  { nom: "garantieMoisDefaut", libelle: "Garantie des soumissions par défaut (mois, 0 = aucune ; vide = habitude)" },
  { nom: "garantieTexteDefaut", libelle: "Phrase de garantie par défaut (vide = « Garantie de N an(s) sur la main-d'œuvre »)" },
];

/** Valeurs du formulaire, en texte comme dans le FormData envoyé à `enregistrerEntreprise`. */
function valeursDe(v: OrganizationSettings): Record<string, string> {
  const r: Record<string, string> = {};
  for (const c of CHAMPS) r[c.nom] = String(v[c.nom] ?? "");
  r.piedFacture = v.piedFacture ?? "";
  r.affichagePrixOptions = v.affichagePrixOptions ?? "LES_DEUX";
  r.rabaisSignatureActif = v.rabaisSignatureActif ? "true" : "false";
  r.rabaisSignatureHeures = String(v.rabaisSignatureHeures ?? 24);
  r.rabaisSignatureType = v.rabaisSignatureType ?? "POURCENTAGE";
  r.rabaisSignatureValeur = String(Number(v.rabaisSignatureValeur ?? 0));
  return r;
}

/**
 * Dans les Réglages : valeurs tenues par le magasin (gardées d'un onglet à l'autre), enregistrées par la barre
 * « Enregistrer tout » (Entrée enregistre cette section). Ailleurs : bouton « Enregistrer » propre au formulaire.
 */
export function FormulaireEntreprise({ valeurs }: { valeurs: OrganizationSettings }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const s = useValeursSection("entreprise", valeursDe(valeurs));
  const v = s.valeurs;
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (s.enregistrer) { void s.enregistrer(); return; }
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const r = await enregistrerEntreprise(fd);
          if (r.ok) { toast.success("Paramètres enregistrés"); router.refresh(); } else toast.error(r.error ?? "Erreur");
        });
      }}
    >
      {s.erreur && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive sm:col-span-2">Non enregistré : {s.erreur}</p>}
      {CHAMPS.map((c) => (
        <div key={c.nom} className="space-y-1">
          <Label htmlFor={c.nom}>{c.libelle}</Label>
          <Input id={c.nom} name={c.nom} required={c.requis} value={v[c.nom] ?? ""} onChange={(e) => s.maj({ [c.nom]: e.target.value })} />
        </div>
      ))}
      <fieldset className="space-y-1 sm:col-span-2" data-section-soumissions>
        <legend className="mb-2 text-sm font-semibold">Soumissions</legend>
        <Label htmlFor="affichagePrixOptions">Prix des options sur la page de signature</Label>
        <select
          id="affichagePrixOptions"
          name="affichagePrixOptions"
          value={v.affichagePrixOptions ?? "LES_DEUX"}
          onChange={(e) => s.maj({ affichagePrixOptions: e.target.value })}
          className="flex h-10 w-full max-w-xs rounded-md border border-input bg-background px-3 text-sm"
        >
          {AFFICHAGES_PRIX.map((m) => <option key={m} value={m}>{LIBELLE_AFFICHAGE_PRIX[m]}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">Ce que le client voit à côté de chaque option avant de signer. Une soumission peut avoir son propre choix (fiche de la soumission). Le total et les taxes du bas ne changent pas.</p>
        <div className="mt-4 space-y-2 rounded-md border p-3" data-rabais-signature>
          <input type="hidden" name="rabaisSignatureActif" value={v.rabaisSignatureActif === "true" ? "true" : "false"} />
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={v.rabaisSignatureActif === "true"} onChange={(e) => s.maj({ rabaisSignatureActif: e.target.checked ? "true" : "false" })} className="h-4 w-4" />
            Rabais de signature rapide (décompte sur la page de signature)
          </label>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="rabaisSignatureValeur">Rabais</Label>
              <Input id="rabaisSignatureValeur" name="rabaisSignatureValeur" inputMode="decimal" className="w-28" value={v.rabaisSignatureValeur ?? ""} onChange={(e) => s.maj({ rabaisSignatureValeur: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rabaisSignatureType">Sur le prix avant taxes</Label>
              <select id="rabaisSignatureType" name="rabaisSignatureType" value={v.rabaisSignatureType ?? "POURCENTAGE"} onChange={(e) => s.maj({ rabaisSignatureType: e.target.value })} className="flex h-10 rounded-md border border-input bg-background px-3 text-sm">
                <option value="POURCENTAGE">% du prix</option>
                <option value="MONTANT">$ fixe</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="rabaisSignatureHeures">Délai pour signer (heures)</Label>
              <Input id="rabaisSignatureHeures" name="rabaisSignatureHeures" inputMode="numeric" className="w-28" value={v.rabaisSignatureHeures ?? ""} onChange={(e) => s.maj({ rabaisSignatureHeures: e.target.value })} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Coché : chaque soumission envoyée offre ce rabais si le client signe dans le délai, compté à partir de l&apos;envoi. Le client voit un décompte, son économie et son total avec le rabais ; après le délai, la page indique que l&apos;offre est terminée et le prix régulier s&apos;applique. Chaque soumission peut avoir son propre rabais, ou aucun (fiche de la soumission).</p>
        </div>
      </fieldset>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor="piedFacture">Pied des factures</Label>
        <Textarea id="piedFacture" name="piedFacture" value={v.piedFacture ?? ""} onChange={(e) => s.maj({ piedFacture: e.target.value })} />
      </div>
      {!s.dansMagasin && (
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending}>Enregistrer</Button>
        </div>
      )}
      {/* Dans les Réglages : bouton caché pour que la touche Entrée soumette le formulaire. */}
      {s.dansMagasin && <button type="submit" hidden aria-hidden tabIndex={-1} />}
    </form>
  );
}
