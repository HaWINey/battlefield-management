"use client";

/**
 * Éditeur interne du configurateur 3D. On corrige en POINTANT dans la 3D : mode « Note » → clic → texte ; Claude lit
 * les notes (configurateur_notes_lire), applique les corrections et les résout. Les options et finis se prévisualisent
 * ici comme le client les verra. À chaque version, les captures 3D des vues sont envoyées au serveur (aperçu pour Claude).
 */

import { etatVersion, libelleConceptionSignee } from "@/lib/configurateur-3d/signee";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { confirmer, demander } from "@/components/ui/confirmation";
import { Vue3d, type Vue3dPoignee } from "@/components/configurateur/vue-3d";
import { BoutonPhoto } from "@/components/configurateur/bouton-photo";
import { PanneauClient, sectionDe } from "@/components/configurateur/panneau-client";
import { PanneauMetre } from "@/components/configurateur/panneau-metre";
import { CarteAmenagement } from "@/components/configurateur/amenagements-armoire";
import { optionsAmenagement } from "@/lib/configurateur-3d/scene/client";
import { BarreApercu, PanneauMesures, useMesures } from "@/components/configurateur/mesures-editeur";
import { cibleDePioche, cotesScene, type Regard } from "@/lib/configurateur-3d/scene/mesures";
import type { Pertes } from "@/lib/configurateur-3d/metre";
import { piecesPlan, planSvg } from "@/lib/configurateur-3d/plan-svg";
import type { FiniCatalogueEntree } from "@/lib/configurateur-3d/materials/catalogue";
import { choixParDefaut, tousLesMurs, type Choix, type ConfigScene, type ModeMurs } from "@/lib/configurateur-3d/scene/schema";
import type { Pioche } from "@/lib/configurateur-3d/rendu/moteur";
import { coutsOptions, texteEcartCout, texteMontant, type CoutsOptions, type LiensPrix } from "@/lib/configurateur-3d/couts-options";
import {
  ajouterNoteAction, comparerVersionsAction, preparerAvenantAction, apercuEnvoiAction, appliquerChoixAction, enregistrerGabaritAction, envoyerLienAction, modifierConfigurateurAction, partagerConfigurateurAction,
  resoudreNoteAction, revenirVersionAction, revoquerPartageAction, statutConfigurateurAction, supprimerNoteAction, validerCoquilleAction,
  appliquerReglagesAction,
} from "../actions";
import { LIBELLE_STATUT } from "../libelles";

interface Note { id: string; numero: number; x: number; y: number; z: number; texte: string; statut: string; reponse: string | null; auteur: string; version: number; zone: string | null; source?: string; choixId?: string | null }
interface Props {
  id: string;
  titre: string;
  statut: string;
  version: number;
  scene: ConfigScene;
  catalogue: FiniCatalogueEntree[];
  notes: Note[];
  versions: { version: number; resume: string; auteur: string; createdAt: string }[];
  lien: { url: string; versionFigee: number; vues: number; partageId: string; expireLe: string | null; suivi?: { minutes: number; sessions: number; lignes: string[] };
    /** Progression du client gardée sur le serveur (A3) : seulement « il a commencé » et quand (rien n'est envoyé). */
    brouillon?: { derniereActivite: string; favoris: number; notesNonEnvoyees: number; imagesNonEnvoyees: number; choixEnCours: boolean } | null } | null;
  choix: { id: string; libelle?: string | null; le: string; traite: boolean; lignes: string[]; message: string | null; imageDocumentId: string | null; galerieDocumentIds?: string[] }[];
  capturesFaites: string[];
  dossier: { type: "lead" | "client"; id: string; nom: string } | null;
  aLead: boolean;
  /** Version figée à la signature d'une soumission (I1) ; null = jamais signée. */
  signee?: { version: number; numero: string | null; lien: string } | null;
  /** Pertes du métré de l'entreprise (onglet Métré, équipe seulement). */
  pertes: Pertes;
  /**
   * G4 : prix internes des produits reliés aux finis (équipe seulement : cette page est réservée au bureau ; jamais
   * passés à la page client). Absent = pas de coûts affichés.
   */
  liensPrix?: LiensPrix;
  /** I6 : changements depuis la version signée (null = jamais signée). */
  apresSignature?: {
    versionSignee: number; reference: string | null; choixClient: boolean; scene: string[]; choix: string[]; metre: string[]; aucun: boolean; projet: boolean;
    avenants: { id: string; numero: string; statut: string; version: number }[]; projectId: string | null;
  } | null;
}

type Onglet = "notes" | "options" | "mesures" | "murs" | "plan" | "metre" | "historique" | "client";
/** Pastille des notes posées par le client sur sa page (les notes de l'équipe restent roses). */
const COULEUR_CLIENT = "#2563eb";
const MURS: { v: ModeMurs; l: string }[] = [{ v: "auto", l: "Murs auto" }, { v: "plein", l: "Murs pleins" }, { v: "coupes", l: "Murs coupés" }, { v: "caches", l: "Murs cachés" }];

