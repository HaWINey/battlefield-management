"use client";

import { dernierJourDe, jourDe, jourLocal } from "@/lib/jour-chantier";
import { useEffect, useMemo, useState, useCallback, useTransition, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, CalendarPlus, CalendarOff, PanelLeft, X, MapPin, Phone, Car, AlertTriangle, ExternalLink, Navigation, Settings, Pencil, Trash2, Repeat, Lock, Users } from "lucide-react";
import {
  Calendar,
  dateFnsLocalizer,
  Views,
  type View,
  type Event,
  type ToolbarProps,
  type EventProps,
} from "react-big-calendar";
import withDragAndDrop, {
  type EventInteractionArgs,
} from "react-big-calendar/lib/addons/dragAndDrop";
import {
  format, parse, startOfWeek, getDay, isToday, startOfMonth, endOfMonth, endOfWeek, eachDayOfInterval,
  isSameMonth, isSameDay, addMonths, addDays,
} from "date-fns";
import { fr } from "date-fns/locale";
import "react-big-calendar/lib/css/react-big-calendar.css";
import "react-big-calendar/lib/addons/dragAndDrop/styles.css";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { moveCalendarEvent, quickCreateRdv } from "@/app/(app)/planification/calendar-actions";
import { changerAssigneRdv } from "@/app/(app)/planification/deplacements-actions";
import { chercherLeadsRdv, deplacerEvenementAgenda, supprimerEvenementAgenda } from "@/app/(app)/planification/agenda-actions";
import { EvenementAgendaDialog, type EvenementAEditer } from "./evenement-agenda-dialog";
import { FREQUENCES_AGENDA, VISIBILITES_AGENDA, reglesDePersonne } from "@/lib/agenda/types";
import { confirmer } from "@/components/ui/confirmation";
import { SuiviRdv } from "@/components/pap/gestion/suivi-rdv";
import { lienCarte } from "@/components/liens-contact";
import {
  CANAUX,
  initiales,
  type CalendarEventKind,
  type CanalCalendrier,
  type EvenementCalendrier,
  type MembreEquipe,
} from "@/lib/planification/evenements-types";
import { STYLES_CALENDRIER } from "./calendar-styles";
import { telephoneAffiche } from "@/lib/telephone-affiche";

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: () => startOfWeek(new Date(), { weekStartsOn: 1 }),
  getDay,
  locales: { fr },
});

export interface LeadOption {
  id: string;
  title: string;
  /** Ligne de détail (résultat de recherche : téléphone · ville · étape). */
  detail?: string;
}

interface CalEvent extends Event {
  id: string;
  ev: EvenementCalendrier;
  couleur: string;
  kind?: CalendarEventKind;
  rawId?: string;
}

const messages = {
  date: "Date",
  time: "Heure",
  event: "Événement",
  allDay: "Journée",
  week: "Semaine",
  work_week: "Sem. ouvrable",
  day: "Jour",
  month: "Mois",
  previous: "Précédent",
  next: "Suivant",
  yesterday: "Hier",
  tomorrow: "Demain",
  today: "Aujourd'hui",
  agenda: "Agenda",
  noEventsInRange: "Aucun événement sur cette période.",
  showMore: (total: number) => `+ ${total} de plus`,
};

const VIEW_LABELS: { view: View; label: string; touche: string }[] = [
  { view: Views.DAY, label: "Jour", touche: "D" },
  { view: Views.WEEK, label: "Semaine", touche: "W" },
  { view: Views.MONTH, label: "Mois", touche: "M" },
  { view: Views.AGENDA, label: "Agenda", touche: "A" },
];

const COULEUR_CANAL = Object.fromEntries(CANAUX.map((c) => [c.id, c.couleur])) as Record<CanalCalendrier, string>;
const SANS_PERSONNE = "_aucun";

/* ── Préférences d'affichage (par navigateur) ── */
interface Prefs {
  canaux: Partial<Record<CanalCalendrier, boolean>>;
  personnes: Record<string, boolean>;
  barre: boolean;
}
const CLE_PREFS = "planification:affichage";
function lirePrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(CLE_PREFS) ?? "{}") as Partial<Prefs>;
    return { canaux: p.canaux ?? {}, personnes: p.personnes ?? {}, barre: p.barre ?? true };
  } catch {
    return { canaux: {}, personnes: {}, barre: true };
  }
}
function ecrirePrefs(p: Prefs) {
  try {
    localStorage.setItem(CLE_PREFS, JSON.stringify(p));
  } catch {
    /* navigation privée : préférences non gardées */
  }
}

