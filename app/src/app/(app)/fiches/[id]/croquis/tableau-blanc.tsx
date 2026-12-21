"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft, ArrowRight, Camera, Check, ChevronDown, CloudOff, Crosshair, DoorOpen, FileImage, Hammer, HardHat, ImagePlus, Layers, ListChecks, Loader2, Move, PencilRuler, Plus,
  Plug, Radio, RotateCcw, Ruler, ScanLine, Scissors, ShieldCheck, Spline, Square, Trash2, Undo2, Wrench, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  CATALOGUE_ELEMENTS, elementPermis, LIBELLE_GENRE_MUR, LIBELLE_NATURE_MUR, LIBELLE_PLAFOND, LIBELLE_STATUT_MUR, libelleTypePiece, NON_MESUREE, TYPES_PIECE,
  type ElementSaisie, type FicheSaisie, type GenreMur, type Mesure, type MurSaisie, type NatureMur, type PlafondForme, type StatutMur, type TypePiece, calculerRampant,
} from "@/lib/fiches/types";
import { calculerPlan } from "@/lib/fiches/geometrie";
import { verifierEscalier } from "@/lib/fiches/escalier";
import {
  ajouterCoin, ajouterDecroche, ajouterRedan, coinsDepuisMurs, coinsDepuisTrait, deplacerCoin, deplacerCoinBrut, ecartFermeture, fermerContour,
  mesuresPiece, mursDepuisContour, orthogonaliser, placerEtiquettes, placerPlus, reassocierMurs, reprendreMurs, retirerCoin, RAYON_FERMETURE, type Pt,
} from "@/lib/fiches/croquis";
import {
  changerGenre, champsDuGenre, estArmoire, estAuPlafond, estBloc, estObstacle, estOuverture, estService, familleDe, GENRES_ARMOIRE, GENRES_FAMILLE, LIBELLE_FAMILLE, LIBELLE_GENRE, nomArmoire, nouvelElement,
  positionDepuisDroite, segmentSurMur, type ChampElement, type Famille, type Genre, type GenreArmoire,
} from "@/lib/fiches/croquis-elements";
import {
  coinsPlan, coordDepuisDistance, correspondance, dansContour, distanceAuMur, encombrement, estIlotLibre, mursAxes, mursDeReference, nouvelIlot, type MurAxe,
} from "@/lib/fiches/croquis-ilot";
import { afficherEcart, afficherMesure, type UniteSaisie } from "@/lib/fiches/mesure-libre";
import { calculerForme, capDuMur, correctionCourbes, estEnBiais, estFormeLibre } from "@/lib/fiches/forme";
import { TOLERANCE_ECART_MM } from "@/lib/fiches/moteur";
import { coinsLibres, couperCoin, mesuresLibres, nouvelleDiagonale, retirerBiais } from "@/lib/fiches/croquis-biais";
import { cibleSuivante, cibleVoisine, comparerRemesure, DELAI_APPAREIL_MS, lireRuban, valeurEtonnante, type FrappeFinie, type SourceMesurePrise, type UniteNue } from "@/lib/fiches/ruban";
import { envoyerJournal, garderReglagesRuban, lireReglagesRuban, PanneauRuban, signalRuban, useEcouteRuban, type RecuRuban } from "./ruban";
import { ajouterPhotoMur, creerCroquis, enregistrerCroquis } from "../../croquis-actions";
import { mettreEnAttente, photosEnAttente, reduirePhoto, renommerMur, retirerDeLaFile, type PhotoEnAttente } from "./file-photos";
import { confirmer } from "@/components/ui/confirmation";
// Lot J : Bluetooth direct.
import { PanneauDirect } from "../../reekon/panneau-direct";
import { entreeDirecte, type DirectJournal } from "@/lib/reekon/journal-direct";
import { decrireMesure } from "../../reekon/affichage";
import type { MesureReekon } from "@/lib/reekon/protocole";
import type { MesureRecue as MesureOutil } from "@/lib/reekon/connexion";
// Lot D : relevé guidé.
import { RafaleOuvertures } from "./guide/rafale-ouvertures";
import { ElevationMurs } from "./guide/elevation";
import { PanneauDemolition } from "./guide/demolition";
import { ListeControle } from "./guide/liste-controle";
import { PhotoCotee } from "./guide/photo-cotee";
import { cleCroquis, type CibleControle } from "@/lib/fiches/guide/listes-controle";
// Lot F : vérifications.
import { PanneauVerifications } from "./verifications/panneau";
import { OutilPassage } from "./verifications/passage";
import { rapportVerifications } from "@/lib/fiches/verifications/rapport";
// Lot E : méthodes de relevé avancées.
import { DeuxStations, type ResultatMethodeStations } from "./methodes/deux-stations";
import { Decalages, type ResultatMethodeDecalages } from "./methodes/decalages";
import { PlanImporte, garderCotesPlan, type ResultatMethodePlan } from "./methodes/plan-importe";
import { PastilleBoite, TiroirBoite, useBoiteReception } from "./methodes/boite-reception";
import { dessinDesMurs, remplacerMurs, versMursSaisie, type MurReleve } from "@/lib/fiches/methodes/commun";
import { appliquerArc, remplacerMurParSegments } from "@/lib/fiches/methodes/decalages";
import type { ActionPlacement, Defaire } from "@/lib/fiches/methodes/boite-reception";
// Lot I : voix, relevé à deux, hors ligne, confort de chantier.
import { BoutonVoix } from "./terrain/bouton-voix";
import { useDirect, type Direct } from "./terrain/use-direct";
import { Presence } from "./terrain/presence";
import { useHorsLigne } from "./terrain/use-hors-ligne";
import { EtatReseau } from "./terrain/etat-reseau";
import { useReglagesChantier } from "./terrain/use-reglages-chantier";
import { ReglagesChantierPanneau, ZoneChantier } from "./terrain/reglages-chantier";
import type { CommandeVoix } from "@/lib/fiches/voix/commandes";
import { cleCibleVoix, murDeCommande } from "@/lib/fiches/voix/cibles";
import { appliquerEffets } from "@/lib/fiches/direct/saisie";
import type { ResultatEnvoi } from "@/lib/fiches/hors-ligne/file";
import { journaliserMesures, type MesureJournal } from "../../ruban-actions";
import { relireSaisieDirect } from "../../terrain-actions";

/** Prise du journal en file hors ligne (lot I) : `ordreMur` suit un mur renuméroté à son premier enregistrement. */
type MesureEnFile = MesureJournal & { ordreMur?: number };
/** Mesure poussée à un panneau plein écran (guide D ou méthode E) : `pour` = panneau visé. */
type MesurePanneau = { pour: string; id: string; mm: number; source: SourceMesurePrise; texteBrut: string | null };
/** Genres REEKON qui se posent comme une longueur sur une cible. */
const GENRES_LONGUEUR: readonly MesureReekon["genre"][] = ["LONGUEUR", "INDIRECT_HAUTEUR", "INDIRECT_LONGUEUR", "POINT_A_POINT"];

// ── Brouillon gardé sur l'appareil ─────────────────────────────────────────────────────────────
interface Brouillon {
  /** Toute la saisie : murs, mesures, ouvertures, armoires, corrections de forme. */
  saisie: FicheSaisie;
  /** Longueurs DESSINÉES (forme du croquis) par mur, tant que les vraies mesures manquent. */
  dessin: Record<string, number>;
  /** Unité dans laquelle chaque mesure a été tapée (mur ou « plafond »). */
  unites: Record<string, UniteSaisie>;
  /** Vrai = des changements n'ont pas encore été reçus par le serveur. */
  nonEnvoye: boolean;
}
const cleBrouillon = (id: string) => `croquis:v1:${id}`;
const CLE_UNITE = "croquis:unite";
function lireBrouillon(id: string): Brouillon | null {
  try { const t = window.localStorage.getItem(cleBrouillon(id)); return t ? (JSON.parse(t) as Brouillon) : null; } catch { return null; }
}
function ecrireBrouillon(id: string, b: Brouillon) {
  try { window.localStorage.setItem(cleBrouillon(id), JSON.stringify(b)); } catch { /* stockage plein : le serveur reste la référence */ }
}

