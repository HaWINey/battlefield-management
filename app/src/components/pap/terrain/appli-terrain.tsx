"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §8, §9, T2.1 à T2.14, T4.1 à T4.3) — appli du vendeur /terrain (iPhone d'abord).
 *
 * Plein écran, portrait, une main : carte centrée sur moi (point bleu), mes territoires en avant, bandeau du bas
 * (prochaine porte non cognée + flèche + distance, compteur du quart, file d'envoi), feuille d'une porte au toucher,
 * fiche lead rapide, aide-mémoire, ciblage, résultats. Un statut = UN toucher : affiché tout de suite (surcouche
 * optimiste), il part ensuite par la file locale (IndexedDB, idClient, retrait après accusé seulement).
 * Hors ligne : journée téléchargée (portes, statuts, réglages) + tuiles gardées par le service worker (sw-terrain.js).
 * L'API est injectée (`api`) : la vraie en production (apiReseau), une simulée dans les essais.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Map as CarteMaplibre } from "maplibre-gl";
import { CartePapDynamique } from "@/components/pap/carte/carte-pap-dynamique";
import { estGroupe, type ElementCarte, type PointCarte, type ZoneCarte } from "@/lib/pap/carte/types";
import type { ApiTerrain, FichePorte, FiltreCible, ResumeQuart } from "./api-terrain";
import { HorsLigne } from "./api-terrain";
import { clePorte, compter, couleurEpingle, entreeCognage, nouvelleSurcouche, pictoEpingle, STATUTS_REPLI, type Compteurs, type CouleurPar, type DonneesEpingle, type StatutVue, type Surcouche } from "./apparence";
import { FicheLeadRapide } from "./fiche-lead";
import { FeuillePorte, type ChoixStatut, type PorteOuverte } from "./feuille-porte";
import { FileEnvoi, nouvelIdClient, type EtatFile } from "./file-envoi";
import { boiteDe, dansZone, pointCardinal, prochainePorte, rotationFleche, texteDistance } from "./geo";
import { useAuReveil, useEcranAllume, useEcranLarge, useEnLigne, useInstallee, usePosition } from "./hooks";
import { doitTelecharger, portesHorsLigne, prechargerTuiles, type JourneeLocale } from "./journee";
import { demanderPersistance, ecrireLocal, effacerDonneesLocales, lireLocal, magasinIndexedDb } from "./stockage-local";
import { AideMemoire, InstallerAppli, ListeRefus, MesResultats, PanneauCiblage, QrAccroche, ResumeQuartVue } from "./ecrans";
import { avisLoi25 } from "./textes";
import { confirmer } from "@/components/ui/confirmation";

export interface AppliTerrainProps {
  api: ApiTerrain;
  vendeur: { id: string; nom: string | null; slug: string | null };
  onDeconnexion: () => Promise<void> | void;
  /** Essais hors application : ne pas inscrire le service worker. */
  sansServiceWorker?: boolean;
  urlTuiles?: string;
  urlPolices?: string;
}

interface Prefs { soleil: boolean; filtre: FiltreCible; couleurPar: CouleurPar }
const PREFS_DEPART: Prefs = { soleil: false, filtre: {}, couleurPar: "statut" };
const COMPTEURS_VIDES: Compteurs = { quartId: null, portes: 0, contacts: 0, rdv: 0, vues: [] };
const POSITION_MS = 2 * 60_000;
const RAFRAICHIR_MS = 15_000;
type Ecran = null | "aide" | "ciblage" | "resultats" | "installer" | "refus" | "menu";

const STYLE = `
.pap-terrain{--pf:hsl(var(--background));--pt:hsl(var(--foreground));--pd:hsl(var(--muted-foreground));--pb:hsl(var(--border));--pp:hsl(var(--primary));--ppt:hsl(var(--primary-foreground));
  color:var(--pt);font-size:16px;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;-webkit-text-size-adjust:100%}
.pap-terrain input,.pap-terrain textarea{-webkit-user-select:text;user-select:text}
.pap-terrain[data-soleil="1"]{--pf:#fff;--pt:#000;--pd:#111827;--pb:#000;--pp:#000;--ppt:#fff;font-weight:500}
.pap-panneau{background:var(--pf);color:var(--pt)}
.pap-doux{color:var(--pd)}.pap-bord{border-color:var(--pb)}.pap-poignee{background:var(--pb)}
.pap-puce{border:1px solid var(--pb);border-radius:12px;background:var(--pf);color:var(--pt)}
.pap-terrain[data-soleil="1"] .pap-puce,.pap-terrain[data-soleil="1"] .pap-champ,.pap-terrain[data-soleil="1"] .pap-bouton-rond{border-width:2px}
.pap-puce-active{border-color:var(--pp);box-shadow:inset 0 0 0 2px var(--pp);font-weight:600}
.pap-puce:disabled,.pap-gros-bouton:disabled,.pap-bouton-principal:disabled{opacity:.45}
.pap-champ{font-size:16px;min-height:44px;border:1px solid var(--pb);border-radius:10px;padding:8px 12px;background:var(--pf);color:var(--pt)}
.pap-bouton-principal{background:var(--pp);color:var(--ppt);border-radius:14px;font-weight:600}
.pap-bouton-rond{border:1px solid var(--pb);border-radius:999px;background:var(--pf);color:var(--pt)}
.pap-gros-bouton{box-shadow:0 1px 0 rgba(0,0,0,.25)}
.pap-terrain[data-soleil="1"] .pap-gros-bouton{outline:2px solid #000}
.pap-alerte{background:#fee2e2;color:#7f1d1d}.pap-avis{background:#fef3c7;color:#78350f}
.pap-terrain[data-soleil="1"] .pap-alerte,.pap-terrain[data-soleil="1"] .pap-avis{background:#fff;color:#000;border:2px solid #000}
.pap-flottant{background:color-mix(in srgb,var(--pf) 94%,transparent);color:var(--pt);border:1px solid var(--pb);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.pap-terrain[data-soleil="1"] .pap-flottant{background:#fff;border:2px solid #000}
@keyframes pap-pouls{0%{box-shadow:0 0 0 0 rgba(37,99,235,.55)}100%{box-shadow:0 0 0 14px rgba(37,99,235,0)}}
.pap-pouls{animation:pap-pouls 1.1s ease-out 2 backwards}
`;

function Fleche({ rotation }: { rotation: number }) {
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden style={{ transform: `rotate(${rotation}deg)`, transition: "transform 300ms" }}>
      <path d="M12 2 L20 21 L12 16.5 L4 21 Z" fill="currentColor" />
    </svg>
  );
}

