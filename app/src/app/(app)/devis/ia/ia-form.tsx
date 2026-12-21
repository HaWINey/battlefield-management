"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Sparkles,
  Loader2,
  FileText,
  FileDown,
  Send,
  Copy,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
} from "lucide-react";
import { cn, formatCAD } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { sendQuoteToClient } from "@/lib/actions/send-quote";
import type { SoumissionDraft } from "@/lib/soumission-ai";
import { choixDuBrouillon, economieForfait, erreurForfait, taxesSur, totauxDevis, type ForfaitSoumission } from "@/lib/soumission-choix";
import {
  LOCATION,
  MATERIAUX_CONNUS,
  calculerCout,
  TAUX_HORAIRE,
  MARKUP,
  explicationFraisFixes,
  fraisFixesPour,
  tauxFraisFixes,
  type EstimationDetail,
} from "@/lib/soumission-pricing";
import {
  GABARITS,
  LIBELLE_TYPE_SOUMISSION,
  TYPES_SOUMISSION,
  lignesDepuisTexte,
  verifierListeClient,
  type TypeSoumissionValeur,
} from "@/lib/soumission-types";
import {
  DEBUT_PROBABLE_VIDE,
  avertissementConcordance,
  MAX_CARACTERES_DEBUT,
  dureesOptions,
  erreurDebutProbable,
  libelleDuree,
  proposerEcheancier,
} from "@/lib/soumission-echeancier";
import {
  analyserSoumission,
  estimerSoumissionAction,
  modifierSoumissionAction,
  genererSoumission,
  regenererSoumission,
  creerProjetGantt,
  type GenerationResult,
} from "./actions";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { ChoixGarantie, ModalitesPaiement } from "@/components/soumission/modalites-paiement";
import { versementsDe } from "@/lib/soumission-versements";
import { confirmer } from "@/components/ui/confirmation";

const r2 = (v: number) => Math.round(v * 100) / 100;

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/**
 * Éditeur de coûts d'une option estimée : jours, heures, employés, équipements
 * et matériaux modifiables — le prix (coût × markup (1,30)) se recalcule en direct.
 */
