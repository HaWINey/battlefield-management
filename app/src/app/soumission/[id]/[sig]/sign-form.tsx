"use client";

import { TPS_RATE, TVQ_RATE } from "@/lib/taxes";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { STYLES_CONTRAT } from "@/lib/contrat/rendu-html";
import { Eraser, PenLine, Loader2, Timer, MessageSquareText, X } from "lucide-react";
import { formatCAD } from "@/lib/utils";
import type { ChoixSignature } from "@/lib/soumission-choix";
import { momentsVersements, montantsVersements, phraseVersements } from "@/lib/soumission-versements";
import { calculerMontants } from "@/lib/soumissions/montants";
import type { RegleOptionPublique } from "@/lib/soumissions/selection-publique";
import { LIBELLE_RABAIS_ENSEMBLE, type RabaisEnsemble } from "@/lib/soumissions/contenu-pdf";
import { PrixOption } from "@/components/soumission/prix-option";
import type { AffichagePrix } from "@/lib/soumission-affichage-prix";
import { finLisible, libelleRabais, tempsRestant, totauxAvecRabais, type OffreRabais } from "@/lib/soumission-rabais";
import { barreVisible, raisonBoutonGrise, texteTotalBarre } from "./barre-signature";

/**
 * Pad de signature tactile (doigt/souris/stylet) + acceptation de la soumission.
 * Aucune dépendance : canvas + pointer events.
 */
