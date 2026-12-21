"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDownWideNarrow, ChevronsDownUp, ChevronsUpDown, Clock, Layers } from "lucide-react";
import { toast } from "sonner";
import type { LeadStage } from "@prisma/client";
import { leadStageLabel, leadStageOrder, leadStageColor } from "@/lib/labels";
import { formatCAD, cn } from "@/lib/utils";
import { moveLeadStage } from "./actions";
import { ChoixPerdu } from "./choix-perdu";
import { ChoixRdv, type RdvChoisi } from "./choix-rdv";
import { libelleAppels, type ResumeAppels } from "@/lib/leads/appels-format";
import type { InfoPerte } from "@/lib/leads/perdu";
import { PointNouveau } from "@/components/pastilles";
import { ChoixRappel, ETAPES_AVEC_DATE } from "./choix-rappel";
import { marquerOuverture } from "@/components/ligne-cliquable";
import { IconeType, PastilleType, styleType } from "@/components/leads/pastille-type";
import { NON_CLASSE, PileFermee, PileOuverte } from "@/components/leads/pile-type";
import type { EtatEtape } from "@/lib/tableau-bord/regles";
import { styleCarte } from "@/lib/leads/style-carte";
import type { ProchainPas } from "@/lib/leads/prochain-pas";
import { LigneProchainPas } from "@/components/leads/prochain-pas";
import { BoutonAppeler } from "@/components/leads/bouton-appeler";
import type { LeadAppel } from "@/components/leads/resultat-appel";
import { confirmer } from "@/components/ui/confirmation";
import { avantDepot, deplacerCarte, marquerRdvAVenir, remettreCarte } from "./leads-board-etat";

/** Étapes qui créent client, projet et achat Meta : confirmées avant le déplacement (L2A-05). */
const ETAPES_A_CONFIRMER: LeadStage[] = ["GAGNE", "EN_COURS", "FINI"];

export interface BoardLead {
  id: string;
  title: string;
  stage: LeadStage;
  clientName: string | null;
  contactName: string | null;
  valeurEstimee: number | null;
  assigneeId: string | null;
  assigneeName: string | null;
  /** « En attente de » (fiche lead) : réponse du client ou d'un fournisseur. */
  attenteDe?: "CLIENT" | "FOURNISSEUR" | null;
  attenteNote?: string | null;
  attenteDepuis?: string | null;
  /** Demande en une ligne : « Salle de bain · Moins de 15 000 $ · D'ici 3 mois » (lib/leads/details.ts). */
  demande?: string | null;
  /** Arrivé depuis la dernière visite de l'onglet Leads (point rose). */
  nouveau?: boolean;
  /** Type de travaux (plan 18, T1.6) : couleur et pictogramme de la carte. null = non classé. */
  categorie?: TypeTableau | null;
  /** RDV à venir (date sur la fiche ou rendez-vous confirmé) : sinon « RDV booké » demande la date. */
  rdvAVenir?: boolean;
  /** Adresse proposée pour le RDV et courriel au dossier (fenêtre « RDV booké »). */
  adresse?: string | null;
  aCourriel?: boolean;
  /** Appels sans réponse notés (bouton de la fiche) : « 📞 3 appels · dernier hier 14 h 05 » sur la carte. */
  appels?: ResumeAppels | null;
  /** Temps dans la colonne (2026-12-03, lib/tableau-bord/regles.ts) : pastille grise / orange / rouge et tri par urgence. */
  etape?: (EtatEtape & { estime: boolean }) | null;
  /** Le client a répondu au configurateur 3D ou approuvé la planche de matériaux. */
  choixRecus?: boolean;
  /** Prochain pas (2026-12-05, lib/leads/prochain-pas.ts) : message auto, tâche, RDV ou « Aucun suivi prévu ». null = projet signé ou perdu. */
  prochainPas?: ProchainPas | null;
  /** L4-02 : bouton « Appeler » de la carte (même fenêtre « Résultat de l'appel » que la fiche). null = pas de bouton. */
  appel?: LeadAppel | null;
}

/** Type de travaux montré sur le tableau (et ses boutons de filtre). */
export interface TypeTableau {
  id: string;
  libelle: string;
  couleur: string;
  icone: string | null;
}

/** Couleurs des pastilles de personnes (une par membre de l'équipe, stable d'une visite à l'autre). */
const TEINTES = [
  "bg-info text-white",
  "bg-success text-white",
  "bg-violet-600 text-white",
  "bg-warning text-white",
  "bg-rose-600 text-white",
  "bg-teal-600 text-white",
];
function teinte(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TEINTES[h % TEINTES.length];
}
export function initiales(nom: string): string {
  const mots = nom.trim().split(/\s+/).filter(Boolean);
  return ((mots[0]?.[0] ?? "") + (mots.length > 1 ? mots[mots.length - 1][0] : "")).toUpperCase() || "?";
}

