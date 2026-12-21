"use client";

/**
 * Diagramme de Gantt maison (remplace gantt-task-react, 2026-11-30). Colonne des tâches figée à gauche, frise par jour à
 * droite (mois / jours, fins de semaine et fériés du Québec grisés, ligne d'aujourd'hui), zoom Jour / Semaine / Mois.
 * Barres : glisser = déplacer, bords = durée, poignée du bas = avancée ; clic = édition (onEdit). Clavier : Entrée =
 * éditer, ← → = déplacer d'un jour, Maj + ← → = changer la fin. Flèches de dépendance (fin → début) en SVG sous les barres.
 * Mise à jour optimiste puis action serveur ; erreur = retour à l'état d'avant + toast.
 * Tout le calcul (jours, positions, aimantation, flèches) est dans gantt-geometrie.ts (testé).
 * Performance : barres et rangées mémoïsées ; pendant un glissement, seul l'aperçu de la tâche tirée change, et
 * seulement quand on franchit un jour (pas à chaque pixel).
 */
import {
  memo,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent as ClavierEvt,
  type PointerEvent as PointeurEvt,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CalendarRange, Check, Crosshair } from "lucide-react";
import { jourDe } from "@/lib/jour-chantier";
import { setTaskProgress, updateTaskDates } from "@/lib/actions/schedule";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  HAUTEUR_BARRE,
  HAUTEUR_ENTETE,
  HAUTEUR_ENTETE_JOURS,
  HAUTEUR_ENTETE_MOIS,
  HAUTEUR_LIGNE,
  LARGEUR_JOUR,
  ZOOMS,
  appliquerGlisse,
  bornes,
  cheminArrondi,
  deltaJours,
  dureeTexte,
  encreSur,
  enRetard,
  entetes,
  etiquetteDedans,
  jourCourt,
  jourLong,
  jourNum,
  jourStr,
  joursOuvrables,
  plagesNonOuvrables,
  pointsFleche,
  positionBarre,
  progressionDepuis,
  type ModeGlisse,
  type Zoom,
} from "./gantt-geometrie";

export interface GanttTaskData {
  id: string;
  nom: string;
  start: string;
  end: string;
  progression: number;
  isMilestone: boolean;
  couleur: string | null;
  dependencies: string[];
  assigne?: string | null;
}

/** Tâche « à faire » du projet (liste des tâches), posée sur la frise à son échéance. */
export interface GanttAFaire {
  id: string;
  titre: string;
  /** Échéance, AAAA-MM-JJ. */
  echeance: string;
  fait: boolean;
  assigne?: string | null;
}

interface Props {
  tasks: GanttTaskData[];
  /** Tâches à faire du projet qui ont une échéance : une ligne chacune sous les barres. */
  aFaire?: GanttAFaire[];
  criticalIds: string[];
  /** Clic sur une barre / Entrée : ouvrir l'édition de la tâche. */
  onEdit?: (id: string) => void;
  /** Bouton affiché dans l'état vide (ex. « Ajouter une tâche »). */
  actionVide?: ReactNode;
}

/** Tâche telle qu'affichée : jours entiers + drapeaux. */
interface Vue {
  id: string;
  nom: string;
  debut: number;
  fin: number;
  progression: number;
  jalon: boolean;
  couleur: string;
  encre: string;
  assigne: string | null;
  critique: boolean;
  retard: boolean;
  termine: boolean;
  /** Signature des valeurs du serveur : une retouche optimiste ne vaut que tant que le serveur n'a pas changé. */
  sig: string;
}

interface Valeurs {
  debut: number;
  fin: number;
  progression: number;
}

const ENCRE_SOMBRE = "rgb(24 16 28)";

function libelleAria(t: Vue): string {
  const quand = t.jalon ? `jalon le ${jourLong(t.debut)}` : `du ${jourLong(t.debut)} au ${jourLong(t.fin)}, ${dureeTexte(joursOuvrables(t.debut, t.fin))}`;
  return [
    t.nom,
    quand,
    `${t.progression} % fait`,
    t.assigne ? `assignée à ${t.assigne}` : null,
    t.critique ? "chemin critique" : null,
    t.retard ? "en retard" : null,
    "Entrée pour modifier, flèches pour déplacer d'un jour" + (t.jalon ? "" : ", Maj et flèches pour changer la fin"),
  ]
    .filter(Boolean)
    .join(". ");
}

interface Appels {
  pointeurBas: (e: PointeurEvt<HTMLDivElement>, id: string) => void;
  pointeurBouge: (e: PointeurEvt<HTMLDivElement>) => void;
  pointeurHaut: (e: PointeurEvt<HTMLDivElement>) => void;
  pointeurAnnule: () => void;
  clavier: (e: ClavierEvt<HTMLDivElement>, id: string) => void;
  survol: (id: string | null) => void;
  editer: (id: string) => void;
  reperer: (id: string) => void;
}