export interface OptionChoix {
  id: string;
  description: string;
  montant: number; // HT
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export function SignForm({
  quoteId,
  sig,
  defaultName,
  total,
  options,
  choixExclusifs,
  entreprise,
  versements = [20, 80],
  affichagePrix = "LES_DEUX",
  sousTotal = 0,
  offreRabais = null,
  contrat = null,
  regles = null,
  selectionInitiale = [],
  rabaisEnsemble = null,
}: {
  quoteId: string;
  sig: string;
  defaultName: string;
  total: number;
  options?: OptionChoix[] | null;
  /** Devis avec forfait : UN choix parmi ceux-ci (forfait, ou une option seule). */
  choixExclusifs?: ChoixSignature[] | null;
  /** Nom commercial de l'entreprise (autorisation des travaux). */
  entreprise: string;
  /** Modalités de paiement en % (lib/soumission-versements.ts) ; défaut 20/80. */
  versements?: number[];
  /** Prix montré à côté de chaque option (réglage de l'entreprise ou de la soumission). N'entre dans aucun calcul. */
  affichagePrix?: AffichagePrix;
  /** Prix avant taxes du devis entier (devis sans choix d'options) : base du rabais de signature rapide. */
  sousTotal?: number;
  /** Rabais de signature rapide : en cours (décompte) ou terminé. null = aucune offre. */
  offreRabais?: OffreRabais | null;
  /**
   * Plan 22 : HTML du contrat d'entreprise rempli (garantie comprise, échappé par lib/contrat/rendu-html.ts). Présent =
   * le contrat s'affiche en entier dans la page (L4-11 : plus de boîte à défiler), et la case ne se coche qu'une fois
   * le bas du contrat vu.
   */
  contrat?: string | null;
  /**
   * Plan 24 : options avec leur rôle (BASE incluse, CHOIX une par groupe, AJOUT au choix avec « requiert »). Présent =
   * le client choisit selon ces règles (calculées comme à la signature : lib/soumissions/montants.ts).
   */
  regles?: RegleOptionPublique[] | null;
  /** Plan 24 : sélection pré-cochée (configuration recommandée). */
  selectionInitiale?: string[];
  /** Plan 25 : rabais avant taxes quand toutes les parties sont cochées (recalculé ici comme au serveur). */
  rabaisEnsemble?: RabaisEnsemble | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);
  const avecContrat = !!contrat;
  const finContrat = useRef<HTMLDivElement>(null);
  const [contratLu, setContratLu] = useState(false);
  // L4-11 : lu = le bas du contrat (sentinelle) est passé à l'écran. Sans IntersectionObserver (vieux navigateur) : lu.
  useEffect(() => {
    const el = finContrat.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") { setContratLu(true); return; }
    const obs = new IntersectionObserver((entrees) => {
      if (entrees.some((e) => e.isIntersecting)) { setContratLu(true); obs.disconnect(); }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const [nom, setNom] = useState(defaultName);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // Choix des options : toutes cochées par défaut
  const [choix, setChoix] = useState<Set<string>>(new Set((options ?? []).map((o) => o.id)));

  // Totaux selon les options retenues (TPS 5 % / TVQ 9,975 %)
  // Choix exclusif (forfait) : aucun présélectionné — le client choisit lui-même.
  const exclusif = !!choixExclusifs && choixExclusifs.length > 1;
  const [cleExclusive, setCleExclusive] = useState<string | null>(null);
  const choixRetenu = exclusif ? choixExclusifs!.find((c) => c.cle === cleExclusive) ?? null : null;
  const optionMode = !exclusif && !!options && options.length > 1;
  // Plan 24 : choix selon les rôles des options.
  const roleMode = !exclusif && !!regles && regles.length > 1;
  const [selection, setSelection] = useState<Set<string>>(new Set(selectionInitiale));
  const calcRoles = roleMode ? calculerMontants(regles!, { versements, rabais: rabaisEnsemble, selection: Array.from(selection) }) : null;
  const numerosChoisis = new Set((regles ?? []).filter((o) => selection.has(o.id)).map((o) => o.numero));
  const requiertOk = (o: RegleOptionPublique, nums: Set<number | null>) => !o.requiert.length || o.requiert.some((n) => nums.has(n));
  /** Retire les ajouts dont les options requises ne sont plus choisies. */
  const purger = (ids: Set<string>) => {
    const nums = new Set((regles ?? []).filter((o) => ids.has(o.id)).map((o) => o.numero));
    for (const o of regles ?? []) if (o.role === "AJOUT" && ids.has(o.id) && !requiertOk(o, nums)) ids.delete(o.id);
    return ids;
  };
  const choisirDansGroupe = (o: RegleOptionPublique) => setSelection((prev) => {
    const next = new Set(prev);
    for (const x of regles ?? []) if (x.role === "CHOIX" && x.groupe === o.groupe) next.delete(x.id);
    next.add(o.id);
    return purger(next);
  });
  const basculerAjout = (o: RegleOptionPublique, coche: boolean) => setSelection((prev) => {
    const next = new Set(prev);
    if (coche) next.add(o.id); else next.delete(o.id);
    return purger(next);
  });
  // Contrat affiché : rempli avec la sélection en cours (prix, acompte, versements), relu au serveur après chaque changement.
  const [contratAffiche, setContratAffiche] = useState<string | null>(contrat);
  const [contratAJour, setContratAJour] = useState(true);
  // Lot 1 (L1-04, rapport 02 B6) : mise à jour du contrat impossible → le formulaire n'est plus bloqué pour toujours.
  const [contratErreur, setContratErreur] = useState(false);
  const cleSelection = Array.from(selection).sort().join(",");
  const premierRendu = useRef(true);
  useEffect(() => {
    if (!roleMode || !contrat) return;
    if (premierRendu.current) { premierRendu.current = false; return; }
    if (!calcRoles?.ok) return;
    setContratAJour(false);
    setContratErreur(false);
    const ctl = new AbortController();
    // Échec (réponse non OK, coupure) : on garde le contrat affiché, le formulaire se débloque et un message invite à
    // recharger. Le serveur fige de toute façon le contrat avec les montants réellement choisis.
    // L2A-28 : un premier échec est réessayé une fois, 2 s plus tard, avant d'afficher le message.
    let essais = 0;
    let relance: number | undefined;
    const echec = () => {
      if (ctl.signal.aborted) return;
      if (essais++ === 0) { relance = window.setTimeout(charger, 2000); return; }
      setContratAJour(true);
      setContratErreur(true);
    };
    function charger() {
      fetch(`/api/public/soumission/${quoteId}/${sig}/contrat?options=${encodeURIComponent(cleSelection)}`, { signal: ctl.signal, cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { html?: string } | null) => { if (j?.html) { setContratAffiche(j.html); setContratAJour(true); } else echec(); })
        .catch(echec);
    }
    const t = window.setTimeout(charger, 350);
    return () => { window.clearTimeout(t); if (relance !== undefined) window.clearTimeout(relance); ctl.abort(); };
  }, [cleSelection]); // eslint-disable-line react-hooks/exhaustive-deps
  // Rabais de signature rapide : décompte tenu par l'horloge du navigateur (le serveur revérifie à la signature).
  // `restantMs` reste null jusqu'au montage (même rendu au serveur et au navigateur).
  const finRabais = offreRabais ? new Date(offreRabais.finLe).getTime() : 0;
  const [restantMs, setRestantMs] = useState<number | null>(null);
  const [rabaisRefuse, setRabaisRefuse] = useState(false);
  useEffect(() => {
    if (!offreRabais || offreRabais.etat !== "EN_COURS") return;
    const maj = () => setRestantMs(finRabais - Date.now());
    maj();
    const t = window.setInterval(maj, 1000);
    return () => window.clearInterval(t);
  }, [offreRabais, finRabais]);
  const rabaisEnCours = !!offreRabais && offreRabais.etat === "EN_COURS" && !rabaisRefuse && (restantMs === null || restantMs > 0);
  const rabaisTermine = !!offreRabais && !rabaisEnCours;
  const termes = rabaisEnCours ? offreRabais : null;
  const nomRabais = offreRabais ? libelleRabais(offreRabais) : "";

  const htChoisi = roleMode
    ? (calcRoles?.ok ? calcRoles.ht : 0)
    : optionMode
    ? r2(options!.filter((o) => choix.has(o.id)).reduce((s, o) => s + o.montant, 0))
    : 0;
  // Sans rabais : exactement les calculs d'avant. Avec rabais : taxes calculées une fois sur le prix après rabais.
  const avecRabais = termes ? totauxAvecRabais(exclusif ? (choixRetenu?.montants.ht ?? 0) : optionMode || roleMode ? htChoisi : sousTotal, termes) : null;
  const tpsChoisi = avecRabais ? avecRabais.tps : r2(htChoisi * TPS_RATE);
  const tvqChoisi = avecRabais ? avecRabais.tvq : r2(htChoisi * TVQ_RATE);
  const totalChoisi = avecRabais && avecRabais.rabais > 0
    ? avecRabais.ttc
    : exclusif ? (choixRetenu?.montants.ttc ?? 0) : optionMode || roleMode ? r2(htChoisi + tpsChoisi + tvqChoisi) : total;
  const formRef = useRef<HTMLDivElement>(null);
  /** Lignes du rabais dans un bloc de totaux (rien si aucun rabais en cours). */
  const lignesRabais = avecRabais && avecRabais.rabais > 0 ? (
    <>
      <div className="flex justify-between font-medium text-primary" data-rabais-ligne><span>Rabais de signature rapide ({nomRabais})</span><span className="tabular-nums">−{formatCAD(avecRabais.rabais)}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">Prix après rabais</span><span className="tabular-nums">{formatCAD(avecRabais.ht)}</span></div>
    </>
  ) : null;
  const ligneEconomie = avecRabais && avecRabais.rabais > 0 ? (
    <div className="mt-1 rounded bg-primary/10 px-2 py-1 text-center text-xs font-semibold text-primary" data-rabais-economie>
      Vous économisez {formatCAD(avecRabais.economieTtc)} (taxes incluses) en signant avant le {finLisible(offreRabais!.finLe)}
    </div>
  ) : null;
  const acompteChoisi = montantsVersements(totalChoisi, versements)[0] ?? r2(totalChoisi * 0.2);
  const libelleAcompte = `Versement de ${versements[0]} % à la signature`;

  // Canvas net sur écrans haute densité, redimensionné avec son conteneur.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Redimensionner une zone de dessin l'EFFACE : sur téléphone, le clavier (champ « Nom ») ou la barre d'adresse
    // changent la taille de la fenêtre après la signature → image vide envoyée (constat SOU-2026-0041). On garde le
    // dessin (copié puis recollé) et on ne redimensionne que si la largeur change vraiment.
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.round(rect.width * dpr);
      const h = Math.round(rect.height * dpr);
      if (canvas.width === w && canvas.height === h) return;
      let copie: HTMLCanvasElement | null = null;
      if (canvas.width > 0 && canvas.height > 0) {
        copie = document.createElement("canvas");
        copie.width = canvas.width;
        copie.height = canvas.height;
        copie.getContext("2d")!.drawImage(canvas, 0, 0);
      }
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      if (copie) ctx.drawImage(copie, 0, 0, w, h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.scale(dpr, dpr);
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#1f2937";
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  function pos(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    canvasRef.current!.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    e.preventDefault();
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = pos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    setHasInk(true);
  }

  function up() {
    drawing.current = false;
  }

  /** Vrai si aucun pixel n'est dessiné (filet de sécurité avant l'envoi). */
  function zoneVide(): boolean {
    const c = canvasRef.current;
    if (!c || !c.width || !c.height) return true;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return false;
    return true;
  }

  function clear() {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasInk(false);
  }

  // ── L4-11 : barre « Signer » collante au téléphone ─────────────────────────────────────────────────────────────
  // Masquée quand la zone de signature est à l'écran, quand un champ a le focus (clavier ouvert) et quand la fenêtre
  // « Demander des changements » est ouverte. Rendue dans la page (pas de portail : le thème de la page s'applique).
  const zoneSignature = useRef<HTMLDivElement>(null);
  const [monte, setMonte] = useState(false);
  const [formulaireVisible, setFormulaireVisible] = useState(false);
  const [saisieActive, setSaisieActive] = useState(false);
  const [changementsOuvert, setChangementsOuvert] = useState(false);
  useEffect(() => {
    setMonte(true);
    const estSaisie = (t: EventTarget | null) =>
      t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit"].includes(t.type));
    const entre = (e: FocusEvent) => { if (estSaisie(e.target)) setSaisieActive(true); };
    const sort = (e: FocusEvent) => { if (estSaisie(e.target)) setSaisieActive(false); };
    document.addEventListener("focusin", entre);
    document.addEventListener("focusout", sort);
    const el = zoneSignature.current;
    const obs = el && typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entrees) => setFormulaireVisible(entrees.some((e) => e.isIntersecting)))
      : null;
    if (el && obs) obs.observe(el);
    return () => {
      document.removeEventListener("focusin", entre);
      document.removeEventListener("focusout", sort);
      obs?.disconnect();
    };
  }, []);
  const allerAuFormulaire = () => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  async function submit() {
    setError(null);
    if (exclusif && !choixRetenu) { setError("Choisissez le forfait ou une option seule."); return; }
    if (optionMode && choix.size === 0) { setError("Choisissez au moins une option."); return; }
    if (roleMode && calcRoles && !calcRoles.ok) { setError(calcRoles.erreur); return; }
    if (roleMode && avecContrat && !contratAJour) { setError("Le contrat se met à jour avec vos choix : un instant, puis signez."); return; }
    if (!nom.trim()) { setError("Inscrivez votre nom complet."); return; }
    if (!hasInk || zoneVide()) { setHasInk(false); setError("Tracez votre signature dans la zone ci-dessus."); return; }
    if (avecContrat && !contratLu) { setError("Faites défiler le contrat jusqu'à la fin avant de l'accepter."); return; }
    if (!consent) { setError("Cochez la case d'acceptation."); return; }
    setBusy(true);
    try {
      const res = await fetch(`/api/public/soumission/${quoteId}/${sig}/signer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: nom.trim(),
          signature: canvasRef.current!.toDataURL("image/png"),
          ...(exclusif && choixRetenu ? { optionIds: choixRetenu.ids } : roleMode ? { optionIds: Array.from(selection) } : optionMode ? { optionIds: Array.from(choix) } : {}),
          // Le total que le client a sous les yeux : le serveur refuse de signer un autre montant (rabais terminé entre-temps).
          totalAttendu: totalChoisi,
          ...(avecContrat ? { accepteContrat: consent } : {}),
        }),
      });
      const j = await res.json().catch(() => ({}));
      // Lot 1 (L1-04, rapport 02 B5) : déjà signée (2e essai après une coupure, double clic) → c'est un succès pour le
      // client : la page rechargée affiche « Merci, votre soumission est signée », jamais une erreur rouge.
      if (res.status === 409 && j?.dejaSignee) {
        setDone(true);
        setTimeout(() => window.location.reload(), 1200);
        return;
      }
      if (res.status === 409 && j?.rabaisTermine) setRabaisRefuse(true);
      if (!res.ok) throw new Error(j?.error ?? "Erreur lors de la signature");
      setDone(true);
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-6 text-center">
        <p className="text-lg font-semibold">✅ Soumission acceptée — merci!</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Vous recevrez une confirmation sous peu.
        </p>
      </div>
    );
  }

  const raisonGrise = raisonBoutonGrise({
    busy,
    erreurCalcul: roleMode && calcRoles && !calcRoles.ok ? calcRoles.erreur : null,
    avecContrat,
    contratLu,
    consent,
  });
  const montrerBarre = barreVisible({ monte, signee: done, formulaireVisible, saisieActive, fenetreOuverte: changementsOuvert });
  const etatTotal = { exclusif, choixFait: !!choixRetenu, calculOk: !(roleMode && calcRoles && !calcRoles.ok), total: totalChoisi };
  const totalBarre = texteTotalBarre(etatTotal);
  const totalConnu = !(etatTotal.exclusif && !etatTotal.choixFait) && etatTotal.calculOk;

  return (
    <>
    <div ref={formRef} className="scroll-mt-4 rounded-lg border bg-card p-4 sm:p-6">
      {/* Pastille flottante : décompte du rabais, ou « terminé ». Un clic amène à la signature. Au téléphone (L4-11), le
          rabais est dans la barre du bas : une seule chose flottante. */}
      {offreRabais && (
        <button
          type="button"
          onClick={allerAuFormulaire}
          className={`fixed bottom-4 right-4 z-50 hidden max-w-[calc(100vw-2rem)] items-center gap-2.5 rounded-full px-4 py-2.5 text-left shadow-lg ring-1 ring-black/5 transition-transform sm:flex hover:scale-[1.02] ${
            rabaisEnCours ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
          }`}
          aria-label={rabaisEnCours ? `Rabais de ${nomRabais} si vous signez avant le ${finLisible(offreRabais.finLe)}` : "Le rabais de signature rapide est terminé"}
          data-rabais-flottant={rabaisEnCours ? "en-cours" : "termine"}
        >
          <Timer className="h-5 w-5 shrink-0" />
          {rabaisEnCours ? (
            <span className="leading-tight">
              <span className="block text-xs font-medium opacity-90">Rabais de {nomRabais} si vous signez d&apos;ici</span>
              <span className="block text-base font-bold tabular-nums">{restantMs === null ? "…" : tempsRestant(restantMs)}</span>
            </span>
          ) : (
            <span className="leading-tight">
              <span className="block text-sm font-semibold">Trop tard : rabais terminé</span>
              <span className="block text-xs">L&apos;offre de {nomRabais} a pris fin</span>
            </span>
          )}
        </button>
      )}
      <h2 className="mb-1 flex items-center gap-2 font-semibold">
        <PenLine className="h-4 w-4 text-primary" /> Accepter et signer
      </h2>
      {rabaisEnCours && (
        <div className="mb-3 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm" data-rabais-bandeau="en-cours">
          <p className="font-semibold text-primary">Rabais de signature rapide : {nomRabais} de moins sur le prix avant taxes</p>
          <p className="mt-0.5">
            Valable si vous signez avant le <strong>{finLisible(offreRabais!.finLe)}</strong>
            {restantMs !== null && <> — il reste <strong className="tabular-nums">{tempsRestant(restantMs)}</strong></>}. Après cette heure, le rabais n&apos;est plus offert et le prix régulier s&apos;applique.
          </p>
        </div>
      )}
      {rabaisTermine && (
        <div className="mb-3 rounded-md border bg-muted/60 p-3 text-sm" data-rabais-bandeau="termine">
          <p className="font-semibold">Trop tard : le rabais de signature rapide n&apos;est plus offert</p>
          <p className="mt-0.5 text-muted-foreground">L&apos;offre de {nomRabais} a pris fin le {finLisible(offreRabais!.finLe)}. Le prix régulier s&apos;applique ; vous pouvez toujours signer votre soumission.</p>
        </div>
      )}
      <p className="mb-4 text-sm text-muted-foreground">
        {exclusif
          ? "Choisissez UNE des possibilités ci-dessous, puis signez avec votre doigt (ou la souris)."
          : optionMode || roleMode
          ? "Choisissez vos options, puis signez avec votre doigt (ou la souris)."
          : "Signez avec votre doigt (ou la souris) dans la zone ci-dessous."}
      </p>

      {exclusif && (
        <div className="mb-4 space-y-2" role="radiogroup" aria-label="Votre choix" data-choix-exclusifs>
          {choixExclusifs!.map((c) => {
            const coche = c.cle === cleExclusive;
            return (
              <label
                key={c.cle}
                className={`flex cursor-pointer items-start justify-between gap-3 rounded-md border p-3 text-sm transition-colors ${
                  coche ? "border-primary/50 bg-primary/5" : "hover:bg-muted/40"
                }`}
              >
                <span className="flex items-start gap-2.5">
                  <input
                    type="radio"
                    name="choix-soumission"
                    value={c.cle}
                    checked={coche}
                    onChange={() => setCleExclusive(c.cle)}
                    className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
                  />
                  <span>{c.libelle}</span>
                </span>
                <PrixOption ht={c.montants.ht} mode={affichagePrix} />
              </label>
            );
          })}
          {choixRetenu && (
            <div className="rounded-md bg-muted/50 p-3 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Avant taxes</span><span className="tabular-nums">{formatCAD(choixRetenu.montants.ht)}</span></div>
              {lignesRabais}
              <div className="flex justify-between"><span className="text-muted-foreground">TPS (5 %)</span><span className="tabular-nums">{formatCAD(lignesRabais ? tpsChoisi : choixRetenu.montants.tps)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">TVQ (9,975 %)</span><span className="tabular-nums">{formatCAD(lignesRabais ? tvqChoisi : choixRetenu.montants.tvq)}</span></div>
              <div className="mt-1 flex justify-between border-t pt-1 text-base font-bold"><span>Votre total</span><span className="tabular-nums">{formatCAD(totalChoisi)}</span></div>
              <div className="flex justify-between text-xs text-muted-foreground"><span>{libelleAcompte}</span><span className="tabular-nums">{formatCAD(acompteChoisi)}</span></div>
              {ligneEconomie}
            </div>
          )}
        </div>
      )}

      {roleMode && (() => {
        const bases = regles!.filter((o) => o.role === "BASE");
        const groupes = Array.from(new Set(regles!.filter((o) => o.role === "CHOIX").map((o) => o.groupe ?? "choix")));
        const ajouts = regles!.filter((o) => o.role === "AJOUT");
        const seulementAjouts = !bases.length && !groupes.length;
        const carte = (o: RegleOptionPublique, controle: ReactNode, actif: boolean, inactif = false, note?: string) => (
          <label
            key={o.id}
            className={`flex items-start justify-between gap-3 rounded-md border p-3 text-sm transition-colors ${inactif ? "cursor-not-allowed opacity-60" : "cursor-pointer"} ${
              actif ? "border-primary/50 bg-primary/5" : inactif ? "" : "hover:bg-muted/40"
            }`}
          >
            <span className="flex items-start gap-2.5">
              {controle}
              <span>
                {o.description}
                {note && <span className="mt-0.5 block text-xs text-muted-foreground">{note}</span>}
              </span>
            </span>
            <PrixOption ht={o.montant} mode={affichagePrix} />
          </label>
        );
        const ctrl = "mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]";
        return (
          <div className="mb-4 space-y-4" data-options-roles>
            {bases.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Inclus</p>
                {bases.map((o) => carte(o, <input type="checkbox" checked disabled className={ctrl} aria-label="Inclus" />, true, false, "Toujours inclus"))}
              </div>
            )}
            {groupes.map((g) => (
              <div key={g} className="space-y-2" role="radiogroup" aria-label={`Choisissez une option (${g})`}>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Choisissez une seule de ces options</p>
                {regles!.filter((o) => o.role === "CHOIX" && (o.groupe ?? "choix") === g).map((o) =>
                  carte(o, <input type="radio" name={`groupe-${g}`} checked={selection.has(o.id)} onChange={() => choisirDansGroupe(o)} className={ctrl} />, selection.has(o.id)),
                )}
              </div>
            ))}
            {ajouts.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{seulementAjouts ? "Cochez les options que vous retenez" : "Ajouts possibles"}</p>
                {ajouts.map((o) => {
                  const possible = requiertOk(o, numerosChoisis);
                  return carte(
                    o,
                    <input type="checkbox" checked={selection.has(o.id)} disabled={!possible} onChange={(e) => basculerAjout(o, e.target.checked)} className={ctrl} />,
                    selection.has(o.id),
                    !possible,
                    possible ? undefined : `Offert avec l'option ${o.requiert.join(" ou ")}`,
                  );
                })}
              </div>
            )}
            <div className="rounded-md bg-muted/50 p-3 text-sm" data-recapitulatif>
              {calcRoles && !calcRoles.ok ? (
                <p className="font-medium text-destructive">{calcRoles.erreur}</p>
              ) : (
                <>
                  <div className="flex justify-between"><span className="text-muted-foreground">Sous-total ({selection.size} option{selection.size > 1 ? "s" : ""})</span><span className="tabular-nums">{formatCAD(r2(htChoisi + (calcRoles?.ok ? calcRoles.rabais : 0)))}</span></div>
                  {calcRoles?.ok && calcRoles.rabais > 0 ? (
                    <div className="flex justify-between font-medium text-primary" data-rabais-ensemble><span>{LIBELLE_RABAIS_ENSEMBLE}</span><span className="tabular-nums">−{formatCAD(calcRoles.rabais)}</span></div>
                  ) : rabaisEnsemble && calcRoles?.ok ? (
                    <p className="text-xs text-muted-foreground" data-rabais-ensemble-offert>{LIBELLE_RABAIS_ENSEMBLE} : −{formatCAD(rabaisEnsemble.ht)} avant taxes en cochant les {rabaisEnsemble.parties.length} parties.</p>
                  ) : null}
                  {lignesRabais}
                  <div className="flex justify-between"><span className="text-muted-foreground">TPS (5 %)</span><span className="tabular-nums">{formatCAD(tpsChoisi)}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">TVQ (9,975 %)</span><span className="tabular-nums">{formatCAD(tvqChoisi)}</span></div>
                  <div className="mt-1 flex justify-between border-t pt-1 text-base font-bold"><span>Votre total</span><span className="tabular-nums">{formatCAD(totalChoisi)}</span></div>
                  {montantsVersements(totalChoisi, versements).map((m, i) => (
                    <div key={i} className="flex justify-between text-xs text-muted-foreground"><span>Versement de {versements[i]} % {momentsVersements(versements.length)[i]}</span><span className="tabular-nums">{formatCAD(m)}</span></div>
                  ))}
                  {ligneEconomie}
                </>
              )}
            </div>
          </div>
        );
      })()}

      {optionMode && (
        <div className="mb-4 space-y-2">
          {options!.map((o) => {
            const coche = choix.has(o.id);
            return (
              <label
                key={o.id}
                className={`flex cursor-pointer items-start justify-between gap-3 rounded-md border p-3 text-sm transition-colors ${
                  coche ? "border-primary/50 bg-primary/5" : "hover:bg-muted/40"
                }`}
              >
                <span className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={coche}
                    onChange={(e) => {
                      setChoix((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(o.id);
                        else next.delete(o.id);
                        return next;
                      });
                    }}
                    className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
                  />
                  <span>{o.description}</span>
                </span>
                <PrixOption ht={o.montant} mode={affichagePrix} />
              </label>
            );
          })}

          <div className="rounded-md bg-muted/50 p-3 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Sous-total ({choix.size} option{choix.size > 1 ? "s" : ""})</span><span className="tabular-nums">{formatCAD(htChoisi)}</span></div>
            {lignesRabais}
            <div className="flex justify-between"><span className="text-muted-foreground">TPS (5 %)</span><span className="tabular-nums">{formatCAD(tpsChoisi)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">TVQ (9,975 %)</span><span className="tabular-nums">{formatCAD(tvqChoisi)}</span></div>
            <div className="mt-1 flex justify-between border-t pt-1 text-base font-bold"><span>Votre total</span><span className="tabular-nums">{formatCAD(totalChoisi)}</span></div>
            <div className="flex justify-between text-xs text-muted-foreground"><span>{libelleAcompte}</span><span className="tabular-nums">{formatCAD(acompteChoisi)}</span></div>
            {ligneEconomie}
          </div>
        </div>
      )}

      {/* Devis sans choix d'options : le total avec le rabais (le résumé du haut montre le prix régulier). */}
      {!exclusif && !optionMode && !roleMode && lignesRabais && avecRabais && (
        <div className="mb-4 rounded-md bg-muted/50 p-3 text-sm" data-rabais-totaux>
          <div className="flex justify-between"><span className="text-muted-foreground">Prix régulier avant taxes</span><span className="tabular-nums">{formatCAD(avecRabais.htAvant)}</span></div>
          {lignesRabais}
          <div className="flex justify-between"><span className="text-muted-foreground">TPS (5 %)</span><span className="tabular-nums">{formatCAD(avecRabais.tps)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">TVQ (9,975 %)</span><span className="tabular-nums">{formatCAD(avecRabais.tvq)}</span></div>
          <div className="mt-1 flex justify-between border-t pt-1 text-base font-bold"><span>Votre total</span><span className="tabular-nums">{formatCAD(avecRabais.ttc)}</span></div>
          <div className="flex justify-between text-xs text-muted-foreground"><span>{libelleAcompte}</span><span className="tabular-nums">{formatCAD(acompteChoisi)}</span></div>
          {ligneEconomie}
        </div>
      )}

      {avecContrat && (
        <>
      <h3 className="mb-2 text-base font-semibold">Contrat d&apos;entreprise et garantie</h3>
      <p className="mb-2 text-xs text-muted-foreground">Lisez le contrat jusqu&apos;en bas pour pouvoir l&apos;accepter.</p>
      <style dangerouslySetInnerHTML={{ __html: STYLES_CONTRAT }} />
      <div
        role="region"
        aria-label="Contrat d'entreprise"
        className="contrat mb-1 rounded-md border bg-white p-4"
        dangerouslySetInnerHTML={{ __html: contratAffiche ?? "" }}
      />
      {/* Sentinelle : le bas du contrat est passé à l'écran = contrat lu. */}
      <div ref={finContrat} aria-hidden className="h-px" data-fin-contrat />
      <p className={`${contratErreur ? "mb-1" : "mb-4"} text-xs ${contratLu ? "text-muted-foreground" : "font-medium text-primary"}`}>
        {contratLu ? "✓ Contrat lu jusqu'en bas." : "↓ Faites défiler le contrat jusqu'en bas."}
      </p>
      {contratErreur && (
        <p className="mb-4 text-xs font-medium text-destructive" role="alert" data-contrat-erreur>
          Le contrat n&apos;a pas pu se mettre à jour avec vos derniers choix. Rechargez la page pour le voir à jour avant de signer.
        </p>
      )}
        </>
      )}

      <div ref={zoneSignature} data-zone-signature>
      <label className="mb-1 block text-sm font-medium">Nom complet</label>
      <input
        value={nom}
        onChange={(e) => setNom(e.target.value)}
        className="mb-4 h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
        placeholder="Votre nom complet"
        autoComplete="name"
      />

      <div className="relative mb-2 rounded-md border-2 border-dashed bg-white">
        <canvas
          ref={canvasRef}
          className="h-40 w-full touch-none rounded-md"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
        />
        {!hasInk && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-gray-400">
            ✍️ Signez ici
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={clear}
        className="mb-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <Eraser className="h-3.5 w-3.5" /> Effacer et recommencer
      </button>

      {avecContrat ? (
      <>
      <label className={`mb-4 flex items-start gap-2.5 text-sm ${contratLu ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
        <input
          type="checkbox"
          checked={consent}
          disabled={!contratLu}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
        />
        <span>
          J&apos;ai lu et j&apos;accepte la soumission, le contrat d&apos;entreprise et les conditions de garantie
          {totalChoisi > 0 ? ` (montant de ${formatCAD(totalChoisi)}, taxes incluses${exclusif && choixRetenu ? ` — ${choixRetenu.libelle}` : ""}${roleMode ? `, ${selection.size} option${selection.size > 1 ? "s" : ""} retenue${selection.size > 1 ? "s" : ""}` : ""})` : ""}.
          {" "}Paiement : {phraseVersements(versements)}.
        </span>
      </label>
      </>
      ) : (
      <label className="mb-4 flex cursor-pointer items-start gap-2.5 text-sm">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
        />
        <span>
          J&apos;accepte la soumission{totalChoisi > 0 ? ` au montant de ${formatCAD(totalChoisi)} (taxes incluses${avecRabais && avecRabais.rabais > 0 ? `, rabais de signature rapide de ${formatCAD(avecRabais.rabais)} avant taxes compris` : ""}${exclusif && choixRetenu ? ` — ${choixRetenu.libelle}` : ""}${optionMode ? `, ${choix.size} option${choix.size > 1 ? "s" : ""} retenue${choix.size > 1 ? "s" : ""}` : roleMode ? `, ${selection.size} option${selection.size > 1 ? "s" : ""} retenue${selection.size > 1 ? "s" : ""}` : ""})` : ""} et
          j&apos;autorise {entreprise} à procéder aux travaux décrits.
          {" "}Paiement : {phraseVersements(versements)}.
        </span>
      </label>
      )}

      {error && <p className="mb-3 text-sm font-medium text-destructive">{error}</p>}

      <button
        type="button"
        onClick={submit}
        disabled={busy || (avecContrat && (!contratLu || !consent)) || (roleMode && !!calcRoles && !calcRoles.ok)}
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary text-base font-semibold text-primary-foreground shadow-sm transition-all hover:bg-primary/90 active:scale-[0.99] disabled:opacity-60"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {busy ? "Signature en cours…" : "Accepter la soumission"}
      </button>
      {raisonGrise && (
        <p className="mt-2 text-center text-sm font-medium text-primary" role="status" data-raison-bouton>{raisonGrise}</p>
      )}
      </div>

      {/* L4-12 : demander des changements au lieu de signer (la soumission reste signable). */}
      <button
        type="button"
        onClick={() => setChangementsOuvert(true)}
        className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-md border bg-background text-sm font-medium text-primary transition-colors hover:bg-muted"
        data-demander-changements
      >
        <MessageSquareText className="h-4 w-4" /> Demander des changements
      </button>

      <p className="mt-3 text-center text-xs text-muted-foreground">
        Votre signature électronique a la même valeur qu'une signature manuscrite
        (Loi concernant le cadre juridique des technologies de l&apos;information, Québec).
      </p>
    </div>

    {/* L4-11 : place réservée sous la page au téléphone, pour que la barre ne cache jamais le bas de la page. */}
    <div aria-hidden className="sm:hidden" style={{ height: "calc(4.5rem + env(safe-area-inset-bottom))" }} />

    {/* L4-11 : barre du bas au téléphone (total choisi + « Signer », atteignable au pouce, au-dessus de la zone sûre d'iOS). */}
    {montrerBarre && (
      <div
        className="fixed inset-x-0 bottom-0 z-50 border-t bg-card shadow-[0_-4px_16px_rgba(0,0,0,0.08)] sm:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        data-barre-signature
      >
        <div className="mx-auto flex min-h-[4rem] max-w-3xl items-center justify-between gap-3 px-4 py-2">
          <div className="min-w-0 leading-tight">
            {offreRabais && (
              <p className={`flex items-center gap-1 text-[11px] font-semibold ${rabaisEnCours ? "text-primary" : "text-muted-foreground"}`} data-rabais-barre={rabaisEnCours ? "en-cours" : "termine"}>
                <Timer className="h-3.5 w-3.5 shrink-0" />
                {rabaisEnCours ? <span className="truncate">Rabais de {nomRabais} : {restantMs === null ? "…" : tempsRestant(restantMs)}</span> : <span className="truncate">Rabais terminé</span>}
              </p>
            )}
            <p className="text-xs text-muted-foreground">Votre total{totalConnu ? " (taxes incluses)" : ""}</p>
            <p className="truncate text-base font-bold tabular-nums" data-total-barre>{totalBarre}</p>
            <button type="button" onClick={() => setChangementsOuvert(true)} className="text-xs font-medium text-primary underline underline-offset-2">
              Demander des changements
            </button>
          </div>
          <button
            type="button"
            onClick={allerAuFormulaire}
            className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-md bg-primary px-6 text-base font-semibold text-primary-foreground shadow-sm active:scale-[0.99]"
          >
            <PenLine className="h-4 w-4" /> Signer
          </button>
        </div>
      </div>
    )}

    {changementsOuvert && <DemandeChangements quoteId={quoteId} sig={sig} onFermer={() => setChangementsOuvert(false)} />}
    </>
  );
}

/**
 * L4-12 : fenêtre « Demander des changements ». Texte libre (1 000 caractères), case « Je préfère qu'on m'appelle ».
 * Le texte n'est jamais interprété comme du HTML (champ de saisie et texte React). La soumission reste signable.
 */
function DemandeChangements({ quoteId, sig, onFermer }: { quoteId: string; sig: string; onFermer: () => void }) {
  const MAX = 1000;
  const [texte, setTexte] = useState("");
  const [rappel, setRappel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoye, setEnvoye] = useState(false);

  // Échap ferme ; la page derrière ne défile pas pendant que la fenêtre est ouverte.
  const fermer = useRef(onFermer);
  fermer.current = onFermer;
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape") fermer.current(); };
    document.addEventListener("keydown", touche);
    const avant = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", touche);
      document.body.style.overflow = avant;
    };
  }, []);

  async function envoyer() {
    setErreur(null);
    if (!texte.trim()) { setErreur("Écrivez ce que vous aimeriez changer."); return; }
    setBusy(true);
    try {
      const res = await fetch(`/api/public/soumission/${quoteId}/${sig}/changements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texte: texte.slice(0, MAX), rappel }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j?.error === "string" ? j.error : "L'envoi n'a pas fonctionné. Réessayez ou appelez-nous.");
      setEnvoye(true);
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:items-center"
      style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))", paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onFermer(); }}
      data-fenetre-changements
    >
      <div role="dialog" aria-modal="true" aria-labelledby="titre-changements" className="w-full max-w-lg rounded-lg border bg-card p-4 text-card-foreground shadow-xl sm:p-6">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="titre-changements" className="text-lg font-semibold">{envoye ? "Demande envoyée" : "Qu'aimeriez-vous changer ?"}</h2>
          <button type="button" onClick={onFermer} aria-label="Fermer" className="-m-2 inline-flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-muted">
            <X className="h-5 w-5" />
          </button>
        </div>
        {envoye ? (
          <>
            <p className="text-sm">Merci, nous vous revenons d&apos;ici 1 jour ouvrable.</p>
            <p className="mt-1 text-sm text-muted-foreground">Votre soumission reste disponible : vous pouvez la signer quand vous le voulez.</p>
            <button type="button" onClick={onFermer} className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-md bg-primary text-base font-semibold text-primary-foreground">
              Fermer
            </button>
          </>
        ) : (
          <>
            <p className="mb-2 text-sm text-muted-foreground">Dites-nous ce que vous voulez ajouter, retirer ou modifier. Nous ajustons votre soumission et vous la renvoyons.</p>
            <textarea
              value={texte}
              onChange={(e) => setTexte(e.target.value.slice(0, MAX))}
              maxLength={MAX}
              rows={5}
              autoFocus
              aria-label="Changements souhaités"
              placeholder="Par exemple : retirer l'option X, changer le revêtement du plancher…"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-base"
              data-texte-changements
            />
            <p className="mt-1 text-right text-xs text-muted-foreground tabular-nums">{texte.length} / {MAX}</p>
            <label className="mt-2 flex cursor-pointer items-center gap-2.5 text-sm">
              <input type="checkbox" checked={rappel} onChange={(e) => setRappel(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" />
              Je préfère qu&apos;on m&apos;appelle
            </label>
            {erreur && <p className="mt-3 text-sm font-medium text-destructive" role="alert">{erreur}</p>}
            <button
              type="button"
              onClick={envoyer}
              disabled={busy || !texte.trim()}
              className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary text-base font-semibold text-primary-foreground disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {busy ? "Envoi…" : "Envoyer ma demande"}
            </button>
            <button type="button" onClick={onFermer} className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-md text-sm text-muted-foreground hover:bg-muted">
              Annuler
            </button>
          </>
        )}
      </div>
    </div>
  );
}