function Pastille({ id, nom }: { id: string | null; nom: string | null }) {
  if (!id || !nom)
    return (
      <span title="Personne n'est assigné" className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/60 text-2xs font-semibold text-muted-foreground">
        ?
      </span>
    );
  return (
    <span title={`Assigné à ${nom}`} className={cn("inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-2xs font-semibold", teinte(id))}>
      {initiales(nom)}
    </span>
  );
}

function Attente({ de, note, depuis }: { de: "CLIENT" | "FOURNISSEUR"; note?: string | null; depuis?: string | null }) {
  const j = depuis ? Math.max(0, Math.floor((Date.now() - new Date(depuis).getTime()) / 86_400_000)) : null;
  return (
    <p
      title={note ?? undefined}
      className={cn(
        "mt-1.5 inline-flex max-w-full items-center gap-1 truncate rounded px-1.5 py-0.5 text-2xs font-medium",
        de === "CLIENT" ? "bg-info-doux text-info" : "bg-warning-doux text-warning",
      )}
    >
      ⏳ {de === "CLIENT" ? "Client" : "Fournisseur"}
      {j != null && <span className="opacity-70">· {j === 0 ? "auj." : `${j} j`}</span>}
    </p>
  );
}

type Filtre = "tous" | "aucun" | string;

/** Minuscules sans accents : « Hélène » trouve « helene ». */
const sansAccents = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Mémoire locale (par appareil) des piles : regroupement on/off et piles ouvertes (plan 19). */
const CLE_GROUPER = "leads.piles.grouper";
const CLE_OUVERTES = "leads.piles.ouvertes";
/** Tri des cartes de chaque colonne : plus urgentes d'abord (défaut, choix de l'admin 2026-12-03) ou ordre habituel. */
const CLE_URGENCE = "leads.tri.urgence";
const parUrgence = (a: BoardLead, b: BoardLead) => (b.etape?.urgence ?? -1) - (a.etape?.urgence ?? -1);
/** Colonnes dont les piles sont toujours fermées à l'arrivée sur la page (choix de l'admin). */
const TOUJOURS_FERMEES: LeadStage[] = ["PERDU", "FINI"];
const clePile = (stage: LeadStage, typeId: string | null | undefined) => `${stage}:${typeId ?? "aucun"}`;
function lire(cle: string): string | null {
  try {
    return window.localStorage.getItem(cle);
  } catch {
    return null;
  }
}
function ecrire(cle: string, valeur: string) {
  try {
    window.localStorage.setItem(cle, valeur);
  } catch {
    /* navigation privée : la mémoire reste le temps de la visite */
  }
}