export function Editeur(p: Props) {
  const router = useRouter();
  const vue = useRef<Vue3dPoignee>(null);
  const [onglet, setOnglet] = useState<Onglet>(p.notes.some((n) => n.statut === "OUVERTE") ? "notes" : "options");
  const [modeNote, setModeNote] = useState(false);
  const [brouillon, setBrouillon] = useState<{ pioche: Pioche; texte: string } | null>(null);
  const [murs, setMurs] = useState<ModeMurs>("auto");
  const [realiste, setRealiste] = useState(true);
  const [armoires, setArmoires] = useState({ ouverts: 0, total: 0 });
  const [choix, setChoix] = useState<Choix>(() => choixParDefaut(p.scene));
  const [flash, setFlash] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const [envoi, setEnvoi] = useState<{ objet: string; courriel: string; texto: string; lien: string; destinataire: { nom: string | null; courriel: string | null; telephone: string | null } } | null>(null);
  const [toutesNotes, setToutesNotes] = useState(false);
  const [soir, setSoir] = useState(false);
  const [murChoisi, setMurChoisi] = useState<string | null>(null);
  const [fond, setFond] = useState<string | undefined>(undefined);
  const [cellulaire, setCellulaire] = useState(false);
  const [enVisite, setEnVisite] = useState(false);
  const [aComparer, setAComparer] = useState<number[]>([]);
  const [comparaison, setComparaison] = useState<{ a: { version: number; scene: ConfigScene }; b: { version: number; scene: ConfigScene }; changements: string[] } | null>(null);
  useEffect(() => {
    // mode sombre du CRM : fond 3D sombre
    const maj = () => setFond(document.documentElement.classList.contains("dark") ? "#1d1c1b" : "#ece8e3");
    maj();
    const o = new MutationObserver(maj);
    o.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => o.disconnect();
  }, []);
  const [cotes, setCotes] = useState(false);
  // G4 : coûts des options en direct (onglet Options, équipe seulement), recalculés un peu après chaque changement
  const [couts, setCouts] = useState<CoutsOptions | null>(null);
  const choixCle = JSON.stringify(choix);
  useEffect(() => {
    if (!p.liensPrix || onglet !== "options") return;
    const t = setTimeout(() => {
      try { setCouts(coutsOptions(p.scene, choix, p.catalogue, p.pertes, p.liensPrix!)); } catch { setCouts(null); }
    }, 120);
    return () => clearTimeout(t);
  }, [choixCle, onglet, p.scene, p.catalogue, p.pertes, p.liensPrix]); // eslint-disable-line react-hooks/exhaustive-deps
  const mesures = useMesures({ scene: p.scene, choix, moteur: () => vue.current?.moteur() ?? null, actif: onglet === "mesures" });
  /** Cotes en surimpression (bouton « Cotes ») + contour de l'élément mesuré et cote du glisser (onglet Mesures). */
  const fonctionCotes = useMemo(() => {
    const sc = mesures.scene, sup = mesures.supplement;
    if (!cotes && !sup.length) return null;
    return (r: Regard) => [...(cotes ? cotesScene(sc, choix, r) : []), ...sup];
  }, [cotes, mesures.scene, mesures.supplement, choix]);
  const enregistrerMesures = () => {
    const ops = mesures.toutes, resume = mesures.resume.join(" ; ");
    faire(() => modifierConfigurateurAction(p.id, ops, resume) as Promise<{ ok: boolean; error?: string } & Record<string, unknown>>, `Enregistré (version ${p.version + 1}) : ${resume}`);
  };
  const mursScene = useMemo(() => tousLesMurs(p.scene), [p.scene]);
  const peintures = useMemo(() => p.catalogue.filter((f) => f.famille === "peinture"), [p.catalogue]);
  const modifierMur = (id: string, changements: Record<string, unknown>, msg: string) =>
    faire(() => modifierConfigurateurAction(p.id, [{ op: "mur.modifier", id, changements }], `Mur « ${id} » : ${msg}`) as Promise<{ ok: boolean; error?: string } & Record<string, unknown>>, `Enregistré : ${msg}.`);
  async function enregistrerVue() {
    const c = vue.current?.vueCourante();
    if (!c) return;
    const titre = await demander({ titre: "Enregistrer la vue", libelle: "Nom de la vue (bouton chez le client)", aide: "Ex. « Coin café ».", action: "Enregistrer" });
    if (!titre?.trim()) return;
    const base = titre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "vue";
    let id = base, i = 2;
    while (p.scene.vues.some((v) => v.id === id)) id = `${base}-${i++}`;
    faire(() => modifierConfigurateurAction(p.id, [{ op: "vue.ajouter", vue: { id, titre: titre.trim(), ...c } }], `Vue « ${titre.trim()} » enregistrée`) as Promise<{ ok: boolean; error?: string } & Record<string, unknown>>, `Vue « ${titre.trim()} » enregistrée : elle apparaît chez le client.`);
  }

  // la scène change (nouvelle version) : choix par défaut de la nouvelle scène
  useEffect(() => { setChoix(choixParDefaut(p.scene)); }, [p.scene]);

  const epingles = useMemo(() => p.notes.filter((n) => toutesNotes || n.statut === "OUVERTE").map((n) => ({ id: n.id, numero: n.numero, point: [n.x, n.y, n.z] as [number, number, number], texte: n.texte, statut: n.statut as "OUVERTE", ...(n.source === "CLIENT" && n.statut === "OUVERTE" ? { couleur: COULEUR_CLIENT } : {}) })), [p.notes, toutesNotes]);
  const [planPiece, setPlanPiece] = useState<string | null>(null);
  const plan = useMemo(() => { try { return planSvg(p.scene, choix, { notes: p.notes.filter((n) => n.statut === "OUVERTE").map((n) => ({ numero: n.numero, x: n.x, y: n.y })), largeurPx: 900, piece: planPiece }); } catch (e) { return `<p>${(e as Error).message}</p>`; } }, [p.scene, choix, p.notes, planPiece]);

  // Captures 3D de chaque vue pour la version courante (une fois), envoyées au serveur.
  useEffect(() => {
    const manquantes = p.scene.vues.filter((v) => !p.capturesFaites.includes(v.id));
    // aperçu des mesures en cours : la 3D montre une scène non enregistrée, on capture après
    if (!manquantes.length || mesures.aDesChangements) return;
    let annule = false;
    const t = setTimeout(async () => {
      const m = vue.current?.moteur();
      if (!m) return;
      const avant = m.vueCourante();
      const choixAvant = m.getChoix();
      // captures de la version : choix par défaut, portes et tiroirs FERMÉS
      const ouvertureAvant = m.etatOuverture();
      m.ouvrirTout(false, { anime: false });
      m.setChoix(choixParDefaut(p.scene), { fondu: false });
      for (const v of manquantes) {
        if (annule) return;
        m.setVue(v, { anime: false });
        const b = await m.capturer();
        const fd = new FormData();
        fd.set("vue", v.id); fd.set("version", String(p.version)); fd.set("image", b, `${v.id}.png`);
        await fetch(`/api/configurateurs/${p.id}/capture`, { method: "POST", body: fd }).catch(() => undefined);
      }
      m.setChoix(choixAvant, { fondu: false });
      m.setEtatOuverture(ouvertureAvant, { anime: false });
      if (avant) m.setVue({ id: "_", titre: "_", ...avant }, { anime: false });
    }, 2500);
    return () => { annule = true; clearTimeout(t); };
  }, [p.id, p.version, p.scene, p.capturesFaites, mesures.aDesChangements]);

  /**
   * Image réaliste jointe aux captures de la version (même envoi que les captures des vues : vue « image-realiste ») :
   * configurateur_apercu la montre à Claude et configurateur_vers_rendu peut partir d'elle. JPEG (≤ 5 Mo).
   */
  async function joindreImageRealiste(b: Blob) {
    const bmp = await createImageBitmap(b);
    const k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const jpeg = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
    if (!jpeg) throw new Error("Encodage impossible");
    const fd = new FormData();
    fd.set("vue", "image-realiste"); fd.set("version", String(p.version)); fd.set("image", jpeg, "image-realiste.jpg");
    const r = await fetch(`/api/configurateurs/${p.id}/capture`, { method: "POST", body: fd });
    if (!r.ok) throw new Error("Envoi refusé");
    setMessage("Image réaliste jointe aux captures de cette version (configurateur_apercu la montre à Claude).");
  }

  const faire = (f: () => Promise<{ ok: boolean; error?: string } & Record<string, unknown>>, succes?: string) =>
    demarrer(async () => {
      const r = await f();
      if (!r.ok) { setMessage(r.error ?? "Erreur."); return; }
      setMessage(succes ?? null);
      router.refresh();
    });

  function surClic(pi: Pioche | null) {
    if (modeNote) {
      if (pi) { setBrouillon({ pioche: pi, texte: "" }); setOnglet("notes"); }
      return;
    }
    if (onglet === "mesures") { const c = cibleDePioche(mesures.base, pi); if (c) mesures.choisir(c); return; }
    if (onglet === "murs" && pi?.module?.startsWith("mur:")) { setMurChoisi(pi.module.slice(4)); return; }
    setArmoireAm(pi?.module && optionsAmenagement(p.scene, choix, pi.module, { equipe: true }) ? pi.module : null);
    const sec = sectionDe(pi, p.scene, p.catalogue);
    if (sec) { setOnglet("options"); setFlash(null); setTimeout(() => setFlash(sec), 0); }
  }

  // armoire dont on règle les aménagements DU PLAN (F3) : posés par amenagement.poser / retirer (nouvelle version)
  const [armoireAm, setArmoireAm] = useState<string | null>(null);
  const changerAmenagements = (module: string, liste: string[]) => {
    const ops = [{ op: "amenagement.retirer", module }, ...liste.map((amenagement) => ({ op: "amenagement.poser", module, amenagement }))];
    faire(() => modifierConfigurateurAction(p.id, ops, `Aménagements de « ${module} »`) as Promise<{ ok: boolean; error?: string } & Record<string, unknown>>, `Aménagements de « ${module} » enregistrés (nouvelle version).`);
  };
  const ouvertes = p.notes.filter((n) => n.statut === "OUVERTE");
  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold">{p.titre}</h1>
          <p className="text-xs text-muted-foreground">
            <Badge variant="secondary">{LIBELLE_STATUT[p.statut] ?? p.statut}</Badge> · version {p.version}
            {p.signee && (
              <> · <a className="font-medium text-success underline" href={p.signee.lien} target="_blank" rel="noreferrer" title={libelleConceptionSignee(p.signee.version)} data-version-signee>Version signée : {p.signee.version}{p.signee.numero ? ` (${p.signee.numero})` : ""}</a>
                {(p.version > p.signee.version || (p.apresSignature && !p.apresSignature.aucun)) && <button type="button" className="ml-1 rounded bg-warning/15 px-1 text-warning underline" onClick={() => setOnglet("historique")} data-modifiee-apres-signature>modifiée après signature</button>}</>
            )}
            {p.dossier && <> · <Link className="underline" href={`/${p.dossier.type === "lead" ? "leads" : "clients"}/${p.dossier.id}?onglet=materiaux`}>{p.dossier.nom}</Link></>}
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {p.scene.vues.map((v) => <Button key={v.id} size="sm" variant="outline" onClick={() => { vue.current?.setVue(v); if (v.murs) setMurs(v.murs); }}>{v.titre}</Button>)}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 lg:flex-row">
        <div className="relative min-h-[50dvh] flex-1 overflow-hidden rounded-lg border bg-[#ece8e3]">
          <Vue3d ref={vue} scene={mesures.scene} catalogue={p.catalogue} choix={choix} murs={murs} realiste={realiste} epingles={epingles} ambiance={soir ? "soir" : "jour"} fond={fond} suivre onVisite={setEnVisite}
            style={{ position: "absolute", inset: 0 }} onClic={surClic} ouvrirAuClic={!modeNote && onglet !== "mesures"}
            cotes={fonctionCotes} glisseur={onglet === "mesures" && !modeNote ? mesures.glisseur : null} onOuverture={(ouverts, total) => setArmoires({ ouverts, total })}
            libelleSurvol={(pi) => (modeNote ? "Cliquer pour poser une note" : pi.zone ? p.scene.zones.find((z) => z.id === pi.zone)?.titre ?? pi.zone : pi.module ?? null)} />
          {armoireAm && !modeNote && onglet !== "mesures" && !mesures.aDesChangements && (
            <CarteAmenagement scene={p.scene} choix={choix} module={armoireAm} equipe desactive={enCours} onFermer={() => setArmoireAm(null)}
              onChange={(liste) => changerAmenagements(armoireAm, liste)} />
          )}
          <div className="absolute left-2 top-2 z-10 flex flex-wrap gap-1">
            <Button size="sm" variant={modeNote ? "default" : "secondary"} onClick={() => setModeNote(!modeNote)}>{modeNote ? "Mode note (actif)" : "Poser une note"}</Button>
            {MURS.map((m) => <Button key={m.v} size="sm" variant={murs === m.v ? "default" : "secondary"} onClick={() => setMurs(m.v)}>{m.l}</Button>)}
            <Button size="sm" variant="secondary" onClick={() => setRealiste(!realiste)}>Rendu {realiste ? "réaliste" : "simple"}</Button>
            <Button size="sm" variant={soir ? "default" : "secondary"} onClick={() => setSoir(!soir)}>{soir ? "Soir" : "Jour"}</Button>
            <Button size="sm" variant={enVisite ? "default" : "secondary"} title="Marcher à hauteur d'yeux : glisser pour regarder, flèches / WASD pour marcher, Échap pour sortir" onClick={() => vue.current?.visite(!enVisite)}>{enVisite ? "Quitter la visite" : "Visite"}</Button>
            <Button size="sm" variant="secondary" onClick={() => vue.current?.recentrer()}>Recentrer</Button>
            <Button size="sm" variant={cotes ? "default" : "secondary"} title="Longueur des murs et largeur des modules du mur regardé (jamais dans les captures)" onClick={() => setCotes(!cotes)}>Cotes</Button>
            {armoires.total > 0 && <Button size="sm" variant={armoires.ouverts ? "default" : "secondary"} title="Portes, tiroirs et électroménagers ; un clic sur l'un d'eux l'ouvre aussi" onClick={() => vue.current?.ouvrirTout(!armoires.ouverts)}>{armoires.ouverts ? "Tout fermer" : "Tout ouvrir"}</Button>}
            <Button size="sm" variant="secondary" disabled={enCours} onClick={enregistrerVue}>Enregistrer cette vue</Button>
            {realiste && <BoutonPhoto moteur={() => { const m = vue.current?.moteur() ?? null; m?.surligner(null); return m; }} nomFichier={`configurateur-v${p.version}`}
              libelleJoindre="Joindre aux captures" surImage={(b) => joindreImageRealiste(b)} />}
          </div>
          <p className="pointer-events-none absolute bottom-2 left-2 z-10 rounded-full bg-white/90 px-3 py-1 text-xs text-muted-foreground">
            {modeNote ? "Cliquez sur l'endroit à corriger : la note garde la position exacte." : onglet === "mesures" ? "Touchez un élément pour le mesurer · glissez une armoire, une ouverture ou l'îlot pour le déplacer · partez du plancher pour tourner" : "Glisser : tourner · clic droit ou Maj : déplacer · molette : zoomer · clic : options (une porte, un tiroir ou un électro s'ouvre)"}
          </p>
          <BarreApercu m={mesures} version={p.version} enCours={enCours} onEnregistrer={enregistrerMesures} />
        </div>
        <aside className="flex w-full min-h-0 flex-col rounded-lg border bg-card lg:w-[400px]">
          <div className="flex flex-wrap gap-1 border-b p-2">
            {([["notes", `Notes${ouvertes.length ? ` (${ouvertes.length})` : ""}`], ["options", "Options"], ["mesures", `Mesures${mesures.aDesChangements ? " •" : ""}`], ["murs", "Murs"], ["plan", "Plan"], ["metre", "Métré"], ["historique", "Historique"], ["client", `Client${p.choix.some((c) => !c.traite) ? " •" : ""}`]] as [Onglet, string][]).map(([o, l]) => (
              <Button key={o} size="sm" variant={onglet === o ? "default" : "ghost"} onClick={() => setOnglet(o)}>{l}</Button>
            ))}
          </div>
          {message && <p className="border-b bg-muted/50 px-3 py-2 text-xs">{message}</p>}
          <div className="min-h-0 flex-1 overflow-auto p-3 text-sm">
            {onglet === "notes" && (
              <div className="space-y-3">
                {brouillon && (
                  <div className="space-y-2 rounded-md border border-primary p-2">
                    <p className="text-xs text-muted-foreground">
                      Note à x {brouillon.pioche.point[0]}, y {brouillon.pioche.point[1]}, hauteur {brouillon.pioche.point[2]} po
                      {brouillon.pioche.zone ? ` · zone ${brouillon.pioche.zone}` : ""}{brouillon.pioche.module ? ` · ${brouillon.pioche.module}` : ""}
                    </p>
                    <textarea autoFocus className="min-h-20 w-full rounded-md border p-2 text-sm" placeholder="Ce qu'il faut corriger ici…" value={brouillon.texte}
                      onChange={(e) => setBrouillon({ ...brouillon, texte: e.target.value })} />
                    <div className="flex gap-2">
                      <Button size="sm" disabled={enCours || !brouillon.texte.trim()} onClick={() => {
                        const b = brouillon;
                        faire(async () => {
                          const r = await ajouterNoteAction(p.id, { x: b.pioche.point[0], y: b.pioche.point[1], z: b.pioche.point[2], texte: b.texte, zoneId: b.pioche.zone ?? null, elementId: b.pioche.module ?? null });
                          if (r.ok) setBrouillon(null);
                          return r;
                        }, "Note enregistrée. Claude la lira avec configurateur_notes_lire.");
                      }}>Enregistrer la note</Button>
                      <Button size="sm" variant="ghost" onClick={() => setBrouillon(null)}>Annuler</Button>
                    </div>
                  </div>
                )}
                {!brouillon && <p className="text-xs text-muted-foreground">« Poser une note » puis cliquez dans la 3D. Ensuite, dites à Claude : « lis mes notes du configurateur ».</p>}
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={toutesNotes} onChange={(e) => setToutesNotes(e.target.checked)} /> Montrer aussi les notes résolues</label>
                <ul className="space-y-2">
                  {p.notes.filter((n) => toutesNotes || n.statut === "OUVERTE").map((n) => (
                    <li key={n.id} className="rounded-md border p-2">
                      <div className="flex items-start gap-2">
                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${n.statut === "OUVERTE" ? (n.source === "CLIENT" ? "bg-[#2563eb]" : "bg-[#e0245e]") : n.statut === "APPLIQUEE" ? "bg-success" : "bg-muted-foreground"}`}>{n.numero}</span>
                        <div className="min-w-0 flex-1">
                          <p className="whitespace-pre-wrap">{n.texte}</p>
                          <p className="text-xs text-muted-foreground">{n.source === "CLIENT" && <span className="mr-1 rounded bg-[#2563eb] px-1 font-semibold text-white">Client</span>}{n.auteur} · v{n.version}{n.zone ? ` · ${n.zone}` : ""}</p>
                          {n.reponse && <p className="mt-1 rounded bg-muted p-1 text-xs">↳ {n.reponse}</p>}
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {n.statut === "OUVERTE" ? (
                          <>
                            <Button size="sm" variant="outline" disabled={enCours} onClick={() => faire(() => resoudreNoteAction(n.id, "APPLIQUEE", "Réglé à la main"))}>Réglée</Button>
                            <Button size="sm" variant="outline" disabled={enCours} onClick={() => faire(() => resoudreNoteAction(n.id, "REJETEE", null))}>Rejeter</Button>
                          </>
                        ) : <Button size="sm" variant="outline" disabled={enCours} onClick={() => faire(() => resoudreNoteAction(n.id, "OUVERTE", null))}>Rouvrir</Button>}
                        <Button size="sm" variant="ghost" disabled={enCours} onClick={() => faire(() => supprimerNoteAction(n.id))}>Supprimer</Button>
                      </div>
                    </li>
                  ))}
                </ul>
                {p.statut === "BROUILLON" && (
                  <Button size="sm" className="w-full" disabled={enCours} onClick={() => faire(() => validerCoquilleAction(p.id), "Coquille validée : on peut passer aux armoires et aux options.")}>
                    La coquille est bonne (valider)
                  </Button>
                )}
              </div>
            )}
            {onglet === "options" && (
              <div className="-m-3">
                {couts && (
                  <div className="mx-3 mt-3 rounded-md border border-dashed bg-muted/40 px-3 py-2 text-xs" data-couts-selection>
                    <p><span className="font-medium">Coût estimé de la sélection : {texteMontant(couts.selection.total)}</span>
                      {" "}<span className="text-muted-foreground">({couts.ecartSelection == null ? "écart avec les défauts : prix inconnu" : `${texteEcartCout(couts.ecartSelection)} vs les défauts`})</span></p>
                    {couts.selection.inconnues.length > 0 && <p className="text-muted-foreground" title={couts.selection.inconnues.join("\n")}>{couts.selection.inconnues.length} poste{couts.selection.inconnues.length > 1 ? "s" : ""} sans prix (non compté{couts.selection.inconnues.length > 1 ? "s" : ""})</p>}
                    <p className="text-muted-foreground">Coûts internes (prix du catalogue × métré). Équipe seulement : jamais montré au client.</p>
                  </div>
                )}
                <PanneauClient scene={p.scene} catalogue={p.catalogue} choix={choix} sectionFlash={flash} couts={couts?.ecarts}
                  onChoix={(c) => setChoix((x) => ({ variantes: { ...x.variantes, ...(c.variantes ?? {}) }, finis: { ...x.finis, ...(c.finis ?? {}) }, murs: { ...(x.murs ?? {}), ...(c.murs ?? {}) }, styles: { ...(x.styles ?? {}), ...(c.styles ?? {}) } }))}>
                  <p className="mt-3 text-xs text-muted-foreground">Aperçu seulement : rien n&apos;est enregistré. Les zones cachées au client gardent leur variante par défaut.</p>
                  <Button size="sm" variant="ghost" className="mt-2" onClick={() => setChoix(choixParDefaut(p.scene))}>Revenir aux choix par défaut</Button>
                  <Button size="sm" variant="outline" className="mt-2" disabled={enCours}
                    title="Options offertes, défauts et règles de Réglages → Configurateur 3D (nouvelle version ; le lien déjà envoyé ne change pas)"
                    onClick={async () => { if (await confirmer("Appliquer les réglages de l'entreprise à ce configurateur (nouvelle version) ?")) faire(() => appliquerReglagesAction(p.id), "Réglages de l'entreprise appliqués."); }}>
                    Appliquer les réglages de l&apos;entreprise
                  </Button>
                </PanneauClient>
              </div>
            )}
            {onglet === "mesures" && <PanneauMesures m={mesures} scene={p.scene} />}
            {onglet === "murs" && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">Cliquez un mur dans la 3D pour le retrouver ici. « Le client choisit sa couleur » ajoute ce mur à sa page ; « accent » le peint avec le fini « Mur d&apos;accent ».</p>
                {!p.scene.finis.mursAccent && mursScene.some((m) => m.accent) && <p className="text-xs text-warning">Un mur est en accent, mais la scène n&apos;a pas de fini « Mur d&apos;accent » : il garde la couleur des murs.</p>}
                <ul className="space-y-2">
                  {mursScene.map((m) => (
                    <li key={m.id} className={`rounded-md border p-2 ${murChoisi === m.id ? "border-primary ring-2 ring-primary/30" : ""}`}>
                      <div className="flex items-center justify-between gap-2">
                        <input className="min-w-0 flex-1 rounded border bg-background px-2 py-1 text-sm" defaultValue={m.nom ?? ""} placeholder={m.id}
                          onBlur={(e) => { const v = e.target.value.trim(); if (v !== (m.nom ?? "")) modifierMur(m.id, { nom: v || null }, v ? `nom « ${v} »` : "nom retiré"); }} />
                        <button type="button" className="text-xs underline" onClick={() => { setMurChoisi(m.id); vue.current?.cadrerSur({ mur: m.id }); }}>Voir</button>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                        <label className="flex items-center gap-1"><input type="checkbox" checked={!!m.couleurModifiable} disabled={enCours} onChange={(e) => modifierMur(m.id, { couleurModifiable: e.target.checked || null }, e.target.checked ? "couleur au choix du client" : "couleur fixe")} /> Le client choisit sa couleur</label>
                        <label className="flex items-center gap-1"><input type="checkbox" checked={!!m.accent} disabled={enCours} onChange={(e) => modifierMur(m.id, { accent: e.target.checked || null }, e.target.checked ? "mur d'accent" : "plus d'accent")} /> Accent</label>
                        <select className="rounded border bg-background px-1 py-0.5" value={m.couleur ?? ""} disabled={enCours}
                          onChange={(e) => modifierMur(m.id, { couleur: e.target.value || null }, e.target.value ? `couleur ${e.target.value}` : "couleur des murs")}>
                          <option value="">Couleur des murs</option>
                          {peintures.map((f) => <option key={f.cle} value={f.cle}>{f.nom}</option>)}
                        </select>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {onglet === "plan" && (
              <div className="space-y-2">
                {piecesPlan(p.scene).length > 1 && (
                  <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Plan à afficher">
                    {[{ id: null as string | null, nom: "Vue d'ensemble" }, ...piecesPlan(p.scene)].map((x) => (
                      <Button key={x.id ?? "ensemble"} size="sm" variant={planPiece === x.id ? "default" : "outline"} role="radio" aria-checked={planPiece === x.id} onClick={() => setPlanPiece(x.id)}>{x.nom}</Button>
                    ))}
                  </div>
                )}
                <div className="overflow-auto rounded border bg-white [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: plan }} />
                <p className="text-xs text-muted-foreground">Le plan que Claude voit : identifiants et longueurs des murs, zones, notes ouvertes. Les murs gris pâle sont à confirmer.</p>
              </div>
            )}
            {onglet === "metre" && <PanneauMetre id={p.id} scene={p.scene} catalogue={p.catalogue} choix={choix} pertes={p.pertes} aDossier={!!p.dossier} />}
            {onglet === "historique" && p.apresSignature && (!p.apresSignature.aucun || p.apresSignature.avenants.length > 0) && (
              <ChangementsSignature a={p.apresSignature} version={p.version} enCours={enCours}
                preparer={async () => {
                  if (!(await confirmer({ titre: "Préparer un avenant ?", message: "Un brouillon d'avenant (montant à chiffrer) est créé ou mis à jour dans le projet, avec la liste des changements. Rien n'est envoyé au client.", action: "Préparer le brouillon" }))) return;
                  demarrer(async () => {
                    const r = await preparerAvenantAction(p.id);
                    setMessage(r.ok ? `Avenant ${r.numero} ${r.nouveau ? "créé" : "mis à jour"} en brouillon : à chiffrer dans le projet (Argent → Avenants). Rien n'est envoyé au client.` : r.error ?? "Erreur.");
                    if (r.ok) router.refresh();
                  });
                }} />
            )}
            {onglet === "historique" && (
              <ul className="space-y-2">
                <li className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  Cochez deux versions pour les comparer.
                  <Button size="sm" variant="outline" disabled={aComparer.length !== 2 || enCours} onClick={() => demarrer(async () => {
                    const [x, y] = [...aComparer].sort((m, n) => m - n);
                    const r = await comparerVersionsAction(p.id, x, y);
                    if (!r.ok || !r.a || !r.b) { setMessage(r.error ?? "Comparaison impossible."); return; }
                    setComparaison({ a: r.a, b: r.b, changements: r.changements ?? [] });
                  })}>Comparer v{[...aComparer].sort((m, n) => m - n).join(" et v") || "…"}</Button>
                </li>
                {p.versions.map((v) => (
                  <li key={v.version} className="rounded-md border p-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={aComparer.includes(v.version)}
                          onChange={(e) => setAComparer((l) => (e.target.checked ? [...l.filter((x) => x !== v.version), v.version].slice(-2) : l.filter((x) => x !== v.version)))} />
                        <b>v{v.version}</b>
                        {etatVersion(v.version, p.signee?.version ?? null) === "signee" && <span className="rounded bg-success/10 px-1 text-xs text-success">signée</span>}
                        {etatVersion(v.version, p.signee?.version ?? null) === "apres-signature" && <span className="rounded bg-warning/15 px-1 text-xs text-warning">après signature</span>}
                      </label>
                      <span className="text-xs text-muted-foreground">{v.auteur} · {new Date(v.createdAt).toLocaleString("fr-CA", { timeZone: "America/Toronto" })}</span>
                    </div>
                    <p className="text-xs">{v.resume}</p>
                    {v.version !== p.version && (
                      <Button size="sm" variant="outline" className="mt-1" disabled={enCours} onClick={() => faire(() => revenirVersionAction(p.id, v.version), `Retour à la version ${v.version}.`)}>Revenir à cette version</Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {onglet === "client" && (
              <div className="space-y-4">
                <section className="space-y-2">
                  <h3 className="font-semibold">Lien du client</h3>
                  {p.lien ? (
                    <>
                      <p className="break-all text-xs">{p.lien.url}</p>
                      <p className="text-xs text-muted-foreground">Version figée : v{p.lien.versionFigee}{p.lien.versionFigee !== p.version ? " (pas la version courante : refaire un lien pour la montrer)" : ""} · {p.lien.vues} ouverture(s){p.lien.expireLe ? ` · expire le ${new Date(p.lien.expireLe).toLocaleDateString("fr-CA")}` : ""}</p>
                      <div className="flex flex-wrap gap-1">
                        <Button size="sm" variant="outline" asChild><a href={p.lien.url} target="_blank" rel="noreferrer">Ouvrir la page client</a></Button>
                        <Button size="sm" variant="outline" onClick={() => setCellulaire(true)}>Comme sur un cellulaire</Button>
                        <Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(p.lien!.url).then(() => setMessage("Lien copié."))}>Copier</Button>
                        {p.lien.versionFigee !== p.version && <Button size="sm" variant="outline" disabled={enCours} onClick={() => faire(() => partagerConfigurateurAction(p.id, null), "Nouveau lien créé avec la version courante.")}>Nouveau lien (v{p.version})</Button>}
                        <Button size="sm" variant="ghost" disabled={enCours} onClick={() => faire(() => revoquerPartageAction(p.lien!.partageId), "Lien révoqué.")}>Révoquer</Button>
                      </div>
                    </>
                  ) : (
                    <Button size="sm" disabled={enCours} onClick={() => faire(() => partagerConfigurateurAction(p.id, null), "Lien créé (rien n'est envoyé).")}>Créer le lien client (fige la version {p.version})</Button>
                  )}
                </section>
                <section className="space-y-2">
                  <h3 className="font-semibold">Envoyer au client</h3>
                  {!p.aLead ? <p className="text-xs text-muted-foreground">Rattacher un lead pour envoyer le lien par courriel ou texto.</p> : !envoi ? (
                    <Button size="sm" variant="outline" disabled={enCours} onClick={() => demarrer(async () => {
                      const r = await apercuEnvoiAction(p.id, false);
                      if (!r.ok) { setMessage(r.error ?? "Erreur."); return; }
                      const x = r as unknown as { courriel: { objet: string; texte: string }; texto: string; lien: string; destinataire: { nom: string | null; courriel: string | null; telephone: string | null } };
                      setEnvoi({ objet: x.courriel.objet, courriel: x.courriel.texte, texto: x.texto, lien: x.lien, destinataire: x.destinataire });
                      router.refresh();
                    })}>Préparer le courriel et le texto</Button>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground">À : {envoi.destinataire.nom ?? "—"} · {envoi.destinataire.courriel ?? "pas de courriel"} · {envoi.destinataire.telephone ?? "pas de téléphone"}</p>
                      <input className="w-full rounded-md border p-2 text-sm" value={envoi.objet} onChange={(e) => setEnvoi({ ...envoi, objet: e.target.value })} />
                      <textarea className="min-h-48 w-full rounded-md border p-2 text-xs" value={envoi.courriel} onChange={(e) => setEnvoi({ ...envoi, courriel: e.target.value })} />
                      <textarea className="min-h-20 w-full rounded-md border p-2 text-xs" value={envoi.texto} onChange={(e) => setEnvoi({ ...envoi, texto: e.target.value })} />
                      <p className="text-xs text-muted-foreground">{envoi.texto.length} / 320 caractères · jamais de montant · le lien doit rester dans les deux textes.</p>
                      <div className="flex flex-wrap gap-1">
                        {(["les_deux", "courriel", "texto"] as const).map((canal) => (
                          <Button key={canal} size="sm" variant={canal === "les_deux" ? "default" : "outline"} disabled={enCours} onClick={async () => {
                            if (!(await confirmer(`Envoyer ${canal === "les_deux" ? "le courriel et le texto" : `le ${canal}`} au client maintenant ?`))) return;
                            faire(async () => { const r = await envoyerLienAction(p.id, { canal, objet: envoi.objet, courriel: envoi.courriel, texto: envoi.texto }); if (r.ok) setEnvoi(null); return r; }, "Envoyé.");
                          }}>{canal === "les_deux" ? "Envoyer les deux" : canal === "courriel" ? "Courriel seulement" : "Texto seulement"}</Button>
                        ))}
                        <Button size="sm" variant="ghost" onClick={() => setEnvoi(null)}>Annuler</Button>
                      </div>
                    </div>
                  )}
                </section>
                <section className="space-y-2">
                  {p.lien?.brouillon && (
                    <p className="text-xs text-muted-foreground" data-brouillon-client>
                      Le client a commencé (dernière activité le {new Date(p.lien.brouillon.derniereActivite).toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" })}). Rien n&apos;est envoyé tant qu&apos;il n&apos;a pas cliqué « Envoyer mes choix ».
                    </p>
                  )}
                  {p.lien?.suivi && (p.lien.suivi.minutes > 0 || p.lien.suivi.lignes.length > 0) && (
                    <div className="mb-3 space-y-1">
                      <h3 className="font-semibold">Ce que le client a regardé</h3>
                      <p className="text-xs text-muted-foreground">{p.lien.suivi.minutes} min sur la page · {p.lien.suivi.sessions} visite(s) · {p.lien.vues} ouverture(s). Anonyme : rien de personnel n&apos;est gardé.</p>
                      <ul className="list-disc pl-4 text-xs">{p.lien.suivi.lignes.map((l) => <li key={l}>{l}</li>)}</ul>
                    </div>
                  )}
                  <h3 className="font-semibold">Choix reçus</h3>
                  {!p.choix.length && <p className="text-xs text-muted-foreground">Rien pour l&apos;instant.</p>}
                  {p.choix.map((c) => (
                    <div key={c.id} className="space-y-1 rounded-md border p-2">
                      <p className="text-xs text-muted-foreground">{c.libelle ? <b className="text-foreground">{c.libelle} · </b> : null}{new Date(c.le).toLocaleString("fr-CA", { timeZone: "America/Toronto" })}{c.traite ? " · appliqué" : ""}</p>
                      <ul className="list-disc pl-4 text-xs">{c.lignes.map((l) => <li key={l}>{l}</li>)}</ul>
                      {c.message && <p className="rounded bg-muted p-1 text-xs">« {c.message} »</p>}
                      {c.imageDocumentId && (
                        // eslint-disable-next-line @next/next/no-img-element -- image du client servie par /api/files (session)
                        <img src={`/api/files/${c.imageDocumentId}`} alt="Image envoyée par le client" className="w-full rounded border" />
                      )}
                      {p.notes.some((n) => n.source === "CLIENT" && n.choixId === c.id) && (
                        <p className="text-xs">Notes du client dans la 3D : {p.notes.filter((n) => n.source === "CLIENT" && n.choixId === c.id).map((n) => n.numero).join(", ")} (onglet Notes)</p>
                      )}
                      {!!c.galerieDocumentIds?.length && (
                        <div>
                          <p className="text-xs text-muted-foreground">Ses images ({c.galerieDocumentIds.length}), au dossier :</p>
                          <div className="grid grid-cols-3 gap-1">
                            {c.galerieDocumentIds.map((d) => (
                              <a key={d} href={`/api/files/${d}`} target="_blank" rel="noreferrer">
                                {/* eslint-disable-next-line @next/next/no-img-element -- image du client servie par /api/files (session) */}
                                <img src={`/api/files/${d}`} alt="Image enregistrée par le client" className="aspect-[4/3] w-full rounded border object-cover" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                      {!c.traite && <Button size="sm" disabled={enCours} onClick={() => faire(() => appliquerChoixAction(c.id), "Choix copiés vers la planche de matériaux.")}>Appliquer à la planche</Button>}
                    </div>
                  ))}
                </section>
                <section className="space-y-2">
                  <h3 className="font-semibold">Autres</h3>
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="outline" disabled={enCours} onClick={async () => {
                      const nom = (await demander({ titre: "Enregistrer comme gabarit", libelle: "Nom du gabarit", aide: "Ex. « Cuisine en L + îlot ».", action: "Enregistrer" }))?.trim();
                      if (nom) faire(() => enregistrerGabaritAction(p.id, nom, null, null), "Gabarit enregistré.");
                    }}>Enregistrer comme gabarit</Button>
                    {p.statut !== "ARCHIVE" && <Button size="sm" variant="ghost" disabled={enCours} onClick={() => faire(() => statutConfigurateurAction(p.id, "ARCHIVE"), "Archivé.")}>Archiver</Button>}
                  </div>
                </section>
              </div>
            )}
          </div>
        </aside>
      </div>
      {cellulaire && p.lien && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-label="Aperçu sur cellulaire" onClick={(e) => { if (e.target === e.currentTarget) setCellulaire(false); }}>
          <div className="flex flex-col items-center gap-2">
            <div className="rounded-[2.5rem] border-[10px] border-foreground bg-foreground p-0 shadow-2xl" style={{ width: 410, height: "min(864px, calc(100dvh - 6rem))" }}>
              <iframe src={p.lien.url} title="Page du client sur cellulaire" className="h-full w-full rounded-[1.8rem] bg-background" />
            </div>
            <p className="max-w-[410px] text-center text-xs text-background">390 px de large, comme un iPhone. Version figée v{p.lien.versionFigee} ; vos ouvertures ne sont pas comptées.</p>
            <Button size="sm" variant="secondary" onClick={() => setCellulaire(false)}>Fermer</Button>
          </div>
        </div>
      )}
      {comparaison && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-label="Comparer deux versions" onClick={(e) => { if (e.target === e.currentTarget) setComparaison(null); }}>
          <div className="max-h-[92dvh] w-full max-w-6xl overflow-auto rounded-lg bg-card p-4 text-sm">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold">v{comparaison.a.version} → v{comparaison.b.version}</h2>
              <Button size="sm" variant="ghost" onClick={() => setComparaison(null)}>Fermer</Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {[comparaison.a, comparaison.b].map((x) => (
                <div key={x.version}>
                  <p className="mb-1 text-xs font-semibold">Version {x.version}</p>
                  <div className="overflow-hidden rounded border bg-white [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: (() => { try { return planSvg(x.scene, null, { largeurPx: 700 }); } catch (e) { return `<p>${(e as Error).message}</p>`; } })() }} />
                </div>
              ))}
            </div>
            <h3 className="mt-4 font-semibold">Changements ({comparaison.changements.length})</h3>
            {comparaison.changements.length ? (
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">{comparaison.changements.map((c, i) => <li key={i}>{c}</li>)}</ul>
            ) : <p className="text-xs text-muted-foreground">Aucune différence.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/** I6 : « Changements depuis la signature » (historique) + « Préparer un avenant ». Aucun prix. */
function ChangementsSignature({ a, version, enCours, preparer }: { a: NonNullable<Props["apresSignature"]>; version: number; enCours: boolean; preparer: () => void }) {
  const bloc = (titre: string, l: string[]) => l.length > 0 && (
    <div><p className="text-xs font-semibold">{titre}</p><ul className="list-disc pl-4 text-xs">{l.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
  );
  return (
    <section className="mb-3 space-y-2 rounded-md border border-warning/40 bg-warning/5 p-2" data-changements-signature>
      <h3 className="text-sm font-semibold">Changements depuis la signature</h3>
      <p className="text-xs text-muted-foreground">
        Version signée {a.versionSignee}{a.reference ? ` (${a.reference})` : ""} → version {version}{a.choixClient ? ", choix reçus du client après la signature" : ""}.
      </p>
      {a.aucun ? <p className="text-xs">Aucune différence de choix ni de quantité.</p> : (
        <>
          {bloc("Choix", a.choix)}
          {bloc(`Plan (${a.scene.length})`, a.scene.slice(0, 12))}
          {bloc("Matériaux à commander (écarts)", a.metre)}
        </>
      )}
      {a.avenants.length > 0 && (
        <p className="text-xs">Avenants préparés : {a.avenants.map((x, i) => (
          <span key={x.id}>{i ? ", " : ""}{a.projectId ? <Link className="underline" href={`/projets/${a.projectId}?onglet=argent`}>{x.numero}</Link> : x.numero} (v{x.version}, {x.statut.toLowerCase()})</span>
        ))}</p>
      )}
      {!a.aucun && (
        <Button size="sm" disabled={enCours || !a.projet} title={a.projet ? "Brouillon d'avenant dans le projet, à chiffrer ; rien n'est envoyé" : "Aucun projet relié à la version signée"} onClick={preparer} data-preparer-avenant>
          Préparer un avenant
        </Button>
      )}
    </section>
  );
}
