"use client";

/**
 * Page client du configurateur (/c/[token]) : 3D (murs qui s'effacent tout seuls, caméra qui va vers ce qui change),
 * plan 2D, jour / soir, panneau de choix avec images des options, récapitulatif avant l'envoi. Aucun prix.
 * Sur cellulaire : 3D plein écran et panneau en tiroir qu'on glisse.
 * Notes du client (A1) : « Ajouter une note » puis toucher un endroit de la 3D ; épingles numérotées, modifiables tant
 * qu'elles ne sont pas envoyées. Galerie « Mes images » (A2) : instantanés de la vue (ou image réaliste) gardés sur
 * l'appareil. Notes et images partent SEULEMENT avec « Envoyer mes choix ».
 * Progression gardée sur le serveur (A3) : choix en cours, combinaisons, notes et images non envoyées sont sauvegardés
 * avec le lien (progression-serveur.ts) et retrouvés sur un autre appareil. Ce n'est pas un envoi.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FiniCatalogueEntree } from "@/lib/configurateur-3d/materials/catalogue";
import { texteChoix } from "@/lib/configurateur-3d/scene/client";
import { planSvg } from "@/lib/configurateur-3d/plan-svg";
import { completerChoix, type Choix, type ConfigScene, type Vue } from "@/lib/configurateur-3d/scene/schema";
import type { BrouillonClient } from "@/lib/configurateur-3d/brouillon-client";
import { ecrireRetires, lireRetires, retiresDe, retiresVides, useProgressionServeur, type Retires } from "./progression-serveur";
import { PanneauClient, sectionDe } from "./panneau-client";
import { sectionMasquee } from "@/lib/configurateur-3d/scene/menu-client";
import { Vue3d, type Vue3dPoignee } from "./vue-3d";
import { useVignettes } from "./vignettes";
import { useSuivi } from "./suivi-client";
import { BoutonPhoto, usePhotoAffichee } from "./bouton-photo";
import { ecrireGalerie, lireGalerie, reduireEnJpeg, type ImageGalerie } from "./galerie-client";
import { MAX_IMAGES_GALERIE, MAX_NOTES_CLIENT, MAX_TEXTE_NOTE_CLIENT } from "@/lib/configurateur-3d/notes-client";
import type { Pioche } from "@/lib/configurateur-3d/rendu/moteur";
import { SelecteurPlan } from "./selecteur-plan";
import { CarteAmenagement } from "./amenagements-armoire";
import { optionsAmenagement } from "@/lib/configurateur-3d/scene/client";
import { BarreOutils } from "./barre-outils";
import { allumeLaLumiere } from "@/lib/configurateur-3d/scene/eclairage-armoires";
import s from "./configurateur.module.css";

export interface MarqueClient {
  nom: string;
  /** Texte du logo quand il n'y a pas d'image (ex. « OPERATRICE »). */
  logoTexte?: string;
  logoUrl?: string | null;
  /** Logo vectoriel intégré (opératrice). */
  logoSvg?: { svg: string; viewBox: string } | null;
  couleurs: { ink: string; bg: string; accent: string; accentLeger: string; ligne: string; attenue: string };
  police?: string;
  pied: string;
}

interface Props {
  token: string;
  scene: ConfigScene;
  catalogue: FiniCatalogueEntree[];
  marque: MarqueClient;
  /** Choix déjà envoyés (le client revient sur la page). */
  dejaEnvoye?: boolean;
  /** Image de la première vue, montrée pendant le chargement de la 3D. */
  apercu?: string | null;
  /** Autres pièces du même client partagées (« Vos pièces : Cuisine · Salle de bain ») ; vide : une seule pièce. */
  pieces?: { token: string; nom: string; courante: boolean }[];
  /** Progression gardée sur le serveur (A3), relue à l'ouverture (autre appareil). */
  brouillon?: BrouillonClient | null;
}

const CLE_AIDE = "configurateur-aide-vue";
/** Même requête que le CSS : tiroir du bas seulement sur un écran étroit ET assez haut (téléphone debout, iPad debout).
 *  Téléphone couché : choix à droite, comme sur ordinateur. */
const REQUETE_TIROIR = "(max-width: 860px) and (min-height: 521px)";

/** Le client a déjà ouvert une porte ou un tiroir en la touchant : plus d'info-bulle « Toucher pour ouvrir ». */
const CLE_OUVRIR = "configurateur-ouvrir-vu";