/** UUID v4 : crypto.randomUUID n'existe qu'en contexte sécurisé (https) ; getRandomValues existe partout. */
function nouvelleRef(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const o = crypto.getRandomValues(new Uint8Array(16));
  o[6] = (o[6] & 0x0f) | 0x40;
  o[8] = (o[8] & 0x3f) | 0x80;
  const h = Array.from(o, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const nomMur = (m: MurSaisie, i: number) => m.nom?.trim() || `Mur ${i + 1}`;
const heureFr = (d: Date) => new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit" }).format(d).replace(":", " h ");
const nombre = (x: number, d = 1) => new Intl.NumberFormat("fr-CA", { minimumFractionDigits: d, maximumFractionDigits: d }).format(x);
const TAILLE = 1000; // repère du dessin (carré)
const DELAIS_NOUVEL_ESSAI_MS = [3000, 10_000, 30_000];
const ARRONDI_MM = 3;
const TAILLE_MAX_PHOTO = 15 * 1024 * 1024;
const PIECE = ""; // « mur » des photos d'ensemble de la pièce

type EtatSauvegarde = { statut: "enregistre"; le: Date | null } | { statut: "en_attente" } | { statut: "envoi" } | { statut: "hors_ligne" } | { statut: "bloque"; message: string };
type Mode = "normal" | "dessin" | "forme" | "ilot" | "biais" | "diagonale";
const MM_PAR_PI_PLAN = 304.8;
/** Cible du pavé ou du ruban pour une diagonale. */
const cleDiag = (ref: string) => `diag:${ref}`;

interface Props {
  ficheId: string;
  initiale: FicheSaisie;
  enregistreeLe: string | null;
  /** Photos déjà reçues : murId = "" pour une photo d'ensemble de la pièce. */
  photos: { id: string; murId: string }[];
  pieces: { id: string; nom: string; type: string; murs: number; mesures: number }[];
  aVariantes: boolean;
  retour: { href: string; label: string } | null;
  rattachement: { projectId: string | null; leadId: string | null; clientId: string | null };
}

/** Cible de mesure du plancher hors niveau (contient « : » : ce n'est ni un mur ni une cible du tour au ruban). */
const CIBLE_PLANCHER = "sol:ecart";

export function TableauBlanc({ ficheId, initiale, enregistreeLe, photos, pieces, aVariantes, retour, rattachement }: Props) {
  const router = useRouter();
  const [fiche, setFiche] = useState<FicheSaisie>(initiale);
  const [dessin, setDessin] = useState<Record<string, number>>({});
  const [unites, setUnites] = useState<Record<string, UniteSaisie>>({});
  const [uniteDefaut, setUniteDefaut] = useState<UniteSaisie>("pi-po");
  const [mode, setMode] = useState<Mode>(initiale.murs.length === 0 ? "dessin" : "normal");
  const [coins, setCoins] = useState<Pt[]>([]);
  const [trait, setTrait] = useState<Pt[] | null>(null);
  const [clavier, setClavier] = useState<{ cible: string } | null>(null);
  const [murOuvert, setMurOuvert] = useState<string | null>(null);
  const [elementOuvert, setElementOuvert] = useState<{ element: ElementSaisie; nouveau: boolean } | null>(null);
  const [choixType, setChoixType] = useState<null | "piece" | "suivante">(null);
  const [actionForme, setActionForme] = useState<null | { coin: number } | { mur: number; f: number }>(null);
  const [glisse, setGlisse] = useState<{ i: number; p: Pt } | null>(null);
  /** Mode « diagonale » : premier coin touché. */
  const [coinDiag, setCoinDiag] = useState<number | null>(null);
  const [plafondOuvert, setPlafondOuvert] = useState(false);
  const avantForme = useRef<{ fiche: FicheSaisie; dessin: Record<string, number> } | null>(null);
  const [photosServeur, setPhotosServeur] = useState(photos);
  const [enAttente, setEnAttente] = useState<(PhotoEnAttente & { url: string })[]>([]);
  const [sauvegarde, setSauvegarde] = useState<EtatSauvegarde>({ statut: "enregistre", le: enregistreeLe ? new Date(enregistreeLe) : null });
  const [enLigne, setEnLigne] = useState(true);
  // Ruban Bluetooth en mode clavier : la mesure tapée par l'appareil tombe sur la cible en cours.
  const [ruban, setRuban] = useState(false);
  const [uniteNue, setUniteNue] = useState<UniteNue>("po");
  const [cibleRuban, setCibleRuban] = useState<string | null>(null);
  const [recuRuban, setRecuRuban] = useState<RecuRuban | null>(null);
  const [enCoursRuban, setEnCoursRuban] = useState("");
  const [derniereRuban, setDerniereRuban] = useState<{ cible: string; avant: Mesure; uniteAvant: UniteSaisie | undefined; mm: number } | null>(null);
  /** Relevé guidé (lot D) : un seul panneau ouvert à la fois. */
  const [guide, setGuide] = useState<
    | null
    | { quoi: "rafale"; murRef: string | null; reprendre?: ElementSaisie | null }
    | { quoi: "elevation"; murRef: string | null }
    | { quoi: "demolition" }
    | { quoi: "liste" }
    | { quoi: "photo"; photoId: string | null }
  >(null);
  /** Vérifications (lot F). */
  const [verifOuvert, setVerifOuvert] = useState<null | "rapport" | "passage">(null);
  /** Mur montré depuis le rapport des vérifications (gros trait, 4 s). */
  const [murMontre, setMurMontre] = useState<string | null>(null);
  useEffect(() => { if (!murMontre) return; const t = setTimeout(() => setMurMontre(null), 4000); return () => clearTimeout(t); }, [murMontre]);
  // Méthodes de relevé avancées (lot E).
  const [methode, setMethode] = useState<null | "stations" | "decalages" | "plan">(null);
  const [murDecalages, setMurDecalages] = useState<string | null>(null);
  const boite = useBoiteReception(ficheId);
  const [rafale, setRafale] = useState(false);
  const [tiroir, setTiroir] = useState(false);
  // Confort de chantier (lot I).
  const chantier = useReglagesChantier();
  const [reglagesOuverts, setReglagesOuverts] = useState(false);
  /** Bloc « Outils du relevé » : ouvert par défaut sur grand écran, replié au téléphone. */
  const [outilsOuverts, setOutilsOuverts] = useState(false);
  useEffect(() => { try { if (window.matchMedia("(min-width: 1024px)").matches) setOutilsOuverts(true); } catch { /* replié */ } }, []);
  /** Mesure du ruban direct (lot J) poussée au panneau plein écran ouvert (guide ou méthode). */
  const [mesurePanneau, setMesurePanneau] = useState<MesurePanneau | null>(null);
  /** Détail Bluetooth de la dernière mesure poussée à une méthode : rattaché à sa prise au journal (surPrise). */
  const directEnAttente = useRef<{ mm: number; direct: DirectJournal } | null>(null);
  const clePanneau = guide ? `guide:${guide.quoi}` : methode ? `methode:${methode}` : null;
  const clePanneauRef = useRef(clePanneau); clePanneauRef.current = clePanneau;
  useEffect(() => { if (!clePanneau) { setMesurePanneau(null); directEnAttente.current = null; } }, [clePanneau]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [largeurPx, setLargeurPx] = useState(360);
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLargeurPx(el.getBoundingClientRect().width || 360));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const photoCible = useRef<string | null>(null);
  const entreeCamera = useRef<HTMLInputElement>(null);
  const entreeGalerie = useRef<HTMLInputElement>(null);
  const px = TAILLE / largeurPx; // unités du dessin par pixel d'écran

  // ── Reprise du brouillon de l'appareil (rien n'est perdu si la page a été fermée hors ligne) ──
  const pret = useRef(false);
  useEffect(() => {
    const b = lireBrouillon(ficheId);
    if (b) {
      setDessin(b.dessin ?? {});
      setUnites(b.unites ?? {});
      if (b.nonEnvoye) { setFiche(b.saisie); setMode(b.saisie.murs.length === 0 ? "dessin" : "normal"); versionRef.current += 1; }
    }
    try { const u = window.localStorage.getItem(CLE_UNITE) as UniteSaisie | null; if (u && ["pi-po", "po", "cm", "m"].includes(u)) setUniteDefaut(u); } catch { /* défaut */ }
    setEnLigne(navigator.onLine);
    const reglages = lireReglagesRuban();
    setRuban(reglages.actif);
    setUniteNue(reglages.uniteNue);
    pret.current = true;
    void rafraichirFile();
    if (b?.nonEnvoye) planifier(300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ficheId]);

  // ── Enregistrement à mesure ────────────────────────────────────────────────────────────────
  const ficheRef = useRef(fiche); ficheRef.current = fiche;
  const dessinRef = useRef(dessin); dessinRef.current = dessin;
  const unitesRef = useRef(unites); unitesRef.current = unites;
  const versionRef = useRef(0);
  const versionEnvoyeeRef = useRef(0);
  const enCours = useRef(false);
  const essais = useRef(0);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mursEnregistres = useRef(new Set(initiale.murs.map((m) => m.ref)));
  /** Relevé à deux en direct (lot I) : assigné plus bas, après useDirect. */
  const directRef = useRef<Direct | null>(null);

  const garderBrouillon = useCallback(() => {
    ecrireBrouillon(ficheId, { saisie: ficheRef.current, dessin: dessinRef.current, unites: unitesRef.current, nonEnvoye: versionRef.current !== versionEnvoyeeRef.current });
  }, [ficheId]);

  const planifier = (ms: number) => {
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = setTimeout(() => void envoyer(), ms);
  };

  /** Vrai = tout est reçu par le serveur. */
  const envoyer = useCallback(async (): Promise<boolean> => {
    if (minuterie.current) { clearTimeout(minuterie.current); minuterie.current = null; }
    if (enCours.current) return false;
    const version = versionRef.current;
    if (version === versionEnvoyeeRef.current) { void viderFile(); return true; }
    const s = ficheRef.current;
    if (!s.nom.trim()) { setSauvegarde({ statut: "bloque", message: "Donnez un nom à la pièce pour enregistrer." }); return false; }
    enCours.current = true;
    setSauvegarde({ statut: "envoi" });
    try {
      const r = await enregistrerCroquis(ficheId, s);
      enCours.current = false;
      if (!r.ok) { setSauvegarde({ statut: "bloque", message: r.error ?? "Enregistrement refusé." }); return false; }
      versionEnvoyeeRef.current = version;
      essais.current = 0;
      mursEnregistres.current = new Set(s.murs.map((m) => r.idsAttribues?.[m.ref] ?? m.ref));
      if (r.idsAttribues && Object.keys(r.idsAttribues).length) {
        const ids = r.idsAttribues;
        await renommerMur(ficheId, ids);
        // Par `modifier` : l'autre appareil du relevé en direct reçoit retrait + ajout (sinon il renverrait l'ancien id).
        modifier((f) => ({
          ...f,
          murs: f.murs.map((m) => ({ ...m, ref: ids[m.ref] ?? m.ref })),
          elements: f.elements.map((e) => ({ ...e, ref: ids[e.ref] ?? e.ref, murRef: e.murRef ? ids[e.murRef] ?? e.murRef : null })),
        }));
      }
      garderBrouillon();
      if (versionRef.current !== version) { planifier(0); return false; }
      setSauvegarde({ statut: "enregistre", le: r.enregistreLe ? new Date(r.enregistreLe) : new Date() });
      void viderFile();
      return true;
    } catch {
      enCours.current = false;
      const attente = DELAIS_NOUVEL_ESSAI_MS[Math.min(essais.current, DELAIS_NOUVEL_ESSAI_MS.length - 1)];
      essais.current += 1;
      setSauvegarde({ statut: "hors_ligne" });
      planifier(attente);
      return false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ficheId, garderBrouillon]);

  /** Toute modification : gardée TOUT DE SUITE sur l'appareil, envoyée peu après. */
  // Base = ficheRef.current (à jour dès l'appel précédent) : plus de double appel de l'updater en mode strict,
  // et le diff publié au relevé en direct (lot I) est exact. `distant` = effets reçus de l'autre appareil (pas republiés).
  const modifier = (f: (x: FicheSaisie) => FicheSaisie, opts?: { distant?: boolean }) => {
    const avant = ficheRef.current;
    const n = f(avant);
    if (n === avant) return;
    ficheRef.current = n;
    versionRef.current += 1;
    garderBrouillon();
    setFiche(n);
    if (!opts?.distant) directRef.current?.publierDiff(avant, n);
    if (!enCours.current) setSauvegarde({ statut: "en_attente" });
    planifier(700);
  };
  useEffect(() => { if (pret.current) garderBrouillon(); }, [dessin, unites, garderBrouillon]);

  useEffect(() => {
    const enLigneOui = () => { setEnLigne(true); essais.current = 0; planifier(0); };
    const enLigneNon = () => setEnLigne(false);
    const cache = () => { if (document.visibilityState === "hidden") void envoyer(); };
    window.addEventListener("online", enLigneOui);
    window.addEventListener("offline", enLigneNon);
    document.addEventListener("visibilitychange", cache);
    const t = setInterval(() => { if (navigator.onLine) void viderFile(); }, 20_000);
    return () => {
      window.removeEventListener("online", enLigneOui);
      window.removeEventListener("offline", enLigneNon);
      document.removeEventListener("visibilitychange", cache);
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [envoyer]);

  // ── Photos : file d'attente sur l'appareil, envoyées une à une ──────────────────────────────
  const rafraichirFile = useCallback(async () => {
    try {
      const l = await photosEnAttente(ficheId);
      setEnAttente((avant) => {
        avant.forEach((p) => { if (!l.some((x) => x.cle === p.cle)) URL.revokeObjectURL(p.url); });
        return l.map((p) => avant.find((x) => x.cle === p.cle) ?? { ...p, url: URL.createObjectURL(p.blob) });
      });
    } catch { /* IndexedDB indisponible (navigation privée) */ }
  }, [ficheId]);

  const vidage = useRef(false);
  const viderFile = useCallback(async () => {
    if (vidage.current) return;
    vidage.current = true;
    try {
      for (const p of await photosEnAttente(ficheId)) {
        if (p.murRef !== PIECE && !mursEnregistres.current.has(p.murRef)) continue; // mur pas encore reçu par le serveur
        const fd = new FormData();
        fd.append("photo", p.blob, p.nom);
        let r: Awaited<ReturnType<typeof ajouterPhotoMur>>;
        try { r = await ajouterPhotoMur(ficheId, p.murRef === PIECE ? null : p.murRef, p.cle, fd); } catch { break; } // réseau coupé : on réessaiera
        if (r.ok && r.documentId) {
          await retirerDeLaFile(p.cle);
          const id = r.documentId;
          setPhotosServeur((l) => (l.some((x) => x.id === id) ? l : [...l, { id, murId: p.murRef }]));
        } else if (!("murInconnu" in r && r.murInconnu)) {
          await retirerDeLaFile(p.cle);
          toast.error(`Photo refusée : ${r.error ?? "erreur"}`);
        }
      }
    } catch { /* IndexedDB indisponible */ } finally {
      vidage.current = false;
      void rafraichirFile();
    }
  }, [ficheId, rafraichirFile]);

  const ajouterPhotos = async (fichiers: FileList | null) => {
    const murRef = photoCible.current;
    if (!fichiers?.length || murRef === null) return;
    for (const f of Array.from(fichiers).slice(0, 12)) {
      const blob = await reduirePhoto(f);
      if (blob.size > TAILLE_MAX_PHOTO) { toast.error(`« ${f.name} » : photo trop lourde (15 Mo au plus).`); continue; }
      try {
        await mettreEnAttente({ cle: nouvelleRef(), ficheId, murRef, blob, nom: f.name || "photo.jpg", ajouteeLe: Date.now() });
      } catch {
        toast.error("Impossible de garder la photo sur l'appareil (stockage plein ou navigation privée).");
      }
    }
    await rafraichirFile();
    void viderFile();
  };
  /** `murRef` = "" → photo d'ensemble de la pièce. */
  const prendrePhoto = (murRef: string, galerie = false) => {
    photoCible.current = murRef;
    (galerie ? entreeGalerie : entreeCamera).current?.click();
  };

  // ── Hors ligne (lot I) : le JOURNAL des mesures passe par la file IndexedDB (dédoublonnée par clé, réessais, abandon signalé).
  // La fiche (instantané idempotent) et les photos (IndexedDB) gardent leur propre mécanisme : seulement comptées ici.
  const horsLigne = useHorsLigne<MesureEnFile>({
    nom: `releve:${ficheId}`,
    executer: async (e): Promise<ResultatEnvoi> => {
      if (e.genre !== "mesure") return { erreur: "Genre inconnu.", definitif: true };
      const { ordreMur, ...m } = e.charge;
      const ref = ordreMur !== undefined ? ficheRef.current.murs[ordreMur]?.ref : undefined;
      // Mur neuf pas encore reçu par le serveur : on attend son enregistrement (sinon la cible serait un id inconnu).
      if (ref && !mursEnregistres.current.has(ref)) return "attendre";
      const r = await journaliserMesures(ficheId, [ref ? { ...m, cible: `mur:${ref}` } : m]); // exception réseau → « hors ligne »
      if (r.ok) return "ok";
      return /Trop de mesures en peu/.test(r.error ?? "") ? { erreur: r.error ?? "" } : { erreur: r.error ?? "Refusée.", definitif: true };
    },
    extras: {
      fiche: sauvegarde.statut === "en_attente" || sauvegarde.statut === "envoi" || sauvegarde.statut === "hors_ligne" ? 1 : 0,
      photo: enAttente.length,
    },
    surAbandon: (cles) => toast.error(`${cles.length} mesure${cles.length > 1 ? "s" : ""} refusée${cles.length > 1 ? "s" : ""} par le serveur (voir le bandeau).`),
  });

  // ── Dessin au doigt ─────────────────────────────────────────────────────────────────────────
  const echelle = () => TAILLE / (svgRef.current?.getBoundingClientRect().width || TAILLE);
  const point = (e: React.PointerEvent): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * TAILLE, y: ((e.clientY - r.top) / r.height) * TAILLE };
  };
  const rayon = () => Math.max(RAYON_FERMETURE, 30 * echelle()); // ≈ 30 px sous le doigt

  const terminerForme = (contour: Pt[]) => {
    const nouveaux = mursDepuisContour(contour);
    const { gardes, refs } = reprendreMurs(fiche.murs, nouveaux, nouvelleRef);
    const murs: MurSaisie[] = nouveaux.map((n, i) => ({
      ref: refs[i],
      direction: n.direction,
      longueur: gardes[i]?.longueur ?? NON_MESUREE,
      nom: gardes[i]?.nom ?? null,
      note: gardes[i]?.note ?? null,
      cap: null,
    }));
    const gardesRefs = new Set(murs.map((m) => m.ref));
    setDessin(Object.fromEntries(murs.map((m, i) => [m.ref, nouveaux[i].longueurDessin])));
    modifier((f) => ({ ...f, murs, elements: f.elements.map((e) => (e.murRef && !gardesRefs.has(e.murRef) ? detacher(e) : e)), controles: (f.controles ?? []).filter((c) => gardesRefs.has(c.deMurRef) && gardesRefs.has(c.aMurRef)) }));
    setCoins([]);
    setMode("normal");
    toast.success(`${murs.length} murs. Touchez le « + » d'un mur pour sa mesure, une photo, une ouverture ou une armoire.`);
  };

  const appui = useRef<{ depart: Pt; ecran: { x: number; y: number }; dernier: { x: number; y: number }; chemin: number; coin: number | null } | null>(null);
  const surAppui = (e: React.PointerEvent<SVGSVGElement>) => {
    if (mode === "normal") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = point(e);
    let coin: number | null = null;
    if ((mode === "forme" || mode === "biais" || mode === "diagonale") && geo) {
      // Coin le plus proche sous le doigt (≈ 28 px ; 40 px pour choisir un coin).
      let best = (mode === "forme" ? 28 : 40) * echelle();
      coinsGeo.forEach((c, i) => { const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < best) { best = d; coin = i; } });
    }
    appui.current = { depart: p, ecran: { x: e.clientX, y: e.clientY }, dernier: { x: e.clientX, y: e.clientY }, chemin: 0, coin };
    if (mode === "dessin") setTrait([p]);
  };
  const surDeplacement = (e: React.PointerEvent<SVGSVGElement>) => {
    const a = appui.current;
    if (!a) return;
    const p = point(e);
    // Trajet du doigt en pixels (movementX n'existe pas partout, ex. iPhone).
    a.chemin += Math.hypot(e.clientX - a.dernier.x, e.clientY - a.dernier.y);
    a.dernier = { x: e.clientX, y: e.clientY };
    if (mode === "dessin") setTrait((t) => (t ? [...t, p] : t));
    else if (mode === "forme" && a.coin !== null && a.chemin >= 10) setGlisse({ i: a.coin, p: { x: Math.round(p.x / 5) * 5, y: Math.round(p.y / 5) * 5 } });
  };
  const surRelache = (e: React.PointerEvent<SVGSVGElement>) => {
    const a = appui.current;
    appui.current = null;
    const t = trait;
    setTrait(null);
    if (!a) return;
    const distEcran = Math.hypot(e.clientX - a.ecran.x, e.clientY - a.ecran.y);
    const toucher = distEcran < 14 && a.chemin < 24;
    if (mode === "dessin") {
      const r = toucher ? ajouterCoin(coins, a.depart, rayon(), 14 * echelle()) : coinsDepuisTrait(t ?? [a.depart], coins, rayon());
      if (r.ferme) terminerForme(r.coins);
      else setCoins(r.coins);
      return;
    }
    if (mode === "ilot") {
      if (!toucher) return;
      if (!corresp || !dansContour(a.depart, coinsGeo)) { toast.error("Touchez à l'intérieur de la pièce."); return; }
      const c = corresp.versPlan(a.depart);
      // Le mode îlot reste actif tant que la feuille est ouverte : sinon les « + » réapparaissent sous le doigt
      // et le « clic » synthétique qui suit le toucher (téléphone) ouvrirait la feuille d'un mur.
      setElementOuvert({ element: nouvelIlot(nouvelleRef(), c), nouveau: true });
      return;
    }
    if (mode === "biais") {
      if (!toucher) return;
      if (a.coin === null) { toast.error("Touchez un coin de la pièce."); return; }
      void couperLeCoin(a.coin);
      return;
    }
    if (mode === "diagonale") {
      if (!toucher) return;
      if (a.coin === null) { toast.error("Touchez un coin de la pièce."); return; }
      if (coinDiag === null) { setCoinDiag(a.coin); return; }
      if (coinDiag === a.coin) { setCoinDiag(null); return; }
      ajouterDiagonale(coinDiag, a.coin);
      return;
    }
    if (mode !== "forme") return;
    const g = glisse;
    setGlisse(null);
    if (a.coin !== null && g) {
      const n = deplacerCoin(coinsGeo, g.i, g.p);
      if (n) appliquerCorrection(n);
      else toast.error("Forme impossible : des murs se croiseraient.");
      return;
    }
    if (!toucher) return;
    if (a.coin !== null) { setActionForme({ coin: a.coin }); return; }
    // Toucher près d'un mur → « ajouter un décroché ici ».
    const p = a.depart;
    let best = { d: 30 * echelle(), mur: -1, f: 0.5 };
    coinsGeo.forEach((c, i) => {
      const b = coinsGeo[(i + 1) % coinsGeo.length];
      const L2 = (b.x - c.x) ** 2 + (b.y - c.y) ** 2 || 1;
      const f = Math.min(0.85, Math.max(0.15, ((p.x - c.x) * (b.x - c.x) + (p.y - c.y) * (b.y - c.y)) / L2));
      const q = { x: c.x + (b.x - c.x) * f, y: c.y + (b.y - c.y) * f };
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < best.d) best = { d, mur: i, f };
    });
    if (best.mur >= 0) setActionForme({ mur: best.mur, f: best.f });
  };
  const fermerMaintenant = () => {
    const c = fermerContour(coins);
    if (c) terminerForme(c);
    else toast.error("Ce contour ne forme pas une pièce : il faut au moins 4 murs qui ne se croisent pas.");
  };

  const aDesDonnees = fiche.murs.some((m) => m.longueur.mm !== null || m.note) || fiche.elements.length > 0 || photosServeur.some((p) => p.murId) || enAttente.some((p) => p.murRef);
  const redessiner = async () => {
    if (aVariantes) { toast.error("Cette fiche a des variantes : changez sa forme dans l'éditeur."); return; }
    if (aDesDonnees && !(await confirmer("Tout redessiner ? Les murs qui changent de place perdent leur mesure, leurs ouvertures et armoires sont détachées (leurs photos restent dans les Fichiers). Pour un petit changement, utilisez plutôt « Corriger la forme »."))) return;
    setCoins([]);
    setMode("dessin");
  };

  // ── Géométrie affichée ─────────────────────────────────────────────────────────────────────
  const libre = estFormeLibre(fiche);
  const toutesMesurees = fiche.murs.length >= (libre ? 3 : 4) && fiche.murs.every((m) => m.longueur.mm !== null);
  const marge = Math.max(70, 62 * px); // place pour les longueurs écrites hors du contour
  const geo = useMemo(() => {
    if (fiche.murs.length === 0) return null;
    let longueurs: number[];
    if (toutesMesurees) longueurs = fiche.murs.map((m) => m.longueur.mm!);
    else if (fiche.murs.every((m) => dessin[m.ref])) longueurs = fiche.murs.map((m) => dessin[m.ref]);
    else longueurs = calculerPlan(fiche).murs.map((m) => m.longueurMm); // ouverte ailleurs : longueurs schématiques
    // Mur en biais ou diagonale : les coins viennent du moteur (vraies proportions une fois tout mesuré).
    const brut = (libre ? coinsLibres(fiche, dessin, toutesMesurees) : null) ?? coinsDepuisMurs(fiche.murs.map((m, i) => ({ direction: m.direction, longueur: longueurs[i] })));
    const xs = brut.map((p) => p.x), ys = brut.map((p) => p.y);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    const larg = Math.max(...xs) - minX || 1, haut = Math.max(...ys) - minY || 1;
    const k = (TAILLE - 2 * marge) / Math.max(larg, haut);
    const dx = (TAILLE - larg * k) / 2, dy = (TAILLE - haut * k) / 2;
    return brut.map((p) => ({ x: dx + (p.x - minX) * k, y: dy + (p.y - minY) * k }));
  }, [fiche, dessin, toutesMesurees, marge, libre]);
  /** Coins du contour (fermé par construction) dans le repère du dessin. */
  const coinsGeo = useMemo(() => (!geo ? [] : libre ? geo.slice(0, fiche.murs.length) : orthogonaliser(geo.slice(0, fiche.murs.length), fiche.murs.map((m) => m.direction))), [geo, fiche.murs, libre]);
  const segment = (i: number) => ({ a: geo![i], b: geo![i + 1] });

  /** Plan (mm) ↔ dessin, pour poser et dessiner l'îlot entre les bons murs même avant les mesures. */
  const corresp = useMemo(() => (geo && fiche.murs.length >= 3 ? correspondance(coinsPlan(fiche), geo.slice(0, fiche.murs.length)) : null), [geo, fiche]);
  const ilots = fiche.elements.filter(estIlotLibre);
  const ilotPermis = elementPermis("ILOT", fiche.type);
  const plus = useMemo(() => (geo ? placerPlus(fiche.murs.map((_, i) => ({ a: geo[i], b: geo[i + 1] })), 20 * px) : null), [geo, fiche.murs, px]);
  /**
   * Place de la longueur écrite de chaque mur : à l'extérieur, le long du mur, sans toucher une autre longueur,
   * un « + » ni un mur (placerEtiquettes : glisse le long du mur avant de s'en éloigner ; décroché trop étroit →
   * côté intérieur du mur).
   */
  const etiquettes = useMemo(() => {
    if (!geo || !plus) return null;
    const tailles = fiche.murs.map((m) => {
      const texte = (m.longueur.mm === null ? "à mesurer" : afficherMesure(m.longueur.mm, unites[m.ref] ?? uniteDefaut)).length;
      const avecPhotos = photosServeur.some((p) => p.murId === m.ref) || enAttente.some((p) => p.murRef === m.ref);
      return { long: (texte * 8 + 18 + (avecPhotos ? 26 : 0)) * px, ep: 18 * px };
    });
    return placerEtiquettes(fiche.murs.map((_, i) => ({ a: geo[i], b: geo[i + 1] })), tailles, plus, { rPlus: 20 * px, base: 24 * px, pas: 14 * px, marge: 3 * px, taille: TAILLE });
  }, [geo, plus, fiche.murs, px, unites, uniteDefaut, photosServeur, enAttente]);
  // Écart de 3 mm ou moins = arrondi des conversions (pieds-pouces → mm), pas une erreur de mesure.
  // Pièce de forme libre : c'est le moteur qui juge (voir `calcul`), pas la simple addition par axe.
  const calcul = useMemo(() => (libre && fiche.murs.length >= 3 ? calculerForme(fiche)?.moteur ?? null : null), [libre, fiche]);
  const ecartBrut = libre ? null : ecartFermeture(fiche.murs.map((m) => ({ direction: m.direction, mm: m.longueur.mm })));
  const ecart = ecartBrut && { estOuest: ecartBrut.estOuest > ARRONDI_MM ? ecartBrut.estOuest : 0, nordSud: ecartBrut.nordSud > ARRONDI_MM ? ecartBrut.nordSud : 0 };
  const surfaces = libre
    ? (() => {
        const s = mesuresLibres(fiche, TOLERANCE_ECART_MM);
        if (!s) return null;
        const mur = fiche.hauteurPlafond.mm ? s.perimetreMm * fiche.hauteurPlafond.mm : null;
        return { pi2: s.aireMm2 / MM_PAR_PI_PLAN ** 2, m2: s.aireMm2 / 1e6, perimetrePi: s.perimetreMm / MM_PAR_PI_PLAN, perimetreM: s.perimetreMm / 1000, mursPi2: mur === null ? null : mur / MM_PAR_PI_PLAN ** 2, mursM2: mur === null ? null : mur / 1e6 };
      })()
    : mesuresPiece(fiche.murs.map((m) => ({ direction: m.direction, mm: m.longueur.mm })), fiche.hauteurPlafond.mm, ARRONDI_MM);
  // Murs courbes : l'arc allonge le mur et ajoute (ou retire) le segment à la surface.
  const courbes = useMemo(() => correctionCourbes(fiche.murs), [fiche.murs]);
  const surfacesCourbes = surfaces && courbes.aireMm2 !== 0 || courbes.longueurEnPlus.some((v) => v > 0)
    ? surfaces && (() => {
        const plus = courbes.longueurEnPlus.reduce((t, v) => t + v, 0);
        const h = fiche.hauteurPlafond.mm;
        return { pi2: surfaces.pi2 + courbes.aireMm2 / MM_PAR_PI_PLAN ** 2, m2: surfaces.m2 + courbes.aireMm2 / 1e6, perimetrePi: surfaces.perimetrePi + plus / MM_PAR_PI_PLAN, perimetreM: surfaces.perimetreM + plus / 1000,
          mursPi2: surfaces.mursPi2 === null || !h ? surfaces.mursPi2 : surfaces.mursPi2 + (plus * h) / MM_PAR_PI_PLAN ** 2, mursM2: surfaces.mursM2 === null || !h ? surfaces.mursM2 : surfaces.mursM2 + (plus * h) / 1e6 };
      })()
    : surfaces;
  const controles = fiche.controles ?? [];
  const rangMur = (ref: string) => fiche.murs.findIndex((m) => m.ref === ref);
  const nomDiag = (c: { deMurRef: string; aMurRef: string }) => `Diagonale coin ${rangMur(c.deMurRef) + 1} → coin ${rangMur(c.aMurRef) + 1}`;
  const uniteEcart = (Object.values(unites)[0] as UniteSaisie | undefined) ?? uniteDefaut;
  const photosDe = (ref: string) => photosServeur.filter((p) => p.murId === ref).length + enAttente.filter((p) => p.murRef === ref).length;
  const uniteDe = (cle: string) => unites[cle] ?? uniteDefaut;
  const texteMesure = (m: Mesure, cle: string) => (m.mm === null ? null : afficherMesure(m.mm, uniteDe(cle)));
  const elementsDe = (ref: string) => fiche.elements.filter((e) => e.murRef === ref);
  /** Unités du dessin par mm (murs mesurés), pour la profondeur des armoires. */
  const kDessin = useMemo(() => {
    if (!geo) return 0.06;
    const ks = fiche.murs.map((m, i) => (m.longueur.mm ? Math.hypot(geo[i + 1].x - geo[i].x, geo[i + 1].y - geo[i].y) / m.longueur.mm : null)).filter((k): k is number => k !== null);
    return ks.length ? ks.sort((a, b) => a - b)[Math.floor(ks.length / 2)] : 0.06;
  }, [geo, fiche.murs]);

  const refMurActuelle = (ordre: number) => ficheRef.current.murs[ordre]?.ref;
  /** Pose une mesure sur sa cible : « plafond », « diag:<ref> » ou la référence d'un mur. */
  const poserMesure = (cible: string, mesure: Mesure) => {
    if (cible === "plafond") modifier((f) => ({ ...f, hauteurPlafond: mesure }));
    else if (cible === "plafondbas") modifier((f) => ({ ...f, plafond: { forme: f.plafond?.forme ?? "PENTE", bas: mesure } }));
    else if (cible === CIBLE_PLANCHER) modifier((f) => ({ ...f, plancherEcartMm: mesure.mm }));
    else if (cible.startsWith("flmur:")) modifier((f) => ({ ...f, murs: f.murs.map((m) => (`flmur:${m.ref}` === cible ? { ...m, flecheMm: mesure.mm === null ? null : (m.flecheMm && m.flecheMm < 0 ? -1 : 1) * mesure.mm } : m)) }));
    else if (cible.startsWith("rpmur:")) modifier((f) => ({ ...f, murs: f.murs.map((m) => (`rpmur:${m.ref}` === cible ? { ...m, rampantMm: mesure.mm } : m)) }));
    else if (cible.startsWith("diag:")) modifier((f) => ({ ...f, controles: (f.controles ?? []).map((c) => (cleDiag(c.ref) === cible ? { ...c, longueur: mesure } : c)) }));
    else if (cible.startsWith("hmur:")) modifier((f) => ({ ...f, murs: f.murs.map((m) => (`hmur:${m.ref}` === cible ? { ...m, hauteur: mesure } : m)) }));
    else if (cible.startsWith("epmur:")) modifier((f) => ({ ...f, murs: f.murs.map((m) => (`epmur:${m.ref}` === cible ? { ...m, epaisseur: mesure } : m)) }));
    else modifier((f) => ({ ...f, murs: f.murs.map((m) => (m.ref === cible ? { ...m, longueur: mesure } : m)) }));
  };
  const mesureDe = (f: FicheSaisie, cible: string): Mesure | undefined =>
    cible === "plafond" ? f.hauteurPlafond
    : cible === "plafondbas" ? f.plafond?.bas ?? NON_MESUREE
    : cible === CIBLE_PLANCHER ? (f.plancherEcartMm != null ? { mm: f.plancherEcartMm, etat: "CONFIRMEE" as const } : NON_MESUREE)
    : cible.startsWith("flmur:") ? (() => { const m = f.murs.find((x) => `flmur:${x.ref}` === cible); return m && (m.flecheMm ? { mm: Math.abs(m.flecheMm), etat: "CONFIRMEE" as const } : NON_MESUREE); })()
    : cible.startsWith("rpmur:") ? (() => { const m = f.murs.find((x) => `rpmur:${x.ref}` === cible); return m && (m.rampantMm ? { mm: m.rampantMm, etat: "CONFIRMEE" as const } : NON_MESUREE); })()
    : cible.startsWith("diag:") ? (f.controles ?? []).find((c) => cleDiag(c.ref) === cible)?.longueur
    : cible.startsWith("hmur:") ? (() => { const m = f.murs.find((x) => `hmur:${x.ref}` === cible); return m && (m.hauteur ?? NON_MESUREE); })()
    : cible.startsWith("epmur:") ? (() => { const m = f.murs.find((x) => `epmur:${x.ref}` === cible); return m && (m.epaisseur ?? NON_MESUREE); })()
    : f.murs.find((m) => m.ref === cible)?.longueur;
  const nomCible = (f: FicheSaisie, cible: string): string => {
    if (cible === "plafond") return f.plafond && f.plafond.forme !== "PLAT" ? "Plafond — hauteur la plus HAUTE" : "Hauteur du plafond";
    if (cible === "plafondbas") return "Plafond — hauteur la plus BASSE";
    if (cible === CIBLE_PLANCHER) return "Plancher hors niveau — écart entre le point le plus haut et le plus bas";
    if (cible.startsWith("diag:")) { const c = (f.controles ?? []).find((x) => cleDiag(x.ref) === cible); return c ? `Diagonale coin ${f.murs.findIndex((m) => m.ref === c.deMurRef) + 1} → coin ${f.murs.findIndex((m) => m.ref === c.aMurRef) + 1}` : "Diagonale"; }
    if (cible.startsWith("hmur:") || cible.startsWith("epmur:") || cible.startsWith("flmur:") || cible.startsWith("rpmur:")) {
      const j = f.murs.findIndex((m) => cible.endsWith(`:${m.ref}`));
      return `${j < 0 ? "Mur" : nomMur(f.murs[j], j)} — ${cible.startsWith("hmur:") ? "hauteur du mur" : cible.startsWith("epmur:") ? "épaisseur du mur" : cible.startsWith("rpmur:") ? "rampant (le long de la pente, du haut du mur nain jusqu'au plafond)" : "flèche de la courbe (au milieu, entre la corde et le mur)"}`;
    }
    const i = f.murs.findIndex((m) => m.ref === cible);
    return i < 0 ? "Mur" : `${i + 1}. ${nomMur(f.murs[i], i)}`;
  };
  /**
   * Une ligne au journal brut des mesures : écrite dans la file IndexedDB (lot I) AVANT tout envoi, clé UUID stable
   * (le serveur dédoublonne par `cleClient`). `direct` = champs exacts du Bluetooth direct (lot J).
   */
  const journaliser = (cible: string, mm: number | null, texteBrut: string | null, source: SourceMesurePrise, suite: "RETENUE" | "MOYENNE" | "REMPLACE" | "ILLISIBLE" | "ANNULEE", direct: DirectJournal | null = null) => {
    const ordre = cible === "plafond" || cible === "plafondbas" || cible.includes(":") ? -1 : ficheRef.current.murs.findIndex((m) => m.ref === cible);
    const cle = nouvelleRef();
    void horsLigne.mettreEnFile({ cle, genre: "mesure", charge: {
      cle, cible: cible === "plafond" ? "plafond" : cible === "plafondbas" || cible.includes(":") ? "libre" : `mur:${cible}`,
      ...(ordre >= 0 ? { ordreMur: ordre } : {}), mm, texteBrut, source, suite, prisLe: new Date().toISOString(), appareil: navigator.userAgent.slice(0, 120),
      ...(direct ? { direct } : {}),
    } }).then((r) => { if (r === "pleine") toast.error("File d'attente pleine : 500 envois en attente. Retrouvez du réseau avant de continuer."); });
  };

  // ── Relevé à deux en direct (lot I) ────────────────────────────────────────────────────────
  const libellePresence = !cibleRuban ? null : (() => { const i = fiche.murs.findIndex((m) => m.ref === cibleRuban); return i >= 0 ? `Mur ${i + 1}` : nomCible(fiche, cibleRuban); })();
  const directReleve = useDirect({
    ficheId,
    actif: true,
    cible: ruban && mode === "normal" && fiche.murs.length > 0 ? libellePresence : null,
    surDistant: (effets, ordre) => modifier((f) => appliquerEffets(f, effets, ordre), { distant: true }),
    surTrou: () => {
      // Opérations manquées (serveur redémarré, longue coupure) : rien d'envoyé en attente → on relit la fiche enregistrée.
      if (versionRef.current !== versionEnvoyeeRef.current) { toast("Relevé repris depuis cet appareil : vérifiez ce que l'autre personne a mesuré."); return; }
      void relireSaisieDirect(ficheId).then((r) => { if (r.ok && r.saisie) { const s = r.saisie; modifier(() => s, { distant: true }); } }).catch(() => undefined);
    },
  });
  directRef.current = directReleve;
  const enregistrerMesure = (cible: string, lue: { mm: number; unite: UniteSaisie } | null, source: SourceMesurePrise = "DOIGT") => {
    if (lue) journaliser(cible, lue.mm, null, source, "RETENUE");
    if (lue) {
      setUnites((u) => ({ ...u, [cible]: lue.unite }));
      setUniteDefaut(lue.unite);
      try { window.localStorage.setItem(CLE_UNITE, lue.unite); } catch { /* */ }
    }
    const mesure: Mesure = lue ? { mm: lue.mm, etat: "CONFIRMEE" } : NON_MESUREE;
    poserMesure(cible, mesure);
    setClavier(null);
  };

  // ── Relevé au ruban ─────────────────────────────────────────────────────────────────────────
  const ciblesRuban = useMemo(
    () => [
      // Une cote ESTIMÉE (plan importé, lot E) reste à mesurer.
      ...fiche.murs.map((m) => ({ cle: m.ref, mesuree: m.longueur.mm !== null && m.longueur.etat === "CONFIRMEE" })),
      { cle: "plafond", mesuree: fiche.hauteurPlafond.mm !== null },
      ...(fiche.plafond && fiche.plafond.forme !== "PLAT" ? [{ cle: "plafondbas", mesuree: fiche.plafond.bas.mm !== null }] : []),
      ...(fiche.controles ?? []).map((c) => ({ cle: cleDiag(c.ref), mesuree: c.longueur.mm !== null })),
    ],
    [fiche.murs, fiche.hauteurPlafond.mm, fiche.controles, fiche.plafond],
  );
  const ciblesRubanRef = useRef(ciblesRuban); ciblesRubanRef.current = ciblesRuban;
  const cibleRubanRef = useRef(cibleRuban); cibleRubanRef.current = cibleRuban;
  const rafaleRef = useRef(rafale); rafaleRef.current = rafale;
  const vibrer = chantier.reglages.vibrations;
  const rubanPret = ruban && mode === "normal" && fiche.murs.length > 0;
  // Cible disparue (mur renuméroté à l'enregistrement, forme changée) ou pas encore choisie : la prochaine à mesurer.
  useEffect(() => {
    if (!rubanPret) return;
    if (cibleRuban && ciblesRuban.some((c) => c.cle === cibleRuban)) return;
    const suivante = cibleSuivante(ciblesRuban, null);
    if (suivante !== cibleRuban) setCibleRuban(suivante);
  }, [rubanPret, cibleRuban, ciblesRuban]);
  const basculerRuban = (actif: boolean) => {
    setRuban(actif);
    garderReglagesRuban({ actif });
    setRecuRuban(null);
    setDerniereRuban(null);
    if (actif) { signalRuban(true, vibrer); setCibleRuban(cibleSuivante(ciblesRuban, null)); }
  };
  /**
   * Cœur commun du ruban (mode clavier ET Bluetooth direct) : pose une longueur lue sur la cible, compare à la
   * prise d'avant (moyenne / remplace), journalise, annonce et passe à la cible suivante.
   */
  const poserPriseRuban = (cible: string, mm: number, o: {
    unite: UniteSaisie; changerUnite: boolean; texteBrut: string | null; source: SourceMesurePrise;
    direct?: DirectJournal | null; uniteSupposee?: boolean; complement?: string;
  }) => {
    const fi = ficheRef.current;
    const avant = mesureDe(fi, cible);
    if (!avant) return;
    // Jamais de MOYENNE entre une cote estimée (plan) et une vraie mesure.
    const r = comparerRemesure(avant.etat === "CONFIRMEE" ? avant.mm : null, mm);
    const uniteAvant = unitesRef.current[cible];
    if (o.changerUnite) {
      setUnites((u) => ({ ...u, [cible]: o.unite }));
      setUniteDefaut(o.unite);
      try { window.localStorage.setItem(CLE_UNITE, o.unite); } catch { /* */ }
    }
    poserMesure(cible, { mm: r.mm, etat: "CONFIRMEE" });
    journaliser(cible, mm, o.texteBrut, o.source, r.cas === "premiere" ? "RETENUE" : r.cas === "concorde" ? "MOYENNE" : "REMPLACE", o.direct ?? null);
    setDerniereRuban({ cible, avant, uniteAvant, mm });
    const etonnant = cible === CIBLE_PLANCHER ? (r.mm > 150 ? "Plancher hors niveau de plus de 6 po : bonne unité ?" : null) : valeurEtonnante(cible.startsWith("plafond") ? "plafond" : "mur", r.mm);
    const ou = nomCible(fi, cible);
    const suffixe = o.complement ?? "";
    setRecuRuban({
      texte: afficherMesure(r.mm, o.unite),
      ok: !etonnant,
      detail: etonnant ? `${ou} — ${etonnant} « Annuler » si c'est une erreur.${suffixe}`
        : r.cas === "concorde" ? `${ou} — deux prises concordent (écart ${afficherEcart(r.ecartMm, o.unite)}) : moyenne gardée.${suffixe}`
        : r.cas === "differe" ? `${ou} — remplace ${afficherMesure(avant.mm!, o.unite)} (écart ${afficherEcart(r.ecartMm, o.unite)}).${suffixe}`
        : `${ou} — confirmée${o.uniteSupposee && uniteNue !== "po" ? ` (lue en ${uniteNue})` : ""}.${suffixe}`,
    });
    signalRuban(!etonnant, vibrer);
    setCibleRuban(cibleSuivante(ciblesRubanRef.current.map((c) => (c.cle === cible ? { ...c, mesuree: true } : c)), cible));
  };
  const recevoirRuban = (f: FrappeFinie) => {
    const source: SourceMesurePrise = f.appareil ? "RUBAN" : "DOIGT";
    // Rafale libre (lot E) : la prise va dans la boîte de réception, sans cible.
    if (rafaleRef.current) {
      const m = boite.ajouterFrappe(f, uniteNue);
      // Journal brut : la prise arrive « libre » ; son placement sera journalisé sur la vraie cible (texteBrut = boite:<id>).
      journaliser("boite:rafale", m?.mm ?? null, f.brut, source, m ? "RETENUE" : "ILLISIBLE");
      signalRuban(Boolean(m), vibrer);
      setRecuRuban(m ? { texte: afficherMesure(m.mm, uniteDefaut), ok: true, detail: `Dans la boîte de réception (${boite.boite.file.length + 1}). Placez-la ensuite d'un toucher.` }
        : { texte: f.brut.slice(0, 14), ok: false, detail: "Mesure illisible : rien n'est gardé." });
      return;
    }
    const cible = cibleRubanRef.current;
    if (!cible) {
      signalRuban(false, vibrer);
      setRecuRuban({ texte: f.brut.slice(0, 14), ok: false, detail: "Tout est déjà mesuré : choisissez la mesure à reprendre avec les flèches." });
      return;
    }
    const lue = lireRuban(f.brut, uniteNue);
    if (!lue) {
      journaliser(cible, null, f.brut, source, "ILLISIBLE");
      signalRuban(false, vibrer);
      setRecuRuban({ texte: f.brut.slice(0, 14), ok: false, detail: "Mesure illisible : rien n'est changé. Reprenez-la, ou voyez « Brancher / essayer le ruban »." });
      return;
    }
    poserPriseRuban(cible, lue.mm, { unite: lue.unite, changerUnite: true, texteBrut: f.brut, source, uniteSupposee: lue.uniteSupposee });
  };
  const annulerRuban = () => {
    const d = derniereRuban;
    if (!d) return;
    poserMesure(d.cible, d.avant);
    if (d.uniteAvant) setUnites((u) => ({ ...u, [d.cible]: d.uniteAvant! }));
    journaliser(d.cible, d.mm, null, "DOIGT", "ANNULEE");
    setCibleRuban(mesureDe(ficheRef.current, d.cible) ? d.cible : null);
    setRecuRuban({ texte: "annulée", ok: true, detail: "La dernière mesure est retirée : reprenez-la." });
    setDerniereRuban(null);
  };
  /** Écoute du ruban par le tableau blanc : coupée dès qu'une feuille, un panneau du guide ou une méthode est ouvert (une seule écoute à la fois). */
  const ecouteTableau = rubanPret && !clavier && !murOuvert && !elementOuvert && !choixType && !actionForme && !plafondOuvert && !verifOuvert;
  useEcouteRuban(ecouteTableau && !guide && methode === null, recevoirRuban, setEnCoursRuban);
  const ecouteTableauRef = useRef(ecouteTableau); ecouteTableauRef.current = ecouteTableau;

  // ── Bluetooth direct (lot J) ────────────────────────────────────────────────────────────────
  /**
   * Mesure ENREGISTRÉE EN DIRECT par l'outil (jamais celles de sa mémoire, voir recevoirMemoire) :
   *  - un panneau du guide ou une méthode ouvert la reçoit par sa prop de mesure s'il en a une (sinon : journal seulement) ;
   *  - rafale libre : dans la boîte de réception ;
   *  - sinon, une longueur se pose sur la cible en cours (mm EXACTS, pas de lecture de texte).
   */
  const recevoirDirect = (m: MesureReekon, r: MesureOutil) => {
    const { mm, direct } = entreeDirecte(m, r.infos.identifiant, true);
    const texte = decrireMesure(m).principal.slice(0, 80);
    const longueur = GENRES_LONGUEUR.includes(m.genre) && mm !== null;
    /** Longueur que l'outil n'a pas pu rendre en mm positifs (mode relatif négatif, hors bornes). */
    const suiteLibre = GENRES_LONGUEUR.includes(m.genre) && mm === null ? "ILLISIBLE" : "RETENUE";
    const source: SourceMesurePrise = m.source;
    const panneau = clePanneauRef.current;
    if (panneau) {
      const recoit = panneau === "guide:rafale" || panneau === "guide:photo" || panneau.startsWith("methode:");
      if (recoit && longueur && mm !== null) {
        // Guide : le panneau journalise lui-même la prise. Méthode : sa prise revient par surPrise, on y rattache le détail Bluetooth.
        if (panneau.startsWith("methode:")) { directEnAttente.current = { mm, direct }; signalRuban(true, vibrer); }
        setMesurePanneau({ pour: panneau, id: nouvelleRef(), mm, source, texteBrut: texte });
        return;
      }
      journaliser("libre", mm, texte, source, suiteLibre, direct);
      toast(longueur ? "Mesure gardée au journal : ce panneau ne reçoit pas de mesure." : "Mesure gardée au journal : ce genre ne se pose pas encore sur le croquis.");
      return;
    }
    if (rafaleRef.current && longueur && mm !== null) {
      boite.ajouterMesures([{ id: nouvelleRef(), mm, source, recueLe: r.recueLe, groupe: String(m.groupe + 1), lettre: m.lettre, texteBrut: texte }]);
      journaliser("boite:rafale", mm, texte, source, "RETENUE", direct);
      signalRuban(true, vibrer);
      setRecuRuban({ texte: afficherMesure(mm, uniteDefaut), ok: true, detail: `Dans la boîte de réception (${boite.boite.file.length + 1}). Placez-la ensuite d'un toucher.` });
      return;
    }
    const cible = cibleRubanRef.current;
    if (!ecouteTableauRef.current || !cible || !longueur || mm === null) {
      journaliser("libre", mm, texte, source, suiteLibre, direct);
      signalRuban(false, vibrer);
      setRecuRuban({
        texte: texte.slice(0, 14), ok: false,
        detail: !ecouteTableauRef.current ? "Mesure gardée au journal : fermez la feuille ouverte pour poser les mesures."
          : !cible ? "Tout est déjà mesuré : choisissez la mesure à reprendre avec les flèches."
          : "Mesure gardée au journal : ce genre ne se pose pas encore sur le croquis.",
      });
      return;
    }
    poserPriseRuban(cible, mm, {
      unite: unitesRef.current[cible] ?? uniteDefaut, changerUnite: false, texteBrut: texte, source, direct,
      complement: `${m.source === "LASER" ? " · laser" : ""}${m.reference === "ARRIERE" ? " · depuis l'arrière" : ""}`,
    });
  };
  /** Mesures de la MÉMOIRE de l'outil (synchro) : jamais posées toutes seules, elles vont dans la boîte de réception. */
  const recevoirMemoire = (lot: MesureOutil[]) => {
    const pourBoite: unknown[] = [];
    for (const r of lot) {
      const { mm, direct } = entreeDirecte(r.mesure, r.infos.identifiant, false);
      const texte = decrireMesure(r.mesure).principal.slice(0, 80);
      journaliser("boite:memoire", mm, texte, r.mesure.source, "RETENUE", direct);
      if (GENRES_LONGUEUR.includes(r.mesure.genre) && mm !== null)
        pourBoite.push({ id: `${r.infos.identifiant}:${direct.mesureUuid}`, mm, source: "MEMOIRE", recueLe: r.recueLe, groupe: String(r.mesure.groupe + 1), lettre: r.mesure.lettre, texteBrut: texte });
    }
    if (!pourBoite.length) return;
    const a = boite.ajouterMesures(pourBoite);
    if (a.ajoutees) toast.success(`${a.ajoutees} mesure${a.ajoutees > 1 ? "s" : ""} de la mémoire de l'outil dans la boîte de réception.`);
  };
  // Journal resté sur l'appareil (réseau coupé) : renvoyé à l'ouverture et au retour du réseau.
  useEffect(() => {
    const f = () => void envoyerJournal(ficheId, refMurActuelle);
    f();
    window.addEventListener("online", f);
    return () => window.removeEventListener("online", f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ficheId]);

  // ── Murs en biais et diagonales ─────────────────────────────────────────────────────────────
  const couperLeCoin = async (i: number) => {
    const n = fiche.murs.length;
    const voisins = [fiche.murs[(i - 1 + n) % n], fiche.murs[i]];
    const pertes = voisins.filter((m) => m.longueur.mm !== null).map((m) => `• ${nomMur(m, fiche.murs.indexOf(m))} raccourcit : sa mesure (${texteMesure(m.longueur, m.ref)}) est effacée, à reprendre.`);
    if (pertes.length && !(await confirmer(`Couper ce coin par un mur en biais ?\n\n${pertes.join("\n")}`))) return;
    const r = couperCoin(fiche, dessin, i, nouvelleRef);
    if (!r) { toast.error("Ce coin touche déjà un mur en biais : impossible de le couper."); return; }
    setDessin(r.dessin);
    modifier(() => r.fiche);
    setMode("normal");
    toast.success("Mur en biais ajouté. Mesurez-le, ainsi que ses deux voisins : son angle se calcule tout seul.");
  };
  const retirerLeBiais = async (ref: string) => {
    if (!(await confirmer("Retirer ce mur en biais ? Ses deux voisins se rejoignent de nouveau en un coin : leurs mesures sont à reprendre, ses ouvertures sont détachées."))) return;
    const r = retirerBiais(fiche, dessin, ref);
    if (!r) { toast.error("Impossible de retirer ce mur."); return; }
    setMurOuvert(null);
    setDessin(r.dessin);
    modifier(() => r.fiche);
  };
  const ajouterDiagonale = (de: number, a: number) => {
    const d = nouvelleDiagonale(fiche, Math.min(de, a), Math.max(de, a), nouvelleRef());
    setCoinDiag(null);
    if (!d) { toast.error("Choisissez deux coins qui ne se suivent pas, pas encore reliés par une diagonale."); return; }
    modifier((f) => ({ ...f, controles: [...(f.controles ?? []), d] }));
    setMode("normal");
    if (rubanPret) setCibleRuban(cleDiag(d.ref));
    else setClavier({ cible: cleDiag(d.ref) });
  };

  // ── Relevé guidé (lot D) : viser une cible de la liste de contrôle ───────────────────────────
  const viserControle = (c: CibleControle) => {
    setGuide(null);
    const cle = cleCroquis(c); // plafond, plafondbas, sol:ecart, <ref du mur>, hmur:<ref>
    if (cle) {
      if (rubanPret && ciblesRuban.some((x) => x.cle === cle)) setCibleRuban(cle);
      else setClavier({ cible: cle });
      return;
    }
    if (c.sorte === "diagonale") {
      if (calcul?.prochaine) ajouterDiagonale(calcul.prochaine.de, calcul.prochaine.a);
      else { setCoinDiag(null); setMode("diagonale"); }
      return;
    }
    if (c.sorte === "element") {
      const e = fiche.elements.find((x) => x.ref === c.ref);
      if (e) setElementOuvert({ element: e, nouveau: false });
      return;
    }
    if (c.sorte === "nouvelElement") {
      toast.info(`Touchez le « + » du mur où se trouve : ${c.nom ?? CATALOGUE_ELEMENTS[c.type].libelle}.`);
      return;
    }
    if (c.sorte === "photo") prendrePhoto(PIECE);
  };

  // ── Vérifications (lot F) ────────────────────────────────────────────────────────────────────
  const noteVerif = useMemo(() => rapportVerifications(fiche), [fiche]);
  const montrerCible = (cible: string) => {
    setVerifOuvert(null);
    if (cible.startsWith("mur:")) { setMurMontre(cible.slice(4)); return; }
    if (cible.startsWith("element:")) {
      const e = fiche.elements.find((x) => x.ref === cible.slice(8));
      if (e) setElementOuvert({ element: e, nouveau: false });
      return;
    }
    document.querySelector("[data-colonne-plan]")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // ── Méthodes de relevé avancées (lot E) ────────────────────────────────────────────────────
  /** Nouveaux murs venus d'une méthode (deux stations, plan importé) : remplace le contour, comme « Tout redessiner ». */
  const appliquerMursReleves = async (murs: MurReleve[], o: { capFixe: boolean; etat: "CONFIRMEE" | "ESTIMEE" }, quoi: string): Promise<string[] | null> => {
    if (aVariantes) { toast.error("Cette fiche a des variantes : changez sa forme dans l'éditeur."); return null; }
    if (murs.length > 40) { toast.error("Plus de 40 murs : impossible."); return null; }
    if (aDesDonnees && !(await confirmer(`Remplacer les ${fiche.murs.length} murs par les ${murs.length} murs ${quoi} ? Un mur gardé au même rang et dans la même direction garde ses photos et ses ouvertures ; les autres ouvertures sont détachées (à replacer), leurs photos restent dans les Fichiers.`))) return null;
    const nouveaux = versMursSaisie(murs, ficheRef.current.murs, nouvelleRef, o);
    const gardes = new Set(nouveaux.map((m) => m.ref));
    const disparus = ficheRef.current.murs.filter((m) => !gardes.has(m.ref)).map((m) => m.ref);
    setDessin(dessinDesMurs(nouveaux));
    modifier((f) => remplacerMurs(f, nouveaux));
    if (disparus.length) void renommerMur(ficheId, Object.fromEntries(disparus.map((x) => [x, PIECE]))).then(rafraichirFile);
    setCoins([]);
    setMode("normal");
    setMethode(null);
    return nouveaux.map((m) => m.ref);
  };
  const finirStations = async (r: ResultatMethodeStations) => {
    // Angles RELEVÉS (capFixe) : le moteur les respecte ; longueurs confirmées (calculées des distances au laser).
    if (await appliquerMursReleves(r.murs, { capFixe: true, etat: "CONFIRMEE" }, "relevés par deux stations"))
      toast.success(`${r.murs.length} murs posés. ${r.surplus ? `Vérifiés par ${r.surplus} mesure(s) de plus.` : "Ajoutez une distance de contrôle ou une diagonale pour les vérifier."}`);
  };
  const finirPlan = async (r: ResultatMethodePlan) => {
    // Cotes DU PLAN : ESTIMEE (pas mesurées sur place) ; angles non relevés (le moteur peut les ajuster).
    const refs = await appliquerMursReleves(r.murs, { capFixe: false, etat: "ESTIMEE" }, "tracés sur le plan");
    if (!refs) return;
    garderCotesPlan(ficheId, Object.fromEntries(refs.map((ref, i) => [ref, r.murs[i].longueurMm])));
    toast.success(`${refs.length} murs tracés d'après le plan (estimés). Vérifiez-les au ruban.`);
  };
  const finirDecalages = (r: ResultatMethodeDecalages) => {
    if (r.genre === "arc") {
      modifier((f) => appliquerArc(f, r.murRef, r));
      toast.success(`Mur courbe : corde ${afficherMesure(Math.round(r.cordeMm), uniteDefaut)}, flèche ${afficherMesure(Math.abs(Math.round(r.flecheMm)), uniteDefaut)}.`);
    } else {
      if (aVariantes) { toast.error("Cette fiche a des variantes : changez sa forme dans l'éditeur."); return; }
      const f2 = remplacerMurParSegments(ficheRef.current, r.murRef, r.segments, nouvelleRef);
      if (!f2) { toast.error("Ce mur n'existe plus."); return; }
      if (f2.murs.length > 40) { toast.error("Plus de 40 murs : choisissez une tolérance plus grande."); return; }
      setDessin((d) => ({ ...d, ...dessinDesMurs(f2.murs.filter((m) => !(m.ref in d))) }));
      modifier(() => f2);
      toast.success(`Mur remplacé par ${r.segments.length} segments droits.`);
    }
    setMethode(null);
  };
  /** Prise d'une méthode au journal ; une mesure du Bluetooth direct garde son détail exact. */
  const journaliserMethode = (quoi: string, p: { mm: number; texteBrut: string | null; source: SourceMesurePrise }) => {
    const d = directEnAttente.current;
    const direct = d && d.mm === p.mm ? d.direct : null;
    if (direct) directEnAttente.current = null;
    journaliser(quoi, p.mm, p.texteBrut, p.source, "RETENUE", direct);
  };
  const poserDepuisBoite = (a: ActionPlacement) => {
    poserMesure(a.cible, { mm: a.mm, etat: "CONFIRMEE" });
    journaliser(a.cible, a.mm, `boite:${a.mesure.id}`, a.mesure.source === "LASER" ? "LASER" : a.mesure.source === "DOIGT" ? "DOIGT" : "RUBAN", "RETENUE");
    toast.success(`${nomCible(ficheRef.current, a.cible)} : ${afficherMesure(a.mm, uniteDefaut)}`);
  };
  /** Mesure choisie dans la boîte → posée sur la cible touchée. */
  const placerDepuisBoite = (cible: string) => {
    const a = boite.placerSur(cible, mesureDe(ficheRef.current, cible)?.mm ?? null);
    if (a) poserDepuisBoite(a);
  };
  const defaireDepuisBoite = (d: Defaire) => {
    if (d.genre !== "placee") return;
    poserMesure(d.cible, d.avantMm === null ? NON_MESUREE : { mm: d.avantMm, etat: "CONFIRMEE" });
    journaliser(d.cible, d.mesure.mm, `boite:${d.mesure.id}`, "DOIGT", "ANNULEE");
  };
  const ciblesBoite = ciblesRuban.map((c) => {
    const i = fiche.murs.findIndex((m) => m.ref === c.cle);
    const m = mesureDe(fiche, c.cle);
    return {
      cle: c.cle,
      mesuree: c.mesuree,
      libelle: nomCible(fiche, c.cle),
      valeurMm: m?.mm ?? null,
      // Valeur attendue : cote estimée (plan importé) ou longueur déduite par le moteur.
      estimeMm: m?.etat === "ESTIMEE" ? m.mm : i >= 0 && calcul && fiche.murs[i].longueur.mm === null ? Math.round(calcul.longueurs[i]) : null,
    };
  });
  /** Mesure poussée au panneau `cle` (Bluetooth direct), sinon rien. */
  const mesurePour = (cle: string) => (mesurePanneau?.pour === cle ? mesurePanneau : null);

  // ── Voix (lot I) ─────────────────────────────────────────────────────────────────────────────
  const surVoix = (c: CommandeVoix, texte: string) => {
    const fi = ficheRef.current;
    switch (c.type) {
      case "suivant": case "precedent":
        setCibleRuban(cibleVoisine(ciblesRubanRef.current, cibleRubanRef.current, c.type === "suivant" ? 1 : -1)); break;
      case "annuler": if (derniereRuban) annulerRuban(); else toast("Rien à annuler au ruban."); break;
      case "refaire": toast("« Refaire » : utilisez le bouton de l'écran."); break;
      case "cible": {
        const cle = cleCibleVoix(fi, c.cible);
        if (!cle) { toast.error("Cette cible n'existe pas dans la pièce."); break; }
        if (rubanPret && ciblesRubanRef.current.some((x) => x.cle === cle)) setCibleRuban(cle);
        else setClavier({ cible: cle }); // hmur:, epmur:, sol:ecart… : pas dans le tour du ruban → pavé
        break;
      }
      case "element": {
        const murRef = murDeCommande(fi, c.murNumero, cibleRubanRef.current);
        if (!elementPermis(c.genre, fi.type)) { toast.error("Cet élément n'est pas prévu pour ce type de pièce."); break; }
        if (!murRef) { toast.error("Dites le mur : « fenêtre mur 2 »."); break; }
        setElementOuvert({ element: nouvelElement(nouvelleRef(), c.genre, murRef), nouveau: true });
        break;
      }
      case "mesure": {
        if (!rafaleRef.current && !cibleRubanRef.current) { toast.error("Choisissez d'abord la cible (« mur 3 »)."); break; }
        // Même chemin qu'une frappe du ruban (comparaison, moyenne, journal, avance) ; source notée « DOIGT ».
        recevoirRuban({ brut: `${c.mm}mm`, appareil: false });
        break;
      }
      case "note": modifier((f) => ({ ...f, notes: [f.notes, c.texte].filter(Boolean).join("\n").slice(0, 4000) })); toast.success("Note ajoutée."); break;
      default: toast.error(c.texte ? `Pas compris : « ${texte} »` : "Rien entendu.");
    }
  };

  // ── Ouvertures et armoires ─────────────────────────────────────────────────────────────────
  const ouvrirNouvelElement = (murRef: string, quoi: Famille) => {
    const genre = GENRES_FAMILLE[quoi].find((g) => elementPermis(g, fiche.type));
    if (!genre) { toast.error(`Pas d'armoire prévue pour une pièce de type « ${libelleTypePiece(fiche.type)} ».`); return; }
    setMurOuvert(null);
    setElementOuvert({ element: nouvelElement(nouvelleRef(), genre, murRef), nouveau: true });
  };
  const enregistrerElement = (e: ElementSaisie) => {
    modifier((f) => ({ ...f, elements: f.elements.some((x) => x.ref === e.ref) ? f.elements.map((x) => (x.ref === e.ref ? e : x)) : [...f.elements, e] }));
    setElementOuvert(null);
  };
  const retirerElement = (ref: string) => {
    modifier((f) => ({ ...f, elements: f.elements.filter((x) => x.ref !== ref).map((x) => (x.referenceRef === ref ? { ...x, referenceRef: null, relation: null } : x)) }));
    setElementOuvert(null);
  };

  // ── Correction de la forme (coins) ─────────────────────────────────────────────────────────
  const entrerForme = () => {
    if (aVariantes) { toast.error("Cette fiche a des variantes : changez sa forme dans l'éditeur."); return; }
    if (fiche.murs.some((m) => estEnBiais(m))) { toast.error("Retirez d'abord les murs en biais (touchez le « + » du mur), corrigez la forme, puis recoupez les coins."); return; }
    avantForme.current = { fiche, dessin };
    setMode("forme");
  };
  const annulerForme = () => {
    const a = avantForme.current;
    if (a) { setDessin(a.dessin); modifier(() => a.fiche); }
    avantForme.current = null;
    setMode("normal");
  };
  /** Nouvelle forme (repère du dessin) : les murs inchangés gardent tout ; avertit avant toute perte. */
  const appliquerCorrection = async (nouveau: Pt[]) => {
    const anciens = fiche.murs.map((m, i) => ({ ref: m.ref, a: coinsGeo[i], b: coinsGeo[(i + 1) % coinsGeo.length] }));
    const nv = nouveau.map((a, i) => ({ a, b: nouveau[(i + 1) % nouveau.length] }));
    const r = reassocierMurs(anciens, nv);
    const parRef = new Map(fiche.murs.map((m, i) => [m.ref, { m, i }]));
    const pertes: string[] = [];
    for (const ref of r.disparus) {
      const { m, i } = parRef.get(ref)!;
      const quoi = [
        m.longueur.mm !== null && `sa mesure (${texteMesure(m.longueur, m.ref)})`,
        photosDe(ref) > 0 && `${photosDe(ref)} photo${photosDe(ref) > 1 ? "s" : ""} (gardée${photosDe(ref) > 1 ? "s" : ""} dans les Fichiers)`,
        elementsDe(ref).length > 0 && `${elementsDe(ref).length} ouverture(s)/armoire(s) (détachée(s), à replacer)`,
        m.note && "sa note",
      ].filter(Boolean);
      if (quoi.length) pertes.push(`• ${nomMur(m, i)} disparaît : ${quoi.join(", ")}.`);
    }
    r.refs.forEach((ref, i) => {
      if (!ref || r.inchange[i]) return;
      const { m, i: j } = parRef.get(ref)!;
      if (m.longueur.mm !== null) pertes.push(`• ${nomMur(m, j)} change de longueur : sa mesure (${texteMesure(m.longueur, m.ref)}) est effacée, à reprendre.`);
    });
    if (pertes.length && !(await confirmer(`Corriger la forme ?\n\n${pertes.join("\n")}`))) return;
    const murs0 = mursDepuisContour(nouveau);
    const murs: MurSaisie[] = murs0.map((n, i) => {
      const ancien = r.refs[i] ? parRef.get(r.refs[i]!)!.m : null;
      return {
        ref: r.refs[i] ?? nouvelleRef(),
        direction: n.direction,
        longueur: ancien && r.inchange[i] ? ancien.longueur : NON_MESUREE,
        nom: ancien?.nom ?? null,
        note: ancien?.note ?? null,
        cap: null,
      };
    });
    const disparus = new Set(r.disparus);
    setDessin(Object.fromEntries(murs.map((m, i) => [m.ref, murs0[i].longueurDessin])));
    modifier((f) => ({ ...f, murs, elements: f.elements.map((e) => (e.murRef && disparus.has(e.murRef) ? detacher(e) : e)), controles: (f.controles ?? []).filter((c) => !disparus.has(c.deMurRef) && !disparus.has(c.aMurRef)) }));
    // Photos encore sur l'appareil d'un mur disparu : envoyées comme photos de la pièce (jamais perdues).
    if (r.disparus.length) void renommerMur(ficheId, Object.fromEntries(r.disparus.map((x) => [x, PIECE]))).then(rafraichirFile);
  };

  // ── Pièces de la visite ─────────────────────────────────────────────────────────────────────
  const allerA = async (href: string) => {
    await envoyer();
    router.push(href);
  };
  const pieceSuivante = async (type: TypePiece, nom: string) => {
    await envoyer();
    const r = await creerCroquis({ type, nom, ...rattachement }).catch(() => null);
    if (!r?.ok || !r.id) { toast.error(r?.error ?? "Pas de connexion : la nouvelle pièce se crée avec le réseau. Cette pièce-ci reste gardée sur le téléphone."); return; }
    setChoixType(null);
    router.push(`/fiches/${r.id}/croquis`);
  };
  const changerType = (t: TypePiece) => {
    const horsType = fiche.elements.filter((e) => !elementPermis(e.type, t));
    if (horsType.length) {
      toast.error(`Impossible : « ${CATALOGUE_ELEMENTS[horsType[0].type].libelle} » n'existe pas pour une pièce de type « ${libelleTypePiece(t)} ». Retirez-le d'abord.`);
      return;
    }
    modifier((f) => ({ ...f, type: t }));
    setChoixType(null);
  };

  const enAttenteTotal = enAttente.length;
  const indicateur = (() => {
    if (sauvegarde.statut === "bloque") return { icone: <X className="h-4 w-4" />, texte: sauvegarde.message, ton: "danger" as const };
    if (!enLigne || sauvegarde.statut === "hors_ligne")
      return { icone: <CloudOff className="h-4 w-4" />, texte: `Hors ligne : gardé sur ce téléphone${enAttenteTotal ? `, ${enAttenteTotal} photo${enAttenteTotal > 1 ? "s" : ""} en attente` : ""}. Envoi dès que le réseau revient.`, ton: "attente" as const };
    if (sauvegarde.statut === "envoi" || sauvegarde.statut === "en_attente" || enAttenteTotal)
      return { icone: <Loader2 className="h-4 w-4 animate-spin" />, texte: enAttenteTotal ? `Envoi de ${enAttenteTotal} photo${enAttenteTotal > 1 ? "s" : ""}…` : "Enregistrement…", ton: "neutre" as const };
    return { icone: <Check className="h-4 w-4" />, texte: sauvegarde.le ? `Enregistré à ${heureFr(sauvegarde.le)}` : "Enregistré", ton: "ok" as const };
  })();

  const murDuClavier = clavier && !clavier.cible.startsWith("plafond") && !clavier.cible.includes(":") ? fiche.murs.findIndex((m) => m.ref === clavier.cible) : -1;
  const murSheet = murOuvert ? fiche.murs.findIndex((m) => m.ref === murOuvert) : -1;
  const photosPiece = photosServeur.filter((p) => p.murId === PIECE);
  const attentePiece = enAttente.filter((p) => p.murRef === PIECE);
  const coinsAffiches = mode === "forme" && glisse ? deplacerCoinBrut(coinsGeo, glisse.i, glisse.p) : coinsGeo;

  return (
    <ZoneChantier reglages={chantier.reglages}>
    <div className="mx-auto flex max-w-xl flex-col gap-3 pb-28 md:max-w-2xl lg:grid lg:max-w-none lg:grid-flow-dense lg:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)] lg:items-start lg:gap-4 lg:pb-8" data-tableau-blanc>
      {retour && (
        <Link href={retour.href} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground lg:col-span-2">
          <ArrowLeft className="h-4 w-4" /> {retour.label}
        </Link>
      )}

      {/* Pièces de la même visite : y revenir d'un toucher. */}
      {pieces.length > 1 && (
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:col-span-2" data-liste-pieces>
          {pieces.map((p) => (
            <button key={p.id} type="button" data-piece={p.id} aria-current={p.id === ficheId ? "page" : undefined}
              onClick={() => (p.id === ficheId ? undefined : void allerA(`/fiches/${p.id}/croquis`))}
              className={cn("shrink-0 rounded-full border px-3 py-1.5 text-left text-sm", p.id === ficheId ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
              <span className="font-medium">{p.id === ficheId ? fiche.nom || p.nom : p.nom}</span>
              <span className={cn("ml-1 text-xs tabular-nums", p.id === ficheId ? "opacity-80" : "text-muted-foreground")}>
                {p.id === ficheId ? `${fiche.murs.filter((m) => m.longueur.mm !== null).length}/${fiche.murs.length}` : `${p.mesures}/${p.murs}`}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Relevé à deux en direct et file hors ligne (lot I) */}
      <Presence presents={directReleve.presents} connecte={directReleve.connecte} conflits={directReleve.conflits} className="lg:col-span-2" />
      <EtatReseau enLigne={horsLigne.enLigne} phrase={horsLigne.phrase} enAttente={horsLigne.enAttente} envoiEnCours={horsLigne.envoiEnCours}
        persistant={horsLigne.persistant} abandonnes={horsLigne.abandonnes} surReessayer={() => { void horsLigne.viderMaintenant(); planifier(0); void viderFile(); }}
        surOublier={(cle) => void horsLigne.oublier(cle)} className="lg:col-span-2" />

      {/* Pièce : nom, type, plafond, photos d'ensemble */}
      <div className="space-y-2 rounded-lg border bg-card p-3 lg:col-start-2" data-carte-piece>
        <div className="flex items-center gap-2">
          <PencilRuler className="h-5 w-5 shrink-0 text-primary" />
          <Input aria-label="Nom de la pièce" data-nom-piece className="h-11 text-base font-semibold" value={fiche.nom} maxLength={120}
            onChange={(e) => modifier((f) => ({ ...f, nom: e.target.value }))} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" data-type-bouton={fiche.type} onClick={() => setChoixType("piece")}
            className="flex h-12 items-center justify-between rounded-md border px-3 text-left">
            <span className="text-sm text-muted-foreground">Type</span>
            <span className="flex items-center gap-1 font-semibold">{libelleTypePiece(fiche.type)}<ChevronDown className="h-4 w-4" /></span>
          </button>
          <button type="button" data-bouton-plafond onClick={() => (boite.choisie ? placerDepuisBoite("plafond") : rubanPret ? setCibleRuban("plafond") : fiche.plafond && fiche.plafond.forme !== "PLAT" ? setPlafondOuvert(true) : setClavier({ cible: "plafond" }))}
            className={cn("flex h-12 items-center justify-between rounded-md border px-3 text-left", rubanPret && cibleRuban === "plafond" && "border-2 border-primary bg-primary/10")}>
            <span className="text-sm text-muted-foreground">Plafond</span>
            <span className={cn("font-semibold tabular-nums", fiche.hauteurPlafond.mm === null && "text-warning")}>
              {fiche.plafond && fiche.plafond.forme !== "PLAT" ? `${texteMesure(fiche.plafond.bas, "plafondbas") ?? "?"} à ${texteMesure(fiche.hauteurPlafond, "plafond") ?? "?"}` : texteMesure(fiche.hauteurPlafond, "plafond") ?? "+ mesure"}
            </span>
          </button>
        </div>
        <button type="button" data-forme-plafond onClick={() => setPlafondOuvert(true)} className="flex min-h-11 w-full items-center justify-between rounded-md border border-dashed px-3 text-left text-sm">
          <span className="text-muted-foreground">Forme du plafond</span>
          <span className="flex items-center gap-1 font-medium">{LIBELLE_PLAFOND[fiche.plafond?.forme ?? "PLAT"]}<ChevronDown className="h-4 w-4" /></span>
        </button>
        <button type="button" data-plancher-niveau onClick={() => setClavier({ cible: CIBLE_PLANCHER })} className="flex min-h-11 w-full items-center justify-between rounded-md border border-dashed px-3 text-left text-sm">
          <span className="text-muted-foreground">Plancher hors niveau</span>
          <span className="font-medium tabular-nums">{fiche.plancherEcartMm == null ? "pas vérifié" : fiche.plancherEcartMm === 0 ? "de niveau" : texteMesure({ mm: fiche.plancherEcartMm, etat: "CONFIRMEE" }, CIBLE_PLANCHER)}</span>
        </button>
        {!ruban && (
          <Button type="button" variant="outline" className="h-14 w-full text-base" data-ruban-demarrer disabled={mode !== "normal" || fiche.murs.length === 0} onClick={() => basculerRuban(true)}>
            <Radio className="h-5 w-5" /> Mesurer au ruban Bluetooth
          </Button>
        )}
        {/* Outils du relevé (lots D, E, F, I) : un seul bloc repliable, ouvert par défaut sur grand écran. */}
        <div className="rounded-md border" data-outils-releve={outilsOuverts ? "ouvert" : "replie"}>
          <button type="button" className="flex min-h-14 w-full items-center justify-between px-3 text-left font-semibold" aria-expanded={outilsOuverts} data-outils-basculer onClick={() => setOutilsOuverts((x) => !x)}>
            <span className="flex items-center gap-2"><Wrench className="h-5 w-5 text-primary" /> Outils du relevé</span>
            <ChevronDown className={cn("h-5 w-5 transition-transform", outilsOuverts && "rotate-180")} />
          </button>
          {outilsOuverts && (
            <div className="space-y-3 border-t p-2">
              <div className="space-y-1">
                <p className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Relever</p>
                <div className="grid grid-cols-2 gap-2" data-guide-boutons>
                  <Button type="button" variant="outline" className="h-14 text-base" data-guide-ouvrir="liste" disabled={mode !== "normal"} onClick={() => setGuide({ quoi: "liste" })}><ListChecks className="h-5 w-5" /> Liste de contrôle</Button>
                  <Button type="button" variant="outline" className="h-14 text-base" data-guide-ouvrir="rafale" disabled={mode !== "normal" || fiche.murs.length === 0} onClick={() => setGuide({ quoi: "rafale", murRef: null })}><DoorOpen className="h-5 w-5" /> Ouvertures en rafale</Button>
                  <Button type="button" variant="outline" className="h-14 text-base" data-guide-ouvrir="elevation" disabled={fiche.murs.length === 0} onClick={() => setGuide({ quoi: "elevation", murRef: null })}><Layers className="h-5 w-5" /> Élévations</Button>
                  <Button type="button" variant="outline" className="h-14 text-base" data-guide-ouvrir="demolition" onClick={() => setGuide({ quoi: "demolition" })}><Hammer className="h-5 w-5" /> À démolir</Button>
                  <Button type="button" variant="outline" className="col-span-2 h-14 text-base" data-guide-ouvrir="photo" disabled={photosServeur.length === 0} onClick={() => setGuide({ quoi: "photo", photoId: null })}><ScanLine className="h-5 w-5" /> Photos cotées</Button>
                </div>
              </div>
              <div className="space-y-1">
                <p className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Vérifier</p>
                <div className="grid grid-cols-2 gap-2" data-verif-boutons>
                  <Button type="button" variant="outline" className="col-span-2 h-14 text-base" data-bouton-verifications={noteVerif.ton} onClick={() => setVerifOuvert("rapport")}>
                    <ShieldCheck className="h-5 w-5" /> Vérifications · {noteVerif.note}/100{noteVerif.compte.corriger ? ` · ${noteVerif.compte.corriger} à corriger` : ""}
                  </Button>
                  <Button type="button" variant="outline" className="col-span-2 h-14 text-base" data-bouton-passage onClick={() => setVerifOuvert("passage")}>
                    <Ruler className="h-5 w-5" /> Est-ce que ça rentre ?
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <p className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Méthodes</p>
                <div className="grid grid-cols-2 gap-2" data-methodes>
                  <Button type="button" variant="outline" className="h-14 text-base" data-methode="stations" disabled={aVariantes || mode !== "normal"} onClick={() => setMethode("stations")}>
                    <Crosshair className="h-5 w-5" /> Deux stations
                  </Button>
                  <Button type="button" variant="outline" className="h-14 text-base" data-methode="decalages" disabled={fiche.murs.length < 3 || mode !== "normal"} onClick={() => { setMurDecalages(null); setMethode("decalages"); }}>
                    <Spline className="h-5 w-5" /> Mur courbe
                  </Button>
                  <Button type="button" variant="outline" className="h-14 text-base" data-methode="plan" disabled={aVariantes || mode !== "normal"} onClick={() => setMethode("plan")}>
                    <FileImage className="h-5 w-5" /> Plan importé
                  </Button>
                  <PastilleBoite nombre={boite.boite.file.length} rafale={rafale} surOuvrir={() => setTiroir(true)} />
                </div>
              </div>
              <div className="space-y-1">
                <p className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Chantier</p>
                <Button type="button" variant="outline" className="h-14 w-full text-base" data-ouvrir-reglages-chantier aria-expanded={reglagesOuverts} onClick={() => setReglagesOuverts((x) => !x)}>
                  <HardHat className="h-5 w-5" /> Réglages de chantier (écran, gants, soleil)
                </Button>
                {reglagesOuverts && <ReglagesChantierPanneau reglages={chantier.reglages} changer={chantier.changer} ecranTenu={chantier.ecranTenu} ecranPossible={chantier.ecranPossible} />}
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2" data-photos-piece={photosPiece.length + attentePiece.length}>
          <Button type="button" variant="outline" className="h-11 flex-1" data-photo-piece onClick={() => prendrePhoto(PIECE)}>
            <Camera className="h-4 w-4" /> Photo d&apos;ensemble
          </Button>
          <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label="Photos d'ensemble depuis la galerie" onClick={() => prendrePhoto(PIECE, true)}>
            <ImagePlus className="h-4 w-4" />
          </Button>
          {(photosPiece.length > 0 || attentePiece.length > 0) && (
            <div className="flex min-w-0 shrink gap-1 overflow-x-auto" data-vignettes-piece>
              {photosPiece.slice(-4).map((p) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={p.id} src={`/api/files/${p.id}?w=120`} alt="" className="h-11 w-11 shrink-0 rounded object-cover" />
              ))}
              {attentePiece.map((p) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={p.cle} src={p.url} alt="en attente" className="h-11 w-11 shrink-0 rounded object-cover opacity-60" />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Tableau blanc */}
      <div className="relative overflow-hidden rounded-lg border bg-white dark:bg-zinc-950 lg:sticky lg:top-4 lg:col-start-1 lg:row-span-3 lg:w-[min(100%,calc(100dvh-7rem))] lg:justify-self-center" data-colonne-plan>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${TAILLE} ${TAILLE}`}
          className={cn("block aspect-square w-full select-none", mode !== "normal" && "cursor-crosshair")}
          style={{ touchAction: mode !== "normal" ? "none" : "auto" }}
          data-libre={libre ? "oui" : "non"}
          onPointerDown={surAppui}
          onPointerMove={surDeplacement}
          onPointerUp={surRelache}
          onPointerCancel={() => { appui.current = null; setTrait(null); setGlisse(null); }}
          data-zone-dessin={mode === "dessin" ? "active" : mode === "forme" ? "forme" : mode === "ilot" ? "ilot" : mode === "biais" ? "biais" : mode === "diagonale" ? "diagonale" : "inactive"}
        >
          <defs>
            <pattern id="quadrillage" width="50" height="50" patternUnits="userSpaceOnUse">
              <path d="M 50 0 L 0 0 0 50" fill="none" stroke="currentColor" strokeWidth="1" className="text-zinc-200 dark:text-zinc-800" />
            </pattern>
            {/* Armoires EXISTANTES : hachures brunes, jamais la couleur des portes et fenêtres (bleu). */}
            <pattern id="hachures-existant" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="16" height="16" fill="#fdf3e7" />
              <line x1="0" y1="0" x2="0" y2="16" stroke="#9a5b13" strokeWidth="5" />
            </pattern>
          </defs>
          <rect width={TAILLE} height={TAILLE} fill="url(#quadrillage)" />

          {mode === "dessin" ? (
            <g>
              {coins.length > 1 && <polyline points={coins.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" className="stroke-zinc-900 dark:stroke-zinc-100" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />}
              {coins.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={i === 0 ? rayon() * 0.55 : 11} data-coin={i} strokeWidth="5"
                  className={i === 0 ? "fill-primary/15 stroke-primary" : "fill-zinc-900 dark:fill-zinc-100"} />
              ))}
              {trait && trait.length > 1 && <polyline points={trait.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" className="stroke-primary" strokeWidth="6" strokeOpacity="0.7" strokeLinecap="round" />}
            </g>
          ) : mode === "forme" ? (
            <g>
              <polygon points={coinsAffiches.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" className="stroke-zinc-900 dark:stroke-zinc-100" strokeWidth="9" strokeLinejoin="round" />
              {coinsAffiches.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={16 * px} data-forme-coin={i} className="fill-primary/20 stroke-primary" strokeWidth={4} />
              ))}
            </g>
          ) : geo && (
            <g>
              {/* Îlots existants : posés dans la pièce, mêmes hachures brunes « EXIST. » que les armoires */}
              {corresp && ilots.map((e) => {
                const { lx, ly } = encombrement(e);
                const x = e.x!.mm!, y = e.y!.mm!;
                const pts = [{ x, y }, { x: x + lx, y }, { x: x + lx, y: y + ly }, { x, y: y + ly }].map(corresp.versDessin);
                const cx = (pts[0].x + pts[2].x) / 2, cy = (pts[0].y + pts[2].y) / 2;
                const estimee = e.x!.etat !== "CONFIRMEE";
                return (
                  <g key={e.ref} data-element={e.ref} data-genre="ILOT" data-ilot={e.ref} onClick={() => setElementOuvert({ element: e, nouveau: false })} className="cursor-pointer">
                    <polygon points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="url(#hachures-existant)" stroke="#9a5b13" strokeWidth="4" strokeDasharray={estimee ? "12 8" : undefined} />
                    <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fontSize="22" fontWeight="800" fill="#7c4a0e" style={{ paintOrder: "stroke" }} stroke="#fdf3e7" strokeWidth="6">
                      <tspan x={cx} dy="-0.6em">ÎLOT</tspan><tspan x={cx} dy="1.2em">EXIST.</tspan>
                    </text>
                  </g>
                );
              })}
              {/* Armoires existantes (sous les murs) */}
              {fiche.elements.filter((e) => estArmoire(e.type) && e.murRef).map((e) => {
                const i = fiche.murs.findIndex((m) => m.ref === e.murRef);
                if (i < 0) return null;
                const { a, b } = segment(i);
                const s = segmentSurMur(e, fiche.murs[i].longueur.mm, CATALOGUE_ELEMENTS[e.type].largeurType);
                const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
                const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, n = { x: -u.y, y: u.x };
                const prof = Math.max(14, (e.profondeur.mm ?? CATALOGUE_ELEMENTS[e.type].profondeurType) * kDessin);
                const p0 = { x: a.x + (b.x - a.x) * s.t0, y: a.y + (b.y - a.y) * s.t0 }, p1 = { x: a.x + (b.x - a.x) * s.t1, y: a.y + (b.y - a.y) * s.t1 };
                const pts = [p0, p1, { x: p1.x + n.x * prof, y: p1.y + n.y * prof }, { x: p0.x + n.x * prof, y: p0.y + n.y * prof }];
                // Étiquette du haut près du mur, du bas plus loin : un bloc du haut posé sur un bloc du bas reste lisible.
                const f = e.type === "ARMOIRE_HAUTE" ? 0.3 : 0.72;
                const c = { x: (p0.x + p1.x) / 2 + n.x * prof * f, y: (p0.y + p1.y) / 2 + n.y * prof * f };
                const vertical = Math.abs(u.y) > 0.5;
                return (
                  <g key={e.ref} data-element={e.ref} data-genre={e.type} onClick={() => setElementOuvert({ element: e, nouveau: false })} className="cursor-pointer">
                    <polygon points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="url(#hachures-existant)" fillOpacity={e.type === "ARMOIRE_HAUTE" ? 0.55 : 1}
                      stroke="#9a5b13" strokeWidth="4" strokeDasharray={e.type === "ARMOIRE_HAUTE" || !s.aLEchelle ? "12 8" : undefined} />
                    <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" fontSize="22" fontWeight="800" fill="#7c4a0e"
                      transform={vertical ? `rotate(-90 ${c.x} ${c.y})` : undefined} style={{ paintOrder: "stroke" }} stroke="#fdf3e7" strokeWidth="6">
                      EXIST.
                    </text>
                  </g>
                );
              })}
              {fiche.murs.map((m, i) => {
                const { a, b } = segment(i);
                const mesure = m.longueur.mm !== null;
                return (
m.flecheMm ? (() => {
                    // Mur courbe : arc dont le sommet est à la flèche, côté extérieur si elle est positive (dessin : exagéré au besoin pour se voir).
                    const Lm = Math.hypot(b.x - a.x, b.y - a.y) || 1;
                    const ne = { x: (b.y - a.y) / Lm, y: -(b.x - a.x) / Lm };
                    const fl = Math.sign(m.flecheMm) * Math.max(10, Math.min(Lm / 2, Math.abs(m.flecheMm) * kDessin));
                    const som = { x: (a.x + b.x) / 2 + ne.x * fl * 2, y: (a.y + b.y) / 2 + ne.y * fl * 2 };
                    return                   <path key={m.ref} d={`M ${a.x} ${a.y} Q ${som.x} ${som.y} ${b.x} ${b.y}`} fill="none" data-mur-courbe="oui" data-mur-trait={m.ref} data-mesure={mesure ? "oui" : "non"} data-genre-mur={m.genre ?? "PLEIN"} data-statut-mur={m.statut ?? "EXISTANT"}
                    className={m.statut === "A_DEMOLIR" ? "stroke-destructive" : m.statut === "A_CONSTRUIRE" ? "stroke-success" : m.genre === "VITRE" ? "stroke-info" : mesure ? "stroke-zinc-900 dark:stroke-zinc-100" : "stroke-amber-600"}
                    strokeWidth={m.genre === "OUVERT" ? 3 : m.genre === "DEMI" || m.genre === "VITRE" || m.genre === "NAIN" ? 6 : mesure ? 10 : 8} strokeLinecap={m.genre === "OUVERT" || m.statut === "A_DEMOLIR" ? "butt" : "round"}
                    strokeDasharray={m.genre === "OUVERT" ? "6 10" : m.statut === "A_DEMOLIR" ? "22 12" : mesure ? undefined : "28 18"} />;
                  })() :                   <line key={m.ref} x1={a.x} y1={a.y} x2={b.x} y2={b.y} data-mur-trait={m.ref} data-mesure={mesure ? "oui" : "non"} data-genre-mur={m.genre ?? "PLEIN"} data-statut-mur={m.statut ?? "EXISTANT"}
                    className={m.statut === "A_DEMOLIR" ? "stroke-destructive" : m.statut === "A_CONSTRUIRE" ? "stroke-success" : m.genre === "VITRE" ? "stroke-info" : mesure ? "stroke-zinc-900 dark:stroke-zinc-100" : "stroke-amber-600"}
                    strokeWidth={m.genre === "OUVERT" ? 3 : m.genre === "DEMI" || m.genre === "VITRE" || m.genre === "NAIN" ? 6 : mesure ? 10 : 8} strokeLinecap={m.genre === "OUVERT" || m.statut === "A_DEMOLIR" ? "butt" : "round"}
                    strokeDasharray={m.genre === "OUVERT" ? "6 10" : m.statut === "A_DEMOLIR" ? "22 12" : mesure ? undefined : "28 18"} />
                );
              })}
              {/* Obstacles (gris plein : ça prend de la place) et services (pastille de couleur sur le mur) */}
              {fiche.elements.filter((e) => (estObstacle(e.type) || estService(e.type)) && e.murRef).map((e) => {
                const i = fiche.murs.findIndex((m) => m.ref === e.murRef);
                if (i < 0) return null;
                const { a, b } = segment(i);
                const s = segmentSurMur(e, fiche.murs[i].longueur.mm, CATALOGUE_ELEMENTS[e.type].largeurType);
                const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
                const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, n = { x: -u.y, y: u.x };
                const p0 = { x: a.x + (b.x - a.x) * s.t0, y: a.y + (b.y - a.y) * s.t0 }, p1 = { x: a.x + (b.x - a.x) * s.t1, y: a.y + (b.y - a.y) * s.t1 };
                const ouvrir = () => setElementOuvert({ element: e, nouveau: false });
                if (estService(e.type)) {
                  const c = { x: (p0.x + p1.x) / 2 + n.x * 20, y: (p0.y + p1.y) / 2 + n.y * 20 };
                  const eau = e.type === "PLOMBERIE" || e.type === "DRAIN", feu = e.type === "GAZ", air = e.type === "VENTILATION" || e.type === "RADIATEUR";
                  const coul = eau ? "#0369a1" : feu ? "#b45309" : air ? "#4b5563" : "#b91c1c";
                  const lettre = e.type === "PRISE_240" ? "240" : e.type === "PRISE" ? "P" : e.type === "INTERRUPTEUR" ? "I" : e.type === "PLOMBERIE" ? "E" : e.type === "DRAIN" ? "D" : e.type === "GAZ" ? "G" : e.type === "VENTILATION" ? "V" : "C";
                  return (
                    <g key={e.ref} data-element={e.ref} data-genre={e.type} onClick={ouvrir} className="cursor-pointer">
                      <circle cx={c.x} cy={c.y} r="19" fill="#ffffff" stroke={coul} strokeWidth="5" strokeDasharray={s.aLEchelle ? undefined : "6 5"} />
                      <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" fontSize={lettre.length > 1 ? 14 : 20} fontWeight="800" fill={coul}>{lettre}</text>
                      <circle cx={c.x} cy={c.y} r="32" fill="transparent" />
                    </g>
                  );
                }
                const prof = Math.max(14, (e.profondeur.mm ?? CATALOGUE_ELEMENTS[e.type].profondeurType) * kDessin);
                const pts = [p0, p1, { x: p1.x + n.x * prof, y: p1.y + n.y * prof }, { x: p0.x + n.x * prof, y: p0.y + n.y * prof }];
                const c = { x: (p0.x + p1.x) / 2 + n.x * prof / 2, y: (p0.y + p1.y) / 2 + n.y * prof / 2 };
                const enHaut = estAuPlafond(e.type);
                return (
                  <g key={e.ref} data-element={e.ref} data-genre={e.type} onClick={ouvrir} className="cursor-pointer">
                    <polygon points={pts.map((q) => `${q.x},${q.y}`).join(" ")} fill="#52525b" fillOpacity={enHaut ? 0.18 : e.type === "NICHE" ? 0.1 : 0.75} stroke="#27272a" strokeWidth="4" strokeDasharray={enHaut || !s.aLEchelle ? "12 8" : undefined} />
                    <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" fontSize="17" fontWeight="800" fill={enHaut || e.type === "NICHE" ? "#27272a" : "#ffffff"}
                      transform={Math.abs(u.y) > 0.5 ? `rotate(-90 ${c.x} ${c.y})` : undefined}>{CATALOGUE_ELEMENTS[e.type].court.toUpperCase()}</text>
                  </g>
                );
              })}
              {/* Ouvertures, à leur place sur le mur (bleu) */}
              {fiche.elements.filter((e) => estOuverture(e.type) && e.murRef).map((e) => {
                const i = fiche.murs.findIndex((m) => m.ref === e.murRef);
                if (i < 0) return null;
                const { a, b } = segment(i);
                const s = segmentSurMur(e, fiche.murs[i].longueur.mm, CATALOGUE_ELEMENTS[e.type].largeurType);
                const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
                const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, n = { x: -u.y, y: u.x };
                const p0 = { x: a.x + (b.x - a.x) * s.t0, y: a.y + (b.y - a.y) * s.t0 }, p1 = { x: a.x + (b.x - a.x) * s.t1, y: a.y + (b.y - a.y) * s.t1 };
                const w = Math.hypot(p1.x - p0.x, p1.y - p0.y);
                const tirets = s.aLEchelle ? undefined : "8 6";
                return (
                  <g key={e.ref} data-element={e.ref} data-genre={e.type} onClick={() => setElementOuvert({ element: e, nouveau: false })} className="cursor-pointer">
                    <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} className="stroke-white dark:stroke-zinc-950" strokeWidth="16" />
                    {e.type === "FENETRE" && (
                      <>
                        <line x1={p0.x - n.x * 7} y1={p0.y - n.y * 7} x2={p1.x - n.x * 7} y2={p1.y - n.y * 7} stroke="#0284c7" strokeWidth="4" strokeDasharray={tirets} />
                        <line x1={p0.x + n.x * 7} y1={p0.y + n.y * 7} x2={p1.x + n.x * 7} y2={p1.y + n.y * 7} stroke="#0284c7" strokeWidth="4" strokeDasharray={tirets} />
                        <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} stroke="#0284c7" strokeWidth="2" />
                      </>
                    )}
                    {e.type === "PORTE" && (
                      <>
                        <line x1={p0.x} y1={p0.y} x2={p0.x + n.x * w} y2={p0.y + n.y * w} stroke="#1d4ed8" strokeWidth="5" strokeDasharray={tirets} />
                        <path d={`M ${p0.x + n.x * w} ${p0.y + n.y * w} A ${w} ${w} 0 0 ${0} ${p1.x} ${p1.y}`} fill="none" stroke="#1d4ed8" strokeWidth="2.5" strokeDasharray="6 5" />
                      </>
                    )}
                    {e.type === "OUVERTURE" && (
                      <>
                        <line x1={p0.x - n.x * 12} y1={p0.y - n.y * 12} x2={p0.x + n.x * 12} y2={p0.y + n.y * 12} stroke="#1d4ed8" strokeWidth="5" />
                        <line x1={p1.x - n.x * 12} y1={p1.y - n.y * 12} x2={p1.x + n.x * 12} y2={p1.y + n.y * 12} stroke="#1d4ed8" strokeWidth="5" />
                      </>
                    )}
                    {/* zone de toucher plus large */}
                    <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y} stroke="transparent" strokeWidth="40" />
                  </g>
                );
              })}
              {/* Diagonales : trait fin en pointillé (rose et épais pour celle que le ruban attend). */}
              {controles.map((c) => {
                const i = rangMur(c.deMurRef), j = rangMur(c.aMurRef);
                if (i < 0 || j < 0) return null;
                const vise = rubanPret && cibleRuban === cleDiag(c.ref);
                return <line key={c.ref} data-diagonale={c.ref} x1={geo[i].x} y1={geo[i].y} x2={geo[j].x} y2={geo[j].y} className={vise ? "stroke-primary" : c.longueur.mm === null ? "stroke-warning" : "stroke-info"} strokeWidth={vise ? 14 : 4} strokeDasharray="14 10" strokeLinecap="round" pointerEvents="none" />;
              })}
              {/* Choix d'un coin (mur en biais, diagonale) : coins numérotés, gros ronds à toucher. */}
              {(mode === "biais" || mode === "diagonale") && coinsGeo.map((p, i) => (
                <g key={i} data-coin-choix={i} pointerEvents="none">
                  <circle cx={p.x} cy={p.y} r={22 * px} className={coinDiag === i ? "fill-primary stroke-primary" : "fill-primary/20 stroke-primary"} strokeWidth={4} />
                  <text x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central" fontSize={22 * px} fontWeight="800" className={coinDiag === i ? "fill-primary-foreground" : "fill-primary"}>{i + 1}</text>
                </g>
              ))}
              {/* Relevé au ruban : le mur à mesurer en gros trait rose. */}
              {rubanPret && cibleRuban && !cibleRuban.startsWith("plafond") && !cibleRuban.startsWith("diag:") && (() => {
                const i = fiche.murs.findIndex((m) => m.ref === cibleRuban);
                return i >= 0 && geo[i + 1] ? <line data-ruban-mur={cibleRuban} x1={geo[i].x} y1={geo[i].y} x2={geo[i + 1].x} y2={geo[i + 1].y} className="stroke-primary" strokeWidth="18" strokeLinecap="round" strokeOpacity="0.85" pointerEvents="none" /> : null;
              })()}
              {/* Vérifications (lot F) : le mur montré depuis le rapport. */}
              {murMontre && (() => {
                const i = fiche.murs.findIndex((m) => m.ref === murMontre);
                return i >= 0 && geo[i + 1] ? <line data-mur-montre={murMontre} x1={geo[i].x} y1={geo[i].y} x2={geo[i + 1].x} y2={geo[i + 1].y} className="stroke-warning animate-pulse" strokeWidth="20" strokeLinecap="round" strokeOpacity="0.85" pointerEvents="none" /> : null;
              })()}
              {/* Contour qui ne se referme pas (mesures entrées) : l'écart en pointillé rouge. */}
              {ecart && (ecart.estOuest > 0 || ecart.nordSud > 0) && (
                <line x1={geo[geo.length - 1].x} y1={geo[geo.length - 1].y} x2={geo[0].x} y2={geo[0].y} stroke="#dc2626" strokeWidth="5" strokeDasharray="10 10" />
              )}
            </g>
          )}
        </svg>

        {/* Longueur de chaque mur écrite LE LONG du mur, à l'extérieur ; la toucher rouvre le pavé. */}
        {mode === "normal" && etiquettes && fiche.murs.map((m, i) => {
          const { c, vertical } = etiquettes[i];
          const t = texteMesure(m.longueur, m.ref);
          const nb = photosDe(m.ref);
          return (
            <button key={m.ref} type="button" data-etiquette-mur={m.ref} onClick={() => (boite.choisie ? placerDepuisBoite(m.ref) : rubanPret ? setCibleRuban(m.ref) : setClavier({ cible: m.ref }))}
              aria-label={`${nomMur(m, i)} : ${t ?? "à mesurer"}`}
              style={{ left: `${c.x / 10}%`, top: `${c.y / 10}%`, transform: `translate(-50%, -50%)${vertical ? " rotate(-90deg)" : ""}` }}
              className={cn("absolute flex items-center gap-1 whitespace-nowrap rounded px-1 py-0.5 text-[13px] font-bold leading-none tabular-nums", rubanPret && cibleRuban === m.ref && "bg-primary px-2 py-1 text-base text-primary-foreground",
                t ? "text-zinc-900 dark:text-zinc-100" : "text-warning")}>
              <span className="text-xs font-semibold text-muted-foreground">{i + 1}</span>
              <span>{t ?? "à mesurer"}</span>
              {nb > 0 && <span data-nb-photos className="flex items-center text-xs font-semibold text-muted-foreground"><Camera className="h-3 w-3" />{nb}</span>}
            </button>
          );
        })}

        {/* Un seul petit « + » par mur, posé sur le mur. */}
        {mode === "normal" && plus && plus.map((pos, i) => {
          const m = fiche.murs[i];
          return (
            <button key={m.ref} type="button" data-plus-mur={m.ref} aria-label={`${nomMur(m, i)} : mesure, photo, ouverture, armoire`}
              onClick={() => (boite.choisie ? placerDepuisBoite(m.ref) : setMurOuvert(m.ref))}
              style={{ left: `${pos.x / 10}%`, top: `${pos.y / 10}%` }}
              className={cn("absolute flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 shadow-md",
                m.longueur.mm === null ? "border-warning bg-warning-doux text-warning" : "border-zinc-900 bg-white text-zinc-900 dark:border-zinc-100 dark:bg-zinc-900 dark:text-zinc-100")}>
              <Plus className="h-5 w-5" strokeWidth={3} />
            </button>
          );
        })}

        {boite.choisie && !tiroir && (
          <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-2 bg-primary p-2 text-primary-foreground" data-boite-attente>
            <span className="flex-1 text-base font-semibold">Touchez le mur où placer {afficherMesure(boite.boite.file.find((x) => x.id === boite.choisie)?.mm ?? 0, uniteDefaut)}</span>
            <Button type="button" variant="secondary" className="h-14" onClick={() => boite.choisir(null)}>Annuler</Button>
          </div>
        )}
        {mode === "dessin" && (
          <div className="pointer-events-none absolute inset-x-0 top-0 p-3 text-center text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {coins.length === 0 ? "Touchez les coins de la pièce un par un, ou tracez le contour d'un seul trait."
              : coins.length < 4 ? "Coin suivant… les murs se redressent tout seuls."
              : "Touchez le premier coin (rond rose) pour fermer la pièce."}
          </div>
        )}
        {mode === "ilot" && (
          <div className="border-t p-2 text-center text-sm font-medium text-zinc-700 dark:text-zinc-300" data-aide-ilot>
            Touchez l&apos;endroit de l&apos;îlot dans la pièce. Vous entrerez ensuite ses mesures et sa distance à deux murs.
          </div>
        )}
        {mode === "biais" && (
          <div className="border-t p-2 text-center text-base font-medium text-zinc-700 dark:text-zinc-300" data-aide-biais>
            Touchez le coin à couper : il devient un mur en biais (pan coupé, baie en angle).
          </div>
        )}
        {mode === "diagonale" && (
          <div className="border-t p-2 text-center text-base font-medium text-zinc-700 dark:text-zinc-300" data-aide-diagonale>
            {coinDiag === null ? "Touchez le premier coin de la diagonale." : `Coin ${coinDiag + 1} choisi : touchez le coin d'en face.`}
          </div>
        )}
        {mode === "forme" && (
          <div className="border-t p-2 text-center text-sm font-medium text-zinc-700 dark:text-zinc-300" data-aide-forme>
            Glissez un coin pour le déplacer. Touchez un coin pour le retirer, ou un mur pour y ajouter un décroché.
          </div>
        )}
      </div>

      {/* Commandes */}
      <div className="lg:col-start-2" data-colonne-commandes>
      {mode === "dessin" ? (
        <div className="grid grid-cols-3 gap-2">
          <Button type="button" variant="outline" className="h-12" data-annuler-mur disabled={coins.length === 0} onClick={() => setCoins((c) => c.slice(0, -1))}>
            <Undo2 className="h-4 w-4" /> Annuler
          </Button>
          <Button type="button" variant="outline" className="h-12" data-recommencer disabled={coins.length === 0} onClick={() => setCoins([])}>
            <RotateCcw className="h-4 w-4" /> Effacer
          </Button>
          <Button type="button" className="h-12" data-fermer-piece disabled={coins.length < 3} onClick={fermerMaintenant}>
            <Check className="h-4 w-4" /> Fermer
          </Button>
          {fiche.murs.length > 0 && (
            <Button type="button" variant="ghost" className="col-span-3" onClick={() => { setCoins([]); setMode("normal"); }}>Garder la forme d&apos;avant</Button>
          )}
          <Button type="button" variant="outline" className="col-span-3 h-14 text-base" data-methode="stations" disabled={aVariantes} onClick={() => setMethode("stations")}><Crosshair className="h-5 w-5" /> Relever par deux stations (laser)</Button>
          <Button type="button" variant="outline" className="col-span-3 h-14 text-base" data-methode="plan" disabled={aVariantes} onClick={() => setMethode("plan")}><FileImage className="h-5 w-5" /> Partir d&apos;un plan (image, PDF, DXF)</Button>
        </div>
      ) : mode === "ilot" ? (
        <Button type="button" variant="outline" className="h-12 w-full" data-annuler-ilot onClick={() => setMode("normal")}><X className="h-4 w-4" /> Annuler</Button>
      ) : mode === "biais" || mode === "diagonale" ? (
        <Button type="button" variant="outline" className="h-14 w-full text-base" data-annuler-choix-coin onClick={() => { setCoinDiag(null); setMode("normal"); }}><X className="h-5 w-5" /> Annuler</Button>
      ) : mode === "forme" ? (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-12" data-annuler-forme onClick={annulerForme}><Undo2 className="h-4 w-4" /> Annuler les corrections</Button>
          <Button type="button" className="h-12" data-forme-terminee onClick={() => { avantForme.current = null; setMode("normal"); }}><Check className="h-4 w-4" /> Terminé</Button>
        </div>
      ) : (
        <div className="space-y-2">
          {ecart && (
            <p data-ecart className={cn("rounded-md px-3 py-2 text-sm font-medium", ecart.estOuest || ecart.nordSud ? "bg-destructive-doux text-destructive" : "bg-success-doux text-success")}>
              {ecart.estOuest || ecart.nordSud
                ? [ecart.estOuest > 0 && `il manque ${afficherEcart(ecart.estOuest, uniteEcart)} pour fermer (est-ouest)`, ecart.nordSud > 0 && `il manque ${afficherEcart(ecart.nordSud, uniteEcart)} pour fermer (nord-sud)`].filter(Boolean).join(" ; ").replace(/^i/, "I") + ". Vérifiez les mesures : rien n'est corrigé tout seul."
                : "✓ Toutes les mesures sont entrées et le contour se referme."}
            </p>
          )}
          {/* Superficie et périmètre : seulement si le contour mesuré se referme (jamais un chiffre faux). */}
          {surfacesCourbes && (
            <dl className="grid grid-cols-3 gap-2 text-center" data-superficie>
              <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">Plancher</dt>
                <dd className="font-semibold tabular-nums">{nombre(surfacesCourbes.pi2)} pi²</dd><dd className="text-xs text-muted-foreground tabular-nums">{nombre(surfacesCourbes.m2, 2)} m²</dd></div>
              <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">Périmètre</dt>
                <dd className="font-semibold tabular-nums">{nombre(surfacesCourbes.perimetrePi)} pi lin.</dd><dd className="text-xs text-muted-foreground tabular-nums">{nombre(surfacesCourbes.perimetreM, 2)} m</dd></div>
              <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">Murs (brut)</dt>
                {surfacesCourbes.mursPi2 !== null
                  ? <><dd className="font-semibold tabular-nums">{nombre(surfacesCourbes.mursPi2, 0)} pi²</dd><dd className="text-xs text-muted-foreground tabular-nums">{nombre(surfacesCourbes.mursM2!, 1)} m²</dd></>
                  : <dd className="text-xs text-warning">entrez la hauteur du plafond</dd>}
              </div>
              <p className="col-span-3 text-xs text-muted-foreground">Murs : périmètre × hauteur du plafond, portes et fenêtres non retirées.</p>
            </dl>
          )}
          {!ecart && fiche.murs.length > 0 && (
            <p className="text-sm text-warning" data-reste-a-mesurer>
              {fiche.murs.filter((m) => m.longueur.mm === null).length} mur(s) à mesurer (en pointillé orange). Le dessin passe aux vraies proportions quand tout est mesuré.
            </p>
          )}
          {fiche.elements.some((e) => estArmoire(e.type) || e.type === "ILOT") && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground" data-legende-existant>
              <span className="inline-block h-3 w-5 rounded-sm border border-[#9a5b13]" style={{ background: "repeating-linear-gradient(45deg,#9a5b13 0 3px,#fdf3e7 3px 8px)" }} />
              Armoires et îlot EXISTANTS relevés sur place (pas des armoires neuves). Bleu : portes, fenêtres, ouvertures.
            </p>
          )}
          {/* Liste des murs : même chose que sur le dessin, en grand, utile quand des murs sont courts. */}
          <ul className="divide-y rounded-lg border" data-liste-murs>
            {fiche.murs.map((m, i) => {
              const t = texteMesure(m.longueur, m.ref);
              const nb = photosDe(m.ref);
              const els = elementsDe(m.ref);
              return (
                <li key={m.ref} data-mur-ligne={m.ref}>
                  <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left" onClick={() => (boite.choisie ? placerDepuisBoite(m.ref) : setMurOuvert(m.ref))}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{i + 1}. {nomMur(m, i)}</span>
                      <span className={cn("text-sm tabular-nums", t ? "text-muted-foreground" : "text-warning")}>
                        {t ? `${t} · confirmée` : "à mesurer"}{nb ? ` · ${nb} photo${nb > 1 ? "s" : ""}` : ""}
                        {els.length ? ` · ${els.map((e) => (estArmoire(e.type) ? "armoire" : LIBELLE_GENRE[e.type as Genre]?.toLowerCase() ?? CATALOGUE_ELEMENTS[e.type].libelle.toLowerCase())).join(", ")}` : ""}
                        {m.note ? " · note" : ""}
                      </span>
                    </span>
                    <Plus className="h-5 w-5 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              );
            })}
          </ul>
          {ilotPermis && (
            <Button type="button" variant="outline" className="h-12 w-full" data-bouton-ilot onClick={() => { if (!corresp) { toast.error("Dessinez d'abord la pièce."); return; } setMode("ilot"); }}>
              <span className="h-5 w-6 rounded-sm border-2 border-[#9a5b13]" style={{ background: "repeating-linear-gradient(45deg,#9a5b13 0 2px,transparent 2px 6px)" }} />
              Îlot existant
            </Button>
          )}
          {ilots.length > 0 && (
            <ul className="divide-y rounded-lg border" data-liste-ilots>
              {ilots.map((e) => (
                <li key={e.ref}>
                  <button type="button" className="w-full px-3 py-2 text-left text-sm" data-ilot-ligne={e.ref} onClick={() => setElementOuvert({ element: e, nouveau: false })}>
                    <span className="font-medium">{e.nom || "Îlot existant"}</span>
                    <span className="text-muted-foreground tabular-nums"> · {[e.largeur, e.profondeur].map((m) => (m.mm === null ? "?" : `${m.etat === "ESTIMEE" ? "~" : ""}${afficherMesure(m.mm, uniteDefaut)}`)).join(" × ")}{e.x!.etat === "CONFIRMEE" ? " · placé" : " · place à mesurer"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {calcul && toutesMesurees && (
            <div data-calcul-piece={calcul.suspecte ? "suspecte" : calcul.pireEcart > TOLERANCE_ECART_MM ? "ecart" : "ok"}
              className={cn("space-y-1 rounded-md px-3 py-2 text-sm font-medium", calcul.suspecte || calcul.pireEcart > TOLERANCE_ECART_MM ? "bg-destructive-doux text-destructive" : "bg-success-doux text-success")}>
              {calcul.suspecte ? (
                <p>{calcul.suspecte.ref.genre === "mur" ? nomMur(fiche.murs[calcul.suspecte.ref.index], calcul.suspecte.ref.index) : controles[calcul.suspecte.ref.index] ? nomDiag(controles[calcul.suspecte.ref.index]) : "Une diagonale"} ne concorde pas avec les autres mesures : {afficherEcart(Math.abs(calcul.suspecte.ecartMm), uniteEcart)} de {calcul.suspecte.ecartMm > 0 ? "trop" : "moins"}. À reprendre.</p>
              ) : calcul.pireEcart > TOLERANCE_ECART_MM ? (
                <p>Les mesures ne concordent pas : jusqu&apos;à {afficherEcart(Math.round(calcul.pireEcart), uniteEcart)} d&apos;écart. {calcul.prochaine ? "Une diagonale de plus dira laquelle reprendre." : "Reprenez les mesures."}</p>
              ) : (
                <p>✓ Les mesures concordent{calcul.verifications > 0 ? "" : " (aucune diagonale ne les vérifie encore)"}. Confiance du relevé : {calcul.confiance} %.</p>
              )}
              {calcul.surplus > 0 && !calcul.suspecte && (() => {
                const pire = calcul.horsEquerre.reduce((a, b, i) => (Math.abs(b) > Math.abs(a.v) ? { v: b, i } : a), { v: 0, i: 0 });
                // Écart d'équerre parlant : ce que ça donne au bout de 4 pi (une armoire, une feuille de gypse).
                const sur4pi = Math.round(Math.tan((Math.abs(pire.v) * Math.PI) / 180) * 1219);
                return Math.abs(pire.v) < 0.15
                  ? <p data-equerre="oui">La pièce est d&apos;équerre.</p>
                  : <p data-equerre="non">Hors d&apos;équerre : coin {pire.i + 1} à {nombre(Math.abs(pire.v), 1)}° près, soit {afficherEcart(sur4pi, uniteEcart)} sur 4 pi.</p>;
              })()}
            </div>
          )}
          {(!libre || !calcul) && toutesMesurees && controles.length === 0 && (
            <p className="text-sm text-muted-foreground" data-conseil-diagonale>Pour vérifier l&apos;équerre de la pièce, mesurez une diagonale (deux, c&apos;est mieux).</p>
          )}
          {calcul?.prochaine && toutesMesurees && (
            <Button type="button" variant="outline" className="h-14 w-full text-base" data-diagonale-conseillee onClick={() => ajouterDiagonale(calcul.prochaine!.de, calcul.prochaine!.a)}>
              <Spline className="h-5 w-5" /> Mesurer la diagonale coin {calcul.prochaine.de + 1} → coin {calcul.prochaine.a + 1}
            </Button>
          )}
          {controles.length > 0 && (
            <ul className="divide-y rounded-lg border" data-liste-diagonales>
              {controles.map((c) => (
                <li key={c.ref} className="flex items-center gap-2 px-3 py-1">
                  <button type="button" className="min-h-12 flex-1 text-left" data-diagonale-ligne={c.ref} onClick={() => (boite.choisie ? placerDepuisBoite(cleDiag(c.ref)) : rubanPret ? setCibleRuban(cleDiag(c.ref)) : setClavier({ cible: cleDiag(c.ref) }))}>
                    <span className="block font-medium">{nomDiag(c)}</span>
                    <span className={cn("text-sm tabular-nums", c.longueur.mm === null ? "text-warning" : "text-muted-foreground")}>{texteMesure(c.longueur, cleDiag(c.ref)) ?? "à mesurer"}</span>
                  </button>
                  <Button type="button" variant="ghost" size="icon" className="h-12 w-12" aria-label={`Retirer : ${nomDiag(c)}`} data-retirer-diagonale={c.ref}
                    onClick={() => modifier((f) => ({ ...f, controles: (f.controles ?? []).filter((x) => x.ref !== c.ref) }))}><Trash2 className="h-5 w-5" /></Button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-14 text-base" data-bouton-diagonale disabled={fiche.murs.length < 4} onClick={() => { setCoinDiag(null); setMode("diagonale"); }}>
              <Spline className="h-5 w-5" /> Diagonale
            </Button>
            <Button type="button" variant="outline" className="h-14 text-base" data-bouton-biais disabled={aVariantes || fiche.murs.length < 3} onClick={() => setMode("biais")}>
              <Scissors className="h-5 w-5" /> Mur en biais
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-12" data-corriger-forme onClick={entrerForme} disabled={aVariantes}>
              <Move className="h-4 w-4" /> Corriger la forme
            </Button>
            <Button type="button" variant="outline" className="h-12" data-redessiner onClick={redessiner} disabled={aVariantes}>
              <PencilRuler className="h-4 w-4" /> Tout redessiner
            </Button>
          </div>
          <Button type="button" className="h-14 w-full text-base" data-piece-suivante onClick={() => setChoixType("suivante")}>
            Pièce suivante <ArrowRight className="h-5 w-5" />
          </Button>
          <Link href={`/fiches/${ficheId}`} className="block text-center text-sm text-primary underline-offset-4 hover:underline" data-ouvrir-editeur>
            Ouvrir dans l&apos;éditeur (plan 2D, vue 3D, autres éléments)
          </Link>
        </div>
      )}

      </div>
      {rubanPret && (
        <PanneauRuban
          cible={cibleRuban === null ? null : nomCible(fiche, cibleRuban)}
          valeurCible={cibleRuban === null ? null : (() => { const m = mesureDe(fiche, cibleRuban); return m ? texteMesure(m, cibleRuban) : null; })()}
          fait={ciblesRuban.filter((c) => c.mesuree).length}
          total={ciblesRuban.length}
          recu={recuRuban}
          enCours={enCoursRuban}
          uniteNue={uniteNue}
          annulable={derniereRuban !== null}
          direct={<PanneauDirect surMesure={recevoirDirect} surMemoire={recevoirMemoire} />}
          voix={<BoutonVoix surCommande={surVoix} uniteNue={uniteNue} vibrer={vibrer} className="w-full" />}
          indicateur={<p data-etat-sauvegarde={indicateur.ton} className={cn("flex items-center gap-2 text-sm", indicateur.ton === "ok" && "text-success", indicateur.ton === "attente" && "text-warning", indicateur.ton === "danger" && "text-destructive")}>{indicateur.icone}<span>{indicateur.texte}</span></p>}
          surVoisine={(pas) => setCibleRuban(cibleVoisine(ciblesRuban, cibleRuban, pas))}
          surAnnuler={annulerRuban}
          surPave={() => cibleRuban && setClavier({ cible: cibleRuban })}
          surUniteNue={(u) => { setUniteNue(u); garderReglagesRuban({ uniteNue: u }); }}
          surArreter={() => basculerRuban(false)}
        />
      )}

      {/* Indicateur d'enregistrement, toujours visible */}
      {!rubanPret && <div data-etat-sauvegarde={indicateur.ton}
        className={cn("fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-xl items-center gap-2 rounded-lg border px-3 py-2 text-sm shadow-lg backdrop-blur md:bottom-6",
          indicateur.ton === "ok" && "border-success-bord bg-success-doux/95 text-success",
          indicateur.ton === "attente" && "border-warning-bord bg-warning-doux/95 text-warning",
          indicateur.ton === "neutre" && "bg-background/95",
          indicateur.ton === "danger" && "border-destructive-bord bg-destructive-doux/95 text-destructive")}>
        {indicateur.icone}<span>{indicateur.texte}</span>
      </div>}

      <input ref={entreeCamera} type="file" accept="image/*" capture="environment" multiple className="hidden" data-entree-camera
        onChange={(e) => { void ajouterPhotos(e.target.files); e.target.value = ""; }} />
      <input ref={entreeGalerie} type="file" accept="image/*" multiple className="hidden" data-entree-galerie
        onChange={(e) => { void ajouterPhotos(e.target.files); e.target.value = ""; }} />

      {clavier && (
        <PaveMesure
          titre={clavier.cible.startsWith("plafond") || clavier.cible.includes(":") ? nomCible(fiche, clavier.cible) : `${nomMur(fiche.murs[murDuClavier], murDuClavier)} — longueur`}
          initiale={(() => { const m = mesureDe(fiche, clavier.cible); return m ? texteMesure(m, clavier.cible) : null; })()}
          zeroPermis={clavier.cible === CIBLE_PLANCHER}
          uniteNue={uniteNue}
          surValider={(l, source) => {
            const cible = clavier.cible;
            enregistrerMesure(cible, l, source);
            // Seulement pour une cible du relevé (mur, plafond, diagonale) : une hauteur de mur ne fait pas avancer.
            if (rubanPret && ciblesRuban.some((c) => c.cle === cible)) setCibleRuban(cibleSuivante(ciblesRuban.map((c) => (c.cle === cible ? { ...c, mesuree: true } : c)), cible));
          }}
          surEffacer={() => enregistrerMesure(clavier.cible, null)}
          surFermer={() => setClavier(null)}
        />
      )}

      {murSheet >= 0 && (
        <FeuilleMur
          index={murSheet}
          mur={fiche.murs[murSheet]}
          mesure={texteMesure(fiche.murs[murSheet].longueur, fiche.murs[murSheet].ref)}
          photos={photosServeur.filter((p) => p.murId === fiche.murs[murSheet].ref).map((p) => ({ cle: p.id, src: `/api/files/${p.id}?w=240` }))}
          enAttente={enAttente.filter((p) => p.murRef === fiche.murs[murSheet].ref).map((p) => ({ cle: p.cle, src: p.url }))}
          elements={elementsDe(fiche.murs[murSheet].ref).map((e) => ({ e, texte: resumeElement(e, uniteDefaut) }))}
          armoiresPermises={GENRES_ARMOIRE.some((g) => elementPermis(g, fiche.type))}
          surNom={(nom) => modifier((f) => ({ ...f, murs: f.murs.map((m) => (m.ref === murOuvert ? { ...m, nom } : m)) }))}
          surNote={(note) => modifier((f) => ({ ...f, murs: f.murs.map((m) => (m.ref === murOuvert ? { ...m, note } : m)) }))}
          surMesure={() => { const r = murOuvert!; setMurOuvert(null); setClavier({ cible: r }); }}
          surPhoto={(galerie) => { const r = murOuvert!; setMurOuvert(null); prendrePhoto(r, galerie); }}
          surNouvel={(quoi) => { if (quoi === "ouverture" && ruban) { const r = murOuvert!; setMurOuvert(null); setGuide({ quoi: "rafale", murRef: r }); } else ouvrirNouvelElement(murOuvert!, quoi); }}
          surElement={(e) => { setMurOuvert(null); setElementOuvert({ element: e, nouveau: false }); }}
          unite={uniteDefaut}
          surProprietes={(pr) => modifier((f) => ({ ...f, murs: f.murs.map((m) => (m.ref === murOuvert ? { ...m, ...pr, ...(pr.genre && pr.genre !== "NAIN" && m.rampantMm ? { rampantMm: null } : {}) } : m)) }))}
          plafondMm={fiche.hauteurPlafond.mm}
          surPave={(quoi) => { const r = murOuvert!; setMurOuvert(null); setClavier({ cible: `${quoi}:${r}` }); }}
          surRetirerBiais={estEnBiais(fiche.murs[murSheet]) && !aVariantes ? () => void retirerLeBiais(fiche.murs[murSheet].ref) : undefined}
          angle={calcul && estEnBiais(fiche.murs[murSheet]) ? Math.round(Math.abs((((calcul.caps[murSheet] - calcul.caps[(murSheet - 1 + fiche.murs.length) % fiche.murs.length] + 540) % 360) - 180))) : null}
          surFermer={() => setMurOuvert(null)}
        />
      )}

      {elementOuvert && elementOuvert.element.type === "ILOT" && !elementOuvert.element.murRef && (
        <FeuilleIlot
          initial={elementOuvert.element}
          nouveau={elementOuvert.nouveau}
          murs={mursAxes(fiche).map((m) => ({ ...m, nom: nomMur(fiche.murs[m.index], m.index) }))}
          contour={coinsPlan(fiche)}
          unite={uniteDefaut}
          surUnite={(u) => { setUniteDefaut(u); try { window.localStorage.setItem(CLE_UNITE, u); } catch { /* */ } }}
          surEnregistrer={(e) => { enregistrerElement(e); setMode("normal"); }}
          surRetirer={() => { retirerElement(elementOuvert.element.ref); setMode("normal"); }}
          surFermer={() => { setElementOuvert(null); setMode("normal"); }}
        />
      )}
      {elementOuvert && !(elementOuvert.element.type === "ILOT" && !elementOuvert.element.murRef) && (() => {
        const i = fiche.murs.findIndex((m) => m.ref === elementOuvert.element.murRef);
        return (
          <FeuilleElement
            initial={elementOuvert.element}
            nouveau={elementOuvert.nouveau}
            nomMur={i >= 0 ? nomMur(fiche.murs[i], i) : "Mur"}
            longueurMurMm={i >= 0 ? fiche.murs[i].longueur.mm : null}
            typePiece={fiche.type}
            unite={uniteDefaut}
            surUnite={(u) => { setUniteDefaut(u); try { window.localStorage.setItem(CLE_UNITE, u); } catch { /* */ } }}
            surEnregistrer={enregistrerElement}
            surRetirer={() => retirerElement(elementOuvert.element.ref)}
            surFermer={() => setElementOuvert(null)}
            enchainer={ruban}
            uniteNue={uniteNue}
          />
        );
      })()}

      {choixType && (
        <FeuilleType
          titre={choixType === "suivante" ? "Pièce suivante" : "Type de pièce"}
          actuel={choixType === "piece" ? fiche.type : null}
          avecNom={choixType === "suivante"}
          surChoisir={(t, nom) => (choixType === "suivante" ? void pieceSuivante(t, nom) : changerType(t))}
          surFermer={() => setChoixType(null)}
        />
      )}

      {plafondOuvert && (
        <Feuille surFermer={() => setPlafondOuvert(false)} etiquette="Plafond">
          <div className="space-y-3" data-feuille-plafond>
            <div className="flex items-center justify-between">
              <p className="font-semibold">Plafond</p>
              <Button type="button" variant="ghost" size="icon" aria-label="Fermer" onClick={() => setPlafondOuvert(false)}><X className="h-5 w-5" /></Button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(LIBELLE_PLAFOND) as PlafondForme[]).map((fo) => (
                <button key={fo} type="button" data-plafond-forme={fo} onClick={() => modifier((f) => ({ ...f, plafond: { forme: fo, bas: fo === "PLAT" ? NON_MESUREE : f.plafond?.bas ?? NON_MESUREE } }))}
                  className={cn("min-h-14 rounded-lg border px-2 text-base font-medium", (fiche.plafond?.forme ?? "PLAT") === fo ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>{LIBELLE_PLAFOND[fo]}</button>
              ))}
            </div>
            <div className="divide-y rounded-lg border">
              {(fiche.plafond && fiche.plafond.forme !== "PLAT" ? ["plafond", "plafondbas"] : ["plafond"]).map((cle) => {
                const m = mesureDe(fiche, cle)!;
                return (
                  <button key={cle} type="button" data-champ-plafond={cle} onClick={() => { setPlafondOuvert(false); if (rubanPret) setCibleRuban(cle); else setClavier({ cible: cle }); }} className="flex min-h-14 w-full items-center justify-between px-3 text-left">
                    <span className="text-sm text-muted-foreground">{nomCible(fiche, cle)}</span>
                    <span className={cn("text-lg font-semibold tabular-nums", m.mm === null && "text-warning")}>{texteMesure(m, cle) ?? "+ mesure"}</span>
                  </button>
                );
              })}
            </div>
            {fiche.plafond && fiche.plafond.forme !== "PLAT" && <p className="text-sm text-muted-foreground">Les surfaces de murs sont comptées à la hauteur moyenne. {fiche.plafond.forme === "CATHEDRALE" ? "Cathédrale : la plus haute au faîte, la plus basse au bas des pentes." : "En pente : la plus haute d'un côté, la plus basse de l'autre."}</p>}
          </div>
        </Feuille>
      )}

      {actionForme && (
        <Feuille surFermer={() => setActionForme(null)} etiquette="Corriger la forme">
          <div className="space-y-3" data-action-forme>
            {"coin" in actionForme ? (
              <Button type="button" variant="outline" className="h-14 w-full text-base" data-retirer-coin onClick={() => {
                const n = retirerCoin(coinsGeo, actionForme.coin);
                setActionForme(null);
                if (n) appliquerCorrection(n);
                else toast.error("Ce coin ne peut pas être retiré : la pièce garderait moins de 4 murs ou des murs croisés.");
              }}><Trash2 className="h-5 w-5" /> Retirer ce coin</Button>
            ) : (
              <Button type="button" variant="outline" className="h-14 w-full text-base" data-ajouter-decroche onClick={() => {
                const i = actionForme.mur;
                const a = coinsGeo[i], b = coinsGeo[(i + 1) % coinsGeo.length], c = coinsGeo[(i + 2) % coinsGeo.length];
                const prof = Math.max(20, Math.min(90, Math.hypot(c.x - b.x, c.y - b.y) * 0.3, Math.hypot(b.x - a.x, b.y - a.y) * 0.4));
                const n = ajouterDecroche(coinsGeo, i, actionForme.f, prof);
                setActionForme(null);
                if (n) appliquerCorrection(n);
                else toast.error("Impossible d'ajouter un décroché ici.");
              }}><Plus className="h-5 w-5" /> Ajouter un décroché ici</Button>
            )}
            {"mur" in actionForme && ([["saillie", 1, "Ajouter un redan ici (cheminée, gaine, colonne)"], ["niche", -1, "Ajouter une niche ici (renfoncement)"]] as const).map(([cle, sens, texte]) => (
              <Button key={cle} type="button" variant="outline" className="h-14 w-full text-base" data-ajouter-redan={cle} onClick={() => {
                const i = actionForme.mur;
                const a = coinsGeo[i], b = coinsGeo[(i + 1) % coinsGeo.length];
                const L = Math.hypot(b.x - a.x, b.y - a.y);
                // Taille de départ sur le dessin : les vraies cotes viennent ensuite, mur par mur, au ruban.
                const n = ajouterRedan(coinsGeo, i, actionForme.f, Math.max(30, Math.min(120, L * 0.3)), sens * Math.max(20, Math.min(60, L * 0.15)));
                setActionForme(null);
                if (n) appliquerCorrection(n);
                else toast.error(sens > 0 ? "Impossible d'ajouter un redan ici : le mur est trop court ou la saillie toucherait un autre mur." : "Impossible d'ajouter une niche ici : le mur est trop court.");
              }}><Plus className="h-5 w-5" /> {texte}</Button>
            ))}
            <Button type="button" variant="ghost" className="w-full" onClick={() => setActionForme(null)}>Annuler</Button>
          </div>
        </Feuille>
      )}

      {/* Vérifications (lot F) */}
      {verifOuvert === "rapport" && (
        <Feuille surFermer={() => setVerifOuvert(null)} etiquette="Vérifications">
          <div className="max-h-[85dvh] overflow-y-auto" data-feuille-verifications>
            <PanneauVerifications fiche={fiche} surMontrer={montrerCible} surOuvrirPassage={() => setVerifOuvert("passage")} />
          </div>
        </Feuille>
      )}
      {verifOuvert === "passage" && (
        <Feuille surFermer={() => setVerifOuvert(null)} etiquette="Est-ce que ça rentre ?">
          <div className="max-h-[85dvh] overflow-y-auto" data-feuille-passage>
            <OutilPassage fiche={fiche} ficheId={ficheId} />
          </div>
        </Feuille>
      )}

      {/* Relevé guidé (lot D) : les panneaux qui mesurent écoutent EUX-MÊMES le ruban (celle du tableau est coupée) ;
          une mesure du Bluetooth direct leur arrive par `mesureRecue`. */}
      {guide?.quoi === "rafale" && (
        <RafaleOuvertures ficheId={ficheId} fiche={fiche} murRef={guide.murRef} reprendre={guide.reprendre ?? null}
          unite={uniteDefaut} uniteNue={uniteNue} ecouterRuban={ruban} mesureRecue={mesurePour("guide:rafale")}
          surAjouter={enregistrerElement}
          surFermer={() => setGuide(null)} />
      )}
      {guide?.quoi === "elevation" && <ElevationMurs fiche={fiche} unite={uniteDefaut} murRef={guide.murRef} surFermer={() => setGuide(null)} />}
      {guide?.quoi === "demolition" && <PanneauDemolition fiche={fiche} surFermer={() => setGuide(null)} />}
      {guide?.quoi === "liste" && <ListeControle ficheId={ficheId} fiche={fiche} surViser={viserControle} surFermer={() => setGuide(null)} />}
      {guide?.quoi === "photo" && (
        <PhotoCotee ficheId={ficheId} photos={photosServeur} photoId={guide.photoId} unite={uniteDefaut} uniteNue={uniteNue}
          ecouterRuban={ruban} mesureRecue={mesurePour("guide:photo")} surFermer={() => setGuide(null)} />
      )}

      {/* Méthodes de relevé avancées (lot E) : l'assistant ouvert écoute lui-même le ruban ; le direct arrive par `entree`. */}
      {methode === "stations" && (
        <DeuxStations ruban={{ actif: ruban, uniteNue }} entree={mesurePour("methode:stations")} unite={uniteDefaut}
          surPrise={(p) => journaliserMethode("methode:stations", p)}
          surTermine={(r) => void finirStations(r)} surFermer={() => setMethode(null)} />
      )}
      {methode === "decalages" && (
        <Decalages murs={fiche.murs.map((m, i) => ({ ref: m.ref, nom: `${i + 1}. ${nomMur(m, i)}`, longueurMm: m.longueur.mm, cap: capDuMur(m) }))} murInitial={murDecalages}
          ruban={{ actif: ruban, uniteNue }} entree={mesurePour("methode:decalages")} unite={uniteDefaut}
          surPrise={(p) => journaliserMethode("methode:decalages", p)}
          surTermine={finirDecalages} surFermer={() => setMethode(null)} />
      )}
      {methode === "plan" && (
        <PlanImporte mursFiche={fiche.murs.map((m, i) => ({ nom: nomMur(m, i), mm: m.longueur.etat === "CONFIRMEE" ? m.longueur.mm : null }))}
          ruban={{ actif: ruban, uniteNue }} entree={mesurePour("methode:plan")} unite={uniteDefaut}
          surPrise={(p) => journaliserMethode("methode:plan", p)}
          surTermine={(r) => void finirPlan(r)} surFermer={() => setMethode(null)} />
      )}
      {tiroir && (
        <TiroirBoite etat={boite} cibles={ciblesBoite} cibleEnCours={cibleRuban} unite={uniteDefaut}
          rafale={rafale} surRafale={(x) => { setRafale(x); if (x && !ruban) basculerRuban(true); }}
          surPlacer={poserDepuisBoite} surDefaire={defaireDepuisBoite}
          surChoisirSurPlan={() => setTiroir(false)} surFermer={() => setTiroir(false)} />
      )}
    </div>
    </ZoneChantier>
  );
}

/** Ouverture ou armoire sans mur (mur disparu) : gardée, à replacer. */
function detacher(e: ElementSaisie): ElementSaisie {
  return { ...e, murRef: null, position: NON_MESUREE, coin: null, relation: null, referenceRef: null };
}

function resumeElement(e: ElementSaisie, unite: UniteSaisie): string {
  const t = (m: Mesure) => (m.mm === null ? "?" : `${m.etat === "ESTIMEE" ? "~" : ""}${afficherMesure(m.mm, unite)}`);
  const nom = estArmoire(e.type) ? e.nom || CATALOGUE_ELEMENTS[e.type].libelle : LIBELLE_GENRE[e.type as Genre] ?? CATALOGUE_ELEMENTS[e.type].libelle;
  if (estService(e.type) && e.type !== "RADIATEUR") return `${nom}${e.position.mm !== null ? ` à ${afficherMesure(e.position.mm, unite)} du coin gauche` : " · place à mesurer"}${e.hauteurSol.mm !== null ? `, à ${afficherMesure(e.hauteurSol.mm, unite)} du sol` : ""}`;
  return `${nom} · ${t(e.largeur)}${e.position.mm !== null ? ` à ${afficherMesure(e.position.mm, unite)} du coin gauche` : " · place à mesurer"}`;
}

// ── Pavé numérique à gros boutons ──────────────────────────────────────────────────────────────
const TOUCHES: { t: string; ajout?: string; large?: boolean }[] = [
  { t: "7" }, { t: "8" }, { t: "9" }, { t: "⌫" },
  { t: "4" }, { t: "5" }, { t: "6" }, { t: "pi", ajout: "'" },
  { t: "1" }, { t: "2" }, { t: "3" }, { t: "po", ajout: '"' },
  { t: "espace", ajout: " " }, { t: "0" }, { t: ",", ajout: "," }, { t: "/", ajout: "/" },
  { t: "cm", ajout: " cm" }, { t: "m", ajout: " m" },
];

function Feuille({ children, surFermer, etiquette, ignorerClicsMs = 0 }: { children: React.ReactNode; surFermer: () => void; etiquette: string; ignorerClicsMs?: number }) {
  const [monte, setMonte] = useState(false);
  // Au téléphone, le toucher qui OUVRE la feuille (relâché du doigt) est suivi d'un « clic » synthétique
  // au même endroit : il tomberait sur le fond et la refermerait aussitôt. On l'ignore.
  const ouverteLe = useRef(Date.now());
  useEffect(() => setMonte(true), []);
  if (!monte) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={() => { if (Date.now() - ouverteLe.current > 400) surFermer(); }} role="dialog" aria-label={etiquette}>
      <div className="w-full max-w-xl rounded-t-2xl border bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl" onClick={(e) => e.stopPropagation()}
        // Feuille ouverte par un TOUCHER sur le dessin : le « clic » synthétique qui suit tomberait sur un champ.
        onClickCapture={(e) => { if (ignorerClicsMs && Date.now() - ouverteLe.current < ignorerClicsMs) { e.stopPropagation(); e.preventDefault(); } }}>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function PaveMesure({ titre, initiale, surValider, surEffacer, surFermer, zeroPermis = false, uniteNue = "po" }: {
  titre: string;
  initiale: string | null;
  /** Unité d'un nombre tapé sans symbole par le RUBAN (au doigt, un nombre seul reste des pouces). */
  uniteNue?: UniteNue;
  /** Une DISTANCE depuis un coin peut valoir 0 (élément collé au coin) ; une longueur, jamais. */
  zeroPermis?: boolean;
  surValider: (l: { mm: number; unite: UniteSaisie }, source: SourceMesurePrise) => void;
  surEffacer: () => void;
  surFermer: () => void;
}) {
  const [texte, setTexte] = useState(initiale ?? "");
  // Touches reçues d'un clavier : à la vitesse d'un appareil, c'est le ruban qui tape (pas un doigt).
  const instants = useRef<number[]>([]);
  const parAppareil = () => { const t = instants.current; return t.length >= 2 && (t[t.length - 1] - t[0]) / (t.length - 1) <= DELAI_APPAREIL_MS; };
  const zero = zeroPermis && /^\s*0+([.,]0*)?\s*(cm|m|mm|'|"|po|pi)?\s*$/i.test(texte);
  const lue = zero ? { mm: 0, unite: (/cm/i.test(texte) ? "cm" : /m/i.test(texte) ? "m" : /"|po/i.test(texte) ? "po" : "pi-po") as UniteSaisie } : lireRuban(texte, parAppareil() ? uniteNue : "po");
  const touche = (k: (typeof TOUCHES)[number]) => {
    instants.current = [];
    if (k.t === "⌫") setTexte((x) => x.slice(0, -1));
    else setTexte((x) => (x + (k.ajout ?? k.t)).replace(/\s{2,}/g, " ").slice(0, 24));
  };
  // Clavier physique (tablette, ordinateur) : on peut aussi taper.
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.key === "Enter" || e.key === "Tab" || e.key === ";") && lue) { e.preventDefault(); surValider(lue, parAppareil() ? "RUBAN" : "DOIGT"); }
      else if (e.key === "Tab") e.preventDefault();
      else if (e.key === "Escape") surFermer();
      else if (e.key === "Backspace") { e.preventDefault(); setTexte((x) => x.slice(0, -1)); }
      else if (e.key.length === 1 && /[0-9 ,./'"\-cmpiofthnéèÈ&(_çà]/i.test(e.key)) {
        e.preventDefault();
        // Le ruban tape une mesure ENTIÈRE : sa première touche remplace ce qui était affiché.
        const neuf = instants.current.length === 0 || e.timeStamp - instants.current[instants.current.length - 1] > 4000;
        if (neuf) instants.current = [];
        instants.current.push(e.timeStamp);
        setTexte((x) => ((neuf && instants.current.length === 1 && x === (initiale ?? "") ? "" : x) + e.key).slice(0, 24));
      }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [lue, surValider, surFermer, initiale]);
  return (
    <Feuille surFermer={surFermer} etiquette={titre}>
      <div data-clavier className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="font-semibold">{titre}</p>
          <Button type="button" variant="ghost" size="icon" aria-label="Fermer" onClick={surFermer}><X className="h-5 w-5" /></Button>
        </div>
        <div className="rounded-lg border bg-muted/40 px-3 py-2">
          <p data-texte-mesure className="min-h-9 text-3xl font-semibold tabular-nums">{texte || <span className="text-muted-foreground">12&apos; 7 1/2&quot;</span>}</p>
          <p data-lecture className={cn("text-sm", texte && !lue ? "text-destructive" : "text-muted-foreground")}>
            {!texte ? "Pieds-pouces (12' 7 1/2\"), pouces (151 1/2) ou métrique (383 cm, 3,83 m)"
              : lue ? `= ${afficherMesure(lue.mm, "cm")} · ${afficherMesure(lue.mm, "pi-po")} — confirmée`
              : "Mesure illisible"}
          </p>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {TOUCHES.map((k) => (
            <button key={k.t} type="button" data-touche={k.t} onClick={() => touche(k)}
              className={cn("h-14 rounded-lg border bg-card text-xl font-semibold active:bg-muted", ["pi", "po", "cm", "m", "espace", "⌫"].includes(k.t) && "text-base", k.t === "⌫" && "bg-muted")}>
              {k.t === "pi" ? "pi '" : k.t === "po" ? 'po "' : k.t === "espace" ? "␣" : k.t}
            </button>
          ))}
          <Button type="button" data-valider-mesure className="col-span-2 h-14 text-lg" disabled={!lue} onClick={() => lue && surValider(lue, parAppareil() ? "RUBAN" : "DOIGT")}>
            <Check className="h-5 w-5" /> Enregistrer
          </Button>
        </div>
        {initiale && <button type="button" className="w-full text-center text-sm text-muted-foreground underline" data-effacer-mesure onClick={surEffacer}>Effacer la mesure</button>}
      </div>
    </Feuille>
  );
}

/** Le « + » d'un mur déployé : quatre gros choix, puis le détail du mur. */
function FeuilleMur({ index, mur, mesure, photos, enAttente, elements, armoiresPermises, surNom, surNote, surMesure, surPhoto, surNouvel, surElement, surFermer, surRetirerBiais, angle, unite, surProprietes, surPave, plafondMm }: {
  unite: UniteSaisie;
  /** Sorte, statut, nature, hors d'aplomb du mur. */
  surProprietes: (p: Partial<Pick<MurSaisie, "genre" | "statut" | "nature" | "aplombMm" | "flecheMm">>) => void;
  /** Ouvre le pavé pour la hauteur, l'épaisseur ou la flèche (mur courbe) du mur. */
  surPave: (quoi: "hmur" | "epmur" | "flmur" | "rpmur") => void;
  /** Hauteur du plafond de la pièce (mm) : le haut du rampant d'un mur nain. */
  plafondMm: number | null;
  /** Mur en biais : le retirer (ses voisins se rejoignent en un coin). */
  surRetirerBiais?: () => void;
  /** Mur en biais : angle calculé avec le mur d'avant (degrés), ou null. */
  angle?: number | null;
  index: number;
  mur: MurSaisie;
  mesure: string | null;
  photos: { cle: string; src: string }[];
  enAttente: { cle: string; src: string }[];
  elements: { e: ElementSaisie; texte: string }[];
  armoiresPermises: boolean;
  surNom: (n: string) => void;
  surNote: (n: string) => void;
  surMesure: () => void;
  surPhoto: (galerie: boolean) => void;
  surNouvel: (quoi: Famille) => void;
  surElement: (e: ElementSaisie) => void;
  surFermer: () => void;
}) {
  const [details, setDetails] = useState(false);
  const gros = "flex h-20 flex-col items-center justify-center gap-1 rounded-xl border-2 bg-card text-base font-semibold active:bg-muted";
  return (
    <Feuille surFermer={surFermer} etiquette={`Mur ${index + 1}`}>
      <div data-feuille-mur={mur.ref} className="max-h-[85dvh] space-y-3 overflow-y-auto">
        <div className="flex items-center justify-between">
          <p className="font-semibold">{mur.nom?.trim() || `Mur ${index + 1}`} <span className="font-normal tabular-nums text-muted-foreground">· {mesure ?? "à mesurer"}</span></p>
          <Button type="button" variant="ghost" size="icon" aria-label="Fermer" onClick={surFermer}><X className="h-5 w-5" /></Button>
        </div>
        <div className="grid grid-cols-2 gap-2" data-choix-mur>
          <button type="button" className={cn(gros, !mesure && "border-warning")} data-choix="mesure" onClick={surMesure}><Ruler className="h-6 w-6" />Mesure</button>
          <button type="button" className={gros} data-choix="photo" onClick={() => surPhoto(false)}><Camera className="h-6 w-6" />Photo</button>
          <button type="button" className={gros} data-choix="ouverture" onClick={() => surNouvel("ouverture")}><DoorOpen className="h-6 w-6" />Ouverture</button>
          <button type="button" className={cn(gros, !armoiresPermises && "opacity-40")} data-choix="armoire" disabled={!armoiresPermises} onClick={() => surNouvel("armoire")}>
            <span className="h-6 w-6 rounded-sm border-2 border-[#9a5b13]" style={{ background: "repeating-linear-gradient(45deg,#9a5b13 0 2px,transparent 2px 6px)" }} />Armoire
          </button>
          <button type="button" className={gros} data-choix="obstacle" onClick={() => surNouvel("obstacle")}><Square className="h-6 w-6" />Obstacle</button>
          <button type="button" className={gros} data-choix="service" onClick={() => surNouvel("service")}><Plug className="h-6 w-6" />Eau, élec., air</button>
        </div>
        <button type="button" className="w-full text-center text-sm text-muted-foreground underline" onClick={() => surPhoto(true)}>Photo depuis la galerie</button>
        {elements.length > 0 && (
          <ul className="divide-y rounded-lg border" data-elements-mur>
            {elements.map(({ e, texte }) => (
              <li key={e.ref}><button type="button" className="w-full px-3 py-2 text-left text-sm" data-element-ligne={e.ref} onClick={() => surElement(e)}>{texte}</button></li>
            ))}
          </ul>
        )}
        {(photos.length > 0 || enAttente.length > 0) && (
          <div className="grid grid-cols-4 gap-2" data-vignettes-mur>
            {photos.map((p) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={p.cle} src={p.src} alt="" className="aspect-square w-full rounded-md object-cover" loading="lazy" />
            ))}
            {enAttente.map((p) => (
              <div key={p.cle} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.src} alt="" className="aspect-square w-full rounded-md object-cover opacity-60" />
                <span className="absolute inset-x-1 bottom-1 rounded bg-black/60 px-1 text-center text-2xs text-white">en attente</span>
              </div>
            ))}
          </div>
        )}
        {surRetirerBiais && (
          <div className="space-y-2 rounded-lg border border-dashed p-3" data-mur-biais>
            <p className="text-sm font-medium">Mur en biais{angle != null ? ` — tourne de ${angle}° par rapport au mur d'avant (calculé)` : " — son angle se calcule quand lui et ses voisins sont mesurés"}.</p>
            <Button type="button" variant="outline" className="h-12 w-full" data-retirer-biais onClick={surRetirerBiais}><Trash2 className="h-4 w-4" /> Retirer ce mur en biais</Button>
          </div>
        )}
        <details className="rounded-lg border" data-proprietes-mur open={!!(mur.genre && mur.genre !== "PLEIN") || !!(mur.statut && mur.statut !== "EXISTANT") || !!mur.flecheMm}>
          <summary className="flex min-h-12 cursor-pointer items-center justify-between px-3 text-sm font-medium">
            <span>Sorte de mur</span>
            <span className="text-muted-foreground">{LIBELLE_GENRE_MUR[mur.genre ?? "PLEIN"]}{mur.flecheMm ? " courbe" : ""} · {LIBELLE_STATUT_MUR[mur.statut ?? "EXISTANT"].toLowerCase()}{mur.nature ? ` · ${LIBELLE_NATURE_MUR[mur.nature].toLowerCase()}` : ""}</span>
          </summary>
          <div className="space-y-3 border-t p-3">
            <div className="grid grid-cols-2 gap-2" data-genres-mur>
              {(Object.keys(LIBELLE_GENRE_MUR) as GenreMur[]).map((g) => (
                <button key={g} type="button" data-genre-mur-choix={g} onClick={() => surProprietes({ genre: g })}
                  className={cn("min-h-12 rounded-lg border px-2 text-sm font-medium", (mur.genre ?? "PLEIN") === g ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>{LIBELLE_GENRE_MUR[g]}</button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2" data-statuts-mur>
              {(Object.keys(LIBELLE_STATUT_MUR) as StatutMur[]).map((st) => (
                <button key={st} type="button" data-statut-mur-choix={st} onClick={() => surProprietes({ statut: st })}
                  className={cn("min-h-12 rounded-lg border px-2 text-sm font-medium", (mur.statut ?? "EXISTANT") === st ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>{LIBELLE_STATUT_MUR[st]}</button>
              ))}
            </div>
            <label className="flex items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground">Nature</span>
              <select data-nature-mur className="h-12 rounded-md border bg-background px-2 text-base" value={mur.nature ?? ""} onChange={(e) => surProprietes({ nature: (e.target.value || null) as NatureMur | null })}>
                <option value="">Non précisée</option>
                {(Object.keys(LIBELLE_NATURE_MUR) as NatureMur[]).map((n) => <option key={n} value={n}>{LIBELLE_NATURE_MUR[n]}</option>)}
              </select>
            </label>
            {mur.statut === "A_DEMOLIR" && mur.nature === "PORTEUR" && <p className="rounded-md bg-destructive-doux px-3 py-2 text-sm font-medium text-destructive" data-alerte-porteur>Mur PORTEUR à démolir : poutre et ingénieur à prévoir.</p>}
            <div className="divide-y rounded-lg border">
              {mur.genre !== "OUVERT" && (
                <button type="button" data-champ-mur="hauteur" onClick={() => surPave("hmur")} className="flex min-h-12 w-full items-center justify-between px-3 text-left">
                  <span className="text-sm text-muted-foreground">{mur.genre === "NAIN" ? "Hauteur du mur nain" : `Hauteur du mur${mur.genre === "DEMI" ? "" : " (si différente du plafond)"}`}</span>
                  <span className={cn("font-semibold tabular-nums", (mur.genre === "DEMI" || mur.genre === "NAIN") && !mur.hauteur?.mm && "text-warning")}>{mur.hauteur?.mm ? afficherMesure(mur.hauteur.mm, unite) : mur.genre === "DEMI" || mur.genre === "NAIN" ? "+ mesure" : "comme le plafond"}</span>
                </button>
              )}
              {mur.genre === "NAIN" && (
                <button type="button" data-champ-mur="rampant" onClick={() => surPave("rpmur")} className="flex min-h-12 w-full items-center justify-between px-3 text-left">
                  <span className="text-sm text-muted-foreground">Rampant (le long de la pente)</span>
                  <span className={cn("font-semibold tabular-nums", !mur.rampantMm && "text-warning")}>{mur.rampantMm ? afficherMesure(mur.rampantMm, unite) : "+ mesure"}</span>
                </button>
              )}
              {mur.genre !== "OUVERT" && (
                <button type="button" data-champ-mur="epaisseur" onClick={() => surPave("epmur")} className="flex min-h-12 w-full items-center justify-between px-3 text-left">
                  <span className="text-sm text-muted-foreground">Épaisseur</span>
                  <span className="font-semibold tabular-nums">{mur.epaisseur?.mm ? afficherMesure(mur.epaisseur.mm, unite) : "—"}</span>
                </button>
              )}
            </div>
            {mur.genre === "NAIN" && (() => {
              const r = calculerRampant(mur.hauteur?.mm, plafondMm, mur.rampantMm);
              return (
                <p className="rounded-md bg-muted px-3 py-2 text-sm" data-rampant>
                  {r ? <>Pente du rampant : <span className="font-semibold tabular-nums">{String(r.angleDeg).replace(".", ",")}°</span> ({String(r.pentePour12).replace(".", ",")} / 12) · avancée au sol {afficherMesure(r.avanceeMm, unite)}</>
                    : mur.hauteur?.mm && plafondMm && mur.rampantMm ? <span className="font-medium text-destructive">Ces mesures ne vont pas ensemble : le rampant est plus court que la montée jusqu&apos;au plafond.</span>
                    : "Mesurez la hauteur du mur nain, le rampant le long de la pente et la hauteur du plafond (le haut du rampant) : la pente se calcule toute seule."}
                </p>
              );
            })()}
            <div className="space-y-2 rounded-lg border p-3" data-mur-courbe-reglage>
              <button type="button" data-champ-mur="fleche" onClick={() => surPave("flmur")} className="flex min-h-12 w-full items-center justify-between text-left">
                <span className="text-sm"><span className="font-medium">Mur courbe</span><span className="block text-muted-foreground">Flèche : au milieu, de la ligne droite jusqu&apos;au mur</span></span>
                <span className="font-semibold tabular-nums">{mur.flecheMm ? afficherMesure(Math.abs(mur.flecheMm), unite) : "mur droit"}</span>
              </button>
              {!!mur.flecheMm && (
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" data-courbe-sens="ext" onClick={() => surProprietes({ flecheMm: Math.abs(mur.flecheMm!) })} className={cn("min-h-12 rounded-lg border px-2 text-sm font-medium", mur.flecheMm > 0 ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>Bombé vers dehors</button>
                  <button type="button" data-courbe-sens="int" onClick={() => surProprietes({ flecheMm: -Math.abs(mur.flecheMm!) })} className={cn("min-h-12 rounded-lg border px-2 text-sm font-medium", mur.flecheMm < 0 ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>Vers la pièce</button>
                  <button type="button" data-courbe-sens="droit" onClick={() => surProprietes({ flecheMm: null })} className="min-h-12 rounded-lg border bg-card px-2 text-sm font-medium">Remettre droit</button>
                </div>
              )}
            </div>
            {mur.genre !== "OUVERT" && (
              <div className="flex flex-wrap items-center gap-2 text-sm" data-aplomb-mur>
                <span className="text-muted-foreground">Hors d&apos;aplomb</span>
                {([[null, "pas vérifié"], [0, "d'aplomb"], [3, "1/8\""], [6, "1/4\""], [13, "1/2\""], [19, "3/4\" +"]] as const).map(([v, l]) => (
                  <button key={String(v)} type="button" data-aplomb={String(v)} onClick={() => surProprietes({ aplombMm: v })}
                    className={cn("h-11 rounded-full border px-3", (mur.aplombMm ?? null) === v ? "border-primary bg-primary/10 font-semibold" : "")}>{l}</button>
                ))}
              </div>
            )}
          </div>
        </details>
        {details || mur.nom || mur.note ? (
          <div className="space-y-2">
            <Input aria-label="Nom du mur" className="h-11" placeholder={`Mur ${index + 1} (ex. mur de l'évier)`} value={mur.nom ?? ""} maxLength={120} onChange={(e) => surNom(e.target.value)} />
            <Textarea aria-label="Note du mur" placeholder="Note (ex. prise à 18 po du coin, mur croche)" value={mur.note ?? ""} maxLength={1000} onChange={(e) => surNote(e.target.value)} />
          </div>
        ) : (
          <button type="button" className="w-full text-center text-sm text-muted-foreground underline" data-details-mur onClick={() => setDetails(true)}>Nom et note du mur</button>
        )}
      </div>
    </Feuille>
  );
}

/** Ouverture ou armoire existante sur un mur : genre, largeur, distance du coin, dimensions. */
function FeuilleElement({ initial, nouveau, nomMur, longueurMurMm, typePiece, unite, surUnite, surEnregistrer, surRetirer, surFermer, enchainer = false, uniteNue = "po" }: {
  /** Vrai (relevé au ruban) : après chaque mesure, le pavé de la suivante s'ouvre tout seul. */
  enchainer?: boolean;
  uniteNue?: UniteNue;
  initial: ElementSaisie;
  nouveau: boolean;
  nomMur: string;
  longueurMurMm: number | null;
  typePiece: TypePiece;
  unite: UniteSaisie;
  surUnite: (u: UniteSaisie) => void;
  surEnregistrer: (e: ElementSaisie) => void;
  surRetirer: () => void;
  surFermer: () => void;
}) {
  const [e, setE] = useState(initial);
  const [depuisDroite, setDepuisDroite] = useState(false);
  // Un service (prise, drain…) se repère par son CENTRE : la position gardée est celle de son bord.
  const [distance, setDistance] = useState<Mesure>(() => (estService(initial.type) && initial.type !== "RADIATEUR" && initial.position.mm !== null
    ? { mm: initial.position.mm + Math.round((initial.largeur.mm ?? CATALOGUE_ELEMENTS[initial.type].largeurType) / 2), etat: initial.position.etat }
    : initial.position));
  // Relevé au ruban, nouvel élément : le pavé de la première mesure s'ouvre tout de suite.
  const [pave, setPave] = useState<null | ChampElement>(() => (nouveau && enchainer ? champsDuGenre(initial.type)[0] : null));
  const armoire = estArmoire(e.type);
  const famille: Famille = familleDe(e.type) ?? "ouverture";
  const service = estService(e.type) && e.type !== "RADIATEUR";
  const genres = GENRES_FAMILLE[famille].filter((g) => elementPermis(g, typePiece));
  const bloc = estBloc(e);
  const t = (m: Mesure) => (m.mm === null ? null : `${m.etat === "ESTIMEE" ? "~" : ""}${afficherMesure(m.mm, unite)}${m.etat === "ESTIMEE" ? " (courant)" : ""}`);
  const libelleChamp = (c: ChampElement): string =>
    c === "echappee" ? "Échappée (hauteur libre au-dessus des marches)"
    : e.type === "ESCALIER" ? (c === "largeur" ? "Longueur de la volée, le long du mur" : c === "profondeur" ? "Largeur de l'escalier" : c === "hauteur" ? "Hauteur totale à monter (plancher à plancher)" : `Distance depuis le coin de ${depuisDroite ? "droite" : "gauche"}`)
    : e.type === "PLATEFORME" && c === "hauteur" ? "Hauteur de la marche (dénivelé)"
    : c === "largeur" ? (armoire && bloc ? "Longueur du bloc" : e.type === "POUTRE" || e.type === "RETOMBEE" || e.type === "PLATEFORME" ? "Longueur le long du mur" : "Largeur")
    : c === "distance" ? `Distance depuis le coin de ${depuisDroite ? "droite" : "gauche"}${service ? " (jusqu'au centre)" : ""}`
    : c === "profondeur" ? (estAuPlafond(e.type) ? "Avancée depuis le mur" : e.type === "NICHE" ? "Profondeur dans le mur" : "Profondeur")
    : c === "hauteur" ? (estAuPlafond(e.type) ? "Épaisseur (hauteur de la retombée)" : "Hauteur")
    : e.type === "FENETRE" ? "Hauteur du bas (allège)" : estAuPlafond(e.type) ? "Hauteur libre dessous" : service ? "Hauteur du centre, depuis le sol" : "Hauteur du bas, depuis le sol";
  const valeurPave = (c: ChampElement): Mesure => (c === "distance" ? distance : e[c] ?? NON_MESUREE);
  const escalier = e.type === "ESCALIER" ? verifierEscalier({ hauteurMm: e.hauteur.mm, courseMm: e.largeur.mm, largeurMm: e.profondeur.mm, echappeeMm: e.echappee?.mm ?? null, nbContremarches: e.nbMarches ?? null }) : null;
  const champs: { cle: ChampElement; libelle: string; m: Mesure }[] = champsDuGenre(e.type).map((c) => ({ cle: c, libelle: libelleChamp(c), m: valeurPave(c) }));
  const fixer = (c: ChampElement, m: Mesure) => {
    if (c === "distance") setDistance(m);
    else setE((x) => ({ ...x, [c]: m }));
    // Relevé au ruban : la mesure suivante pas encore confirmée s'ouvre toute seule (on ne touche pas l'écran).
    const ordre = champsDuGenre(e.type);
    const suivant = enchainer && m.etat === "CONFIRMEE" ? ordre.slice(ordre.indexOf(c) + 1).find((k) => valeurPave(k).etat !== "CONFIRMEE") : undefined;
    setPave(suivant ?? null);
  };
  // Position stockée = depuis le DÉBUT du mur (coin gauche vu de l'intérieur).
  const position: Mesure | "impossible" = (() => {
    if (distance.mm === null) return NON_MESUREE;
    if (service) {
      // Un service est un point : la distance est prise à son centre, de l'un ou l'autre coin.
      const demi = Math.round((e.largeur.mm ?? CATALOGUE_ELEMENTS[e.type].largeurType) / 2);
      if (!depuisDroite) return { mm: Math.max(0, distance.mm - demi), etat: distance.etat };
      return longueurMurMm === null ? "impossible" : { mm: Math.max(0, longueurMurMm - distance.mm - demi), etat: distance.etat };
    }
    if (!depuisDroite) return distance;
    const p = positionDepuisDroite(distance.mm, e.largeur.mm, longueurMurMm);
    return p === null ? "impossible" : { mm: Math.round(p), etat: distance.etat === "CONFIRMEE" && e.largeur.etat === "CONFIRMEE" ? "CONFIRMEE" : "ESTIMEE" };
  })();
  const depasse = position !== "impossible" && position.mm !== null && e.largeur.mm !== null && longueurMurMm !== null && position.mm + e.largeur.mm > longueurMurMm + 3;
  const enregistrer = () => {
    if (position === "impossible") { toast.error("Pour compter depuis le coin de droite, il faut la longueur du mur et la largeur."); return; }
    surEnregistrer({ ...e, position, coin: null, relation: null, referenceRef: null });
  };
  return (
    <>
      <Feuille surFermer={surFermer} etiquette={LIBELLE_FAMILLE[famille]}>
        <div className="max-h-[85dvh] space-y-3 overflow-y-auto" data-feuille-element={e.ref} data-famille={famille}>
          <div className="flex items-center justify-between">
            <p className="font-semibold">{LIBELLE_FAMILLE[famille]} <span className="font-normal text-muted-foreground">· {nomMur}</span></p>
            <Button type="button" variant="ghost" size="icon" aria-label="Fermer" onClick={surFermer}><X className="h-5 w-5" /></Button>
          </div>
          <div className="grid grid-cols-2 gap-2" data-genres>
            {genres.map((g) => (
              <button key={g} type="button" data-genre-choix={g} onClick={() => setE((x) => changerGenre(x, g))}
                className={cn("min-h-12 rounded-lg border px-2 text-sm font-medium", e.type === g ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
                {LIBELLE_GENRE[g]}
              </button>
            ))}
          </div>
          {armoire && (
            <label className="flex items-center gap-3 rounded-lg border px-3 py-2 text-sm" data-bloc-continu>
              <input type="checkbox" className="h-5 w-5" checked={bloc} onChange={(ev) => setE((x) => ({
                ...x, nom: nomArmoire(x.type as GenreArmoire, ev.target.checked),
                largeur: ev.target.checked && x.largeur.etat !== "CONFIRMEE" ? NON_MESUREE : x.largeur,
              }))} />
              <span><span className="font-medium">Bloc continu</span> — plusieurs caissons qui se suivent : une seule longueur</span>
            </label>
          )}
          <div className="flex gap-2 text-sm">
            <span className="self-center text-muted-foreground">Compter depuis le coin</span>
            {(["gauche", "droite"] as const).map((c) => (
              <button key={c} type="button" data-depuis={c} onClick={() => setDepuisDroite(c === "droite")}
                className={cn("h-9 rounded-full border px-3", (c === "droite") === depuisDroite ? "border-primary bg-primary/10 font-semibold" : "")}>{c}</button>
            ))}
          </div>
          <p className="-mt-1 text-xs text-muted-foreground">Face au mur, depuis l&apos;intérieur de la pièce.</p>
          <div className="divide-y rounded-lg border">
            {champs.map((c) => (
              <button key={c.cle + c.libelle} type="button" data-champ={c.cle} onClick={() => setPave(c.cle)} className="flex min-h-14 w-full items-center justify-between gap-2 px-3 text-left">
                <span className="text-sm text-muted-foreground">{c.libelle}</span>
                <span className={cn("font-semibold tabular-nums", c.m.mm === null && "text-warning", c.m.etat === "ESTIMEE" && "font-normal text-muted-foreground")}>{t(c.m) ?? "+ mesure"}</span>
              </button>
            ))}
          </div>
          {escalier && (
            <div className="space-y-2 rounded-lg border p-3" data-escalier>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-muted-foreground">Nombre de contremarches<br /><span className="text-xs">(hauteurs à monter)</span></span>
                <div className="flex items-center gap-2">
                  <button type="button" data-marches="moins" aria-label="Une contremarche de moins" onClick={() => setE((x) => ({ ...x, nbMarches: Math.max(1, (x.nbMarches ?? escalier.nbSuggere ?? 13) - 1) }))} className="h-14 w-14 rounded-lg border text-2xl font-semibold">−</button>
                  <span className={cn("w-12 text-center text-2xl font-semibold tabular-nums", !e.nbMarches && "text-warning")} data-marches-valeur>{e.nbMarches ?? "?"}</span>
                  <button type="button" data-marches="plus" aria-label="Une contremarche de plus" onClick={() => setE((x) => ({ ...x, nbMarches: Math.min(40, (x.nbMarches ?? (escalier.nbSuggere ?? 13) - 1) + 1) }))} className="h-14 w-14 rounded-lg border text-2xl font-semibold">+</button>
                </div>
              </div>
              {!e.nbMarches && escalier.nbSuggere !== null && <p className="text-xs text-muted-foreground">Pour cette hauteur, on s&apos;attend à environ {escalier.nbSuggere} contremarches. Comptez-les sur place.</p>}
              {(escalier.contremarcheMm !== null || escalier.gironMm !== null) && (
                <p className="text-sm" data-escalier-calcul>
                  {escalier.contremarcheMm !== null && <>Hauteur de marche : <span className="font-semibold tabular-nums">{afficherMesure(Math.round(escalier.contremarcheMm), unite)}</span></>}
                  {escalier.contremarcheMm !== null && escalier.gironMm !== null && " · "}
                  {escalier.gironMm !== null && <>Giron : <span className="font-semibold tabular-nums">{afficherMesure(Math.round(escalier.gironMm), unite)}</span></>}
                </p>
              )}
              {escalier.alertes.map((a) => <p key={a} className="text-sm text-destructive" data-escalier-alerte>Hors repère : {a}.</p>)}
              {escalier.conforme && <p className="text-sm text-success" data-escalier-ok>Dans les repères du Code pour un escalier privé de logement.</p>}
              {!escalier.conforme && escalier.alertes.length === 0 && escalier.manque.length > 0 && <p className="text-xs text-muted-foreground">Reste à relever : {escalier.manque.join(", ")}.</p>}
              <p className="text-xs text-muted-foreground">Repères : marche de 4 7/8 à 7 7/8 po, giron de 8 1/4 à 14 po, largeur d&apos;au moins 33 7/8 po, échappée d&apos;au moins 6 pi 4 3/4 po. À valider selon le Code en vigueur et le type d&apos;escalier.</p>
            </div>
          )}
          {armoire && <p className="text-xs text-muted-foreground">Les valeurs « courantes » sont enregistrées comme estimées ; touchez-les pour entrer la vraie mesure.</p>}
          {position === "impossible" && <p className="text-sm text-warning">Depuis la droite : mesurez d&apos;abord le mur et la largeur.</p>}
          {depasse && <p className="text-sm text-destructive" data-depasse>Attention : dépasse la longueur du mur ({afficherMesure(longueurMurMm!, unite)}).</p>}
          <div className="grid grid-cols-2 gap-2">
            {!nouveau ? (
              <Button type="button" variant="outline" className="h-12 text-destructive" data-retirer-element onClick={async () => { if ((await confirmer("Retirer cet élément du mur ?"))) surRetirer(); }}>
                <Trash2 className="h-4 w-4" /> Retirer
              </Button>
            ) : <span />}
            <Button type="button" className="h-12" data-enregistrer-element onClick={enregistrer}><Check className="h-4 w-4" /> Enregistrer</Button>
          </div>
        </div>
      </Feuille>
      {pave && (
        <PaveMesure
          key={pave}
          titre={`${LIBELLE_GENRE[e.type as Genre] ?? CATALOGUE_ELEMENTS[e.type].libelle} — ${champs.find((c) => c.cle === pave)?.libelle ?? ""}`}
          uniteNue={uniteNue}
          zeroPermis={pave === "distance" || pave === "hauteurSol"}
          initiale={valeurPave(pave).mm !== null && valeurPave(pave).etat === "CONFIRMEE" ? afficherMesure(valeurPave(pave).mm!, unite) : null}
          surValider={(l) => { surUnite(l.unite); fixer(pave, { mm: l.mm, etat: "CONFIRMEE" }); }}
          surEffacer={() => fixer(pave, NON_MESUREE)}
          surFermer={() => setPave(null)}
        />
      )}
    </>
  );
}

/**
 * Îlot EXISTANT posé dans la pièce : largeur, profondeur, hauteur (pavé, dimensions courantes « estimées »),
 * orientation, et distance à DEUX murs (un de chaque sens) — converties en x / y du plan.
 */
function FeuilleIlot({ initial, nouveau, murs, contour, unite, surUnite, surEnregistrer, surRetirer, surFermer }: {
  initial: ElementSaisie;
  nouveau: boolean;
  murs: (MurAxe & { nom: string })[];
  contour: Pt[];
  unite: UniteSaisie;
  surUnite: (u: UniteSaisie) => void;
  surEnregistrer: (e: ElementSaisie) => void;
  surRetirer: () => void;
  surFermer: () => void;
}) {
  const [e, setE] = useState(initial);
  const ref0 = mursDeReference(initial, murs, !nouveau);
  const [murX, setMurX] = useState<string | null>(ref0.X?.ref ?? null);
  const [murY, setMurY] = useState<string | null>(ref0.Y?.ref ?? null);
  const dist0 = (m: MurAxe | null, etat: Mesure["etat"]): Mesure => (m ? { mm: Math.max(0, Math.round(distanceAuMur(initial, m))), etat: etat === "CONFIRMEE" ? "CONFIRMEE" : "ESTIMEE" } : NON_MESUREE);
  const [dX, setDX] = useState<Mesure>(dist0(ref0.X, initial.x!.etat));
  const [dY, setDY] = useState<Mesure>(dist0(ref0.Y, initial.y!.etat));
  const [pave, setPave] = useState<null | "largeur" | "profondeur" | "hauteur" | "dX" | "dY">(null);
  const mx = murs.find((m) => m.ref === murX) ?? null, my = murs.find((m) => m.ref === murY) ?? null;
  const cote = (m: MurAxe) => (m.axe === "X" ? (m.interieur === 1 ? "ouest" : "est") : m.interieur === 1 ? "nord" : "sud");
  const t = (m: Mesure) => (m.mm === null ? null : `${m.etat === "ESTIMEE" ? "~" : ""}${afficherMesure(m.mm, unite)}${m.etat === "ESTIMEE" ? " (courant)" : ""}`);
  const tD = (m: Mesure) => (m.mm === null ? null : `${m.etat === "ESTIMEE" ? "~" : ""}${afficherMesure(m.mm, unite)}${m.etat === "ESTIMEE" ? " (à mesurer)" : ""}`);
  /** Îlot à jour : x / y recalculés depuis les distances (avec les dimensions actuelles). */
  const resultat = (): ElementSaisie => {
    let r = e;
    if (mx && dX.mm !== null) r = { ...r, x: { mm: Math.max(0, coordDepuisDistance(r, mx, dX.mm)), etat: "ESTIMEE" } };
    if (my && dY.mm !== null) r = { ...r, y: { mm: Math.max(0, coordDepuisDistance(r, my, dY.mm)), etat: "ESTIMEE" } };
    // Place CONFIRMÉE seulement si les deux distances ont été tapées (et la dimension qui compte quand on mesure
    // depuis le mur « d'en face » : l'îlot s'appuie alors sur sa largeur ou sa profondeur).
    const tourne = r.rotation === 90 || r.rotation === 270;
    // dimension de l'îlot le long de l'axe du mur (x pour un mur « X ») : largeur à 0°, profondeur à 90°
    const dimLeLong = (m: MurAxe) => ((m.axe === "X") !== tourne ? r.largeur : r.profondeur);
    const dimOk = (m: MurAxe | null) => !m || m.interieur === 1 || dimLeLong(m).etat === "CONFIRMEE";
    const etat: Mesure["etat"] = dX.etat === "CONFIRMEE" && dY.etat === "CONFIRMEE" && dimOk(mx) && dimOk(my) ? "CONFIRMEE" : "ESTIMEE";
    return { ...r, x: { mm: r.x!.mm, etat }, y: { mm: r.y!.mm, etat } };
  };
  const r = resultat();
  const { lx, ly } = encombrement(r);
  const dehors = [[0, 0], [lx, 0], [lx, ly], [0, ly]].some(([a, b]) => !dansContour({ x: r.x!.mm! + a + (a ? -1 : 1), y: r.y!.mm! + b + (b ? -1 : 1) }, contour));
  const champs: { cle: NonNullable<typeof pave>; libelle: string; m: Mesure; texte: string | null }[] = [
    { cle: "largeur", libelle: "Largeur (le long)", m: e.largeur, texte: t(e.largeur) },
    { cle: "profondeur", libelle: "Profondeur", m: e.profondeur, texte: t(e.profondeur) },
    { cle: "hauteur", libelle: "Hauteur", m: e.hauteur, texte: t(e.hauteur) },
  ];
  const fixer = (c: NonNullable<typeof pave>, m: Mesure) => {
    if (c === "dX") setDX(m);
    else if (c === "dY") setDY(m);
    else setE((x) => ({ ...x, [c]: m }));
    setPave(null);
  };
  const choixMur = (axe: "X" | "Y", val: string | null, set: (v: string) => void, setD: (m: Mesure) => void) => (
    <select className="h-9 rounded-md border bg-background px-2 text-sm" data-mur-reference={axe} value={val ?? ""} onChange={(ev) => {
      const m = murs.find((x) => x.ref === ev.target.value);
      if (!m) return;
      set(m.ref);
      // la distance affichée suit le mur choisi (estimée tant qu'elle n'est pas retapée)
      // distance relue depuis la place actuelle : confirmée si la place l'est déjà
      setD({ mm: Math.max(0, Math.round(distanceAuMur(resultat(), m))), etat: resultat().x!.etat === "CONFIRMEE" ? "CONFIRMEE" : "ESTIMEE" });
    }}>
      {murs.filter((m) => m.axe === axe).map((m) => <option key={m.ref} value={m.ref}>{m.nom} ({cote(m)})</option>)}
    </select>
  );
  const libellePave = pave === "dX" ? `Distance au ${mx?.nom ?? "mur"}` : pave === "dY" ? `Distance au ${my?.nom ?? "mur"}` : champs.find((c) => c.cle === pave)?.libelle ?? "";
  const valeurPave = (c: NonNullable<typeof pave>): Mesure => (c === "dX" ? dX : c === "dY" ? dY : e[c]);
  return (
    <>
      <Feuille surFermer={surFermer} etiquette="Îlot existant" ignorerClicsMs={nouveau ? 450 : 0}>
        <div className="max-h-[85dvh] space-y-3 overflow-y-auto" data-feuille-ilot={e.ref}>
          <div className="flex items-center justify-between">
            <p className="font-semibold">Îlot existant</p>
            <Button type="button" variant="ghost" size="icon" aria-label="Fermer" onClick={surFermer}><X className="h-5 w-5" /></Button>
          </div>
          <div className="divide-y rounded-lg border">
            {champs.map((c) => (
              <button key={c.cle} type="button" data-champ={c.cle} onClick={() => setPave(c.cle)} className="flex h-12 w-full items-center justify-between px-3 text-left">
                <span className="text-sm text-muted-foreground">{c.libelle}</span>
                <span className={cn("font-semibold tabular-nums", c.m.mm === null && "text-warning", c.m.etat === "ESTIMEE" && "font-normal text-muted-foreground")}>{c.texte ?? "+ mesure"}</span>
              </button>
            ))}
          </div>
          <div className="flex gap-2 text-sm" data-orientation>
            <span className="self-center text-muted-foreground">Le long de</span>
            {([[0, "est-ouest"], [90, "nord-sud"]] as const).map(([rot, lib]) => (
              <button key={rot} type="button" data-rotation={rot} onClick={() => setE((x) => ({ ...x, rotation: rot }))}
                className={cn("h-9 rounded-full border px-3", (e.rotation ?? 0) % 180 === rot ? "border-primary bg-primary/10 font-semibold" : "")}>{lib}</button>
            ))}
          </div>
          <p className="text-sm font-medium">Distance à deux murs <span className="font-normal text-muted-foreground">(du mur au bord de l&apos;îlot)</span></p>
          <div className="space-y-2">
            {([["X", murX, setMurX, dX, setDX, "dX"], ["Y", murY, setMurY, dY, setDY, "dY"]] as const).map(([axe, val, set, d, setD, cle]) => (
              <div key={axe} className="flex items-center gap-2">
                {choixMur(axe, val, set, setD)}
                <button type="button" data-champ={cle} onClick={() => setPave(cle)} className="flex h-11 flex-1 items-center justify-end rounded-md border px-3">
                  <span className={cn("font-semibold tabular-nums", d.mm === null && "text-warning", d.etat === "ESTIMEE" && "font-normal text-muted-foreground")}>{tD(d) ?? "+ mesure"}</span>
                </button>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Les valeurs « courantes » et les distances « à mesurer » sont enregistrées comme estimées ; touchez-les pour entrer la vraie mesure.</p>
          {dehors && <p className="text-sm text-destructive" data-ilot-dehors>Attention : avec ces mesures, l&apos;îlot dépasse la pièce. Vérifiez les distances et les dimensions.</p>}
          <div className="grid grid-cols-2 gap-2">
            {!nouveau ? (
              <Button type="button" variant="outline" className="h-12 text-destructive" data-retirer-element onClick={async () => { if (await confirmer("Retirer cet îlot de la pièce ?")) surRetirer(); }}>
                <Trash2 className="h-4 w-4" /> Retirer
              </Button>
            ) : <span />}
            <Button type="button" className="h-12" data-enregistrer-element onClick={() => surEnregistrer(resultat())}><Check className="h-4 w-4" /> Enregistrer</Button>
          </div>
        </div>
      </Feuille>
      {pave && (
        <PaveMesure
          titre={libellePave}
          zeroPermis={pave === "dX" || pave === "dY"}
          initiale={valeurPave(pave).mm !== null && valeurPave(pave).etat === "CONFIRMEE" ? afficherMesure(valeurPave(pave).mm!, unite) : null}
          surValider={(l) => { surUnite(l.unite); fixer(pave, { mm: l.mm, etat: "CONFIRMEE" }); }}
          surEffacer={() => fixer(pave, NON_MESUREE)}
          surFermer={() => setPave(null)}
        />
      )}
    </>
  );
}

/** Choix compact du type de pièce (11 types en pastilles, deux colonnes) ; nom en option pour une nouvelle pièce. */
function FeuilleType({ titre, actuel, avecNom, surChoisir, surFermer }: {
  titre: string;
  actuel: TypePiece | null;
  avecNom: boolean;
  surChoisir: (t: TypePiece, nom: string) => void;
  surFermer: () => void;
}) {
  const [nom, setNom] = useState("");
  return (
    <Feuille surFermer={surFermer} etiquette={titre}>
      <div className="max-h-[85dvh] space-y-3 overflow-y-auto" data-choix-type>
        <div className="flex items-center justify-between">
          <p className="font-semibold">{titre}</p>
          <Button type="button" variant="ghost" size="icon" aria-label="Fermer" onClick={surFermer}><X className="h-5 w-5" /></Button>
        </div>
        {avecNom && <Input aria-label="Nom de la nouvelle pièce" data-nom-suivante className="h-11" placeholder="Nom (facultatif, ex. Chambre des maîtres)" value={nom} maxLength={120} onChange={(e) => setNom(e.target.value)} />}
        <div className="grid grid-cols-2 gap-2">
          {TYPES_PIECE.map((t) => (
            <button key={t} type="button" data-type-choix={t} onClick={() => surChoisir(t, nom)}
              className={cn("h-12 rounded-full border px-3 text-sm font-medium", actuel === t ? "border-primary bg-primary text-primary-foreground" : "bg-card active:bg-muted")}>
              {libelleTypePiece(t)}
            </button>
          ))}
        </div>
      </div>
    </Feuille>
  );
}