export function GanttChart({ tasks, criticalIds, onEdit, actionVide, aFaire }: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const idSvg = useId().replace(/:/g, "");
  const [aujourdhui] = useState(() => jourNum(jourDe(new Date())));
  const [zoom, setZoom] = useState<Zoom>("semaine");
  const lj = LARGEUR_JOUR[zoom];
  const [survol, setSurvol] = useState<string | null>(null);
  const [apercu, setApercu] = useState<({ id: string } & Valeurs) | null>(null);
  const [retouches, setRetouches] = useState<Record<string, Valeurs & { sig: string }>>({});
  const [annonce, setAnnonce] = useState("");

  const defile = useRef<HTMLDivElement>(null);
  const gauche = useRef<HTMLDivElement>(null);

  // ── Données : serveur → jours, puis retouches optimistes, puis aperçu du glissement ──
  const critiques = useMemo(() => new Set(criticalIds), [criticalIds]);
  const effectives = useMemo<Vue[]>(
    () =>
      tasks.map((t) => {
        const debut = jourNum(t.start);
        const sig = `${t.start}|${t.end}|${t.progression}`;
        const r = retouches[t.id];
        const v: Valeurs = r && r.sig === sig ? r : { debut, fin: t.isMilestone ? debut : Math.max(debut, jourNum(t.end)), progression: t.progression };
        const couleur = t.couleur || "hsl(var(--primary))";
        const e = t.couleur ? encreSur(t.couleur) : "clair";
        return {
          id: t.id,
          nom: t.nom,
          ...v,
          jalon: t.isMilestone,
          couleur,
          encre: t.couleur ? (e === "sombre" ? ENCRE_SOMBRE : "#fff") : "hsl(var(--primary-foreground))",
          assigne: t.assigne ?? null,
          critique: critiques.has(t.id),
          retard: enRetard(v.fin, v.progression, aujourdhui),
          termine: v.progression >= 100,
          sig,
        };
      }),
    [tasks, retouches, critiques, aujourdhui],
  );
  const vues = useMemo(() => {
    if (!apercu) return effectives;
    return effectives.map((t) =>
      t.id === apercu.id
        ? { ...t, ...apercu, retard: enRetard(apercu.fin, apercu.progression, aujourdhui), termine: apercu.progression >= 100 }
        : t,
    );
  }, [effectives, apercu, aujourdhui]);

  const parId = useMemo(() => new Map(vues.map((t, i) => [t.id, { t, i }])), [vues]);
  const todos = useMemo(
    () => (aFaire ?? []).map((t) => ({ ...t, jour: jourNum(t.echeance) })).sort((x, y) => x.jour - y.jour || x.titre.localeCompare(y.titre)),
    [aFaire],
  );
  const b = useMemo(() => bornes([...effectives, ...todos.map((t) => ({ debut: t.jour, fin: t.jour }))], aujourdhui), [effectives, todos, aujourdhui]);
  const largeur = b.nbJours * lj;
  // Sous les barres : une ligne de titre « À faire », puis une ligne par tâche à faire.
  const lignesTodos = todos.length ? todos.length + 1 : 0;
  const hauteur = Math.max(vues.length + lignesTodos, 1) * HAUTEUR_LIGNE;
  const tete = useMemo(() => entetes(b.origine, b.nbJours, zoom), [b.origine, b.nbJours, zoom]);
  const gris = useMemo(() => plagesNonOuvrables(b.origine, b.nbJours, lj), [b.origine, b.nbJours, lj]);
  const aujVisible = aujourdhui >= b.origine && aujourdhui < b.origine + b.nbJours;
  const xAuj = (aujourdhui - b.origine) * lj;

  // Liens (prédécesseur → successeur) et voisins de la tâche survolée.
  const liens = useMemo(() => {
    const out: { de: string; vers: string }[] = [];
    for (const t of tasks) for (const p of t.dependencies) out.push({ de: p, vers: t.id });
    return out;
  }, [tasks]);
  const voisins = useMemo(() => {
    const s = new Set<string>();
    if (!survol) return s;
    for (const l of liens) {
      if (l.de === survol) s.add(l.vers);
      if (l.vers === survol) s.add(l.de);
    }
    return s;
  }, [liens, survol]);

  const fleches = useMemo(() => {
    const out: { cle: string; d: string; actif: boolean }[] = [];
    for (const l of liens) {
      const a = parId.get(l.de);
      const z = parId.get(l.vers);
      if (!a || !z) continue;
      const pa = positionBarre(a.t.debut, a.t.fin, a.t.jalon, b.origine, lj);
      const pz = positionBarre(z.t.debut, z.t.fin, z.t.jalon, b.origine, lj);
      const pts = pointsFleche(pa.sortie, a.i * HAUTEUR_LIGNE + HAUTEUR_LIGNE / 2, pz.entree - 1.5, z.i * HAUTEUR_LIGNE + HAUTEUR_LIGNE / 2);
      out.push({ cle: `${l.de}>${l.vers}`, d: cheminArrondi(pts), actif: survol === l.de || survol === l.vers });
    }
    // Les flèches actives en dernier : dessinées par-dessus les autres.
    return out.sort((x, y) => Number(x.actif) - Number(y.actif));
  }, [liens, parId, b.origine, lj, survol]);

  // ── Défilement : ouverture sur aujourd'hui (si pendant le projet) ou le début ; zoom qui garde le centre ──
  const largeurVisible = () => (defile.current?.clientWidth ?? 0) - (gauche.current?.offsetWidth ?? 0);
  const centrePrevu = useRef<number | null>(null);
  const ouvert = useRef(false);
  useLayoutEffect(() => {
    const el = defile.current;
    if (!el || vues.length === 0) return;
    if (!ouvert.current) {
      ouvert.current = true;
      const cible = aujourdhui >= b.premier && aujourdhui <= b.dernier ? aujourdhui : b.premier;
      el.scrollLeft = Math.max(0, (cible - b.origine) * lj - largeurVisible() * 0.2);
    } else if (centrePrevu.current != null) {
      el.scrollLeft = Math.max(0, (centrePrevu.current - b.origine) * lj - largeurVisible() / 2);
      centrePrevu.current = null;
    }
    // Seulement à l'ouverture et au changement de zoom (lj) : pas à chaque modification de tâche.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lj, vues.length > 0]);

  function changerZoom(z: Zoom) {
    const el = defile.current;
    if (el && z !== zoom) centrePrevu.current = b.origine + (el.scrollLeft + largeurVisible() / 2) / lj;
    setZoom(z);
  }
  function allerA(jour: number, position = 0.5) {
    defile.current?.scrollTo({ left: Math.max(0, (jour - b.origine) * lj - largeurVisible() * position), behavior: "smooth" });
  }

  // ── Enregistrement (optimiste) ──
  const retirer = useCallback((id: string) => {
    setRetouches((r) => {
      const n = { ...r };
      delete n[id];
      return n;
    });
  }, []);

  function enregistrer(t: Vue, v: Valeurs, quoi: "dates" | "progres") {
    setRetouches((r) => ({ ...r, [t.id]: { ...v, sig: t.sig } }));
    startTransition(async () => {
      try {
        const res = quoi === "dates" ? await updateTaskDates(t.id, jourStr(v.debut), jourStr(v.fin)) : await setTaskProgress(t.id, v.progression);
        if (res.ok) {
          if (quoi === "dates") toast.success("Échéancier mis à jour");
          router.refresh();
        } else {
          retirer(t.id);
          toast.error(res.error ?? "Modification refusée");
        }
      } catch {
        retirer(t.id);
        toast.error("Modification non enregistrée (réseau ?)");
      }
    });
  }

  // ── Glissement (souris et doigt) ──
  const glisse = useRef<{
    id: string;
    mode: ModeGlisse;
    pointeur: number;
    x0: number;
    base: Valeurs;
    dernier: Valeurs;
    largeurBarre: number;
    bouge: boolean;
  } | null>(null);
  const minuteries = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const actuel = (id: string) => effectives.find((t) => t.id === id);

  const impl: Appels = {
    pointeurBas(e, id) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const t = actuel(id);
      if (!t) return;
      const poignee = (e.target as HTMLElement).closest<HTMLElement>("[data-poignee]")?.dataset.poignee as ModeGlisse | undefined;
      const mode: ModeGlisse = t.jalon ? "deplacer" : poignee ?? "deplacer";
      e.currentTarget.setPointerCapture(e.pointerId);
      const v = { debut: t.debut, fin: t.fin, progression: t.progression };
      glisse.current = { id, mode, pointeur: e.pointerId, x0: e.clientX, base: v, dernier: v, largeurBarre: e.currentTarget.offsetWidth, bouge: false };
    },
    pointeurBouge(e) {
      const g = glisse.current;
      if (!g || e.pointerId !== g.pointeur) return;
      const dx = e.clientX - g.x0;
      if (!g.bouge && Math.abs(dx) < 4) return;
      g.bouge = true;
      const t = actuel(g.id);
      const v: Valeurs =
        g.mode === "progres"
          ? { ...g.base, progression: progressionDepuis(g.base.progression, dx, g.largeurBarre) }
          : { ...appliquerGlisse(g.base, g.mode, deltaJours(dx, lj), !!t?.jalon), progression: g.base.progression };
      if (v.debut !== g.dernier.debut || v.fin !== g.dernier.fin || v.progression !== g.dernier.progression) {
        g.dernier = v;
        setApercu({ id: g.id, ...v });
      }
    },
    pointeurHaut(e) {
      const g = glisse.current;
      if (!g || e.pointerId !== g.pointeur) return;
      glisse.current = null;
      setApercu(null);
      setSurvol(null); // l'info-bulle reviendra au prochain survol (sinon elle resterait sur la boîte d'édition)
      if (!g.bouge) {
        if (g.mode !== "progres") onEdit?.(g.id);
        return;
      }
      const t = actuel(g.id);
      if (!t) return;
      const v = g.dernier;
      if (g.mode === "progres") {
        if (v.progression !== g.base.progression) enregistrer(t, v, "progres");
      } else if (v.debut !== g.base.debut || v.fin !== g.base.fin) {
        enregistrer(t, v, "dates");
      }
    },
    pointeurAnnule() {
      glisse.current = null;
      setApercu(null);
    },
    clavier(e, id) {
      const t = actuel(id);
      if (!t) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onEdit?.(id);
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const d = e.key === "ArrowLeft" ? -1 : 1;
      const mode = e.shiftKey && !t.jalon ? "fin" : "deplacer";
      const v = { ...appliquerGlisse(t, mode, d, t.jalon), progression: t.progression };
      setRetouches((r) => ({ ...r, [t.id]: { ...v, sig: t.sig } }));
      setAnnonce(t.jalon ? `${t.nom} : ${jourLong(v.debut)}` : `${t.nom} : du ${jourLong(v.debut)} au ${jourLong(v.fin)}`);
      // Plusieurs touches de suite = un seul enregistrement, 700 ms après la dernière.
      const m = minuteries.current;
      clearTimeout(m.get(id));
      m.set(
        id,
        setTimeout(() => {
          m.delete(id);
          enregistrer(t, v, "dates");
        }, 700),
      );
    },
    survol(id) {
      if (glisse.current) return;
      setSurvol(id);
    },
    editer(id) {
      onEdit?.(id);
    },
    reperer(id) {
      const t = actuel(id);
      if (t) allerA(t.debut, 0.2);
    },
  };
  const implRef = useRef(impl);
  implRef.current = impl;
  // Fonctions stables pour les barres mémoïsées : elles appellent toujours la dernière version.
  const appels = useMemo<Appels>(
    () => ({
      pointeurBas: (e, id) => implRef.current.pointeurBas(e, id),
      pointeurBouge: (e) => implRef.current.pointeurBouge(e),
      pointeurHaut: (e) => implRef.current.pointeurHaut(e),
      pointeurAnnule: () => implRef.current.pointeurAnnule(),
      clavier: (e, id) => implRef.current.clavier(e, id),
      survol: (id) => implRef.current.survol(id),
      editer: (id) => implRef.current.editer(id),
      reperer: (id) => implRef.current.reperer(id),
    }),
    [],
  );

  if (tasks.length === 0 && todos.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card px-6 py-12 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <CalendarRange className="h-6 w-6" />
        </span>
        <div>
          <p className="font-medium">Aucune tâche : ajoute la première</p>
          <p className="mt-1 text-sm text-muted-foreground">Le diagramme de Gantt se dessine dès la première tâche de l&apos;échéancier.</p>
        </div>
        {actionVide}
      </div>
    );
  }

  const enSurvol = survol ? parId.get(survol) : undefined;
  const glisseId = apercu?.id ?? null;

  // Grille de fond : lignes de rangées, lignes de jours (zoom Jour) et de semaines (le lundi : l'origine en est un).
  const fondGrille = {
    backgroundImage: [
      `linear-gradient(to bottom, transparent ${HAUTEUR_LIGNE - 1}px, hsl(var(--border) / 0.6) ${HAUTEUR_LIGNE - 1}px)`,
      `linear-gradient(to right, hsl(var(--border)) 1px, transparent 1px)`,
      ...(zoom === "jour" ? [`linear-gradient(to right, hsl(var(--border) / 0.45) 1px, transparent 1px)`] : []),
    ].join(","),
    backgroundSize: [`100% ${HAUTEUR_LIGNE}px`, `${7 * lj}px 100%`, ...(zoom === "jour" ? [`${lj}px 100%`] : [])].join(","),
  };

  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-sm" data-gantt>
      {/* Barre d'outils : zoom, aujourd'hui, légende */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-3 py-2">
        <div className="inline-flex rounded-full bg-muted p-0.5" role="group" aria-label="Échelle de la frise">
          {ZOOMS.map((z) => (
            <button
              key={z.zoom}
              type="button"
              aria-pressed={zoom === z.zoom}
              onClick={() => changerZoom(z.zoom)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                zoom === z.zoom ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {z.libelle}
            </button>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 px-3 text-xs"
          disabled={!aujVisible}
          title={aujVisible ? undefined : "Aujourd'hui est loin du projet"}
          onClick={() => allerA(aujourdhui)}
        >
          Aujourd&apos;hui
        </Button>
        <Legende />
      </div>

      <div ref={defile} className="relative max-h-[min(72vh,46rem)] overflow-auto overscroll-x-contain" data-gantt-defile>
        <div className="flex" style={{ width: "max-content" }}>
          {/* ── Colonne figée : les tâches ── */}
          <div ref={gauche} className="sticky left-0 z-20 w-44 shrink-0 border-r bg-card sm:w-72">
            <div
              className="sticky top-0 z-10 flex items-end justify-between border-b bg-card px-3 pb-2 text-2xs font-medium uppercase tracking-wide text-muted-foreground"
              style={{ height: HAUTEUR_ENTETE }}
            >
              <span>Tâche ({tasks.length})</span>
              <span>Fait</span>
            </div>
            {vues.map((t) => (
              <Rangee key={t.id} t={t} actif={survol === t.id || voisins.has(t.id)} appels={appels} />
            ))}
            {todos.length > 0 && (
              <div className="flex items-end border-b border-border/60 bg-muted/40 px-3 pb-2 text-2xs font-medium uppercase tracking-wide text-muted-foreground" style={{ height: HAUTEUR_LIGNE }}>
                À faire ({todos.length})
              </div>
            )}
            {todos.map((t) => {
              const retard = !t.fait && t.jour < aujourdhui;
              return (
                <div key={t.id} className="flex items-center gap-2 border-b border-border/60 pl-3 pr-1.5" style={{ height: HAUTEUR_LIGNE }} data-gantt-a-faire={t.id}>
                  <span className={cn("flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border", t.fait ? "border-emerald-600 bg-emerald-600 text-white" : retard ? "border-destructive" : "border-muted-foreground/60")} aria-hidden>
                    {t.fait && <Check className="h-2.5 w-2.5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-sm font-medium leading-tight", t.fait && "text-muted-foreground line-through")}>{t.titre}</span>
                    <span className={cn("mt-0.5 flex items-center gap-1 truncate text-2xs leading-tight text-muted-foreground", retard && "text-destructive")}>
                      {retard && <AlertTriangle className="h-3 w-3 shrink-0" aria-label="En retard" />}
                      <span className="truncate">
                        {jourCourt(t.jour)}
                        {t.assigne && <span className="hidden sm:inline"> · {t.assigne}</span>}
                      </span>
                    </span>
                  </span>
                </div>
              );
            })}
          </div>

          {/* ── Frise ── */}
          <div className="relative shrink-0" style={{ width: largeur }}>
            <div className="sticky top-0 z-10 border-b bg-card" style={{ height: HAUTEUR_ENTETE }}>
              <div className="relative border-b border-border/60" style={{ height: HAUTEUR_ENTETE_MOIS }}>
                {tete.mois.map((m) => (
                  <div
                    key={m.cle}
                    className="absolute top-0 flex h-full items-center truncate border-l px-2 text-xs font-semibold capitalize text-foreground"
                    style={{ left: m.x, width: m.largeur }}
                  >
                    {m.libelle}
                  </div>
                ))}
              </div>
              <div className="relative" style={{ height: HAUTEUR_ENTETE_JOURS }}>
                {tete.graduations.map((g) => {
                  const estAuj = zoom !== "mois" && g.n === aujourdhui;
                  return (
                    <div
                      key={g.n}
                      className={cn(
                        "absolute top-0 flex h-full flex-col items-center justify-center text-2xs leading-none tabular-nums",
                        zoom === "mois" && "items-start border-l pl-1",
                        g.nonOuvrable ? "text-muted-foreground/60" : "text-muted-foreground",
                      )}
                      style={{ left: g.x, width: g.largeur }}
                    >
                      {g.lettre && <span className="mb-0.5 text-2xs font-medium">{g.lettre}</span>}
                      <span
                        className={cn(
                          estAuj && "rounded-full bg-primary px-1 py-0.5 font-semibold text-primary-foreground",
                        )}
                      >
                        {g.libelle}
                      </span>
                    </div>
                  );
                })}
                {aujVisible && zoom === "mois" && (
                  <span className="absolute bottom-0 h-2 w-0.5 rounded-full bg-primary" style={{ left: xAuj + lj / 2 - 1 }} aria-hidden />
                )}
              </div>
            </div>

            <div className="relative isolate select-none" style={{ height: hauteur, ...fondGrille }}>
              {/* Fins de semaine et jours fériés */}
              {gris.map((p) => (
                <div
                  key={p.x}
                  className="absolute inset-y-0 bg-muted/80"
                  style={{
                    left: p.x,
                    width: p.largeur,
                    backgroundImage: p.ferie ? "repeating-linear-gradient(135deg, hsl(var(--border)) 0 1px, transparent 1px 6px)" : undefined,
                  }}
                  title={p.ferie ? "Jour férié" : undefined}
                  aria-hidden
                />
              ))}
              {/* Rangée survolée */}
              {enSurvol && (
                <div className="absolute inset-x-0 bg-primary/5" style={{ top: enSurvol.i * HAUTEUR_LIGNE, height: HAUTEUR_LIGNE }} aria-hidden />
              )}
              {/* Aujourd'hui */}
              {aujVisible && (
                <>
                  <div className="absolute inset-y-0 bg-primary/[0.06]" style={{ left: xAuj, width: lj }} aria-hidden />
                  <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-primary/70" style={{ left: xAuj + lj / 2 }} aria-hidden />
                </>
              )}

              {/* Flèches de dépendance, sous les barres */}
              <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={largeur} height={hauteur} aria-hidden>
                <defs>
                  <marker id={`${idSvg}-f`} viewBox="0 0 8 8" markerWidth="7" markerHeight="7" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse">
                    <path d="M0,0.5 L8,4 L0,7.5 z" className="fill-muted-foreground" opacity={0.7} />
                  </marker>
                  <marker id={`${idSvg}-a`} viewBox="0 0 8 8" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse">
                    <path d="M0,0.5 L8,4 L0,7.5 z" className="fill-primary" />
                  </marker>
                </defs>
                {fleches.map((f) => (
                  <path
                    key={f.cle}
                    d={f.d}
                    fill="none"
                    className={f.actif ? "stroke-primary" : "stroke-muted-foreground"}
                    strokeWidth={f.actif ? 2 : 1.25}
                    opacity={f.actif ? 1 : survol ? 0.25 : 0.55}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    markerEnd={`url(#${idSvg}-${f.actif ? "a" : "f"})`}
                  />
                ))}
              </svg>

              {/* Barres */}
              {vues.map((t, i) => (
                <Barre
                  key={t.id}
                  t={t}
                  i={i}
                  origine={b.origine}
                  lj={lj}
                  etat={survol === t.id ? "actif" : voisins.has(t.id) ? "lie" : null}
                  enGlisse={glisseId === t.id}
                  appels={appels}
                />
              ))}

              {/* Tâches à faire : une pastille à l'échéance */}
              {todos.length > 0 && <div className="absolute inset-x-0 bg-muted/40" style={{ top: vues.length * HAUTEUR_LIGNE, height: HAUTEUR_LIGNE }} aria-hidden />}
              {todos.map((t, k) => {
                const retard = !t.fait && t.jour < aujourdhui;
                const x = (t.jour - b.origine) * lj + lj / 2;
                const haut = (vues.length + 1 + k) * HAUTEUR_LIGNE;
                return (
                  <div key={t.id} className="absolute flex items-center gap-1.5" style={{ left: x - 9, top: haut, height: HAUTEUR_LIGNE }} title={`${t.titre} — ${t.fait ? "faite" : retard ? "en retard" : "à faire"}, échéance le ${jourLong(t.jour)}${t.assigne ? `, ${t.assigne}` : ""}`}>
                    <span className={cn("flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 bg-card", t.fait ? "border-emerald-600 bg-emerald-600 text-white" : retard ? "border-destructive text-destructive" : "border-primary")}>
                      {t.fait ? <Check className="h-3 w-3" /> : retard ? <AlertTriangle className="h-2.5 w-2.5" /> : null}
                    </span>
                    <span className={cn("whitespace-nowrap text-xs", t.fait ? "text-muted-foreground line-through" : retard ? "text-destructive" : "text-foreground")}>{t.titre}</span>
                  </div>
                );
              })}

              {enSurvol && <InfoBulle t={enSurvol.t} i={enSurvol.i} n={vues.length} origine={b.origine} lj={lj} largeur={largeur} />}
            </div>
          </div>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {annonce}
      </p>
    </div>
  );
}

function Legende() {
  const pastille = "inline-flex items-center gap-1.5";
  return (
    <div className="ml-auto hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground md:flex">
      <span className={pastille}>
        <span className="relative h-2.5 w-5 rounded-sm bg-primary/40 ring-2 ring-destructive ring-offset-1 ring-offset-card">
          <span className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-destructive" />
        </span>
        Critique
      </span>
      <span className={pastille}>
        <span className="h-2.5 w-2.5 rotate-45 rounded-[2px] bg-primary" /> Jalon
      </span>
      <span className={pastille}>
        <AlertTriangle className="h-3.5 w-3.5 text-destructive" /> En retard
      </span>
      <span className={pastille}>
        <Check className="h-3.5 w-3.5" /> Terminé
      </span>
      <span className={pastille}>
        <span className="h-3 w-3 rounded-sm border bg-muted" /> Congé
      </span>
      <span className={pastille}>
        <span className="h-3 w-0.5 rounded-full bg-primary" /> Aujourd&apos;hui
      </span>
    </div>
  );
}

const Rangee = memo(function Rangee({ t, actif, appels }: { t: Vue; actif: boolean; appels: Appels }) {
  return (
    <div
      className={cn("group flex items-center gap-2 border-b border-border/60 pl-3 pr-1.5 transition-colors", actif && "bg-primary/5")}
      style={{ height: HAUTEUR_LIGNE }}
      onPointerEnter={() => appels.survol(t.id)}
      onPointerLeave={() => appels.survol(null)}
    >
      <span
        className={cn("h-2.5 w-2.5 shrink-0", t.jalon ? "rotate-45 rounded-[2px]" : "rounded-full")}
        style={{ background: t.couleur }}
        aria-hidden
      />
      <button type="button" className="min-w-0 flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => appels.editer(t.id)} title={`Modifier « ${t.nom} »`}>
        <span className={cn("flex items-center gap-1 text-sm font-medium leading-tight", t.termine && "text-muted-foreground")}>
          <span className="truncate">{t.nom}</span>
          {t.critique && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-destructive" title="Chemin critique" />}
        </span>
        <span className={cn("mt-0.5 flex items-center gap-1 truncate text-2xs leading-tight text-muted-foreground", t.retard && "text-destructive")}>
          {t.retard && <AlertTriangle className="h-3 w-3 shrink-0" aria-label="En retard" />}
          <span className="truncate">
            {jourCourt(t.debut)}
            {!t.jalon && t.fin !== t.debut && ` → ${jourCourt(t.fin)}`}
            {t.assigne && <span className="hidden sm:inline"> · {t.assigne}</span>}
          </span>
        </span>
      </button>
      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {t.termine ? <Check className="ml-auto h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-label="Terminée" /> : `${t.progression} %`}
      </span>
      <button
        type="button"
        className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 sm:inline-flex"
        onClick={() => appels.reperer(t.id)}
        aria-label={`Aller à « ${t.nom} » dans la frise`}
        title="Aller à la barre"
      >
        <Crosshair className="h-3.5 w-3.5" />
      </button>
    </div>
  );
});

const Barre = memo(function Barre({
  t,
  i,
  origine,
  lj,
  etat,
  enGlisse,
  appels,
}: {
  t: Vue;
  i: number;
  origine: number;
  lj: number;
  etat: "actif" | "lie" | null;
  enGlisse: boolean;
  appels: Appels;
}) {
  const p = positionBarre(t.debut, t.fin, t.jalon, origine, lj);
  const haut = i * HAUTEUR_LIGNE;
  const commun = {
    role: "button" as const,
    tabIndex: 0,
    "aria-label": libelleAria(t),
    "data-gantt-barre": t.id,
    onPointerDown: (e: PointeurEvt<HTMLDivElement>) => appels.pointeurBas(e, t.id),
    onPointerMove: appels.pointeurBouge,
    onPointerUp: appels.pointeurHaut,
    onPointerCancel: appels.pointeurAnnule,
    onLostPointerCapture: appels.pointeurAnnule,
    onKeyDown: (e: ClavierEvt<HTMLDivElement>) => appels.clavier(e, t.id),
    onPointerEnter: () => appels.survol(t.id),
    onPointerLeave: () => appels.survol(null),
    onFocus: () => appels.survol(t.id),
    onBlur: () => appels.survol(null),
  };
  const focus = "outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  const relief = etat ? "shadow-[0_0_0_3px_hsl(var(--primary)/0.25)]" : "";

  if (t.jalon) {
    return (
      <>
        <div
          {...commun}
          className={cn("absolute z-10 rounded-sm", focus, enGlisse ? "cursor-grabbing" : "cursor-grab")}
          style={{ left: p.x - 11, top: haut + HAUTEUR_LIGNE / 2 - 11, width: 22, height: 22, touchAction: "pan-y" }}
        >
          <span
            className={cn(
              "absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[3px] shadow-sm transition-shadow",
              t.critique ? "ring-2 ring-destructive ring-offset-1 ring-offset-card" : "ring-2 ring-card",
              t.termine && "opacity-60",
              relief,
            )}
            style={{ background: t.couleur }}
          />
        </div>
        <span
          className="pointer-events-none absolute flex items-center gap-1 whitespace-nowrap text-xs font-medium text-foreground"
          style={{ left: p.x + 16, top: haut, height: HAUTEUR_LIGNE }}
        >
          {t.termine && <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />}
          {t.retard && <AlertTriangle className="h-3.5 w-3.5 text-destructive" />}
          {t.nom}
        </span>
      </>
    );
  }

  const dedans = etiquetteDedans(t.nom, p.largeur);
  // Texte dans la barre : sur la partie pleine (encre calculée) si elle domine, sinon sur la partie claire (texte du thème).
  const encre = t.progression >= 55 ? t.encre : "hsl(var(--foreground))";
  const poignee = "absolute inset-y-0 z-10 flex w-2.5 cursor-ew-resize items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100";
  return (
    <>
      <div
        {...commun}
        className={cn(
          "group absolute z-10 rounded-md transition-shadow",
          focus,
          t.critique && "ring-2 ring-destructive ring-offset-1 ring-offset-card",
          t.termine && "opacity-60",
          enGlisse ? "z-20 cursor-grabbing shadow-lg" : "cursor-grab hover:shadow-md",
          relief,
        )}
        style={{
          left: p.x + 1,
          top: haut + (HAUTEUR_LIGNE - HAUTEUR_BARRE) / 2,
          width: Math.max(p.largeur - 2, 4),
          height: HAUTEUR_BARRE,
          background: `color-mix(in srgb, ${t.couleur} 32%, hsl(var(--card)))`,
          touchAction: "pan-y",
        }}
      >
        {/* Partie faite */}
        <div className="absolute inset-y-0 left-0 overflow-hidden rounded-md" style={{ width: `${t.progression}%`, background: t.couleur }} aria-hidden />
        {/* Bord de la partie claire, pour qu'une barre à 0 % reste bien visible */}
        <div className="pointer-events-none absolute inset-0 rounded-md border" style={{ borderColor: `color-mix(in srgb, ${t.couleur} 55%, transparent)` }} aria-hidden />
        {dedans && (
          <span className="pointer-events-none absolute inset-y-0 left-2.5 right-2.5 flex items-center gap-1 overflow-hidden text-xs font-medium" style={{ color: encre }}>
            {t.termine && <Check className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate">{t.nom}</span>
          </span>
        )}
        {/* Poignées : début, fin, avancée */}
        <span data-poignee="debut" className={cn(poignee, "left-0")} style={{ touchAction: "none" }} aria-hidden>
          <span className="h-3 w-0.5 rounded-full bg-foreground/40" />
        </span>
        <span data-poignee="fin" className={cn(poignee, "right-0")} style={{ touchAction: "none" }} aria-hidden>
          <span className="h-3 w-0.5 rounded-full bg-foreground/40" />
        </span>
        {p.largeur >= 36 && (
          <span
            data-poignee="progres"
            className="absolute -bottom-1.5 z-10 h-3 w-3 -translate-x-1/2 cursor-col-resize rounded-full border-2 border-card opacity-0 shadow transition-opacity group-hover:opacity-100"
            style={{ left: `${t.progression}%`, background: t.couleur, touchAction: "none" }}
            title="Tirer pour changer l'avancée"
            aria-hidden
          />
        )}
        {t.critique && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-destructive ring-2 ring-card" aria-hidden />}
      </div>
      {(!dedans || t.retard) && (
        <span
          className="pointer-events-none absolute flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground"
          style={{ left: p.x + p.largeur + 6, top: haut, height: HAUTEUR_LIGNE }}
        >
          {t.retard && <AlertTriangle className="h-3.5 w-3.5 text-destructive" />}
          {!dedans && (
            <>
              {t.termine && <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />}
              <span className={cn("font-medium", t.termine ? "text-muted-foreground" : "text-foreground")}>{t.nom}</span>
            </>
          )}
        </span>
      )}
    </>
  );
});

function InfoBulle({ t, i, n, origine, lj, largeur }: { t: Vue; i: number; n: number; origine: number; lj: number; largeur: number }) {
  const p = positionBarre(t.debut, t.fin, t.jalon, origine, lj);
  const gaucheBulle = Math.max(4, Math.min((t.jalon ? p.x - 20 : p.x), largeur - 264));
  // En bas de la barre, sauf pour les dernières rangées (au-dessus).
  const dessous = i < Math.max(2, n - 3);
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-30 w-64 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-lg"
      style={dessous ? { left: gaucheBulle, top: (i + 1) * HAUTEUR_LIGNE - 4 } : { left: gaucheBulle, top: i * HAUTEUR_LIGNE + 4, transform: "translateY(-100%)" }}
    >
      <p className="flex items-start gap-1.5 text-sm font-semibold leading-snug">
        <span className={cn("mt-1.5 h-2 w-2 shrink-0", t.jalon ? "rotate-45 rounded-[2px]" : "rounded-full")} style={{ background: t.couleur }} />
        {t.nom}
      </p>
      <p className="mt-1.5 first-letter:uppercase">
        {t.jalon ? `Jalon : ${jourLong(t.debut)}` : t.debut === t.fin ? jourLong(t.debut) : `${jourLong(t.debut)} au ${jourLong(t.fin)}`}
      </p>
      <p className="text-muted-foreground">
        {t.jalon ? "Date unique" : dureeTexte(joursOuvrables(t.debut, t.fin))}
        {t.assigne && ` · ${t.assigne}`}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full" style={{ width: `${t.progression}%`, background: t.couleur }} />
        </div>
        <span className="font-medium tabular-nums">{t.progression} %</span>
      </div>
      {(t.critique || t.retard || t.termine) && (
        <p className="mt-2 flex flex-wrap gap-1">
          {t.critique && <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-800 dark:bg-red-950 dark:text-red-200">Chemin critique</span>}
          {t.retard && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100">En retard</span>}
          {t.termine && <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">Terminée</span>}
        </p>
      )}
    </div>
  );
}