export function LeadsBoard({
  leads: initial,
  types = [],
  actions,
  seuils,
}: {
  leads: BoardLead[];
  types?: TypeTableau[];
  actions?: ReactNode;
  /** Délais réglables par colonne (réglage `tableau-bord:seuils`, lireSeuils) : « En retard de 3 j » sur la carte (L4-05). */
  seuils?: Partial<Record<LeadStage, number>>;
}) {
  const [leads, setLeads] = useState(initial);
  const [overStage, setOverStage] = useState<LeadStage | null>(null);
  const [filtre, setFiltre] = useState<Filtre>("tous");
  /** Recherche (bilan « prochain niveau ») : nom, client, contact, demande ou adresse, sans accents ni majuscules. */
  const [recherche, setRecherche] = useState("");
  /** Filtre par type de travaux (plan 18, T1.6) : « tous », « aucun » (non classés) ou l'id d'un type. */
  const [filtreType, setFiltreType] = useState<Filtre>("tous");
  /** Filtre « prochain pas » : leads sans suivi prévu, ou à faire aujourd'hui (en retard compris). */
  const [filtrePas, setFiltrePas] = useState<"tous" | "aucun" | "aFaire">("tous");
  /** Dépôt en attente de la date de rappel (Pas sûr / Plus tard). */
  const [attente, setAttente] = useState<{ id: string; stage: LeadStage } | null>(null);
  /** Dépôt dans « Perdu » en attente de la raison + explication. */
  const [perduId, setPerduId] = useState<string | null>(null);
  /** Dépôt dans « RDV booké » en attente de la date du rendez-vous (2026-11-25). */
  const [rdvId, setRdvId] = useState<string | null>(null);
  /** Carte tenue en l'air (rendue dans un portail, suit le pointeur). */
  const [tenue, setTenue] = useState<{ id: string; w: number; dx: number; dy: number; x: number; y: number } | null>(null);
  /** Carte qui vient d'être déposée : petit rebond d'atterrissage. */
  const [atterrit, setAtterrit] = useState<string | null>(null);
  /** Piles par type de travaux (plan 19) : regroupement actif, piles ouvertes (« ETAPE:typeId »), pile qui vient de recevoir une carte. */
  const [grouper, setGrouper] = useState(true);
  const [ouvertes, setOuvertes] = useState<Set<string>>(() => new Set());
  const [pulse, setPulse] = useState<string | null>(null);
  const [urgence, setUrgence] = useState(true);
  /** Cartes dont le déplacement est en cours d'enregistrement (L2A-04). */
  const [enregistrement, setEnregistrement] = useState<Set<string>>(() => new Set());
  /** Nombre de dépôts en vol : tant qu'il y en a, les données du serveur n'écrasent pas le tableau. */
  const enVol = useRef(0);
  const router = useRouter();

  // L2A-04 : tableau resynchronisé avec le serveur (nouveaux leads, prochains pas, rafraîchissement après un dépôt),
  // sauf pendant un dépôt en vol (la page n'écrase pas une carte qu'on vient de poser).
  useEffect(() => {
    if (enVol.current === 0) setLeads(initial);
  }, [initial]);

  useEffect(() => {
    if (lire(CLE_GROUPER) === "0") setGrouper(false);
    if (lire(CLE_URGENCE) === "0") setUrgence(false);
    try {
      const l = JSON.parse(lire(CLE_OUVERTES) ?? "[]") as unknown;
      if (Array.isArray(l)) setOuvertes(new Set(l.filter((k): k is string => typeof k === "string" && !TOUJOURS_FERMEES.some((e) => k.startsWith(`${e}:`)))));
    } catch {
      /* mémoire illisible : tout fermé */
    }
  }, []);

  function changerOuvertes(f: (s: Set<string>) => void) {
    setOuvertes((prev) => {
      const s = new Set(prev);
      f(s);
      ecrire(CLE_OUVERTES, JSON.stringify([...s]));
      return s;
    });
  }
  function basculerUrgence() {
    setUrgence((u) => {
      ecrire(CLE_URGENCE, u ? "0" : "1");
      return !u;
    });
  }
  function basculerGrouper() {
    setGrouper((g) => {
      ecrire(CLE_GROUPER, g ? "0" : "1");
      return !g;
    });
  }

  const leadsRef = useRef(leads);
  leadsRef.current = leads;
  const prise = useRef<Prise | null>(null);
  const flotteRef = useRef<HTMLDivElement>(null);
  const vientDeGlisser = useRef(false);
  const overRef = useRef<LeadStage | null>(null);

  // Personnes présentes sur le tableau (pour les boutons du filtre).
  const personnes = [...new Map(leads.filter((l) => l.assigneeId && l.assigneeName).map((l) => [l.assigneeId!, l.assigneeName!])).entries()].sort((a, b) => a[1].localeCompare(b[1], "fr"));
  const sansPersonne = leads.filter((l) => !l.assigneeId).length;
  const parPersonne = leads.filter((l) => (filtre === "tous" ? true : filtre === "aucun" ? !l.assigneeId : l.assigneeId === filtre));
  const termes = sansAccents(recherche).split(/\s+/).filter(Boolean);
  const visibles = parPersonne
    .filter((l) => (filtreType === "tous" ? true : filtreType === "aucun" ? !l.categorie : l.categorie?.id === filtreType))
    .filter((l) => (filtrePas === "tous" ? true : filtrePas === "aucun" ? l.prochainPas?.niveau === "aucun" : AFAIRE.includes(l.prochainPas?.niveau ?? "")))
    .filter((l) => {
      if (!termes.length) return true;
      const texte = sansAccents([l.title, l.clientName, l.contactName, l.demande, l.adresse].filter(Boolean).join(" "));
      return termes.every((t) => texte.includes(t));
    });
  // Types montrés en filtre : ceux de l'organisation (actifs), plus ceux encore portés par un lead (type désactivé).
  const typesFiltre = [...new Map([...types, ...leads.flatMap((l) => (l.categorie ? [l.categorie] : []))].map((t) => [t.id, t])).values()];
  const nonClasses = parPersonne.filter((l) => !l.categorie).length;

  async function deplacer(id: string, stage: LeadStage, rappelLe?: string, perdu?: InfoPerte, rdv?: RdvChoisi) {
    // L2A-04 : état d'avant gardé pour CETTE carte seulement (un refus ne fait pas revenir les autres).
    const avant = avantDepot(leadsRef.current, id);
    setLeads((prev) => deplacerCarte(prev, id, stage));
    atterrir(id);
    // Déposée dans une pile fermée : la pile pulse (son nombre monte) pour montrer où la carte est allée.
    const cle = clePile(stage, leadsRef.current.find((l) => l.id === id)?.categorie?.id);
    setPulse(cle);
    window.setTimeout(() => setPulse((p) => (p === cle ? null : p)), 700);
    enVol.current += 1;
    setEnregistrement((s) => new Set(s).add(id));
    let res: Awaited<ReturnType<typeof moveLeadStage>>;
    try {
      res = await moveLeadStage(id, stage, { rappelLe, perdu, rdv });
    } catch {
      res = { ok: false, error: "Déplacement échoué (connexion ?)" };
    } finally {
      enVol.current -= 1;
      setEnregistrement((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
    if (!res.ok) {
      toast.error(res.error ?? "Déplacement échoué");
      setLeads((prev) => remettreCarte(prev, id, avant));
      return;
    }
    if (stage === "RDV_BOOKE") setLeads((prev) => marquerRdvAVenir(prev, id));
    if (rdv) toast.success("RDV mis à l'horaire");
    else if (stage === "A_RELANCER") toast.success("Suivis automatiques arrêtés — tâche « Rappeler » créée pour aujourd'hui");
    else if (ETAPES_AVEC_DATE.includes(stage)) toast.success("Suivis automatiques arrêtés — rappel ajouté aux tâches");
    router.refresh();
  }

  function atterrir(id: string) {
    setAtterrit(id);
    window.setTimeout(() => setAtterrit((a) => (a === id ? null : a)), 600);
  }

  function deposer(id: string, stage: LeadStage | null) {
    const lead = leadsRef.current.find((l) => l.id === id);
    if (!lead || !stage || lead.stage === stage) {
      atterrir(id); // relâchée hors d'une colonne ou dans la même : elle retombe à sa place
      return;
    }
    if (ETAPES_AVEC_DATE.includes(stage)) {
      setAttente({ id, stage });
      return;
    }
    if (stage === "PERDU") {
      setPerduId(id);
      return;
    }
    if (stage === "RDV_BOOKE" && !lead.rdvAVenir) {
      setRdvId(id);
      return;
    }
    if (ETAPES_A_CONFIRMER.includes(stage)) {
      // L2A-05 : un dépôt de travers ne crée plus client, projet et achat Meta. « Non » : la carte retombe à sa place.
      atterrir(id);
      void confirmer({
        titre: `Passer « ${lead.title} » à « ${leadStageLabel[stage]} » ?`,
        message: "Crée le client et le projet (s'ils n'existent pas), et signale la vente à Meta.",
        action: `Oui, ${leadStageLabel[stage]}`,
      }).then((ok) => {
        if (ok) void deplacer(id, stage);
      });
      return;
    }
    void deplacer(id, stage);
  }

  // ── Prendre une carte « comme un Mii » : elle pend sous le pointeur et se balance ──
  // Souris : on la prend dès qu'on la tire de quelques pixels. Doigt : appui long (350 ms), sinon c'est un défilement.
  function boucle() {
    const p = prise.current;
    const el = flotteRef.current;
    if (!p || !p.actif) return;
    if (el) {
      const vx = p.x - p.px;
      p.px = p.x;
      // Pendule : le mouvement horizontal pousse la carte (elle traîne derrière), un ressort la ramène, l'air l'amortit.
      p.vit += vx * 0.55 - p.angle * 0.09 - p.vit * 0.16;
      p.angle = Math.max(-38, Math.min(38, p.angle + p.vit));
      el.style.transform = `translate(${p.x - p.dx}px, ${p.y - p.dy}px) rotate(${p.angle.toFixed(2)}deg)`;
    }
    p.raf = requestAnimationFrame(boucle);
  }

  function colonneSous(x: number, y: number): LeadStage | null {
    const el = document.elementFromPoint(x, y)?.closest("[data-etape]") as HTMLElement | null;
    return (el?.dataset.etape as LeadStage | undefined) ?? null;
  }

  function demarrer() {
    const p = prise.current;
    if (!p || p.actif) return;
    p.actif = true;
    vientDeGlisser.current = true;
    document.body.style.userSelect = "none";
    if (p.type !== "mouse") navigator.vibrate?.(12);
    window.addEventListener("touchmove", bloquerDefilement, { passive: false });
    setTenue({ id: p.id, w: p.w, dx: p.dx, dy: p.dy, x: p.x, y: p.y });
    p.raf = requestAnimationFrame(boucle);
  }

  function bloquerDefilement(e: TouchEvent) {
    if (prise.current?.actif) e.preventDefault();
  }

  function surDeplacement(e: PointerEvent) {
    const p = prise.current;
    if (!p || e.pointerId !== p.pointerId) return;
    p.x = e.clientX;
    p.y = e.clientY;
    const dist = Math.hypot(p.x - p.x0, p.y - p.y0);
    if (!p.actif) {
      if (p.type === "mouse" && dist > 6) demarrer();
      else if (p.type !== "mouse" && dist > 10) terminer(); // le doigt défile la page : ce n'est pas une prise
      return;
    }
    const sous = colonneSous(p.x, p.y);
    if (sous !== overRef.current) {
      overRef.current = sous;
      setOverStage(sous);
    }
  }

  function surRelache(e: PointerEvent) {
    const p = prise.current;
    if (!p || e.pointerId !== p.pointerId) return;
    const etait = p.actif;
    const cible = etait ? colonneSous(e.clientX, e.clientY) : null;
    terminer();
    if (etait) deposer(p.id, cible);
  }

  function terminer() {
    const p = prise.current;
    if (p?.timer) window.clearTimeout(p.timer);
    if (p?.raf) cancelAnimationFrame(p.raf);
    prise.current = null;
    window.removeEventListener("pointermove", surDeplacement);
    window.removeEventListener("pointerup", surRelache);
    window.removeEventListener("pointercancel", surRelache);
    window.removeEventListener("touchmove", bloquerDefilement);
    document.body.style.userSelect = "";
    overRef.current = null;
    setOverStage(null);
    setTenue(null);
    // Le clic qui suit le relâchement ne doit pas ouvrir la fiche.
    window.setTimeout(() => (vientDeGlisser.current = false), 0);
  }

  useEffect(() => () => terminer(), []); // eslint-disable-line react-hooks/exhaustive-deps

  function surAppui(e: React.PointerEvent<HTMLDivElement>, id: string) {
    if (e.button !== 0 || prise.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    prise.current = {
      id, w: r.width, dx: e.clientX - r.left, dy: e.clientY - r.top,
      x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, px: e.clientX,
      angle: 0, vit: 0, actif: false, pointerId: e.pointerId, type: e.pointerType,
    };
    if (e.pointerType !== "mouse") prise.current.timer = window.setTimeout(demarrer, 350);
    window.addEventListener("pointermove", surDeplacement);
    window.addEventListener("pointerup", surRelache);
    window.addEventListener("pointercancel", surRelache);
  }

  const bouton = (actif: boolean) =>
    cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors", actif ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted");

  const leadTenu = tenue ? leads.find((l) => l.id === tenue.id) : null;

  // Piles : seulement sans filtre de type (un seul type affiché = cartes à plat), dans l'ordre des types de l'entreprise.
  const enPiles = grouper && filtreType === "tous" && filtrePas === "tous" && typesFiltre.length > 0 && termes.length === 0;
  const nbSansSuivi = parPersonne.filter((l) => l.prochainPas?.niveau === "aucun").length;
  const nbAFaire = parPersonne.filter((l) => AFAIRE.includes(l.prochainPas?.niveau ?? "")).length;
  const ordreTypes = new Map(typesFiltre.map((t, i) => [t.id, i]));

  /** Une carte du tableau (seule, ou dépliée dans une pile ouverte : `i` décale son entrée). */
  const carte = (lead: BoardLead, i?: number) => {
    // L4-05 : carte entière teintée quand le délai de sa colonne est dépassé (libellé + icône, jamais la couleur seule).
    const style = styleCarte(lead.stage, lead.etape, seuils);
    const occupe = enregistrement.has(lead.id);
    return (
    <div
      key={lead.id}
      onPointerDown={(e) => surAppui(e, lead.id)}
      onContextMenu={(e) => prise.current && e.preventDefault()}
      style={{
        WebkitTouchCallout: "none",
        ...(lead.categorie ? { borderLeft: `4px solid ${lead.categorie.couleur}` } : {}),
        ...(i != null ? { animationDelay: `${Math.min(i, 8) * 35}ms` } : {}),
      }}
      className={cn(
        "carte-lead cursor-grab rounded-md border-t-4 bg-card shadow-sm",
        style.classe,
        leadStageColor[lead.stage],
        tenue?.id === lead.id && "carte-vide",
        atterrit === lead.id ? "carte-atterrit" : i != null && "carte-deplie",
        occupe && "opacity-70",
      )}
      aria-busy={occupe || undefined}
      title={occupe ? "Enregistrement…" : undefined}
    >
      <Link
        href={`/leads/${lead.id}`}
        draggable={false}
        className="block rounded-[inherit] p-3"
        onClick={(e) => {
          if (vientDeGlisser.current) {
            e.preventDefault();
            return;
          }
          if (!e.ctrlKey && !e.metaKey) marquerOuverture(e.currentTarget.parentElement ?? e.currentTarget);
        }}
      >
        <ContenuCarte lead={lead} retard={style.libelle} />
      </Link>
      {/* L4-02 : « Appeler » compose le numéro (tel:) ; au retour sur l'onglet (téléphone) ou tout de suite (ordinateur),
          la fenêtre « Résultat de l'appel » de la fiche s'ouvre. L'appui ici ne démarre pas de prise (glisser). */}
      {lead.appel && (
        <div className="px-3 pb-2" onPointerDown={(e) => e.stopPropagation()}>
          <BoutonAppeler lead={lead.appel} ecoute variant="outline" className="h-9 w-full gap-1.5 px-2 text-sm [&_svg]:h-4 [&_svg]:w-4" />
        </div>
      )}
      {/* L4-05 : au téléphone, « Changer d'étape » par un menu au lieu du glisser (appui long). Même chemin que le dépôt
          (deposer : date du RDV, raison de perte, confirmation avant Gagné…). L'appui ici ne démarre pas de prise. */}
      <div className="px-3 pb-3 sm:hidden" onPointerDown={(e) => e.stopPropagation()}>
        <label className="sr-only" htmlFor={`etape-${lead.id}`}>
          Changer d'étape
        </label>
        <select
          id={`etape-${lead.id}`}
          value={lead.stage}
          disabled={occupe}
          onChange={(e) => deposer(lead.id, e.target.value as LeadStage)}
          className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
        >
          {leadStageOrder.map((s) => (
            <option key={s} value={s} disabled={s === lead.stage}>
              {s === lead.stage ? `Changer d'étape (${leadStageLabel[s]})` : `→ ${leadStageLabel[s]}`}
            </option>
          ))}
        </select>
      </div>
    </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <input
          type="search"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Rechercher un lead (nom, demande, adresse…)"
          aria-label="Rechercher un lead"
          className="h-9 w-full max-w-sm rounded-md border border-input bg-background px-3 text-sm"
        />
        {termes.length > 0 && <span className="text-xs text-muted-foreground">{visibles.length} lead{visibles.length > 1 ? "s" : ""}</span>}
        {nbSansSuivi > 0 && (
          <button
            type="button"
            aria-pressed={filtrePas === "aucun"}
            onClick={() => setFiltrePas((f) => (f === "aucun" ? "tous" : "aucun"))}
            title="Leads actifs sans message automatique, tâche ni rendez-vous prévu : rien ne va se passer"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
              filtrePas === "aucun" ? "border-destructive bg-destructive text-destructive-foreground" : "border-destructive/40 bg-destructive-doux text-destructive hover:border-destructive",
            )}
          >
            <AlertTriangle aria-hidden className="h-3.5 w-3.5" />
            {nbSansSuivi} sans suivi
          </button>
        )}
        {nbAFaire > 0 && (
          <button
            type="button"
            aria-pressed={filtrePas === "aFaire"}
            onClick={() => setFiltrePas((f) => (f === "aFaire" ? "tous" : "aFaire"))}
            title="Tâches d'aujourd'hui et en retard"
            className={bouton(filtrePas === "aFaire")}
          >
            {nbAFaire} à faire aujourd'hui
          </button>
        )}
        <button
          type="button"
          aria-pressed={urgence}
          onClick={basculerUrgence}
          title="Trier les cartes de chaque colonne : en retard d'abord, puis celles qui attendent depuis le plus longtemps"
          className={cn(bouton(urgence), "ml-auto")}
        >
          <ArrowDownWideNarrow aria-hidden className="h-3.5 w-3.5" />
          Plus urgents d'abord {urgence ? "✓" : ""}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={bouton(filtre === "tous")} onClick={() => setFiltre("tous")}>
          Tous <span className="opacity-70">{leads.length}</span>
        </button>
        {personnes.map(([id, nom]) => (
          <button key={id} type="button" className={bouton(filtre === id)} onClick={() => setFiltre(id)}>
            <Pastille id={id} nom={nom} />
            {nom.split(/\s+/)[0]} <span className="opacity-70">{leads.filter((l) => l.assigneeId === id).length}</span>
          </button>
        ))}
        {sansPersonne > 0 && (
          <button type="button" className={bouton(filtre === "aucun")} onClick={() => setFiltre("aucun")}>
            <Pastille id={null} nom={null} />
            Non assignés <span className="opacity-70">{sansPersonne}</span>
          </button>
        )}
        {actions && <div className="ml-auto">{actions}</div>}
      </div>

      {typesFiltre.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par type de travaux">
          <button type="button" className={bouton(filtreType === "tous")} onClick={() => setFiltreType("tous")}>
            Tous les types
          </button>
          {typesFiltre.map((t) => {
            const n = parPersonne.filter((l) => l.categorie?.id === t.id).length;
            const actif = filtreType === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={actif}
                onClick={() => setFiltreType(actif ? "tous" : t.id)}
                style={styleType(t.couleur)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  actif
                    ? "border-[color:var(--type-c)] bg-[color:var(--type-c)] text-white"
                    : "bg-card [border-color:color-mix(in_srgb,var(--type-c)_45%,transparent)] hover:bg-muted",
                )}
              >
                <IconeType icone={t.icone} className={cn("h-3.5 w-3.5", !actif && "[color:var(--type-c)] dark:[color:color-mix(in_srgb,var(--type-c)_55%,white)]")} />
                {t.libelle} <span className="opacity-70">{n}</span>
              </button>
            );
          })}
          {nonClasses > 0 && (
            <button type="button" className={bouton(filtreType === "aucun")} onClick={() => setFiltreType("aucun")}>
              Non classés <span className="opacity-70">{nonClasses}</span>
            </button>
          )}
          <button
            type="button"
            aria-pressed={grouper}
            onClick={basculerGrouper}
            title="Regrouper les leads de chaque colonne en piles par type de travaux"
            className={cn(bouton(grouper && filtreType === "tous"), "ml-auto", filtreType !== "tous" && "opacity-60")}
          >
            <Layers aria-hidden className="h-3.5 w-3.5" />
            Grouper par type {grouper ? "✓" : ""}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-6">
        {leadStageOrder.map((stage) => {
          const items = visibles.filter((l) => l.stage === stage);
          if (urgence) items.sort(parUrgence);
          const enRetard = items.filter((l) => l.etape?.niveau === "retard").length;
          const total = items.reduce((acc, l) => acc + (l.valeurEstimee ?? 0), 0);
          const groupes = enPiles ? grouperParType(items, ordreTypes) : [];
          const piles = groupes.filter((g) => g.leads.length > 1);
          const toutOuvert = piles.length > 0 && piles.every((g) => ouvertes.has(clePile(stage, g.type.id)));
          return (
            <div
              key={stage}
              data-etape={stage}
              className={cn("colonne-leads flex flex-col rounded-lg border bg-muted/30 p-2", overStage === stage && "colonne-survolee ring-2 ring-primary")}
            >
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-sm font-semibold">{leadStageLabel[stage]}</span>
                <span className="flex items-center gap-1.5">
                  {enRetard > 0 && (
                    <span title="Fiches restées trop longtemps dans cette colonne" className="whitespace-nowrap rounded-full bg-destructive-doux px-1.5 py-0.5 text-2xs font-semibold text-destructive">
                      {enRetard} en retard
                    </span>
                  )}
                  {piles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => changerOuvertes((s) => piles.forEach((g) => (toutOuvert ? s.delete(clePile(stage, g.type.id)) : s.add(clePile(stage, g.type.id)))))}
                      title={toutOuvert ? "Refermer toutes les piles de la colonne" : "Ouvrir toutes les piles de la colonne"}
                      className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {toutOuvert ? <ChevronsDownUp aria-hidden className="h-3.5 w-3.5" /> : <ChevronsUpDown aria-hidden className="h-3.5 w-3.5" />}
                      <span className="sr-only">{toutOuvert ? "Tout fermer" : "Tout ouvrir"}</span>
                    </button>
                  )}
                  <span className="text-xs text-muted-foreground">{items.length}</span>
                </span>
              </div>
              {total > 0 && <p className="mb-2 px-1 text-xs text-muted-foreground">{formatCAD(total)}</p>}
              <div className="flex flex-1 flex-col gap-2">
                {enPiles
                  ? groupes.map((g) => {
                      const cle = clePile(stage, g.type.id);
                      if (g.leads.length === 1) return carte(g.leads[0]);
                      if (!ouvertes.has(cle))
                        return <PileFermee key={cle} type={g.type} leads={g.leads} pulse={pulse === cle} onOuvrir={() => changerOuvertes((s) => s.add(cle))} />;
                      return (
                        <PileOuverte key={cle} type={g.type} n={g.leads.length} onFermer={() => changerOuvertes((s) => s.delete(cle))}>
                          {g.leads.map((l, i) => carte(l, i))}
                        </PileOuverte>
                      );
                    })
                  : items.map((lead) => carte(lead))}
                {items.length === 0 && <p className="px-1 py-4 text-center text-xs text-muted-foreground">Déposer ici</p>}
              </div>
            </div>
          );
        })}
      </div>

      {tenue && leadTenu &&
        createPortal(
          <div
            ref={flotteRef}
            aria-hidden
            className="pointer-events-none fixed left-0 top-0 z-[60]"
            style={{ width: tenue.w, transformOrigin: `${tenue.dx}px ${tenue.dy}px`, transform: `translate(${tenue.x - tenue.dx}px, ${tenue.y - tenue.dy}px)` }}
          >
            <div
              className={cn("carte-tenue rounded-md border-t-4 bg-card p-3", leadStageColor[leadTenu.stage])}
              style={leadTenu.categorie ? { borderLeft: `4px solid ${leadTenu.categorie.couleur}` } : undefined}
            >
              <ContenuCarte lead={leadTenu} />
            </div>
          </div>,
          document.body,
        )}

      <ChoixRappel
        stage={attente?.stage ?? null}
        nom={attente ? leads.find((l) => l.id === attente.id)?.title : undefined}
        onAnnuler={() => {
          if (attente) atterrir(attente.id);
          setAttente(null);
        }}
        onConfirmer={(d) => {
          const a = attente;
          setAttente(null);
          if (a) void deplacer(a.id, a.stage, d);
        }}
      />
      <ChoixRdv
        ouvert={rdvId !== null}
        nom={rdvId ? leads.find((l) => l.id === rdvId)?.title : undefined}
        hasEmail={rdvId ? !!leads.find((l) => l.id === rdvId)?.aCourriel : false}
        defaultEndroit={(rdvId ? leads.find((l) => l.id === rdvId)?.adresse : null) ?? ""}
        onAnnuler={() => {
          if (rdvId) atterrir(rdvId);
          setRdvId(null);
        }}
        onConfirmer={(r) => {
          const id = rdvId;
          setRdvId(null);
          if (id) void deplacer(id, "RDV_BOOKE", undefined, undefined, r);
        }}
      />
      <ChoixPerdu
        ouvert={perduId !== null}
        nom={perduId ? leads.find((l) => l.id === perduId)?.title : undefined}
        onAnnuler={() => {
          if (perduId) atterrir(perduId);
          setPerduId(null);
        }}
        onConfirmer={(p) => {
          const id = perduId;
          setPerduId(null);
          if (id) void deplacer(id, "PERDU", undefined, p);
        }}
      />
    </div>
  );
}

