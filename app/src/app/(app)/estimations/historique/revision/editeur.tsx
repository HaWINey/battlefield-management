"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Download, Eye, Keyboard, Plus, RotateCcw, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ISSUES, LIBELLE_ISSUE, LIBELLE_NATURE, NATURES, TYPES_PIECE, arrondi2, ligneDeAlerte, nombreFr, texteNombre, type Correction,
} from "@/lib/historique/revision";
import { corrigerDocumentAction, deciderDocumentAction, marquerVersionAction } from "../actions";
import { supprimerDocumentAction } from "../actions-donnees";
import { STATUT_DOC, TYPE_DOC } from "../libelles";
import type { DocumentUI, NavigationUI, PieceUI } from "./types";
import { confirmer, demander } from "@/components/ui/confirmation";

/** Champs numériques gardés en TEXTE pendant la saisie (« 12,50 ») ; convertis à l'enregistrement. */
type Num = string;
interface LigneEtat { cle: string; id?: string; description: string; quantite: Num; unite: string; prixUnitaire: Num; montant: Num; nature: string; categorie: string; groupe: string; heures: Num; taux: Num; confiance: number | null; corriges: string[]; origine: Record<string, unknown> | null }
interface PieceEtat { id: string; typeDocument: string; date: string; numero: string; ville: string; region: string; typeSoumission: string; categorie: string; sousTotal: Num; tps: Num; tvq: Num; total: Num; acompte: Num; issue: string; fournisseur: string; lignes: LigneEtat[] }
interface ObsEtat { id: string; tache: string; quantite: Num; unite: string; heuresPersonne: Num; date: string }

const t = (v: string | null | undefined) => v ?? "";
let compteur = 0;
const nouvelleCle = () => `n${++compteur}`;

function etatInitial(doc: DocumentUI): { pieces: PieceEtat[]; observations: ObsEtat[] } {
  return {
    pieces: doc.pieces.map((p) => ({
      id: p.id, typeDocument: p.typeDocument, date: t(p.date), numero: t(p.numero), ville: t(p.ville), region: t(p.region), typeSoumission: t(p.typeSoumission),
      categorie: t(p.categorie), sousTotal: texteNombre(p.sousTotal), tps: texteNombre(p.tps), tvq: texteNombre(p.tvq), total: texteNombre(p.total),
      acompte: texteNombre(p.acompte), issue: p.issue, fournisseur: t(p.fournisseur),
      lignes: p.lignes.map((l) => ({
        cle: l.id, id: l.id, description: l.description, quantite: texteNombre(l.quantite), unite: t(l.unite), prixUnitaire: texteNombre(l.prixUnitaire),
        montant: texteNombre(l.montant), nature: l.nature, categorie: t(l.categorie), groupe: t(l.groupe), heures: texteNombre(l.heures), taux: texteNombre(l.taux),
        confiance: l.confiance, corriges: l.corriges, origine: l.origine,
      })),
    })),
    observations: doc.observations.map((o) => ({ id: o.id, tache: o.tache, quantite: texteNombre(o.quantite), unite: t(o.unite), heuresPersonne: texteNombre(o.heuresPersonne), date: t(o.date) })),
  };
}

