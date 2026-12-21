"use client";

/**
 * Validation d'un reçu de la file : le reçu archivé à gauche (au-dessus au téléphone), le formulaire à droite.
 * Les champs douteux (contrôles automatiques) sont surlignés avec la phrase du contrôle dessous. Entrée = enregistrer
 * et passer au suivant. Un refus du serveur reste affiché tel quel (pas un toast) ; un doublon certain affiche un
 * bandeau, et « Enregistrer quand même » n'existe que dans ce bandeau.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ExternalLink, Loader2, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { cn, formatCAD, formatDateTime, formatJour } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Encadre } from "@/components/ui/encadre";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { confirmer } from "@/components/ui/confirmation";
import {
  champsDouteux,
  controlesGeneraux,
  deduireTaxes,
  formulaireInitial,
  lireMontant,
  problemesFormulaire,
  projetExige,
  totalFormulaire,
  versValidation,
  type FormulaireRecu,
  type OptionsScan,
} from "@/lib/scan/formulaire";
import type { ChampRecu, DoublonPossible, RecuScanVue, ResultatValidation } from "@/lib/scan/types";
import { rejeterRecu, relireRecu, validerRecu } from "./actions";
import { Repartition } from "./repartition";
import { PrixRecu } from "./prix-recu";

const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

const MODES_PAIEMENT: Record<string, string> = {
  DEBIT: "Débit",
  CREDIT: "Crédit",
  COMPTANT: "Comptant",
  VIREMENT: "Virement",
  CHEQUE: "Chèque",
  COMPTE: "Porté au compte (à payer)",
};

/** Lien vers ce qui existe déjà (doublon). */
function lienDoublon(d: DoublonPossible): string | null {
  if (d.type === "EXPENSE") return `/comptabilite/depenses/${d.id}`;
  if (d.type === "BILL") return `/comptabilite/fournisseurs/${d.id}`;
  return null;
}

export function ApercuRecu({ vue, grand }: { vue: Pick<RecuScanVue, "documentId" | "estImage" | "nomFichier">; grand?: boolean }) {
  if (!vue.documentId) {
    return <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">Texte collé : aucun fichier archivé.</p>;
  }
  const url = `/api/files/${vue.documentId}`;
  return (
    <div className="space-y-2">
      {vue.estImage ? (
        <a href={url} target="_blank" rel="noreferrer" title="Ouvrir le reçu en grand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${url}?w=1200`} alt={vue.nomFichier ?? "Reçu"} className={cn("w-full rounded-md border bg-muted object-contain", grand ? "max-h-[75vh]" : "max-h-72")} />
        </a>
      ) : (
        <iframe src={url} title={vue.nomFichier ?? "Reçu"} className={cn("w-full rounded-md border", grand ? "h-[75vh]" : "h-72")} />
      )}
      <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
        <ExternalLink className="h-3.5 w-3.5" /> Ouvrir {vue.nomFichier ? `« ${vue.nomFichier} »` : "le reçu"}
      </a>
    </div>
  );
}