/** Barre d'outils style Google Calendar : menu, Aujourd'hui, ‹ ›, titre, vues. */
function makeToolbar(onToggleBarre: () => void) {
  return function Toolbar({ label, onNavigate, onView, view }: ToolbarProps<CalEvent>) {
    return (
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={onToggleBarre} aria-label="Afficher ou masquer la barre latérale" title="Barre latérale">
          <PanelLeft className="h-4 w-4" />
        </Button>
        <Button size="sm" variant="outline" onClick={() => onNavigate("TODAY")} title="Aujourd'hui (T)">
          Aujourd&apos;hui
        </Button>
        <div className="flex items-center">
          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => onNavigate("PREV")} aria-label="Précédent" title="Précédent (K)">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => onNavigate("NEXT")} aria-label="Suivant" title="Suivant (J)">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <span className="text-sm font-semibold capitalize sm:text-base">{label}</span>
        <div className="ml-auto flex rounded-lg bg-muted p-0.5">
          {VIEW_LABELS.map((v) => (
            <button
              key={v.view}
              type="button"
              onClick={() => onView(v.view)}
              title={`${v.label} (${v.touche})`}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium transition-all duration-150 sm:text-sm",
                view === v.view ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
    );
  };
}

/** En-tête de colonne (semaine) : jour abrégé + gros numéro, aujourd'hui en couleur. */
function WeekHeader({ date }: { date: Date }) {
  const today = isToday(date);
  return (
    <div className="flex flex-col items-center gap-0.5 py-1.5">
      <span className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
        {format(date, "EEE", { locale: fr })}
      </span>
      <span
        className={cn(
          "flex h-8 w-8 items-center justify-center rounded-full text-base font-semibold transition-colors",
          today ? "bg-primary text-primary-foreground" : "text-foreground",
        )}
      >
        {format(date, "d")}
      </span>
    </div>
  );
}

/** Mini-calendrier de la barre latérale. */
function MiniMois({ date, onChoisir }: { date: Date; onChoisir: (d: Date) => void }) {
  const [mois, setMois] = useState(() => startOfMonth(date));
  useEffect(() => setMois(startOfMonth(date)), [date]);
  const jours = eachDayOfInterval({ start: startOfWeek(startOfMonth(mois), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(mois), { weekStartsOn: 1 }) });
  return (
    <div className="select-none">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-sm font-medium capitalize">{format(mois, "MMMM yyyy", { locale: fr })}</span>
        <div className="flex">
          <button type="button" className="rounded p-1 hover:bg-muted" onClick={() => setMois(addMonths(mois, -1))} aria-label="Mois précédent"><ChevronLeft className="h-3.5 w-3.5" /></button>
          <button type="button" className="rounded p-1 hover:bg-muted" onClick={() => setMois(addMonths(mois, 1))} aria-label="Mois suivant"><ChevronRight className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-2xs text-muted-foreground">
        {["L", "M", "M", "J", "V", "S", "D"].map((j, i) => <span key={i} className="py-0.5">{j}</span>)}
      </div>
      <div className="grid grid-cols-7 text-center text-xs">
        {jours.map((j) => (
          <button
            key={j.toISOString()}
            type="button"
            onClick={() => onChoisir(j)}
            className={cn(
              "mx-auto flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-muted",
              !isSameMonth(j, mois) && "text-muted-foreground/50",
              isSameDay(j, date) && !isToday(j) && "bg-primary/15 font-semibold text-primary",
              isToday(j) && "bg-primary font-semibold text-primary-foreground hover:bg-primary",
            )}
          >
            {format(j, "d")}
          </button>
        ))}
      </div>
    </div>
  );
}

function Case({ couleur, coche, onChange, children }: { couleur: string; coche: boolean; onChange: () => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted/60">
      <span
        className="flex h-4 w-4 flex-none items-center justify-center rounded-[4px] border-2 text-2xs font-bold text-white"
        style={{ borderColor: couleur, background: coche ? couleur : "transparent" }}
      >
        {coche ? "✓" : ""}
      </span>
      <input type="checkbox" className="sr-only" checked={coche} onChange={onChange} />
      <span className="min-w-0 truncate">{children}</span>
    </label>
  );
}

const DnDCalendar = withDragAndDrop<CalEvent>(Calendar);

const DUREES = [15, 30, 60, 90, 120, 180];

interface Props {
  events: EvenementCalendrier[];
  leads?: LeadOption[];
  canManage?: boolean;
  equipe?: MembreEquipe[];
  bureauConfigure?: boolean;
  /** Plan 27 : utilisateur connecté et droit d'assigner un événement d'agenda à d'autres. */
  moi?: string;
  peutAssignerAutres?: boolean;
  /** Plages de travail (Réglages → Disponibilités) : heures en dehors grisées (vues Jour / Semaine). */
  horaires?: Horaire[];
}

export interface Horaire {
  jourSemaine: number;
  heureDebut: string;
  heureFin: string;
  typeRdv: string;
  userId: string | null;
}

const enMinutes = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Plan 27 : indisponibilités et congés en hachuré. */
const HACHURES = new Set(["INDISPONIBLE", "CONGE", "PERSONNEL"]);
/** Événement d'agenda : visible si au moins un participant est coché (sans participant = « toute l'équipe »). */
function participantsDe(ev: EvenementCalendrier): (string | null)[] {
  return ev.agenda ? (ev.agenda.participantIds.length ? ev.agenda.participantIds : [null]) : [ev.personneId];
}

function heure(d: Date) {
  return format(d, "HH:mm");
}

export function CalendarView({ events, leads = [], canManage = false, equipe = [], bureauConfigure = true, moi = "", peutAssignerAutres = false, horaires = [] }: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [currentView, setCurrentView] = useState<View>(Views.WEEK);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [prefs, setPrefs] = useState<Prefs>({ canaux: {}, personnes: {}, barre: true });
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    const tel = window.matchMedia("(max-width: 639px)").matches;
    setMobile(tel);
    // Téléphone : 7 colonnes de 45 px sont illisibles → vue Jour au départ, barre fermée.
    if (tel) setCurrentView(Views.DAY);
    const p = lirePrefs();
    setPrefs(tel ? { ...p, barre: false } : p);
  }, []);

  const majPrefs = useCallback((f: (p: Prefs) => Prefs) => {
    setPrefs((p) => {
      const n = f(p);
      ecrirePrefs(n);
      return n;
    });
  }, []);

  const membres = useMemo(() => new Map(equipe.map((m) => [m.id, m])), [equipe]);
  const canalVisible = (c: CanalCalendrier) => prefs.canaux[c] !== false;
  const personneVisible = (id: string | null) => prefs.personnes[id ?? SANS_PERSONNE] !== false;

  // Copie locale pour un drag & drop instantané (le serveur confirme ensuite).
  const [calEvents, setCalEvents] = useState<CalEvent[]>([]);
  useEffect(() => {
    setCalEvents(
      events.map((e) => ({
        id: e.id,
        title: e.title,
        // Tâche de chantier = JOURS enregistrés à minuit UTC : jamais relus dans l'heure locale (sinon la veille).
        // Fin exclusive (minuit du lendemain du dernier jour), comme l'attend le calendrier pour une journée entière.
        start: e.kind === "task" ? jourLocal(e.start) : new Date(e.start),
        end: e.kind === "task" ? jourLocal(e.end, 1) : new Date(e.end),
        allDay: e.allDay ?? false,
        ev: e,
        couleur: e.color || COULEUR_CANAL[e.canal],
        kind: e.kind,
        rawId: e.rawId,
      })),
    );
  }, [events]);

  const [visibles, trajetsVisibles] = useMemo(() => {
    const v = calEvents.filter((e) => canalVisible(e.ev.canal) && participantsDe(e.ev).some((p) => personneVisible(p)));
    // Les déplacements passent EN ARRIÈRE-PLAN (vues Jour / Semaine) : ils ne prennent pas de colonne aux RDV.
    return [v.filter((e) => e.ev.canal !== "trajet"), v.filter((e) => e.ev.canal === "trajet")];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calEvents, prefs]);

  // Fenêtre de détails (clic sur un événement, comme Google Agenda)
  const [detail, setDetail] = useState<{ e: CalEvent; x: number; y: number } | null>(null);

  // Création rapide (clic sur un créneau, comme Google Calendar)
  const [slot, setSlot] = useState<{ start: Date; end: Date } | null>(null);
  const [leadId, setLeadId] = useState("");
  // L2A-14 : type du RDV (visite par défaut, comme avant : question Q1 non tranchée) et recherche de lead côté serveur
  // (avant : seulement les 100 leads modifiés le plus récemment).
  const [typeRdv, setTypeRdv] = useState<"visite" | "appel">("visite");
  const [recherche, setRecherche] = useState("");
  const [trouves, setTrouves] = useState<LeadOption[] | null>(null);
  const [choisi, setChoisi] = useState<LeadOption | null>(null);
  const [duree, setDuree] = useState(60);
  const [adresse, setAdresse] = useState("");
  const [saving, setSaving] = useState(false);
  // Plan 27 : création / modification d'un événement d'agenda d'équipe.
  const [creationAgenda, setCreationAgenda] = useState<{ debut: Date; fin: Date; type?: string } | null>(null);
  const [editionAgenda, setEditionAgenda] = useState<EvenementAEditer | null>(null);

  const ouvrirCreation = useCallback(
    (start: Date, end: Date) => {
      // Sans droit sur les RDV : directement un événement d'agenda (tout lead se cherche, L2A-14).
      if (!canManage) {
        setCreationAgenda({ debut: start, fin: end });
        return;
      }
      const minutes = Math.max(30, Math.round((end.getTime() - start.getTime()) / 60000));
      setDuree(DUREES.includes(minutes) ? minutes : 60);
      setTypeRdv("visite");
      setSlot({ start, end });
    },
    [canManage],
  );

  // Recherche de lead (L2A-14) : 2 caractères au moins, après une courte pause de frappe.
  useEffect(() => {
    const q = recherche.trim();
    if (q.length < 2) {
      setTrouves(null);
      return;
    }
    let annule = false;
    const t = setTimeout(async () => {
      const r = await chercherLeadsRdv(q);
      if (!annule) setTrouves(r.ok ? r.leads ?? [] : []);
    }, 250);
    return () => {
      annule = true;
      clearTimeout(t);
    };
  }, [recherche]);

  const handleSelectSlot = useCallback(
    ({ start, end }: { start: Date; end: Date }) => {
      if (currentView === Views.MONTH) {
        setCurrentDate(start);
        setCurrentView(Views.DAY);
        return;
      }
      ouvrirCreation(start, end);
    },
    [currentView, ouvrirCreation],
  );

  const handleDrillDown = useCallback((date: Date) => {
    setCurrentDate(date);
    setCurrentView(Views.DAY);
  }, []);

  // Raccourcis clavier façon Google : T, J/K (ou flèches), D/W/M/A, C, Échap.
  const navRef = useRef({ currentView, currentDate });
  navRef.current = { currentView, currentDate };
  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      const t = ev.target as HTMLElement | null;
      // Les cases à cocher (barre latérale) gardent le focus après un clic : elles ne bloquent pas les raccourcis.
      const saisie = t && (t.isContentEditable || ["TEXTAREA", "SELECT"].includes(t.tagName) || (t.tagName === "INPUT" && !["checkbox", "radio", "button"].includes((t as HTMLInputElement).type)));
      if (ev.metaKey || ev.ctrlKey || ev.altKey || saisie) return;
      if (document.querySelector("[role='dialog']")) return;
      const { currentView: v, currentDate: d } = navRef.current;
      const pas = v === Views.MONTH ? "mois" : v === Views.DAY ? 1 : 7;
      const k = ev.key.toLowerCase();
      if (k === "escape") return setDetail(null);
      if (k === "t") setCurrentDate(new Date());
      else if (k === "j" || k === "n") setCurrentDate(pas === "mois" ? addMonths(d, 1) : addDays(d, pas));
      else if (k === "k" || k === "p") setCurrentDate(pas === "mois" ? addMonths(d, -1) : addDays(d, -pas));
      else if (k === "d") setCurrentView(Views.DAY);
      else if (k === "w") setCurrentView(Views.WEEK);
      else if (k === "m") setCurrentView(Views.MONTH);
      else if (k === "a") setCurrentView(Views.AGENDA);
      else if (k === "c") {
        const s = new Date();
        s.setMinutes(0, 0, 0);
        s.setHours(s.getHours() + 1);
        ouvrirCreation(s, new Date(s.getTime() + 3600_000));
      } else return;
      ev.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ouvrirCreation]);

  const applyMove = useCallback(
    ({ event, start, end, isAllDay }: EventInteractionArgs<CalEvent>) => {
      if (!event.kind || !event.rawId) return;
      const s = typeof start === "string" ? new Date(start) : start;
      let e = typeof end === "string" ? new Date(end) : end;
      // L2A-19 : événement d'agenda « journée entière » déposé dans la grille horaire → événement à heures (1 h s'il
      // garde la durée d'une journée) ; déposé dans la rangée « toute la journée » → journée entière.
      // (Sans indication du calendrier : une heure autre que minuit = déposé dans la grille horaire.)
      const journee = event.kind !== "agendaEvent" ? null
        : typeof isAllDay === "boolean" ? isAllDay
        : event.allDay && (s.getHours() !== 0 || s.getMinutes() !== 0) ? false
        : null;
      if (journee === false && event.allDay && e.getTime() - s.getTime() >= 86_400_000) e = new Date(s.getTime() + 3_600_000);
      // Optimiste : on bouge tout de suite (et on retire son ancien bloc de trajet), le serveur confirme derrière.
      setCalEvents((prev) =>
        prev
          .filter((ev) => ev.ev.parentId !== event.id)
          .map((ev) => (ev.id === event.id ? { ...ev, start: s, end: e, ...(journee !== null ? { allDay: journee } : {}) } : ev)),
      );
      startTransition(async () => {
        // Tâche de chantier : on renvoie des JOURS (minuit UTC), dernier jour inclus.
        const res = event.kind === "agendaEvent"
          ? await deplacerEvenementAgenda(event.rawId!, s.toISOString(), e.toISOString(), journee)
          : event.kind === "task"
          ? await moveCalendarEvent("task", event.rawId!, `${jourDe(s)}T00:00:00.000Z`, `${dernierJourDe(e, s)}T00:00:00.000Z`)
          : await moveCalendarEvent(event.kind!, event.rawId!, s.toISOString(), e.toISOString());
        if (res.ok) {
          toast.success("message" in res && res.message ? res.message : "Événement déplacé — temps de route recalculé");
          router.refresh();
        } else {
          toast.error(res.error ?? "Erreur au déplacement");
          router.refresh(); // revenir à l'état serveur
        }
      });
    },
    [router],
  );

  async function createRdv() {
    if (!slot || !leadId) return;
    setSaving(true);
    const res = await quickCreateRdv(leadId, slot.start.toISOString(), duree, adresse || null, typeRdv);
    setSaving(false);
    if (res.ok) {
      const avertissements = res.avertissements ?? [];
      if (avertissements.length) toast.warning(`RDV créé. ⚠️ ${avertissements.join(" ")}`);
      else toast.success("RDV créé — rappels programmés");
      setSlot(null);
      setLeadId("");
      setChoisi(null);
      setRecherche("");
      setAdresse("");
      router.refresh();
    } else {
      toast.error(res.error ?? "Erreur");
    }
  }

  const draggable = useCallback(
    (e: CalEvent) => (e.ev.agenda ? e.ev.agenda.modifiable : canManage) && !!e.kind && !!e.rawId && e.ev.canal !== "trajet",
    [canManage],
  );

  const fmtSlot = useMemo(
    () => (slot ? `${format(slot.start, "EEEE d MMMM", { locale: fr })} à ${format(slot.start, "HH:mm")}` : ""),
    [slot],
  );

  const maintenant = Date.now();

  const EvenementContenu = useCallback(
    ({ event }: EventProps<CalEvent>) => {
      const e = event.ev;
      if (e.canal === "trajet") {
        return (
          <div className="leading-tight">
            <div className="ev-ligne">
              <Car className="ev-ico" aria-hidden />
              <span className="ev-titre">{e.title}{e.manqueMin ? ` · il manque ${e.manqueMin} min` : ""}</span>
            </div>
            <div className="ev-sous">{e.sousTitre}</div>
          </div>
        );
      }
      const ms = (e.agenda ? e.agenda.participantIds : e.personneId ? [e.personneId] : []).map((id) => membres.get(id)).filter((x): x is MembreEquipe => !!x);
      return (
        <div className="leading-tight">
          <div className="ev-ligne">
            {!!e.manqueMin && <AlertTriangle className="ev-ico" aria-label="Trop serré" />}
            {e.agenda?.recFreq && <Repeat className="ev-ico" aria-label="Se répète" />}
            <span className="ev-titre">{e.title}</span>
            {ms.map((m) => <span key={m.id} className="ev-ini" title={m.nom}>{initiales(m.nom)}</span>)}
            {e.agenda && e.agenda.participantIds.length === 0 && <span className="ev-ini" title="Toute l'équipe">É</span>}
          </div>
          {e.sousTitre && <div className="ev-sous">{e.sousTitre}</div>}
        </div>
      );
    },
    [membres],
  );

  // Plan 27 : heures hors horaire grisées. Une seule personne cochée = SON horaire (s'il existe) ; sinon celui de l'entreprise.
  const plagesGrise = useMemo(() => {
    const cochees = equipe.filter((m) => prefs.personnes[m.id] !== false);
    const qui = cochees.length === 1 ? cochees[0].id : null;
    const visites = horaires.filter((h) => h.typeRdv !== "appel");
    return reglesDePersonne(visites, qui).map((h) => ({ jour: h.jourSemaine, de: enMinutes(h.heureDebut), a: enMinutes(h.heureFin) }));
  }, [equipe, horaires, prefs.personnes]);
  const slotPropGetter = useCallback(
    (date: Date) => {
      if (!plagesGrise.length) return {};
      const jour = getDay(date);
      const min = date.getHours() * 60 + date.getMinutes();
      const dedans = plagesGrise.some((p) => p.jour === jour && min >= p.de && min < p.a);
      return dedans ? {} : { className: "rbc-hors-horaire", style: { backgroundColor: "hsl(var(--muted) / .55)" } };
    },
    [plagesGrise],
  );

  const Toolbar = useMemo(() => makeToolbar(() => majPrefs((p) => ({ ...p, barre: !p.barre }))), [majPrefs]);
  const components = useMemo(
    () => ({ toolbar: Toolbar, event: EvenementContenu, week: { header: WeekHeader }, day: { header: WeekHeader } }),
    [Toolbar, EvenementContenu],
  );

  const personnesDansCalendrier = useMemo(() => {
    const ids = new Set(events.flatMap((e) => participantsDe(e).map((p) => p ?? SANS_PERSONNE)));
    return [
      ...equipe.filter((m) => ids.has(m.id)),
      ...equipe.filter((m) => !ids.has(m.id)),
    ];
  }, [events, equipe]);

  return (
    <div className="flex gap-3" style={{ height: "calc(100dvh - 220px)", minHeight: 600 }}>
      {/* ── Barre latérale ── */}
      {prefs.barre && (
        <aside className={cn("w-60 flex-none space-y-5 overflow-y-auto rounded-lg border bg-card p-3", mobile && "fixed inset-y-0 left-0 z-40 w-72 rounded-none shadow-xl")}>
          {mobile && (
            <div className="flex justify-end">
              <button type="button" className="rounded p-1 hover:bg-muted" onClick={() => majPrefs((p) => ({ ...p, barre: false }))} aria-label="Fermer"><X className="h-4 w-4" /></button>
            </div>
          )}
          {canManage && (
            <Button
              className="w-full justify-start gap-2 rounded-full shadow-sm"
              variant="outline"
              title="Créer (C)"
              onClick={() => {
                const s = new Date(currentDate);
                const n = new Date();
                s.setHours(isSameDay(s, n) ? n.getHours() + 1 : 9, 0, 0, 0);
                ouvrirCreation(s, new Date(s.getTime() + 3600_000));
              }}
            >
              <CalendarPlus className="h-4 w-4 text-primary" /> Créer un RDV
            </Button>
          )}
          <Button
            className="w-full justify-start gap-2 rounded-full"
            variant="outline"
            title="Bloquer une plage où je ne suis pas disponible"
            onClick={() => {
              const s = new Date(currentDate);
              s.setHours(9, 0, 0, 0);
              setCreationAgenda({ debut: s, fin: new Date(s.getTime() + 8 * 3600_000), type: "INDISPONIBLE" });
            }}
          >
            <CalendarOff className="h-4 w-4 text-primary" /> Me rendre indisponible
          </Button>
          <Button
            className="w-full justify-start gap-2 rounded-full"
            variant="ghost"
            onClick={() => {
              const s = new Date(currentDate);
              const n = new Date();
              s.setHours(isSameDay(s, n) ? n.getHours() + 1 : 9, 0, 0, 0);
              setCreationAgenda({ debut: s, fin: new Date(s.getTime() + 3600_000), type: "REUNION" });
            }}
          >
            <Users className="h-4 w-4 text-primary" /> Autre événement
          </Button>
          <MiniMois date={currentDate} onChoisir={(d) => { setCurrentDate(d); if (mobile) majPrefs((p) => ({ ...p, barre: false })); }} />

          <div>
            <p className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Mes agendas</p>
            {CANAUX.map((c) => (
              <Case key={c.id} couleur={c.couleur} coche={canalVisible(c.id)} onChange={() => majPrefs((p) => ({ ...p, canaux: { ...p.canaux, [c.id]: !canalVisible(c.id) } }))}>
                {c.label}
              </Case>
            ))}
          </div>

          {equipe.length > 0 && (
            <div>
              <p className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Équipe</p>
              {personnesDansCalendrier.map((m) => (
                <Case key={m.id} couleur={m.couleur} coche={personneVisible(m.id)} onChange={() => majPrefs((p) => ({ ...p, personnes: { ...p.personnes, [m.id]: !personneVisible(m.id) } }))}>
                  <span className="mr-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-2xs font-bold text-white align-middle" style={{ background: m.couleur }}>{initiales(m.nom)}</span>
                  {m.nom}
                </Case>
              ))}
              <Case couleur="#94a3b8" coche={personneVisible(null)} onChange={() => majPrefs((p) => ({ ...p, personnes: { ...p.personnes, [SANS_PERSONNE]: !personneVisible(null) } }))}>
                Personne assignée / toute l&apos;équipe
              </Case>
            </div>
          )}

          {!bureauConfigure && canManage && (
            <Link href="/reglages/disponibilites" className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
              <Settings className="mt-0.5 h-3.5 w-3.5 flex-none" />
              <span>Entre l&apos;adresse du bureau (Réglages → Disponibilités) pour calculer le trajet de la 1re visite de la journée.</span>
            </Link>
          )}
          <p className="px-1 text-2xs leading-snug text-muted-foreground">
            Raccourcis : T aujourd&apos;hui · J/K suivant/précédent · D W M A vues · C créer
          </p>
        </aside>
      )}

      {/* ── Calendrier ── */}
      <div className="gcal-wrapper min-w-0 flex-1 overflow-hidden rounded-lg border bg-card">
        <style>{STYLES_CALENDRIER}</style>

        <DnDCalendar
          localizer={localizer}
          culture="fr"
          events={visibles}
          backgroundEvents={trajetsVisibles}
          startAccessor={(e) => e.start as Date}
          endAccessor={(e) => e.end as Date}
          view={currentView}
          onView={setCurrentView}
          date={currentDate}
          onNavigate={setCurrentDate}
          views={[Views.MONTH, Views.WEEK, Views.DAY, Views.AGENDA]}
          defaultView={Views.WEEK}
          messages={messages}
          popup
          selectable
          onSelectSlot={handleSelectSlot}
          onDrillDown={handleDrillDown}
          onSelectEvent={(e, se) => {
            const n = se?.nativeEvent as MouseEvent | undefined;
            const r = (se?.currentTarget as HTMLElement | undefined)?.getBoundingClientRect?.();
            setDetail({ e, x: n?.clientX ?? r?.right ?? window.innerWidth / 2, y: n?.clientY ?? r?.top ?? 120 });
          }}
          onEventDrop={applyMove}
          onEventResize={applyMove}
          draggableAccessor={draggable}
          resizableAccessor={(e) => draggable(e) && !e.allDay}
          resizable
          step={30}
          timeslots={2}
          min={new Date(2020, 0, 1, 6, 0, 0)}
          max={new Date(2020, 0, 1, 22, 0, 0)}
          scrollToTime={new Date(2020, 0, 1, 7, 30, 0)}
          components={components}
          formats={{
            timeGutterFormat: (d) => format(d, "HH:mm"),
            eventTimeRangeFormat: ({ start, end }) => `${format(start, "HH:mm")} – ${format(end, "HH:mm")}`,
            dayRangeHeaderFormat: ({ start, end }) =>
              `${format(start, "d MMM", { locale: fr })} – ${format(end, "d MMM yyyy", { locale: fr })}`,
          }}
          slotPropGetter={slotPropGetter}
          dayPropGetter={(date) => ({
            className: getDay(date) === 0 || getDay(date) === 6 ? "rbc-weekend-day" : undefined,
          })}
          eventPropGetter={(e) => {
            const ev = e.ev;
            const passe = (e.end as Date).getTime() < maintenant;
            const manque = !!ev.manqueMin;
            if (ev.canal === "trajet") {
              const m = ev.personneId ? membres.get(ev.personneId) : undefined;
              return {
                className: cn("ev-trajet", manque && "ev-manque", passe && "ev-passe"),
                style: { backgroundColor: m ? `${m.couleur}22` : "hsl(var(--muted) / .6)" },
              };
            }
            if (ev.agenda && (ev.agenda.occupe || HACHURES.has(ev.agenda.type))) {
              return {
                className: cn(passe && "ev-passe"),
                style: {
                  backgroundColor: e.couleur,
                  backgroundImage: "repeating-linear-gradient(135deg, rgba(255,255,255,.18) 0 6px, transparent 6px 12px)",
                  borderLeft: "3px solid rgba(0,0,0,.3)",
                  color: "#fff",
                },
              };
            }
            return {
              className: cn(manque && "ev-manque", passe && "ev-passe"),
              style: { backgroundColor: e.couleur, borderLeft: "3px solid rgba(0,0,0,.25)", color: "#fff" },
            };
          }}
          dayLayoutAlgorithm="overlap"
        />
      </div>

      {detail && (
        <FicheEvenement
          detail={detail}
          membres={equipe}
          canManage={canManage}
          onClose={() => setDetail(null)}
          onOuvrir={(href) => router.push(href)}
          parent={detail.e.ev.parentId ? calEvents.find((c) => c.id === detail.e.ev.parentId)?.ev : undefined}
          onModifierAgenda={(x) => { setDetail(null); setEditionAgenda(x); }}
        />
      )}

      <EvenementAgendaDialog
        ouvert={creationAgenda !== null || editionAgenda !== null}
        onFermer={() => { setCreationAgenda(null); setEditionAgenda(null); }}
        creation={creationAgenda}
        edition={editionAgenda}
        equipe={equipe}
        moi={moi}
        peutAssignerAutres={peutAssignerAutres}
      />

      {/* Création rapide de RDV (clic sur un créneau) */}
      <Dialog open={slot !== null} onOpenChange={(o) => !o && setSlot(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarPlus className="h-4 w-4 text-primary" /> Nouveau rendez-vous
            </DialogTitle>
            <DialogDescription className="capitalize">{fmtSlot}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-md border border-dashed px-3 py-2 text-left text-sm text-muted-foreground hover:border-primary/50 hover:text-foreground"
              onClick={() => { const s = slot; setSlot(null); if (s) setCreationAgenda({ debut: s.start, fin: s.end }); }}
            >
              <CalendarOff className="h-4 w-4 flex-none text-primary" /> Pas un RDV client ? Créer un événement (indisponible, congé, réunion…)
            </button>
            <div className="space-y-1">
              <Label>Type</Label>
              <div className="flex gap-2">
                {(["visite", "appel"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setTypeRdv(t);
                      if (t === "appel") setDuree(15);
                      else if (duree < 30) setDuree(30);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors",
                      typeRdv === t ? "border-primary bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:border-primary/40",
                    )}
                  >
                    {t === "appel" ? <Phone className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5" />}
                    {t === "appel" ? "Appel" : "Visite"}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="recherche-lead-rdv">Lead</Label>
              <input
                id="recherche-lead-rdv"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                placeholder="Chercher : nom, téléphone, adresse, courriel…"
                autoComplete="off"
              />
              {choisi && (
                <p className="text-xs">
                  Choisi : <strong>{choisi.title}</strong>
                </p>
              )}
              <ul className="max-h-48 divide-y overflow-y-auto rounded-md border text-sm">
                {(trouves ?? leads).map((l) => (
                  <li key={l.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setLeadId(l.id);
                        setChoisi(l);
                      }}
                      className={cn("block w-full px-3 py-1.5 text-left hover:bg-muted/60", leadId === l.id && "bg-primary/10 font-medium text-primary")}
                    >
                      <span className="block truncate">{l.title}</span>
                      {l.detail && <span className="block truncate text-xs text-muted-foreground">{l.detail}</span>}
                    </button>
                  </li>
                ))}
                {(trouves ?? leads).length === 0 && (
                  <li className="px-3 py-2 text-xs text-muted-foreground">{trouves ? "Aucun lead trouvé." : "Tape un nom ou un téléphone pour chercher un lead."}</li>
                )}
              </ul>
              {!trouves && leads.length > 0 && <p className="text-xs text-muted-foreground">Leads récents ; tape pour chercher dans tous les leads.</p>}
            </div>
            <div className="space-y-1">
              <Label>Durée</Label>
              <div className="flex flex-wrap gap-2">
                {DUREES.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDuree(d)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-sm transition-colors",
                      duree === d ? "border-primary bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:border-primary/40",
                    )}
                  >
                    {d < 60 ? `${d} min` : `${Math.floor(d / 60)} h${d % 60 ? "30" : ""}`}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <Label>Adresse (optionnel)</Label>
              <input
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={adresse}
                onChange={(e) => setAdresse(e.target.value)}
                placeholder={typeRdv === "appel" ? "Facultatif pour un appel" : "Lieu de la visite (sinon l'adresse du lead)"}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setSlot(null)}>Annuler</Button>
              <Button onClick={createRdv} disabled={saving || !leadId}>
                {saving ? "Création…" : "Créer le RDV"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Va à la personne assignée au lead. Rappels texto/courriel automatiques 24 h et 2 h avant ; le temps de route s&apos;affiche avant le RDV.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Fenêtre de détails à côté de l'événement cliqué (portail dans <body> : parents animés). */
function FicheEvenement({
  detail,
  membres,
  canManage,
  onClose,
  onOuvrir,
  parent,
  onModifierAgenda,
}: {
  detail: { e: CalEvent; x: number; y: number };
  membres: MembreEquipe[];
  canManage: boolean;
  onClose: () => void;
  onOuvrir: (href: string) => void;
  parent?: EvenementCalendrier;
  onModifierAgenda: (e: EvenementAEditer) => void;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 });
  const [assigne, setAssigne] = useState(detail.e.ev.assigneDirect || detail.e.kind === "leadRdv" ? detail.e.ev.personneId ?? "" : "");
  const [enCours, setEnCours] = useState(false);
  const ev = detail.e.ev;
  const debut = detail.e.start as Date;
  const fin = detail.e.end as Date;
  const personne = ev.personneId ? membres.find((m) => m.id === ev.personneId) : undefined;
  const peutAssigner = canManage && (ev.kind === "appointment" || ev.kind === "leadRdv");

  useEffect(() => {
    setAssigne(detail.e.ev.assigneDirect || detail.e.kind === "leadRdv" ? detail.e.ev.personneId ?? "" : "");
  }, [detail]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const marge = 12;
    let left = detail.x + 14;
    if (left + w > window.innerWidth - marge) left = Math.max(marge, detail.x - w - 14);
    let top = Math.min(detail.y - 20, window.innerHeight - h - marge);
    top = Math.max(marge, top);
    setPos({ left, top });
  }, [detail]);

  useEffect(() => {
    function dehors(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function echap(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    const t = setTimeout(() => document.addEventListener("mousedown", dehors), 0);
    document.addEventListener("keydown", echap);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", dehors);
      document.removeEventListener("keydown", echap);
    };
  }, [onClose]);

  async function supprimerAgenda(portee: "occurrence" | "serie") {
    if (!ev.rawId) return;
    const id = ev.rawId;
    if (!(await confirmer(portee === "serie" && ev.agenda?.recFreq ? "Supprimer TOUTE la série ?" : portee === "occurrence" ? "Supprimer cette fois-ci seulement ?" : "Supprimer cet événement ?"))) return;
    setEnCours(true);
    const r = await supprimerEvenementAgenda(id, portee, "");
    setEnCours(false);
    if (r.ok) {
      toast.success("Supprimé");
      router.refresh();
      onClose();
    } else toast.error(r.error ?? "Erreur");
  }

  async function changer(id: string) {
    setAssigne(id);
    setEnCours(true);
    const r = await changerAssigneRdv(ev.kind!, ev.rawId!, id || null);
    setEnCours(false);
    if (r.ok) {
      toast.success(ev.kind === "leadRdv" ? "Lead réassigné" : "Personne changée — trajets recalculés");
      router.refresh();
      onClose();
    } else toast.error(r.error ?? "Erreur");
  }

  const couleur = ev.canal === "trajet" ? (personne?.couleur ?? COULEUR_CANAL.trajet) : detail.e.couleur;
  const quand = ev.allDay
    ? `${format(debut, "EEEE d MMMM", { locale: fr })}${isSameDay(debut, addDays(fin, -1)) || isSameDay(debut, fin) ? "" : ` → ${format(addDays(fin, -1), "EEEE d MMMM", { locale: fr })}`}`
    : `${format(debut, "EEEE d MMMM", { locale: fr })} · ${heure(debut)} – ${heure(fin)}`;

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={ev.title}
      className="fixed z-50 w-[340px] max-w-[calc(100vw-24px)] rounded-xl border bg-popover p-4 text-popover-foreground shadow-2xl"
      style={{ left: pos.left, top: pos.top }}
    >
      <div className="mb-2 flex items-start gap-3">
        <span className="mt-1.5 h-3 w-3 flex-none rounded-[4px]" style={{ background: couleur }} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-base font-semibold leading-snug">
            {ev.canal === "trajet" && <Car className="h-4 w-4 flex-none" aria-hidden />}
            {ev.canal === "trajet" ? `Déplacement · ${ev.title}` : ev.title}
          </p>
          <p className="text-sm capitalize text-muted-foreground">{quand}</p>
          <p className="text-xs text-muted-foreground">{ev.typeLibelle}</p>
        </div>
        <button type="button" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Fermer"><X className="h-4 w-4" /></button>
      </div>

      <div className="space-y-2 text-sm">
        {ev.canal === "trajet" && (
          <p className="flex items-start gap-2"><Car className="mt-0.5 h-4 w-4 flex-none text-muted-foreground" />
            <span>{ev.sousTitre}{parent ? ` → ${parent.title}` : ""}. Route + marge, avec le trafic prévu quand Google répond.</span>
          </p>
        )}
        {ev.adresse && (
          <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 flex-none text-muted-foreground" />
            <a href={lienCarte(ev.adresse)} target="_blank" rel="noreferrer" className="text-primary hover:underline">{ev.adresse}</a>
          </p>
        )}
        {ev.telephone && (
          <p className="flex items-center gap-2"><Phone className="h-4 w-4 flex-none text-muted-foreground" />
            <a href={`tel:${ev.telephone.replace(/[^\d+]/g, "")}`} className="text-primary hover:underline">{telephoneAffiche(ev.telephone)}</a>
          </p>
        )}
        {ev.canal !== "trajet" && ev.trajetMin !== undefined && (
          <p className="flex items-center gap-2"><Car className="h-4 w-4 flex-none text-muted-foreground" />{ev.trajetMin} min de route à prévoir avant</p>
        )}
        {!!ev.manqueMin && (
          <p className="flex items-start gap-2 rounded-md bg-destructive/10 p-2 text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
            Il manque {ev.manqueMin} min pour arriver à temps depuis l&apos;occupation précédente.
          </p>
        )}

        {ev.agenda && (
          <div className="space-y-1.5">
            {ev.agenda.recFreq && (
              <p className="flex items-center gap-2"><Repeat className="h-4 w-4 flex-none text-muted-foreground" />
                {FREQUENCES_AGENDA.find((f) => f.id === ev.agenda!.recFreq)?.label}
                {ev.agenda.recFreq === "SEMAINE" && ev.agenda.recJours.length > 0 && ` (${ev.agenda.recJours.map((j) => ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"][j]).join(", ")})`}
                {ev.agenda.recFin ? ` jusqu'au ${ev.agenda.recFin}` : ""}
              </p>
            )}
            {ev.agenda.notes && <p className="whitespace-pre-wrap rounded-md bg-muted/50 p-2 text-sm">{ev.agenda.notes}</p>}
            {!ev.agenda.occupe && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5 flex-none" />
                {VISIBILITES_AGENDA.find((v) => v.id === ev.agenda!.visibilite)?.label}
                {ev.agenda.bloqueDispos ? " · bloque les créneaux" : " · ne bloque pas les créneaux"}
              </p>
            )}
            {ev.agenda.createurNom && <p className="text-xs text-muted-foreground">Créé par {ev.agenda.createurNom}</p>}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {ev.agenda.participantIds.length === 0 ? (
                <span className="text-sm">Toute l&apos;équipe</span>
              ) : (
                ev.agenda.participantIds.map((id) => {
                  const m = membres.find((x) => x.id === id);
                  return (
                    <span key={id} className="inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2 text-xs">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full text-2xs font-bold text-white" style={{ background: m?.couleur ?? "#94a3b8" }}>{m ? initiales(m.nom) : "?"}</span>
                      {m?.nom ?? "Ancien membre"}
                    </span>
                  );
                })
              )}
            </div>
          </div>
        )}
        {ev.canal !== "trajet" && !ev.agenda && (
          <div className="flex items-center gap-2 pt-1">
            <span className="inline-flex h-6 w-6 flex-none items-center justify-center rounded-full text-2xs font-bold text-white" style={{ background: personne?.couleur ?? "#94a3b8" }}>
              {personne ? initiales(personne.nom) : "?"}
            </span>
            {peutAssigner ? (
              <select
                className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
                value={assigne}
                disabled={enCours}
                onChange={(e) => changer(e.target.value)}
                aria-label="Qui y va"
              >
                {ev.kind === "appointment" && <option value="">{ev.assigneDirect ? "Personne assignée au lead" : `Personne assignée au lead${personne ? ` (${personne.nom})` : ""}`}</option>}
                {ev.kind === "leadRdv" && <option value="">Personne</option>}
                {membres.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
              </select>
            ) : (
              <span className="text-sm">{personne ? `${personne.nom} y va` : "Personne assignée"}</span>
            )}
          </div>
        )}
      </div>

      {/* Plan 18 (T3.5) : l'estimateur confirme un RDV passé (« fait » / « client absent ») → présence aux RDV. */}
      {ev.kind === "appointment" && ev.rawId && debut.getTime() <= Date.now() + 15 * 60_000 && (
        <div className="mt-3 border-t pt-3">
          <SuiviRdv appointmentId={ev.rawId} onFait={onClose} />
        </div>
      )}

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {ev.agenda?.modifiable && ev.rawId && (
          <>
            {ev.agenda.recFreq && (
              <Button size="sm" variant="ghost" className="gap-1.5 text-destructive hover:text-destructive" disabled={enCours} onClick={() => supprimerAgenda("occurrence")}>
                <Trash2 className="h-3.5 w-3.5" /> Cette fois
              </Button>
            )}
            <Button size="sm" variant="ghost" className="gap-1.5 text-destructive hover:text-destructive" disabled={enCours} onClick={() => supprimerAgenda("serie")}>
              <Trash2 className="h-3.5 w-3.5" /> {ev.agenda.recFreq ? "Toute la série" : "Supprimer"}
            </Button>
            <Button size="sm" variant="outline" className="gap-1.5"
              onClick={() => onModifierAgenda({ rawId: ev.rawId!, titre: ev.title, debut, fin, adresse: ev.adresse ?? null, agenda: ev.agenda! })}
            >
              <Pencil className="h-3.5 w-3.5" /> Modifier
            </Button>
          </>
        )}
        {ev.adresse && ev.canal !== "trajet" && (
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(ev.adresse)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-muted"
          >
            <Navigation className="h-3.5 w-3.5" /> Itinéraire
          </a>
        )}
        {(ev.href || parent?.href) && (
          <Button size="sm" onClick={() => onOuvrir(ev.href || parent!.href)} className="gap-1.5">
            <ExternalLink className="h-3.5 w-3.5" /> Ouvrir la fiche
          </Button>
        )}
      </div>
    </div>,
    document.body,
  );
}
