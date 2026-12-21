"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  FolderUp,
  ArrowLeft, ArrowRight, ArrowUp, Clock, Copy, Link2, Download, ExternalLink, FileQuestion, FileSpreadsheet, FileText, Film, Folder, FolderInput, FolderOpen,
  FolderPlus, FolderTree, Home, Image as ImageIcon, LayoutGrid, List, Maximize2, Menu, Music, Pencil, Search, Trash2, Upload, User, UserPlus,
  Users, X,
} from "lucide-react";
import { cn, formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CATEGORIES, LIBELLE_CATEGORIE, depotPour, lienEmplacement, lireEmplacement, type Categorie, type Depot } from "@/lib/fichiers/emplacements";
import type { Element, ElementDossier, ElementFichier, ElementSoumission, Icone, VueEmplacement } from "@/lib/fichiers/explorateur";
import { deleteDocument } from "@/lib/actions/documents";
import { fichiersAvecChemins, fichiersDeSelection } from "@/lib/upload-client";
import { useUploader, type UploadTarget } from "@/components/upload-manager";
import { chercherDestinations, classerDocuments, contenuDossier, createFolder, deleteFolder, moveFolder, renameDocument, renameFolder, shareFolder } from "./actions";
import { creerDocumentVide } from "./edition-actions";
import { creerLien, liensDe, revoquerLien } from "./partage-actions";
import type { LienPartage } from "@/lib/fichiers/partage";
import { Visionneuse } from "./visionneuse";
import { confirmer, montrerACopier } from "@/components/ui/confirmation";

/**
 * Navigateur de fichiers (client) : barre latérale, adresse cliquable, Précédent / Suivant / Parent,
 * recherche, vue grille ou liste, sélection (Ctrl / Maj), aperçu à droite, glisser-déposer
 * (fichiers → dossier ; fichiers de l'ordinateur → téléversement), « Classer dans… ».
 */

type Fichierish = ElementFichier | ElementSoumission;
const TYPE_GLISSE = "application/x-crm-fichiers";
const cleSel = (e: Element) => (e.genre === "dossier" ? `d:${e.cle}` : e.genre === "fichier" ? `f:${e.id}` : `s:${e.id}`);

const ICONES: Record<Icone, typeof Folder> = {
  client: User, lead: UserPlus, dossier: Folder, categorie: Folder, recents: Clock, "non-classes": FileQuestion, clients: Users, prospects: UserPlus, dossiers: FolderTree,
};
const COULEUR_CAT: Record<Categorie, string> = {
  SOUMISSION: "text-info", PHOTO: "text-success", FACTURE: "text-warning", RAPPORT: "text-violet-600", AUTRE: "text-muted-foreground",
};
const STATUT_DEVIS: Record<string, string> = { BROUILLON: "Brouillon", ENVOYE: "Envoyée", ACCEPTE: "Acceptée", REFUSE: "Refusée", EXPIRE: "Expirée" };

function taille(o: number | null) {
  if (o == null) return "—";
  if (o < 1024) return `${o} o`;
  if (o < 1024 * 1024) return `${Math.round(o / 1024)} Ko`;
  return `${(o / 1024 / 1024).toFixed(1)} Mo`;
}
function IconeFichier({ e, className }: { e: Fichierish; className?: string }) {
  if (e.genre === "soumission") return <FileText className={cn("text-info", className)} />;
  const I = e.apercu === "image" ? ImageIcon : e.apercu === "video" ? Film : e.apercu === "audio" ? Music : /\.(csv|xlsx?)$/i.test(e.nom) ? FileSpreadsheet : FileText;
  return <I className={cn(COULEUR_CAT[e.categorie], className)} />;
}

/**
 * Liens du Document créé selon l'endroit où l'on dépose. L'envoi lui-même passe par le
 * gestionnaire GLOBAL (coquille de l'app) : changer de page ou d'onglet ne l'interrompt pas.
 */
function liensEnvoi(depot: Depot): UploadTarget {
  const liens: UploadTarget = {};
  if ("folderId" in depot && depot.folderId) liens.folderId = depot.folderId;
  if ("clientId" in depot) liens.clientId = depot.clientId;
  if ("leadId" in depot) liens.leadId = depot.leadId;
  if ("categorie" in depot && depot.categorie) liens.categorie = depot.categorie;
  return liens;
}

