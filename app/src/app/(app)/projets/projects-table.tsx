"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle, Archive, ArchiveRestore, ArrowRight, CalendarRange, Check, Columns3, Copy, Download, GanttChart, Keyboard, Loader2, MoreHorizontal, Search,
  Table2, Trash2, UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { setProjetPaye } from "./actions";
import { archiverProjets, changerDatesProjet, changerStatutProjets, supprimerProjetsVides } from "./lot-actions";
import type { ProjectStatus } from "@prisma/client";
import { projectStatusLabel, projectStatusVariant } from "@/lib/labels";
import { cn, formatCAD } from "@/lib/utils";
import { jourDe } from "@/lib/jour-chantier";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { TableauDonnees, type LigneTableau } from "@/components/ui/tableau-donnees";
import { cleTriDe, colonnesProjets, triPourTableau, valeursProjet } from "./projets-colonnes";
import { COULEUR_ETAPE, COULEUR_ETAPE_DEFAUT } from "@/components/projets-liste/couleurs";
import { ChangerResponsable, DupliquerProjet, type Option } from "@/components/projets-liste/dialogues";
import { VueKanban } from "@/components/projets-liste/vue-kanban";
import { PastilleSante } from "@/components/sante-projets/pastille-sante";
import { VueFrise } from "@/components/projets-liste/vue-frise";
import {
  CLE_PREFS, TRI_DEFAUT, cetteSemaine, lignesCsv, lireAdresse, lirePrefs, raccourciPour, trierProjets, triSuivant, versAdresse, versCsv, type Depot, type Tri, type Vue,
} from "@/components/projets-liste/logique";

export interface ProjectRow {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
  status: ProjectStatus;
  city: string | null;
  dateFin: string | null;
  budget: number | null;
  paye: boolean;
  updatedAt: string;
  // Réglages rapides (docs/plan/17)
  responsableId: string | null;
  responsable: string | null;
  attenteDe: "CLIENT" | "FOURNISSEUR" | "NOUS" | null;
  attenteDepuis: string | null;
  priorite: "NORMALE" | "HAUTE" | "CHAUD";
  dateDebut: string | null;
  archive: boolean;
  /** Où en est le projet (lib/projects/tableau.ts) : étape, avancée, prochaine action, alertes. */
  etape: string;
  libelleEtape: string;
  detailEtape: string | null;
  avancee: number;
  /** « dates » : avancée estimée d'après les jours écoulés (aucune tâche avancée) — L2B-13. */
  avanceeSource?: "taches" | "dates";
  enRetard: boolean;
  prochaine: { texte: string; echeance: string | null; urgent: boolean } | null;
  alertes: string[];
  /** Rôles des finances seulement (sinon null). */
  revenuHT: number | null;
  coutPrevu: number | null;
  margePrevue: number | null;
  supprimable: boolean;
  raisonNonSupprimable: string | null;
  /** Santé (projets actifs seulement, lib/projects/sante.ts) : raisons sans montant. */
  sante?: { niveau: "vert" | "jaune" | "rouge"; raisons: string[] } | null;
}

type Resultat = { ok: boolean; error?: string };

