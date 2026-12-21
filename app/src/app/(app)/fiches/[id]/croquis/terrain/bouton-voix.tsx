"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Mic, MicOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { estCommandeVoix, libelleCommande, type CommandeVoix } from "@/lib/fiches/voix/commandes";
import type { UniteDictee } from "@/lib/fiches/voix/nombres";

/**
 * Gros bouton « Appuyer pour parler » du relevé (plan § 5). On GARDE le doigt dessus pendant qu'on parle,
 * on relâche : l'extrait part à /api/fiches/voix (Whisper du poste local), la commande revient par `surCommande`.
 * Format : webm/opus (Chrome, Android) ou mp4/aac (Safari iPhone / iPad), choisi selon ce que l'appareil sait faire.
 * Le micro est rendu dès la fin de l'extrait (le témoin du micro s'éteint).
 */
const DUREE_MAX_MS = 14_000;
const DUREE_MIN_MS = 350;
const FORMATS = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus", "audio/aac"];

type Etat =
  | { t: "repos" }
  | { t: "ecoute"; depuis: number }
  | { t: "envoi" }
  | { t: "compris"; libelle: string; texte: string }
  | { t: "erreur"; message: string; indisponible?: boolean };

function formatAppareil(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
}

export function BoutonVoix({ surCommande, uniteNue = "po", desactive = false, vibrer = true, className }: {
  /** Commande comprise (y compris `inconnu`, pour l'afficher) et texte entendu. */
  surCommande: (commande: CommandeVoix, texte: string) => void;
  uniteNue?: UniteDictee;
  desactive?: boolean;
  vibrer?: boolean;
  className?: string;
}) {
  const [etat, setEtat] = useState<Etat>({ t: "repos" });
  const [secondes, setSecondes] = useState(0);
  const enregistreur = useRef<MediaRecorder | null>(null);
  const flux = useRef<MediaStream | null>(null);
  const morceaux = useRef<Blob[]>([]);
  const debut = useRef(0);
  const arret = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rappel = useRef(surCommande); rappel.current = surCommande;
  const relache = useRef(false);
  const pris = typeof window !== "undefined" && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

  const rendreMicro = () => {
    flux.current?.getTracks().forEach((p) => p.stop());
    flux.current = null;
  };
  useEffect(() => () => { if (arret.current) clearTimeout(arret.current); try { enregistreur.current?.stop(); } catch { /* déjà arrêté */ } rendreMicro(); }, []);

  useEffect(() => {
    if (etat.t !== "ecoute") return;
    const i = setInterval(() => setSecondes(Math.floor((Date.now() - etat.depuis) / 1000)), 250);
    return () => clearInterval(i);
  }, [etat]);

  // Résultat affiché quelques secondes, puis retour au repos.
  useEffect(() => {
    if (etat.t !== "compris" && etat.t !== "erreur") return;
    const d = setTimeout(() => setEtat({ t: "repos" }), etat.t === "erreur" ? 6000 : 3500);
    return () => clearTimeout(d);
  }, [etat]);

  const envoyer = useCallback(async (blob: Blob, dureeMs: number) => {
    if (dureeMs < DUREE_MIN_MS || blob.size < 500) { setEtat({ t: "erreur", message: "Gardez le bouton appuyé pendant que vous parlez." }); return; }
    setEtat({ t: "envoi" });
    const fd = new FormData();
    const ext = blob.type.includes("mp4") || blob.type.includes("aac") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
    fd.append("audio", blob, `commande.${ext}`);
    fd.append("dureeMs", String(Math.round(dureeMs)));
    fd.append("uniteNue", uniteNue);
    try {
      const r = await fetch("/api/fiches/voix", { method: "POST", body: fd, credentials: "same-origin" });
      const j = (await r.json().catch(() => null)) as { ok?: boolean; texte?: string; commande?: unknown; message?: string; indisponible?: boolean } | null;
      if (!j || !j.ok || !estCommandeVoix(j.commande)) {
        setEtat({ t: "erreur", message: j?.message ?? "Voix indisponible pour le moment. Utilisez les boutons.", indisponible: j?.indisponible });
        if (vibrer) try { navigator.vibrate?.([80, 60, 80]); } catch { /* pas de vibreur */ }
        return;
      }
      const texte = j.texte ?? "";
      setEtat({ t: "compris", libelle: libelleCommande(j.commande), texte });
      if (vibrer) try { navigator.vibrate?.(j.commande.type === "inconnu" ? [80, 60, 80] : 50); } catch { /* pas de vibreur */ }
      rappel.current(j.commande, texte);
    } catch {
      setEtat({ t: "erreur", message: navigator.onLine ? "Voix indisponible : le serveur ne répond pas." : "Hors ligne : la voix a besoin du réseau. Utilisez les boutons.", indisponible: true });
    }
  }, [uniteNue, vibrer]);

  const arreter = useCallback(() => {
    if (arret.current) { clearTimeout(arret.current); arret.current = null; }
    const r = enregistreur.current;
    if (r && r.state !== "inactive") { try { r.stop(); } catch { rendreMicro(); } }
  }, []);

  const commencer = useCallback(async () => {
    if (desactive || etat.t === "ecoute" || etat.t === "envoi") return;
    if (!pris) { setEtat({ t: "erreur", message: "Cet appareil ne permet pas d'enregistrer la voix ici." }); return; }
    if (!navigator.onLine) { setEtat({ t: "erreur", message: "Hors ligne : la voix a besoin du réseau. Utilisez les boutons.", indisponible: true }); return; }
    relache.current = false;
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      setEtat({ t: "erreur", message: "Micro refusé : permettez le micro pour ce site dans les réglages du navigateur." });
      return;
    }
    flux.current = s;
    const format = formatAppareil();
    let r: MediaRecorder;
    try {
      r = format ? new MediaRecorder(s, { mimeType: format, audioBitsPerSecond: 48_000 }) : new MediaRecorder(s);
    } catch {
      rendreMicro();
      setEtat({ t: "erreur", message: "Enregistrement impossible sur cet appareil." });
      return;
    }
    morceaux.current = [];
    r.ondataavailable = (e) => { if (e.data && e.data.size) morceaux.current.push(e.data); };
    r.onstop = () => {
      rendreMicro();
      const duree = Date.now() - debut.current;
      const blob = new Blob(morceaux.current, { type: (r.mimeType || format || "audio/webm").split(";")[0] });
      morceaux.current = [];
      void envoyer(blob, duree);
    };
    enregistreur.current = r;
    debut.current = Date.now();
    r.start();
    setSecondes(0);
    setEtat({ t: "ecoute", depuis: debut.current });
    if (vibrer) try { navigator.vibrate?.(30); } catch { /* pas de vibreur */ }
    arret.current = setTimeout(arreter, DUREE_MAX_MS);
    // Doigt relâché pendant la demande de permission : on arrête tout de suite.
    if (relache.current) arreter();
  }, [arreter, desactive, envoyer, etat.t, pris, vibrer]);

  const relacher = () => { relache.current = true; if (etat.t === "ecoute") arreter(); };

  const ecoute = etat.t === "ecoute";
  return (
    <div data-voix={etat.t} className={cn("space-y-1", className)}>
      <Button
        type="button"
        data-bouton-voix
        variant={ecoute ? "default" : "outline"}
        disabled={desactive || etat.t === "envoi"}
        aria-pressed={ecoute}
        className={cn("h-16 min-h-14 w-full touch-none select-none text-lg font-semibold", ecoute && "animate-pulse")}
        onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); void commencer(); }}
        onPointerUp={relacher}
        onPointerCancel={relacher}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); void commencer(); } }}
        onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") relacher(); }}
      >
        {etat.t === "envoi" ? <Loader2 className="h-6 w-6 animate-spin" /> : etat.t === "erreur" && etat.indisponible ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
        {ecoute ? `J'écoute… ${secondes} s (relâchez pour envoyer)` : etat.t === "envoi" ? "Je comprends…" : "Appuyer pour parler"}
      </Button>
      <p aria-live="polite" className={cn("min-h-5 text-center text-sm",
        etat.t === "erreur" ? "text-destructive" : etat.t === "compris" ? "font-medium text-foreground" : "text-muted-foreground")}>
        {etat.t === "compris" ? `${etat.libelle}${etat.texte ? ` (« ${etat.texte} »)` : ""}`
          : etat.t === "erreur" ? etat.message
          : ecoute ? "« mur suivant », « fenêtre », « 42 pouces et 3/8 », « note : … »"
          : ""}
      </p>
    </div>
  );
}