export function Navigateur({ vue, recherche, arbre, utilisateurs }: {
  vue: VueEmplacement;
  recherche: string;
  arbre: { bureau: boolean; dossiers: { cle: string; nom: string }[] };
  utilisateurs: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [mode, setMode] = useState<"grille" | "liste">("grille");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ancre, setAncre] = useState<string | null>(null);
  const [saisie, setSaisie] = useState(recherche);
  const [lateral, setLateral] = useState(false);
  const [survol, setSurvol] = useState<string | null>(null); // cible de dépôt survolée
  const { enqueue } = useUploader();
  const envoyer = (l: Parameters<typeof enqueue>[0], depot: Depot) => enqueue(l, liensEnvoi(depot), { dossiersALaRacine: true });
  const [dialogue, setDialogue] = useState<
    | null
    | { t: "nouveau" }
    | { t: "nouveau-fichier"; genre: "texte" | "tableau" }
    | { t: "renommer-fichier"; id: string; nom: string }
    | { t: "renommer-dossier"; id: string; nom: string }
    | { t: "partager"; id: string; nom: string; coches: Set<string> }
    | { t: "classer" }
    | { t: "partage"; cible: { documentId?: string; emplacement?: string } | null; titre: string }
  >(null);
  const entree = useRef<HTMLInputElement>(null);
  const entreeDossier = useRef<HTMLInputElement>(null);
  const adresse = useRef<HTMLElement>(null);
  // Adresse longue (téléphone) : on montre la fin du chemin, là où l'on est.
  useEffect(() => { const a = adresse.current; if (a) a.scrollLeft = a.scrollWidth; }, []);

  useEffect(() => {
    try { const m = window.localStorage.getItem("fichiers:vue"); if (m === "liste" || m === "grille") setMode(m); } catch { /* défaut */ }
  }, []);
  const changerMode = (m: "grille" | "liste") => { setMode(m); try { window.localStorage.setItem("fichiers:vue", m); } catch { /* non mémorisé */ } };

  const aller = (cle: string, q = "") => router.push(lienEmplacement(lireEmplacement(cle), q));
  const rafraichir = () => router.refresh();
  const apres = (r: { ok: boolean; error?: string }, msg: string) => { if (r.ok) { toast.success(msg); rafraichir(); } else toast.error(r.error ?? "Erreur"); };

  const elements = vue.elements;
  const dossiers = elements.filter((e): e is ElementDossier => e.genre === "dossier");
  const fichiers = elements.filter((e): e is Fichierish => e.genre !== "dossier");
  const selection = elements.filter((e) => sel.has(cleSel(e)));
  const docsSel = selection.filter((e): e is ElementFichier => e.genre === "fichier");
  const unique = selection.length === 1 ? selection[0] : null;
  const choixApercu = unique && unique.genre !== "dossier" ? unique : null;
  // Le panneau d'aperçu rétrécit la grille : on l'ouvre APRÈS le délai d'un double-clic,
  // pour que le 2e clic tombe encore sur le même fichier.
  const [apercuCle, setApercuCle] = useState<string | null>(null);
  const cleApercu = choixApercu ? cleSel(choixApercu) : null;
  useEffect(() => {
    if (!cleApercu) { setApercuCle(null); return; }
    const t = window.setTimeout(() => setApercuCle(cleApercu), 400);
    return () => window.clearTimeout(t);
  }, [cleApercu]);
  // D'un fichier à l'autre, le panneau reste ouvert (sur l'ancien fichier pendant le délai) :
  // le fermer décalerait la grille et le 2e clic d'un double-clic tomberait sur un autre fichier.
  const apercuPrecedent = apercuCle ? fichiers.find((x) => cleSel(x) === apercuCle) ?? null : null;
  const apercu = !choixApercu ? null : apercuCle === cleApercu ? choixApercu : apercuPrecedent;
  // Visionneuse plein écran : index dans les fichiers affichés (← / → passent au voisin).
  const [visio, setVisio] = useState<number | null>(null);
  const voir = (f: Fichierish) => { const i = fichiers.indexOf(f); if (i >= 0) setVisio(i); };
  const dossiersSel = selection.filter((e): e is ElementDossier => e.genre === "dossier");
  // Supprimer : fichiers modifiables et dossiers gérables (pas les dossiers virtuels : Clients, sections…).
  const supprimable = selection.length > 0
    && docsSel.every((d) => d.modifiable)
    && dossiersSel.every((d) => d.libre?.gerable)
    && docsSel.length + dossiersSel.length === selection.length;
  async function supprimer() {
    if (!supprimable) return;
    let sousDossiers = 0, contenus = 0;
    for (const d of dossiersSel) {
      const c = await contenuDossier(d.libre!.id).catch(() => null);
      if (!c?.ok) { toast.error(c?.error ?? "Connexion perdue"); return; }
      sousDossiers += c.dossiers ?? 0; contenus += c.fichiers ?? 0;
    }
    const quoi = selection.length === 1 ? `« ${selection[0].nom} »` : `ces ${selection.length} éléments`;
    const dedans = dossiersSel.length
      ? `\n\nTout ce qu'il y a dedans sera aussi supprimé : ${contenus} fichier(s)${sousDossiers ? ` et ${sousDossiers} sous-dossier(s)` : ""}.`
      : "";
    if (!(await confirmer(`Supprimer définitivement ${quoi} ?${dedans}`))) return;
    demarrer(async () => {
      const echecs: string[] = [];
      for (const d of dossiersSel) { const r = await deleteFolder(d.libre!.id).catch(() => null); if (!r?.ok) echecs.push(`${d.nom} : ${r?.error ?? "connexion perdue"}`); }
      for (const d of docsSel) { const r = await deleteDocument(d.id).catch(() => null); if (!r?.ok) echecs.push(`${d.nom} : ${r?.error ?? "connexion perdue"}`); }
      setSel(new Set());
      if (echecs.length) toast.error(`Non supprimé : ${echecs.slice(0, 3).join(" · ")}`, { duration: 15_000 });
      else toast.success(selection.length === 1 ? "Supprimé" : `${selection.length} éléments supprimés`);
      rafraichir();
    });
  }
  const depotIci = vue.depot ? depotPour(lireEmplacement(vue.cle)) : null;
  // Ce que « Partager par lien » partagerait : le fichier ou le dossier sélectionné, sinon l'endroit où l'on est.
  const cibleLien: { cible: { documentId?: string; emplacement?: string }; titre: string } | null = !arbre.bureau ? null
    : unique?.genre === "fichier" ? { cible: { documentId: unique.id }, titre: unique.nom }
    : unique?.genre === "dossier" && /^(dossier|client):/.test(unique.cle) ? { cible: { emplacement: unique.cle }, titre: unique.nom }
    : !unique && !recherche && /^(dossier|client):/.test(vue.cle) ? { cible: { emplacement: vue.cle }, titre: vue.titre }
    : null;
  const parent = vue.fil.length > 1 ? vue.fil[vue.fil.length - 2].cle : vue.fil.length === 1 && !recherche ? "accueil" : null;

  function cliquer(e: Element, ev: React.MouseEvent) {
    const k = cleSel(e);
    if (ev.shiftKey && ancre) {
      const cles = elements.map(cleSel);
      const [a, b] = [cles.indexOf(ancre), cles.indexOf(k)].sort((x, y) => x - y);
      setSel(new Set(cles.slice(a, b + 1)));
      return;
    }
    if (ev.metaKey || ev.ctrlKey) {
      setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
      setAncre(k);
      return;
    }
    // Téléphone (pas de double-clic) : un toucher ouvre un dossier.
    if (e.genre === "dossier" && window.matchMedia("(pointer: coarse)").matches) { ouvrir(e); return; }
    setSel(new Set([k]));
    setAncre(k);
  }
  const ici = () => `${window.location.pathname}${window.location.search}`;
  const editer = (id: string) => router.push(`/documents/edition/${id}?retour=${encodeURIComponent(ici())}`);
  function ouvrir(e: Element) {
    if (e.genre === "dossier") aller(e.cle);
    else if (e.genre === "fichier" && e.editable) editer(e.id);
    else voir(e);
  }

  // ── Glisser-déposer ──
  function glisserDebut(e: Element, ev: React.DragEvent) {
    const k = cleSel(e);
    const groupe = sel.has(k) ? selection : [e];
    const docs = groupe.filter((x): x is ElementFichier => x.genre === "fichier" && x.modifiable).map((x) => x.id);
    const dossier = e.genre === "dossier" && e.libre?.gerable ? e.libre.id : null;
    if (!docs.length && !dossier) { ev.preventDefault(); return; }
    ev.dataTransfer.setData(TYPE_GLISSE, JSON.stringify({ docs, dossier }));
    ev.dataTransfer.effectAllowed = "move";
  }
  const accepte = (ev: React.DragEvent) => ev.dataTransfer.types.includes(TYPE_GLISSE) || ev.dataTransfer.types.includes("Files");
  async function deposer(cle: string, ev: React.DragEvent) {
    ev.preventDefault();
    ev.stopPropagation();
    setSurvol(null);
    const depot = depotPour(lireEmplacement(cle));
    if (!depot) return;
    if (ev.dataTransfer.files.length) {
      // Lu AVANT toute attente : le navigateur vide dataTransfer après l'événement. Dossiers parcourus.
      envoyer(await fichiersAvecChemins(ev.dataTransfer), depot);
      return;
    }
    const brut = ev.dataTransfer.getData(TYPE_GLISSE);
    if (!brut) return;
    const { docs, dossier } = JSON.parse(brut) as { docs: string[]; dossier: string | null };
    demarrer(async () => {
      if (dossier) {
        if (!("folderId" in depot)) { toast.error("Un dossier se range seulement dans « Mes dossiers »."); return; }
        if (depot.folderId === dossier) return;
        apres(await moveFolder(dossier, depot.folderId), "Dossier déplacé");
      }
      if (docs.length) {
        const r = await classerDocuments(docs, cle);
        if (r.ok) setSel(new Set());
        apres(r, `${docs.length} fichier(s) classé(s)`);
      }
    });
  }
  const cibleDepot = (e: ElementDossier) => e.depot ? {
    onDragOver: (ev: React.DragEvent) => { if (accepte(ev)) { ev.preventDefault(); setSurvol(e.cle); } },
    onDragLeave: () => setSurvol((s) => (s === e.cle ? null : s)),
    onDrop: (ev: React.DragEvent) => void deposer(e.cle, ev),
  } : {};

  // Raccourcis clavier : Entrée ouvre, Échap désélectionne, Retour arrière = dossier parent.
  useEffect(() => {
    const f = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement;
      if (visio !== null || dialogue || t.closest("input, textarea, select, [contenteditable]")) return;
      if (ev.key === "Escape") setSel(new Set());
      else if ((ev.key === "Delete" || (ev.key === "Backspace" && ev.metaKey)) && supprimable && !enCours) { ev.preventDefault(); void supprimer(); }
      else if (ev.key === "Enter" && unique) ouvrir(unique);
      else if (ev.key === "Backspace" && parent) aller(parent);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  });

  const barreLaterale = (
    <nav aria-label="Emplacements" className="flex h-full flex-col gap-0.5 overflow-y-auto p-2 text-sm">
      {[
        { cle: "accueil", nom: "Accueil", I: Home, bureau: false },
        { cle: "recents", nom: "Récents", I: Clock, bureau: false },
        { cle: "clients", nom: "Clients", I: Users, bureau: true },
        { cle: "prospects", nom: "Prospects", I: UserPlus, bureau: true },
        { cle: "non-classes", nom: "Non classés", I: FileQuestion, bureau: true },
        { cle: "dossiers", nom: "Mes dossiers", I: FolderTree, bureau: false },
      ].filter((x) => !x.bureau || arbre.bureau).map(({ cle, nom, I }) => (
        <Link key={cle} href={lienEmplacement(lireEmplacement(cle))} onClick={() => setLateral(false)}
          onDragOver={(ev) => { if (cle === "dossiers" && accepte(ev)) { ev.preventDefault(); setSurvol(cle); } }}
          onDragLeave={() => setSurvol(null)} onDrop={(ev) => cle === "dossiers" && void deposer(cle, ev)}
          className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted", (vue.cle === cle || vue.fil[0]?.cle === cle) && !recherche && "bg-muted font-medium", survol === cle && "ring-2 ring-primary")}>
          <I className="h-4 w-4 shrink-0 text-muted-foreground" /> {nom}
        </Link>
      ))}
      {arbre.dossiers.map((d) => (
        <Link key={d.cle} href={lienEmplacement(lireEmplacement(d.cle))} onClick={() => setLateral(false)}
          onDragOver={(ev) => { if (accepte(ev)) { ev.preventDefault(); setSurvol(d.cle); } }} onDragLeave={() => setSurvol(null)} onDrop={(ev) => void deposer(d.cle, ev)}
          className={cn("ml-4 flex items-center gap-2 truncate rounded-md px-2 py-1 text-[13px] hover:bg-muted", vue.cle === d.cle && "bg-muted font-medium", survol === d.cle && "ring-2 ring-primary")}>
          <Folder className="h-3.5 w-3.5 shrink-0 text-primary/70" /> <span className="truncate">{d.nom}</span>
        </Link>
      ))}
      {arbre.bureau && (
        <>
          <p className="mt-3 px-2 pb-1 text-2xs font-medium uppercase tracking-wide text-muted-foreground">Par type</p>
          {CATEGORIES.map((c) => (
            <Link key={c} href={lienEmplacement({ type: "cat", cat: c })} onClick={() => setLateral(false)}
              className={cn("flex items-center gap-2 rounded-md px-2 py-1 text-[13px] hover:bg-muted", vue.cle === `cat:${c}` && "bg-muted font-medium")}>
              <span className={cn("h-2 w-2 rounded-full bg-current", COULEUR_CAT[c])} /> {LIBELLE_CATEGORIE[c]}
            </Link>
          ))}
        </>
      )}
    </nav>
  );

  return (
    <div className="flex h-full min-h-0 overflow-hidden rounded-xl border bg-card" data-navigateur-fichiers>
      <div className="hidden w-56 shrink-0 border-r bg-muted/30 md:block">{barreLaterale}</div>
      {lateral && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="w-72 max-w-[85%] bg-card shadow-xl">{barreLaterale}</div>
          <button type="button" aria-label="Fermer" className="flex-1 bg-black/40" onClick={() => setLateral(false)} />
        </div>
      )}

      <section className="flex min-w-0 flex-1 flex-col">
        {/* Barre d'adresse */}
        <header className="flex flex-wrap items-center gap-1 border-b px-2 py-1.5">
          <Button variant="ghost" size="icon" className="h-8 w-8 md:hidden" aria-label="Emplacements" onClick={() => setLateral(true)}><Menu className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Précédent" title="Précédent" onClick={() => router.back()}><ArrowLeft className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Suivant" title="Suivant" onClick={() => router.forward()}><ArrowRight className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Dossier parent" title="Dossier parent (Retour arrière)" disabled={!parent} onClick={() => parent && aller(parent)}><ArrowUp className="h-4 w-4" /></Button>
          <nav ref={adresse} aria-label="Adresse" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto rounded-md border bg-background px-2 py-1 text-sm">
            <Link href="/documents" className="shrink-0 text-muted-foreground hover:text-foreground">Fichiers</Link>
            {vue.fil.map((f, i) => (
              <span key={f.cle + i} className="flex shrink-0 items-center gap-0.5">
                <span className="text-muted-foreground">›</span>
                <Link href={lienEmplacement(lireEmplacement(f.cle))} className={cn("max-w-[14rem] truncate rounded px-1 hover:bg-muted", i === vue.fil.length - 1 && "font-medium")}>{f.nom}</Link>
              </span>
            ))}
          </nav>
          <form className="relative w-full sm:w-56" onSubmit={(ev) => { ev.preventDefault(); aller(vue.cle === "accueil" || recherche ? "accueil" : vue.cle, saisie); }}>
            <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-muted-foreground" />
            <Input value={saisie} onChange={(ev) => setSaisie(ev.target.value)} placeholder="Rechercher partout…" aria-label="Rechercher" className="h-8 pl-8" />
          </form>
        </header>

        {/* Barre d'outils */}
        <div className="flex flex-wrap items-center gap-1.5 border-b px-2 py-1.5 text-sm">
          {vue.creerDossier && (
            <Button variant="outline" size="sm" onClick={() => setDialogue({ t: "nouveau" })}><FolderPlus className="h-4 w-4" /> Nouveau dossier</Button>
          )}
          {depotIci && (
            <>
              <Button variant="outline" size="sm" onClick={() => setDialogue({ t: "nouveau-fichier", genre: "texte" })}><FileText className="h-4 w-4" /> Nouveau document</Button>
              <Button variant="outline" size="sm" onClick={() => setDialogue({ t: "nouveau-fichier", genre: "tableau" })}><FileSpreadsheet className="h-4 w-4" /> Nouveau tableau</Button>
              <Button size="sm" onClick={() => entree.current?.click()}><Upload className="h-4 w-4" /> Téléverser</Button>
              <Button variant="outline" size="sm" onClick={() => entreeDossier.current?.click()}><FolderUp className="h-4 w-4" /> Téléverser un dossier</Button>
              {[entree, entreeDossier].map((ref, i) => (
                <input key={i} ref={ref} type="file" multiple className="hidden"
                  {...(i === 1 ? ({ webkitdirectory: "" } as Record<string, string>) : {})}
                  onChange={(ev) => {
                    const l = fichiersDeSelection(ev.target.files);
                    ev.target.value = "";
                    if (l.length) envoyer(l, depotIci);
                  }} />
              ))}
            </>
          )}
          {cibleLien && (
            <Button variant="outline" size="sm" onClick={() => setDialogue({ t: "partage", ...cibleLien })}><Link2 className="h-4 w-4" /> Partager par lien</Button>
          )}
          <span className="flex-1" />
          {arbre.bureau && (
            <Button variant="ghost" size="sm" onClick={() => setDialogue({ t: "partage", cible: null, titre: "Tous les liens partagés" })}><Link2 className="h-4 w-4" /> Liens actifs</Button>
          )}
          <span className="hidden text-xs text-muted-foreground lg:inline">{elements.length} élément{elements.length > 1 ? "s" : ""}{vue.tronque ? " (2 000 premiers)" : ""}</span>
          <div className="flex rounded-md border" role="radiogroup" aria-label="Affichage">
            <button type="button" role="radio" aria-checked={mode === "grille"} aria-label="Grille" onClick={() => changerMode("grille")} className={cn("p-1.5", mode === "grille" && "bg-muted")}><LayoutGrid className="h-4 w-4" /></button>
            <button type="button" role="radio" aria-checked={mode === "liste"} aria-label="Liste" onClick={() => changerMode("liste")} className={cn("p-1.5", mode === "liste" && "bg-muted")}><List className="h-4 w-4" /></button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* Contenu ; tout le fond accepte les fichiers de l'ordinateur quand on peut déposer ici */}
          <div className={cn("min-h-0 min-w-0 flex-1 overflow-y-auto p-3", survol === "__ici" && "bg-primary/5 ring-2 ring-inset ring-primary")}
            data-contenu
            onClick={(ev) => { if (ev.target === ev.currentTarget) setSel(new Set()); }}
            onDragOver={(ev) => { if (depotIci && ev.dataTransfer.types.includes("Files")) { ev.preventDefault(); setSurvol("__ici"); } }}
            onDragLeave={(ev) => { if (ev.currentTarget === ev.target) setSurvol(null); }}
            onDrop={(ev) => { if (depotIci && ev.dataTransfer.files.length) void deposer(vue.cle, ev); }}>
            {elements.length === 0 && (
              <div className="py-16 text-center text-sm text-muted-foreground">
                <Folder className="mx-auto mb-2 h-8 w-8 opacity-40" />
                {recherche ? "Aucun résultat." : depotIci ? "Ce dossier est vide — glissez des fichiers ici ou cliquez « Téléverser »." : "Rien ici pour l'instant."}
              </div>
            )}

            {mode === "grille" ? (
              <>
                {dossiers.length > 0 && (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
                    {dossiers.map((d) => {
                      const I = ICONES[d.icone];
                      return (
                        <button key={d.cle} type="button" draggable={!!d.libre?.gerable} onDragStart={(ev) => glisserDebut(d, ev)} {...cibleDepot(d)}
                          onClick={(ev) => cliquer(d, ev)} onDoubleClick={() => ouvrir(d)} data-element={d.cle}
                          className={cn("flex items-center gap-2 rounded-lg border bg-background p-2.5 text-left hover:border-primary/40",
                            sel.has(cleSel(d)) && "border-primary bg-primary/5", survol === d.cle && "ring-2 ring-primary")}>
                          <I className={cn("h-6 w-6 shrink-0", d.categorie ? COULEUR_CAT[d.categorie] : "text-primary/70")} />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{d.nom}</span>
                            <span className="block truncate text-xs text-muted-foreground">{d.detail}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                {fichiers.length > 0 && (
                  <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2">
                    {fichiers.map((f) => (
                      <button key={cleSel(f)} type="button" draggable={f.genre === "fichier" && f.modifiable} onDragStart={(ev) => glisserDebut(f, ev)}
                        onClick={(ev) => cliquer(f, ev)} onDoubleClick={() => ouvrir(f)} data-element={cleSel(f)} title={f.nom}
                        className={cn("flex flex-col overflow-hidden rounded-lg border bg-background text-left hover:border-primary/40", sel.has(cleSel(f)) && "border-primary ring-1 ring-primary")}>
                        <span className="flex aspect-[4/3] items-center justify-center bg-muted/40">
                          {f.genre === "fichier" && f.apercu === "image"
                            ? <img src={`${f.url}?w=320`} alt="" loading="lazy" className="h-full w-full object-cover" />
                            : <IconeFichier e={f} className="h-10 w-10" />}
                        </span>
                        <span className="px-2 py-1.5">
                          <span className="block truncate text-xs font-medium">{f.nom}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {f.genre === "soumission" ? `Soumission · ${STATUT_DEVIS[f.statut] ?? f.statut}` : f.origine ?? formatDate(f.date)}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              elements.length > 0 && (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr><th className="py-1.5 pl-2 font-medium">Nom</th><th className="hidden font-medium sm:table-cell">Lié à</th><th className="hidden font-medium md:table-cell">Date</th><th className="hidden pr-2 text-right font-medium md:table-cell">Taille</th></tr>
                  </thead>
                  <tbody>
                    {elements.map((e) => {
                      const k = cleSel(e);
                      const I = e.genre === "dossier" ? ICONES[e.icone] : null;
                      return (
                        <tr key={k} draggable={e.genre === "fichier" ? e.modifiable : e.genre === "dossier" && !!e.libre?.gerable}
                          onDragStart={(ev) => glisserDebut(e, ev)} {...(e.genre === "dossier" ? cibleDepot(e) : {})}
                          onClick={(ev) => cliquer(e, ev)} onDoubleClick={() => ouvrir(e)} data-element={k}
                          className={cn("cursor-default border-t hover:bg-muted/50", sel.has(k) && "bg-primary/10", survol === (e.genre === "dossier" ? e.cle : "") && "ring-2 ring-inset ring-primary")}>
                          <td className="py-1.5 pl-2">
                            <span className="flex items-center gap-2">
                              {I ? <I className={cn("h-4 w-4 shrink-0", e.genre === "dossier" && e.categorie ? COULEUR_CAT[e.categorie] : "text-primary/70")} /> : <IconeFichier e={e as Fichierish} className="h-4 w-4 shrink-0" />}
                              <span className="truncate font-medium">{e.nom}</span>
                            </span>
                          </td>
                          <td className="hidden max-w-[14rem] truncate text-muted-foreground sm:table-cell">{e.genre === "dossier" ? e.detail : e.origine ?? "—"}</td>
                          <td className="hidden text-muted-foreground md:table-cell">{e.genre === "dossier" ? "" : formatDate(e.date)}</td>
                          <td className="hidden pr-2 text-right tabular-nums text-muted-foreground md:table-cell">{e.genre === "fichier" ? taille(e.taille) : ""}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            )}
            {/* Actions sur la sélection : barre FLOTTANTE, pour que rien ne bouge sous la souris
                (sinon le 2e clic d'un double-clic tombait à côté du dossier). */}
            {selection.length > 0 && (
              <div className="sticky bottom-2 z-20 mx-auto mt-3 flex w-fit max-w-full flex-wrap items-center gap-1.5 rounded-lg border bg-card p-1.5 text-sm shadow-lg" data-barre-selection
                onClick={(ev) => ev.stopPropagation()}>
                <span className="px-1 text-muted-foreground">{selection.length} sélectionné{selection.length > 1 ? "s" : ""}</span>
                {unique && (
                  <Button variant="outline" size="sm" onClick={() => ouvrir(unique)}><FolderOpen className="h-4 w-4" /> Ouvrir</Button>
                )}
                {docsSel.length > 0 && docsSel.every((d) => d.modifiable) && dossiersSel.length === 0 && (
                  <Button variant="outline" size="sm" onClick={() => setDialogue({ t: "classer" })}><FolderInput className="h-4 w-4" /> Classer dans…</Button>
                )}
                {unique?.genre === "fichier" && unique.modifiable && (
                  <Button variant="outline" size="sm" onClick={() => setDialogue({ t: "renommer-fichier", id: unique.id, nom: unique.nom })}><Pencil className="h-4 w-4" /> Renommer</Button>
                )}
                {unique?.genre === "dossier" && unique.libre?.gerable && (
                  <>
                    <Button variant="outline" size="sm" onClick={() => setDialogue({ t: "renommer-dossier", id: unique.libre!.id, nom: unique.nom })}><Pencil className="h-4 w-4" /> Renommer</Button>
                    <Button variant="outline" size="sm" onClick={() => setDialogue({ t: "partager", id: unique.libre!.id, nom: unique.nom, coches: new Set(unique.libre!.partageIds) })}><Users className="h-4 w-4" /> Partager</Button>
                  </>
                )}
                {supprimable && (
                  <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={enCours} onClick={() => void supprimer()}>
                    <Trash2 className="h-4 w-4" /> Supprimer
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setSel(new Set())}>Désélectionner</Button>
              </div>
            )}
          </div>

          {apercu && <Apercu f={apercu} onFermer={() => setSel(new Set())} onAgrandir={() => voir(apercu)} onModifier={apercu.genre === "fichier" && apercu.editable ? () => editer(apercu.id) : undefined}
            actions={apercu.genre === "fichier" && apercu.modifiable ? (
              <>
                <Button size="sm" variant="outline" onClick={() => setDialogue({ t: "renommer-fichier", id: apercu.id, nom: apercu.nom })}><Pencil className="h-4 w-4" /> Renommer</Button>
                <Button size="sm" variant="outline" onClick={() => setDialogue({ t: "classer" })}><FolderInput className="h-4 w-4" /> Classer dans…</Button>
                <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={enCours} onClick={() => void supprimer()}><Trash2 className="h-4 w-4" /> Supprimer</Button>
              </>
            ) : undefined} />}
        </div>
      </section>

      {visio !== null && fichiers[visio] && (
        <Visionneuse fichiers={fichiers} index={visio} postiz={arbre.bureau}
          onChanger={(i) => { setVisio(i); setSel(new Set([cleSel(fichiers[i])])); }}
          onFermer={() => setVisio(null)} />
      )}

      {/* ── Dialogues ── */}
      <Dialog open={dialogue?.t === "nouveau"} onOpenChange={(o) => !o && setDialogue(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Nouveau dossier</DialogTitle></DialogHeader>
          <form onSubmit={(ev) => {
            ev.preventDefault();
            const nom = String(new FormData(ev.currentTarget).get("nom") ?? "");
            const depot = depotPour(lireEmplacement(vue.cle));
            const parentId = depot && "folderId" in depot ? depot.folderId : null;
            demarrer(async () => { apres(await createFolder(nom, parentId), "Dossier créé"); setDialogue(null); });
          }}>
            <Input name="nom" placeholder="Nom du dossier" autoFocus required maxLength={120} />
            <DialogFooter className="mt-4"><Button type="submit" disabled={enCours}>Créer</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogue?.t === "nouveau-fichier"} onOpenChange={(o) => !o && setDialogue(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{dialogue?.t === "nouveau-fichier" && dialogue.genre === "tableau" ? "Nouveau tableau" : "Nouveau document"}</DialogTitle></DialogHeader>
          <form onSubmit={(ev) => {
            ev.preventDefault();
            const nom = String(new FormData(ev.currentTarget).get("nom") ?? "");
            const d = dialogue;
            if (d?.t !== "nouveau-fichier") return;
            demarrer(async () => {
              const r = await creerDocumentVide(vue.cle, d.genre, nom);
              if (!r.ok || !r.id) { toast.error(r.error ?? "Erreur"); return; }
              setDialogue(null);
              editer(r.id);
            });
          }}>
            <Input name="nom" placeholder={dialogue?.t === "nouveau-fichier" && dialogue.genre === "tableau" ? "Ex. : Matériaux — entrée Tremblay" : "Ex. : Compte rendu de visite"} autoFocus required maxLength={110} />
            <DialogFooter className="mt-4"><Button type="submit" disabled={enCours}>Créer et ouvrir</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogue?.t === "renommer-fichier" || dialogue?.t === "renommer-dossier"} onOpenChange={(o) => !o && setDialogue(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Renommer</DialogTitle></DialogHeader>
          {(dialogue?.t === "renommer-fichier" || dialogue?.t === "renommer-dossier") && (
            <form onSubmit={(ev) => {
              ev.preventDefault();
              const nom = String(new FormData(ev.currentTarget).get("nom") ?? "");
              const d = dialogue;
              demarrer(async () => { apres(d.t === "renommer-fichier" ? await renameDocument(d.id, nom) : await renameFolder(d.id, nom), "Renommé"); setDialogue(null); });
            }}>
              <Input name="nom" defaultValue={dialogue.nom} autoFocus required maxLength={120} />
              <DialogFooter className="mt-4"><Button type="submit" disabled={enCours}>Renommer</Button></DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={dialogue?.t === "partager"} onOpenChange={(o) => !o && setDialogue(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Partager « {dialogue?.t === "partager" ? dialogue.nom : ""} » avec l&apos;équipe</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Les personnes cochées voient ce dossier et tout son contenu.</p>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {utilisateurs.map((u) => (
              <label key={u.id} className="flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm hover:bg-muted/50">
                <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]"
                  checked={dialogue?.t === "partager" && dialogue.coches.has(u.id)}
                  onChange={() => setDialogue((d) => { if (d?.t !== "partager") return d; const c = new Set(d.coches); if (c.has(u.id)) c.delete(u.id); else c.add(u.id); return { ...d, coches: c }; })} />
                {u.name}
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button disabled={enCours} onClick={() => { const d = dialogue; if (d?.t !== "partager") return; demarrer(async () => { apres(await shareFolder(d.id, [...d.coches]), "Partage mis à jour"); setDialogue(null); }); }}>Enregistrer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {dialogue?.t === "partage" && <DialoguePartage cible={dialogue.cible} titre={dialogue.titre} onFermer={() => setDialogue(null)} />}

      {dialogue?.t === "classer" && (
        <DialogueClasser nb={docsSel.length} onFermer={() => setDialogue(null)} onChoisir={(cle) => demarrer(async () => {
          const r = await classerDocuments(docsSel.map((d) => d.id), cle);
          if (r.ok) { setSel(new Set()); setDialogue(null); }
          apres(r, `${docsSel.length} fichier(s) classé(s)`);
        })} />
      )}
    </div>
  );
}

/** `actions` : Renommer / Classer / Supprimer, affichés seulement au téléphone (l'aperçu y est plein écran et cache la barre de sélection). */
function Apercu({ f, onFermer, onAgrandir, onModifier, actions }: { f: Fichierish; onFermer: () => void; onAgrandir: () => void; onModifier?: () => void; actions?: React.ReactNode }) {
  const [texte, setTexte] = useState<string | null>(null);
  useEffect(() => {
    setTexte(null);
    if (f.genre !== "fichier" || f.apercu !== "texte" || (f.taille ?? 0) > 200_000) return;
    let annule = false;
    fetch(f.url).then((r) => (r.ok ? r.text() : null)).then((t) => { if (!annule) setTexte(t); }).catch(() => {});
    return () => { annule = true; };
  }, [f]);
  const vue = f.genre === "soumission" ? "pdf" : f.apercu;
  return (
    <aside className="fixed inset-0 z-40 flex flex-col bg-card md:static md:z-auto md:w-80 md:shrink-0 md:border-l lg:w-96" data-apercu>
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <IconeFichier e={f} className="h-4 w-4 shrink-0" />
        <p className="min-w-0 flex-1 truncate text-sm font-medium" title={f.nom}>{f.nom}</p>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Plein écran" title="Plein écran" onClick={onAgrandir} data-agrandir><Maximize2 className="h-4 w-4" /></Button>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Fermer l'aperçu" onClick={onFermer}><X className="h-4 w-4" /></Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-muted/30">
        {vue === "image" && <img src={`${f.url}?w=800`} alt={f.nom} onClick={onAgrandir} className="mx-auto max-h-full cursor-zoom-in object-contain" />}
        {vue === "pdf" && <iframe src={f.url} title={f.nom} className="h-full min-h-[24rem] w-full bg-white" />}
        {vue === "video" && <video src={f.url} controls className="w-full" />}
        {vue === "audio" && <audio src={f.url} controls className="m-3 w-[calc(100%-1.5rem)]" />}
        {vue === "office" && f.genre === "fichier" && <iframe src={`/api/fichiers/apercu/${f.id}`} title={f.nom} sandbox="" className="h-full min-h-[24rem] w-full bg-white" />}
        {vue === "texte" && <pre className="whitespace-pre-wrap break-words p-3 font-mono text-xs">{texte ?? "Chargement…"}</pre>}
        {!vue && <p className="p-6 text-center text-sm text-muted-foreground">Pas d&apos;aperçu pour ce type de fichier.</p>}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t px-3 py-2 text-xs">
        {f.genre === "soumission" ? (
          <>
            <dt className="text-muted-foreground">Statut</dt><dd>{STATUT_DEVIS[f.statut] ?? f.statut}</dd>
            <dt className="text-muted-foreground">Total</dt><dd>{f.total.toLocaleString("fr-CA", { style: "currency", currency: "CAD" })}</dd>
          </>
        ) : (
          <>
            <dt className="text-muted-foreground">Type</dt><dd>{LIBELLE_CATEGORIE[f.categorie]}</dd>
            <dt className="text-muted-foreground">Taille</dt><dd>{taille(f.taille)}</dd>
            <dt className="text-muted-foreground">Ajouté par</dt><dd>{f.ajoutePar ?? "—"}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Lié à</dt><dd className="truncate">{f.origine ?? "—"}</dd>
        <dt className="text-muted-foreground">Date</dt><dd>{formatDate(f.date)}</dd>
      </dl>
      <div className="flex flex-wrap gap-2 border-t px-3 py-2">
        {onModifier && <Button size="sm" onClick={onModifier}><Pencil className="h-4 w-4" /> Modifier</Button>}
        <Button size="sm" variant="outline" onClick={onAgrandir}><Maximize2 className="h-4 w-4" /> Plein écran</Button>
        <a href={f.url} target="_blank" rel="noreferrer" className="hidden md:inline"><Button size="sm" variant="outline"><ExternalLink className="h-4 w-4" /> Onglet</Button></a>
        <a href={`${f.url}?download=1`}><Button size="sm" variant="outline"><Download className="h-4 w-4" /> Télécharger</Button></a>
        {f.genre === "soumission" && <Link href={f.fiche}><Button size="sm" variant="outline">Fiche du devis</Button></Link>}
        {actions && <span className="contents md:hidden" data-actions-apercu>{actions}</span>}
      </div>
    </aside>
  );
}

function DialogueClasser({ nb, onFermer, onChoisir }: { nb: number; onFermer: () => void; onChoisir: (cle: string) => void }) {
  const [q, setQ] = useState("");
  const [choix, setChoix] = useState<{ cle: string; nom: string; genre: string } | null>(null);
  const [section, setSection] = useState<Categorie | "">("");
  const [liste, setListe] = useState<{ cle: string; nom: string; genre: string }[]>([]);
  useEffect(() => {
    let annule = false;
    const t = setTimeout(() => { void chercherDestinations(q).then((r) => { if (!annule) setListe(r); }); }, 200);
    return () => { annule = true; clearTimeout(t); };
  }, [q]);
  const cible = useMemo(() => (choix ? (section && choix.cle.match(/^(client|lead):/) ? `${choix.cle}:${section}` : choix.cle) : null), [choix, section]);
  return (
    <Dialog open onOpenChange={(o) => !o && onFermer()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Classer {nb} fichier{nb > 1 ? "s" : ""} dans…</DialogTitle></DialogHeader>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Client, prospect ou dossier…" autoFocus aria-label="Chercher une destination" />
        <ul className="max-h-60 overflow-y-auto rounded-md border" role="listbox" aria-label="Destinations">
          {liste.length === 0 && <li className="p-3 text-sm text-muted-foreground">Aucune destination trouvée.</li>}
          {liste.map((d) => (
            <li key={d.cle}>
              <button type="button" role="option" aria-selected={choix?.cle === d.cle} onClick={() => setChoix(d)}
                className={cn("flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted", choix?.cle === d.cle && "bg-primary/10 font-medium")}>
                <span className="w-16 shrink-0 text-xs text-muted-foreground">{d.genre}</span>
                <span className="truncate">{d.nom}</span>
              </button>
            </li>
          ))}
        </ul>
        {choix && /^(client|lead):/.test(choix.cle) && (
          <label className="flex items-center gap-2 text-sm">
            Section
            <select value={section} onChange={(e) => setSection(e.target.value as Categorie | "")} className="h-9 flex-1 rounded-md border bg-background px-2">
              <option value="">Garder le type actuel</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{LIBELLE_CATEGORIE[c]}</option>)}
            </select>
          </label>
        )}
        <DialogFooter>
          <Button disabled={!cible} onClick={() => cible && onChoisir(cible)}>Classer ici</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialoguePartage({ cible, titre, onFermer }: { cible: { documentId?: string; emplacement?: string } | null; titre: string; onFermer: () => void }) {
  const [liens, setLiens] = useState<LienPartage[] | null>(null);
  const [jours, setJours] = useState<string>("30");
  const [enCours, demarrer] = useTransition();
  const [nouveau, setNouveau] = useState<string | null>(null);
  const charger = () => void liensDe(cible).then(setLiens);
  useEffect(charger, []); // eslint-disable-line react-hooks/exhaustive-deps
  const copier = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast.success("Lien copié"); } catch { await montrerACopier("Copier le lien", url); }
  };
  const creer = (telechargement: boolean) => demarrer(async () => {
    if (!cible) return;
    const r = await creerLien(cible, telechargement, jours === "0" ? null : Number(jours));
    if (!r.ok || !r.url) { toast.error(r.error ?? "Erreur"); return; }
    setNouveau(r.url);
    await copier(r.url);
    charger();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onFermer()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle className="truncate">{cible ? `Partager « ${titre} »` : titre}</DialogTitle></DialogHeader>
        {cible && (
          <div className="space-y-3 rounded-md border p-3" data-creer-lien>
            <p className="text-sm text-muted-foreground">Quiconque a le lien pourra voir {cible.documentId ? "ce fichier" : "ces fichiers"}, sans compte.
              {cible.emplacement?.startsWith("client:") && " Les soumissions du CRM n'y sont pas incluses : elles s'envoient avec leur propre lien de signature."}</p>
            <label className="flex items-center gap-2 text-sm">Valide
              <select value={jours} onChange={(e) => setJours(e.target.value)} aria-label="Durée du lien" className="h-9 rounded-md border bg-background px-2">
                <option value="7">7 jours</option><option value="30">30 jours</option><option value="90">90 jours</option><option value="0">sans fin</option>
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={enCours} onClick={() => creer(false)}>Créer un lien — lecture seule</Button>
              <Button size="sm" disabled={enCours} onClick={() => creer(true)}><Download className="h-4 w-4" /> Créer un lien — téléchargement permis</Button>
            </div>
            {nouveau && <p className="break-all rounded bg-muted px-2 py-1 font-mono text-xs" data-nouveau-lien>{nouveau}</p>}
          </div>
        )}
        <div>
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{cible ? "Liens actifs pour cet élément" : "Liens actifs"}</p>
          {liens === null ? <p className="text-sm text-muted-foreground">Chargement…</p> : liens.length === 0 ? <p className="text-sm text-muted-foreground">Aucun lien actif.</p> : (
            <ul className="max-h-72 divide-y overflow-y-auto rounded-md border" data-liens>
              {liens.map((l) => (
                <li key={l.id} className="flex items-center gap-2 px-3 py-2 text-sm" data-lien={l.id}>
                  <span className="min-w-0 flex-1">
                    {!cible && <span className="block truncate font-medium">{l.nom}</span>}
                    <span className={cn("block text-xs", l.expire ? "text-destructive" : "text-muted-foreground")}>
                      {l.telechargement ? "Téléchargement permis" : "Lecture seule"} · {l.expire ? "expiré" : l.expireLe ? `jusqu'au ${formatDate(l.expireLe)}` : "sans fin"} · {l.vues} vue{l.vues > 1 ? "s" : ""}
                    </span>
                  </span>
                  <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Copier le lien" title="Copier le lien" onClick={() => void copier(l.url)}><Copy className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={enCours}
                    onClick={async () => { if ((await confirmer("Révoquer ce lien ? La personne qui l'a reçu n'y aura plus accès."))) demarrer(async () => { const r = await revoquerLien(l.id); if (r.ok) { toast.success("Lien révoqué"); charger(); } else toast.error(r.error ?? "Erreur"); }); }}>
                    Révoquer
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
