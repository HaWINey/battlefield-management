"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CheckCircle2, ClipboardCheck, Copy, FileDown, FileSpreadsheet, Link2, Loader2, Ruler, Scissors, Undo2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Encadre } from "@/components/ui/encadre";
import { CLE_UNITE_MEMORISEE, uniteDepuisMemoire, type UniteAffichage } from "@/lib/fiches/unites";
import { texteQuantite, type QuantitesFiche } from "@/lib/fiches/aval/quantites";
import { libelleStock, type ResultatCoupe } from "@/lib/fiches/aval/liste-coupe";
import type { ResultatControle } from "@/lib/fiches/aval/controle-installation";
import type { LienPartage } from "@/lib/fichiers/partage";
import {
  creerLienReleve, exporterDxfFiche, exporterPdfReleve, exporterTableurFiche, lancerControleInstallation, lireListeCoupe,
  lireQuantitesFiche, listerLiensReleve, marquerReleveTermine, revoquerLienReleve,
} from "../../sorties-actions";

/**
 * Panneau « Sorties » d'une fiche (plan mesures-reekon §§ 10 et 12) : gros boutons (56 px) pour le chantier et le
 * bureau. Exports téléchargés directement (rien de stocké), lien de partage sans infos du client, quantités, liste
 * de coupe, contrôle à l'installation depuis les mesures prises au ruban aujourd'hui, relevé terminé.
 */
export interface PanneauSortiesProps {
  ficheId: string;
  /** Relevé déjà marqué terminé (FichePiece.releveTermineLe non nul). */
  releveTermine: boolean;
  /** La fiche vient d'un lead : « relevé terminé » le fait passer à « Soumission à faire ». */
  aUnLead: boolean;
}

const GROS = "h-14 min-h-14 w-full justify-start gap-3 rounded-xl px-4 text-base";