type Prise = {
  id: string; w: number; dx: number; dy: number;
  x: number; y: number; x0: number; y0: number; px: number;
  angle: number; vit: number; actif: boolean; pointerId: number; type: string;
  timer?: number; raf?: number;
};

function ContenuCarte({ lead, retard }: { lead: BoardLead; retard?: string | null }) {
  return (
    <>
      {retard && (
        <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-destructive">
          <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" />
          {retard}
        </p>
      )}
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium hover:underline">
          {lead.nouveau && <PointNouveau />}
          {lead.title}
        </p>
        <Pastille id={lead.assigneeId} nom={lead.assigneeName} />
      </div>
      {(lead.clientName || lead.contactName) && (lead.clientName ?? lead.contactName)!.trim().toLowerCase() !== lead.title.trim().toLowerCase() && <p className="mt-0.5 text-xs text-muted-foreground">{lead.clientName ?? lead.contactName}</p>}
      {lead.categorie && <PastilleType categorie={lead.categorie} className="mt-1.5" />}
      {lead.demande && <p className="mt-1 line-clamp-2 break-words text-xs text-foreground/80">{lead.demande}</p>}
      {lead.appels && (
        <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-foreground/80">📞 {libelleAppels(lead.appels)}</p>
      )}
      {lead.attenteDe && <Attente de={lead.attenteDe} note={lead.attenteNote} depuis={lead.attenteDepuis} />}
      {(lead.etape?.niveau || (lead.choixRecus && AVEC_CHOIX.includes(lead.stage))) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {lead.etape?.niveau && <TempsEtape etape={lead.etape} />}
          {lead.choixRecus && AVEC_CHOIX.includes(lead.stage) && (
            <span title="Le client a répondu (configurateur 3D ou planche de matériaux)" className="rounded-full bg-success-doux px-2 py-0.5 text-2xs font-medium text-success">
              ✓ Choix reçus
            </span>
          )}
        </div>
      )}
      {lead.valeurEstimee != null && <p className="mt-2 text-xs font-medium">{formatCAD(lead.valeurEstimee)}</p>}
      {lead.prochainPas && <LigneProchainPas pas={lead.prochainPas} className="mt-2" />}
    </>
  );
}