/** Formulaire → correction (null + message si un nombre est illisible). */
function versCorrection(doc: DocumentUI, pieces: PieceEtat[], observations: ObsEtat[]): { correction: Correction } | { erreur: string } {
  let erreur: string | null = null;
  const nb = (v: Num, champ: string) => {
    const x = nombreFr(v);
    if (x !== null && Number.isNaN(x)) erreur ??= `Nombre illisible (${champ}) : « ${v} ».`;
    return x === null || Number.isNaN(x) ? null : x;
  };
  const s = (v: string) => (v.trim() ? v.trim() : null);
  const correction: Correction = {
    documentId: doc.id,
    version: doc.version,
    pieces: pieces.map((p) => ({
      id: p.id, typeDocument: p.typeDocument as Correction["pieces"][number]["typeDocument"], date: s(p.date), numero: s(p.numero), ville: s(p.ville),
      region: s(p.region)?.toUpperCase() ?? null, typeSoumission: s(p.typeSoumission), categorie: s(p.categorie),
      sousTotal: nb(p.sousTotal, "sous-total"), tps: nb(p.tps, "TPS"), tvq: nb(p.tvq, "TVQ"), total: nb(p.total, "total"), acompte: nb(p.acompte, "acompte"),
      issue: p.issue as Correction["pieces"][number]["issue"], fournisseur: s(p.fournisseur),
      lignes: p.lignes.map((l, i) => ({
        id: l.id, description: l.description.trim() || `Ligne ${i + 1}`, quantite: nb(l.quantite, `ligne ${i + 1}, quantité`), unite: s(l.unite),
        prixUnitaire: nb(l.prixUnitaire, `ligne ${i + 1}, prix`), montant: nb(l.montant, `ligne ${i + 1}, montant`),
        nature: l.nature as Correction["pieces"][number]["lignes"][number]["nature"], categorie: s(l.categorie), groupe: s(l.groupe),
        heures: nb(l.heures, `ligne ${i + 1}, heures`), taux: nb(l.taux, `ligne ${i + 1}, taux`),
      })),
    })),
    observations: observations.map((o) => ({
      id: o.id, tache: o.tache.trim() || "Tâche", quantite: nb(o.quantite, "quantité réalisée"), unite: s(o.unite), heuresPersonne: nb(o.heuresPersonne, "heures"), date: s(o.date),
    })),
  };
  return erreur ? { erreur } : { correction };
}

const champ = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70";
const etiquette = "text-2xs font-medium uppercase tracking-wide text-muted-foreground";