function telecharger(nom: string, mime: string, base64: string) {
  const octets = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([octets], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function uniteMemorisee(): UniteAffichage {
  try { return uniteDepuisMemoire(window.localStorage.getItem(CLE_UNITE_MEMORISEE)); } catch { return "cm"; }
}

const debutDuJour = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };

export function PanneauSorties({ ficheId, releveTermine, aUnLead }: PanneauSortiesProps) {
  const [enCours, setEnCours] = useState<string | null>(null);
  const [, demarrer] = useTransition();
  const [termine, setTermine] = useState(releveTermine);
  const [quantites, setQuantites] = useState<QuantitesFiche | null>(null);
  const [coupe, setCoupe] = useState<ResultatCoupe | null>(null);
  const [controle, setControle] = useState<ResultatControle | null>(null);
  const [liens, setLiens] = useState<LienPartage[] | null>(null);

  async function faire(cle: string, f: () => Promise<void>) {
    if (enCours) return;
    setEnCours(cle);
    try { await f(); } catch { toast.error("Erreur inattendue. Réessayez."); } finally { setEnCours(null); }
  }

  const exporter = (cle: string, appel: () => Promise<{ ok: boolean; error?: string; nom?: string; mime?: string; base64?: string }>) => faire(cle, async () => {
    const r = await appel();
    if (!r.ok || !r.base64 || !r.nom || !r.mime) { toast.error(r.error ?? "Export impossible."); return; }
    telecharger(r.nom, r.mime, r.base64);
  });

  const icone = (cle: string, I: typeof FileDown) => (enCours === cle ? <Loader2 className="animate-spin" /> : <I />);

  async function chargerLiens() {
    const r = await listerLiensReleve(ficheId);
    if (r.ok) setLiens(r.liens ?? []);
  }

  return (
    <Card data-panneau-sorties>
      <CardHeader className="pb-2"><CardTitle className="text-lg">Sorties du relevé</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        {/* Exports */}
        <section className="grid gap-2 sm:grid-cols-2">
          <Button className={GROS} disabled={!!enCours} onClick={() => exporter("pdf", () => exporterPdfReleve(ficheId, { unite: uniteMemorisee() }))}>{icone("pdf", FileDown)} PDF du relevé</Button>
          <Button className={GROS} variant="outline" disabled={!!enCours} onClick={() => exporter("pdf-neutre", () => exporterPdfReleve(ficheId, { unite: uniteMemorisee(), sansClient: true }))}>{icone("pdf-neutre", FileDown)} PDF sans infos du client</Button>
          <Button className={GROS} variant="outline" disabled={!!enCours} onClick={() => exporter("dxf", () => exporterDxfFiche(ficheId, { sansClient: true }))}>{icone("dxf", Ruler)} Plan DXF (AutoCAD)</Button>
          <Button className={GROS} variant="outline" disabled={!!enCours} onClick={() => exporter("xlsx", () => exporterTableurFiche(ficheId, { format: "xlsx" }))}>{icone("xlsx", FileSpreadsheet)} Classeur Excel</Button>
          <Button className={GROS} variant="outline" disabled={!!enCours} onClick={() => exporter("csv", () => exporterTableurFiche(ficheId, { format: "csv", table: "murs" }))}>{icone("csv", FileSpreadsheet)} CSV des murs</Button>
          <Button className={GROS} variant="outline" disabled={!!enCours} onClick={() => exporter("csv-j", () => exporterTableurFiche(ficheId, { format: "csv", table: "journal" }))}>{icone("csv-j", FileSpreadsheet)} CSV du journal des mesures</Button>
        </section>

        {/* Lien de partage sans infos du client */}
        <section className="space-y-2">
          <Button className={GROS} variant="secondary" disabled={!!enCours} onClick={() => faire("lien", async () => {
            const r = await creerLienReleve(ficheId, { jours: 30, unite: uniteMemorisee() });
            if (!r.ok || !r.url) { toast.error(r.error ?? "Lien impossible."); return; }
            await navigator.clipboard?.writeText(r.url).catch(() => undefined);
            toast.success("Lien créé et copié (30 jours, sans infos du client).");
            await chargerLiens();
          })}>{icone("lien", Link2)} Lien de partage sans infos du client</Button>
          {liens === null ? (
            <Button variant="link" className="h-auto px-0" onClick={() => demarrer(() => { void chargerLiens(); })}>Voir les liens actifs</Button>
          ) : liens.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun lien actif.</p>
          ) : (
            <ul className="space-y-2">
              {liens.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{l.url}</span>
                  <span className={l.expire ? "text-warning" : "text-muted-foreground"}>{l.expire ? "expiré" : l.expireLe ? `jusqu'au ${l.expireLe.slice(0, 10)}` : "sans fin"} · {l.vues} vue{l.vues > 1 ? "s" : ""}</span>
                  <Button size="sm" variant="outline" className="min-h-14 sm:min-h-0" onClick={() => navigator.clipboard?.writeText(l.url).then(() => toast.success("Lien copié."))}><Copy /> Copier</Button>
                  <Button size="sm" variant="outline" className="min-h-14 text-destructive sm:min-h-0" onClick={() => faire(`rev-${l.id}`, async () => {
                    const r = await revoquerLienReleve(l.id);
                    if (!r.ok) { toast.error(r.error ?? "Révocation impossible."); return; }
                    toast.success("Lien coupé.");
                    await chargerLiens();
                  })}><XCircle /> Couper</Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Aval : quantités, liste de coupe, contrôle à l'installation */}
        <section className="grid gap-2 sm:grid-cols-3">
          <Button className={GROS} variant="outline" disabled={!!enCours} onClick={() => faire("q", async () => {
            const r = await lireQuantitesFiche(ficheId);
            if (!r.ok || !r.quantites) { toast.error(r.error ?? "Quantités impossibles."); return; }
            setQuantites(r.quantites);
          })}>{icone("q", Ruler)} Quantités</Button>
          <Button className={GROS} variant="outline" disabled={!!enCours} onClick={() => faire("coupe", async () => {
            const r = await lireListeCoupe(ficheId);
            if (!r.ok || !r.coupe) { toast.error(r.error ?? "Liste de coupe impossible."); return; }
            setCoupe(r.coupe);
          })}>{icone("coupe", Scissors)} Liste de coupe</Button>
          <Button className={GROS} variant="outline" disabled={!!enCours} onClick={() => faire("ctl", async () => {
            const r = await lancerControleInstallation(ficheId, { depuisJournalLe: debutDuJour(), nom: "Contrôle du jour" });
            if (!r.ok || !r.controle) { toast.error(r.error ?? "Contrôle impossible : prenez d'abord les mesures au ruban."); return; }
            setControle(r.controle);
          })}>{icone("ctl", ClipboardCheck)} Contrôle à l&apos;installation</Button>
        </section>

        {quantites && (
          <div className="space-y-1 rounded-lg border p-3 text-sm" data-sorties-quantites>
            <p className="font-semibold">Note de confiance du relevé : {quantites.noteReleve === null ? "non calculée" : `${quantites.noteReleve} %`}</p>
            <ul className="space-y-0.5">
              {Object.values(quantites.totaux).map((q, i) => (
                <li key={i} className={q!.etat === "MESUREE" ? "" : "text-warning"}>{texteQuantite(q!)}</li>
              ))}
            </ul>
            {quantites.manques.length > 0 && <p className="text-muted-foreground">À mesurer : {quantites.manques.join(" ; ")}.</p>}
          </div>
        )}

        {coupe && (
          <div className="space-y-1 rounded-lg border p-3 text-sm" data-sorties-coupe>
            <p className="font-semibold">
              À acheter : {coupe.parStock.map((s) => `${s.nombre} × ${libelleStock(s.stockMm)}`).join(", ") || "rien"} · rendement {String(coupe.rendementPct).replace(".", ",")} %
            </p>
            <ol className="list-decimal space-y-0.5 pl-5">
              {coupe.barres.map((b, i) => (
                <li key={i}>
                  {libelleStock(b.stockMm)} : {b.coupes.map((c) => `${c.libelle} ${c.longueurMm} mm${c.onglets ? ` (${c.onglets} onglet${c.onglets > 1 ? "s" : ""})` : ""}`).join(" + ")}
                  {b.chuteMm > 0 && <span className="text-muted-foreground"> · chute {b.chuteMm} mm{b.chuteUtile ? " (à garder)" : ""}</span>}
                </li>
              ))}
            </ol>
            {coupe.erreurs.map((e, i) => <p key={i} className="text-destructive">{e}</p>)}
          </div>
        )}

        {controle && (
          <Encadre ton={controle.verdict === "CONFORME" ? "success" : controle.verdict === "A_AJUSTER" ? "destructive" : "warning"} titre={controle.resume}>
            <ul className="space-y-0.5">
              {controle.lignes.map((l) => (
                <li key={l.cible}>
                  {l.libelle} : {l.mesureMm} mm{l.referenceMm !== null ? ` (plan ${l.referenceMm} mm, écart ${l.ecartMm! > 0 ? "+" : ""}${l.ecartMm} mm)` : " (rien à comparer)"}
                </li>
              ))}
            </ul>
          </Encadre>
        )}

        {/* Relevé terminé */}
        <section>
          <Button className={GROS} variant={termine ? "outline" : "default"} disabled={!!enCours} onClick={() => faire("fin", async () => {
            const r = await marquerReleveTermine(ficheId, !termine);
            if (!r.ok) { toast.error(r.error ?? "Impossible."); return; }
            setTermine(!termine);
            toast.success(!termine ? (r.etapeChangee ? "Relevé terminé. Le lead passe à « Soumission à faire »." : "Relevé terminé.") : "Relevé rouvert.");
          })}>
            {enCours === "fin" ? <Loader2 className="animate-spin" /> : termine ? <Undo2 /> : <CheckCircle2 />}
            {termine ? "Rouvrir le relevé" : aUnLead ? "Relevé terminé : passer à la soumission" : "Relevé terminé"}
          </Button>
          {termine && <p className="mt-1 text-sm text-success">Relevé terminé : sa copie sert de référence au contrôle à l&apos;installation.</p>}
        </section>
      </CardContent>
    </Card>
  );
}