/** Niveaux du filtre « à faire aujourd'hui ». */
const AFAIRE: string[] = ["aujourdhui", "retard"];

/** Colonnes où « Choix reçus » a un sens (avant l'envoi de la soumission). */
const AVEC_CHOIX: LeadStage[] = ["RDV_BOOKE", "SOUMISSION_A_FAIRE", "PROPOSITION_3D"];

const STYLE_NIVEAU = {
  ok: "bg-muted text-muted-foreground",
  bientot: "bg-warning-doux text-warning",
  retard: "bg-destructive-doux text-destructive",
} as const;

/** Pastille « 4 j » : temps passé dans la colonne ; « ≈ » quand la date vient d'avant l'historique (2 déc. 2026). */
function TempsEtape({ etape }: { etape: EtatEtape & { estime: boolean } }) {
  if (!etape.niveau) return null;
  const duree = etape.jours === 0 ? "aujourd'hui" : `${etape.estime ? "≈ " : ""}${etape.jours} j`;
  const titre = [`Dans cette colonne ${etape.jours === 0 ? "depuis aujourd'hui" : `depuis ${etape.estime ? "environ " : ""}${etape.jours} jour${etape.jours > 1 ? "s" : ""}`}`, etape.raison && `En retard : ${etape.raison}`]
    .filter(Boolean)
    .join(" · ");
  return (
    <span title={titre} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium tabular-nums", STYLE_NIVEAU[etape.niveau])}>
      <Clock aria-hidden className="h-3 w-3" />
      {duree}
      {etape.niveau === "retard" && etape.raison && !etape.raison.endsWith("dans l'étape") && <span className="font-normal">· {etape.raison}</span>}
    </span>
  );
}

/** Leads d'une colonne regroupés par type, dans l'ordre des types de l'entreprise ; « Non classés » à la fin. */
function grouperParType(items: BoardLead[], ordre: Map<string, number>): { type: TypeTableau; leads: BoardLead[] }[] {
  const m = new Map<string, { type: TypeTableau; leads: BoardLead[] }>();
  for (const l of items) {
    const t = l.categorie ?? NON_CLASSE;
    const g = m.get(t.id);
    if (g) g.leads.push(l);
    else m.set(t.id, { type: t, leads: [l] });
  }
  const rang = (id: string) => (id === NON_CLASSE.id ? Number.MAX_SAFE_INTEGER : (ordre.get(id) ?? Number.MAX_SAFE_INTEGER - 1));
  return [...m.values()].sort((a, b) => rang(a.type.id) - rang(b.type.id));
}