const minutesDepuis = (iso: string, maintenant: number) => Math.max(0, Math.floor((maintenant - new Date(iso).getTime()) / 60_000));

export function AppliTerrain(props: AppliTerrainProps) {
  const [monte, setMonte] = useState(false);
  useEffect(() => setMonte(true), []);
  if (!monte) return null;
  return createPortal(<Terrain {...props} />, document.body);
}

function Terrain({ api, vendeur, onDeconnexion, sansServiceWorker, urlTuiles, urlPolices }: AppliTerrainProps) {
  const enLigne = useEnLigne();
  const { installee, ios } = useInstallee();
  const large = useEcranLarge();
  const [jl, setJl] = useState<JourneeLocale | null>(null);
  const [pret, setPret] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(PREFS_DEPART);
  const [quart, setQuart] = useState<{ id: string; debut: string } | null>(null);
  const [compteurs, setCompteurs] = useState<Compteurs>(COMPTEURS_VIDES);
  const [suivreGps, setSuivreGps] = useState(false);
  const { position, erreur: erreurGps } = usePosition(!!quart || suivreGps);
  const ecranAllume = useEcranAllume(!!quart);
  const file = useMemo(() => new FileEnvoi(magasinIndexedDb, (e) => api.cognages(e)), [api]);
  const [etatFile, setEtatFile] = useState<EtatFile>({ enAttente: 0, refuses: [], envoiEnCours: false, dernierEchec: null });
  const [surcouches, setSurcouches] = useState<Map<string, Surcouche>>(new Map());
  const [rafraichir, setRafraichir] = useState(0);
  const [versionPoints, setVersionPoints] = useState(0);
  const pointsVus = useRef<Map<string, PointCarte>>(new Map());
  const nouvelles = useRef<Map<string, PointCarte & { envoyee?: boolean }>>(new Map());
  const [ouverte, setOuverte] = useState<PorteOuverte | null>(null);
  const [fiche, setFiche] = useState<FichePorte | null>(null);
  const [chargementFiche, setChargementFiche] = useState(false);
  const [ecran, setEcran] = useState<Ecran>(null);
  const [lead, setLead] = useState<{ porte: PorteOuverte; rdv: boolean; note: string; porteId: string | null } | null>(null);
  const [qr, setQr] = useState<{ porteId: string | null } | null>(null);
  const [resume, setResume] = useState<ResumeQuart | null>(null);
  const [message, setMessage] = useState<{ texte: string; ton: "ok" | "erreur" | "info"; action?: { libelle: string; f: () => void } } | null>(null);
  const [appuiLong, setAppuiLong] = useState<{ lat: number; lng: number } | null>(null);
  const [adresseNouvelle, setAdresseNouvelle] = useState("");
  const [occupeQuart, setOccupeQuart] = useState(false);
  const [confirmerFin, setConfirmerFin] = useState(false);
  const [telechargement, setTelechargement] = useState<string | null>(null);
  const [installerMontre, setInstallerMontre] = useState(true);
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const [pouls, setPouls] = useState(0);
  const carte = useRef<CarteMaplibre | null>(null);
  const centre = useRef(false);
  const tampon = useRef<{ lat: number; lng: number; precisionM: number; at: string }[]>([]);

  // Dernières valeurs pour les rappels (évite de recréer sourcePoints à chaque rendu).
  const r = useRef({ quart, position, jl, compteurs, prefs, enLigne, pret });
  r.current = { quart, position, jl, compteurs, prefs, enLigne, pret };

  const statuts: StatutVue[] = jl?.journee.statuts?.length ? jl.journee.statuts : STATUTS_REPLI;
  const parType = (t: string) => statuts.find((s) => s.type === t) ?? STATUTS_REPLI.find((s) => s.type === t)!;
  const dire = useCallback((texte: string, ton: "ok" | "erreur" | "info" = "info", action?: { libelle: string; f: () => void }) => setMessage({ texte, ton, action }), []);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), message.action ? 6000 : 3200);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(() => { const t = setInterval(() => setMaintenant(Date.now()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => file.abonner(setEtatFile), [file]);

  // ── Journée ──
  const telecharger = useCallback(async (auto = false) => {
    if (!navigator.onLine) { if (!auto) dire("Hors ligne : la journée se télécharge avec le réseau (Wi-Fi le matin).", "erreur"); return; }
    try {
      setTelechargement("Téléchargement de ma journée…");
      const j = await api.maJournee();
      if (j.vendeur.id !== vendeur.id) { await effacerDonneesLocales(); throw new Error("Autre vendeur : données effacées."); }
      const local: JourneeLocale = { journee: j, telechargeeLe: new Date().toISOString(), tuiles: 0 };
      await ecrireLocal("journee", local);
      setJl(local);
      setQuart(j.quart ? { id: j.quart.id, debut: j.quart.debut } : null);
      setTelechargement("Carte des territoires…");
      const n = await prechargerTuiles(j, urlTuiles).catch(() => 0);
      const avecTuiles = { ...local, tuiles: n };
      await ecrireLocal("journee", avecTuiles);
      setJl(avecTuiles);
      if (!auto) dire(`Journée téléchargée : ${j.portes.length} portes, ${n} tuiles de carte.`, "ok");
    } catch (e) {
      if (!auto || !(e instanceof HorsLigne)) dire(e instanceof HorsLigne ? "Hors ligne." : (e as Error).message, "erreur");
    } finally {
      setTelechargement(null);
    }
  }, [api, vendeur.id, urlTuiles, dire]);

  useEffect(() => {
    let fini = false;
    (async () => {
      if (!sansServiceWorker && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw-chat.js", { scope: "/" }).catch(() => undefined);
      void demanderPersistance();
      const proprio = await lireLocal<string>("proprietaire").catch(() => null);
      if (proprio && proprio !== vendeur.id) await effacerDonneesLocales();
      await ecrireLocal("proprietaire", vendeur.id).catch(() => undefined);
      const [j, p, c] = await Promise.all([lireLocal<JourneeLocale>("journee"), lireLocal<Prefs>("prefs"), lireLocal<Compteurs>("compteurs")]).catch(() => [null, null, null] as const);
      if (fini) return;
      if (j) { setJl(j); setQuart(j.journee.quart ? { id: j.journee.quart.id, debut: j.journee.quart.debut } : null); }
      if (p) setPrefs({ ...PREFS_DEPART, ...p });
      if (c) setCompteurs(c);
      setPret(true);
      // Téléchargement automatique le matin, au premier lancement.
      if (doitTelecharger(j, new Date())) void telecharger(true);
      void file.vider();
    })();
    return () => { fini = true; };
  }, [vendeur.id, sansServiceWorker, file, telecharger]);

  useEffect(() => { if (pret) void ecrireLocal("prefs", prefs).catch(() => undefined); }, [prefs, pret]);
  useEffect(() => { if (pret) void ecrireLocal("compteurs", compteurs).catch(() => undefined); }, [compteurs, pret]);

  // La file se vide à l'ouverture, au retour au premier plan, au retour du réseau (et à chaque cognage).
  useAuReveil(() => {
    // Pas avant la vérification du propriétaire des données locales (démarrage ci-dessus, qui vide la file lui-même).
    if (!r.current.pret) return;
    void file.vider().then((x) => { if (x?.acceptes.length) setRafraichir((n) => n + 1); });
    const j = r.current.jl;
    if (j && doitTelecharger(j, new Date()) && navigator.onLine) void telecharger(true);
  });

  // Portes ajoutées à la main : retirées de la carte locale une fois la file vide (le serveur les montre).
  useEffect(() => {
    if (etatFile.enAttente === 0) for (const [id, p] of nouvelles.current) if (p.envoyee) nouvelles.current.delete(id);
  }, [etatFile.enAttente]);

  // Rafraîchir les épingles toutes les 15 s (anti-doublon entre collègues, T2.9).
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible" && navigator.onLine) setRafraichir((n) => n + 1); }, RAFRAICHIR_MS);
    return () => clearInterval(t);
  }, []);

  // ── Positions pendant le quart (toutes les 2 min et à chaque cognage) ──
  const envoyerPosition = useCallback(() => {
    const { quart: q, position: p } = r.current;
    if (!q || !p) return;
    tampon.current = [...tampon.current, { lat: p.lat, lng: p.lng, precisionM: Math.round(p.precisionM), at: new Date(p.at).toISOString() }].slice(-60);
    const lot = tampon.current;
    void api.positions(lot).then((ok) => { if (ok) tampon.current = tampon.current.filter((x) => !lot.includes(x)); });
  }, [api]);
  useEffect(() => {
    if (!quart) return;
    const t = setInterval(envoyerPosition, POSITION_MS);
    return () => clearInterval(t);
  }, [quart, envoyerPosition]);

  // Centrer sur moi à la première position (ou sur mes territoires).
  useEffect(() => {
    if (centre.current || !carte.current) return;
    if (position) { carte.current.jumpTo({ center: [position.lng, position.lat], zoom: Math.max(carte.current.getZoom(), 16.5) }); centre.current = true; return; }
    const b = jl ? boiteDe(jl.journee.territoires.map((t) => t.polygone)) : null;
    if (b) { carte.current.fitBounds([[b.minLng, b.minLat], [b.maxLng, b.maxLat]], { padding: 40, duration: 0, maxZoom: 17 }); centre.current = true; }
  }, [position, jl, versionPoints]);

  // ── Carte ──
  const sourcePoints = useCallback(async (zone: ZoneCarte, zoom: number, signal: AbortSignal): Promise<ElementCarte[]> => {
    let pts: ElementCarte[];
    try {
      pts = await api.points(zone, zoom, r.current.prefs.filtre, signal);
    } catch (e) {
      if (signal.aborted || (e as Error)?.name === "AbortError") throw e;
      pts = portesHorsLigne(r.current.jl?.journee ?? null, zone, r.current.prefs.filtre);
    }
    for (const n of nouvelles.current.values()) if (dansZone(n, zone)) pts = [...pts, n];
    pointsVus.current = new Map(pts.filter((p): p is PointCarte => !estGroupe(p)).map((p) => [p.id, p]));
    setVersionPoints((v) => v + 1);
    return pts;
  }, [api]);

  const couleur = useCallback((p: PointCarte) => couleurEpingle(p.donnees as DonneesEpingle, prefs.couleurPar, surcouches.get(clePorte(p.id, p.donnees as DonneesEpingle))), [prefs.couleurPar, surcouches]);
  const pictogramme = useCallback((p: PointCarte) => pictoEpingle(p.donnees as DonneesEpingle, surcouches.get(clePorte(p.id, p.donnees as DonneesEpingle))), [surcouches]);
  const polygones = useMemo(() => (jl?.journee.territoires ?? []).map((t) => ({ id: t.id, nom: t.nom, couleur: t.couleur, polygone: t.polygone as GeoJSON.Polygon })), [jl]);

  const trouverPoint = useCallback((id: string): PointCarte | null => pointsVus.current.get(id) ?? nouvelles.current.get(id) ?? r.current.jl?.journee.portes.find((p) => p.id === id) ?? null, []);

  // ── Prochaine porte ──
  const prochaine = useMemo(() => {
    const candidats = new Map<string, PointCarte>();
    for (const p of jl?.journee.portes ?? []) candidats.set(p.id, p);
    for (const p of pointsVus.current.values()) candidats.set(p.id, p);
    const libres = [...candidats.values()].filter((p) => !surcouches.has(clePorte(p.id, p.donnees as DonneesEpingle)) && !(p.donnees as DonneesEpingle).nouvelle);
    return prochainePorte(libres as never[], position, new Set(ouverte ? [ouverte.id] : []), new Date(maintenant)) as { porte: PointCarte; distanceM: number; cap: number } | null;
    // versionPoints : les épingles visibles ont changé
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jl, position, surcouches, ouverte, maintenant, versionPoints]);

  // ── Ouvrir une porte ──
  const demandeFiche = useRef<string | null>(null);
  const ouvrirPorte = useCallback((p: PointCarte) => {
    const d = p.donnees as DonneesEpingle & { envoyee?: boolean };
    setOuverte({ id: p.id, lat: p.lat, lng: p.lng, adresse: d.adresse ?? "", nouvelle: !!d.nouvelle });
    setFiche(null);
    setEcran(null);
    demandeFiche.current = p.id;
    if (d.nouvelle || !navigator.onLine) return;
    setChargementFiche(true);
    api.fiche(p.id)
      .then((f) => { if (demandeFiche.current === p.id) setFiche(f); })
      .catch(() => undefined)
      .finally(() => { if (demandeFiche.current === p.id) setChargementFiche(false); });
  }, [api]);
  const fermerPorte = useCallback(() => { setOuverte(null); setFiche(null); demandeFiche.current = null; }, []);

  // ── Poser un statut (un toucher) ──
  const poser = useCallback((statut: StatutVue, cibles: string[], note: string, revenirLe?: string | null) => {
    const { position: pos, quart: q } = r.current;
    const ajout = new Map<string, Surcouche>();
    let c = r.current.compteurs.quartId === (q?.id ?? null) ? r.current.compteurs : { ...COMPTEURS_VIDES, quartId: q?.id ?? null };
    for (const id of cibles) {
      const point = trouverPoint(id);
      const d = (point?.donnees ?? {}) as DonneesEpingle;
      const virt = nouvelles.current.get(id);
      const entree = entreeCognage(id, statut.code, {
        idClient: nouvelIdClient(),
        faitLe: new Date(),
        position: pos ? { lat: pos.lat, lng: pos.lng, precisionM: pos.precisionM } : null,
        note,
        revenirLe: revenirLe ?? null,
        quartId: q?.id ?? null,
        nouvellePorte: virt ? { adresse: String(virt.donnees.adresse ?? ""), lat: virt.lat, lng: virt.lng } : null,
      });
      if (virt) virt.envoyee = true;
      void file.ajouter(entree).then(() => file.vider()).then((x) => { if (x?.acceptes.length) setRafraichir((n) => n + 1); });
      const cle = clePorte(id, d);
      ajout.set(cle, nouvelleSurcouche(statut, d, Date.now()));
      if (q) c = compter(c, cle, statut.type);
    }
    setSurcouches((m) => { const n = new Map(m); ajout.forEach((v, k) => n.set(k, v)); return n; });
    if (q) setCompteurs(c);
    envoyerPosition();
    setPouls((n) => n + 1);
  }, [file, trouverPoint, envoyerPosition]);

  const choisirStatut = useCallback((ch: ChoixStatut) => {
    if (!ouverte) return;
    if (ouverte.nouvelle && nouvelles.current.get(ouverte.id)?.envoyee) {
      dire("Cette porte part vers le CRM : rouvrez-la dans un instant.", "info");
      return;
    }
    if (ch.statut.type === "LEAD" || ch.statut.type === "RDV") {
      setLead({ porte: ouverte, rdv: ch.statut.type === "RDV", note: ch.note, porteId: ouverte.id.startsWith("ref:") || ouverte.nouvelle ? null : ouverte.id });
      return;
    }
    poser(ch.statut, ch.cibles, ch.note, ch.revenirLe);
    const porteId = ouverte.id.startsWith("ref:") || ouverte.nouvelle ? null : ouverte.id;
    fermerPorte();
    if (ch.statut.type === "ACCROCHE") setQr({ porteId });
    dire(`${ch.statut.libelle}${ch.cibles.length > 1 ? ` (${ch.cibles.length} logements)` : ""} ✓`, "ok");
  }, [ouverte, poser, fermerPorte, dire]);

  /** Porte réelle pour la fiche lead : une porte jamais cognée est créée par un 1er cognage « Intéressé ». */
  const obtenirPorteId = useCallback(async (): Promise<string> => {
    const l = lead;
    if (!l) throw new Error("Aucune porte.");
    if (l.porteId) return l.porteId;
    poser(parType("LEAD"), [l.porte.id], l.note);
    await file.vider();
    const attendre = (ms: number) => new Promise((res) => setTimeout(res, ms));
    for (let essai = 0; essai < 3; essai++) {
      if (l.porte.nouvelle) {
        const z = { minLat: l.porte.lat - 0.0003, maxLat: l.porte.lat + 0.0003, minLng: l.porte.lng - 0.0004, maxLng: l.porte.lng + 0.0004 };
        const pts = (await api.points(z, 22, {}, new AbortController().signal)).filter((p): p is PointCarte => !estGroupe(p) && !p.id.startsWith("ref:"));
        const trouve = pts.find((p) => (p.donnees as DonneesEpingle).adresse?.trim() === l.porte.adresse.trim()) ?? pts[0];
        if (trouve) { setLead({ ...l, porteId: trouve.id }); return trouve.id; }
      } else {
        const f = await api.fiche(l.porte.id);
        if (f?.porte.id) { setLead({ ...l, porteId: f.porte.id }); return f.porte.id; }
      }
      await attendre(700);
    }
    throw new Error("La porte n'est pas encore créée au CRM : réessayez dans un instant.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead, api, file, poser]);

  const finLead = useCallback((x: { leadId: string | null; rdv: boolean; garderStatutSeulement?: boolean }) => {
    const l = lead;
    if (!l) return;
    const dejaPose = surcouches.get(clePorte(l.porte.id, (trouverPoint(l.porte.id)?.donnees ?? {}) as DonneesEpingle))?.statutCode;
    const voulu = x.rdv ? parType("RDV") : parType("LEAD");
    if (dejaPose !== voulu.code) poser(voulu, [l.porte.id], l.note);
    setLead(null);
    fermerPorte();
    dire(x.rdv ? "RDV pris ✓" : x.leadId ? "Lead créé ✓" : "Intéressé ✓ (à compléter au bureau)", "ok");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead, surcouches, poser, fermerPorte, dire, trouverPoint]);

  // ── Voir au rôle (T2.11) : copie l'adresse et ouvre la fiche OFFICIELLE dans un nouvel onglet ──
  const voirRole = useCallback(async (id: string, adresse: string) => {
    try { void navigator.clipboard?.writeText(adresse); } catch { /* pas de presse-papiers */ }
    const onglet = window.open("about:blank", "_blank");
    const res = await api.voirRole(id);
    if ("url" in res) {
      if (onglet) onglet.location.href = res.url;
      else window.open(res.url, "_blank", "noopener");
      dire(res.direct ? "Adresse copiée." : "Adresse copiée : collez-la dans la recherche du site.", "info");
    } else {
      onglet?.close();
      dire(res.error, "erreur");
    }
  }, [api, dire]);

  const envoyerPhoto = useCallback(async (leadId: string, f: File) => {
    dire("Envoi de la photo…");
    const res = await api.envoyerPhoto(leadId, f, f.name || "terrain.jpg");
    dire(res.ok ? "Photo jointe au lead ✓" : res.error, res.ok ? "ok" : "erreur");
  }, [api, dire]);

  // ── Quart ──
  const commencer = async () => {
    if (occupeQuart) return;
    setOccupeQuart(true);
    setSuivreGps(true);
    try {
      const t = jl?.journee.territoires ?? [];
      const res = await api.commencerQuart({ territoireId: t.length === 1 ? t[0].id : null, lat: position?.lat ?? null, lng: position?.lng ?? null });
      if (!res.ok) throw new Error(res.error);
      setQuart({ id: res.id, debut: res.debut });
      if (compteurs.quartId !== res.id) setCompteurs({ ...COMPTEURS_VIDES, quartId: res.id });
      dire(res.deja ? "Quart déjà commencé." : "Quart commencé : bonne tournée !", "ok");
    } catch (e) {
      dire(e instanceof HorsLigne ? "Commencer le quart demande le réseau." : (e as Error).message, "erreur");
    } finally {
      setOccupeQuart(false);
    }
  };
  const terminer = async () => {
    if (!confirmerFin) { setConfirmerFin(true); setTimeout(() => setConfirmerFin(false), 4000); return; }
    setConfirmerFin(false);
    setOccupeQuart(true);
    try {
      envoyerPosition();
      await file.vider();
      const res = await api.terminerQuart({ lat: position?.lat ?? null, lng: position?.lng ?? null });
      if (!res.ok) throw new Error(res.error);
      setQuart(null);
      setSuivreGps(false);
      setCompteurs(COMPTEURS_VIDES);
      setResume(res.resume);
    } catch (e) {
      dire(e instanceof HorsLigne ? "Terminer le quart demande le réseau : réessayez dès qu'il revient." : (e as Error).message, "erreur");
    } finally {
      setOccupeQuart(false);
    }
  };

  const recentrer = () => {
    setSuivreGps(true);
    if (position && carte.current) carte.current.easeTo({ center: [position.lng, position.lat], zoom: Math.max(carte.current.getZoom(), 17) });
    else if (!position) dire(erreurGps ?? "Recherche de votre position…");
  };

  const allerProchaine = () => {
    if (!prochaine) return;
    carte.current?.easeTo({ center: [prochaine.porte.lng, prochaine.porte.lat], zoom: Math.max(carte.current.getZoom(), 17.5) });
    ouvrirPorte(prochaine.porte);
  };

  const ajouterPorte = () => {
    if (!appuiLong || !adresseNouvelle.trim()) return;
    const id = `nouvelle:${nouvelIdClient()}`;
    const p: PointCarte = { id, lat: appuiLong.lat, lng: appuiLong.lng, donnees: { adresse: adresseNouvelle.trim(), nouvelle: true } };
    nouvelles.current.set(id, p);
    setAppuiLong(null);
    setAdresseNouvelle("");
    setRafraichir((n) => n + 1);
    ouvrirPorte(p);
  };
  const deplacerPorte = async () => {
    if (!appuiLong || !ouverte) return;
    const id = ouverte.id;
    const pos = appuiLong;
    setAppuiLong(null);
    if (id.startsWith("ref:") || ouverte.nouvelle) { dire("Cognez d'abord cette porte : son épingle pourra ensuite être déplacée.", "info"); return; }
    const res = await api.deplacerPorte(id, pos.lat, pos.lng);
    dire(res.ok ? "Épingle déplacée ✓" : res.error, res.ok ? "ok" : "erreur");
    if (res.ok) setRafraichir((n) => n + 1);
  };

  const deconnecter = async () => {
    await file.vider();
    const e = await file.etat();
    if (e.enAttente > 0 && !(await confirmer(`${e.enAttente} cognage${e.enAttente > 1 ? "s" : ""} pas encore envoyé${e.enAttente > 1 ? "s" : ""} seront perdus. Se déconnecter quand même ?`))) return;
    await effacerDonneesLocales();
    navigator.serviceWorker?.controller?.postMessage({ type: "pap-terrain:effacer" });
    await onDeconnexion();
  };

  const refusVue = etatFile.refuses.map((x) => {
    const id = x.entree.porteId ?? (x.entree.adresseRefId ? `ref:${x.entree.adresseRefId}` : "");
    const p = id ? trouverPoint(id) : null;
    return { idClient: x.idClient, raison: x.raison, adresse: String(p?.donnees.adresse ?? x.entree.nouvellePorte?.adresse ?? "Porte"), statut: statuts.find((s) => s.code === x.entree.statutCode)?.libelle ?? x.entree.statutCode };
  });

  const menu: [string, () => void][] = [
    ["Télécharger ma journée", () => { setEcran(null); void telecharger(); }],
    ["Mes résultats", () => setEcran("resultats")],
    ["Aide-mémoire", () => setEcran("aide")],
    ["Cibler les portes", () => setEcran("ciblage")],
    [prefs.soleil ? "Mode normal" : "Mode plein soleil", () => { setPrefs((p) => ({ ...p, soleil: !p.soleil })); setEcran(null); }],
    ...(installee === false ? [["Installer l'appli sur l'écran d'accueil", () => { setInstallerMontre(true); setEcran("installer"); }] as [string, () => void]] : []),
    ["Se déconnecter", () => { setEcran(null); void deconnecter(); }],
  ];

  const sheetOuverte = !!ouverte && !lead;
  const lateral = large && sheetOuverte;
  const territoiresDuJour = jl?.journee.territoires.length ?? 0;
  const ciblageActif = Object.keys(prefs.filtre).length > 0 || prefs.couleurPar !== "statut";
  const alertes = jl?.journee.alertes ?? [];

  return (
    <div className="pap-terrain fixed inset-0 z-[60] overflow-hidden" data-soleil={prefs.soleil ? "1" : "0"} data-testid="appli-terrain" style={{ background: "#e2dfda" }}>
      <style>{STYLE}</style>
      <div className="absolute inset-0" style={lateral ? { right: "min(440px, 46vw)" } : undefined}>
        <CartePapDynamique
          zoom={15}
          sourcePoints={sourcePoints}
          couleur={couleur}
          pictogramme={pictogramme}
          onPoint={ouvrirPorte}
          onAppuiLong={(lat, lng) => { setAdresseNouvelle(""); setAppuiLong({ lat, lng }); }}
          polygones={polygones}
          maPosition={position ? { lat: position.lat, lng: position.lng, precisionM: position.precisionM } : null}
          modePleinSoleil={prefs.soleil}
          selection={ouverte?.id ?? null}
          rafraichir={rafraichir}
          onPrete={(c) => { carte.current = c; setVersionPoints((v) => v + 1); }}
          onErreur={() => undefined}
          urlTuiles={urlTuiles}
          urlPolices={urlPolices}
        />
      </div>

      {/* Barre du haut */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start gap-2 px-3" style={{ paddingTop: "max(10px, env(safe-area-inset-top))", right: lateral ? "min(440px, 46vw)" : 0 }}>
        <button type="button" onClick={() => etatFile.refuses.length && setEcran("refus")} className="pap-flottant pointer-events-auto flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-medium" data-testid="indicateur-file">
          <span className={`h-2.5 w-2.5 rounded-full ${!enLigne ? "bg-destructive" : etatFile.dernierEchec && etatFile.enAttente ? "bg-warning" : "bg-success"}`} aria-hidden />
          {!enLigne ? `Hors ligne${etatFile.enAttente ? ` · ${etatFile.enAttente} en attente` : ""}` : etatFile.enAttente ? `${etatFile.dernierEchec ? "Réseau faible · " : ""}${etatFile.enAttente} en attente` : "À jour"}
          {etatFile.refuses.length > 0 && <span className="rounded-full bg-destructive px-2 py-0.5 text-xs text-white">{etatFile.refuses.length} refusé{etatFile.refuses.length > 1 ? "s" : ""}</span>}
        </button>
        <div className="flex-1" />
        <button type="button" onClick={() => setPrefs((p) => ({ ...p, soleil: !p.soleil }))} className="pap-flottant pointer-events-auto h-11 w-11 rounded-full text-lg" aria-pressed={prefs.soleil} aria-label="Mode plein soleil" title="Mode plein soleil">☀</button>
        <button type="button" onClick={() => setEcran("ciblage")} className={`pap-flottant pointer-events-auto h-11 w-11 rounded-full text-base ${ciblageActif ? "ring-2 ring-info" : ""}`} aria-label="Cibler les portes" title="Cibler">⚲</button>
        <button type="button" onClick={recentrer} className="pap-flottant pointer-events-auto h-11 w-11 rounded-full text-lg" aria-label="Me centrer" title="Me centrer">◎</button>
      </div>
      {(alertes.length > 0 || erreurGps || telechargement) && (
        <div className="pointer-events-none absolute inset-x-3 z-20 space-y-1" style={{ top: "calc(max(10px, env(safe-area-inset-top)) + 52px)", right: lateral ? "calc(min(440px, 46vw) + 12px)" : 12 }}>
          {telechargement && <p className="pap-flottant rounded-xl px-3 py-2 text-sm" data-testid="telechargement">{telechargement}</p>}
          {erreurGps && (quart || suivreGps) && <p className="rounded-xl px-3 py-2 text-sm pap-alerte">{erreurGps}</p>}
          {alertes.slice(0, 2).map((a, i) => (
            <p key={i} className="rounded-xl px-3 py-2 text-sm pap-avis">{a.type === "FIN_PLAGE" ? `Fin de la plage permise à ${a.ville} dans ${a.minutesRestantes} min.` : `Votre permis de ${a.ville} finit dans ${a.joursRestants} j.`}</p>
          ))}
        </div>
      )}

      {/* Bandeau du bas */}
      {!(sheetOuverte && !large) && (
        <div className="absolute bottom-0 left-0 z-20 space-y-2 px-3" style={{ right: lateral ? "min(440px, 46vw)" : 0, paddingBottom: "max(12px, env(safe-area-inset-bottom))" }} data-testid="bandeau">
          {message && (
            <div className={`pap-flottant flex min-h-11 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium ${message.ton === "erreur" ? "pap-alerte" : ""}`} role="status" data-testid="message">
              <span className="flex-1">{message.texte}</span>
              {message.action && <button type="button" className="min-h-11 px-2 font-semibold underline" onClick={message.action.f}>{message.action.libelle}</button>}
            </div>
          )}
          <button type="button" onClick={allerProchaine} disabled={!prochaine} key={pouls} className={`pap-flottant flex min-h-[64px] w-full items-center gap-3 rounded-2xl px-3 text-left ${pouls ? "pap-pouls" : ""}`} data-testid="prochaine-porte">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center text-info">
              {prochaine ? <Fleche rotation={rotationFleche(prochaine.cap, position?.direction ?? null)} /> : <span className="text-2xl">•</span>}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold uppercase tracking-wide pap-doux">{prochaine ? `Prochaine porte · ${texteDistance(prochaine.distanceM)} vers ${pointCardinal(prochaine.cap)}` : position ? "Aucune porte libre à proximité" : "Prochaine porte : position requise"}</span>
              <span className="block truncate text-base font-semibold">{prochaine ? String(prochaine.porte.donnees.adresse ?? "") : position ? "Déplacez la carte ou téléchargez la journée" : "Touchez ◎ ou commencez le quart"}</span>
            </span>
          </button>
          <div className="pap-flottant rounded-2xl p-2">
            <div className="flex items-center justify-between px-1 pb-2 text-sm" data-testid="compteur">
              {quart ? (
                <>
                  <span className="font-semibold tabular-nums">{compteurs.portes} porte{compteurs.portes > 1 ? "s" : ""} · {compteurs.contacts} contact{compteurs.contacts > 1 ? "s" : ""} · {compteurs.rdv} RDV</span>
                  <span className="pap-doux tabular-nums">{Math.floor(minutesDepuis(quart.debut, maintenant) / 60)} h {String(minutesDepuis(quart.debut, maintenant) % 60).padStart(2, "0")}{ecranAllume ? " · écran allumé" : ""}</span>
                </>
              ) : (
                <span className="pap-doux">{territoiresDuJour ? `${territoiresDuJour} territoire${territoiresDuJour > 1 ? "s" : ""} aujourd'hui` : jl ? "Aucun territoire assigné" : "Journée pas encore téléchargée"}{jl ? ` · ${jl.journee.portes.length} portes gardées` : ""}</span>
              )}
            </div>
            <div className="grid grid-cols-[1fr_auto_auto] gap-2">
              {quart ? (
                <button type="button" onClick={terminer} disabled={occupeQuart} className={`min-h-14 rounded-xl px-3 text-base font-semibold ${confirmerFin ? "bg-destructive text-white" : "pap-puce"}`} data-testid="bouton-quart">{confirmerFin ? "Confirmer la fin" : "Terminer mon quart"}</button>
              ) : (
                <button type="button" onClick={commencer} disabled={occupeQuart} className="pap-bouton-principal min-h-14 px-3 text-base" data-testid="bouton-quart">Commencer mon quart</button>
              )}
              <button type="button" onClick={() => setEcran("aide")} className="pap-puce min-h-14 min-w-14 px-3 text-sm font-semibold" aria-label="Aide-mémoire">Script</button>
              <button type="button" onClick={() => setEcran("menu")} className="pap-puce min-h-14 min-w-14 px-3 text-xl" aria-label="Plus">☰</button>
            </div>
          </div>
        </div>
      )}
      {sheetOuverte && large && message && (
        <div className="pap-flottant absolute left-3 top-20 z-30 rounded-xl px-3 py-2 text-sm" role="status">{message.texte}</div>
      )}

      {sheetOuverte && ouverte && (
        <FeuillePorte
          porte={ouverte}
          fiche={fiche}
          chargement={chargementFiche}
          horsLigne={!enLigne}
          statuts={statuts}
          lateral={large}
          onStatut={choisirStatut}
          onFermer={fermerPorte}
          onVoirRole={voirRole}
          onPhoto={envoyerPhoto}
          urlPhoto={api.urlPhoto}
        />
      )}

      {appuiLong && (
        <div className="absolute inset-0 z-40 flex items-end bg-black/30" onClick={() => setAppuiLong(null)}>
          <div className="pap-panneau w-full space-y-3 rounded-t-2xl p-4" onClick={(e) => e.stopPropagation()} style={{ paddingBottom: "max(16px, env(safe-area-inset-bottom))" }} data-testid="appui-long">
            <h2 className="text-lg font-semibold">Ici sur la carte</h2>
            <label className="block space-y-1 text-sm">
              Adresse de la porte manquante
              <input value={adresseNouvelle} onChange={(e) => setAdresseNouvelle(e.target.value.slice(0, 200))} placeholder="ex. 1234 rue des Érables" className="pap-champ w-full" autoComplete="off" />
            </label>
            <button type="button" disabled={!adresseNouvelle.trim()} onClick={ajouterPorte} className="pap-bouton-principal min-h-14 w-full text-base">Ajouter cette porte</button>
            {ouverte && !ouverte.nouvelle && <button type="button" onClick={deplacerPorte} className="pap-puce min-h-12 w-full text-sm font-medium">Déplacer l'épingle de « {ouverte.adresse} » ici</button>}
            <button type="button" onClick={() => setAppuiLong(null)} className="min-h-11 w-full text-sm pap-doux">Annuler</button>
          </div>
        </div>
      )}

      {ecran === "menu" && (
        <div className="absolute inset-0 z-40 flex items-end bg-black/30" onClick={() => setEcran(null)}>
          <div className="pap-panneau w-full space-y-2 rounded-t-2xl p-4" onClick={(e) => e.stopPropagation()} style={{ paddingBottom: "max(16px, env(safe-area-inset-bottom))" }} data-testid="menu">
            <p className="text-sm pap-doux">{vendeur.nom ?? "Vendeur"}{jl ? ` · journée du ${new Date(jl.telechargeeLe).toLocaleString("fr-CA", { dateStyle: "short", timeStyle: "short" })}` : ""}</p>
            {menu.map(([l, f]) => (
              <button key={l} type="button" onClick={f} className="pap-puce min-h-12 w-full px-4 text-left text-base font-medium">{l}</button>
            ))}
          </div>
        </div>
      )}

      {ecran === "aide" && <AideMemoire texte={jl?.journee.reglages.aideMemoire ?? ""} onFermer={() => setEcran(null)} />}
      {ecran === "ciblage" && (
        <PanneauCiblage filtre={prefs.filtre} couleurPar={prefs.couleurPar} onFermer={() => setEcran(null)} onAppliquer={(f, c) => { setPrefs((p) => ({ ...p, filtre: f, couleurPar: c })); setEcran(null); setRafraichir((n) => n + 1); }} />
      )}
      {ecran === "resultats" && <MesResultats onFermer={() => setEcran(null)} />}
      {ecran === "refus" && <ListeRefus refus={refusVue} onFermer={() => setEcran(null)} onEcarter={(id) => void file.ecarter(id)} onReessayer={(id) => void file.reessayer(id).then(() => file.vider())} />}
      {(ecran === "installer" || (installee === false && installerMontre && pret && !ecran)) && <InstallerAppli ios={ios} onPlusTard={() => { setInstallerMontre(false); setEcran(null); }} />}

      {lead && (
        <FicheLeadRapide
          api={api}
          obtenirPorteId={obtenirPorteId}
          adresse={lead.porte.adresse}
          rdvDemande={lead.rdv}
          categories={jl?.journee.categories?.length ? jl.journee.categories : [{ code: "TERRASSEMENT", libelle: "Terrassement", couleur: "#16a34a", icone: "shovel" }]}
          avis={avisLoi25(jl?.journee.reglages.aideMemoire)}
          enLigne={enLigne}
          onFini={finLead}
          onAnnuler={() => setLead(null)}
        />
      )}
      {qr && <QrAccroche slug={vendeur.slug} porteId={qr.porteId} onFermer={() => setQr(null)} />}
      {resume && <ResumeQuartVue resume={resume} onFermer={() => setResume(null)} />}
    </div>
  );
}

