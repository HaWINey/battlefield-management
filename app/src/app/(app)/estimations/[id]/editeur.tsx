"use client";

import { ChoixGarantieDetaillee, ModalitesPaiement } from "@/components/soumission/modalites-paiement";
import type { GarantieSoumission } from "@/lib/soumission-garantie";
import { regenererSoumissionDevis } from "@/app/(app)/devis/actions";
import { ArrowDown, ArrowUp, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Layers, Loader2, Plus, Trash2, OctagonX, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { cn, formatCAD } from "@/lib/utils";
import type { AjustementLigne, AjustementOption, Parametre, ResultatEstimation, ResultatOption } from "@/lib/estimate/types";
import type { RefReleve } from "@/lib/estimate/releve";
import { PARAMETRES_DU_RELEVE } from "@/lib/estimate/releve-carte";
import { OutilMesure } from "./outil-mesure";
import { Map as IconeCarte } from "lucide-react";
import { ajouterDepuisVerifications, ajouterLigne, ajouterOption, ajusterLigne, ajusterOption, genererGammes, retirerGammes, motifAjustementLigne, mesurerSurImage, remplirDepuisReleve, calculerEstimation, confirmerLigne, genererSoumissionClient, chercherPrixWeb, etatPrixWeb, reglerSansRecette, majEstimation, majLigne, majOption, nouvelleVersion, proposerAvecIa, rattacherLead, supprimerLigne, supprimerOption, choisirRendus, choisirPlanches, appliquerPlanches } from "../actions";
import { MAX_RENDUS_SOUMISSION } from "@/lib/soumission-rendus-texte";
import { Textarea } from "@/components/ui/textarea";
import { DonnerNouvelles } from "@/components/fiche/donner-nouvelles";
import { NOM_GAMME, estGamme, fourchettePrix, proposerGammes, titreSansGamme, type MemoGammes } from "@/lib/estimate/gammes";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { elementsManquants } from "@/lib/estimate/prix-web";
import { Globe, Star } from "lucide-react";
import { choisirRenduFinalAction } from "@/app/(app)/rendus/actions";
import { confirmer as demanderConfirmation } from "@/components/ui/confirmation";
import { TauxReelTache } from "./taux-reel";
import { AideVrac } from "./aide-vrac";
import type { TauxReel } from "@/lib/estimate/taux-reels";

type Valeur = number | string | boolean;
export interface DonneesEditeur {
  id: string; titre: string; typeSoumission: string; statut: string; version: number;
  leadId: string | null; leads: { id: string; titre: string }[];
  /** Client de l'estimation (créée depuis sa fiche) : fournit les coordonnées si aucun lead n'est rattaché. */
  client: { id: string; nom: string } | null;
  /** Rendus IA du dossier (lead, client, leads du client) ; `renduIds` = ceux joints à la soumission, dans l'ordre. */
  rendus: { id: string; nom: string }[]; renduIds: string[];
  /** « Rendu final » de l'estimation (premier dans le PDF de la soumission, passé au projet à la signature). */
  renduFinalId?: string | null;
  /** Planches de matériaux du dossier ; `plancheIds` = celles reprises ; aperçu de leur application aux lignes. */
  planches: { id: string; nom: string; piece: string; style: string | null; avis: string }[]; plancheIds: string[];
  planchesApplication: { aMettreAJour: number; appliques: string[]; aRelier: string[] };
  /** Demandes de prix du projet aux sous-traitants (lot 4) : nombre de demandes, prix reçus non utilisés, en attente. */
  prixSousTraitants: { demandes: number; recus: number; enAttente: number };
  /** Page de rendu IA du dossier, qui revient ici (null sans lead ni client). */
  nouveauRendu: string | null;
  /** Soumission générée ; `refusRegeneration` = raison qui empêche de la refaire (null = BROUILLON jamais ouvert : regénérable). */
  quote: { id: string; numero: string; statut: string; refusRegeneration: string | null } | null;
  demandeLead: string; questionsClient: string[]; hypotheses: string[]; sansRecette: string[];
  facteurs: Record<string, string>; contingencePct: number | null; distanceKm: number | null; tempsTrajetMin: number | null;
  options: { id: string; numero: number; titre: string; inclusDansForfait: boolean; ajustements: AjustementOption[]; gamme: string | null; groupeGamme: string | null; etapesClientPerso: string[] | null; lignes: { id: string; assemblyCode: string; mesures: Record<string, Valeur>; ia: boolean; justification: string | null; releve: RefReleve | null; mesureImage: "CARTE" | "PLAN" | null; ajustements: AjustementLigne[] }[] }[];
  lieu: { centre: { lat: number; lng: number } | null; adresse: string };
  /** `demolition` : quantité PROPOSÉE « armoires existantes à démolir » tirée du relevé (jamais ajoutée seule). */
  releves: { id: string; nom: string; type: string; demolition?: { valeur: number; estimee: boolean; detail: string } | null;
    /** Note de confiance du relevé (0-100) : interne, jamais montrée au client. */
    confiance?: number | null;
    /** Lignes PROPOSÉES par les vérifications du relevé (cales, autonivelant, fileurs…), sans prix : rien n'est ajouté seul. */
    proposees?: { libelle: string; quantite: number; unite: string; raison: string }[] }[];
  assemblages: { code: string; nom: string; unite: string; parametres: Parametre[] }[];
  materiaux: { code: string; nom: string; categorie: string; unite: string }[];
  facteursCatalogue: { code: string; nom: string; choix: { valeur: string; multiplicateur: number }[] }[];
  politique: { contingenceDefautPct: number; markup: number; tauxHoraire: number; rayonInclusKm: number } | null;
  memoGammes: MemoGammes;
  /** Défauts des choix faits avant de générer la soumission (modalités de paiement, garantie). */
  avantGeneration: { versements: number[]; garantie2ans: boolean; garantie: GarantieSoumission; dateValidite: string | null; recommandee: number | null };
  /** Import de l'historique (H4) : fourchette de VOS soumissions par assemblage (repère, jamais appliqué au prix). */
  reperes?: Record<string, { mediane: number; p25: number; p75: number; documents: number; unite: string | null; ancien: boolean }>;
  /** L9-01 : taux réels des chantiers terminés, par code de tâche (interne, jamais sur le PDF). */
  tauxReels?: Record<string, TauxReel>;
  resultat: ResultatEstimation | null;
  /** Passe 22 : projets ACTIFS du client (avant la 1re génération) — « Ajout au projet <nom> / Nouveau projet ». */
  projetsProposables?: { id: string; nom: string; statut: string }[];
}

/** Paramètre numérique en pi², pi lin., pi ou m² : mesurable sur la carte ou un plan. */
const estMesurable = (p: Parametre): p is Extract<Parametre, { type: "nombre" }> => p.type === "nombre" && /^(pi²|pi lin\.|pi|m²)$/.test(p.unite ?? "");
const champ = "h-9 rounded-md border border-input bg-background px-2 text-sm";
const n2 = (x: number) => x.toLocaleString("fr-CA", { maximumFractionDigits: 2 });

/** Champ d'un paramètre d'assemblage (nombre, oui/non, choix, matériau) — formulaire généré depuis `parametres` (R1). */
function ChampParametre({ p, valeur, materiaux, onChange, disabled }: { p: Parametre; valeur: Valeur | undefined; materiaux: DonneesEditeur["materiaux"]; onChange: (v: Valeur | undefined) => void; disabled: boolean }) {
  const libelle = p.libelle ?? p.cle;
  if (p.type === "booleen") {
    return (
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" disabled={disabled} checked={Boolean(valeur ?? p.defaut)} onChange={(e) => onChange(e.target.checked)} /> {libelle}
      </label>
    );
  }
  if (p.type === "choix") {
    return (
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">{libelle}
        <select disabled={disabled} className={champ} value={String(valeur ?? p.defaut ?? "")} onChange={(e) => onChange(e.target.value)}>
          {p.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
    );
  }
  if (p.type === "materiau") {
    const liste = materiaux.filter((m) => !p.categorie || m.categorie === p.categorie);
    return (
      <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:col-span-2">{libelle}
        <ListeCherchable disabled={disabled} aria-label={libelle} value={String(valeur ?? p.defaut ?? "")} onChange={(v) => onChange(v)} options={liste.map((m) => ({ valeur: m.code, libelle: m.nom, recherche: m.code }))} />
      </label>
    );
  }
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      <span>{libelle}{p.unite ? ` (${p.unite})` : ""}{p.requis ? " *" : ""}</span>
      <Input
        disabled={disabled}
        inputMode="decimal"
        className={cn("h-9", p.requis && (valeur === undefined || valeur === "") && "border-amber-500")}
        placeholder={p.defaut !== undefined ? String(p.defaut) : ""}
        defaultValue={valeur === undefined ? "" : String(valeur)}
        onChange={(e) => { const t = e.target.value.replace(",", ".").trim(); onChange(t === "" ? undefined : Number.isFinite(Number(t)) ? Number(t) : undefined); }}
      />
    </label>
  );
}

type Action = (f: () => Promise<{ ok: boolean; error?: string }>) => void;
const MOTIFS = ["Prix convenu avec le client", "Chantier difficile", "Soumission du fournisseur", "Demande du client", "Expérience de chantiers semblables"];
const enTexte = (x: number) => String(Math.round(x * 100) / 100).replace(".", ",");

/**
 * Champ modifiable sur place : affiche la valeur calculée ; on clique, on tape, Entrée (ou on sort du champ) et c'est
 * enregistré. Une valeur changée à la main devient orange, avec ↺ pour revenir au calcul. Champ vidé = retour au calcul.
 */
function ChampAjustable({ calcule, ajuste, suffixe, disabled, negatif, large, etiquette, onFixer }: {
  calcule: number | null; ajuste?: number; suffixe?: string; disabled?: boolean; negatif?: boolean; large?: boolean; etiquette: string;
  onFixer: (v: number | null) => void;
}) {
  const affiche = ajuste ?? calcule;
  const [txt, setTxt] = useState(affiche === null || affiche === undefined ? "" : enTexte(affiche));
  useEffect(() => { setTxt(affiche === null || affiche === undefined ? "" : enTexte(affiche)); }, [affiche]);
  const remettre = () => setTxt(affiche === null || affiche === undefined ? "" : enTexte(affiche));
  const valider = () => {
    const t = txt.replace(/[\s$]/g, "").replace(",", ".");
    if (t === "") { if (ajuste !== undefined) onFixer(null); else remettre(); return; }
    const v = Number(t);
    if (!Number.isFinite(v) || (v < 0 && !negatif)) { toast.error("Valeur invalide"); remettre(); return; }
    if (affiche !== null && affiche !== undefined && Math.abs(v - affiche) < 0.005) { remettre(); return; }
    if (calcule !== null && Math.abs(v - calcule) < 0.005) { if (ajuste !== undefined) onFixer(null); else remettre(); return; }
    onFixer(v);
  };
  return (
    <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
      <input
        aria-label={etiquette} title={ajuste !== undefined ? `Changé à la main${calcule !== null ? ` (calculé : ${enTexte(calcule)})` : ""}` : "Cliquez pour changer"}
        disabled={disabled} inputMode="decimal" value={txt} placeholder={calcule === null ? "—" : ""}
        onChange={(e) => setTxt(e.target.value)} onBlur={valider} onFocus={(e) => e.target.select()}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { remettre(); (e.target as HTMLInputElement).blur(); } }}
        className={cn(
          "h-8 rounded-md border border-transparent bg-transparent px-1.5 text-right tabular-nums outline-none transition hover:border-input focus:border-primary focus:bg-background disabled:hover:border-transparent",
          large ? "w-32 text-xl font-bold" : "w-[4.75rem] text-sm",
          ajuste !== undefined && "border-orange-400 bg-orange-50 font-semibold text-orange-900 dark:bg-orange-950/40 dark:text-orange-100",
          calcule === null && ajuste === undefined && "border-destructive/60 bg-destructive/5",
        )}
      />
      {suffixe && <span className="text-xs text-muted-foreground">{suffixe}</span>}
      {ajuste !== undefined && !disabled && (
        <button type="button" title={calcule !== null ? `Revenir au calcul (${enTexte(calcule)})` : "Retirer la valeur entrée"} className="rounded p-1 text-orange-700 hover:bg-orange-100 dark:text-orange-200 dark:hover:bg-orange-900/40" onClick={() => onFixer(null)}>
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      )}
    </span>
  );
}