export function PageClientConfigurateur({ token, scene, catalogue, marque, dejaEnvoye, apercu, pieces, brouillon }: Props) {
  const vue = useRef<Vue3dPoignee>(null);
  // choix en cours : repris de la progression gardée sur le serveur (A3), sinon ceux de départ
  const [choix, setChoix] = useState<Choix>(() => completerChoix(scene, brouillon?.choix?.valeur ?? null));
  /** Date du dernier choix fait par le client (0 = jamais : rien à sauvegarder). */
  const choixLe = useRef(brouillon?.choix?.le ?? 0);
  const [flash, setFlash] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [aide, setAide] = useState(false);
  const [message, setMessage] = useState("");
  const [etat, setEtat] = useState<"choix" | "envoi" | "envoye">(dejaEnvoye ? "envoye" : "choix");
  const [modifier, setModifier] = useState(false);
  const [plan, setPlan] = useState(false);
  // ambiance de départ réglée par l'équipe (client.ambiance) ; défaut : jour
  const [soir, setSoir] = useState(scene.client.ambiance === "soir");
  const [suivre, setSuivre] = useState(true);
  const [recap, setRecap] = useState<{ image: string | null; blob: Blob | null } | null>(null);
  const [tiroir, setTiroir] = useState(42);
  // gros plan sur un détail (« Voir de près », ou « Suivre » quand on change un style) : la vue d'avant pour « Revenir »
  const [dePres, setDePres] = useState(false);
  const avantDePres = useRef<ReturnType<Vue3dPoignee["vueCourante"]>>(null);
  const estCellulaire = () => typeof window !== "undefined" && !!window.matchMedia?.(REQUETE_TIROIR).matches;
  /** Pixels cachés en bas de la 3D par la barre d'outils. Cellulaire : la 3D s'arrête au haut du tiroir (classe .toile),
   *  seule la barre d'outils posée au-dessus du tiroir la cache. */
  const basCache = () => (estCellulaire() ? 112 : 64);
  const garderVueAvant = () => { if (!dePres) avantDePres.current = vue.current?.vueCourante() ?? null; };
  const voirDePres = (q: { style?: string; role?: string }) => {
    garderVueAvant();
    setPlan(false); setATouche(true);
    const cadrer = () => {
      if (vue.current?.cadrerDetail(q, { basLibre: basCache() })) { setDePres(true); noter(`dePres:${q.style ?? q.role}`); return true; }
      return false;
    };
    // cellulaire : le tiroir se baisse d'abord pour laisser voir le gros plan ; on cadre une fois la 3D agrandie
    if (estCellulaire() && tiroir > 14) { setTiroir(14); setTimeout(cadrer, 300); } else cadrer();
  };
  const revenirDePres = () => {
    const v = avantDePres.current;
    if (v) vue.current?.setVue({ id: "avant-gros-plan", titre: "", ...v } as Vue);
    setDePres(false);
    if (estCellulaire() && tiroir < 30) setTiroir(42);
  };
  // rotation de présentation : jusqu'au premier choix ou geste du client
  const [aTouche, setATouche] = useState(false);
  const photoAffichee = usePhotoAffichee();
  const photo = useRef<{ lancer: () => void; occupe: boolean } | null>(null);
  const [visite, setVisite] = useState(false);
  // armoire ouverte dont le client règle l'aménagement (F3) ; null : carte fermée
  const [armoireAm, setArmoireAm] = useState<string | null>(null);
  /** Une armoire touchée et ouverte (porte, tiroir ou intérieur) montre sa carte « Aménagement » s'il y a quelque chose à choisir. */
  function verifierAmenagement(p: Pioche | null) {
    if (!scene.amenagements || !p?.module) { if (!p?.ouvrant) setArmoireAm(null); return; }
    const etat = vue.current?.moteur()?.etatOuverture() ?? {};
    const ouverte = Object.entries(etat).some(([id, v]) => v && id.startsWith(`${p.module}#`));
    const a = ouverte ? optionsAmenagement(scene, choix, p.module) : null;
    setArmoireAm(a?.possible ? p.module : null);
  }
  // portes et tiroirs (F2) : ouverts / total de la scène
  const [armoires, setArmoires] = useState({ ouverts: 0, total: 0 });
  // découverte : info-bulle « Toucher pour ouvrir » jusqu'à la première ouverture, astuce une fois (cellulaire : pas de survol)
  const [ouvrirVu, setOuvrirVu] = useState(true);
  useEffect(() => { try { setOuvrirVu(!!localStorage.getItem(CLE_OUVRIR)); } catch { /* navigation privée */ } }, []);
  const marquerOuvrirVu = () => { if (ouvrirVu) return; setOuvrirVu(true); try { localStorage.setItem(CLE_OUVRIR, "1"); } catch { /* rien */ } };
  // pavé de flèches : on garde le doigt appuyé pour avancer
  const repete = useRef<ReturnType<typeof setInterval> | null>(null);
  const appui = (avant: number, tourner: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      vue.current?.deplacer(avant, 0, tourner);
      if (repete.current) clearInterval(repete.current);
      repete.current = setInterval(() => vue.current?.deplacer(avant, 0, tourner), 50);
    },
    onPointerUp: () => { if (repete.current) clearInterval(repete.current); repete.current = null; },
    onPointerCancel: () => { if (repete.current) clearInterval(repete.current); repete.current = null; },
  });
  const vignettes = useVignettes(scene, catalogue, choix);
  const { noter, noterChoix } = useSuivi(token);
  // Favoris (E4) : jusqu'à 3 combinaisons gardées sur l'appareil du client, comparées puis envoyées ensemble
  const cleFavoris = `configurateur-favoris-${token.slice(0, 16)}`;
  const [favoris, setFavoris] = useState<Favori[]>([]);
  const [comparer, setComparer] = useState(false);
  const [envoyerFavoris, setEnvoyerFavoris] = useState(false);
  useEffect(() => {
    try { const f = JSON.parse(localStorage.getItem(cleFavoris) ?? "[]"); if (Array.isArray(f)) setFavoris(f.slice(0, 3)); } catch { /* rien */ }
  }, [cleFavoris]);
  // éléments retirés sur cet appareil (pierres tombales de la progression : un autre appareil ne les fait pas revenir)
  const cleRetires = `configurateur-retires-${token.slice(0, 16)}`;
  const retires = useRef<Retires>(retiresVides());
  const [lusLocal, setLusLocal] = useState({ retires: false, galerie: false });
  useEffect(() => { retires.current = lireRetires(cleRetires); setLusLocal((l) => ({ ...l, retires: true })); }, [cleRetires]);
  const retirer = (table: keyof Retires, ids: string[]) => {
    if (!ids.length) return;
    const le = Date.now();
    retires.current = { ...retires.current, [table]: { ...retires.current[table], ...Object.fromEntries(ids.map((i) => [i, le])) } };
    ecrireRetires(cleRetires, retires.current);
  };
  const favorisRef = useRef<Favori[]>([]);
  favorisRef.current = favoris;
  const ecrireFavoris = (f: Favori[]) => { setFavoris(f); favorisRef.current = f; try { localStorage.setItem(cleFavoris, JSON.stringify(f)); } catch { /* stockage plein */ } };
  const garderFavoris = (f: Favori[]) => {
    const le = Date.now();
    retirer("favoris", favorisRef.current.filter((a) => !f.some((b) => b.libelle === a.libelle)).map((a) => a.libelle));
    ecrireFavoris(f.map((x) => (favorisRef.current.includes(x) ? x : { ...x, le })));
  };

  // Notes du client (A1) : sur l'appareil jusqu'à l'envoi (localStorage), puis gardées grises « envoyées »
  const cleNotes = `configurateur-notes-${token.slice(0, 16)}`;
  const [notes, setNotes] = useState<NoteLocale[]>([]);
  const [modeNote, setModeNote] = useState(false);
  const [brouillonNote, setBrouillonNote] = useState<BrouillonNote | null>(null);
  useEffect(() => {
    try { const n = JSON.parse(localStorage.getItem(cleNotes) ?? "[]"); if (Array.isArray(n)) setNotes(n.filter((x) => x && typeof x.texte === "string" && Array.isArray(x.point)).slice(0, 60)); } catch { /* rien */ }
  }, [cleNotes]);
  const notesRef = useRef<NoteLocale[]>([]);
  notesRef.current = notes;
  const ecrireNotes = (n: NoteLocale[]) => { setNotes(n); notesRef.current = n; try { localStorage.setItem(cleNotes, JSON.stringify(n)); } catch { /* stockage plein */ } };
  const garderNotes = (n: NoteLocale[]) => {
    const le = Date.now();
    retirer("notes", notesRef.current.filter((a) => !n.some((b) => b.id === a.id)).map((a) => a.id));
    ecrireNotes(n.map((x) => (notesRef.current.includes(x) ? x : { ...x, le })));
  };
  const notesAEnvoyer = notes.filter((n) => !n.envoyee);
  const epingles = useMemo(() => notes.map((n, i) => ({ id: n.id, numero: i + 1, point: n.point, couleur: n.envoyee ? "#8a8285" : marque.couleurs.accent })), [notes, marque.couleurs.accent]);
  function enregistrerNote() {
    const b = brouillonNote;
    if (!b) return;
    const texte = b.texte.trim().slice(0, MAX_TEXTE_NOTE_CLIENT);
    if (!texte) return;
    if (b.id) garderNotes(notes.map((n) => (n.id === b.id ? { ...n, texte } : n)));
    else {
      garderNotes([...notes, { id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, point: b.point, zoneId: b.zoneId ?? null, elementId: b.elementId ?? null, texte }]);
      noter("note");
      afficher("Note ajoutée. Elle partira avec vos choix.");
    }
    setBrouillonNote(null);
  }

  // Galerie « Mes images » (A2) : sur l'appareil (IndexedDB), 6 au plus, JPEG réduit
  const cleGalerie = `galerie-${token.slice(0, 16)}`;
  const [galerie, setGalerie] = useState<ImageGalerie[]>([]);
  useEffect(() => { lireGalerie(cleGalerie).then((g) => { setGalerie(g.slice(0, MAX_IMAGES_GALERIE)); setLusLocal((l) => ({ ...l, galerie: true })); }); }, [cleGalerie]);
  const urlsGalerie = useMemo(() => Object.fromEntries(galerie.map((g) => [g.id, URL.createObjectURL(g.blob)])), [galerie]);
  useEffect(() => () => { for (const u of Object.values(urlsGalerie)) URL.revokeObjectURL(u); }, [urlsGalerie]);
  const galerieRef = useRef(galerie);
  galerieRef.current = galerie;
  const ecrireGalerieLocale = (g: ImageGalerie[]) => { setGalerie(g); galerieRef.current = g; void ecrireGalerie(cleGalerie, g); };
  const garderGalerie = (g: ImageGalerie[]) => {
    retirer("images", galerieRef.current.filter((a) => !g.some((b) => b.id === a.id)).map((a) => a.id));
    ecrireGalerieLocale(g);
  };
  async function ajouterAGalerie(b: Blob, source: ImageGalerie["source"]): Promise<void> {
    if (galerieRef.current.length >= MAX_IMAGES_GALERIE) {
      afficher(`${MAX_IMAGES_GALERIE} images au plus : retirez-en une dans « Mes images ».`);
      throw new Error("galerie pleine");
    }
    const jpeg = await reduireEnJpeg(b);
    garderGalerie([...galerieRef.current, { id: `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, blob: jpeg, source, le: Date.now() }]);
    noter("image");
  }
  async function enregistrerDansGalerie() {
    const b = await vue.current?.capturer({ legende }).catch(() => null);
    if (!b) return;
    try { await ajouterAGalerie(b, "vue"); afficher("Image enregistrée dans « Mes images »."); } catch { /* message déjà affiché */ }
  }
  function telechargerImage(g: ImageGalerie, i: number) {
    const a = document.createElement("a");
    a.href = urlsGalerie[g.id];
    a.download = `mon-projet-${i + 1}.jpg`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  useEffect(() => {
    try { if (!localStorage.getItem(CLE_AIDE)) setAide(true); } catch { setAide(true); }
    fetch(`/api/public/configurateur/${encodeURIComponent(token)}/vue`, { method: "POST", keepalive: true }).catch(() => undefined);
  }, [token]);
  const fermerAide = () => { setAide(false); try { localStorage.setItem(CLE_AIDE, "1"); } catch { /* navigation privée */ } };

  const afficher = (t: string) => { setToast(t); setTimeout(() => setToast(null), 4000); };
  const astuceOuvrir = useRef(false);
  useEffect(() => {
    if (astuceOuvrir.current || aide || ouvrirVu || !armoires.total) return;
    const t = setTimeout(() => { astuceOuvrir.current = true; afficher("Astuce : touchez une porte, un tiroir ou un électroménager pour l'ouvrir."); }, 1200);
    return () => clearTimeout(t);
  }, [aide, ouvrirVu, armoires.total]); // eslint-disable-line react-hooks/exhaustive-deps
  const changer = useCallback((p: Partial<Choix>) => {
    noterChoix(p);
    choixLe.current = Date.now();
    setChoix((c) => ({
      variantes: { ...c.variantes, ...(p.variantes ?? {}) }, finis: { ...c.finis, ...(p.finis ?? {}) }, murs: { ...(c.murs ?? {}), ...(p.murs ?? {}) }, styles: { ...(c.styles ?? {}), ...(p.styles ?? {}) },
      // aménagements intérieurs par armoire (F3) : seulement si la page en a
      ...(c.amenagements || p.amenagements ? { amenagements: { ...(c.amenagements ?? {}), ...(p.amenagements ?? {}) } } : {}),
    }));
    setPlan(false);
    setATouche(true);
    // éclairage des armoires allumé : passer au soir pour le voir
    if (allumeLaLumiere(p.styles)) setSoir(true);
  }, [noterChoix]);

  // ── Progression gardée sur le serveur (A3) ─────────────────────────────────
  const choixRef = useRef(choix);
  choixRef.current = choix;
  const construireBrouillon = (): BrouillonClient => {
    const r = retires.current;
    const tombes = (t: Record<string, number>) => Object.fromEntries(Object.entries(t).map(([k, le]) => [k, { le, supprime: true as const }]));
    return {
      v: 1,
      choix: choixLe.current ? { valeur: choixRef.current, le: choixLe.current } : null,
      favoris: { ...Object.fromEntries(Object.entries(r.favoris).map(([k, le]) => [k, { libelle: k, le, supprime: true as const }])), ...Object.fromEntries(favorisRef.current.map((f) => [f.libelle, { libelle: f.libelle, choix: f.choix, vignette: f.vignette, le: f.le ?? 1 }])) },
      notes: { ...tombes(r.notes), ...Object.fromEntries(notesRef.current.map((n) => [n.id, { point: n.point, texte: n.texte, zoneId: n.zoneId ?? null, elementId: n.elementId ?? null, ...(n.envoyee ? { envoyee: true } : {}), le: n.le ?? 1 }])) },
      images: { ...tombes(r.images), ...Object.fromEntries(galerieRef.current.map((g) => [g.id, { source: g.source, ...(g.envoyee ? { envoyee: true } : {}), le: g.le }])) },
    };
  };
  const telechargements = useRef(new Set<string>());
  const appliquerBrouillon = (b: BrouillonClient) => {
    retires.current = retiresDe(b, retires.current);
    ecrireRetires(cleRetires, retires.current);
    if (b.choix && b.choix.le > choixLe.current) {
      choixLe.current = b.choix.le;
      setChoix(completerChoix(scene, b.choix.valeur));
    }
    const favs = Object.values(b.favoris).filter((f) => !f.supprime && f.choix).sort((x, y) => x.libelle.localeCompare(y.libelle))
      .map((f) => ({ libelle: f.libelle, choix: f.choix!, vignette: f.vignette ?? "", le: f.le }));
    if (JSON.stringify(favs) !== JSON.stringify(favorisRef.current)) ecrireFavoris(favs);
    const nn = Object.entries(b.notes).filter(([, n]) => !n.supprime && n.point && n.texte).sort(([a], [c]) => a.localeCompare(c))
      .map(([id, n]) => ({ id, point: n.point!, texte: n.texte!, zoneId: n.zoneId ?? null, elementId: n.elementId ?? null, ...(n.envoyee ? { envoyee: true } : {}), le: n.le }));
    if (JSON.stringify(nn) !== JSON.stringify(notesRef.current)) ecrireNotes(nn);
    // images : celles retirées ailleurs disparaissent, l'état « envoyée » suit, celles d'un autre appareil sont téléchargées
    const g = galerieRef.current.filter((x) => b.images[x.id] && !b.images[x.id].supprime).map((x) => {
      const im = b.images[x.id];
      return im.le > x.le ? { ...x, le: im.le, envoyee: !!im.envoyee } : x;
    });
    if (g.length !== galerieRef.current.length || g.some((x, i) => x !== galerieRef.current[i])) ecrireGalerieLocale(g);
    for (const [id, im] of Object.entries(b.images)) {
      if (im.supprime || !im.enLigne || telechargements.current.has(id) || galerieRef.current.some((x) => x.id === id)) continue;
      telechargements.current.add(id);
      fetch(`/api/public/configurateur/${encodeURIComponent(token)}/brouillon/image/${encodeURIComponent(id)}`).then((r) => (r.ok ? r.blob() : null)).then((blob) => {
        if (!blob || galerieRef.current.some((x) => x.id === id) || galerieRef.current.length >= MAX_IMAGES_GALERIE) return;
        const nouvelle: ImageGalerie = { id, blob, source: im.source === "realiste" ? "realiste" : "vue", le: im.le, ...(im.envoyee ? { envoyee: true } : {}) };
        ecrireGalerieLocale([...galerieRef.current, nouvelle].sort((x, y) => x.id.localeCompare(y.id)));
      }).catch(() => undefined).finally(() => telechargements.current.delete(id));
    }
  };
  useProgressionServeur({
    token,
    initial: brouillon ?? null,
    pret: lusLocal.retires && lusLocal.galerie,
    signature: JSON.stringify([choixLe.current, favoris.map((f) => [f.libelle, f.le]), notes.map((n) => [n.id, n.le, n.envoyee]), galerie.map((g) => [g.id, g.le, g.envoyee])]),
    construire: construireBrouillon,
    appliquer: appliquerBrouillon,
    imageLocale: (id) => { const x = galerieRef.current.find((g) => g.id === id); return x ? { blob: x.blob, source: x.source, le: x.le } : null; },
  });

  const legende = `${marque.logoTexte ? marque.logoTexte.split("").join(" ") : marque.nom}   ·   ${scene.client.titre}`;
  // plan 2D : vue d'ensemble ou une pièce
  const [planPiece, setPlanPiece] = useState<string | null>(null);
  const svgPlan = useMemo(() => (plan ? planSvg(scene, choix, { client: true, catalogue, largeurPx: 1100, piece: planPiece }) : ""), [plan, scene, choix, catalogue, planPiece]);

  async function enregistrerImage() {
    const b = await vue.current?.capturer({ legende });
    if (!b) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = "mon-projet-3d.png";
    document.body.appendChild(a); a.click(); a.remove();
    noter("image");
    afficher("Image enregistrée dans vos téléchargements.");
  }

  async function garderCombinaison() {
    if (favoris.length >= 3) return;
    const lettre = (["A", "B", "C"] as const).find((l) => !favoris.some((f) => f.libelle === `Option ${l}`)) ?? "A";
    let vignette = "";
    try {
      const b = await vue.current?.capturer();
      if (b) vignette = await reduireImage(b, 360);
    } catch { /* sans vignette */ }
    garderFavoris([...favoris, { libelle: `Option ${lettre}`, choix, vignette }]);
    noter("favori");
    afficher(`Combinaison gardée : Option ${lettre}.`);
  }

  async function ouvrirRecap() {
    setPlan(false);
    const b = await vue.current?.capturer({ legende }).catch(() => null);
    setRecap({ blob: b ?? null, image: b ? URL.createObjectURL(b) : null });
  }

  async function envoyer() {
    setEtat("envoi");
    try {
      const fd = new FormData();
      fd.set("choix", JSON.stringify(choix));
      if (envoyerFavoris && favoris.length) {
        // une image par combinaison : la 3D prend chaque combinaison le temps d'une capture
        const m = vue.current?.moteur();
        fd.set("options", JSON.stringify(favoris.map((f) => ({ libelle: f.libelle, choix: f.choix }))));
        for (const [i, f] of favoris.entries()) {
          if (!m) break;
          m.setChoix(f.choix, { fondu: false });
          const b = await m.capturer({ legende: `${legende}   ·   ${f.libelle}` }).catch(() => null);
          if (b) fd.set(`image${i}`, b, `option-${i + 1}.png`);
        }
        m?.setChoix(choix, { fondu: false });
      }
      fd.set("message", message.slice(0, 2000));
      fd.set("appareil", `${window.innerWidth}x${window.innerHeight}`);
      if (recap?.blob && !(envoyerFavoris && favoris.length)) fd.set("image", recap.blob, "mon-projet-3d.png");
      // notes et images du client : seulement celles pas encore envoyées
      const nn = notesAEnvoyer.slice(0, MAX_NOTES_CLIENT);
      if (nn.length) fd.set("notes", JSON.stringify(nn.map((n) => ({ x: n.point[0], y: n.point[1], z: n.point[2], texte: n.texte, zoneId: n.zoneId, elementId: n.elementId }))));
      const ii = galerie.filter((g) => !g.envoyee).slice(0, MAX_IMAGES_GALERIE);
      for (const [i, g] of ii.entries()) fd.set(`galerie${i}`, g.blob, `image-${i + 1}.jpg`);
      const r = await fetch(`/api/public/configurateur/${encodeURIComponent(token)}/choix`, { method: "POST", body: fd });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.erreur ?? "Envoi impossible");
      }
      if (nn.length) garderNotes(notes.map((n) => (nn.some((x) => x.id === n.id) ? { ...n, envoyee: true } : n)));
      if (ii.length) garderGalerie(galerie.map((g) => (ii.some((x) => x.id === g.id) ? { ...g, envoyee: true, le: Date.now() } : g)));
      setRecap(null);
      setModeNote(false);
      setEtat("envoye");
      setModifier(false);
    } catch (e) {
      setEtat("choix");
      afficher(e instanceof Error ? e.message : "Envoi impossible. Réessayez dans un instant.");
    }
  }

  // tiroir (cellulaire) : glisser la poignée
  const glisse = useRef<{ y: number; h: number } | null>(null);
  const surPoignee = {
    onPointerDown: (e: React.PointerEvent) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); glisse.current = { y: e.clientY, h: tiroir }; },
    onPointerMove: (e: React.PointerEvent) => {
      if (!glisse.current) return;
      const dh = ((glisse.current.y - e.clientY) / window.innerHeight) * 100;
      setTiroir(Math.max(14, Math.min(88, glisse.current.h + dh)));
    },
    onPointerUp: () => {
      glisse.current = null;
      setTiroir((h) => (h < 28 ? 14 : h > 64 ? 82 : 42));
    },
  };

  const style = {
    "--cfg-ink": marque.couleurs.ink, "--cfg-bg": marque.couleurs.bg, "--cfg-accent": marque.couleurs.accent,
    "--cfg-accent-l": marque.couleurs.accentLeger, "--cfg-line": marque.couleurs.ligne, "--cfg-mute": marque.couleurs.attenue,
    "--tiroir-h": `${tiroir}dvh`,
    ...(marque.police ? { "--cfg-police": marque.police } : {}),
  } as React.CSSProperties;

  const vuesClient = scene.vues.filter((v) => v.visibleClient !== false).slice(0, 5);
  const lignesRecap = texteChoix(scene, catalogue, choix);

  return (
    <div className={s.page} style={style}>
      <header className={s.entete}>
        <div className={s.marque}>
          {marque.logoSvg ? (
            <svg viewBox={marque.logoSvg.viewBox} className={s.logoSvg} fill="currentColor" role="img" aria-label={marque.nom} dangerouslySetInnerHTML={{ __html: marque.logoSvg.svg }} />
          ) : marque.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo servi par /api/marque (taille inconnue)
            <img className={s.logoImg} src={marque.logoUrl} alt={marque.nom} />
          ) : <span className={s.logo}>{marque.logoTexte ?? marque.nom}</span>}
          <span className={s.barre} />
          <div>
            <div className={s.kick}>{scene.client.sousTitre ?? "Votre projet"}</div>
            <h1 className={s.titre}>{scene.client.titre}</h1>
          </div>
        </div>
        <div className={s.vues}>
          {vuesClient.map((v) => <button key={v.id} type="button" onClick={() => { setPlan(false); noter(`vue:${v.id}`); vue.current?.setVue(v); }}>{v.titre}</button>)}
          <button type="button" className={`${s.outil} ${plan ? s.on : ""}`} aria-pressed={plan} onClick={() => { if (!plan) noter("plan"); setPlan(!plan); }}>Plan 2D</button>
          <button type="button" className={s.aideBtn} aria-label="Comment ça marche" onClick={() => setAide(true)}>?</button>
        </div>
      </header>
      {pieces && pieces.length > 1 && (
        // chaque pièce a son lien : ses choix, notes, images et combinaisons restent sur l'appareil, par pièce
        <nav className={s.pieces} aria-label="Vos pièces">
          <span>Vos pièces :</span>
          {pieces.map((p) => (
            <a key={p.token} href={`/c/${encodeURIComponent(p.token)}`} aria-current={p.courante ? "page" : undefined}>{p.nom}</a>
          ))}
        </nav>
      )}
      <div className={s.corps}>
        <div className={s.scene}>
          <Vue3d ref={vue} scene={scene} catalogue={catalogue} choix={choix} murs="auto" ambiance={soir ? "soir" : "jour"} suivre={suivre}
            basLibre={typeof window === "undefined" ? 0 : basCache()}
            onGrosPlan={() => { garderVueAvant(); setDePres(true); if (estCellulaire()) setTiroir((h) => Math.min(h, 34)); }}
            apercu={apercu} presentation={!aide && !aTouche && !visite && !modeNote} onVisite={setVisite} epingles={epingles}
            ouvrirAuClic={!modeNote} onOuverture={(ouverts, total) => setArmoires({ ouverts, total })}
            className={s.toile} style={{ position: "absolute" }}
            onClic={(p) => {
              if (modeNote) { if (p) { setModeNote(false); setBrouillonNote(brouillonDepuis(p)); } return; }
              if (p?.ouvrant) { setATouche(true); marquerOuvrirVu(); }
              verifierAmenagement(p);
              const sec = sectionDe(p, scene, catalogue); if (sec) { setFlash(null); setTimeout(() => setFlash(sec), 0); if (tiroir < 30 && !p?.ouvrant) setTiroir(42); } }}
            libelleSurvol={(p) => {
              if (modeNote) return "Touchez ici pour poser votre note";
              if (p.ouvrant && !ouvrirVu) return "Toucher pour ouvrir";
              if (p.module?.startsWith("mur:")) { const id = p.module.slice(4); const m = [...scene.murs, ...scene.zones.flatMap((z) => (z.variantes ?? []).flatMap((v) => v.murs ?? []))].find((x) => x.id === id && x.couleurModifiable); if (m) return m.nom ?? "Ce mur"; }
              const z = p.zone ? scene.zones.find((x) => x.id === p.zone && x.visibleClient) : undefined;
              return z?.titre ?? null;
            }} />
          {plan && (
            <div className={s.planCadre}>
              <SelecteurPlan scene={scene} piece={planPiece} onPiece={setPlanPiece} />
              <div className={s.planDessin} dangerouslySetInnerHTML={{ __html: svgPlan }} />
            </div>
          )}
          {/* barre d'outils de la 3D : une action = une entrée du tableau (barre-outils.tsx) */}
          <BarreOutils actions={[
            ...(armoires.total > 0 ? [{
              id: "armoires", libelle: armoires.ouverts ? "Tout fermer" : "Tout ouvrir", court: armoires.ouverts ? "Fermer" : "Ouvrir", icone: "armoires" as const, principal: true,
              actif: armoires.ouverts > 0, titre: "Ouvre les portes, les tiroirs et les électroménagers (ou touchez-en un)",
              onClick: () => { setPlan(false); setATouche(true); if (!armoires.ouverts) noter("armoires"); vue.current?.ouvrirTout(!armoires.ouverts); },
            }] : []),
            // la note : dans la rangée (le bouton du panneau reste aussi)
            ...((etat !== "envoye" || modifier) && !sectionMasquee(scene, "notes") ? [{
              id: "note", libelle: modeNote ? "Annuler la note" : "Ajouter une note", court: modeNote ? "Annuler" : "Note", icone: "note" as const, principal: true, actif: modeNote,
              desactive: !modeNote && notesAEnvoyer.length >= MAX_NOTES_CLIENT, titre: "Touchez ensuite un endroit de la 3D pour y écrire une note",
              onClick: () => { setPlan(false); setATouche(true); setModeNote(!modeNote); },
            }] : []),
            // image quasi photo de la vue, seulement sur demande (jamais lancée toute seule) ; sans la surbrillance
            ...(photoAffichee ? [{
              id: "photo", libelle: "Image réaliste", court: "Photo", icone: "photo" as const, principal: true, titre: "Calcule une image quasi photo de la vue actuelle (quelques secondes)",
              onClick: () => { setPlan(false); photo.current?.lancer(); },
            }] : []),
            {
              id: "visite", libelle: visite ? "Quitter la visite" : "Visite à hauteur d'yeux", court: "Visite", icone: "visite", actif: visite, titre: "Marcher dans la pièce à hauteur d'yeux",
              onClick: () => { setPlan(false); setATouche(true); if (!visite) noter("visite"); vue.current?.visite(!visite); },
            },
            { id: "ambiance", libelle: soir ? "Ambiance du soir" : "Ambiance de jour", court: soir ? "Soir" : "Jour", icone: soir ? "soir" : "jour", actif: soir, titre: "Jour ou soir", onClick: () => { if (!soir) noter("soir"); setSoir(!soir); } },
            { id: "recentrer", libelle: "Recentrer la vue", court: "Recentrer", icone: "recentrer", onClick: () => { setPlan(false); setDePres(false); vue.current?.recentrer(); } },
            { id: "suivre", libelle: "La caméra suit mes choix", court: "Suivre", icone: "suivre", actif: suivre, titre: "La caméra va vers ce que vous changez", onClick: () => setSuivre(!suivre) },
          ]} />
          {photoAffichee && <BoutonPhoto sansBouton poignee={photo} moteur={() => { const m = vue.current?.moteur() ?? null; m?.surligner(null); return m; }} nomFichier="ma-cuisine"
            surImage={sectionMasquee(scene, "images") ? undefined : (b) => ajouterAGalerie(b, "realiste")} libelleJoindre="Enregistrer dans mes images" libelleFait="Dans mes images" />}
          {armoireAm && !modeNote && !visite && (etat !== "envoye" || modifier) && (
            <CarteAmenagement scene={scene} choix={choix} module={armoireAm} onFermer={() => setArmoireAm(null)}
              onChange={(liste) => { noter("amenagement"); changer({ amenagements: { [armoireAm]: liste } }); }} />
          )}
          {modeNote && !visite && <div className={s.bandeauVisite}>Touchez l&apos;endroit où poser votre note<button type="button" onClick={() => setModeNote(false)}>Annuler</button></div>}
          {visite ? (
            <>
              <div className={s.bandeauVisite}>Visite : glissez pour regarder autour, flèches pour marcher<button type="button" onClick={() => vue.current?.visite(false)}>Quitter</button></div>
              <div className={s.pave} aria-label="Marcher">
                <button type="button" className={s.haut} aria-label="Avancer" {...appui(4, 0)}>↑</button>
                <button type="button" className={s.gauche} aria-label="Tourner à gauche" {...appui(0, 0.05)}>↺</button>
                <button type="button" className={s.bas} aria-label="Reculer" {...appui(-4, 0)}>↓</button>
                <button type="button" className={s.droite} aria-label="Tourner à droite" {...appui(0, -0.05)}>↻</button>
              </div>
            </>
          ) : <div className={s.astuce}>Glissez pour tourner · pincez ou molette pour zoomer · touchez un élément pour le modifier{armoires.total > 0 ? " ou l’ouvrir" : ""}</div>}
          {toast && <div className={s.toast} role="status">{toast}</div>}
          {aide && (
            <div className={s.aide} role="dialog" aria-label="Comment ça marche">
              <h3>Comment ça marche</h3>
              <ol>
                <li><b>Regardez</b> : glissez pour tourner, pincez ou utilisez la molette pour zoomer, ou prenez une des vues en haut. « Plan 2D » montre la pièce vue de haut.</li>
                {armoires.total > 0 && <li><b>Ouvrez</b> : touchez une porte, un tiroir, le frigo ou le four pour l&apos;ouvrir, touchez-le encore pour le fermer. « Tout ouvrir » ouvre tout d&apos;un coup.{scene.amenagements && scene.amenagements.visibleClient !== false ? " Une armoire ouverte propose ses aménagements (poubelle sur glissière, tiroirs intérieurs…)." : ""}</li>}
                <li><b>Choisissez</b> : une option pour chaque partie, puis vos couleurs. La maquette change tout de suite et la caméra va vers ce que vous changez. Vous pouvez aussi toucher un élément ou un mur.</li>
                <li><b>Envoyez</b> : quand ça vous plaît, appuyez sur « Envoyer mes choix ». Vous verrez un récapitulatif avant l&apos;envoi.</li>
              </ol>
              <button type="button" onClick={fermerAide}>C&apos;est parti</button>
            </div>
          )}
        </div>
        {etat === "envoye" && !modifier ? (
          <aside className={`${s.panneau} ${s.tiroir}`}>
            <button type="button" className={s.poignee} aria-label="Agrandir ou réduire le panneau" {...surPoignee} />
            <div className={s.merci}>
              <h3>Merci !</h3>
              <p>On a bien reçu vos choix{notes.some((n) => n.envoyee) ? ", vos notes" : ""} et {galerie.some((g) => g.envoyee) ? "vos images" : "l’image de votre projet"}.<br />Votre conseiller vous revient sous 24 h ouvrables.</p>
            </div>
            <div className={s.actions}>
              <button type="button" className={s.fantome} onClick={() => setModifier(true)}>Revoir ou changer mes choix</button>
              <button type="button" className={s.fantome} onClick={enregistrerImage}>Enregistrer l&apos;image</button>
            </div>
            <p className={s.fin}>Maquette d&apos;intention : couleurs et proportions approximatives. Le choix final se fait avec les vrais échantillons.</p>
          </aside>
        ) : (
          <PanneauClient scene={scene} catalogue={catalogue} choix={choix} onChoix={changer} sectionFlash={flash} vignettes={vignettes} className={s.tiroir}
            onVoirDePres={voirDePres} dePres={dePres} onRevenir={revenirDePres}
            entete={<button type="button" className={s.poignee} aria-label="Agrandir ou réduire le panneau" {...surPoignee} />}
            sectionsEnPlus={[
              { id: "notes", resume: notes.length ? `${notes.length} note${notes.length > 1 ? "s" : ""}` : "", contenu: (
                <>
                  {notes.length === 0 ? (
                    <p className={s.note} style={{ margin: 0 }}>Une idée pour un endroit précis ? « Ajouter une note », puis touchez cet endroit dans la 3D.</p>
                  ) : (
                    <ol className={s.notesListe}>
                      {notes.map((n, i) => (
                        <li key={n.id} className={n.envoyee ? s.envoyee : undefined}>
                          <span className={s.pastilleNote}>{i + 1}</span>
                          <span className={s.texteNote}>{n.texte}{n.envoyee ? <em> · envoyée</em> : null}</span>
                          {!n.envoyee && (
                            <span>
                              <button type="button" className={s.lienBouton} onClick={() => setBrouillonNote({ id: n.id, point: n.point, zoneId: n.zoneId, elementId: n.elementId, texte: n.texte })}>Modifier</button>{" "}
                              <button type="button" className={s.lienBouton} aria-label={`Retirer la note ${i + 1}`} onClick={() => garderNotes(notes.filter((x) => x.id !== n.id))}>Retirer</button>
                            </span>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                  <div className={s.favorisActions}>
                    <button type="button" disabled={!modeNote && notesAEnvoyer.length >= MAX_NOTES_CLIENT} onClick={() => { setPlan(false); setATouche(true); setModeNote(!modeNote); if (!modeNote && tiroir > 30) setTiroir(14); }}>
                      {modeNote ? "Annuler la note" : notesAEnvoyer.length >= MAX_NOTES_CLIENT ? `${MAX_NOTES_CLIENT} notes au plus` : "Ajouter une note"}
                    </button>
                  </div>
                </>
              ) },
              { id: "images", resume: galerie.length ? `${galerie.length} image${galerie.length > 1 ? "s" : ""}` : "", contenu: (
                <>
                  {galerie.length === 0 ? (
                    <p className={s.note} style={{ margin: 0 }}>Gardez les vues qui vous plaisent : elles restent sur votre appareil et partent avec vos choix.</p>
                  ) : (
                    <div className={s.favorisListe}>
                      {galerie.map((g, i) => (
                        <div key={g.id} className={s.favori}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- image locale (blob:) */}
                          <img src={urlsGalerie[g.id]} alt={`Mon image ${i + 1}`} />
                          <div>
                            <b>{g.envoyee ? "Envoyée" : g.source === "realiste" ? "Réaliste" : `Image ${i + 1}`}</b>
                            <span>
                              <button type="button" title="Télécharger" aria-label={`Télécharger l'image ${i + 1}`} onClick={() => telechargerImage(g, i)}>↓</button>{" "}
                              <button type="button" aria-label={`Retirer l'image ${i + 1}`} onClick={() => garderGalerie(galerie.filter((x) => x.id !== g.id))}>×</button>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className={s.favorisActions}>
                    <button type="button" disabled={galerie.length >= MAX_IMAGES_GALERIE} onClick={enregistrerDansGalerie}>{galerie.length >= MAX_IMAGES_GALERIE ? `${MAX_IMAGES_GALERIE} images au plus` : "Enregistrer cette image"}</button>
                  </div>
                </>
              ) },
              { id: "combinaisons", resume: favoris.map((x) => x.libelle.replace("Option ", "")).join(", "), contenu: (
                <>
                  {favoris.length === 0 ? (
                    <p className={s.note} style={{ margin: 0 }}>Hésitez entre deux idées ? Gardez une combinaison, essayez-en une autre, puis comparez-les côte à côte.</p>
                  ) : (
                    <div className={s.favorisListe}>
                      {favoris.map((f, i) => (
                        <div key={f.libelle} className={s.favori}>
                          {f.vignette ? (
                            // eslint-disable-next-line @next/next/no-img-element -- vignette locale (data:)
                            <img src={f.vignette} alt={f.libelle} />
                          ) : <div style={{ aspectRatio: "4 / 3", background: "#ece8e3" }} />}
                          <div>
                            <b>{f.libelle.replace("Option ", "")}</b>
                            <span>
                              <button type="button" onClick={() => { changer(f.choix); afficher(`${f.libelle} remise dans la maquette.`); }}>Voir</button>{" "}
                              <button type="button" aria-label={`Retirer ${f.libelle}`} onClick={() => garderFavoris(favoris.filter((_, j) => j !== i))}>×</button>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className={s.favorisActions}>
                    <button type="button" disabled={favoris.length >= 3} onClick={garderCombinaison}>{favoris.length >= 3 ? "3 combinaisons au plus" : "Garder cette combinaison"}</button>
                    <button type="button" disabled={favoris.length < 2} onClick={() => { noter("comparer"); setComparer(true); }}>Comparer</button>
                  </div>
                </>
              ) },
            ]}>
            <div className={s.actions}>
              <button type="button" className={s.primaire} disabled={etat === "envoi"} onClick={ouvrirRecap}>Envoyer mes choix à {marque.nom}</button>
              <button type="button" className={s.fantome} onClick={enregistrerImage}>Télécharger l&apos;image</button>
            </div>
            <p className={s.fin}>
              Vos choix et l&apos;image de votre projet sont envoyés à {marque.nom}.{scene.client.contact ? ` Une question ? ${scene.client.contact}.` : ""} Le choix final des couleurs et des matériaux se fait ensemble, avec les vrais échantillons en main.
            </p>
          </PanneauClient>
        )}
      </div>
      {recap && (
        <div className={s.voile} role="dialog" aria-label="Votre sélection" onClick={(e) => { if (e.target === e.currentTarget) setRecap(null); }}>
          <div className={s.recap}>
            <h3>Votre sélection</h3>
            {recap.image && (
              // eslint-disable-next-line @next/next/no-img-element -- capture locale (blob:)
              <img src={recap.image} alt="Votre projet" />
            )}
            {favoris.length > 0 && (
              <div className={s.choixEnvoi} role="radiogroup" aria-label="Quoi envoyer">
                <label><input type="radio" checked={!envoyerFavoris} onChange={() => setEnvoyerFavoris(false)} /> Ma sélection actuelle</label>
                <label><input type="radio" checked={envoyerFavoris} onChange={() => setEnvoyerFavoris(true)} /> Mes combinaisons gardées ({favoris.map((f) => f.libelle.replace("Option ", "")).join(", ")}) pour qu&apos;on en parle</label>
              </div>
            )}
            {envoyerFavoris && favoris.length ? (
              <p className={s.note}>Chaque combinaison est envoyée avec son image.</p>
            ) : <ul>{lignesRecap.map((l) => <li key={l}>{l}</li>)}</ul>}
            {(notesAEnvoyer.length > 0 || galerie.some((g) => !g.envoyee)) && (
              <p className={s.note}>Partent aussi : {[notesAEnvoyer.length ? `${notesAEnvoyer.length} note${notesAEnvoyer.length > 1 ? "s" : ""} dans la 3D` : "", galerie.filter((g) => !g.envoyee).length ? `${galerie.filter((g) => !g.envoyee).length} image${galerie.filter((g) => !g.envoyee).length > 1 ? "s" : ""} de « Mes images »` : ""].filter(Boolean).join(" et ")}.</p>
            )}
            <textarea className={s.message} placeholder="Un commentaire ou une question ? (facultatif)" value={message} maxLength={2000} onChange={(e) => setMessage(e.target.value)} />
            <div className={s.actions}>
              <button type="button" className={s.primaire} disabled={etat === "envoi"} onClick={envoyer}>{etat === "envoi" ? "Envoi…" : "Confirmer et envoyer"}</button>
              <button type="button" className={s.fantome} onClick={() => setRecap(null)}>Revenir aux choix</button>
            </div>
          </div>
        </div>
      )}
      {brouillonNote && (
        <div className={s.voile} role="dialog" aria-label="Ma note" onClick={(e) => { if (e.target === e.currentTarget) setBrouillonNote(null); }}>
          <div className={s.recap}>
            <h3>{brouillonNote.id ? "Modifier ma note" : "Ma note"}</h3>
            {(() => { const z = brouillonNote.zoneId ? scene.zones.find((x) => x.id === brouillonNote.zoneId && x.visibleClient)?.titre : undefined; return z ? <p className={s.note}>Près de : {z}</p> : null; })()}
            <textarea className={s.message} style={{ boxSizing: "border-box" }} autoFocus placeholder="Ex. : ici, je verrais une tablette ouverte." value={brouillonNote.texte} maxLength={MAX_TEXTE_NOTE_CLIENT}
              onChange={(e) => setBrouillonNote({ ...brouillonNote, texte: e.target.value })} />
            <p className={s.note}>{brouillonNote.texte.length} / {MAX_TEXTE_NOTE_CLIENT} caractères. La note part avec vos choix, pas avant.</p>
            <div className={s.actions}>
              <button type="button" className={s.primaire} disabled={!brouillonNote.texte.trim()} onClick={enregistrerNote}>{brouillonNote.id ? "Enregistrer" : "Ajouter la note"}</button>
              <button type="button" className={s.fantome} onClick={() => setBrouillonNote(null)}>Annuler</button>
            </div>
          </div>
        </div>
      )}
      {comparer && (
        <div className={s.voile} role="dialog" aria-label="Comparer mes combinaisons" onClick={(e) => { if (e.target === e.currentTarget) setComparer(false); }}>
          <div className={s.comparer}>
            <h3>Comparer mes combinaisons</h3>
            <div className={s.comparerGrille}>
              {favoris.map((f) => {
                const lignes = texteChoix(scene, catalogue, f.choix);
                const autres = favoris.filter((x) => x !== f).map((x) => new Set(texteChoix(scene, catalogue, x.choix)));
                return (
                  <div key={f.libelle}>
                    <b>{f.libelle}</b>
                    {f.vignette && (
                      // eslint-disable-next-line @next/next/no-img-element -- vignette locale (data:)
                      <img src={f.vignette} alt={f.libelle} />
                    )}
                    <ul>{lignes.map((l) => <li key={l}>{autres.some((a) => !a.has(l)) ? <span className={s.different}>{l}</span> : l}</li>)}</ul>
                    <button type="button" className={s.lienBouton} onClick={() => { changer(f.choix); setComparer(false); }}>Reprendre celle-ci</button>
                  </div>
                );
              })}
            </div>
            <p className={s.note}>En surligné : ce qui change d&apos;une combinaison à l&apos;autre.</p>
            <div className={s.actions}><button type="button" className={s.fantome} onClick={() => setComparer(false)}>Fermer</button></div>
          </div>
        </div>
      )}
      <footer className={s.pied}>
        <span>{marque.pied}</span>
        <span>Maquette d&apos;intention : couleurs et proportions approximatives. Le choix final se fait avec les vrais échantillons.</span>
      </footer>
    </div>
  );
}

interface Favori { libelle: string; choix: Choix; vignette: string; /** Dernière modification (progression gardée sur le serveur). */ le?: number }

/** Note du client gardée sur son appareil jusqu'à l'envoi. */
interface NoteLocale { id: string; point: [number, number, number]; texte: string; zoneId?: string | null; elementId?: string | null; envoyee?: boolean; /** Dernière modification (progression gardée sur le serveur). */ le?: number }
interface BrouillonNote { id?: string; point: [number, number, number]; zoneId?: string | null; elementId?: string | null; texte: string }

function brouillonDepuis(p: Pioche): BrouillonNote {
  return { point: [Math.round(p.point[0] * 10) / 10, Math.round(p.point[1] * 10) / 10, Math.round(p.point[2] * 10) / 10], zoneId: p.zone ?? null, elementId: p.module ?? null, texte: "" };
}

/** Image réduite (vignette JPEG en data:) pour garder une combinaison sur l'appareil. */
async function reduireImage(b: Blob, largeur: number): Promise<string> {
  const url = URL.createObjectURL(b);
  try {
    const img = new Image();
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
    const k = largeur / Math.max(1, img.width);
    const c = document.createElement("canvas");
    c.width = largeur; c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.72);
  } finally {
    URL.revokeObjectURL(url);
  }
}
