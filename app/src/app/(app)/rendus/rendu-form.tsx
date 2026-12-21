"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Wand2, Upload, Camera, ImageIcon, Loader2, Download, RotateCcw, FolderPlus, Check, AlertTriangle, PenLine } from "lucide-react";
import type { SelectOption } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { CLE_HAUTE_QUALITE } from "@/lib/modeles-rendu";
import type { EtatBudgetRendus } from "@/lib/rendu-budget";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

const PIECES = ["Cuisine", "Salle de bain", "Salon", "Chambre", "Sous-sol", "Cour / aménagement extérieur", "Façade", "Autre"];
const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

// Tâches proposées (clés du catalogue modeles-rendu.ts).
const TACHES: { cle: string; label: string; desc: string }[] = [
  { cle: "renovation", label: "Rénovation", desc: "Change les finis, garde la pièce" },
  { cle: "remodelage", label: "Remodelage", desc: "Transforme, garde fenêtres/portes" },
  { cle: "vider", label: "Vider", desc: "Enlève les meubles" },
  { cle: "amenagement", label: "Aménagement", desc: "Meuble et décore la pièce" },
];

interface ModeleInfo {
  cle: string;
  fournisseur: "replicate" | "openrouter";
  description: string;
  prixParImage: number;
  prixMesure: boolean;
  besoinInstruction: boolean;
}

/** Coût réel facturé d'un rendu OpenRouter, renvoyé par /api/ai/rendu. */
interface CoutRendu {
  coutUsd: number;
  coutReel: boolean;
}

/**
 * Une version de la chaîne : V1 = rendu initial, puis chaque retouche ajoute
 * une version (fichier distinct côté serveur — rien n'est jamais écrasé).
 * La lignée authentique (photo d'origine, parent) est aussi dans l'AuditLog.
 */
interface VersionRendu {
  url: string;
  /** Index de la version retouchée (null = rendu initial). */
  parent: number | null;
  /** 0 = rendu initial, 1 = 1re retouche… */
  profondeur: number;
  consigne: string | null;
  cle: string | null;
  cout: CoutRendu | null;
  /** Retouche possible seulement pour les rendus OpenRouter (photo d'origine conservée). */
  retouchable: boolean;
}

/** À partir de cette retouche dans une chaîne, on avertit de la dérive. */
const RETOUCHE_AVERTISSEMENT = 3;

function coutFr(prix: number, decimales = 2): string {
  return new Intl.NumberFormat("fr-CA", { minimumFractionDigits: decimales, maximumFractionDigits: decimales }).format(prix);
}

/** Montant rond sans décimales (« 25 »), sinon 2 décimales (« 25,50 »). */
function montantFr(v: number): string {
  return Number.isInteger(v) ? String(v) : coutFr(v);
}

/**
 * Fiche à laquelle le rendu appartient (pages /leads/[id]/rendu et /clients/[id]/rendu) : le rendu s'y range sans
 * rien choisir. Sans cible (/rendus, rendu rapide), on choisit le lead à la fin comme avant.
 */
export interface CibleRendu {
  type: "lead" | "client";
  id: string;
  nom: string;
  /** Où revenir après l'enregistrement (fiche, onglet Rendus — ou l'estimation qui a demandé le rendu). */
  retour: string;
  libelleRetour: string;
}

/** Planche de matériaux du dossier (étape ② Matériaux) : préremplit style et critères, et reçoit le rendu enregistré. */
export interface PlancheRendu { id: string; nom: string; piece: string; style: string; criteres: string }