/** Motif d'une valeur changée à la main : puces en un clic (facultatif), ou texte libre. */
function PucesMotif({ libelle, motif, disabled, onChoisir }: { libelle: string; motif: string; disabled: boolean; onChoisir: (m: string) => void }) {
  const [libre, setLibre] = useState(false);
  const connu = MOTIFS.includes(motif);
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs text-orange-900 dark:text-orange-100">
      <span className="mr-1">{libelle} — pourquoi?</span>
      {MOTIFS.map((m) => (
        <button key={m} type="button" disabled={disabled} onClick={() => m !== motif && onChoisir(m)} className={cn("rounded-full border px-2 py-0.5", m === motif ? "border-orange-500 bg-orange-200 font-medium dark:bg-orange-800" : "border-orange-200 bg-background hover:bg-orange-100 dark:border-orange-800 dark:hover:bg-orange-900/40")}>{m}</button>
      ))}
      {libre ? (
        <input autoFocus className="h-6 w-44 rounded border border-orange-300 bg-background px-1.5" placeholder="Autre raison…" defaultValue={connu || motif === "Ajusté à l'écran" ? "" : motif}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          onBlur={(e) => { const t = e.target.value.trim(); setLibre(false); if (t && t !== motif) onChoisir(t); }} />
      ) : (
        <button type="button" disabled={disabled} onClick={() => setLibre(true)} className={cn("rounded-full border px-2 py-0.5", !connu && motif !== "Ajusté à l'écran" ? "border-orange-500 bg-orange-200 font-medium dark:bg-orange-800" : "border-orange-200 bg-background hover:bg-orange-100 dark:border-orange-800")}>{!connu && motif !== "Ajusté à l'écran" ? motif : "Autre…"}</button>
      )}
    </div>
  );
}

/**
 * Détail d'une ligne, modifiable sur place : heures de chaque tâche, quantité et prix coûtant de chaque matériau,
 * montant ajouté ou retiré au prix de vente. Chaque valeur changée garde sa valeur calculée (↺) et un motif en un clic.
 */