export function ValidationRecu({
  vue,
  options,
  aujourdhui,
  restants,
  onEnregistre,
  onRetire,
  onRelance,
  onFermer,
}: {
  /** Élément de la file (lecture null = saisie à la main). */
  vue: RecuScanVue;
  options: OptionsScan;
  aujourdhui: string;
  /** Autres reçus lus qui attendent (bouton « … et passer au suivant »). */
  restants: number;
  onEnregistre: (res: ResultatValidation) => void;
  /** Rejeté : sort de la file. */
  onRetire: () => void;
  /** Relecture demandée : l'élément repasse « en lecture ». */
  onRelance: () => void;
  onFermer: () => void;
}) {
  const l = vue.lecture;
  const s = vue.suggestions;
  // État lu UNE fois à l'ouverture : le sondage de la file ne touche jamais ce que l'utilisateur tape.
  const [f, setF] = useState<FormulaireRecu>(() => formulaireInitial(vue, { aujourdhui, ...options }));
  const [saving, setSaving] = useState(false);
  const [problemes, setProblemes] = useState<string[]>([]);
  const [erreurServeur, setErreurServeur] = useState<string | null>(null);
  // Reçu de matériaux enregistré : on propose de mettre à jour les prix de l'estimateur avant de passer au suivant.
  const [apres, setApres] = useState<ResultatValidation | null>(null);
  const [doublonsBloquants, setDoublonsBloquants] = useState<DoublonPossible[] | null>(null);

  const maj = (champ: Partial<FormulaireRecu>) => {
    setF((x) => ({ ...x, ...champ }));
    setProblemes([]);
  };

  const douteux = useMemo(() => champsDouteux(vue.controles), [vue.controles]);
  const generaux = useMemo(() => controlesGeneraux(vue.controles), [vue.controles]);
  const total = totalFormulaire(f);
  const projetsOptions = useMemo(() => options.projets.map((p) => ({ valeur: p.id, libelle: p.name })), [options.projets]);
  const nomProjet = (id: string | null) => options.projets.find((p) => p.id === id)?.name ?? null;
  const doublonsAffiches = doublonsBloquants ?? s?.doublons ?? [];
  const payee = f.mode === "PAYEE";

  const cls = (c: ChampRecu) =>
    douteux[c]?.gravite === "erreur" ? "border-destructive ring-1 ring-destructive" : douteux[c] ? "border-warning ring-1 ring-warning bg-warning-doux" : undefined;
  const aide = (c: ChampRecu) => {
    const d = douteux[c];
    if (!d) return null;
    return (
      <ul className={cn("space-y-0.5 text-xs", d.gravite === "erreur" ? "text-destructive" : "text-warning")}>
        {d.messages.map((m) => <li key={m}>{m}</li>)}
      </ul>
    );
  };

  async function envoyer(confirmerDoublon: boolean) {
    const p = problemesFormulaire(f, options.categories);
    if (p.length) {
      setProblemes(p);
      return;
    }
    setSaving(true);
    setErreurServeur(null);
    try {
      const res = await validerRecu(versValidation(f, { recuScanId: vue.id, documentId: vue.documentId, confirmerDoublon }));
      if (res.ok) {
        if (f.categorie === "Matériaux & Fournitures") setApres(res);
        else onEnregistre(res);
      } else if (res.doublons?.length) {
        setDoublonsBloquants(res.doublons);
      } else {
        setErreurServeur(res.error || "Le serveur a refusé l'enregistrement sans donner de raison.");
      }
    } catch (e) {
      setErreurServeur(`L'enregistrement n'a pas pu se rendre au serveur : ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  async function rejeter() {
    if (!(await confirmer({ titre: "Rejeter ce reçu?", message: "Il sort de la file sans rien enregistrer. Le fichier reste archivé dans les documents.", action: "Rejeter", destructif: true }))) return;
    const r = await rejeterRecu(vue.id);
    if (r.ok) onRetire();
    else setErreurServeur(r.error || "Le rejet a été refusé.");
  }

  async function relire() {
    const r = await relireRecu(vue.id);
    if (r.ok) onRelance();
    else setErreurServeur(r.error || "La relecture a été refusée.");
  }

  const transactions = s?.transactions ?? [];
  const montrerLitres = !!f.litres || !!f.vehicleId || /essence|carburant/i.test(f.categorie);
  const totalLu = l?.total ?? null;
  const totalLuEcart = totalLu != null && Math.abs(totalLu - total) > 0.02;

  if (apres) return <PrixRecu recuScanId={vue.id} onTermine={() => onEnregistre(apres)} />;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" data-validation-recu>
      {/* Reçu archivé */}
      <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
        <Button type="button" variant="ghost" size="sm" onClick={onFermer}>
          <ArrowLeft className="h-4 w-4" /> Retour à la file
        </Button>
        <ApercuRecu vue={vue} grand />
        {vue.origine === "TERRAIN" && (
          <Encadre ton="info" titre={`Terrain — ${vue.soumisParNom ?? "employé"}`}>
            {vue.projetIndiqueId && <p>Chantier indiqué : {nomProjet(vue.projetIndiqueId) ?? "projet fermé ou introuvable"}</p>}
            {vue.noteTerrain && <p>Note : « {vue.noteTerrain} »</p>}
            <p>Déposé le {formatDateTime(vue.creeLe)}</p>
          </Encadre>
        )}
        {l && <DetailsLus vue={vue} />}
      </div>

      {/* Formulaire */}
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!saving) void envoyer(false);
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{l ? "Vérifier et enregistrer" : "Saisir à la main"}</h2>
          {l?.confiance != null && (
            <Badge variant={l.confiance >= 85 ? "success-doux" : l.confiance >= 60 ? "warning-doux" : "destructive-doux"}>confiance {l.confiance} %</Badge>
          )}
          {vue.sur && <Badge variant="success-doux">sûr</Badge>}
        </div>

        {generaux.map((c) => (
          <Encadre key={c.code + c.message} ton={c.gravite === "erreur" ? "destructive" : "warning"}>{c.message}</Encadre>
        ))}

        {doublonsAffiches.length > 0 && (
          <Encadre
            ton={doublonsAffiches.some((d) => d.certain) ? "destructive" : "warning"}
            titre={doublonsBloquants ? "Enregistrement arrêté : ce reçu semble déjà entré" : "Ce reçu ressemble à ce qui existe déjà"}
            annonce={!!doublonsBloquants}
          >
            <ul className="space-y-1">
              {doublonsAffiches.map((d) => {
                const href = lienDoublon(d);
                const texte = `${d.numero ?? (d.type === "RECU_SCAN" ? "Reçu dans la file" : "Pièce")} · ${d.fournisseur ?? "?"} · ${d.date ? formatJour(d.date) : "sans date"} · ${formatCAD(d.total)}`;
                return (
                  <li key={d.type + d.id}>
                    {href ? <Link href={href} target="_blank">{texte}</Link> : texte} <span className="text-muted-foreground">({d.raison})</span>
                  </li>
                );
              })}
            </ul>
            {doublonsBloquants && (
              <div className="flex flex-wrap gap-2 pt-2">
                <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={() => void envoyer(true)}>
                  Enregistrer quand même
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={rejeter}>
                  C&apos;est un doublon : rejeter
                </Button>
              </div>
            )}
          </Encadre>
        )}

        {/* Déjà payée / à payer plus tard */}
        <div className="grid grid-cols-2 gap-1 rounded-full border p-1" role="radiogroup" aria-label="Paiement">
          {(["PAYEE", "A_PAYER"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={f.mode === m}
              onClick={() => maj({ mode: m, echeance: m === "A_PAYER" && !f.echeance ? (l?.echeance ?? f.date) : f.echeance })}
              className={cn("rounded-full px-3 py-2 text-sm font-medium transition-colors", f.mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
            >
              {m === "PAYEE" ? "Déjà payée" : "À payer plus tard"}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="scan-fournisseur">Fournisseur</Label>
            <Input id="scan-fournisseur" value={f.fournisseur} onChange={(e) => maj({ fournisseur: e.target.value })} className={cls("fournisseur")} />
            {s?.fournisseur ? (
              <p className="text-xs text-success">
                Déjà connu : {s.fournisseur.nom}
                {s.fournisseur.correspondance !== "EXACT" && l?.fournisseur && l.fournisseur !== s.fournisseur.nom ? ` (lu « ${l.fournisseur} »)` : ""}
              </p>
            ) : f.fournisseur.trim() ? (
              <p className="text-xs text-muted-foreground">Nouveau fournisseur : sa fiche sera créée.</p>
            ) : null}
            {aide("fournisseur")}
          </div>
          <div className="space-y-1">
            <Label htmlFor="scan-date">Date</Label>
            <Input id="scan-date" type="date" value={f.date} onChange={(e) => maj({ date: e.target.value })} className={cls("date")} />
            {aide("date")}
          </div>
          <div className="space-y-1">
            <Label htmlFor="scan-heure">Heure d&apos;achat</Label>
            <Input id="scan-heure" type="time" value={f.heure} onChange={(e) => maj({ heure: e.target.value })} className={cls("heure")} />
            {aide("heure")}
          </div>
          <div className="space-y-1">
            <Label htmlFor="scan-piece">N° de facture / reçu</Label>
            <Input id="scan-piece" value={f.numeroPiece} onChange={(e) => maj({ numeroPiece: e.target.value })} className={cls("numeroPiece")} />
            {aide("numeroPiece")}
          </div>
          {!payee && (
            <div className="space-y-1">
              <Label htmlFor="scan-echeance">Échéance</Label>
              <Input id="scan-echeance" type="date" value={f.echeance} onChange={(e) => maj({ echeance: e.target.value })} className={cls("echeance")} />
              {l?.conditions && <p className="text-xs text-muted-foreground">Conditions lues : {l.conditions}</p>}
              {aide("echeance")}
            </div>
          )}
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="scan-categorie">Catégorie</Label>
            <select id="scan-categorie" className={cn(selectCls, cls("categorie"))} value={f.categorie} onChange={(e) => maj({ categorie: e.target.value })}>
              {options.categories.map((c) => <option key={c.label} value={c.label}>{c.label}</option>)}
            </select>
            {s?.fournisseur?.categorieHabituelle && s.fournisseur.categorieHabituelle !== f.categorie && (
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => maj({ categorie: s.fournisseur?.categorieHabituelle ?? f.categorie })}>
                Habituel chez ce fournisseur : {s.fournisseur.categorieHabituelle}
              </button>
            )}
            {aide("categorie")}
          </div>

          <div className="space-y-1">
            <Label htmlFor="scan-st">Sous-total</Label>
            <Input id="scan-st" inputMode="decimal" value={f.sousTotal} onChange={(e) => maj({ sousTotal: e.target.value })} className={cn("tabular-nums", cls("sousTotal"))} />
            {aide("sousTotal")}
          </div>
          <div className="space-y-1">
            <Label htmlFor="scan-pourboire">Pourboire</Label>
            <Input id="scan-pourboire" inputMode="decimal" value={f.pourboire} onChange={(e) => maj({ pourboire: e.target.value })} className={cn("tabular-nums", cls("pourboire"))} />
            {aide("pourboire")}
          </div>
          <div className="space-y-1">
            <Label htmlFor="scan-tps">TPS (exacte du reçu)</Label>
            <Input id="scan-tps" inputMode="decimal" value={f.tps} onChange={(e) => maj({ tps: e.target.value })} className={cn("tabular-nums", cls("tps"))} />
            {aide("tps")}
          </div>
          <div className="space-y-1">
            <Label htmlFor="scan-tvq">TVQ (exacte du reçu)</Label>
            <Input id="scan-tvq" inputMode="decimal" value={f.tvq} onChange={(e) => maj({ tvq: e.target.value })} className={cn("tabular-nums", cls("tvq"))} />
            {aide("tvq")}
          </div>
        </div>

        {/* Total */}
        <div className={cn("space-y-2 rounded-md border p-3", cls("total"))}>
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Total</span>
            <span className="text-2xl font-bold tabular-nums">{formatCAD(total)}</span>
          </div>
          {totalLu != null && !totalLuEcart && <p className="text-xs text-success">Concorde avec le total lu sur le reçu.</p>}
          {totalLu != null && totalLuEcart && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-warning">
              <span>Le reçu dit {formatCAD(totalLu)}. C&apos;est le total payé?</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const d = deduireTaxes(totalLu - lireMontant(f.pourboire));
                  maj({ sousTotal: String(d.ht), tps: String(d.tps), tvq: String(d.tvq) });
                }}
              >
                Oui : recalculer les taxes depuis {formatCAD(totalLu)}
              </Button>
            </div>
          )}
          {lireMontant(f.tps) === 0 && lireMontant(f.tvq) === 0 && total > 0 && (
            <button
              type="button"
              onClick={() => {
                const d = deduireTaxes(total - lireMontant(f.pourboire));
                maj({ sousTotal: String(d.ht), tps: String(d.tps), tvq: String(d.tvq) });
              }}
              className="w-full rounded-md border border-dashed border-primary/40 px-3 py-2 text-sm text-primary transition-colors hover:bg-primary/5"
            >
              Ce montant est taxes incluses → déduire la TPS et la TVQ
            </button>
          )}
          {aide("total")}
        </div>

        {/* Payé par + relevé */}
        {payee && (
          <div className="space-y-2">
            <Label htmlFor="scan-banque">Payé par</Label>
            {options.banques.length > 15 ? (
              <ListeCherchable
                id="scan-banque"
                value={f.compteBanqueId}
                onChange={(v) => maj({ compteBanqueId: v, relier: false })}
                options={options.banques.map((b) => ({ valeur: b.id, libelle: `${b.numero} · ${b.nom}` }))}
              />
            ) : (
              <select id="scan-banque" className={selectCls} value={f.compteBanqueId} onChange={(e) => maj({ compteBanqueId: e.target.value, relier: false })}>
                <option value="">— Choisir —</option>
                {options.banques.map((b) => <option key={b.id} value={b.id}>{b.numero} · {b.nom}</option>)}
              </select>
            )}
            {l?.carteFin && <p className="text-xs text-muted-foreground">Carte se terminant par {l.carteFin} sur le reçu.</p>}
            {l?.montantPayeCarte != null && l.total != null && Math.abs(l.montantPayeCarte - l.total) > 0.02 && (
              <p className="text-xs text-muted-foreground">Coupon de carte : {formatCAD(l.montantPayeCarte)} payé sur {formatCAD(l.total)}.</p>
            )}
            {transactions.length > 0 && (
              <div className="space-y-1 rounded-md border p-2">
                <p className="text-sm font-medium">Au relevé bancaire</p>
                {transactions.map((t) => (
                  <label key={t.transactionId} className="flex cursor-pointer items-start gap-2 rounded-sm px-1 py-1 text-sm hover:bg-muted/60">
                    <input
                      type="radio"
                      name="scan-transaction"
                      className="mt-1"
                      checked={f.relier && f.transactionId === t.transactionId}
                      onChange={() => maj({ transactionId: t.transactionId, relier: true, compteBanqueId: t.compteBanqueId })}
                    />
                    <span className="min-w-0">
                      <span className="block truncate">{formatJour(t.date)} · {t.description}</span>
                      <span className="block text-xs text-muted-foreground">
                        {formatCAD(Math.abs(t.montant))} · {t.compteNom}{t.unique ? " · seule correspondance" : ""}
                      </span>
                    </span>
                  </label>
                ))}
                <label className="flex cursor-pointer items-center gap-2 px-1 py-1 text-sm text-muted-foreground">
                  <input type="radio" name="scan-transaction" checked={!f.relier} onChange={() => maj({ relier: false })} />
                  Ne pas relier au relevé
                </label>
              </div>
            )}
          </div>
        )}

        {/* Projet */}
        <div className="space-y-2">
          <Label htmlFor="scan-projet">
            Projet / chantier{projetExige(f.categorie, options.categories) && f.repartition.length < 2 ? " (requis pour cette catégorie)" : ""}
          </Label>
          <ListeCherchable
            id="scan-projet"
            value={f.fraisGeneraux ? "" : f.projectId}
            onChange={(v) => maj({ projectId: v, fraisGeneraux: false })}
            vide="Aucun projet"
            disabled={f.fraisGeneraux}
            options={projetsOptions}
          />
          {s && s.projets.length > 0 && !f.fraisGeneraux && (
            <div className="flex flex-wrap gap-2">
              {s.projets.map((p) => (
                <button
                  key={p.projectId}
                  type="button"
                  onClick={() => maj({ projectId: p.projectId })}
                  className={cn("rounded-full border px-3 py-1 text-left text-xs", f.projectId === p.projectId ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted")}
                  title={p.raison}
                >
                  {p.nom} <span className="text-muted-foreground">· {p.raison}</span>
                </button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={f.fraisGeneraux} onCheckedChange={(v) => maj({ fraisGeneraux: v === true })} />
            Frais généraux (aucun chantier)
          </label>
        </div>

        <Repartition f={f} options={options} lignes={l?.lignes ?? []} onChange={(repartition) => maj({ repartition })} />

        {/* Véhicule */}
        {(options.vehicules.length > 0 || montrerLitres) && (
          <div className="grid gap-3 sm:grid-cols-3">
            {options.vehicules.length > 0 && (
              <div className="space-y-1">
                <Label htmlFor="scan-vehicule" className={l?.vehiculeSuggere ? "text-primary" : undefined}>
                  Véhicule {l?.vehiculeSuggere ? "(reçu carburant / entretien)" : "(facultatif)"}
                </Label>
                <select
                  id="scan-vehicule"
                  className={cn(selectCls, l?.vehiculeSuggere && !f.vehicleId && "border-primary")}
                  value={f.vehicleId}
                  onChange={(e) => {
                    const v = options.vehicules.find((x) => x.id === e.target.value);
                    maj({ vehicleId: e.target.value, odometre: !f.odometre && v?.odometre != null ? String(v.odometre) : f.odometre });
                  }}
                >
                  <option value="">Aucun</option>
                  {options.vehicules.map((v) => <option key={v.id} value={v.id}>{v.nom}</option>)}
                </select>
              </div>
            )}
            {f.vehicleId && (
              <div className="space-y-1">
                <Label htmlFor="scan-odo">Odomètre (km)</Label>
                <Input id="scan-odo" inputMode="numeric" value={f.odometre} onChange={(e) => maj({ odometre: e.target.value })} />
              </div>
            )}
            {montrerLitres && (
              <div className="space-y-1">
                <Label htmlFor="scan-litres">Litres</Label>
                <Input id="scan-litres" inputMode="decimal" value={f.litres} onChange={(e) => maj({ litres: e.target.value })} />
              </div>
            )}
          </div>
        )}

        <div className="space-y-1">
          <Label htmlFor="scan-description">Description</Label>
          <Input id="scan-description" value={f.description} onChange={(e) => maj({ description: e.target.value })} />
        </div>

        {problemes.length > 0 && (
          <Encadre ton="warning" titre="À corriger avant d'enregistrer" annonce>
            <ul className="list-disc space-y-0.5 pl-4">
              {problemes.map((p) => <li key={p}>{p}</li>)}
            </ul>
          </Encadre>
        )}
        {erreurServeur && (
          <Encadre ton="destructive" titre="Enregistrement refusé" annonce>
            <p className="whitespace-pre-line">{erreurServeur}</p>
          </Encadre>
        )}

        <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:flex-wrap sm:items-center">
          <Button type="submit" size="lg" disabled={saving} className="sm:flex-1">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {saving ? "Enregistrement…" : `${payee ? "Enregistrer la dépense" : "Enregistrer la facture à payer"}${restants > 0 ? " et passer au suivant" : ""}`}
          </Button>
          <div className="flex flex-wrap gap-2">
            {vue.documentId && (
              <Button type="button" variant="outline" onClick={relire} disabled={saving}>
                <RotateCcw className="h-4 w-4" /> Relire
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={rejeter} disabled={saving}>
              <Trash2 className="h-4 w-4" /> Rejeter
            </Button>
          </div>
        </div>
        <p className="hidden text-xs text-muted-foreground lg:block">Entrée = enregistrer{restants > 0 ? " et ouvrir le reçu suivant" : ""}.</p>
      </form>
    </div>
  );
}

/** Ce que l'IA a lu de plus que les champs du formulaire (gardé dans le CRM avec la dépense). */
function DetailsLus({ vue }: { vue: RecuScanVue }) {
  const l = vue.lecture;
  if (!l) return null;
  const infos: [string, string | null][] = [
    ["Paiement", l.modePaiement ? (MODES_PAIEMENT[l.modePaiement] ?? l.modePaiement) : null],
    ["Carte", l.carteFin ? `•••• ${l.carteFin}` : null],
    ["Payé par carte", l.montantPayeCarte != null ? formatCAD(l.montantPayeCarte) : null],
    ["Bon de commande", l.bonCommande],
    ["Chantier sur la facture", l.chantierIndique],
    ["Succursale", l.adresseFournisseur],
    ["Conditions", l.conditions],
    ["N° TPS", l.numeroTps],
    ["N° TVQ", l.numeroTvq],
    ["Litres", l.litres != null ? String(l.litres) : null],
    ["Lu par", l.modele],
  ];
  const presents = infos.filter(([, v]) => v);
  if (presents.length === 0 && l.lignes.length === 0) return null;
  return (
    <details className="rounded-md border p-3 text-sm" open={l.lignes.length > 0 && l.lignes.length <= 6}>
      <summary className="flex cursor-pointer items-center gap-2 font-medium">
        <Sparkles className="h-4 w-4 text-primary" /> Lu sur le reçu
      </summary>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {presents.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {l.lignes.length > 0 && (
        <ul className="mt-3 divide-y border-t">
          {l.lignes.map((x, i) => (
            <li key={i} className="flex items-start justify-between gap-3 py-1.5">
              <span className="min-w-0">
                <span className="block break-words">{x.description}</span>
                {(x.quantite != null || x.categorie) && (
                  <span className="block text-xs text-muted-foreground">
                    {x.quantite != null ? `${x.quantite} × ${x.prixUnitaire != null ? formatCAD(x.prixUnitaire) : "?"}` : ""}
                    {x.quantite != null && x.categorie ? " · " : ""}
                    {x.categorie ?? ""}
                  </span>
                )}
              </span>
              <span className="shrink-0 tabular-nums">{formatCAD(x.montant)}</span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
