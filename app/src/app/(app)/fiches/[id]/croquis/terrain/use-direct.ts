"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { appliquer, conflits as conflitsDe, etatVide, recevoirHorloge, tic, type Conflit, type Effet, type EtatDirect, type Horloge, type Operation } from "@/lib/fiches/direct/fusion";
import { diffSaisies, type Changement } from "@/lib/fiches/direct/saisie";
import type { OpNumerotee, PresencePublique } from "@/lib/fiches/direct/salle";
import type { FicheSaisie } from "@/lib/fiches/types";

/**
 * Relevé à deux EN DIRECT (plan § 11), côté écran.
 * - S'abonne au flux de la fiche (/api/fiches/direct/<id>/flux), tenu en vie à la main comme le flux du chat
 *   (reconnexion avec délai croissant, chien de garde 60 s, reconnexion au retour du réseau ou au premier plan),
 *   et rattrape les opérations manquées (`epoque` + `seq`).
 * - Publie les changements LOCAUX en opérations fines (`publierDiff(avant, apres)`, branché dans `modifier()`),
 *   par petits lots (150 ms), réessayés tant que le réseau manque.
 * - Rend à l'écran les opérations DISTANTES gagnantes (`surDistant(effets, ordreMurs)`), jamais les siennes.
 * - Présence : la cible en cours est envoyée à chaque changement et toutes les 20 s ; départ signalé à la fermeture.
 * `lectureSeule` (bureau) : rien n'est publié, présence « bureau ».
 */
export interface OptionsDirect {
  ficheId: string;
  /** Faux = rien n'est ouvert (direct désactivé). */
  actif: boolean;
  lectureSeule?: boolean;
  /** Libellé de la cible en cours (« Mur 3 ») pour la présence ; null = rien. */
  cible: string | null;
  /** Effets distants à appliquer à la saisie locale (voir appliquerEffets de lib/fiches/direct/saisie.ts). */
  surDistant?: (effets: Effet[], ordreMurs: string[] | null) => void;
  /** Opérations manquées impossibles à rattraper : relire la fiche enregistrée (voir integration/I.md). */
  surTrou?: () => void;
}

export interface Direct {
  appareil: string;
  connecte: boolean;
  presents: (PresencePublique & { moi: boolean })[];
  /** Modifications gardées mais invisibles (objet retiré par l'autre personne). */
  conflits: Conflit[];
  enAttente: number;
  publierDiff: (avant: FicheSaisie, apres: FicheSaisie) => void;
  publier: (changements: Changement[]) => void;
}

const PRESENCE_MS = 20_000;
const LOT_MS = 150;
const MAX_ATTENTE = 2000;

function identifiantAppareil(): string {
  const cle = "releve:appareil";
  try {
    const x = window.sessionStorage.getItem(cle);
    if (x && /^[\w-]{1,40}$/.test(x)) return x;
    const n = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 10);
    window.sessionStorage.setItem(cle, n);
    return n;
  } catch {
    return Math.random().toString(36).slice(2, 12);
  }
}