/** Jour « AAAA-MM-JJ » → « 3 déc. » (sans décalage de fuseau). */
const jourCourt = (j: string) => new Date(`${j.slice(0, 10)}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short", timeZone: "UTC" });

type Filtre = "tous" | "miens" | "semaine" | "nous" | "attente" | "chauds" | "alertes" | "rouge" | "argent";
const FILTRES: { f: Filtre; lib: string }[] = [
  { f: "tous", lib: "Tous" },
  { f: "miens", lib: "Mes projets" },
  { f: "semaine", lib: "Cette semaine" },
  { f: "nous", lib: "En attente de nous" },
  { f: "attente", lib: "En attente (tous)" },
  { f: "chauds", lib: "🔥 Chauds / haute" },
  { f: "alertes", lib: "⚠ Avec alerte" },
  { f: "rouge", lib: "🔴 En rouge" },
  { f: "argent", lib: "À facturer / encaisser" },
];
const NOMS_FILTRES = FILTRES.map((x) => x.f);
const passeFiltre = (p: ProjectRow, f: Filtre, moi: string | undefined, aujourdhui: string | null) =>
  f === "miens" ? p.responsableId === moi
  : f === "semaine" ? !!aujourdhui && cetteSemaine(p, aujourdhui)
  : f === "nous" ? p.attenteDe === "NOUS"
  : f === "attente" ? p.attenteDe !== null
  : f === "chauds" ? p.priorite !== "NORMALE"
  : f === "alertes" ? p.alertes.length > 0
  : f === "rouge" ? p.sante?.niveau === "rouge"
  : f === "argent" ? p.etape === "A_FACTURER" || p.etape === "A_ENCAISSER"
  : true;
const libAttente = { CLIENT: "Client", FOURNISSEUR: "Fournisseur", NOUS: "Nous" } as const;
// L11-08 : couleurs en jetons du thème (clair + sombre).
const couleurAttente = {
  CLIENT: "bg-info-doux text-info",
  FOURNISSEUR: "bg-warning-doux text-warning",
  NOUS: "bg-primary/10 text-primary",
} as const;
const joursDepuis = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

/** Les terminés/annulés disparaissent 30 jours après leur dernière activité. */
const DISPARITION_JOURS = 30;

const VUES_UI: { v: Vue; lib: string; icone: ReactNode }[] = [
  { v: "tableau", lib: "Tableau", icone: <Table2 className="h-4 w-4" /> },
  { v: "etapes", lib: "Étapes", icone: <Columns3 className="h-4 w-4" /> },
  { v: "frise", lib: "Frise", icone: <GanttChart className="h-4 w-4" /> },
];

const RACCOURCIS: [string, string][] = [
  ["/", "Rechercher"],
  ["n", "Nouveau projet"],
  ["Suppr", "Supprimer la sélection"],
  ["Échap", "Vider la sélection / fermer le menu"],
  ["?", "Cette aide"],
];

export function ProjectsTable({ projects, moi, peutModifier = false, finance = false, membres = [], clients = [], adresse = {} }: {
  projects: ProjectRow[];
  /** Filtre et tri de l'adresse (?filtre=rouge&tri=sante) : priment sur les préférences gardées. */
  adresse?: { filtre?: string | string[]; tri?: string | string[] };
  moi?: string;
  peutModifier?: boolean;
  finance?: boolean;
  /** Membres actifs de l'équipe (responsable). */
  membres?: Option[];
  /** Clients (dupliquer vers un autre client). */
  clients?: Option[];
}) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [choisis, setChoisis] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<string | null>(null);
  const [voirArchives, setVoirArchives] = useState(false);
  const [aSupprimer, setASupprimer] = useState<ProjectRow[] | null>(null);
  const [dates, setDates] = useState<ProjectRow | null>(null);
  const [responsable, setResponsable] = useState<ProjectRow[] | null>(null);
  const [aDupliquer, setADupliquer] = useState<ProjectRow | null>(null);
  const [aAnnuler, setAAnnuler] = useState<ProjectRow | null>(null);
  const [aide, setAide] = useState(false);
  const recherche = useRef<HTMLInputElement>(null);
  const nbArchives = useMemo(() => projects.filter((p) => p.archive).length, [projects]);

  // Vue, filtre et tri gardés d'une visite à l'autre (navigateur seulement ; lus après le 1er rendu).
  // Filtre et tri de l'adresse (lien du tableau de bord, favori) : dès le 1er rendu, puis gardés dans l'adresse.
  const [depuisAdresse] = useState(() => lireAdresse(adresse, NOMS_FILTRES));
  const [vue, setVue] = useState<Vue>("tableau");
  const [filtre, setFiltre] = useState<Filtre>((depuisAdresse.filtre as Filtre | undefined) ?? "tous");
  const [tri, setTri] = useState<Tri>(depuisAdresse.tri ?? TRI_DEFAUT);
  const [prefsLues, setPrefsLues] = useState(false);
  const [aujourdhui, setAujourdhui] = useState<string | null>(null);
  useEffect(() => {
    setAujourdhui(jourDe(new Date()));
    let brut: string | null = null;
    try { brut = window.localStorage.getItem(CLE_PREFS); } catch { /* stockage bloqué : défauts */ }
    const p = lirePrefs(brut, NOMS_FILTRES);
    setVue(p.vue);
    setFiltre((depuisAdresse.filtre as Filtre | undefined) ?? (p.filtre as Filtre));
    setTri(depuisAdresse.tri ?? p.tri);
    setPrefsLues(true);
  }, [depuisAdresse]);
  useEffect(() => {
    if (!prefsLues) return;
    try { window.localStorage.setItem(CLE_PREFS, JSON.stringify({ vue, filtre, tri })); } catch { /* stockage plein ou bloqué */ }
    // Adresse à jour sans recharger la page (pas d'aller-retour au serveur) : lien partageable, retour du navigateur.
    const q = versAdresse(window.location.search, filtre, tri);
    const cible = `${window.location.pathname}${q ? `?${q}` : ""}${window.location.hash}`;
    if (cible !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, "", cible);
  }, [vue, filtre, tri, prefsLues]);

  /** Lance une action, affiche son résultat, recharge la liste. */
  function lancer(fn: () => Promise<Resultat>, succes: string, apres?: () => void) {
    setMenu(null);
    demarrer(async () => {
      const r = await fn();
      if (r.ok) { toast.success(succes); setChoisis(new Set()); apres?.(); router.refresh(); }
      else toast.error(r.error ?? "Erreur");
    });
  }

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<string>("");
  const [voirAnciens, setVoirAnciens] = useState(false);

  const seuil = Date.now() - DISPARITION_JOURS * 86_400_000;
  const nbAnciens = useMemo(
    () =>
      projects.filter(
        (p) =>
          ["TERMINE", "ANNULE"].includes(p.status) && new Date(p.updatedAt).getTime() < seuil,
      ).length,
    [projects, seuil],
  );

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    const gardes = projects.filter((p) => {
      const matchQ =
        !q ||
        [p.name, p.clientName, p.city].filter(Boolean).some((v) => v!.toLowerCase().includes(q));
      const matchS = !status || p.status === status;
      // Terminés/annulés depuis plus de 30 jours : masqués, sauf si on les
      // demande (interrupteur, recherche ou filtre de statut explicite).
      const ancien =
        ["TERMINE", "ANNULE"].includes(p.status) && new Date(p.updatedAt).getTime() < seuil;
      const matchAncien = !ancien || voirAnciens || !!status || !!q;
      // Archivés : jamais mêlés aux autres (interrupteur « Archivés »).
      if (p.archive !== voirArchives) return false;
      return matchQ && matchS && (matchAncien || voirArchives) && passeFiltre(p, filtre, moi, aujourdhui);
    });
    return trierProjets(gardes, tri);
  }, [projects, query, status, voirAnciens, seuil, filtre, moi, voirArchives, tri, aujourdhui]);
  const selection = filtered.filter((p) => choisis.has(p.id));

  // Raccourcis clavier : jamais dans un champ ni quand une fenêtre est ouverte.
  const etat = useRef({ menu, selection, peutModifier, aide });
  etat.current = { menu, selection, peutModifier, aide };
  useEffect(() => {
    const surTouche = (e: KeyboardEvent) => {
      const cible = e.target as HTMLElement | null;
      const dansChamp = !!cible?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']");
      if (document.querySelector("[role='dialog']")) return;
      const r = raccourciPour(e, dansChamp);
      if (!r) return;
      const s = etat.current;
      if (r === "recherche") { e.preventDefault(); recherche.current?.focus(); }
      else if (r === "nouveau") {
        const b = document.querySelector<HTMLButtonElement>("[data-nouveau-projet] button");
        if (b) { e.preventDefault(); b.click(); }
      } else if (r === "echap") {
        if (s.menu) setMenu(null);
        else if (s.aide) setAide(false);
        else if (s.selection.length) setChoisis(new Set());
      } else if (r === "supprimer") {
        if (s.peutModifier && s.selection.length) { e.preventDefault(); setASupprimer(s.selection); }
      } else if (r === "aide") { e.preventDefault(); setAide((a) => !a); }
    };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, []);

  /** Dépôt d'une carte dans la vue par étape. */
  function deposer(p: ProjectRow, d: Depot) {
    if (d.type === "statut") {
      if (d.confirmer) return setAAnnuler(p);
      return lancer(() => changerStatutProjets([p.id], d.statut) as Promise<Resultat>, d.message);
    }
    lancer(async () => {
      if (d.terminerAussi) {
        const r = (await changerStatutProjets([p.id], "TERMINE")) as Resultat;
        if (!r.ok) return r;
      }
      return (await setProjetPaye(p.id, true)) as Resultat;
    }, d.message);
  }

  function exporter() {
    const texte = versCsv(lignesCsv(filtered, finance));
    const url = URL.createObjectURL(new Blob([texte], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `projets-${jourDe(new Date())}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const itemMenu = "flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-muted";

  const colonnes = colonnesProjets(finance, peutModifier);
  const lignesTableau: LigneTableau[] = vue !== "tableau" ? [] : filtered.map((p) => {
    const v = valeursProjet(p);
    return {
      id: p.id,
      cellules: {
        nom: {
          v: v.nom,
          aff: (
            <span className="font-medium">
              {p.sante && <span className="mr-1.5 align-middle"><PastilleSante niveau={p.sante.niveau} raisons={p.sante.raisons} /></span>}
              <Link href={`/projets/${p.id}`} className="hover:underline">{p.name}</Link>
              {(p.responsable || p.attenteDe || p.priorite !== "NORMALE") && (
                <span className="mt-1 flex flex-wrap gap-1 text-xs font-normal">
                  {p.priorite === "CHAUD" && <span className="rounded bg-destructive-doux px-1.5 text-destructive">🔥 Chaud</span>}
                  {p.priorite === "HAUTE" && <span className="rounded bg-warning-doux px-1.5 text-warning">Haute</span>}
                  {p.attenteDe && (
                    <span className={`rounded px-1.5 ${couleurAttente[p.attenteDe]}`}>
                      ⏳ {libAttente[p.attenteDe]}{p.attenteDepuis ? ` · ${joursDepuis(p.attenteDepuis)} j` : ""}
                    </span>
                  )}
                  {p.responsable && <span className="rounded bg-muted px-1.5 text-muted-foreground">👤 {p.responsable.split(" ")[0]}</span>}
                </span>
              )}
            </span>
          ),
        },
        client: v.client,
        etape: {
          v: v.etape,
          aff: (
            <div className="min-w-[11rem] text-left">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${COULEUR_ETAPE[p.etape] ?? COULEUR_ETAPE_DEFAUT}`} data-etape={p.etape}>{p.libelleEtape}</span>
                <Badge variant={projectStatusVariant[p.status]} className="hidden xl:inline-flex">{projectStatusLabel[p.status]}</Badge>
              </div>
              <div className="mt-1.5 flex items-center gap-2" title={p.avanceeSource === "dates" ? `environ ${p.avancee} % d'après les jours écoulés (aucune tâche avancée)` : `${p.avancee} % fait`}>
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                  <div className={`h-full rounded-full ${p.enRetard ? "bg-destructive" : p.avancee >= 100 ? "bg-success" : "bg-primary"}`} style={{ width: `${Math.max(p.avancee, p.avancee > 0 ? 4 : 0)}%` }} />
                </div>
                <span className="text-xs tabular-nums text-muted-foreground">{p.avanceeSource === "dates" ? `≈ ${p.avancee} % (d'après les dates)` : `${p.avancee} %`}</span>
              </div>
              {p.detailEtape && <p className={`mt-0.5 text-xs ${p.enRetard ? "font-medium text-destructive" : "text-muted-foreground"}`}>{p.detailEtape}</p>}
              {p.alertes.length > 0 && (
                <p className="mt-1 flex flex-wrap gap-1 text-xs" data-alertes>
                  {p.alertes.map((a) => (
                    <span key={a} className="inline-flex items-center gap-1 rounded bg-destructive-doux px-1.5 text-destructive"><AlertTriangle className="h-3 w-3" aria-hidden />{a}</span>
                  ))}
                </p>
              )}
              {p.prochaine && <p className="mt-1 text-xs text-muted-foreground lg:hidden"><ArrowRight className="mr-1 inline h-3 w-3" aria-hidden />{p.prochaine.texte}</p>}
            </div>
          ),
        },
        prochaine: p.prochaine
          ? {
              v: v.prochaine,
              aff: (
                <span className="text-sm">
                  <span className={p.prochaine.urgent ? "font-medium text-destructive" : undefined}>{p.prochaine.texte}</span>
                  {p.prochaine.echeance && <span className="block text-xs text-muted-foreground">{p.prochaine.urgent ? "dû le" : "d'ici le"} {jourCourt(p.prochaine.echeance)}</span>}
                </span>
              ),
            }
          : null,
        debut: {
          v: v.debut,
          aff: (
            <span className="whitespace-nowrap text-sm">
              {p.dateDebut ? jourCourt(p.dateDebut) : <span className="text-muted-foreground">—</span>}
              {p.city && <span className="block text-xs text-muted-foreground">{p.city}</span>}
            </span>
          ),
        },
        fin: { v: v.fin, aff: <span className="whitespace-nowrap text-sm">{p.dateFin ? jourCourt(p.dateFin) : <span className="text-muted-foreground">—</span>}</span> },
        paye: {
          v: v.paye,
          aff: p.paye ? <span className="text-success">✓ Payé</span> : p.status === "TERMINE" ? <span className="font-medium text-warning">À encaisser</span> : <span className="text-muted-foreground">—</span>,
        },
        vente: {
          v: v.vente,
          aff: (
            <span className="text-sm tabular-nums">
              {p.revenuHT ? formatCAD(p.revenuHT) : <span className="text-muted-foreground">—</span>}
              {p.coutPrevu != null && <span className="block text-xs text-muted-foreground">coût prévu {formatCAD(p.coutPrevu)}</span>}
              {p.margePrevue != null && <span className="block text-xs text-success">marge {formatCAD(p.margePrevue)}</span>}
            </span>
          ),
        },
        actions: {
          v: null,
          aff: (
            <span className="relative inline-block">
              <button type="button" aria-label={`Actions pour ${p.name}`} className="rounded p-1.5 hover:bg-muted" onClick={() => setMenu(menu === p.id ? null : p.id)}>
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {menu === p.id && (
                <>
                  <button type="button" aria-label="Fermer le menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenu(null)} />
                  <div className="absolute right-0 top-9 z-20 w-56 rounded-md border bg-popover p-1 text-left text-sm shadow-md" role="menu">
                    <p className="px-2 py-1 text-xs text-muted-foreground">Statut</p>
                    {(Object.keys(projectStatusLabel) as ProjectStatus[]).map((st) => (
                      <button key={st} type="button" role="menuitem" disabled={enCours} className={itemMenu} onClick={() => lancer(() => changerStatutProjets([p.id], st) as Promise<Resultat>, `${p.name} : ${projectStatusLabel[st]}`)}>
                        <Check className={`h-3.5 w-3.5 ${p.status === st ? "" : "invisible"}`} /> {projectStatusLabel[st]}
                      </button>
                    ))}
                    <div className="my-1 border-t" />
                    <button type="button" role="menuitem" disabled={enCours} className={itemMenu} onClick={() => lancer(() => setProjetPaye(p.id, !p.paye) as Promise<Resultat>, p.paye ? "Marqué non payé" : "Marqué payé")}>
                      <Check className="h-3.5 w-3.5" /> {p.paye ? "Marquer non payé" : "Marquer payé"}
                    </button>
                    {membres.length > 0 && (
                      <button type="button" role="menuitem" className={itemMenu} onClick={() => { setMenu(null); setResponsable([p]); }}>
                        <UserRound className="h-3.5 w-3.5" /> Changer le responsable
                      </button>
                    )}
                    <button type="button" role="menuitem" className={itemMenu} onClick={() => { setMenu(null); setDates(p); }}>
                      <CalendarRange className="h-3.5 w-3.5" /> Changer les dates
                    </button>
                    <button type="button" role="menuitem" className={itemMenu} onClick={() => { setMenu(null); setADupliquer(p); }}>
                      <Copy className="h-3.5 w-3.5" /> Dupliquer
                    </button>
                    <button type="button" role="menuitem" disabled={enCours} className={itemMenu} onClick={() => lancer(() => archiverProjets([p.id], !p.archive) as Promise<Resultat>, p.archive ? "Projet restauré" : "Projet archivé")}>
                      {p.archive ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />} {p.archive ? "Restaurer" : "Archiver"}
                    </button>
                    <button type="button" role="menuitem" className={cn(itemMenu, "text-destructive")} onClick={() => { setMenu(null); setASupprimer([p]); }}>
                      <Trash2 className="h-3.5 w-3.5" /> Supprimer
                    </button>
                  </div>
                </>
              )}
            </span>
          ),
        },
      },
    };
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative max-w-sm flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={recherche}
            placeholder="Rechercher un projet… ( / )"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); } }}
            className="pl-9"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">Tous les statuts</option>
          {Object.entries(projectStatusLabel).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        {nbAnciens > 0 && !status && !query && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[hsl(var(--primary))]"
              checked={voirAnciens}
              onChange={(e) => setVoirAnciens(e.target.checked)}
            />
            Afficher les anciens ({nbAnciens})
          </label>
        )}
        {nbArchives > 0 && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={voirArchives} onChange={(e) => { setVoirArchives(e.target.checked); setChoisis(new Set()); }} />
            Archivés ({nbArchives})
          </label>
        )}
        <div className="ml-auto flex items-center gap-2">
          <div className="inline-flex rounded-md border bg-background p-0.5" role="group" aria-label="Vue de la liste">
            {VUES_UI.map(({ v, lib, icone }) => (
              <button
                key={v}
                type="button"
                aria-pressed={vue === v}
                onClick={() => { setVue(v); setMenu(null); }}
                className={cn("inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-sm transition-colors", vue === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
              >
                {icone}<span className="hidden sm:inline">{lib}</span>
              </button>
            ))}
          </div>
          <Button size="sm" variant="outline" onClick={exporter} disabled={!filtered.length} title="Exporter la liste filtrée (CSV pour Excel)">
            <Download className="h-4 w-4" /> <span className="hidden sm:inline">CSV</span>
          </Button>
          <div className="relative">
            <Button size="sm" variant="ghost" aria-label="Raccourcis clavier" aria-expanded={aide} onClick={() => setAide((a) => !a)}>
              <Keyboard className="h-4 w-4" /> ?
            </Button>
            {aide && (
              <>
                <button type="button" aria-label="Fermer l'aide" className="fixed inset-0 z-10 cursor-default" onClick={() => setAide(false)} />
                <div className="absolute right-0 top-10 z-20 w-64 rounded-md border bg-popover p-3 text-sm shadow-md" role="note" data-aide-raccourcis>
                  <p className="mb-2 font-medium">Raccourcis clavier</p>
                  <ul className="space-y-1">
                    {RACCOURCIS.map(([k, l]) => (
                      <li key={k} className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">{l}</span>
                        <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">{k}</kbd>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-muted-foreground">Inactifs pendant la saisie dans un champ.</p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {FILTRES.map(({ f, lib }) => {
          const n = f === "tous" ? 0 : projects.filter((p) => !p.archive && passeFiltre(p, f, moi, aujourdhui) && (f === "argent" || !["TERMINE", "ANNULE"].includes(p.status))).length;
          return (
            <button
              key={f}
              onClick={() => setFiltre(f)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${filtre === f ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}
            >
              {lib}{n > 0 ? ` (${n})` : ""}
            </button>
          );
        })}
        {/* Tri « les plus malades d'abord » (santé des projets actifs) : vaut aussi pour la vue par étape. */}
        <button
          type="button"
          aria-pressed={tri.cle === "sante"}
          onClick={() => setTri((t) => (t.cle === "sante" ? TRI_DEFAUT : { cle: "sante", sens: "asc" }))}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${tri.cle === "sante" ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}
          title="Rouge d'abord, puis jaune, puis vert ; les projets non actifs en bas"
          data-tri-sante
        >
          Les plus malades d&apos;abord
        </button>
      </div>

      {peutModifier && selection.length > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2 text-sm shadow-sm" data-selection-projets>
          <span className="px-1 font-medium">{selection.length} projet{selection.length > 1 ? "s" : ""}</span>
          <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value="" disabled={enCours} onChange={(e) => e.target.value && lancer(() => changerStatutProjets(selection.map((p) => p.id), e.target.value as ProjectStatus) as Promise<Resultat>, "Statut changé")}>
            <option value="">Changer le statut…</option>
            {Object.entries(projectStatusLabel).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          {membres.length > 0 && (
            <Button size="sm" variant="outline" disabled={enCours} onClick={() => setResponsable(selection)}>
              <UserRound className="h-4 w-4" /> Responsable
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={enCours} onClick={() => lancer(() => archiverProjets(selection.map((p) => p.id), !voirArchives) as Promise<Resultat>, voirArchives ? "Projets restaurés" : "Projets archivés")}>
            {voirArchives ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />} {voirArchives ? "Restaurer" : "Archiver"}
          </Button>
          <Button size="sm" variant="outline" className="text-destructive" disabled={enCours} onClick={() => setASupprimer(selection)}>
            <Trash2 className="h-4 w-4" /> Supprimer
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setChoisis(new Set())}>Annuler</Button>
          {enCours && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
      )}

      {vue === "etapes" && <VueKanban projets={filtered} peutModifier={peutModifier && !voirArchives} enCours={enCours} onDeposer={deposer} />}
      {vue === "frise" && <VueFrise projets={filtered} />}

      {vue === "tableau" && (
        <TableauDonnees
          data-tableau="projets"
          colonnes={colonnes}
          lignes={lignesTableau}
          mobile="cartes"
          parPage={500}
          triControle={{ ...triPourTableau(tri), surTri: (cle) => { const c = cleTriDe(cle); if (c) setTri((t) => triSuivant(t, c)); } }}
          selection={peutModifier ? { actions: [], coches: choisis, surCoches: setChoisis, barre: false } : undefined}
          vide={voirArchives ? "Aucun projet archivé." : "Aucun projet."}
        />
      )}

      {aSupprimer && (
        <ConfirmerSuppression
          projets={aSupprimer}
          enCours={enCours}
          onClose={() => setASupprimer(null)}
          onSupprimer={(ids) => lancer(() => supprimerProjetsVides(ids) as Promise<Resultat>, ids.length > 1 ? "Projets supprimés" : "Projet supprimé", () => setASupprimer(null))}
          onArchiver={(ids) => lancer(() => archiverProjets(ids, true) as Promise<Resultat>, ids.length > 1 ? "Projets archivés" : "Projet archivé", () => setASupprimer(null))}
        />
      )}
      {dates && <ChangerDates projet={dates} onClose={() => setDates(null)} onFait={() => router.refresh()} />}
      {responsable && <ChangerResponsable projets={responsable} membres={membres} onClose={() => setResponsable(null)} onFait={() => { setChoisis(new Set()); router.refresh(); }} />}
      {aDupliquer && <DupliquerProjet projet={aDupliquer} clients={clients.length ? clients : [{ id: aDupliquer.clientId, label: aDupliquer.clientName }]} onClose={() => setADupliquer(null)} />}
      {aAnnuler && (
        <Dialog open onOpenChange={(o) => !o && setAAnnuler(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Annuler « {aAnnuler.name} » ?</DialogTitle>
              <DialogDescription>Le projet passe au statut « Annulé ». Rien n&apos;est supprimé et le client n&apos;est pas avisé ; tu peux remettre un autre statut plus tard.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setAAnnuler(null)} disabled={enCours}>Garder</Button>
              <Button variant="destructive" disabled={enCours} onClick={() => lancer(() => changerStatutProjets([aAnnuler.id], "ANNULE") as Promise<Resultat>, `${aAnnuler.name} : annulé`, () => setAAnnuler(null))}>
                {enCours && <Loader2 className="h-4 w-4 animate-spin" />} Annuler le projet
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** Supprimer = définitif, seulement pour un projet sans facture, heure pointée, facture fournisseur ni dépense. */
function ConfirmerSuppression({ projets, enCours, onClose, onSupprimer, onArchiver }: { projets: ProjectRow[]; enCours: boolean; onClose: () => void; onSupprimer: (ids: string[]) => void; onArchiver: (ids: string[]) => void }) {
  const vides = projets.filter((p) => p.supprimable);
  const pleins = projets.filter((p) => !p.supprimable);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Supprimer {projets.length > 1 ? `${projets.length} projets` : `« ${projets[0].name} »`} ?</DialogTitle>
          <DialogDescription>
            La suppression est définitive : tâches, liste d&apos;achat, documents et photos du projet partent avec. Les soumissions restent, détachées du projet.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          {vides.length > 0 && (
            <div>
              <p className="font-medium">Sera supprimé :</p>
              <ul className="ml-4 list-disc text-muted-foreground">{vides.map((p) => <li key={p.id}>{p.name}</li>)}</ul>
            </div>
          )}
          {pleins.length > 0 && (
            <div className="rounded-md border border-warning-bord bg-warning-doux p-2 text-warning">
              <p className="font-medium">Ne peut pas être supprimé (historique à garder) :</p>
              <ul className="ml-4 list-disc">{pleins.map((p) => <li key={p.id}>{p.name} — {p.raisonNonSupprimable}</li>)}</ul>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={enCours}>Annuler</Button>
          {pleins.length > 0 && <Button variant="outline" disabled={enCours} onClick={() => onArchiver(pleins.map((p) => p.id))}><Archive className="h-4 w-4" /> Archiver {pleins.length > 1 ? "ceux-là" : "à la place"}</Button>}
          {vides.length > 0 && <Button variant="destructive" disabled={enCours} onClick={() => onSupprimer(vides.map((p) => p.id))}>{enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Supprimer {vides.length > 1 ? `les ${vides.length}` : ""}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChangerDates({ projet, onClose, onFait }: { projet: ProjectRow; onClose: () => void; onFait: () => void }) {
  const [enCours, demarrer] = useTransition();
  const [debut, setDebut] = useState(projet.dateDebut?.slice(0, 10) ?? "");
  const [fin, setFin] = useState(projet.dateFin?.slice(0, 10) ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Dates de « {projet.name} »</DialogTitle>
          <DialogDescription>Tant que le projet n&apos;est ni terminé ni annulé, ce qui n&apos;est pas fait glisse avec la date de début (tout le plan s&apos;il est généré, et la fin est alors celle du plan). Le client n&apos;est pas avisé.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">Début<Input type="date" value={debut} onChange={(e) => setDebut(e.target.value)} className="mt-1" /></label>
          <label className="text-sm">Fin prévue<Input type="date" value={fin} onChange={(e) => setFin(e.target.value)} className="mt-1" /></label>
        </div>
        {erreur && <p className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={enCours}>Annuler</Button>
          <Button
            disabled={enCours || !debut}
            onClick={() => demarrer(async () => {
              const r = await changerDatesProjet(projet.id, debut || null, fin || null);
              if (!r.ok) return setErreur(("error" in r && r.error) || "Erreur");
              const alertes = "alertes" in r && Array.isArray(r.alertes) ? r.alertes : [];
              const resume = "resume" in r && typeof r.resume === "string" ? r.resume : "Dates changées.";
              toast.success([resume, ...alertes].join(" "));
              onFait();
              onClose();
            })}
          >
            {enCours && <Loader2 className="h-4 w-4 animate-spin" />} Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