function DetailLigne({ ligneId, ajustements, detail, materiauxOption, verrou, action }: {
  ligneId: string; ajustements: AjustementLigne[]; detail: NonNullable<ResultatOption["detailLignes"]>[number] | undefined;
  materiauxOption: ResultatOption["materiaux"]; verrou: boolean; action: Action;
}) {
  const champDe = (a: AjustementLigne) => a.champ ?? (a.type === "TACHE" ? "heures" : a.type === "PRIX" ? "montant" : "quantite");
  const trouve = (type: AjustementLigne["type"], ref: string, champ: AjustementLigne["champ"]) => ajustements.find((a) => a.type === type && a.ref === ref && champDe(a) === champ);
  const fixer = (type: AjustementLigne["type"], ref: string, champ: AjustementLigne["champ"]) => (v: number | null) =>
    action(() => ajusterLigne(ligneId, { type, ref, champ, valeur: v, motif: trouve(type, ref, champ)?.motif }));
  if (!detail) return null;
  const montant = trouve("PRIX", "LIGNE", "montant");
  const nomDe = (a: AjustementLigne) => a.type === "PRIX" ? "Prix de la ligne" : `${(a.type === "TACHE" ? detail.taches.find((t) => t.code === a.ref)?.nom : detail.materiaux.find((m) => m.ref === a.ref)?.nom) ?? a.ref} (${{ heures: "heures", quantite: "quantité", prixUnitaire: "prix", montant: "prix" }[champDe(a)]})`;
  return (
    <div className="mt-3 space-y-2 border-t pt-2" data-detail-ligne>
      {detail.taches.length > 0 && (
        <table className="w-full text-xs">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="font-normal">Main-d&apos;œuvre</th><th className="text-right font-normal">Quantité</th><th className="w-28 text-right font-normal">Heures</th></tr></thead>
          <tbody className="divide-y">
            {detail.taches.map((t) => (
              <tr key={t.code}>
                <td className="py-0.5 pr-2">{t.nom}</td>
                <td className="whitespace-nowrap text-right text-muted-foreground">{n2(t.quantite)} {t.unite}</td>
                <td className="text-right"><ChampAjustable etiquette={`Heures — ${t.nom}`} calcule={t.heures} ajuste={trouve("TACHE", t.code, "heures")?.valeur} suffixe="h" disabled={verrou} onFixer={fixer("TACHE", t.code, "heures")} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {detail.materiaux.length > 0 && (
        <table className="w-full text-xs">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="font-normal">Matériaux</th><th className="w-32 text-right font-normal">Quantité</th><th className="w-32 text-right font-normal">Prix coûtant</th></tr></thead>
          <tbody className="divide-y">
            {detail.materiaux.map((m) => {
              const mo = materiauxOption.find((x) => x.materialId === m.ref);
              const prixManuel = trouve("MATERIAU", m.ref, "prixUnitaire")?.valeur;
              // Prix du catalogue : celui retenu par le calcul, sauf s'il vient d'un prix entré à la main.
              const prixCatalogue = prixManuel !== undefined ? null : mo?.prixUnitaire ?? null;
              return (
                <tr key={m.ref}>
                  <td className="py-0.5 pr-2">{m.nom}{mo && prixManuel === undefined && mo.vendorNom ? <span className="block text-xs text-muted-foreground">{mo.vendorNom}{mo.prixDate ? ` · ${mo.prixDate}` : ""}</span> : null}{!mo?.prixUnitaire && prixManuel === undefined ? <span className="block text-xs font-medium text-destructive">aucun prix : entrez-le à droite</span> : null}</td>
                  <td className="text-right"><ChampAjustable etiquette={`Quantité — ${m.nom}`} calcule={m.quantite} ajuste={trouve("MATERIAU", m.ref, "quantite")?.valeur} suffixe={m.unite} disabled={verrou} onFixer={fixer("MATERIAU", m.ref, "quantite")} /></td>
                  <td className="text-right"><ChampAjustable etiquette={`Prix coûtant — ${m.nom}`} calcule={prixCatalogue} ajuste={prixManuel} suffixe={`$/${mo?.uniteAchat ?? m.unite}`} disabled={verrou} onFixer={fixer("MATERIAU", m.ref, "prixUnitaire")} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">Ajouter (+) ou retirer (−) au prix de cette ligne</span>
        <ChampAjustable etiquette="Montant ajouté ou retiré au prix de la ligne" calcule={0} ajuste={montant?.valeur} suffixe="$" negatif disabled={verrou} onFixer={fixer("PRIX", "LIGNE", "montant")} />
      </div>
      {ajustements.length > 0 && (
        <div className="space-y-1 rounded-md bg-orange-50 p-2 dark:bg-orange-950/40">
          {ajustements.map((a) => (
            <PucesMotif key={`${a.type}:${a.ref}:${champDe(a)}`} libelle={nomDe(a)} motif={a.motif} disabled={verrou}
              onChoisir={(m) => action(() => motifAjustementLigne(ligneId, { type: a.type, ref: a.ref, champ: champDe(a), motif: m }))} />
          ))}
        </div>
      )}
    </div>
  );
}

const COULEUR_GAMME: Record<string, string> = {
  ECONOMIQUE: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100",
  STANDARD: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
  HAUT_DE_GAMME: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100",
};
function PastilleGamme({ gamme }: { gamme: string | null | undefined }) {
  if (!estGamme(gamme)) return null;
  return <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 text-2xs font-semibold", COULEUR_GAMME[gamme])}>{NOM_GAMME[gamme]}</span>;
}

/**
 * Création des 3 gammes d'une option : pour chaque matériau au choix (pavé, céramique…), on choisit celui de la
 * gamme Économique et celui de la gamme Haut de gamme ; l'option actuelle devient la gamme Standard.
 */
function PanneauGammes({ option, d, action, fermer }: { option: DonneesEditeur["options"][number]; d: DonneesEditeur; action: Action; fermer: () => void }) {
  const cibles = option.lignes.flatMap((l) => {
    const a = d.assemblages.find((x) => x.code === l.assemblyCode);
    return (a?.parametres ?? []).filter((p): p is Extract<Parametre, { type: "materiau" }> => p.type === "materiau").map((p) => {
      const courant = String(l.mesures[p.cle] ?? p.defaut ?? "");
      return { ligneId: l.id, cle: p.cle, libelle: `${p.libelle ?? p.cle} — ${a?.nom ?? l.assemblyCode}`, courant, liste: d.materiaux.filter((m) => !p.categorie || m.categorie === p.categorie), propose: proposerGammes(l.assemblyCode, p, courant, d.materiaux, d.memoGammes) };
    });
  });
  const [choix, setChoix] = useState(() => Object.fromEntries(cibles.map((c) => [`${c.ligneId}:${c.cle}`, c.propose])));
  const nom = (code: string) => d.materiaux.find((m) => m.code === code)?.nom ?? code;
  const pareil = cibles.length > 0 && cibles.every((c) => { const x = choix[`${c.ligneId}:${c.cle}`]; return x.eco === c.courant && x.haut === c.courant; });
  return (
    <div className="space-y-3 rounded-md border-2 border-primary/30 bg-primary/5 p-3 text-sm" data-panneau-gammes>
      <p className="font-medium">Proposer 3 gammes pour « {titreSansGamme(option.titre)} »</p>
      <p className="text-xs text-muted-foreground">Mêmes travaux et mêmes mesures dans les 3 gammes : seuls les matériaux changent. L&apos;option actuelle devient la gamme Standard. Ensuite, tout reste modifiable dans chaque gamme (heures, prix, équipe).</p>
      {cibles.length === 0 && <p className="rounded bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">Ces travaux n&apos;ont pas de matériau au choix : les 3 gammes seront d&apos;abord identiques, à ajuster à la main dans chacune.</p>}
      {cibles.map((c) => {
        const k = `${c.ligneId}:${c.cle}`;
        return (
          <div key={k} className="space-y-1.5">
            <p className="text-xs font-medium">{c.libelle}</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs text-muted-foreground"><PastilleGamme gamme="ECONOMIQUE" />
                <ListeCherchable aria-label={`Économique — ${c.libelle}`} value={choix[k].eco} onChange={(v) => setChoix((s) => ({ ...s, [k]: { ...s[k], eco: v } }))} options={c.liste.map((m) => ({ valeur: m.code, libelle: m.nom, recherche: m.code }))} />
              </label>
              <div className="flex flex-col gap-1 text-xs text-muted-foreground"><PastilleGamme gamme="STANDARD" />
                <span className="flex h-9 items-center rounded-md border border-dashed px-2 text-sm text-foreground" title="Le matériau actuel de l'option">{nom(c.courant)}</span>
              </div>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground"><PastilleGamme gamme="HAUT_DE_GAMME" />
                <ListeCherchable aria-label={`Haut de gamme — ${c.libelle}`} value={choix[k].haut} onChange={(v) => setChoix((s) => ({ ...s, [k]: { ...s[k], haut: v } }))} options={c.liste.map((m) => ({ valeur: m.code, libelle: m.nom, recherche: m.code }))} />
              </label>
            </div>
          </div>
        );
      })}
      {pareil && <p className="text-xs text-amber-800 dark:text-amber-200">Les 3 gammes ont les mêmes matériaux pour l&apos;instant : choisissez un matériau différent pour Économique ou Haut de gamme.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => { action(() => genererGammes(option.id, cibles.map((c) => ({ ligneId: c.ligneId, cle: c.cle, ...choix[`${c.ligneId}:${c.cle}`] })))); fermer(); }}>Créer les 3 gammes</Button>
        <Button size="sm" variant="ghost" onClick={fermer}>Annuler</Button>
      </div>
    </div>
  );
}

function Planning({ o }: { o: ResultatOption }) {
  const jours = o.planification.calendrier;
  if (!jours.length) return null;
  const codes = o.taches.map((t) => t.code);
  return (
    <div className="overflow-x-auto">
      <table className="text-xs">
        <thead><tr><th className="pr-2 text-left font-normal text-muted-foreground">Tâche</th>{jours.map((j) => <th key={j.jour} className="w-7 text-center font-normal text-muted-foreground">J{j.jour}</th>)}</tr></thead>
        <tbody>
          {codes.map((c) => (
            <tr key={c}>
              <td className="max-w-[12rem] truncate pr-2">{o.taches.find((t) => t.code === c)?.nom}</td>
              {jours.map((j) => {
                const h = j.taches.find((x) => x.code === c)?.heures ?? 0;
                return <td key={j.jour} title={h ? `${n2(h)} h` : j.attente ? "séchage / attente" : ""} className={cn("h-5 border border-background", h ? "bg-primary/70" : j.attente ? "bg-muted" : "")} />;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Resultat({ o, optionId, ajustements, verrou, action, reels, lignesOption }: { o: ResultatOption; optionId: string | undefined; ajustements: AjustementOption[]; verrou: boolean; action: Action; reels?: Record<string, TauxReel>; lignesOption?: { id: string; ajustements: AjustementLigne[] }[] }) {
  const c = o.couts;
  const fige = verrou || !optionId;
  const aj = (type: AjustementOption["type"], ref = "OPTION", champ?: "jours" | "cout") => ajustements.find((a) => a.type === type && a.ref === ref && (champ === undefined || (a.champ ?? "cout") === champ));
  const fixer = (type: AjustementOption["type"], ref = "OPTION", champ?: "jours" | "cout") => (v: number | null) => { if (optionId) action(() => ajusterOption(optionId, { type, ref, champ, valeur: v })); };
  const nomAj = (a: AjustementOption) => a.type === "PRIX_CIBLE" ? "Prix de vente" : a.type === "EQUIPE" ? "Équipe" : a.type === "EQUIPEMENT" ? `${o.equipement.find((e) => e.equipmentTypeId === a.ref)?.nom ?? a.ref} (${a.champ === "jours" ? "jours" : "coût"})` : `Sous-traitance ${o.sousTraitance.find((x) => x.cle === a.ref)?.sousTraitantNom ?? a.ref} (coût)`;
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4" data-resultat-option={o.numero}>
      <div className="flex flex-wrap items-baseline gap-3">
        <h3 className="flex items-center gap-2 font-semibold">{o.numero}. {o.titre} <PastilleGamme gamme={o.gamme} /></h3>
        <span className="ml-auto"><ChampAjustable large etiquette={`Prix de vente avant taxes — option ${o.numero}`} calcule={o.prix.calcule ?? o.prix.avantTaxes} ajuste={o.prix.cible} suffixe="$" disabled={fige} onFixer={fixer("PRIX_CIBLE")} /></span>
        <span className="text-xs text-muted-foreground">avant taxes · {formatCAD(o.prix.total)} taxes incluses</span>
      </div>
      {!fige && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>Tapez le prix voulu, la marge se recalcule. Arrondir :</span>
          {[50, 100].map((pas) => {
            const v = Math.round(o.prix.avantTaxes / pas) * pas;
            return <button key={pas} type="button" disabled={v === o.prix.avantTaxes || v <= 0} className="rounded-full border px-2 py-0.5 hover:bg-muted disabled:opacity-40" onClick={() => fixer("PRIX_CIBLE")(v)}>aux {pas} $ → {formatCAD(v)}</button>;
          })}
        </div>
      )}
      <p className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
        {n2(o.planification.jours)} jour{o.planification.jours > 1 ? "s" : ""} · équipe de <ChampAjustable etiquette={`Équipe — option ${o.numero}`} calcule={o.planification.equipeCalculee ?? o.planification.equipe} ajuste={aj("EQUIPE")?.valeur} suffixe="pers." disabled={fige} onFixer={fixer("EQUIPE")} /> · {n2(o.planification.heuresPersonne)} h-personne
        {o.planification.joursAttente ? ` · ${o.planification.joursAttente} jour(s) d'attente (séchage)` : ""} ·{" "}
        <span className={cn(o.prix.margeBrutePct < 15 ? "font-semibold text-destructive" : "text-emerald-700")}>marge brute {n2(o.prix.margeBrutePct)} %</span>
      </p>
      {o.confiance && (
        <div className="space-y-1" title={`Mesures confirmées ${o.confiance.mesures} % · prix récents et sûrs ${o.confiance.prix} % · heures à taux calibrés ${o.confiance.heures} %${o.confiance.ajustements ? ` · ${o.confiance.ajustements} ajustement(s) manuel(s)` : ""}`}>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">Confiance</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
              <div className={cn("h-full rounded-full", o.confiance.indice >= 85 ? "bg-emerald-500" : o.confiance.indice >= 70 ? "bg-amber-400" : "bg-destructive")} style={{ width: `${o.confiance.indice}%` }} />
            </div>
            <span className={cn("w-10 text-right font-semibold", o.confiance.indice < 70 && "text-destructive")}>{o.confiance.indice} %</span>
          </div>
          <p className="text-xs text-muted-foreground">mesures {o.confiance.mesures} % · prix {o.confiance.prix} % · taux calibrés {o.confiance.heures} %{o.confiance.ajustements ? ` · ${o.confiance.ajustements} ajustement(s)` : ""}</p>
        </div>
      )}
      {o.bloquants.length > 0 && (
        <ul className="space-y-1 rounded-md bg-destructive/10 p-2 text-sm text-destructive">{o.bloquants.map((b) => <li key={b} className="flex gap-1"><OctagonX className="mt-0.5 h-4 w-4 shrink-0" />{b}</li>)}</ul>
      )}
      {o.avertissements.length > 0 && (
        <ul className="space-y-1 rounded-md bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">{o.avertissements.map((b) => <li key={b} className="flex gap-1"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{b}</li>)}</ul>
      )}
      {o.ajustements && o.ajustements.length > 0 && (
        <ul className="space-y-0.5 rounded-md bg-orange-50 p-2 text-xs text-orange-900 dark:bg-orange-950/40 dark:text-orange-100">
          {o.ajustements.map((a) => <li key={`${a.ligne}:${a.type}:${a.ref}:${a.champ}`}>Ajusté à la main · {a.nom} : {a.champ === "montant" ? <strong>{a.valeur > 0 ? "+" : ""}{n2(a.valeur)}</strong> : <>{n2(a.calcule)} → <strong>{n2(a.valeur)}</strong></>}{a.champ === "heures" ? " h" : a.champ === "prixUnitaire" || a.champ === "montant" ? " $" : ""} — {a.motif}</li>)}
        </ul>
      )}
      {ajustements.length > 0 && (
        <div className="space-y-1 rounded-md bg-orange-50 p-2 dark:bg-orange-950/40">
          {ajustements.map((a) => (
            <PucesMotif key={`${a.type}:${a.ref}:${a.champ ?? ""}`} libelle={nomAj(a)} motif={a.motif ?? "Ajusté à l'écran"} disabled={fige}
              onChoisir={(m) => { if (optionId) action(() => ajusterOption(optionId, { type: a.type, ref: a.ref, champ: a.champ, valeur: a.valeur, motif: m })); }} />
          ))}
        </div>
      )}
      <details open>
        <summary className="cursor-pointer text-sm font-medium">Tâches et planification</summary>
        <TableauDonnees
          className="mt-2"
          data-tableau="taches-option"
          dense
          colonnes={[
            { cle: "tache", titre: "Tâche" },
            { cle: "quantite", titre: "Quantité", type: "nombre" },
            { cle: "taux", titre: "Taux", type: "nombre", secondaire: true },
            { cle: "heures", titre: "Heures-personne", type: "nombre", suffixe: "h", total: "somme" },
          ]}
          lignes={o.taches.map((t) => ({
            id: t.code,
            // Ligne ajustée à la main : ton d'avertissement (autrefois texte orange).
            ton: t.ajuste ? "warning" : undefined,
            cellules: {
              tache: `${t.nom}${t.ajuste ? " (ajusté)" : ""}`,
              quantite: { v: t.quantite, aff: `${n2(t.quantite)} ${t.unite}` },
              taux: { v: t.tauxProduction, aff: <span className="text-muted-foreground">{n2(t.tauxProduction)}/h{t.facteur !== 1 ? ` × ${t.facteur}` : ""}<TauxReelTache tache={t} reel={reels?.[t.code]} option={o} lignes={lignesOption ?? []} verrou={verrou || !optionId} action={action} /></span> },
              heures: { v: t.heuresPersonne, aff: <span className="font-medium">{n2(t.heuresPersonne)} h</span> },
            },
          }))}
        />
        <div className="mt-2"><Planning o={o} /></div>
      </details>
      <details open>
        <summary className="cursor-pointer text-sm font-medium">Matériaux ({formatCAD(c.materiaux)}{c.livraisons ? ` + livraison ${formatCAD(c.livraisons)}` : ""})</summary>
        <TableauDonnees
          className="mt-2"
          data-tableau="materiaux-option"
          exportCsv="materiaux-estimation"
          dense
          colonnes={[
            { cle: "materiau", titre: "Matériau" },
            { cle: "quantite", titre: "Quantité", type: "nombre" },
            { cle: "prix", titre: "Prix unitaire", type: "montant", secondaire: true },
            { cle: "montant", titre: "Montant", type: "montant", total: "somme" },
          ]}
          lignes={o.materiaux.map((m) => ({
            id: m.materialId,
            ton: m.ajuste ? "warning" : undefined,
            cellules: {
              materiau: {
                v: `${m.nom}${m.ajuste ? " (ajusté)" : ""}`,
                aff: <>{m.nom}{m.ajuste ? " (ajusté)" : ""}{m.avertissements.length ? <span className="block text-xs text-warning">{m.avertissements.join(" · ")}</span> : null}</>,
              },
              quantite: { v: m.quantiteAchat, aff: `${n2(m.quantiteAchat)} ${m.unite}` },
              prix: { v: m.prixUnitaire, aff: <span className="text-muted-foreground">{m.prixUnitaire !== null ? `${formatCAD(m.prixUnitaire)} · ${m.vendorNom} · ${m.prixDate}` : "aucun prix"}</span> },
              montant: { v: m.montant, aff: <span className="font-medium">{formatCAD(m.montant)}</span> },
            },
          }))}
        />
        {o.fournisseurs.alternative && <p className="mt-1 text-xs text-muted-foreground">Fournisseurs : {o.fournisseurs.retenu} ; autre choix « {o.fournisseurs.alternative} » : +{formatCAD(o.fournisseurs.ecart ?? 0)}</p>}
      </details>
      {(o.equipement.length > 0 || o.sousTraitance.length > 0 || o.forfaits.length > 0) && (
        <details open>
          <summary className="cursor-pointer text-sm font-medium">Équipement, sous-traitance et forfaits</summary>
          <table className="mt-2 w-full text-xs">
            <tbody className="divide-y">
              {o.equipement.map((e) => {
                const ajC = aj("EQUIPEMENT", e.equipmentTypeId, "cout");
                return (
                  <tr key={e.equipmentTypeId}>
                    <td className="py-1">{e.nom}<span className="block text-xs text-muted-foreground">{e.mode === "PETIT_OUTIL" ? "petit outil (frais fixes)" : e.mode === "POSSEDE" ? "possédé" : ajC ? "coût entré à la main" : e.tarifRetenu === "aucun tarif" ? <span className="font-medium text-destructive">aucun tarif : entrez le coût à droite</span> : `location : ${e.tarifRetenu}`}</span></td>
                    <td className="text-right"><ChampAjustable etiquette={`Jours — ${e.nom}`} calcule={e.joursCalcules ?? e.jours} ajuste={aj("EQUIPEMENT", e.equipmentTypeId, "jours")?.valeur} suffixe="j" disabled={fige} onFixer={fixer("EQUIPEMENT", e.equipmentTypeId, "jours")} /></td>
                    <td className="text-right" colSpan={2}><ChampAjustable etiquette={`Coût — ${e.nom}`} calcule={ajC ? e.coutCalcule ?? null : e.tarifRetenu === "aucun tarif" ? null : e.cout} ajuste={ajC?.valeur} suffixe="$" disabled={fige} onFixer={fixer("EQUIPEMENT", e.equipmentTypeId, "cout")} /></td>
                  </tr>
                );
              })}
              {o.sousTraitance.map((s) => {
                const ajC = aj("SOUS_TRAITANCE", s.cle, "cout");
                return (
                  <tr key={s.cle}>
                    <td className="py-1">{s.sousTraitantNom ?? `Sous-traitance : ${s.cle}`}{s.avertissement ? <span className="block text-amber-700">{s.avertissement}</span> : null}{s.prix === null && !ajC ? <span className="block text-xs font-medium text-destructive">aucun prix validé : entrez le coût à droite</span> : null}</td>
                    <td className="text-right">{n2(s.quantite)} {s.unite}</td>
                    <td className="text-right"><ChampAjustable etiquette={`Coût du sous-traitant — ${s.sousTraitantNom ?? s.cle}`} calcule={ajC ? s.coutCalcule ?? null : s.prix === null ? null : s.cout} ajuste={ajC?.valeur} suffixe="$ coût" disabled={fige} onFixer={fixer("SOUS_TRAITANCE", s.cle, "cout")} /></td>
                    <td className="text-right font-medium">{formatCAD(s.prixVendu)}</td>
                  </tr>
                );
              })}
              {o.forfaits.map((f) => <tr key={f.libelle}><td className="py-1">{f.libelle}</td><td /><td /><td className="text-right font-medium">{formatCAD(f.cout)}</td></tr>)}
            </tbody>
          </table>
        </details>
      )}
      <details>
        <summary className="cursor-pointer text-sm font-medium">Coûts internes ({formatCAD(c.total)})</summary>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 text-xs">
          {([["Main-d'œuvre", c.mainOeuvre], ["Repas", c.repas], ["Frais fixes", c.fraisFixes], ["Mobilisation", c.mobilisation], ["Trajet", c.trajet], ["Matériaux", c.materiaux], ["Livraisons", c.livraisons], ["Équipement", c.equipement], ["Sous-traitance", c.sousTraitance], ["Forfaits", c.forfaits], ["Contingence", c.contingence]] as [string, number][]).filter(([, v]) => v).map(([k, v]) => (
            <div key={k} className="flex justify-between border-b py-0.5"><dt>{k}</dt><dd>{formatCAD(v)}</dd></div>
          ))}
        </dl>
      </details>
    </section>
  );
}

/** R30 — L'IA propose options et lignes depuis la demande du client (jamais de prix ; lignes « à vérifier »). */
function ProposerIa({ id, demandeLead, apres }: { id: string; demandeLead: string; apres: () => Promise<void> }) {
  const [texte, setTexte] = useState(demandeLead);
  const [busy, setBusy] = useState(false);
  return (
    <details className="rounded-lg border bg-card p-3 text-sm" open={!!demandeLead}>
      <summary className="cursor-pointer font-medium">Proposer avec l&apos;IA à partir de la demande du client</summary>
      <Textarea className="mt-2" rows={4} value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Ex. : patio de 15 × 12 pi en pavé gris, l'entrée de 300 pi² à nettoyer et repolymériser…" />
      <p className="mt-1 text-xs text-muted-foreground">L&apos;IA choisit les travaux et propose les mesures ; elle ne donne aucun prix. Ses mesures sont à vérifier avant l&apos;envoi.</p>
      <Button
        className="mt-2"
        disabled={busy || texte.trim().length < 10}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await proposerAvecIa(id, texte);
            if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
            toast.success(`Proposition ajoutée${r.inconnus?.length ? ` — à ajouter à la main : ${r.inconnus.join(" ; ")}` : ""}`);
            await apres();
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Proposer
      </Button>
    </details>
  );
}

/** Prix manquants : recherche sur le web (Claude sur le poste local) en arrière-plan ; l'écran se met à jour à la fin. */
function PrixWeb({ id, resultat, verrou, apres }: { id: string; resultat: ResultatEstimation | null; verrou: boolean; apres: () => Promise<void> }) {
  const manquants = elementsManquants(resultat);
  const [etat, setEtat] = useState<{ active: boolean; enCours: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const etaitEnCours = useRef(false);
  const lire = useCallback(async () => {
    const r = await etatPrixWeb(id);
    if (!r.ok) return;
    const enCours = !!r.enCours;
    setEtat({ active: !!r.active, enCours });
    if (etaitEnCours.current && !enCours) { toast.success("Recherche de prix terminée : voir le résumé dans le chat."); await apres(); }
    etaitEnCours.current = enCours;
  }, [id, apres]);
  const nbManquants = manquants.length;
  useEffect(() => { if (!verrou) void lire(); }, [lire, verrou, nbManquants]);
  useEffect(() => {
    if (!etat?.enCours) return;
    const t = setInterval(() => void lire(), 15_000);
    return () => clearInterval(t);
  }, [etat?.enCours, lire]);
  if (verrou || (!manquants.length && !etat?.enCours)) return null;
  return (
    <section className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100" data-prix-web>
      <p className="flex items-center gap-2 font-medium"><Globe className="h-4 w-4" />{manquants.length ? `${manquants.length} prix manquant(s) : comptés à 0 $, le total est incomplet` : "Recherche de prix en cours"}</p>
      {manquants.length > 0 && <p className="text-xs">{manquants.map((m) => m.nom).join(" · ")}</p>}
      {etat?.enCours ? (
        <p className="flex items-center gap-2 text-xs"><Loader2 className="h-3 w-3 animate-spin" />Claude cherche ces prix sur le web (2 à 5 minutes). Vous pouvez continuer à travailler ; l&apos;écran se mettra à jour.</p>
      ) : etat && !etat.active ? (
        <p className="text-xs">Recherche web non configurée : entrez ces prix à la main.</p>
      ) : (
        <Button size="sm" variant="outline" disabled={busy || !etat} onClick={async () => {
          setBusy(true);
          try {
            const r = await chercherPrixWeb(id);
            if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
            toast.message(r.message ?? "Recherche lancée");
            await lire();
          } finally { setBusy(false); }
        }}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Chercher les prix manquants sur le web</Button>
      )}
      <p className="text-xs opacity-80">Prix de magasin trouvé = gardé avec son lien pour les prochaines soumissions. Sinon, prix estimé par l&apos;IA, marqué comme tel.</p>
    </section>
  );
}

/** Travaux demandés que l'IA n'a reliés à aucune recette : pas dans le prix, bloquants tant qu'ils ne sont pas réglés. */
function SansRecette({ id, liste, verrou, apres }: { id: string; liste: string[]; verrou: boolean; apres: () => void }) {
  if (!liste.length) return null;
  return (
    <section className="space-y-2 rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-sm" data-sans-recette>
      <p className="font-medium text-destructive">Travaux demandés sans recette : PAS dans le prix</p>
      <p className="text-xs text-muted-foreground">Ajoutez-les à une option (recette, heures ou sous-traitance), puis « C&apos;est réglé ». La soumission ne se génère pas avant.</p>
      <ul className="space-y-1">
        {liste.map((t) => (
          <li key={t} className="flex items-start gap-2">
            <span className="flex-1">{t}</span>
            {!verrou && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={async () => { const r = await reglerSansRecette(id, t); if (!r.ok) { toast.error(r.error ?? "Erreur"); return; } apres(); }}>C&apos;est réglé</Button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Étape ② → ④ : planches de matériaux reprises par l'estimation. Cocher une planche joint ses rendus et place ses
 * matériaux du catalogue dans les lignes (paramètres « materiau » de même catégorie). Ce qui n'a pas pu être placé
 * reste listé « à relier ou à chiffrer » ; rien n'est deviné. Le PDF reçoit la section « Vos choix de matériaux ».
 * Après un changement, la page est rechargée : l'éditeur repart des mesures enregistrées.
 */
function PlanchesEstimation({ d, verrou }: { d: DonneesEditeur; verrou: boolean }) {
  const [occupe, setOccupe] = useState(false);
  if (!d.planches.length) return null;
  const lancer = async (f: () => Promise<{ ok: boolean; error?: string; maj?: unknown[] }>) => {
    setOccupe(true);
    try {
      const r = await f();
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success(`${r.maj?.length ?? 0} ligne(s) mise(s) à jour avec les matériaux de la planche`);
      window.location.reload();
    } finally {
      setOccupe(false);
    }
  };
  const basculer = (id: string) => {
    const suite = d.plancheIds.includes(id) ? d.plancheIds.filter((x) => x !== id) : [...d.plancheIds, id];
    void lancer(() => choisirPlanches(d.id, suite));
  };
  const a = d.planchesApplication;
  return (
    <div className="space-y-2 rounded-lg border bg-card p-3 text-sm" data-planches-estimation>
      <p className="font-medium">Planches de matériaux reprises</p>
      <div className="flex flex-wrap gap-2">
        {d.planches.map((p) => (
          <label key={p.id} className={cn("flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1", d.plancheIds.includes(p.id) && "border-primary bg-primary/5", (verrou || occupe) && "cursor-not-allowed opacity-70")}>
            <input type="checkbox" checked={d.plancheIds.includes(p.id)} disabled={verrou || occupe} onChange={() => basculer(p.id)} />
            <span>{p.nom}{p.style ? ` — ${p.style}` : ""} <span className="text-xs text-muted-foreground">· {p.avis}</span></span>
            <a href={`/fiches/planche/${p.id}`} className="text-xs text-primary underline" onClick={(e) => e.stopPropagation()}>ouvrir</a>
          </label>
        ))}
      </div>
      {d.plancheIds.length > 0 && (
        <>
          {a.aMettreAJour > 0 && !verrou && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs dark:border-amber-800 dark:bg-amber-950/30">
              <span className="flex-1">{a.aMettreAJour} ligne(s) n&apos;ont pas encore les matériaux de la planche.</span>
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={occupe} onClick={() => void lancer(() => appliquerPlanches(d.id))}>Appliquer les matériaux</Button>
            </div>
          )}
          {a.appliques.length > 0 && <p className="text-xs text-muted-foreground">Repris : {a.appliques.join(" · ")}</p>}
          {a.aRelier.length > 0 && (
            <div className="text-xs">
              <p className="font-medium">À relier ou à chiffrer à la main :</p>
              <ul className="ml-4 list-disc text-muted-foreground">{a.aRelier.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">La soumission aura une section « Vos choix de matériaux » (en mots, sans quantité ni prix).</p>
        </>
      )}
    </div>
  );
}

/**
 * Étape ② → ③ : rendus IA du dossier à joindre à la soumission (page « Votre projet en images » du PDF, avec la
 * mention « image d'inspiration IA »). Cocher = joindre, dans l'ordre des clics ; 4 au plus.
 */
function RendusAJoindre({ d, verrou, action }: { d: DonneesEditeur; verrou: boolean; action: (f: () => Promise<{ ok: boolean; error?: string }>) => void }) {
  const [choisis, setChoisis] = useState<string[]>(d.renduIds);
  const [final, setFinal] = useState<string | null>(d.renduFinalId ?? null);
  if (!d.rendus.length && !d.nouveauRendu) return null;
  // Étoile = « rendu final » : premier dans le PDF (ajouté aux rendus joints s'il n'y était pas). Re-cliquer l'enlève.
  const basculerFinal = (id: string) => {
    const suite = final === id ? null : id;
    setFinal(suite);
    if (suite) setChoisis((c) => [suite, ...c.filter((x) => x !== suite)].slice(0, MAX_RENDUS_SOUMISSION));
    action(() => choisirRenduFinalAction({ estimationId: d.id }, suite));
  };
  const basculer = (id: string) => {
    const suite = choisis.includes(id) ? choisis.filter((x) => x !== id) : choisis.length >= MAX_RENDUS_SOUMISSION ? choisis : [...choisis, id];
    if (suite === choisis) { toast.error(`${MAX_RENDUS_SOUMISSION} rendus au plus dans une soumission.`); return; }
    setChoisis(suite);
    action(() => choisirRendus(d.id, suite));
  };
  return (
    <div className="space-y-2 rounded-lg border bg-card p-3 text-sm" data-rendus-a-joindre>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">Rendus IA à joindre à la soumission <span className="font-normal text-muted-foreground">({choisis.length}/{MAX_RENDUS_SOUMISSION})</span></p>
        {d.nouveauRendu && !verrou && <a href={d.nouveauRendu} className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted"><Plus className="h-3.5 w-3.5" /> Nouveau rendu</a>}
      </div>
      {d.rendus.length === 0 ? (
        <p className="text-xs text-muted-foreground">Aucun rendu dans ce dossier. Faites-en un : il pourra montrer au client son projet dans la soumission.</p>
      ) : (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {d.rendus.map((r) => {
            const rang = choisis.indexOf(r.id);
            const estFinal = final === r.id;
            return (
              <div key={r.id} className="relative w-24 shrink-0">
                <button type="button" disabled={verrou} onClick={() => basculer(r.id)} title={r.nom}
                  className={cn("relative w-24 overflow-hidden rounded-md border text-left", rang >= 0 ? "border-primary ring-2 ring-primary" : "opacity-80 hover:opacity-100", verrou && "cursor-not-allowed")}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${r.id}?w=200`} alt={r.nom} className="h-16 w-full object-cover" />
                  {rang >= 0 && <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-2xs font-bold text-primary-foreground">{rang + 1}</span>}
                </button>
                <button type="button" onClick={() => basculerFinal(r.id)} aria-pressed={estFinal}
                  title={estFinal ? "Rendu final (premier dans le PDF) — cliquer pour l'enlever" : "Choisir comme rendu final"}
                  className={cn("absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full border bg-background/90 transition-opacity", estFinal ? "text-primary" : "text-muted-foreground opacity-70 hover:opacity-100")}>
                  <Star className={cn("h-3 w-3", estFinal && "fill-current")} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {final && <p className="text-xs text-muted-foreground">★ Rendu final : premier dans le PDF, repris par le projet à la signature.</p>}
      {choisis.length > 0 && <p className="text-xs text-muted-foreground">Ajoutés au PDF après les options, avec la mention « Images d&apos;inspiration générées par IA : le résultat final peut différer ».</p>}
    </div>
  );
}

export function EditeurEstimation({ d }: { d: DonneesEditeur }) {
  const router = useRouter();
  const verrou = d.statut === "VERROUILLE";
  const [resultat, setResultat] = useState<ResultatEstimation | null>(d.resultat);
  const [calcul, setCalcul] = useState(false);
  const [facteurs, setFacteurs] = useState<Record<string, string>>(d.facteurs);
  const [lignes, setLignes] = useState(() => Object.fromEntries(d.options.flatMap((o) => o.lignes.map((l) => [l.id, l.mesures]))));
  const [enCours, startTransition] = useTransition();
  // La barre de résumé est rendue dans <body> (portail) : un parent animé/transformé casserait « position: fixed ».
  const [monte, setMonte] = useState(false);
  useEffect(() => setMonte(true), []);
  const [mesure, setMesure] = useState<{ ligneId: string; code: string } | null>(null);
  const enAttente = useRef<{ lignes: Set<string>; global: Parameters<typeof majEstimation>[1] }>({ lignes: new Set(), global: {} });
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lignesRef = useRef(lignes);
  lignesRef.current = lignes;

  /** Fourchette de prix : avec des gammes (au choix), du moins cher au plus cher ; sinon un seul prix. */
  const fourchette = (r: ResultatEstimation | null) => (r ? fourchettePrix(r.options.map((o) => ({ numero: o.numero, groupeGamme: o.groupeGamme, prix: o.prix.avantTaxes })), r.forfait) : null);
  const prixDe = (r: ResultatEstimation | null) => fourchette(r)?.max ?? null;
  const dernierPrix = useRef<number | null>(prixDe(d.resultat));
  const [gammesPour, setGammesPour] = useState<string | null>(null);
  const aDesGammes = d.options.some((o) => o.groupeGamme);
  // Gammes à envoyer au client (toutes cochées au départ).
  const [versements, setVersements] = useState<number[]>(d.avantGeneration.versements);
  const [garantie, setGarantie] = useState<GarantieSoumission>(d.avantGeneration.garantie);
  const [dateValidite, setDateValidite] = useState<string>(d.avantGeneration.dateValidite ?? "");
  const [recommandee, setRecommandee] = useState<number | null>(d.avantGeneration.recommandee);
  // Passe 22 : "" = nouveau projet (défaut), sinon id du projet actif du client auquel la soumission s'ajoutera à la signature.
  const proposables = d.projetsProposables ?? [];
  const [projetChoisi, setProjetChoisi] = useState<string>("");
  // Soumission en BROUILLON jamais ouverte par le client : l'estimation reste modifiable et le PDF se refait (même numéro).
  const regenerable = !!d.quote && !d.quote.refusRegeneration;
  const [aEnvoyer, setAEnvoyer] = useState<Set<number>>(() => new Set(d.options.filter((o) => o.groupeGamme).map((o) => o.numero)));
  // Gammes créées ou retirées : on repart avec toutes les gammes cochées.
  const numerosGammes = d.options.filter((o) => o.groupeGamme).map((o) => o.numero).join(",");
  useEffect(() => { setAEnvoyer(new Set(numerosGammes ? numerosGammes.split(",").map(Number) : [])); }, [numerosGammes]);
  /** Recalcule ; `annoncer` : affiche l'effet du changement sur le prix (« +312 $ »). */
  const recalculer = useCallback(async (annoncer = false) => {
    setCalcul(true);
    try {
      const r = await calculerEstimation(d.id);
      if (!r.ok) { toast.error(r.error); return; }
      setResultat(r.resultat);
      const prix = prixDe(r.resultat);
      const avant = dernierPrix.current;
      dernierPrix.current = prix;
      if (annoncer && prix !== null && avant !== null && Math.abs(prix - avant) >= 0.5) toast.message(`${prix > avant ? "+" : "−"}${formatCAD(Math.abs(prix - avant))}`, { description: `Nouveau prix : ${formatCAD(prix)} avant taxes`, duration: 2500 });
    } finally {
      setCalcul(false);
    }
  }, [d.id]);

  /** Envoie au serveur ce qui attend dans la file ; false si un enregistrement a échoué. */
  const envoyerFile = useCallback(async (): Promise<boolean> => {
    const p = enAttente.current;
    enAttente.current = { lignes: new Set(), global: {} };
    const travaux: Promise<unknown>[] = [...p.lignes].map((id) => majLigne(id, { mesures: lignesRef.current[id] ?? {} }));
    if (Object.keys(p.global).length) travaux.push(majEstimation(d.id, p.global));
    if (!travaux.length) return true;
    const r = await Promise.all(travaux);
    const erreur = r.find((x) => x && typeof x === "object" && "ok" in x && !(x as { ok: boolean }).ok) as { error?: string } | undefined;
    if (erreur) { toast.error(erreur.error ?? "Erreur"); return false; }
    return true;
  }, [d.id]);

  /** Enregistre ce qui a changé puis recalcule, 500 ms après la dernière frappe (plan 12 §8). */
  const planifier = useCallback(() => {
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = setTimeout(async () => {
      minuterie.current = null;
      if (!(await envoyerFile())) return;
      await recalculer(true);
    }, 500);
  }, [envoyerFile, recalculer]);

  /** Avant Générer / Regénérer / « Soumission SOU → » : la mesure tapée juste avant le clic part tout de suite (L2A-25). */
  const enregistrerMaintenant = useCallback(async (): Promise<boolean> => {
    if (minuterie.current) { clearTimeout(minuterie.current); minuterie.current = null; }
    return envoyerFile();
  }, [envoyerFile]);

  // Recalcul à l'ouverture si aucun résultat, ou résultat d'une version du moteur sans le détail par ligne (ajustements).
  // Recalcul à chaque ouverture (sauf verrouillée) : prix et catalogue toujours à jour, même après un rechargement.
  useEffect(() => { if (!d.resultat || !verrou) void recalculer(); }, [d.resultat, recalculer, verrou]);

  const changerMesure = (ligneId: string, cle: string, v: Valeur | undefined) => {
    setLignes((s) => { const m = { ...(s[ligneId] ?? {}) }; if (v === undefined) delete m[cle]; else m[cle] = v; return { ...s, [ligneId]: m }; });
    enAttente.current.lignes.add(ligneId);
    planifier();
  };
  const changerGlobal = (p: Parameters<typeof majEstimation>[1]) => { enAttente.current.global = { ...enAttente.current.global, ...p }; planifier(); };
  const action = (f: () => Promise<{ ok: boolean; error?: string }>) =>
    startTransition(async () => {
      const r = await f();
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      router.refresh();
      await recalculer(true);
    });

  const assemblage = (code: string) => d.assemblages.find((a) => a.code === code);
  const total = prixDe(resultat);
  const prixMin = fourchette(resultat)?.min ?? null;
  const enFourchette = aDesGammes && total !== null && prixMin !== null && Math.abs(total - prixMin) >= 0.5;
  const texteTotal = total === null ? "" : enFourchette ? `de ${formatCAD(prixMin ?? 0)} à ${formatCAD(total)}` : formatCAD(total);
  // Avec des gammes, coût et marge ne s'additionnent pas : on montre la marge la plus basse des options.
  const coutTotal = resultat && !aDesGammes ? resultat.options.reduce((s, o) => s + o.couts.total, 0) : null;
  const margePct = !resultat ? null : aDesGammes ? (resultat.options.length ? Math.min(...resultat.options.map((o) => o.prix.margeBrutePct)) : null) : total && coutTotal !== null ? ((total - coutTotal) / total) * 100 : null;
  // Prête à envoyer : seules les options envoyées comptent (options ordinaires + gammes cochées).
  const envoyees = resultat ? resultat.options.filter((o) => !o.groupeGamme || aEnvoyer.has(o.numero)) : [];
  const envoyable = !!resultat && d.sansRecette.length === 0 && envoyees.length > 0 && envoyees.every((o) => o.bloquants.length === 0) && (!aDesGammes || aEnvoyer.size > 0);
  const confianceMin = resultat?.options.length ? Math.min(...resultat.options.map((o) => o.confiance?.indice ?? 100)) : null;
  const margeBloquee = !!resultat?.options.some((o) => o.bloquants.some((b) => b.startsWith("marge brute")));
  const nbBloquants = resultat ? resultat.options.reduce((s, o) => s + o.bloquants.length, 0) : 0;

  const aMesurer = mesure ? assemblage(mesure.code) : null;
  return (
    <div className="space-y-4">
      {mesure && aMesurer && (
        <OutilMesure
          cibles={aMesurer.parametres.filter(estMesurable).map((p) => ({ cle: p.cle, libelle: p.libelle ?? p.cle, unite: p.unite ?? "" }))}
          centreInitial={d.lieu.centre}
          adresseInitiale={d.lieu.adresse}
          onFermer={() => setMesure(null)}
          onAppliquer={async (cle, valeur, ref) => {
            const r = await mesurerSurImage(mesure.ligneId, cle, valeur, ref);
            if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
            toast.success("Mesure appliquée");
            setMesure(null);
            window.location.reload();
          }}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Input defaultValue={d.titre} disabled={verrou} className="h-10 max-w-xl text-lg font-semibold" onBlur={(e) => e.target.value !== d.titre && changerGlobal({ titre: e.target.value })} />
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{d.typeSoumission === "EXTERIEUR" ? "Extérieur" : "Rénovation intérieure"}</span>
        {d.version > 1 && <span className="rounded-full bg-muted px-2 py-0.5 text-xs">version {d.version}</span>}
        {verrou && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">Verrouillée : soumission envoyée</span>}
        {!verrou && d.quote && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-900" title={d.quote.refusRegeneration ?? "Modifiez l'estimation puis « Regénérer » : même numéro, même lien de signature."}>{d.quote.numero} en brouillon{regenerable ? " : modifiable, puis Regénérer" : ""}</span>}
        <span className="ml-auto flex items-center gap-2 text-sm">
          {calcul && <Loader2 className="h-4 w-4 animate-spin" />}
          {total !== null && <strong>{texteTotal} avant taxes</strong>}
          {resultat && elementsManquants(resultat).length > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900" title="Des éléments sans prix sont comptés à 0 $ : le vrai total est plus élevé" data-total-incomplet>total incomplet</span>}
          {resultat && (envoyable ? <span className="text-emerald-700">prête à envoyer</span> : <span className="text-destructive">à compléter</span>)}
        </span>
      </div>

      <PlanchesEstimation d={d} verrou={verrou} />
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3 text-sm" data-prix-sous-traitants>
        <span className="flex-1">
          <span className="font-medium">Prix des sous-traitants pour ce projet</span>
          <span className="block text-xs text-muted-foreground">
            {d.prixSousTraitants.demandes
              ? `${d.prixSousTraitants.demandes} demande(s) · ${d.prixSousTraitants.recus} prix reçu(s) à utiliser · ${d.prixSousTraitants.enAttente} en attente`
              : "Envoyez les travaux par spécialité (photos, mesures, devis technique, jamais les infos du client) et posez les prix reçus."}
          </span>
        </span>
        <a href={`/estimations/${d.id}/sous-traitants`} className="inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium hover:bg-accent">Demander des prix aux sous-traitants</a>
      </div>
      {(d.leadId || d.client) && !verrou && <DonnerNouvelles leadId={d.leadId} clientId={d.leadId ? null : d.client?.id ?? null} />}
      <RendusAJoindre d={d} verrou={verrou} action={action} />

      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3 text-sm" data-envoi>
        <label className="flex items-center gap-2">Lead
          <ListeCherchable disabled={verrou} className="w-full max-w-[18rem]" defaultValue={d.leadId ?? ""} onChange={(v) => action(() => rattacherLead(d.id, v || null))} vide="— choisir —" options={d.leads.map((l) => ({ valeur: l.id, libelle: l.titre }))} />
        </label>
        {d.leadId && <a href={`/leads/${d.leadId}`} className="text-xs text-primary hover:underline">ouvrir le lead</a>}
        {d.client && <a href={`/clients/${d.client.id}?onglet=devis`} className="text-xs text-primary hover:underline" data-client-estimation>client : {d.client.nom}</a>}
        <a href={`/fournisseurs/demande-prix?estimation=${d.id}`} className="text-xs text-primary hover:underline" title="Courriel à un fournisseur avec les matériaux et quantités de cette estimation">demander des prix aux fournisseurs</a>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {!d.quote && !verrou && aDesGammes && (
            <span className="flex flex-wrap items-center gap-2 rounded-md border px-2 py-1 text-xs" data-gammes-a-envoyer title="Cochez la ou les gammes à proposer au client : avec plusieurs gammes, il en choisit une à la signature.">
              <span className="text-muted-foreground">Envoyer :</span>
              {d.options.filter((o) => o.groupeGamme).map((o) => (
                <label key={o.id} className="flex cursor-pointer items-center gap-1">
                  <input type="checkbox" checked={aEnvoyer.has(o.numero)} onChange={(e) => setAEnvoyer((s) => { const n = new Set(s); if (e.target.checked) n.add(o.numero); else n.delete(o.numero); return n; })} />
                  <PastilleGamme gamme={o.gamme} />
                </label>
              ))}
            </span>
          )}
          {(!d.quote || regenerable) && !verrou && (
            <span className="flex flex-wrap items-center gap-3 rounded-md border px-2 py-1" data-choix-avant-generation>
              <ModalitesPaiement id="paiement-estimation" valeur={versements} onChange={setVersements} />
              <ChoixGarantieDetaillee valeur={garantie} onChange={setGarantie} />
              <label className="flex items-center gap-1 text-sm" title="« Prix garanti jusqu'au … » imprimé dans la soumission (vide = validité habituelle)">
                <span className="text-muted-foreground">Valide jusqu&apos;au</span>
                <input type="date" className="h-8 rounded-md border bg-background px-1 text-sm" value={dateValidite} onChange={(e) => setDateValidite(e.target.value)} />
              </label>
              {d.options.length > 1 && (
                <label className="flex items-center gap-1 text-sm">
                  <span className="text-muted-foreground">Option à mettre de l&apos;avant</span>
                  <select className="h-8 rounded-md border bg-background px-2 text-sm" value={recommandee ?? ""}
                    title="Imprimée « Notre recommandation » dans la soumission (options au choix, sans forfait)."
                    onChange={(e) => setRecommandee(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">aucune</option>
                    {d.options.filter((o) => !o.groupeGamme || aEnvoyer.has(o.numero)).map((o) => <option key={o.id} value={o.numero}>{o.numero}. {o.titre.slice(0, 40)}</option>)}
                  </select>
                </label>
              )}
              {!d.quote && proposables.length > 0 && (
                <label className="flex items-center gap-1 text-sm" data-choix-projet>
                  <span className="text-muted-foreground">À la signature</span>
                  <select className="h-8 max-w-[18rem] rounded-md border bg-background px-2 text-sm" value={projetChoisi}
                    title="Ajout au projet : à la signature, la soumission s'ajoute au plan de ce projet (remerciement simple au client, sans nouveau dépôt). Nouveau projet : comportement habituel."
                    onChange={(e) => setProjetChoisi(e.target.value)}>
                    <option value="">Nouveau projet</option>
                    {proposables.map((p) => <option key={p.id} value={p.id}>Ajout au projet « {p.nom.slice(0, 40)} »{p.statut === "EN_PAUSE" ? " (en pause)" : ""}</option>)}
                  </select>
                  {!projetChoisi && (
                    <span className="text-xs text-warning" data-avis-projet-actif>
                      Ce client a déjà {proposables.length > 1 ? "des projets actifs" : "un projet actif"} : {proposables.map((p) => `« ${p.nom} »`).join(", ")}
                    </span>
                  )}
                </label>
              )}
            </span>
          )}
          {d.quote && regenerable && !verrou && (
            <Button
              variant="outline"
              disabled={!envoyable || enCours}
              title={!envoyable ? "Réglez d'abord les points en rouge" : "Refait le PDF et le DOCX depuis l'estimation : même numéro, même lien de signature. Rien n'est envoyé."}
              onClick={() => startTransition(async () => {
                if (!(await enregistrerMaintenant())) return;
                const r = await regenererSoumissionDevis(d.quote!.id, { versements, garantie, recommandee, dateValidite: dateValidite || null });
                if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
                for (const a of r.avertissements ?? []) toast.warning(a);
                toast.success(`Soumission ${r.numero} régénérée : relisez le PDF avant de l'envoyer.`);
                router.refresh();
              })}
            >
              <RefreshCw className="mr-1 h-4 w-4" /> {enCours ? "Génération…" : "Regénérer"}
            </Button>
          )}
          {d.quote ? (
            <a
              href={`/devis/${d.quote.id}`}
              className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
              onClick={async (e) => {
                // Une mesure encore dans la file (500 ms) part avant d'ouvrir la soumission.
                if (!minuterie.current) return;
                e.preventDefault();
                const href = e.currentTarget.href;
                await enregistrerMaintenant();
                window.location.href = href;
              }}
            >Soumission {d.quote.numero} →</a>
          ) : (
            <Button
              disabled={verrou || !envoyable || (!d.leadId && !d.client) || enCours}
              title={!d.leadId && !d.client ? "Choisissez le lead" : aDesGammes && aEnvoyer.size === 0 ? "Cochez au moins une gamme à envoyer" : !envoyable ? "Réglez d'abord les points en rouge" : "Crée la soumission client en brouillon (même PDF et signature en ligne). L'estimation reste modifiable jusqu'à l'envoi."}
              onClick={() => startTransition(async () => {
                if (!(await enregistrerMaintenant())) return;
                const r = await genererSoumissionClient(d.id, aDesGammes ? [...aEnvoyer] : undefined, { versements, garantie, recommandee, dateValidite: dateValidite || null, ...(projetChoisi ? { projetId: projetChoisi } : proposables.length ? { nouveauProjet: true } : {}) });
                if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
                for (const a of r.avertissements ?? []) toast.warning(a);
                toast.success(`Soumission ${r.numero} créée (brouillon) : relisez-la avant de l'envoyer.${r.ajoutAuProjet ? ` Elle s'ajoutera au projet « ${r.ajoutAuProjet.nom} » à la signature.` : ""}`);
                // L4-10 : on arrive sur la fiche de la soumission, panneau « Prêt à envoyer ».
                if (r.quoteId) router.push(`/devis/${r.quoteId}?envoi=1`);
                else router.refresh();
              })}
            >
              {enCours ? "Génération…" : "Générer la soumission client"}
            </Button>
          )}
          {verrou && (
            <Button variant="outline" onClick={() => startTransition(async () => {
              const r = await nouvelleVersion(d.id);
              if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
              router.push(`/estimations/${r.id}`);
            })}>Nouvelle version</Button>
          )}
        </span>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_16rem]">
        {/* 1. Options et lignes */}
        <div className="space-y-3">
          {!verrou && <ProposerIa id={d.id} demandeLead={d.demandeLead} apres={async () => { router.refresh(); await recalculer(); }} />}
          <SansRecette id={d.id} liste={d.sansRecette} verrou={verrou} apres={() => router.refresh()} />
          <PrixWeb id={d.id} resultat={resultat} verrou={verrou} apres={async () => { router.refresh(); await recalculer(); }} />
          {d.typeSoumission === "EXTERIEUR" && <AideVrac options={d.options} assemblages={d.assemblages} verrou={verrou} onReporter={changerMesure} />}
          {(d.questionsClient.length > 0 || d.hypotheses.length > 0) && (
            <section className="space-y-2 rounded-lg border bg-card p-3 text-sm">
              {d.questionsClient.length > 0 && (<div><p className="font-medium">Questions à poser au client</p><ul className="ml-4 list-disc text-muted-foreground">{d.questionsClient.map((q) => <li key={q}>{q}</li>)}</ul></div>)}
              {d.hypotheses.length > 0 && (<div><p className="font-medium">Hypothèses</p><ul className="ml-4 list-disc text-muted-foreground">{d.hypotheses.map((q) => <li key={q}>{q}</li>)}</ul></div>)}
            </section>
          )}
          {d.releves.some((r) => r.demolition || r.proposees?.length || typeof r.confiance === "number") && (
            <section className="space-y-1 rounded-lg border border-[#9a5b13]/40 bg-[#fdf3e7] p-3 text-sm text-[#5c3608] dark:bg-amber-950/30 dark:text-amber-100" data-quantites-proposees>
              <p className="font-medium">Quantités proposées par les relevés de pièces</p>
              <ul className="space-y-0.5">
                {d.releves.filter((r) => r.demolition).map((r) => (
                  <li key={r.id} data-demolition-armoires={r.id}>
                    « {r.nom} » — armoires existantes à démolir : <span className="font-semibold tabular-nums">{String(r.demolition!.valeur).replace(".", ",")} pi lin.</span>
                    {r.demolition!.estimee ? " (estimé, à mesurer sur place)" : ""}
                    {r.demolition!.detail ? <span className="text-xs opacity-80"> — {r.demolition!.detail}</span> : null}
                  </li>
                ))}
                {d.releves.filter((r) => typeof r.confiance === "number").map((r) => (
                  <li key={`c-${r.id}`} data-confiance-releve={r.id}>
                    « {r.nom} » — confiance du relevé : <span className="font-semibold tabular-nums">{r.confiance} %</span>
                    {r.confiance! < 70 ? " (des mesures manquent ou ne concordent pas : à vérifier sur place)" : ""}
                  </li>
                ))}
                {d.releves.flatMap((r) => (r.proposees ?? []).map((x, i) => (
                  <li key={`p-${r.id}-${i}`} data-ligne-proposee={r.id}>
                    « {r.nom} » — {x.libelle} : <span className="font-semibold tabular-nums">{String(x.quantite).replace(".", ",")} {x.unite}</span>
                    {/fileur/i.test(x.libelle) ? <span className="font-medium"> (à commander chez le fabricant avec les armoires)</span> : null}
                    <span className="text-xs opacity-80"> — {x.raison}</span>
                  </li>
                )))}
              </ul>
              {!verrou && d.releves.filter((r) => r.proposees?.some((x) => !/fileur/i.test(x.libelle))).map((r) => (
                <div key={`a-${r.id}`} className="flex flex-wrap items-center gap-2 pt-1" data-ajouter-proposees={r.id}>
                  <span>Ajouter les lignes de « {r.nom} » à :</span>
                  {d.options.map((o) => (
                    <Button key={o.id} type="button" variant="outline" size="sm" onClick={() => action(async () => {
                      const res = await ajouterDepuisVerifications(o.id, r.id);
                      if (res.ok) {
                        if (res.sansRecette?.length) toast.warning(`À reprendre à la main : ${res.sansRecette.join(", ")}`);
                        window.location.reload();
                      }
                      return res;
                    })}>Option {o.numero}</Button>
                  ))}
                </div>
              ))}
              <p className="text-xs opacity-80">Proposé seulement : rien n&apos;est ajouté à la soumission sans votre clic. Reprenez ces quantités dans une ligne si le travail en fait partie. La confiance du relevé reste interne.</p>
            </section>
          )}
          {d.options.map((o) => (
            <section key={o.id} className="space-y-3 rounded-lg border bg-card p-3" data-option={o.numero}>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold">{o.numero}.</span>
                <Input defaultValue={o.titre} disabled={verrou} className="h-9" onBlur={(e) => e.target.value !== o.titre && action(() => majOption(o.id, { titre: e.target.value }))} />
                <PastilleGamme gamme={o.gamme} />
                {!o.groupeGamme && (
                  <label className="flex items-center gap-1 whitespace-nowrap text-xs" title="Inclure dans le forfait (rabais calculé)">
                    <input type="checkbox" disabled={verrou} defaultChecked={o.inclusDansForfait} onChange={(e) => action(() => majOption(o.id, { inclusDansForfait: e.target.checked }))} /> forfait
                  </label>
                )}
                {!verrou && !o.groupeGamme && o.lignes.length > 0 && (
                  <Button size="sm" variant="outline" className="h-8 whitespace-nowrap px-2 text-xs" title="Créer les gammes Économique, Standard et Haut de gamme de cette option" onClick={() => setGammesPour(gammesPour === o.id ? null : o.id)}><Layers className="mr-1 h-3.5 w-3.5" />3 gammes</Button>
                )}
                {!verrou && o.groupeGamme && (
                  <Button size="sm" variant="ghost" className="h-8 whitespace-nowrap px-2 text-xs text-muted-foreground" title="Garder seulement cette gamme et supprimer les deux autres" onClick={async () => (await demanderConfirmation(`Garder seulement « ${o.titre} » et supprimer les 2 autres gammes?`)) && action(() => retirerGammes(o.id))}>Garder celle-ci seulement</Button>
                )}
                {!verrou && d.options.length > 1 && !o.groupeGamme && (
                  <Button size="icon" variant="ghost" className="h-8 w-8" title="Retirer l'option" onClick={async () => (await demanderConfirmation(`Retirer l'option ${o.numero}?`)) && action(() => supprimerOption(o.id))}><Trash2 className="h-4 w-4" /></Button>
                )}
              </div>
              {gammesPour === o.id && !o.groupeGamme && <PanneauGammes option={o} d={d} action={action} fermer={() => setGammesPour(null)} />}
              {o.lignes.map((l, i) => {
                const a = assemblage(l.assemblyCode);
                return (
                  <div key={l.id} className="rounded-md border p-2" data-ligne={l.assemblyCode}>
                    {l.ia && (
                      <div className="mb-2 flex flex-wrap items-center gap-2 rounded bg-violet-50 p-1.5 text-xs text-violet-900 dark:bg-violet-950/40 dark:text-violet-100">
                        <span>Proposé par l&apos;IA, à vérifier{l.justification ? ` (${l.justification})` : ""}</span>
                        {!verrou && <Button size="sm" variant="outline" className="ml-auto h-6 px-2 text-xs" onClick={() => action(() => confirmerLigne(l.id))}>Confirmer</Button>}
                      </div>
                    )}
                    <div className="mb-2 flex items-center gap-2">
                      <span className="text-sm font-medium">{a?.nom ?? l.assemblyCode}</span>
                      <span className="text-xs text-muted-foreground">par {a?.unite}</span>
                      {d.reperes?.[l.assemblyCode] && (() => {
                        const r = d.reperes[l.assemblyCode];
                        return (
                          <span className="rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground" data-repere-historique
                            title={`D'après ${r.documents} de vos soumissions (dollars d'aujourd'hui), médiane ${n2(r.mediane)} $${r.ancien ? " — repère ancien" : ""}. Repère seulement : le prix calculé ne change pas.`}>
                            vos soumissions : {n2(r.p25)}–{n2(r.p75)} $/{a?.unite}
                          </span>
                        );
                      })()}
                      {!verrou && <Button size="icon" variant="ghost" className="ml-auto h-7 w-7" title="Retirer" onClick={() => action(() => supprimerLigne(l.id))}><Trash2 className="h-3.5 w-3.5" /></Button>}
                    </div>
                    {(l.releve || (!verrou && d.releves.length > 0 && PARAMETRES_DU_RELEVE[l.assemblyCode])) && (
                      <div className="mb-2 flex flex-wrap items-center gap-2 rounded bg-sky-50 p-1.5 text-xs text-sky-900 dark:bg-sky-950/40 dark:text-sky-100">
                        {l.releve ? (
                          <span>Mesures du relevé « {l.releve.nom} »{l.releve.estimees.length ? ` — ${l.releve.estimees.map((k) => a?.parametres.find((p) => p.cle === k)?.libelle ?? k).join(", ")} estimé(e), à mesurer sur place` : ""}</span>
                        ) : <span>Mesurer depuis un relevé de pièces :</span>}
                        {!verrou && d.releves.length > 0 && PARAMETRES_DU_RELEVE[l.assemblyCode] && (
                          <select className="ml-auto h-7 rounded border border-input bg-background px-1 text-xs" value="" onChange={(e) => {
                            const ficheId = e.target.value;
                            if (!ficheId) return;
                            action(async () => {
                              const r = await remplirDepuisReleve(l.id, ficheId);
                              if (r.ok) { if (r.manquants?.length) toast.warning(`Pas dans le relevé : ${r.manquants.join(", ")}`); window.location.reload(); }
                              return r;
                            });
                          }}>
                            <option value="">{l.releve ? "Remesurer depuis…" : "choisir le relevé…"}</option>
                            {d.releves.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
                          </select>
                        )}
                      </div>
                    )}
                    {(() => {
                      const mesurables = (a?.parametres ?? []).filter(estMesurable);
                      if (!mesurables.length || (verrou && !l.mesureImage)) return null;
                      return (
                        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                          {l.mesureImage && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">{l.mesureImage === "CARTE" ? "Mesuré sur la carte satellite — à confirmer sur place" : "Mesuré sur un plan"}</span>}
                          {!verrou && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setMesure({ ligneId: l.id, code: l.assemblyCode })}><IconeCarte className="mr-1 h-3.5 w-3.5" />Mesurer sur la carte / un plan</Button>}
                        </div>
                      );
                    })()}
                    <div className="grid grid-cols-2 gap-2">
                      {(a?.parametres ?? []).map((p) => (
                        <ChampParametre key={p.cle} p={p} valeur={lignes[l.id]?.[p.cle]} materiaux={d.materiaux} disabled={verrou} onChange={(v) => changerMesure(l.id, p.cle, v)} />
                      ))}
                    </div>
                    <DetailLigne ligneId={l.id} ajustements={l.ajustements} verrou={verrou} action={action}
                      materiauxOption={resultat?.options.find((r) => r.numero === o.numero)?.materiaux ?? []}
                      detail={resultat?.options.find((r) => r.numero === o.numero)?.detailLignes?.find((x) => x.ligne === i + 1)} />
                  </div>
                );
              })}
              {!verrou && (
                <ListeCherchable className="w-full" value="" onChange={(v) => { if (v) action(() => ajouterLigne(o.id, v)); }} vide="+ Ajouter un travail…" options={d.assemblages.map((a) => ({ valeur: a.code, libelle: a.nom }))} />
              )}
              <EtapesOption key={`${o.id}:${(o.etapesClientPerso ?? []).join("|")}`} optionId={o.id} perso={o.etapesClientPerso} auto={resultat?.options.find((r) => r.numero === o.numero)?.etapesClient ?? []} verrou={verrou} action={action} />
            </section>
          ))}
          {!verrou && <Button variant="outline" onClick={() => action(() => ajouterOption(d.id))}><Plus className="h-4 w-4" /> Ajouter une option</Button>}
        </div>

        {/* 2. Résultat en direct */}
        <div className="space-y-3">
          {(() => {
            // Gammes dans le désordre : l'Économique devrait coûter moins que la Standard, qui coûte moins que le Haut de gamme.
            if (!resultat) return null;
            const rang: Record<string, number> = { ECONOMIQUE: 0, STANDARD: 1, HAUT_DE_GAMME: 2 };
            const groupes = new Map<string, ResultatOption[]>();
            for (const o of resultat.options) if (o.groupeGamme && o.gamme && o.gamme in rang) groupes.set(o.groupeGamme, [...(groupes.get(o.groupeGamme) ?? []), o]);
            const alertes = [...groupes.values()].flatMap((g) => {
              const tri = [...g].sort((a, b) => rang[a.gamme!] - rang[b.gamme!]);
              const nomDe = (o: ResultatOption) => NOM_GAMME[o.gamme as keyof typeof NOM_GAMME];
              return tri.slice(1).flatMap((o, k) => (o.prix.avantTaxes <= tri[k].prix.avantTaxes ? [`${nomDe(tri[k])} (${formatCAD(tri[k].prix.avantTaxes)}) coûte autant ou plus que ${nomDe(o)} (${formatCAD(o.prix.avantTaxes)})`] : []));
            });
            if (!alertes.length) return null;
            return <div className="rounded-md bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100" data-gammes-desordre><p className="flex gap-1 font-medium"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />Gammes dans le désordre : vérifiez les matériaux choisis.</p><ul className="ml-5 list-disc">{alertes.map((a) => <li key={a}>{a}</li>)}</ul></div>;
          })()}
          {!resultat ? <p className="text-sm text-muted-foreground">Calcul…</p> : resultat.options.map((o) => { const opt = d.options.find((x) => x.numero === o.numero); return <Resultat key={o.numero} o={o} optionId={opt?.id} ajustements={opt?.ajustements ?? []} verrou={verrou} action={action} reels={d.tauxReels} lignesOption={opt?.lignes} />; })}
          {resultat?.forfait && (
            <section className="rounded-lg border-2 border-primary/40 bg-card p-4">
              <p className="font-semibold">Forfait (options {resultat.forfait.options.join(", ")})</p>
              <p className="text-sm">Séparées : {formatCAD(resultat.forfait.prixSepares)} · ensemble : <strong>{formatCAD(resultat.forfait.prixForfait)}</strong> · économie calculée {formatCAD(resultat.forfait.economie)} · {n2(resultat.forfait.jours)} jours</p>
              <p className="text-xs text-muted-foreground">TPS {formatCAD(resultat.forfait.tps)} · TVQ {formatCAD(resultat.forfait.tvq)} · total {formatCAD(resultat.forfait.total)}</p>
            </section>
          )}
        </div>

        {/* 3. Facteurs globaux */}
        <aside className="space-y-3 rounded-lg border bg-card p-3 text-sm">
          <p className="font-semibold">Conditions du chantier</p>
          {d.facteursCatalogue.map((f) => (
            <label key={f.code} className="flex flex-col gap-1 text-xs text-muted-foreground">{f.nom}
              <select disabled={verrou} className={champ} value={facteurs[f.code] ?? f.choix[0]?.valeur} onChange={(e) => { const nf = { ...facteurs, [f.code]: e.target.value }; setFacteurs(nf); changerGlobal({ facteurs: nf }); }}>
                {f.choix.map((c) => <option key={c.valeur} value={c.valeur}>{c.valeur}{c.multiplicateur !== 1 ? ` (× ${c.multiplicateur})` : ""}</option>)}
              </select>
            </label>
          ))}
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Contingence (%)
            <Input disabled={verrou} className="h-9" inputMode="decimal" placeholder={String(d.politique?.contingenceDefautPct ?? 5)} defaultValue={d.contingencePct ?? ""} onChange={(e) => changerGlobal({ contingencePct: e.target.value === "" ? null : Number(e.target.value.replace(",", ".")) })} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Distance de la cour (km)
            <Input disabled={verrou} className="h-9" inputMode="decimal" defaultValue={d.distanceKm ?? ""} onChange={(e) => changerGlobal({ distanceKm: e.target.value === "" ? null : Number(e.target.value.replace(",", ".")) })} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">Trajet aller (minutes)
            <Input disabled={verrou} className="h-9" inputMode="numeric" defaultValue={d.tempsTrajetMin ?? ""} onChange={(e) => changerGlobal({ tempsTrajetMin: e.target.value === "" ? null : Math.round(Number(e.target.value)) })} />
          </label>
          {d.politique && (
            <p className="text-xs text-muted-foreground">
              Politique : {formatCAD(d.politique.tauxHoraire)}/h, markup {d.politique.markup}, trajet compté au-delà de {d.politique.rayonInclusKm} km.
            </p>
          )}
        </aside>
      </div>

      {/* Résumé toujours visible : coût, prix, marge, confiance. */}
      {resultat && total !== null && (
        <div aria-hidden className="h-14" />
      )}
      {monte && resultat && total !== null && createPortal(
        <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-0 right-0 z-30 flex flex-wrap items-center gap-x-5 gap-y-1 border-t bg-background/95 px-3 py-2 text-sm shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur md:bottom-0 md:left-64 md:px-6" data-resume>
          {coutTotal !== null && <span><span className="text-xs text-muted-foreground">Coût </span><strong className="tabular-nums">{formatCAD(coutTotal)}</strong></span>}
          <span><span className="text-xs text-muted-foreground">Prix avant taxes </span><strong className="text-base tabular-nums">{texteTotal}</strong>{enFourchette ? <span className="text-xs text-muted-foreground"> selon la gamme</span> : null}</span>
          {margePct !== null && <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", margeBloquee ? "bg-destructive text-destructive-foreground" : "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100")}>marge {aDesGammes ? "la plus basse " : ""}{n2(Math.round(margePct * 10) / 10)} %{margeBloquee ? " — sous le minimum" : ""}</span>}
          {confianceMin !== null && <span className={cn("text-xs", confianceMin < 70 ? "font-semibold text-destructive" : "text-muted-foreground")}>confiance {confianceMin} %</span>}
          <span className="ml-auto flex items-center gap-2 text-xs">
            {calcul && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {envoyable ? <span className="font-medium text-emerald-700">prête à envoyer</span> : <span className="font-medium text-destructive">{nbBloquants} point{nbBloquants > 1 ? "s" : ""} à régler</span>}
          </span>
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * « Travaux inclus » imprimés pour cette option : automatiques (étapes des recettes fusionnées, sans doublon) ou écrites
 * à la main (ajouter, retirer, réordonner). Enregistrer = liste perso ; « Revenir à l'automatique » = efface la liste.
 */
function EtapesOption({ optionId, perso, auto, verrou, action }: { optionId: string; perso: string[] | null; auto: string[]; verrou: boolean; action: (f: () => Promise<{ ok: boolean; error?: string }>) => void }) {
  const [liste, setListe] = useState<string[] | null>(perso);
  const [ouvert, setOuvert] = useState(false);
  const affichees = liste ?? auto;
  const modifie = JSON.stringify(liste) !== JSON.stringify(perso);
  const maj = (i: number, v: string) => setListe((l) => (l ?? auto).map((x, k) => (k === i ? v : x)));
  const deplacer = (i: number, d: -1 | 1) => setListe((l) => { const n = [...(l ?? auto)]; const j = i + d; if (j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j], n[i]]; return n; });
  return (
    <div className="rounded-md border border-dashed p-2 text-sm" data-etapes-client>
      <button type="button" className="flex w-full items-center justify-between text-left text-xs font-medium" onClick={() => setOuvert((v) => !v)}>
        <span>Travaux inclus (imprimés) · {perso ? "écrits à la main" : "automatiques"} · {affichees.length} étape(s)</span>
        <span className="text-primary">{ouvert ? "fermer" : verrou ? "voir" : "modifier"}</span>
      </button>
      {ouvert && (
        <div className="mt-2 space-y-1">
          {affichees.length === 0 && <p className="text-xs text-muted-foreground">Aucune étape (ajoutez un travail ou écrivez-les).</p>}
          {affichees.map((e, i) => (
            <div key={i} className="flex items-center gap-1">
              <span className="w-5 text-right text-xs text-muted-foreground">{i + 1}.</span>
              <Input className="h-8 text-sm" disabled={verrou} value={e} onChange={(ev) => maj(i, ev.target.value)} />
              {!verrou && (
                <>
                  <Button size="icon" variant="ghost" className="h-7 w-7" title="Monter" disabled={i === 0} onClick={() => deplacer(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7" title="Descendre" disabled={i === affichees.length - 1} onClick={() => deplacer(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7" title="Retirer" onClick={() => setListe((l) => (l ?? auto).filter((_, k) => k !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
                </>
              )}
            </div>
          ))}
          {!verrou && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setListe((l) => [...(l ?? auto), ""])}><Plus className="mr-1 h-3.5 w-3.5" />Ajouter une étape</Button>
              <Button size="sm" className="h-7 text-xs" disabled={!modifie} onClick={() => action(() => majOption(optionId, { etapesClientPerso: (liste ?? []).map((x) => x.trim()).filter(Boolean) }))}>Enregistrer les étapes</Button>
              {(perso || liste) && <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => { setListe(null); action(() => majOption(optionId, { etapesClientPerso: null })); }}>Revenir à l&apos;automatique</Button>}
              <span className="text-xs text-muted-foreground">Refaites ensuite la soumission (Regénérer) pour mettre le PDF à jour.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