export function RenduForm({ leads = [], modeles, budget, cible, pieceDefaut, planches = [], plancheInitiale }: { leads?: SelectOption[]; modeles: ModeleInfo[]; budget: EtatBudgetRendus; cible?: CibleRendu; pieceDefaut?: string; planches?: PlancheRendu[]; plancheInitiale?: string }) {
  const depart = planches.find((p) => p.id === plancheInitiale) ?? null;
  const libRef = useRef<HTMLInputElement>(null); // bibliothèque (pas de capture)
  const camRef = useRef<HTMLInputElement>(null); // caméra live
  const [tache, setTache] = useState("renovation");
  const [hd, setHd] = useState(false);
  const [piece, setPiece] = useState(depart && PIECES.includes(depart.piece) ? depart.piece : pieceDefaut && PIECES.includes(pieceDefaut) ? pieceDefaut : PIECES[0]);
  const [style, setStyle] = useState(depart?.style ?? "");
  const [criteres, setCriteres] = useState(depart?.criteres ?? "");
  const [plancheId, setPlancheId] = useState(depart?.id ?? "");
  function choisirPlanche(id: string) {
    setPlancheId(id);
    const p = planches.find((x) => x.id === id);
    if (!p) return;
    if (PIECES.includes(p.piece)) setPiece(p.piece);
    setStyle(p.style);
    setCriteres(p.criteres);
  }
  const [file, setFile] = useState<File | null>(null);
  const [apercu, setApercu] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [etape, setEtape] = useState("");
  // Chaîne de versions ; `courante` = version affichée (-1 = photo d'origine seule).
  const [versions, setVersions] = useState<VersionRendu[]>([]);
  const [courante, setCourante] = useState(-1);
  const versionCourante = courante >= 0 ? versions[courante] ?? null : null;
  const resultat = versionCourante?.url ?? null;
  const cout = versionCourante?.cout ?? null;
  const nbRetouches = versions.filter((v) => v.profondeur > 0).length;
  // Retouche
  const [retoucheOuverte, setRetoucheOuverte] = useState(false);
  const [changement, setChangement] = useState("");
  const prochaineRetouche = (versionCourante?.profondeur ?? 0) + 1;
  const prixRetouche = modeles.find((m) => m.cle === versionCourante?.cle)?.prixParImage ?? null;
  // Dépense du mois : valeur serveur (AuditLog), mise à jour après chaque rendu.
  const [depenseMois, setDepenseMois] = useState(budget.depenseMois);
  const alerteDepense = depenseMois > budget.plafondUsd * budget.seuilAlerteDepense;

  // Sauvegarde vers un dossier de lead
  const [leadId, setLeadId] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedTo, setSavedTo] = useState<string | null>(null);

  // Modèle effectif = modèle haute qualité du catalogue si Rénovation + haute qualité.
  const cleEffective = tache === "renovation" && hd ? CLE_HAUTE_QUALITE : tache;
  const info = modeles.find((m) => m.cle === cleEffective);
  const besoinInstruction = info?.besoinInstruction ?? true;

  function choisirFichier(f: File | null | undefined) {
    if (!f) return;
    setFile(f);
    setVersions([]);
    setCourante(-1);
    setRetoucheOuverte(false);
    setSavedTo(null);
    setApercu(URL.createObjectURL(f));
  }

  function construirePrompt(): string {
    // « Rénovation » : texte inchangé (envoyé tel quel). Les autres types sont
    // encadrés côté serveur par leur consigne (modeles-rendu.ts).
    const parts = [
      tache === "renovation" ? `${piece.toLowerCase()} rénové` : piece.toLowerCase(),
      style && `style ${style}`,
      criteres,
      "photoréaliste, éclairage réaliste, haute qualité",
    ].filter(Boolean);
    return parts.join(", ");
  }

  async function generer() {
    if (!file) { toast.error("Ajoutez une photo de la pièce."); return; }
    if (info?.fournisseur === "replicate") { toast.error("Ce type de rendu est indisponible : choisissez « Rénovation »."); return; }
    if (besoinInstruction && !criteres.trim() && !style.trim()) {
      toast.error("Décrivez le rendu souhaité (style, matériaux, couleurs…).");
      return;
    }
    setBusy(true);
    setVersions([]);
    setCourante(-1);
    setRetoucheOuverte(false);
    setSavedTo(null);
    setEtape(info?.fournisseur === "openrouter" ? "Génération du rendu par l'IA… (10-30 s)" : "Envoi de la photo…");
    try {
      const fd = new FormData();
      fd.append("file", file);
      // « Vider » : critères optionnels seulement (précisions ajoutées à la consigne).
      fd.append("prompt", besoinInstruction ? construirePrompt() : criteres.trim());
      fd.append("tache", tache);
      fd.append("qualite", hd ? "haute" : "normale");
      const res = await fetch("/api/ai/rendu", { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Erreur");

      // OpenRouter : appel synchrone — le rendu et son coût réel arrivent directement.
      if (j.output) {
        setVersions([{
          url: j.output as string,
          parent: null,
          profondeur: 0,
          consigne: null,
          cle: j.modele?.cle ?? null,
          cout: typeof j.coutUsd === "number" ? { coutUsd: j.coutUsd, coutReel: !!j.coutReel } : null,
          retouchable: !!j.source,
        }]);
        setCourante(0);
        if (typeof j.depenseMois === "number") setDepenseMois(j.depenseMois);
        toast.success("Rendu généré ✓");
        return;
      }

      // Replicate : prédiction asynchrone à sonder.
      const id = j.id as string;
      setEtape("Génération du rendu par l'IA… (30-60 s)");

      const debut = Date.now();
      while (Date.now() - debut < 180_000) {
        await new Promise((r) => setTimeout(r, 3000));
        const st = await fetch(`/api/ai/rendu/status?id=${id}`).then((r) => r.json());
        if (st.status === "succeeded" && st.output) {
          setVersions([{ url: st.output, parent: null, profondeur: 0, consigne: null, cle: null, cout: null, retouchable: false }]);
          setCourante(0);
          toast.success("Rendu généré ✓");
          return;
        }
        if (st.status === "failed" || st.status === "canceled") throw new Error(st.error || "La génération a échoué.");
      }
      throw new Error("Délai dépassé — réessayez.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setEtape("");
    }
  }

  /** Retouche la version affichée : nouvelle version, les autres restent intactes. */
  async function retoucher() {
    const base = versionCourante;
    if (!base?.retouchable) return;
    if (changement.trim().length < 3) {
      toast.error("Décrivez ce que vous voulez changer.");
      return;
    }
    setBusy(true);
    setEtape("Retouche du rendu par l'IA… (10-30 s)");
    try {
      const res = await fetch("/api/ai/rendu/retouche", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base: base.url, changement: changement.trim() }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Erreur");
      const nouvelle: VersionRendu = {
        url: j.output as string,
        parent: courante,
        profondeur: typeof j.profondeur === "number" ? j.profondeur : base.profondeur + 1,
        consigne: changement.trim(),
        cle: j.modele?.cle ?? base.cle,
        cout: typeof j.coutUsd === "number" ? { coutUsd: j.coutUsd, coutReel: !!j.coutReel } : null,
        retouchable: true,
      };
      const suite = [...versions, nouvelle];
      setVersions(suite);
      setCourante(suite.length - 1);
      setChangement("");
      setRetoucheOuverte(false);
      setSavedTo(null);
      if (typeof j.depenseMois === "number") setDepenseMois(j.depenseMois);
      toast.success(`Retouche enregistrée : V${suite.length} ✓`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setEtape("");
    }
  }

  async function sauvegarder() {
    if (!resultat) return;
    if (!cible && !leadId) { toast.error("Choisissez le lead auquel classer ce rendu."); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/ai/rendu/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          cible ? { url: resultat, [cible.type === "lead" ? "leadId" : "clientId"]: cible.id, piece, ...(plancheId ? { plancheId } : {}) } : { url: resultat, leadId, piece },
        ),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error ?? "Erreur");
      setSavedTo(j.folder as string);
      toast.success(`Rendu classé dans « ${j.folder} »`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>1. Photo & critères</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <input ref={libRef} type="file" accept="image/*" className="hidden" onChange={(e) => choisirFichier(e.target.files?.[0])} />
          <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => choisirFichier(e.target.files?.[0])} />

          {apercu ? (
            <div className="space-y-2">
              <div className="overflow-hidden rounded-md border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={apercu} alt="Photo d'origine" className="max-h-64 w-full object-cover" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="sm" onClick={() => camRef.current?.click()}>
                  <Camera className="h-4 w-4" /> Reprendre une photo
                </Button>
                <Button variant="outline" size="sm" onClick={() => libRef.current?.click()}>
                  <ImageIcon className="h-4 w-4" /> Choisir une autre
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="h-32 flex-col gap-2 border-dashed" onClick={() => camRef.current?.click()}>
                <Camera className="h-6 w-6" /> Prendre une photo
              </Button>
              <Button variant="outline" className="h-32 flex-col gap-2 border-dashed" onClick={() => libRef.current?.click()}>
                <Upload className="h-6 w-6" /> Depuis la bibliothèque
              </Button>
            </div>
          )}

          {/* Type de rendu */}
          <div className="space-y-2">
            <Label>Type de rendu</Label>
            <div className="grid grid-cols-2 gap-2">
              {TACHES.map((t) => {
                const m = modeles.find((x) => x.cle === t.cle);
                // Modèle Replicate = compte sans moyen de paiement : grisé (refusé aussi par le serveur).
                const indisponible = m?.fournisseur === "replicate";
                const desc = indisponible ? "Indisponible — fournisseur sans moyen de paiement" : m?.description ?? t.desc;
                return (
                  <button
                    key={t.cle}
                    type="button"
                    disabled={indisponible}
                    data-tache={t.cle}
                    onClick={() => { setTache(t.cle); if (t.cle !== "renovation") setHd(false); }}
                    className={cn(
                      "rounded-md border p-2 text-left text-sm transition-colors",
                      indisponible
                        ? "cursor-not-allowed opacity-50"
                        : tache === t.cle ? "border-primary bg-primary/10 ring-1 ring-primary" : "hover:bg-muted/50",
                    )}
                  >
                    <span className="font-medium">{t.label}</span>
                    <span className="block text-xs text-muted-foreground">{desc}</span>
                  </button>
                );
              })}
            </div>
            {tache === "renovation" && (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={hd} onChange={(e) => setHd(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" />
                Haute qualité <span className="text-xs text-muted-foreground">(rendus finaux, environ {coutFr(modeles.find((m) => m.cle === CLE_HAUTE_QUALITE)?.prixParImage ?? 0)} $ US)</span>
              </label>
            )}
          </div>

          {planches.length > 0 && (
            <div className="space-y-1" data-rendu-planche>
              <Label>Planche de matériaux</Label>
              <select className={selectCls} value={plancheId} onChange={(e) => choisirPlanche(e.target.value)}>
                <option value="">Aucune (critères écrits à la main)</option>
                {planches.map((p) => <option key={p.id} value={p.id}>{p.nom}{p.style ? ` — ${p.style}` : ""}</option>)}
              </select>
              {plancheId && <p className="text-xs text-muted-foreground">Style et critères repris de la planche (modifiables). Le rendu enregistré y sera attaché.</p>}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Pièce</Label>
              <select className={selectCls} value={piece} onChange={(e) => setPiece(e.target.value)}>
                {PIECES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label>Style</Label>
              <Input list="styles" value={style} onChange={(e) => setStyle(e.target.value)} placeholder="moderne, scandinave…" />
              <datalist id="styles">
                <option value="moderne" /><option value="contemporain" /><option value="scandinave" />
                <option value="rustique" /><option value="industriel" /><option value="minimaliste" /><option value="champêtre" />
              </datalist>
            </div>
          </div>
          <div className="space-y-1">
            <Label>Critères (matériaux, couleurs, éléments à changer){!besoinInstruction && <span className="text-muted-foreground"> — optionnel pour « Vider »</span>}</Label>
            <Textarea rows={4} value={criteres} onChange={(e) => setCriteres(e.target.value)} placeholder="Ex. : armoires blanches en shaker, comptoir de quartz gris, dosseret en céramique, plancher de bois franc, éclairage encastré" />
          </div>

          {info && (
            <p className="text-xs text-muted-foreground">
              Coût estimé : <span className="font-medium text-foreground tabular-nums">environ {coutFr(info.prixParImage)} $ US</span> / image
              {!info.prixMesure && " (estimation non mesurée)"}
            </p>
          )}

          {/* Budget des rendus : dépense du CRM (tous les rôles) + solde du compte (admins). */}
          <div className="space-y-1 rounded-md border bg-muted/30 p-3">
            <p className="text-sm tabular-nums">
              Dépensé ce mois-ci : <span className="font-semibold">{coutFr(depenseMois)} $</span> sur {montantFr(budget.plafondUsd)} $ US
            </p>
            {budget.solde !== undefined && (
              <p className="text-xs text-muted-foreground tabular-nums">
                Solde du compte OpenRouter :{" "}
                {/* Illisible → « solde indisponible », jamais 0 (laisserait croire le compte vide). */}
                {budget.solde === null ? "solde indisponible" : `${coutFr(budget.solde)} $ US`}
              </p>
            )}
          </div>
          {alerteDepense && (
            <p className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {coutFr(depenseMois)} $ dépensés sur {montantFr(budget.plafondUsd)} $ US ce mois-ci ({Math.round((depenseMois / budget.plafondUsd) * 100)} %).
                Une fois le plafond atteint, les rendus seront refusés jusqu&apos;au {budget.renouvellement}.
              </span>
            </p>
          )}
          {budget.soldeBas && (
            <p className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {typeof budget.solde === "number"
                  ? `Solde du compte OpenRouter bas (${coutFr(budget.solde)} $ US). Sous ${montantFr(budget.reserveUsd)} $ US — la réserve des autres outils IA — les rendus seront refusés.`
                  : "Le crédit IA du compte est bas : les rendus seront bientôt refusés pour préserver les autres outils IA. Prévenez un administrateur."}
              </span>
            </p>
          )}
          <Button className="w-full" onClick={generer} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            {busy ? "Génération…" : "Générer le rendu"}
          </Button>
          {etape && <p className="text-center text-xs text-muted-foreground">{etape}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>2. Rendu IA</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {versions.length > 0 ? (
            <>
              {/* Chaîne de versions : Original, V1, V2… — un clic pour afficher et repartir de n'importe laquelle. */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Versions</span>
                  <span className="tabular-nums">Retouches : {nbRetouches}</span>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {apercu && (
                    <button
                      type="button"
                      onClick={() => { setCourante(-1); setRetoucheOuverte(false); }}
                      className={cn("w-16 shrink-0 rounded-md border p-0.5 text-center", courante === -1 ? "border-primary ring-1 ring-primary" : "hover:bg-muted/50")}
                      title="Photo d'origine (jamais modifiée)"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={apercu} alt="" className="h-12 w-full rounded object-cover" />
                      <span className="block text-xs font-medium">Original</span>
                    </button>
                  )}
                  {versions.map((v, i) => (
                    <button
                      key={v.url}
                      type="button"
                      onClick={() => { setCourante(i); setRetoucheOuverte(false); setSavedTo(null); }}
                      className={cn("w-16 shrink-0 rounded-md border p-0.5 text-center", courante === i ? "border-primary ring-1 ring-primary" : "hover:bg-muted/50")}
                      title={v.parent === null ? "Rendu initial" : `Retouche de V${v.parent + 1} : « ${v.consigne ?? ""} »`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={v.url} alt="" className="h-12 w-full rounded object-cover" />
                      <span className="block text-xs font-medium">
                        V{i + 1}
                        {v.parent !== null && <span className="font-normal text-muted-foreground"> ← V{v.parent + 1}</span>}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {resultat ? (
              <>
              {/* Avant / après côte à côte, à LARGEUR ÉGALE, chaque image à son propre ratio.
                  ⚠️ Le rendu ne garde pas exactement le ratio de la photo (ex. 960×1280 →
                  864×1184 avec Gemini 2.5 Flash Image) : on ne le redimensionne pas (ça le
                  déformerait). Un futur curseur avant/après devra composer avec cet écart. */}
              <div className="grid grid-cols-2 gap-2">
                {apercu && (
                  <figure className="space-y-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={apercu} alt="Photo d'origine" className="h-auto w-full rounded-md border" />
                    <figcaption className="text-center text-xs text-muted-foreground">Avant</figcaption>
                  </figure>
                )}
                <figure className={cn("space-y-1", !apercu && "col-span-2")}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={resultat} alt="Rendu généré" className="h-auto w-full rounded-md border" />
                  <figcaption className="text-center text-xs text-muted-foreground">
                    V{courante + 1} {versionCourante?.consigne ? `— « ${versionCourante.consigne} »` : "(rendu IA)"}
                  </figcaption>
                </figure>
              </div>
              <p className="text-center text-xs font-medium text-muted-foreground">
                Visualisation à titre indicatif — le résultat final peut différer.
              </p>
              {cout && (
                <p className="text-center text-xs text-muted-foreground tabular-nums">
                  Coût {cout.coutReel ? "réel" : "estimé"} de cette version : {coutFr(cout.coutUsd, 4)} $ US
                </p>
              )}
              {(versionCourante?.profondeur ?? 0) >= RETOUCHE_AVERTISSEMENT && (
                <p className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>Chaque retouche redessine l&apos;image. Après plusieurs passes, le rendu s&apos;éloigne de la photo d&apos;origine.</span>
                </p>
              )}
              <div className="flex gap-2">
                <a href={resultat} target="_blank" rel="noreferrer" className="flex-1">
                  <Button variant="outline" className="w-full"><Download className="h-4 w-4" /> Ouvrir / télécharger</Button>
                </a>
                {versionCourante?.retouchable && (
                  <Button variant="outline" onClick={() => setRetoucheOuverte((o) => !o)} disabled={busy}>
                    <PenLine className="h-4 w-4" /> Retoucher ce rendu
                  </Button>
                )}
                <Button variant="outline" onClick={generer} disabled={busy} title="Nouveau rendu depuis la photo d'origine (nouvelle chaîne)">
                  <RotateCcw className="h-4 w-4" /> Regénérer
                </Button>
              </div>

              {/* Retouche : on écrit seulement le changement ; l'IA repart de CETTE version + la photo d'origine. */}
              {retoucheOuverte && versionCourante?.retouchable && (
                <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                  <Label className="text-sm">Que voulez-vous changer sur V{courante + 1} ?</Label>
                  <Textarea
                    rows={2}
                    value={changement}
                    onChange={(e) => setChangement(e.target.value)}
                    maxLength={500}
                    placeholder="Ex. : rends les armoires plus foncées"
                  />
                  <p className="text-xs text-muted-foreground">
                    Seulement le changement voulu — le reste du rendu est conservé. Ce sera la retouche n° {prochaineRetouche} de cette chaîne ; elle crée V{versions.length + 1} sans effacer les autres versions.
                  </p>
                  {/* Coût affiché AVANT de lancer : une retouche n'est pas gratuite. */}
                  <p className="text-xs font-medium tabular-nums">
                    Coût : {prixRetouche !== null ? `environ ${coutFr(prixRetouche)} $ US` : "comme un rendu complet"} — une retouche est facturée comme un rendu complet
                    et compte dans le plafond mensuel ({coutFr(depenseMois)} $ sur {montantFr(budget.plafondUsd)} $ US déjà utilisés).
                  </p>
                  {prochaineRetouche >= RETOUCHE_AVERTISSEMENT && (
                    <p className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>Chaque retouche redessine l&apos;image. Après plusieurs passes, le rendu s&apos;éloigne de la photo d&apos;origine.</span>
                    </p>
                  )}
                  <div className="flex gap-2">
                    <Button onClick={retoucher} disabled={busy || changement.trim().length < 3} className="flex-1">
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />}
                      Lancer la retouche
                    </Button>
                    <Button variant="ghost" onClick={() => setRetoucheOuverte(false)} disabled={busy}>Annuler</Button>
                  </div>
                </div>
              )}

              {/* Classer le rendu : dans la fiche d'où l'on vient (cible), sinon dans le dossier d'un lead choisi. */}
              {cible ? (
                <div className="space-y-2 rounded-md border bg-muted/30 p-3" data-rendu-cible={cible.type}>
                  <Button onClick={sauvegarder} disabled={saving || !!savedTo} className="w-full">
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : savedTo ? <Check className="h-4 w-4" /> : <FolderPlus className="h-4 w-4" />}
                    {savedTo ? `Enregistré dans la fiche de ${cible.nom}` : `Enregistrer V${courante + 1} dans la fiche de ${cible.nom}`}
                  </Button>
                  {savedTo && (
                    <Link href={cible.retour} className="block">
                      <Button variant="outline" className="w-full">{cible.libelleRetour}</Button>
                    </Link>
                  )}
                </div>
              ) : (
              <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                <Label className="flex items-center gap-2 text-sm">
                  <FolderPlus className="h-4 w-4 text-primary" /> Classer ce rendu pour un lead
                </Label>
                <div className="flex gap-2">
                  <ListeCherchable value={leadId} onChange={(v) => { setLeadId(v); setSavedTo(null); }} vide="Choisir un lead…" options={leads.map((l) => ({ valeur: l.id, libelle: l.label }))} />
                  <Button onClick={sauvegarder} disabled={saving || !leadId} className="shrink-0">
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderPlus className="h-4 w-4" />}
                    Enregistrer
                  </Button>
                </div>
                {savedTo && (
                  <p className="flex items-center gap-1.5 text-xs text-success">
                    <Check className="h-3.5 w-3.5" /> Classé dans « {savedTo} » — visible dans Fichiers.
                  </p>
                )}
              </div>
              )}
              </>
              ) : (
                // « Original » sélectionné : la photo d'origine seule, jamais modifiée.
                <figure className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {apercu && <img src={apercu} alt="Photo d'origine" className="h-auto w-full rounded-md border" />}
                  <figcaption className="text-center text-xs text-muted-foreground">
                    Photo d&apos;origine — jamais modifiée. Choisissez une version pour la retoucher, ou « Générer le rendu » pour une nouvelle chaîne.
                  </figcaption>
                </figure>
              )}
            </>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-md border border-dashed text-center text-sm text-muted-foreground">
              {busy ? "L'IA travaille sur ton rendu…" : "Le rendu apparaîtra ici."}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