function Champ({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={cn("flex min-w-0 flex-col gap-1", className)}><span className={etiquette}>{label}</span>{children}</label>;
}

/** Revue d'un document : aperçu de l'original et données extraites côte à côte, corrections, décision, raccourcis clavier. */
export function EditeurRevision({ doc, navigation, lectureSeule }: { doc: DocumentUI; navigation: NavigationUI; lectureSeule: boolean }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const initial = useMemo(() => etatInitial(doc), [doc]);
  const [pieces, setPieces] = useState(initial.pieces);
  const [observations, setObservations] = useState(initial.observations);
  const [modifie, setModifie] = useState(false);
  const [aide, setAide] = useState(false);
  const [apercuOuvert, setApercuOuvert] = useState(false);
  const modifiable = !lectureSeule && doc.statut === "A_REVISER";
  const urlDoc = (id: string) => `/estimations/historique/revision/${id}${navigation.requete}`;
  const urlFile = `/estimations/historique/revision${navigation.requete}`;
  const original = `/api/historique/documents/${doc.id}/original`;

  const majPiece = (pi: number, champ: keyof PieceEtat, v: string) => {
    setModifie(true);
    setPieces((ps) => ps.map((p, i) => (i === pi ? { ...p, [champ]: v } : p)));
  };
  const majLigne = (pi: number, li: number, champ: keyof LigneEtat, v: string) => {
    setModifie(true);
    setPieces((ps) => ps.map((p, i) => {
      if (i !== pi) return p;
      return {
        ...p,
        lignes: p.lignes.map((l, j) => {
          if (j !== li) return l;
          const n = { ...l, [champ]: v };
          // Quantité ou prix changé : le montant suit s'il était vide ou cohérent avec les anciennes valeurs.
          if (champ === "quantite" || champ === "prixUnitaire") {
            const [q0, p0, m0] = [nombreFr(l.quantite), nombreFr(l.prixUnitaire), nombreFr(l.montant)];
            const [q1, p1] = [nombreFr(n.quantite), nombreFr(n.prixUnitaire)];
            const coherent = m0 === null || (q0 !== null && p0 !== null && Math.abs(q0 * p0 - m0) <= Math.max(1, Math.abs(m0) * 0.005));
            if (coherent && q1 !== null && p1 !== null && !Number.isNaN(q1) && !Number.isNaN(p1)) n.montant = texteNombre(arrondi2(q1 * p1));
          }
          return n;
        }),
      };
    }));
  };
  const ajouterLigne = (pi: number) => {
    setModifie(true);
    setPieces((ps) => ps.map((p, i) => (i === pi ? { ...p, lignes: [...p.lignes, { cle: nouvelleCle(), description: "", quantite: "", unite: "", prixUnitaire: "", montant: "", nature: "INCONNUE", categorie: "", groupe: "", heures: "", taux: "", confiance: null, corriges: [], origine: null }] } : p)));
  };
  const retirerLigne = (pi: number, li: number) => {
    setModifie(true);
    setPieces((ps) => ps.map((p, i) => (i === pi ? { ...p, lignes: p.lignes.filter((_, j) => j !== li) } : p)));
  };
  const majObs = (oi: number, champ: keyof ObsEtat, v: string) => {
    setModifie(true);
    setObservations((os) => os.map((o, i) => (i === oi ? { ...o, [champ]: v } : o)));
  };

  /** Enregistre ; renvoie vrai si c'est fait (ou s'il n'y avait rien à enregistrer). */
  const enregistrer = useCallback(async (): Promise<boolean> => {
    if (!modifie) return true;
    const r = versCorrection(doc, pieces, observations);
    if ("erreur" in r) { toast.error(r.erreur); return false; }
    const res = await corrigerDocumentAction(r.correction);
    if (!res.ok) { toast.error(res.error ?? "Erreur"); return false; }
    setModifie(false);
    toast.success(res.nbAlertes ? `Corrections enregistrées : ${res.nbAlertes} alerte(s) restante(s).` : "Corrections enregistrées : plus aucune alerte.");
    return true;
  }, [doc, modifie, observations, pieces]);

  const decider = useCallback(async (decision: "VALIDE" | "REJETE" | "A_REVOIR") => {
    if (lectureSeule || enCours) return;
    let note: string | null = null;
    if (decision === "A_REVOIR") {
      const n = await demander({ titre: "Pourquoi le revoir ?", libelle: "Note pour la personne qui reprendra", aide: "Facultative.", valeur: doc.noteRevision ?? "", action: "Marquer à revoir" });
      if (n === null) return;
      note = n;
    }
    if (decision === "REJETE" && !(await confirmer("Rejeter ce document ? Rien de ce qu'il contient ne comptera pour votre estimateur (il reste consultable)."))) return;
    demarrer(async () => {
      if (decision !== "A_REVOIR" && modifiable && !(await enregistrer())) return;
      const r = await deciderDocumentAction(doc.id, decision, note);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success(decision === "VALIDE" ? "Document validé." : decision === "REJETE" ? "Document rejeté." : "Document marqué à revoir.");
      if (decision === "A_REVOIR") router.refresh();
      else router.push(navigation.suivant ? urlDoc(navigation.suivant) : urlFile);
    });
  }, [lectureSeule, enCours, doc.id, doc.noteRevision, modifiable, enregistrer, navigation.suivant, router]); // eslint-disable-line react-hooks/exhaustive-deps

  const aller = useCallback(async (id: string | null) => {
    if (!id) return;
    if (modifie && !(await confirmer("Des corrections ne sont pas enregistrées. Quitter ce document quand même ?"))) return;
    router.push(urlDoc(id));
  }, [modifie, router]); // eslint-disable-line react-hooks/exhaustive-deps

  // Raccourcis : V valider, R rejeter, A à revoir, J / K suivant / précédent, Ctrl+S enregistrer, ? aide.
  const raccourcis = useRef({ decider, aller, enregistrer, navigation });
  raccourcis.current = { decider, aller, enregistrer, navigation };
  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      const r = raccourcis.current;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        if (modifiable) demarrer(async () => { await r.enregistrer(); router.refresh(); });
        return;
      }
      const cible = ev.target as HTMLElement | null;
      if (ev.ctrlKey || ev.metaKey || ev.altKey || (cible && (cible.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(cible.tagName)))) return;
      const touche = ev.key.toLowerCase();
      if (touche === "v") { ev.preventDefault(); r.decider("VALIDE"); }
      else if (touche === "r") { ev.preventDefault(); r.decider("REJETE"); }
      else if (touche === "a") { ev.preventDefault(); r.decider("A_REVOIR"); }
      else if (touche === "j") { ev.preventDefault(); r.aller(r.navigation.suivant); }
      else if (touche === "k") { ev.preventDefault(); r.aller(r.navigation.precedent); }
      else if (ev.key === "?") { ev.preventDefault(); setAide((x) => !x); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [modifiable, router]);

  // Quitter la page avec des corrections non enregistrées : le navigateur demande confirmation.
  useEffect(() => {
    if (!modifie) return;
    const avant = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avant);
    return () => window.removeEventListener("beforeunload", avant);
  }, [modifie]);

  const supprimer = async () => {
    if (!(await confirmer(`Supprimer « ${doc.nom} » ? L'original stocké et tout ce qui en a été extrait sont effacés. Irréversible.`))) return;
    demarrer(async () => {
      const r = await supprimerDocumentAction(doc.id);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      toast.success("Document supprimé.");
      router.push(navigation.suivant ? urlDoc(navigation.suivant) : urlFile);
    });
  };

  const version = (versionDeId: string | null) => demarrer(async () => {
    const r = await marquerVersionAction(doc.id, versionDeId);
    if (r.ok) { toast.success(versionDeId ? "Marqué comme ancienne version : il ne comptera pas." : "Ce document compte de nouveau."); router.refresh(); }
    else toast.error(r.error ?? "Erreur");
  });

  const apercu = (
    <div className="h-full min-h-[60dvh] overflow-hidden rounded-lg border bg-white lg:min-h-0" data-apercu-original>
      {doc.apercu === "pdf" && <iframe src={original} title={`Original : ${doc.nom}`} className="h-full min-h-[60dvh] w-full lg:min-h-0" />}
      {doc.apercu === "image" && (
        <div className="h-full overflow-auto">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={original} alt={`Original : ${doc.nom}`} className="w-full" />
        </div>
      )}
      {doc.apercu === "office" && <iframe src={`${original}?apercu=1`} title={`Original : ${doc.nom}`} sandbox="" className="h-full min-h-[60dvh] w-full lg:min-h-0" />}
      {doc.apercu === "aucun" && <p className="p-6 text-center text-sm text-muted-foreground">Pas d&apos;aperçu pour ce type de fichier : téléchargez l&apos;original.</p>}
    </div>
  );

  return (
    <div className="space-y-3" data-revision-document={doc.id}>
      {/* En-tête : document, statut, navigation, décision */}
      <header className="space-y-2 rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-base font-semibold">{doc.nom}</h1>
            <p className="text-xs text-muted-foreground">
              {TYPE_DOC[doc.typeDetecte as keyof typeof TYPE_DOC] ?? doc.typeDetecte} · <span data-statut-document={doc.statut}>{doc.aRevoir ? "À revoir" : STATUT_DOC[doc.statut as keyof typeof STATUT_DOC] ?? doc.statut}</span>
              {doc.confiance !== null && <> · confiance {Math.round(doc.confiance * 100)} %</>}
              {doc.revuPar && doc.revuLe && doc.statut !== "A_REVISER" && <> · {doc.statut === "VALIDE" ? "validé" : "rejeté"} par {doc.revuPar} le {new Date(doc.revuLe).toLocaleDateString("fr-CA")}</>}
              {doc.chemin && doc.chemin !== doc.nom && <span className="block truncate">{doc.chemin}</span>}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <Button type="button" variant="outline" size="sm" disabled={!navigation.precedent} onClick={() => aller(navigation.precedent)} aria-label="Document précédent (K)" title="Document précédent (K)"><ChevronLeft className="size-4" /></Button>
            <span className="min-w-[4.5rem] text-center text-xs tabular-nums text-muted-foreground">{navigation.position ? `${navigation.position} / ${navigation.total}` : `— / ${navigation.total}`}</span>
            <Button type="button" variant="outline" size="sm" disabled={!navigation.suivant} onClick={() => aller(navigation.suivant)} aria-label="Document suivant (J)" title="Document suivant (J)"><ChevronRight className="size-4" /></Button>
          </div>
        </div>
        {doc.aRevoir && doc.noteRevision && <p className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">Note : {doc.noteRevision}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {!lectureSeule && (
            <>
              <Button type="button" size="sm" disabled={enCours} onClick={() => decider("VALIDE")} data-action="valider"><Check className="mr-1 size-4" /> Valider <kbd className="ml-1 hidden text-xs opacity-70 sm:inline">V</kbd></Button>
              <Button type="button" size="sm" variant="outline" disabled={enCours} onClick={() => decider("REJETE")} data-action="rejeter"><X className="mr-1 size-4" /> Rejeter <kbd className="ml-1 hidden text-xs opacity-70 sm:inline">R</kbd></Button>
              <Button type="button" size="sm" variant="outline" disabled={enCours} onClick={() => decider("A_REVOIR")} data-action="a-revoir"><RotateCcw className="mr-1 size-4" /> {doc.statut === "A_REVISER" ? "À revoir" : "Rouvrir"} <kbd className="ml-1 hidden text-xs opacity-70 sm:inline">A</kbd></Button>
              {modifiable && <Button type="button" size="sm" variant="outline" disabled={enCours || !modifie} onClick={() => demarrer(async () => { if (await enregistrer()) router.refresh(); })}><Save className="mr-1 size-4" /> Enregistrer</Button>}
            </>
          )}
          <a href={`${original}?download=1`} className="inline-flex h-9 items-center rounded-md border px-3 text-sm hover:bg-muted"><Download className="mr-1 size-4" /> Original</a>
          <Button type="button" size="sm" variant="ghost" className="lg:hidden" onClick={() => setApercuOuvert((x) => !x)}><Eye className="mr-1 size-4" /> {apercuOuvert ? "Masquer l'original" : "Voir l'original"}</Button>
          <Button type="button" size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => setAide((x) => !x)} aria-expanded={aide}><Keyboard className="mr-1 size-4" /> Raccourcis</Button>
          <Button type="button" size="sm" variant="ghost" className="ml-auto text-destructive" disabled={enCours} onClick={supprimer}><Trash2 className="mr-1 size-4" /> Supprimer</Button>
        </div>
        {aide && (
          <p className="text-xs text-muted-foreground" data-aide-raccourcis>
            <kbd>V</kbd> valider · <kbd>R</kbd> rejeter · <kbd>A</kbd> à revoir · <kbd>J</kbd> suivant · <kbd>K</kbd> précédent · <kbd>Ctrl</kbd>+<kbd>S</kbd> enregistrer · <kbd>?</kbd> cette aide.
            Les lettres ne s&apos;appliquent pas pendant la saisie dans un champ.
          </p>
        )}
        {lectureSeule && <p className="text-xs text-muted-foreground">Lecture seule : la fonction n&apos;est plus incluse dans votre accès. Vos données restent consultables, exportables et supprimables.</p>}
        {!lectureSeule && doc.statut !== "A_REVISER" && <p className="text-xs text-muted-foreground">Document décidé : « Rouvrir » pour le corriger.</p>}
      </header>

      {doc.versions.length > 0 && (
        <section className="space-y-1 rounded-lg border border-sky-300 bg-sky-50 p-3 text-sm text-sky-950 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100" data-versions>
          <p className="font-medium">Versions possibles de la même soumission (même numéro, ou même ville, date et total)</p>
          <ul className="space-y-1 text-xs">
            {doc.versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-2">
                <Link href={urlDoc(v.id)} className="font-medium underline-offset-2 hover:underline">{v.nom}</Link>
                <span className="text-sky-800/80 dark:text-sky-200/80">{v.date ?? "sans date"}{v.total !== null ? ` · ${v.total.toLocaleString("fr-CA", { style: "currency", currency: "CAD" })}` : ""}{v.versionDeId === doc.id ? " · ancienne version de celui-ci" : ""}</span>
                {!lectureSeule && doc.versionDeId !== v.id && v.versionDeId !== doc.id && (
                  <button type="button" className="font-medium underline-offset-2 hover:underline" disabled={enCours} onClick={() => version(v.id)}>Celui-ci est une ancienne version de ce document</button>
                )}
              </li>
            ))}
          </ul>
          {doc.versionDeId && (
            <p className="text-xs">Ce document est marqué comme <strong>ancienne version</strong> : il ne compte pas dans vos données.
              {!lectureSeule && <> <button type="button" className="font-medium underline" disabled={enCours} onClick={() => version(null)}>Le compter de nouveau</button></>}</p>
          )}
        </section>
      )}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Original : colonne collante sur grand écran, repliable sur téléphone */}
        <div className={cn("lg:sticky lg:top-3 lg:block lg:h-[calc(100dvh-7rem)]", apercuOuvert ? "block" : "hidden")}>{apercu}</div>

        <div className="min-w-0 space-y-3">
          {pieces.map((p, pi) => (
            <Piece key={p.id} piece={p} source={doc.pieces[pi]} pi={pi} modifiable={modifiable} majPiece={majPiece} majLigne={majLigne} ajouterLigne={ajouterLigne} retirerLigne={retirerLigne} />
          ))}
          {pieces.length === 0 && <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Aucune pièce extraite pour ce document.</p>}

          {observations.length > 0 && (
            <section className="space-y-2 rounded-lg border bg-card p-3" data-observations>
              <h2 className="text-sm font-semibold">Observations de productivité (rapport ou feuille de temps)</h2>
              {observations.map((o, oi) => (
                <div key={o.id} className="grid grid-cols-2 gap-2 border-t pt-2 first:border-t-0 first:pt-0 md:grid-cols-[minmax(0,3fr)_repeat(4,minmax(0,1fr))]">
                  <Champ label="Tâche" className="col-span-2 md:col-span-1"><input className={champ} value={o.tache} disabled={!modifiable} onChange={(e) => majObs(oi, "tache", e.target.value)} /></Champ>
                  <Champ label="Quantité"><input className={champ} inputMode="decimal" value={o.quantite} disabled={!modifiable} onChange={(e) => majObs(oi, "quantite", e.target.value)} /></Champ>
                  <Champ label="Unité"><input className={champ} value={o.unite} disabled={!modifiable} onChange={(e) => majObs(oi, "unite", e.target.value)} /></Champ>
                  <Champ label="Heures-pers."><input className={champ} inputMode="decimal" value={o.heuresPersonne} disabled={!modifiable} onChange={(e) => majObs(oi, "heuresPersonne", e.target.value)} /></Champ>
                  <Champ label="Date"><input type="date" className={champ} value={o.date} disabled={!modifiable} onChange={(e) => majObs(oi, "date", e.target.value)} /></Champ>
                </div>
              ))}
            </section>
          )}
          {modifie && <p className="sticky bottom-2 rounded-md border bg-card px-3 py-2 text-xs shadow-sm">Corrections non enregistrées : <strong>Enregistrer</strong> (Ctrl+S), ou Valider, qui enregistre d&apos;abord.</p>}
        </div>
      </div>
    </div>
  );
}