function idOperation(app: string): string {
  const r = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${app}-${r}`;
}

export function useDirect({ ficheId, actif, lectureSeule = false, cible, surDistant, surTrou }: OptionsDirect): Direct {
  const [appareil, setAppareil] = useState("");
  const [connecte, setConnecte] = useState(false);
  const [presents, setPresents] = useState<PresencePublique[]>([]);
  const [conflits, setConflits] = useState<Conflit[]>([]);
  const [enAttente, setEnAttente] = useState(0);
  const app = useRef("");
  const etat = useRef<EtatDirect>(etatVide());
  const horloge = useRef<Horloge | null>(null);
  const position = useRef<{ epoque: string | null; seq: number }>({ epoque: null, seq: 0 });
  const attente = useRef<Operation[]>([]);
  const envoi = useRef(false);
  const lot = useRef<ReturnType<typeof setTimeout> | null>(null);
  const delaiEnvoi = useRef(1000);
  const rappels = useRef({ surDistant, surTrou }); rappels.current = { surDistant, surTrou };
  const cibleRef = useRef(cible); cibleRef.current = cible;
  const role = lectureSeule ? "bureau" : "terrain";

  useEffect(() => { const a = identifiantAppareil(); app.current = a; setAppareil(a); }, []);

  const poster = useCallback(async (corps: Record<string, unknown>): Promise<{ ok: boolean; definitif?: boolean }> => {
    try {
      const r = await fetch(`/api/fiches/direct/${encodeURIComponent(ficheId)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ appareil: app.current, ...corps }),
      });
      if (r.ok) return { ok: true };
      // 400 / 403 / 413 : l'envoi ne passera jamais tel quel ; 429 / 5xx : on réessaiera.
      return { ok: false, definitif: r.status === 400 || r.status === 403 || r.status === 404 || r.status === 413 };
    } catch {
      return { ok: false };
    }
  }, [ficheId]);

  const vider = useCallback(async () => {
    if (lot.current) { clearTimeout(lot.current); lot.current = null; }
    if (envoi.current || !attente.current.length || !app.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    envoi.current = true;
    const paquet = attente.current.slice(0, 100);
    const r = await poster({ ops: paquet, presence: { cible: cibleRef.current, role } });
    envoi.current = false;
    if (r.ok || r.definitif) {
      // Refus définitif : jeté (la fiche enregistrée par la sauvegarde habituelle porte quand même le changement).
      const partis = new Set(paquet.map((o) => o.id));
      attente.current = attente.current.filter((o) => !partis.has(o.id));
      delaiEnvoi.current = 1000;
      setEnAttente(attente.current.length);
      if (attente.current.length) void vider();
    } else {
      lot.current = setTimeout(() => void vider(), delaiEnvoi.current);
      delaiEnvoi.current = Math.min(delaiEnvoi.current * 2, 30_000);
    }
  }, [poster, role]);

  const publier = useCallback((changements: Changement[]) => {
    if (!actif || lectureSeule || !app.current || !changements.length) return;
    for (const c of changements) {
      horloge.current = tic(horloge.current, Date.now(), app.current);
      const op = { ...c, id: idOperation(app.current), h: horloge.current } as Operation;
      etat.current = appliquer(etat.current, op).etat;
      attente.current.push(op);
    }
    // Plafond : les plus vieilles partent (la sauvegarde de la fiche les porte de toute façon).
    if (attente.current.length > MAX_ATTENTE) attente.current = attente.current.slice(-MAX_ATTENTE);
    setEnAttente(attente.current.length);
    if (!lot.current) lot.current = setTimeout(() => void vider(), LOT_MS);
  }, [actif, lectureSeule, vider]);

  const publierDiff = useCallback((avant: FicheSaisie, apres: FicheSaisie) => {
    if (!actif || lectureSeule || avant === apres) return;
    publier(diffSaisies(avant, apres));
  }, [actif, lectureSeule, publier]);

  const recevoir = useCallback((ops: OpNumerotee[]) => {
    const effets: Effet[] = [];
    for (const { seq, op } of ops) {
      if (seq > position.current.seq) position.current.seq = seq;
      if (op.h.app === app.current) continue; // la mienne : déjà appliquée
      horloge.current = recevoirHorloge(horloge.current, op.h, Date.now(), app.current || "x");
      const r = appliquer(etat.current, op);
      etat.current = r.etat;
      if (r.effet.t !== "rien") effets.push(r.effet);
    }
    if (effets.length) {
      const ordre = etat.current.registres.piece?.ordreMurs?.v;
      rappels.current.surDistant?.(effets, Array.isArray(ordre) ? (ordre as string[]) : null);
      if (effets.some((e) => e.t === "masque" || e.t === "retire")) setConflits(conflitsDe(etat.current));
    }
  }, []);

  // ── Flux : connexion tenue en vie (même recette que components/chat/flux-chat.tsx) ──
  useEffect(() => {
    if (!actif || !appareil) return;
    let es: EventSource | null = null;
    let fini = false;
    let delai = 1000;
    let dernierSigne = Date.now();
    let relance: ReturnType<typeof setTimeout> | undefined;
    const connecter = () => {
      clearTimeout(relance);
      es?.close();
      if (fini) return;
      dernierSigne = Date.now();
      const p = position.current;
      const q = p.epoque ? `?epoque=${encodeURIComponent(p.epoque)}&depuis=${p.seq}` : "";
      const x = new EventSource(`/api/fiches/direct/${encodeURIComponent(ficheId)}/flux${q}`);
      es = x;
      x.addEventListener("pret", (m) => {
        dernierSigne = Date.now();
        delai = 1000;
        setConnecte(true);
        try {
          const d = JSON.parse((m as MessageEvent).data) as { epoque: string; seq: number; presents: PresencePublique[] };
          if (!position.current.epoque) position.current = { epoque: d.epoque, seq: d.seq };
          setPresents(d.presents);
        } catch { /* message abîmé : le prochain le remplacera */ }
        void poster({ presence: { cible: cibleRef.current, role } });
        void vider();
      });
      x.addEventListener("rattrapage", (m) => {
        try { recevoir((JSON.parse((m as MessageEvent).data) as { ops: OpNumerotee[] }).ops); } catch { /* ignoré */ }
      });
      x.addEventListener("trou", (m) => {
        try {
          const d = JSON.parse((m as MessageEvent).data) as { epoque: string; seq: number };
          position.current = { epoque: d.epoque, seq: d.seq };
        } catch { /* ignoré */ }
        rappels.current.surTrou?.();
      });
      x.addEventListener("battement", () => { dernierSigne = Date.now(); });
      x.onmessage = (m) => {
        dernierSigne = Date.now();
        try {
          const e = JSON.parse(m.data) as { t: "ops"; ops: OpNumerotee[] } | { t: "presence"; presents: PresencePublique[] };
          if (e.t === "ops") recevoir(e.ops);
          else if (e.t === "presence") setPresents(e.presents);
        } catch { /* ignoré */ }
      };
      x.onerror = () => {
        setConnecte(false);
        if (x.readyState === EventSource.CLOSED && es === x) {
          relance = setTimeout(connecter, delai);
          delai = Math.min(delai * 2, 30_000);
        }
      };
    };
    const siMort = () => { if (Date.now() - dernierSigne > 60_000) connecter(); };
    const enLigne = () => { connecter(); void vider(); };
    const visible = () => { if (document.visibilityState === "visible") siMort(); };
    const quitter = () => {
      try {
        navigator.sendBeacon?.(`/api/fiches/direct/${encodeURIComponent(ficheId)}`, new Blob([JSON.stringify({ appareil: app.current, quitter: true })], { type: "application/json" }));
      } catch { /* la présence expirera seule */ }
    };
    const garde = setInterval(siMort, 15_000);
    const presence = setInterval(() => { if (document.visibilityState === "visible") void poster({ presence: { cible: cibleRef.current, role } }); }, PRESENCE_MS);
    window.addEventListener("online", enLigne);
    window.addEventListener("pagehide", quitter);
    document.addEventListener("visibilitychange", visible);
    connecter();
    return () => {
      fini = true;
      clearTimeout(relance);
      clearInterval(garde);
      clearInterval(presence);
      window.removeEventListener("online", enLigne);
      window.removeEventListener("pagehide", quitter);
      document.removeEventListener("visibilitychange", visible);
      es?.close();
      quitter();
      setConnecte(false);
    };
  }, [actif, appareil, ficheId, poster, recevoir, role, vider]);

  // Cible changée : les autres le voient tout de suite.
  useEffect(() => {
    if (!actif || !appareil) return;
    const t = setTimeout(() => void poster({ presence: { cible, role } }), 250);
    return () => clearTimeout(t);
  }, [actif, appareil, cible, poster, role]);

  return {
    appareil,
    connecte,
    presents: presents.map((p) => ({ ...p, moi: p.appareil === appareil })),
    conflits,
    enAttente,
    publierDiff,
    publier,
  };
}