function EstimationEditor({
  detail,
  markup,
  type,
  onChange,
  operatrice = true,
}: {
  detail: EstimationDetail;
  markup: number;
  /** Organisation opératrice (Exemple) : grille de Exemple (location, matériaux, frais fixes par poste) ; sinon rien de Exemple. */
  operatrice?: boolean;
  /** Type de soumission choisi : explique le taux de frais fixes appliqué. */
  type: TypeSoumissionValeur;
  onChange: (updater: (d: EstimationDetail) => EstimationDetail) => void;
}) {
  const c = calculerCout(detail, markup);
  const numCls = "h-8 w-20 rounded-md border border-input bg-background px-2 text-right text-sm tabular-nums";
  const n = (v: string, def = 0) => { const x = Number(v); return isFinite(x) && x >= 0 ? x : def; };

  return (
    <div className="mt-2 space-y-3 rounded-md border border-warning/30 bg-warning/5 p-3 text-sm">
      {/* Main-d'œuvre */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-24 shrink-0 font-medium">Main-d&apos;œuvre</span>
        <input type="number" min={1} step={1} className={numCls} value={detail.mainOeuvre.employes}
          onChange={(e) => onChange((d) => ({ ...d, mainOeuvre: { ...d.mainOeuvre, employes: Math.max(1, Math.round(n(e.target.value, 1))) } }))} />
        <span className="text-muted-foreground">employés ×</span>
        <input type="number" min={0.25} step={0.25} className={numCls} value={detail.mainOeuvre.jours}
          onChange={(e) => onChange((d) => ({ ...d, mainOeuvre: { ...d.mainOeuvre, jours: n(e.target.value, 0.25) } }))} />
        <span className="text-muted-foreground">jours ×</span>
        <input type="number" min={1} step={0.5} className={numCls} value={detail.mainOeuvre.heuresParJour}
          onChange={(e) => onChange((d) => ({ ...d, mainOeuvre: { ...d.mainOeuvre, heuresParJour: n(e.target.value, 8) } }))} />
        <span className="text-muted-foreground">h × {detail.tauxHoraire ?? TAUX_HORAIRE} $ =</span>
        <span className="font-medium tabular-nums">{formatCAD(c.coutMo)}</span>
        <span className="text-xs text-muted-foreground">(+ repas {formatCAD(c.repas)})</span>
      </div>

      {/* Équipement — tarifs de location de Exemple : opératrice seulement (autre organisation : lignes de matériau). */}
      {(operatrice || detail.equipement.length > 0) && <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-medium">Équipement (location) — {formatCAD(c.coutEquipement)}</span>
          {operatrice && <button type="button" className="text-xs text-primary hover:underline"
            onClick={() => onChange((d) => ({ ...d, equipement: [...d.equipement, { nom: "Pelle 1.7T", jours: 1 }] }))}>
            + Ajouter
          </button>}
        </div>
        {detail.equipement.map((e, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select className="h-8 rounded-md border border-input bg-background px-2 text-sm" value={e.nom}
              onChange={(ev) => onChange((d) => ({ ...d, equipement: d.equipement.map((x, j) => j === i ? { ...x, nom: ev.target.value } : x) }))}>
              {Object.keys(LOCATION).map((nom) => <option key={nom} value={nom}>{nom}</option>)}
              {!(e.nom in LOCATION) && <option value={e.nom}>{e.nom}</option>}
            </select>
            <input type="number" min={0.5} step={0.5} className={numCls} value={e.jours}
              onChange={(ev) => onChange((d) => ({ ...d, equipement: d.equipement.map((x, j) => j === i ? { ...x, jours: n(ev.target.value, 0.5) } : x) }))} />
            <span className="text-muted-foreground">jours</span>
            <button type="button" className="text-xs text-destructive hover:underline"
              onClick={() => onChange((d) => ({ ...d, equipement: d.equipement.filter((_, j) => j !== i) }))}>
              retirer
            </button>
          </div>
        ))}
      </div>}

      {/* Matériaux */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-medium">Matériaux — {formatCAD(c.coutMateriaux)}</span>
          <button type="button" className="text-xs text-primary hover:underline"
            onClick={() => onChange((d) => ({ ...d, materiaux: [...d.materiaux, { ...MATERIAUX_CONNUS[0], quantite: 1 }] }))}>
            + Ajouter
          </button>
        </div>
        {detail.materiaux.map((m, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input list="materiaux-connus" className="h-8 min-w-40 flex-1 rounded-md border border-input bg-background px-2 text-sm" value={m.nom}
              onChange={(ev) => {
                const connu = MATERIAUX_CONNUS.find((x) => x.nom === ev.target.value);
                onChange((d) => ({ ...d, materiaux: d.materiaux.map((x, j) => j === i
                  ? { ...x, nom: ev.target.value, ...(connu ? { unite: connu.unite, prixUnitaire: connu.prixUnitaire } : {}) }
                  : x) }));
              }} />
            <input type="number" min={0} step={0.5} className={numCls} value={m.quantite}
              onChange={(ev) => onChange((d) => ({ ...d, materiaux: d.materiaux.map((x, j) => j === i ? { ...x, quantite: n(ev.target.value) } : x) }))} />
            <span className="w-16 text-xs text-muted-foreground">{m.unite} ×</span>
            <input type="number" min={0} step={0.01} className={numCls} value={m.prixUnitaire}
              onChange={(ev) => onChange((d) => ({ ...d, materiaux: d.materiaux.map((x, j) => j === i ? { ...x, prixUnitaire: n(ev.target.value) } : x) }))} />
            <span className="text-muted-foreground">$ = {formatCAD(r2(m.quantite * m.prixUnitaire))}</span>
            <button type="button" className="text-xs text-destructive hover:underline"
              onClick={() => onChange((d) => ({ ...d, materiaux: d.materiaux.filter((_, j) => j !== i) }))}>
              retirer
            </button>
          </div>
        ))}
        <datalist id="materiaux-connus">
          {operatrice && MATERIAUX_CONNUS.map((m) => <option key={m.nom} value={m.nom} />)}
        </datalist>
      </div>

      {/* Frais fixes amortis par jour de chantier — taux écrit dans l'option (par type), sinon repli 702 */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-24 shrink-0 font-medium">Frais fixes</span>
          <input
            type="number"
            min={0}
            step={1}
            className={numCls}
            value={tauxFraisFixes(detail)}
            aria-label="Frais fixes par jour"
            onChange={(e) => onChange((d) => ({ ...d, fraisFixesParJour: n(e.target.value, operatrice ? fraisFixesPour(type).total : 0) }))}
          />
          <span className="text-muted-foreground">
            $/jour × {detail.mainOeuvre.jours} j = <span className="font-medium text-foreground">{formatCAD(c.coutFraisFixes)}</span>
          </span>
        </div>
        {(() => {
          const ex = operatrice
            ? explicationFraisFixes(detail, type)
            : { origine: "politique", texte: "Frais fixes par jour de la politique de prix de l'entreprise (modifiables ici)." };
          return (
            <p className="pl-[6.5rem] text-xs text-muted-foreground" data-frais-fixes={ex.origine}>
              {ex.texte}
            </p>
          );
        })()}
      </div>

      <div className="flex items-center justify-between border-t border-warning/30 pt-2">
        <span className="text-muted-foreground">Coût total {formatCAD(c.coutTotal)} × {markup}</span>
        <span className="font-semibold tabular-nums">Prix HT {formatCAD(c.prixHT)}</span>
      </div>
    </div>
  );
}

/**
 * Forfait : un prix avant taxes pour plusieurs options faites ensemble. Le client choisira,
 * à la signature, le forfait OU une option seule (choix exclusifs, lib/soumission-choix.ts).
 */
function EditeurForfait({ draft, onChange }: { draft: SoumissionDraft; onChange: (f: ForfaitSoumission | null) => void }) {
  const f = draft.forfait ?? null;
  const somme = Math.round(draft.options.reduce((s, o) => s + o.ht, 0) * 100) / 100;
  const erreur = erreurForfait(draft);
  const eco = economieForfait(draft);
  const choix = choixDuBrouillon(draft);
  const maj = (p: Partial<ForfaitSoumission>) => f && onChange({ ...f, ...p });
  return (
    <div className="space-y-3 rounded-md border p-3" data-forfait>
      <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={!!f}
          onChange={(e) =>
            onChange(
              e.target.checked
                ? { titre: draft.options.length === 2 ? "Les deux projets" : `Les ${draft.options.length} projets`, options: draft.options.map((o) => o.numero), ht: somme, texte: null }
                : null,
            )
          }
          className="h-4 w-4"
        />
        Offrir un forfait (prix réduit si plusieurs options sont faites ensemble)
      </label>
      {f && (
        <>
          <div className="flex flex-wrap gap-3 text-sm">
            {draft.options.map((o) => (
              <label key={o.numero} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={f.options.includes(o.numero)}
                  onChange={(e) => maj({ options: e.target.checked ? [...f.options, o.numero].sort((a, b) => a - b) : f.options.filter((n) => n !== o.numero) })}
                  className="h-4 w-4"
                />
                Option {o.numero}
              </label>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="forfait-titre">Titre du forfait (visible par le client)</Label>
              <Input id="forfait-titre" value={f.titre} maxLength={80} onChange={(e) => maj({ titre: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="forfait-ht">Prix du forfait avant taxes</Label>
              <Input id="forfait-ht" type="number" step="5" value={f.ht} onChange={(e) => maj({ ht: Number(e.target.value) || 0 })} className="text-right tabular-nums" />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="forfait-texte">Texte de la section forfait (facultatif)</Label>
            <Textarea
              id="forfait-texte"
              rows={3}
              maxLength={1200}
              value={f.texte ?? ""}
              onChange={(e) => maj({ texte: e.target.value || null })}
              placeholder="Vide = phrase standard : un seul chantier, une seule mobilisation… et l'économie, taxes incluses."
              className="text-sm"
            />
          </div>
          {erreur ? (
            <p className="text-sm font-medium text-destructive" data-erreur-forfait>{erreur}</p>
          ) : (
            <div className="rounded-md bg-muted/50 p-3 text-sm">
              <p className="mb-1 text-xs text-muted-foreground">Choix offerts au client (un seul à la signature) :</p>
              <ul className="space-y-0.5">
                {choix.map((c) => (
                  <li key={c.cle} className={cn("flex justify-between gap-3", c.forfait && "font-semibold")}>
                    <span>{c.libelle}</span>
                    <span className="tabular-nums">{formatCAD(c.montants.ttc)} TTC</span>
                  </li>
                ))}
              </ul>
              {eco !== null && <p className="mt-1 text-xs text-muted-foreground">Économie du forfait : {formatCAD(eco)} taxes incluses.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const STRUCTURE_LABEL: Record<SoumissionDraft["structure"], string> = {
  SIMPLE: "Option unique",
  A_LA_CARTE: "À la carte",
  EXCLUSIVES: "Options mutuellement exclusives",
  DEPENDANCES: "Options avec dépendances",
  RABAIS: "Forfait avec rabais",
  HORAIRE: "Taux horaire",
};

/** Devis existant à re-modifier avec l'IA (page /devis/[id]/modifier-ia). */
export interface ExistingQuoteForIa {
  quoteId: string;
  numero: string;
  leadId: string | null;
  hasProject: boolean;
  canSend: boolean; // un client ou un lead est rattaché
  draft: SoumissionDraft;
  details: EstimationDetail[];
  markup: number;
  typeSoumission: TypeSoumissionValeur;
}

/** Choix du gabarit du document (extérieur / rénovation intérieure). */
function ChoixType({
  id,
  value,
  onChange,
}: {
  id: string;
  value: TypeSoumissionValeur;
  onChange: (t: TypeSoumissionValeur) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Type de soumission</Label>
      <select
        id={id}
        className={selectCls}
        value={value}
        onChange={(e) => onChange(e.target.value as TypeSoumissionValeur)}
      >
        {TYPES_SOUMISSION.map((t) => (
          <option key={t} value={t}>{LIBELLE_TYPE_SOUMISSION[t]}</option>
        ))}
      </select>
    </div>
  );
}

/** Liste visible par le client (une ligne par élément) + vérification en direct. */
function ListeClient({
  id,
  label,
  aide,
  value,
  onChange,
}: {
  id: string;
  label: string;
  aide: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const v = verifierListeClient(label, lignesDepuisTexte(value));
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={4} className="text-sm" />
      <p className="text-xs text-muted-foreground">{aide}</p>
      {v.erreur && <p className="text-xs font-medium text-destructive">{v.erreur}</p>}
      {v.avertissements.map((a, i) => (
        <p key={i} className="flex items-start gap-1 text-xs text-warning">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {a}
        </p>
      ))}
    </div>
  );
}

export function SoumissionIaForm({
  leads,
  initialLeadId,
  initialInput,
  existing,
  initialCourriel,
  operatrice = true,
  textosActifs = true,
}: {
  /** Organisation opératrice (Exemple) : textes et grille d'origine. */
  operatrice?: boolean;
  /** Twilio configuré : l'envoi part aussi par texto. */
  textosActifs?: boolean;
  leads: { id: string; title: string }[];
  initialLeadId?: string;
  initialInput?: string;
  existing?: ExistingQuoteForIa;
  initialCourriel?: string;
}) {
  const [mode, setMode] = useState<"prix" | "estimation">("estimation");
  const [input, setInput] = useState(initialInput ?? "");
  const [directives, setDirectives] = useState("");
  const [leadId, setLeadId] = useState(initialLeadId ?? existing?.leadId ?? "");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<SoumissionDraft | null>(existing?.draft ?? null);
  const [details, setDetails] = useState<EstimationDetail[]>(existing?.details ?? []);
  const [markup, setMarkup] = useState(existing?.markup ?? MARKUP);
  const [ganttBusy, setGanttBusy] = useState(false);
  const [ganttProjectId, setGanttProjectId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [reponses, setReponses] = useState<string[]>([]);
  const [instructionIa, setInstructionIa] = useState("");
  const [modifBusy, setModifBusy] = useState(false);
  const [courriel, setCourriel] = useState(initialCourriel ?? "");
  const [result, setResult] = useState<GenerationResult | null>(null);
  const [sending, setSending] = useState(false);
  const [typeSoumission, setTypeSoumission] = useState<TypeSoumissionValeur>(existing?.typeSoumission ?? "EXTERIEUR");
  // Listes visibles par le client : tenues HORS du brouillon IA pour qu'une
  // modification par l'IA (qui reconstruit le brouillon) n'efface pas la saisie.
  const [hypothesesTxt, setHypothesesTxt] = useState((existing?.draft.hypotheses ?? []).join("\n"));
  const [exclusionsTxt, setExclusionsTxt] = useState((existing?.draft.exclusions ?? []).join("\n"));
  // Encadré de tête et échéancier (rénovation) : saisis à la main, hors du brouillon IA.
  const [echeancierTxt, setEcheancierTxt] = useState((existing?.draft.echeancier ?? []).join("\n"));
  const [debutProbable, setDebutProbable] = useState(existing?.draft.debutProbable ?? "");
  const erreurListes =
    verifierListeClient("Hypothèses", lignesDepuisTexte(hypothesesTxt)).erreur ??
    verifierListeClient("Exclusions", lignesDepuisTexte(exclusionsTxt)).erreur ??
    verifierListeClient("Échéancier", lignesDepuisTexte(echeancierTxt)).erreur ??
    erreurDebutProbable(debutProbable);

  /** Changer de type : les listes VIDES reçoivent les textes par défaut ; une liste remplie n'est jamais écrasée. */
  function changerType(t: TypeSoumissionValeur) {
    setTypeSoumission(t);
    const g = GABARITS[t];
    if (!hypothesesTxt.trim() && g.hypothesesParDefaut.length) setHypothesesTxt(g.hypothesesParDefaut.join("\n"));
    if (!exclusionsTxt.trim() && g.exclusionsParDefaut.length) setExclusionsTxt(g.exclusionsParDefaut.join("\n"));
  }

  async function remplacerParDefauts() {
    const g = GABARITS[typeSoumission];
    if (!(await confirmer(`Remplacer les hypothèses et les exclusions par les textes par défaut « ${LIBELLE_TYPE_SOUMISSION[typeSoumission]} » ?`))) return;
    setHypothesesTxt(g.hypothesesParDefaut.join("\n"));
    setExclusionsTxt(g.exclusionsParDefaut.join("\n"));
  }

  function setOptionDescription(index: number, description: string) {
    setDraft((prev) => prev && { ...prev, options: prev.options.map((o, i) => (i === index ? { ...o, description } : o)) });
  }

  /** Modifie l'estimation (jours/heures/quantités…) → recalcule coût × markup (1,30) → HT. */
  function updateDetail(index: number, updater: (d: EstimationDetail) => EstimationDetail) {
    setDetails((prev) => {
      const next = prev.map((d, i) => (i === index ? updater(d) : d));
      const { prixHT } = calculerCout(next[index], markup);
      setOptionHt(index, prixHT);
      return next;
    });
  }

  function setOptionHt(index: number, ht: number) {
    setDraft((prev) => {
      if (!prev) return prev;
      // Règle de la signature : taxes calculées une fois sur le montant avant taxes.
      const options = prev.options.map((o, i) => (i === index ? { ...o, ...taxesSur(ht) } : o));
      const next = { ...prev, options };
      return { ...next, totaux: totauxDevis(next) };
    });
  }

  /** Modalités de paiement : le 1er versement devient l'acompte ; les totaux suivent. */
  function setVersements(versements: number[]) {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = { ...prev, versements, acomptePct: versements[0] };
      return { ...next, totaux: totauxDevis(next) };
    });
  }

  /** Forfait (null = aucun) ; les totaux suivent (forfait s'il existe). */
  function setForfait(forfait: ForfaitSoumission | null) {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = { ...prev, forfait, structure: forfait ? ("RABAIS" as const) : prev.structure === "RABAIS" ? ("A_LA_CARTE" as const) : prev.structure };
      return { ...next, totaux: totauxDevis(next) };
    });
  }

  async function analyser() {
    setBusy(true);
    setResult(null);
    setDetails([]);
    try {
      const res =
        mode === "estimation"
          ? await estimerSoumissionAction(input, directives, leadId || null, typeSoumission)
          : await analyserSoumission(input, directives, leadId || null);
      if (!res.ok || !res.draft) throw new Error(res.error ?? "Erreur d'analyse");
      setDraft(res.draft);
      // Listes vides : exclusions proposées par l'analyse, sinon textes par défaut du type.
      const g = GABARITS[typeSoumission];
      if (!exclusionsTxt.trim()) {
        setExclusionsTxt((res.draft.exclusions.length ? res.draft.exclusions : g.exclusionsParDefaut).join("\n"));
      }
      if (!hypothesesTxt.trim()) setHypothesesTxt(g.hypothesesParDefaut.join("\n"));
      const maybeDetails = (res as { details?: EstimationDetail[] }).details;
      if (maybeDetails) setDetails(maybeDetails);
      const maybeMarkup = (res as { markup?: number }).markup;
      setMarkup(maybeMarkup ?? MARKUP);
      const maybeQuestions = (res as { questions?: string[] }).questions ?? [];
      setQuestions(maybeQuestions);
      setReponses(maybeQuestions.map(() => ""));
      setGanttProjectId(null);
      setCourriel(res.courriel ?? "");
      if (res.draft.avertissements.length) {
        toast.warning(`${res.draft.avertissements.length} point(s) à vérifier`);
      } else {
        toast.success("Soumission structurée — vérifie le brouillon");
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Répondre aux questions de l'IA → réanalyse enrichie (ou modification en mode devis existant). */
  async function repondreQuestions() {
    const qa = questions
      .map((q, i) => (reponses[i]?.trim() ? `Q : ${q}\nR : ${reponses[i].trim()}` : null))
      .filter(Boolean)
      .join("\n");
    if (!qa) { toast.error("Réponds à au moins une question."); return; }
    if (existing) {
      // Pas de texte source ici : les réponses passent par l'IA de modification.
      await appliquerModificationIa(`Ajuste l'estimation avec ces précisions :\n${qa}`);
      return;
    }
    setInput((prev) => `${prev}\n\n--- Réponses aux questions de l'IA ---\n${qa}`);
    setQuestions([]);
    // L'analyse repart avec le texte enrichi
    setTimeout(() => analyser(), 50);
  }

  /** Modification du brouillon par l'IA. */
  async function appliquerModificationIa(instruction: string) {
    if (!draft) return;
    setModifBusy(true);
    try {
      const res = await modifierSoumissionAction(draft, details, instruction, markup, typeSoumission);
      if (!res.ok || !res.draft) throw new Error(res.error ?? "Erreur de modification");
      setDraft(res.draft);
      if (res.details) setDetails(res.details);
      if (res.courriel) setCourriel(res.courriel);
      setQuestions(res.questions ?? []);
      setReponses((res.questions ?? []).map(() => ""));
      setInstructionIa("");
      setResult(null);
      toast.success("Soumission modifiée — vérifie le brouillon");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setModifBusy(false);
    }
  }

  async function modifierAvecIa() {
    if (instructionIa.trim().length < 5) return;
    await appliquerModificationIa(instructionIa);
  }

  async function generer() {
    if (!draft) return;
    if (erreurListes) { toast.error(erreurListes); return; }
    const erreurF = erreurForfait(draft);
    if (erreurF) { toast.error(erreurF); return; }
    const aGenerer: SoumissionDraft = {
      ...draft,
      hypotheses: lignesDepuisTexte(hypothesesTxt),
      exclusions: lignesDepuisTexte(exclusionsTxt),
      echeancier: lignesDepuisTexte(echeancierTxt),
      debutProbable: debutProbable.trim() || null,
    };
    setBusy(true);
    try {
      const res = existing
        ? await regenererSoumission(existing.quoteId, aGenerer, details.length ? details : null, markup, typeSoumission)
        : await genererSoumission(aGenerer, leadId || null, details.length ? details : null, markup, typeSoumission);
      if (!res.ok) throw new Error(res.error ?? "Erreur de génération");
      setDraft(aGenerer);
      setResult(res);
      for (const a of res.avertissements ?? []) toast.warning(a);
      if (res.courriel) setCourriel(res.courriel);
      toast.success(existing ? `Soumission ${res.numero} mise à jour ✓` : `Soumission ${res.numero} générée ✓`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function envoyerAuClient() {
    if (!result?.quoteId) return;
    setSending(true);
    try {
      const res = await sendQuoteToClient(result.quoteId, { viaEmail: true, viaSms: textosActifs });
      if (res.ok) {
        const canaux = [res.emailSent && "courriel", res.smsSent && "texto"].filter(Boolean).join(" + ");
        toast.success(`Envoyée au client (${canaux}) — suivis automatiques démarrés`);
        if (res.error) toast.warning(res.error);
      } else {
        toast.error(res.error ?? "Échec de l'envoi");
      }
    } finally {
      setSending(false);
    }
  }

  function copierCourriel() {
    navigator.clipboard.writeText(courriel).then(() => toast.success("Courriel copié"));
  }

  return (
    <div className="space-y-6">
      {/* Étape 1 — données (masquée en mode modification d'un devis existant) */}
      {!existing && (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4 text-primary" /> 1. Les données de la soumission
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex rounded-lg bg-muted p-0.5">
            {([
              ["estimation", "🧮 Estime les prix pour moi"],
              ["prix", "💲 J'ai déjà mes prix"],
            ] as const).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn(
                  "flex-1 rounded-md px-3 py-2 text-sm font-medium transition-all",
                  mode === m ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={10}
            placeholder={
              mode === "estimation" && !operatrice
                ? `Décris le projet — l'IA estime les quantités ; les frais fixes viennent de ta politique de prix, le reste à prix marchands (coût × markup) :\n\nJulie Tremblay, 123 rue des Érables, 418-555-1234\n\nOption 1 : …\nOption 2 : …`
                : mode === "estimation"
                ? `Décris le projet — l'IA monte les prix avec ton modèle de coûts (M.O. 65 $/h, tarifs de location, matériaux, coût × markup (1,30)) :\n\nJulie Tremblay, 123 rue des Érables, Lévis, 418-555-1234\n\nOption 1 : refaire l'entrée en pavé uni, environ 14 × 20 pi, excavation 12 po, pavé de gamme moyenne, accès facile pour la pelle\nOption 2 : muret de soutènement en blocs, environ 20 pi de long × 2 pi de haut\nOption 3 : tourbe à l'avant, environ 800 pi²`
                : `Colle ici l'extrait de ta grille Excel, par exemple :\n\nNom  Julie Tremblay\nTéléphone  418-555-1234\nAdresse  123 rue des Érables, Lévis\n\nOption 1: refaire l'entrée en pavé uni 14x20 pi\nOption 2: muret de soutènement en blocs\n\nOption 1  $8,500.00  $425.00  $847.88  $9,772.88\nOption 2  $4,200.00  $210.00  $418.95  $4,828.95\nTotal  $12,700.00 ...`
            }
            className="w-full rounded-md border border-input bg-background p-3 font-mono text-xs"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Directives particulières (optionnel)</Label>
              <Input
                value={directives}
                onChange={(e) => setDirectives(e.target.value)}
                placeholder="ex. garantie 2 ans, options exclusives, acompte 20/40/40…"
              />
            </div>
            <ChoixType id="type-soumission-donnees" value={typeSoumission} onChange={changerType} />
            <div className="space-y-1">
              <Label>Rattacher à un lead (optionnel)</Label>
              <ListeCherchable value={leadId} onChange={setLeadId} vide="Aucun" options={leads.map((l) => ({ valeur: l.id, libelle: l.title }))} />
            </div>
          </div>
          <Button onClick={analyser} disabled={busy || input.trim().length < 20} size="lg">
            {busy && !draft ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {draft ? "Réanalyser" : "Analyser avec l'IA"}
          </Button>
        </CardContent>
      </Card>
      )}

      {/* Étape 2 — brouillon */}
      {draft && (
        <Card className="animate-fade-up">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-base">
              {existing ? `Soumission ${existing.numero}` : "2. Brouillon"} — {draft.client.nom || "client à compléter"}
            </CardTitle>
            <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
              {STRUCTURE_LABEL[draft.structure]}
            </span>
          </CardHeader>
          <CardContent className="space-y-4">
            {questions.length > 0 && (
              <div className="space-y-3 rounded-md border border-primary/40 bg-primary/5 p-4">
                <p className="text-sm font-medium">
                  🤔 L&apos;IA a besoin de précisions pour être plus juste (estimation provisoire en attendant) :
                </p>
                {questions.map((q, i) => (
                  <div key={i} className="space-y-1">
                    <Label className="font-normal">{q}</Label>
                    <Input
                      value={reponses[i] ?? ""}
                      onChange={(e) =>
                        setReponses((prev) => prev.map((r, j) => (j === i ? e.target.value : r)))
                      }
                      placeholder="Ta réponse…"
                    />
                  </div>
                ))}
                <Button size="sm" onClick={repondreQuestions} disabled={busy || modifBusy}>
                  {modifBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {existing ? "Ajuster avec mes réponses" : "Réanalyser avec mes réponses"}
                </Button>
              </div>
            )}

            {draft.avertissements.length > 0 && (
              <div className="space-y-1 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                {draft.avertissements.map((a, i) => (
                  <p key={i} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                    {a}
                  </p>
                ))}
              </div>
            )}

            {/* Infos client — éditables (elles vont dans le document) */}
            <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Client</Label>
                <Input value={draft.client.nom}
                  onChange={(e) => setDraft((p) => p && ({ ...p, client: { ...p.client, nom: e.target.value } }))} />
              </div>
              <div className="space-y-1">
                <Label>Téléphone</Label>
                <Input value={draft.client.telephone ?? ""}
                  onChange={(e) => setDraft((p) => p && ({ ...p, client: { ...p.client, telephone: e.target.value || null } }))} />
              </div>
              <div className="space-y-1">
                <Label>Adresse</Label>
                <Input value={draft.client.adresse ?? ""}
                  onChange={(e) => setDraft((p) => p && ({ ...p, client: { ...p.client, adresse: e.target.value || null } }))} />
              </div>
              <div className="space-y-1">
                <Label>Courriel</Label>
                <Input value={draft.client.courriel ?? ""}
                  onChange={(e) => setDraft((p) => p && ({ ...p, client: { ...p.client, courriel: e.target.value || null } }))} />
              </div>
              <div className="space-y-1">
                <Label>Projet</Label>
                <Input value={draft.projet}
                  onChange={(e) => setDraft((p) => p && ({ ...p, projet: e.target.value }))} />
              </div>
              <ChoixType id="type-soumission-brouillon" value={typeSoumission} onChange={changerType} />
              <div className="grid grid-cols-2 gap-2 text-sm">
                <p className="self-end pb-2"><span className="text-muted-foreground">Validité :</span> {draft.validite}</p>
                <p className="self-end pb-2"><span className="text-muted-foreground">1er versement :</span> {formatCAD(draft.totaux.acompte)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-4 sm:col-span-2" data-choix-avant-generation>
                <ModalitesPaiement valeur={versementsDe(draft)} onChange={setVersements} />
                <ChoixGarantie valeur={draft.garantie2ans} onChange={(v) => setDraft((p) => p && ({ ...p, garantie2ans: v }))} />
                {draft.options.length > 1 && !draft.forfait && (
                  <label className="flex items-center gap-1 text-sm">
                    <span className="text-muted-foreground">Option à mettre de l&apos;avant</span>
                    <select className="h-8 rounded-md border bg-background px-2 text-sm" value={draft.recommandee ?? ""}
                      title="Imprimée « Notre recommandation » dans la soumission. Aucune : aucune option n'est mise de l'avant."
                      onChange={(e) => setDraft((p) => p && ({ ...p, recommandee: e.target.value ? Number(e.target.value) : null }))}>
                      <option value="">aucune</option>
                      {draft.options.map((o) => <option key={o.numero} value={o.numero}>Option {o.numero}</option>)}
                    </select>
                  </label>
                )}
              </div>
            </div>

            <div className="space-y-3">
              {draft.options.map((o, idx) => (
                <div key={o.numero} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">Option {o.numero} — {o.titre}</p>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        step="5"
                        value={o.ht}
                        onChange={(e) => setOptionHt(idx, Number(e.target.value) || 0)}
                        className="h-8 w-28 text-right tabular-nums"
                        aria-label={`Prix HT option ${o.numero}`}
                      />
                      <span className="text-xs text-muted-foreground">HT →</span>
                      <span className="shrink-0 font-semibold tabular-nums text-primary">{formatCAD(o.ttc)}</span>
                    </div>
                  </div>
                  {details[idx] && (
                    <EstimationEditor
                      detail={details[idx]}
                      markup={markup}
                      type={typeSoumission}
                      operatrice={operatrice}
                      onChange={(updater) => updateDetail(idx, updater)}
                    />
                  )}
                  <Textarea
                    value={o.description}
                    onChange={(e) => setOptionDescription(idx, e.target.value)}
                    rows={3}
                    className="mt-2 text-sm"
                    placeholder="Description de l'option (visible par le client)"
                    aria-label={`Description de l'option ${o.numero}`}
                  />
                  {o.etapes.length > 0 && (
                    <ul className="mt-2 space-y-0.5 text-sm">
                      {o.etapes.map((e, i) => (
                        <li key={i} className="flex gap-2"><span className="text-primary">•</span>{e}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>

            {draft.options.length >= 2 && <EditeurForfait draft={draft} onChange={setForfait} />}

            <div className="space-y-3 rounded-md border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">Hypothèses et exclusions (visibles par le client)</p>
                <Button type="button" variant="outline" size="sm" onClick={remplacerParDefauts}>
                  Remplacer par les textes par défaut
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <ListeClient id="hypotheses" label="Hypothèses" value={hypothesesTxt} onChange={setHypothesesTxt}
                  aide="Une hypothèse par ligne. Jamais de coût interne." />
                <ListeClient id="exclusions" label="Exclusions" value={exclusionsTxt} onChange={setExclusionsTxt}
                  aide="Une exclusion par ligne. Jamais de coût interne." />
              </div>
              {GABARITS[typeSoumission].introExclusions && (
                <p className="text-xs text-muted-foreground">
                  Phrase d&apos;introduction ajoutée au document : « {GABARITS[typeSoumission].introExclusions} »
                </p>
              )}
            </div>

            {typeSoumission === "RENOVATION_INTERIEURE" && (() => {
              const durees = dureesOptions(details, draft.options.length);
              const proposition = proposerEcheancier(draft.options, durees);
              return (
                <div className="space-y-3 rounded-md border p-3">
                  <p className="text-sm font-medium">Encadré de tête et échéancier (visibles par le client)</p>
                  <div className="text-sm">
                    <span className="text-muted-foreground">Durée tirée de l&apos;estimation : </span>
                    {durees.every((j) => j === null)
                      ? "inconnue — aucune durée ne sera affichée au client."
                      : draft.options.map((o, i) => `Option ${o.numero} : ${durees[i] ? libelleDuree(durees[i] as number) : "inconnue"}`).join(" · ")}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="debut-probable">Début probable des travaux (facultatif)</Label>
                    <Input id="debut-probable" value={debutProbable} maxLength={MAX_CARACTERES_DEBUT}
                      onChange={(e) => setDebutProbable(e.target.value)} placeholder="ex. semaine du 3 novembre 2026" />
                    <p className="text-xs text-muted-foreground">Vide : « {DEBUT_PROBABLE_VIDE} ».</p>
                    {erreurDebutProbable(debutProbable) && (
                      <p className="text-xs font-medium text-destructive">{erreurDebutProbable(debutProbable)}</p>
                    )}
                  </div>
                  <ListeClient id="echeancier" label="Échéancier" value={echeancierTxt} onChange={setEcheancierTxt}
                    aide="Une ligne par période (ex. « Semaine 1 — démolition et plomberie brute »). Vide : aucune section au client." />
                  {(() => {
                    // Non bloquant : signale seulement un écart avec la durée de l'encadré.
                    const ecart = avertissementConcordance(lignesDepuisTexte(echeancierTxt), durees, draft.structure);
                    return ecart ? (
                      <p className="flex items-start gap-1 text-xs text-warning" data-concordance>
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {ecart}
                      </p>
                    ) : null;
                  })()}
                  {proposition.length > 0 && (
                    <div className="space-y-2 rounded-md border border-dashed p-2 text-xs">
                      <p className="font-medium">Proposition automatique — À VÉRIFIER</p>
                      <p className="text-muted-foreground">
                        Elle répartit les étapes à parts égales et ne connaît pas l&apos;ordre réel du chantier
                        (ex. la plomberie brute avant les armoires). Corrigez-la avant de l&apos;envoyer.
                      </p>
                      <ul className="list-disc pl-5">{proposition.map((l, i) => <li key={i}>{l}</li>)}</ul>
                      <Button type="button" variant="outline" size="sm"
                        onClick={async () => {
                          if (echeancierTxt.trim() && !(await confirmer("Remplacer l'échéancier actuel par la proposition ?"))) return;
                          setEcheancierTxt(proposition.join("\n"));
                        }}>
                        Copier la proposition dans l&apos;échéancier
                      </Button>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex items-center justify-between rounded-md bg-muted/50 p-3">
              <span className="text-sm font-medium">
                {draft.forfait ? "Total (forfait)" : `Total (${draft.options.length} option${draft.options.length > 1 ? "s" : ""})`}
              </span>
              <span className="text-lg font-bold tabular-nums">
                {formatCAD(draft.totaux.ttc)} <span className="text-xs font-normal text-muted-foreground">TTC</span>
              </span>
            </div>

            {/* Modification du brouillon par l'IA */}
            <div className="flex gap-2">
              <Input
                value={instructionIa}
                onChange={(e) => setInstructionIa(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") modifierAvecIa(); }}
                placeholder="Demande une modification à l'IA — ex. « enlève l'option 2 », « ajoute du drainage derrière le muret », « garantie 2 ans »…"
                disabled={modifBusy}
              />
              <Button variant="outline" onClick={modifierAvecIa} disabled={modifBusy || instructionIa.trim().length < 5}>
                {modifBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Modifier
              </Button>
            </div>

            <Button onClick={generer} disabled={busy || Boolean(erreurListes)} size="lg" className="w-full sm:w-auto">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {busy
                ? "Génération…"
                : existing
                  ? "Régénérer la soumission (nouveaux DOCX + PDF, même lien de signature)"
                  : "Générer les documents (DOCX + PDF + courriel)"}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Étape 3 — résultat */}
      {result?.ok && (
        <Card className="animate-fade-up border-success/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="h-4 w-4 text-success" />{" "}
              {existing ? `Soumission ${result.numero} mise à jour` : `3. Soumission ${result.numero} prête`}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <a href={`/api/files/${result.pdfDocId}`} target="_blank" rel="noreferrer">
                  <FileText className="h-4 w-4" /> Voir le PDF
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={`/api/files/${result.docxDocId}?download=1`}>
                  <FileDown className="h-4 w-4" /> Télécharger le DOCX
                </a>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/devis/${result.quoteId}`}>Ouvrir le devis {result.numero}</Link>
              </Button>
              {(existing ? existing.canSend : Boolean(leadId)) && (
                <Button onClick={envoyerAuClient} disabled={sending} className="gap-2">
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {`${existing ? "Renvoyer" : "Envoyer"} au client (${textosActifs ? "courriel + texto" : "courriel"})`}
                </Button>
              )}
              {details.length > 0 && !ganttProjectId && !existing?.hasProject && (
                <Button
                  variant="outline"
                  disabled={ganttBusy}
                  onClick={async () => {
                    if (!result?.quoteId || !draft) return;
                    setGanttBusy(true);
                    try {
                      const res = await creerProjetGantt(
                        result.quoteId,
                        draft.options.map((o, i) => ({
                          titre: `Option ${o.numero} — ${o.titre}`,
                          jours: details[i]?.mainOeuvre.jours ?? 1,
                        })),
                      );
                      if (res.ok && res.projectId) {
                        setGanttProjectId(res.projectId);
                        toast.success("Projet + échéancier Gantt créés — le pointage réel s'y comparera");
                      } else {
                        toast.error(res.error ?? "Erreur");
                      }
                    } finally {
                      setGanttBusy(false);
                    }
                  }}
                >
                  {ganttBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Créer le projet + Gantt (durées estimées)
                </Button>
              )}
              {ganttProjectId && (
                <Button asChild variant="outline">
                  <Link href={`/projets/${ganttProjectId}`}>Voir le projet + Gantt →</Link>
                </Button>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Courriel d&apos;accompagnement</Label>
                <Button size="sm" variant="ghost" onClick={copierCourriel}>
                  <Copy className="h-3.5 w-3.5" /> Copier
                </Button>
              </div>
              <textarea
                value={courriel}
                onChange={(e) => setCourriel(e.target.value)}
                rows={12}
                className={cn("w-full rounded-md border border-input bg-background p-3 text-sm")}
              />
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