function Piece({ piece: p, source, pi, modifiable, majPiece, majLigne, ajouterLigne, retirerLigne }: {
  piece: PieceEtat; source: PieceUI; pi: number; modifiable: boolean;
  majPiece: (pi: number, c: keyof PieceEtat, v: string) => void;
  majLigne: (pi: number, li: number, c: keyof LigneEtat, v: string) => void;
  ajouterLigne: (pi: number) => void;
  retirerLigne: (pi: number, li: number) => void;
}) {
  const lignesEnAlerte = new Set(source.alertes.map(ligneDeAlerte).filter((x): x is number => x !== null));
  const codes = new Set(source.alertes.map((a) => a.code));
  const alerteChamp = (c: string[]) => (c.some((x) => codes.has(x)) ? "border-amber-500 ring-1 ring-amber-400" : "");
  const facture = p.typeDocument === "FACTURE_FOURNISSEUR" || p.typeDocument === "LISTE_PRIX";
  return (
    <section className="space-y-3 rounded-lg border bg-card p-3" data-piece={p.id}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">{source.groupe ? `Pièce : ${source.groupe}` : `Pièce ${pi + 1}`}</h2>
        <span className="rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">{source.source === "IA" ? "Extrait par l'IA" : source.source === "CODE" ? "Lu en code" : "Corrigé à la main"}</span>
        {source.validePar && source.valideLe && <span className="text-xs text-emerald-700 dark:text-emerald-300">Validée par {source.validePar} le {new Date(source.valideLe).toLocaleDateString("fr-CA")}</span>}
      </div>
      {source.alertes.length > 0 && (
        <ul className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-alertes>
          {source.alertes.map((a, i) => <li key={i} className="flex gap-1.5" data-alerte={a.code}><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {a.message}</li>)}
        </ul>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
        <Champ label="Type">
          <select className={champ} value={p.typeDocument} disabled={!modifiable} onChange={(e) => majPiece(pi, "typeDocument", e.target.value)}>
            {TYPES_PIECE.map((x) => <option key={x} value={x}>{TYPE_DOC[x]}</option>)}
          </select>
        </Champ>
        <Champ label="Date"><input type="date" className={cn(champ, alerteChamp(["DATE_FUTURE", "DATE_ANCIENNE", "DATE_ILLISIBLE"]))} value={p.date} disabled={!modifiable} onChange={(e) => majPiece(pi, "date", e.target.value)} /></Champ>
        <Champ label="Numéro"><input className={champ} value={p.numero} disabled={!modifiable} onChange={(e) => majPiece(pi, "numero", e.target.value)} /></Champ>
        <Champ label="Ville"><input className={champ} value={p.ville} disabled={!modifiable} onChange={(e) => majPiece(pi, "ville", e.target.value)} /></Champ>
        <Champ label="Région (3 car.)"><input className={champ} value={p.region} maxLength={3} placeholder="G1V" disabled={!modifiable} onChange={(e) => majPiece(pi, "region", e.target.value.toUpperCase())} /></Champ>
        {facture
          ? <Champ label="Fournisseur"><input className={champ} value={p.fournisseur} disabled={!modifiable} onChange={(e) => majPiece(pi, "fournisseur", e.target.value)} /></Champ>
          : (
            <Champ label="Issue">
              <select className={champ} value={p.issue} disabled={!modifiable} onChange={(e) => majPiece(pi, "issue", e.target.value)}>
                {ISSUES.map((x) => <option key={x} value={x}>{LIBELLE_ISSUE[x]}</option>)}
              </select>
            </Champ>
          )}
        <Champ label="Catégorie de travaux"><input className={champ} value={p.categorie} disabled={!modifiable} onChange={(e) => majPiece(pi, "categorie", e.target.value)} /></Champ>
        <Champ label="Type de soumission"><input className={champ} value={p.typeSoumission} placeholder="EXTERIEUR…" disabled={!modifiable} onChange={(e) => majPiece(pi, "typeSoumission", e.target.value)} /></Champ>
        <Champ label="Sous-total"><input className={cn(champ, alerteChamp(["SOMME_LIGNES", "TOTAL"]))} inputMode="decimal" value={p.sousTotal} disabled={!modifiable} onChange={(e) => majPiece(pi, "sousTotal", e.target.value)} /></Champ>
        <Champ label="TPS"><input className={cn(champ, alerteChamp(["TPS"]))} inputMode="decimal" value={p.tps} disabled={!modifiable} onChange={(e) => majPiece(pi, "tps", e.target.value)} /></Champ>
        <Champ label="TVQ"><input className={cn(champ, alerteChamp(["TVQ"]))} inputMode="decimal" value={p.tvq} disabled={!modifiable} onChange={(e) => majPiece(pi, "tvq", e.target.value)} /></Champ>
        <Champ label="Total"><input className={cn(champ, alerteChamp(["TOTAL"]))} inputMode="decimal" value={p.total} disabled={!modifiable} onChange={(e) => majPiece(pi, "total", e.target.value)} /></Champ>
        <Champ label="Acompte"><input className={champ} inputMode="decimal" value={p.acompte} disabled={!modifiable} onChange={(e) => majPiece(pi, "acompte", e.target.value)} /></Champ>
      </div>

      <div className="space-y-2">
        <div className="hidden grid-cols-[minmax(0,3fr)_repeat(4,minmax(0,1fr))_minmax(0,1.3fr)_minmax(0,1.2fr)_2rem] gap-2 px-1 md:grid">
          {["Description", "Quantité", "Unité", "Prix unitaire", "Montant", "Nature", "Catégorie", ""].map((h) => <span key={h} className={etiquette}>{h}</span>)}
        </div>
        {p.lignes.map((l, li) => {
          const basse = l.confiance !== null && l.confiance < 0.5;
          const enAlerte = lignesEnAlerte.has(li);
          const extrait = (k: string) => (l.origine && l.corriges.includes(k) ? `Extrait : ${String(l.origine[k] ?? "vide")}` : undefined);
          return (
            <div key={l.cle} data-ligne={l.id ?? "nouvelle"}
              className={cn("grid grid-cols-2 gap-2 rounded-md border p-2 md:grid-cols-[minmax(0,3fr)_repeat(4,minmax(0,1fr))_minmax(0,1.3fr)_minmax(0,1.2fr)_2rem] md:border-0 md:p-0",
                enAlerte && "border-amber-400 bg-amber-50/60 dark:bg-amber-950/40 md:rounded md:p-1",
                basse && !enAlerte && "border-orange-300 md:bg-orange-50/50 md:dark:bg-orange-950/30 md:rounded md:p-1")}>
              <Champ label="Description" className="col-span-2 md:col-span-1 [&>span]:md:sr-only">
                <input className={champ} value={l.description} title={extrait("description")} disabled={!modifiable} onChange={(e) => majLigne(pi, li, "description", e.target.value)} />
              </Champ>
              <Champ label="Quantité" className="[&>span]:md:sr-only"><input className={cn(champ, enAlerte && "border-amber-500")} inputMode="decimal" value={l.quantite} title={extrait("quantite")} disabled={!modifiable} onChange={(e) => majLigne(pi, li, "quantite", e.target.value)} /></Champ>
              <Champ label="Unité" className="[&>span]:md:sr-only"><input className={champ} value={l.unite} title={extrait("unite")} disabled={!modifiable} onChange={(e) => majLigne(pi, li, "unite", e.target.value)} /></Champ>
              <Champ label="Prix unitaire" className="[&>span]:md:sr-only"><input className={cn(champ, enAlerte && "border-amber-500")} inputMode="decimal" value={l.prixUnitaire} title={extrait("prixUnitaire")} disabled={!modifiable} onChange={(e) => majLigne(pi, li, "prixUnitaire", e.target.value)} /></Champ>
              <Champ label="Montant" className="[&>span]:md:sr-only"><input className={cn(champ, enAlerte && "border-amber-500")} inputMode="decimal" value={l.montant} title={extrait("montant")} disabled={!modifiable} onChange={(e) => majLigne(pi, li, "montant", e.target.value)} /></Champ>
              <Champ label="Nature" className="[&>span]:md:sr-only">
                <select className={champ} value={l.nature} disabled={!modifiable} onChange={(e) => majLigne(pi, li, "nature", e.target.value)}>
                  {NATURES.map((x) => <option key={x} value={x}>{LIBELLE_NATURE[x]}</option>)}
                </select>
              </Champ>
              <Champ label="Catégorie" className="[&>span]:md:sr-only"><input className={champ} value={l.categorie} placeholder="PAVAGE…" disabled={!modifiable} onChange={(e) => majLigne(pi, li, "categorie", e.target.value)} /></Champ>
              <div className="flex items-end justify-end gap-1 md:items-center">
                {l.corriges.length > 0 && <span className="text-xs text-sky-700 md:hidden dark:text-sky-300">corrigée</span>}
                {basse && <span className="text-xs text-orange-700 md:hidden dark:text-orange-300">peu lisible</span>}
                {modifiable && (
                  <button type="button" onClick={() => retirerLigne(pi, li)} aria-label={`Retirer la ligne ${li + 1}`} title="Retirer la ligne"
                    className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 className="size-4" /></button>
                )}
              </div>
            </div>
          );
        })}
        {p.lignes.length === 0 && <p className="text-xs text-muted-foreground">Aucune ligne.</p>}
        {modifiable && <Button type="button" size="sm" variant="ghost" onClick={() => ajouterLigne(pi)}><Plus className="mr-1 size-4" /> Ajouter une ligne</Button>}
      </div>
    </section>
  );
}
