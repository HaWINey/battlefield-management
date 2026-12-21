"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LogIn, LogOut, Coffee, Play, MapPin, Camera, Loader2, AlertTriangle, CloudOff, RefreshCw } from "lucide-react";
import { elapsedLabel } from "@/lib/timeclock";
import { avecDelai, envoyerPhotoPointage, heureQuebec, messageEchec } from "@/components/timeclock/pointage-client";
import { useFileTerrain } from "@/components/hors-ligne/use-file-terrain";
import { envoyerGestePointage, etatAffiche, GENRE_POINTAGE, type ChargePointage, type GesteLocal } from "@/lib/timeclock/gestes";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { confirmer } from "@/components/ui/confirmation";

export interface PunchProject {
  id: string;
  name: string;
  tasks: { id: string; nom: string }[];
}
export interface ActivePunch {
  id: string;
  clockIn: string;
  projectName: string | null;
  onBreak: boolean;
  /** L5-04 : idClient de l'entrée (si elle vient de la file du téléphone). */
  idClient?: string | null;
}

const selectCls =
  "flex h-11 w-full rounded-md border border-input bg-background px-3 text-base";

function getPosition(): Promise<{ lat: number | null; lng: number | null }> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve({ lat: null, lng: null });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve({ lat: null, lng: null }),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  });
}

/** L5-04 : la photo ne retarde jamais le pointage plus que ça (sinon il part sans elle, avec un avertissement). */
const DELAI_PHOTO_MS = 8_000;

/** Valeur du menu pour pointer volontairement sans chantier (le vide veut dire « pas encore choisi »). */
const SANS_CHANTIER = "__aucun__";

export function PunchWidget({
  active,
  projects,
  chantierInitial = "",
}: {
  active: ActivePunch | null;
  projects: PunchProject[];
  /** L2B-34 : chantier du programme du jour, sinon dernier pointé, sinon vide (à choisir). */
  chantierInitial?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  /** Verrou synchrone : deux touchers rapprochés (gants) ne lancent jamais deux pointages. */
  const enCours = useRef(false);
  const [projectId, setProjectId] = useState(chantierInitial || (projects.length === 0 ? SANS_CHANTIER : ""));
  const [taskId, setTaskId] = useState("");
  const [now, setNow] = useState(Date.now());
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingPhoto = useRef<File | null>(null);
  /** Nom de la photo déjà envoyée pour ce pointage : un réessai ne la renvoie pas. */
  const photoEnvoyee = useRef<string | null>(null);
  const [photoTaken, setPhotoTaken] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  /**
   * L5-04 : gestes gardés dans le téléphone (file hors ligne) pas encore confirmés par le serveur. L'écran montre
   * tout de suite l'état qui en découle ; quand la file n'a plus de pointage, on relit l'état du serveur.
   */
  const [locaux, setLocaux] = useState<GesteLocal[]>([]);
  const file = useFileTerrain();
  const pointagesEnFile = file.parGenre[GENRE_POINTAGE] ?? 0;
  const refuses = file.abandonnes.filter((a) => a.genre === GENRE_POINTAGE);
  const affiche = etatAffiche(active, locaux);
  const actif = affiche.actif;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (locaux.length === 0 || file.envoiEnCours || pointagesEnFile > 0) return;
    // Tout est parti (ou refusé : voir la liste des refus) : l'état du serveur fait foi.
    setLocaux([]);
    router.refresh();
  }, [locaux.length, file.envoiEnCours, pointagesEnFile, router]);

  const tasks = projects.find((p) => p.id === projectId)?.tasks ?? [];
  const chantierChoisi = projectId !== "";

  function oublierPhoto() {
    pendingPhoto.current = null;
    photoEnvoyee.current = null;
    setPhotoTaken(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  /**
   * Envoie la photo prise (une seule fois). L5-04 : elle ne bloque JAMAIS le pointage. Sans réseau (ou trop lente,
   * ou refusée) → le pointage est gardé sans elle, avec un avertissement. (Photo mise en file : L5-03.)
   */
  async function photoPourPointage(): Promise<string | null> {
    if (!pendingPhoto.current) return null;
    if (photoEnvoyee.current) return photoEnvoyee.current;
    if (!navigator.onLine) {
      toast.warning("Pas de réseau : la photo n'est pas partie, le pointage est gardé sans elle.");
      return null;
    }
    try {
      const r = await avecDelai(envoyerPhotoPointage(pendingPhoto.current), DELAI_PHOTO_MS);
      if (r.ok) {
        photoEnvoyee.current = r.nom;
        return r.nom;
      }
      toast.warning(`${r.erreur} Pointage gardé sans photo.`);
    } catch {
      toast.warning("Réseau trop lent : la photo n'est pas partie, le pointage est gardé sans elle.");
    }
    return null;
  }

  /**
   * L5-04 : garde le geste dans le téléphone (file du terrain) PUIS l'envoie. Répond tout de suite, avec ou sans
   * réseau ; l'heure retenue est celle du toucher. Stockage du téléphone refusé : un envoi direct, une fois.
   */
  async function garder(charge: ChargePointage, projectName: string | null): Promise<boolean> {
    const { resultat, idClient } = await file.mettreEnFile({ genre: GENRE_POINTAGE, charge });
    if (resultat === "pleine") {
      const r = await avecDelai(envoyerGestePointage({ cle: idClient, genre: GENRE_POINTAGE, charge, jeton: 0, ajouteLe: Date.now(), essais: 0, prochainEssai: 0 }));
      if (r !== "ok") {
        const pourquoi = r === "hors_ligne" ? "pas de réseau" : r === "attendre" ? "le serveur attend un pointage précédent" : r.erreur;
        setErreur(`Pointage NON enregistré (le téléphone ne peut pas le garder, ${pourquoi}). Réessaie.`);
        return false;
      }
      router.refresh();
    } else {
      setLocaux((l) => [...l, { idClient, type: charge.type, faitLe: charge.faitLe, projectName }]);
    }
    navigator.vibrate?.(10);
    return true;
  }

  async function pointer(sens: "entree" | "sortie") {
    if (enCours.current) return;
    enCours.current = true;
    setBusy(true);
    setErreur(null);
    // Heure du TOUCHER (retenue par le serveur, corrigée de l'horloge du téléphone).
    const faitLe = new Date();
    const demandeA = heureQuebec(faitLe);
    try {
      const [pos, photo] = await Promise.all([getPosition(), photoPourPointage()]);
      const projet = projectId && projectId !== SANS_CHANTIER ? projectId : null;
      const charge: ChargePointage =
        sens === "entree"
          ? { type: "ENTREE", faitLe: faitLe.toISOString(), projectId: projet, taskId: projet ? taskId || null : null, ...pos, photo }
          : { type: "SORTIE", faitLe: faitLe.toISOString(), ...pos, photo, entreeIdClient: actif?.entreeIdClient ?? null };
      const nomProjet = projet ? projects.find((p) => p.id === projet)?.name ?? null : null;
      if (await garder(charge, nomProjet)) {
        oublierPhoto();
        const suite = navigator.onLine ? "" : " Il partira au retour du réseau.";
        toast.success(`${sens === "entree" ? "Entrée" : "Sortie"} enregistrée à ${demandeA}.${suite}`);
      }
    } catch (e) {
      setErreur(`${messageEchec(e, navigator.onLine)} (demandé à ${demandeA})`);
    } finally {
      enCours.current = false;
      setBusy(false);
    }
  }

  async function toggleBreak() {
    if (enCours.current) return;
    enCours.current = true;
    setBusy(true);
    setErreur(null);
    try {
      const faitLe = new Date();
      const charge: ChargePointage = actif?.onBreak
        ? { type: "REPRISE", faitLe: faitLe.toISOString(), entreeIdClient: actif.entreeIdClient, pauseIdClient: actif.pauseIdClient }
        : { type: "PAUSE", faitLe: faitLe.toISOString(), entreeIdClient: actif?.entreeIdClient ?? null };
      if (await garder(charge, actif?.projectName ?? null)) toast.success(`${charge.type === "PAUSE" ? "Pause" : "Reprise"} à ${heureQuebec(faitLe)}.`);
    } catch (e) {
      toast.error(messageEchec(e, navigator.onLine));
    } finally {
      enCours.current = false;
      setBusy(false);
    }
  }

  const attente = (pointagesEnFile > 0 || refuses.length > 0) && (
    <div className="space-y-2 text-left" role="status" aria-live="polite">
      {pointagesEnFile > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-warning-bord bg-warning-doux p-2 text-sm">
          {file.enLigne ? <Loader2 className={`h-4 w-4 shrink-0 ${file.envoiEnCours ? "animate-spin" : ""}`} /> : <CloudOff className="h-4 w-4 shrink-0" />}
          <span className="flex-1">
            {pointagesEnFile} pointage{pointagesEnFile > 1 ? "s" : ""} en attente d&apos;envoi{file.enLigne ? "" : " (pas de réseau)"} : rien n&apos;est perdu.
          </span>
          {file.enLigne && !file.envoiEnCours && (
            <Button size="sm" variant="outline" onClick={() => void file.viderMaintenant()}>
              <RefreshCw className="h-4 w-4" /> Envoyer
            </Button>
          )}
        </div>
      )}
      {refuses.map((a) => (
        <div key={a.cle} className="space-y-2 rounded-md border border-destructive bg-destructive/10 p-2 text-sm text-destructive">
          <p className="flex items-start gap-2 font-semibold">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Pointage refusé : {a.derniereErreur ?? "erreur"}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void file.reessayer(a.cle)}>Réessayer</Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void confirmer("Écarter ce pointage ? Il sera effacé du téléphone ; le bureau pourra corriger tes heures.").then((ok) => { if (ok) void file.ecarter(a.cle); });
              }}
            >
              Écarter
            </Button>
          </div>
        </div>
      ))}
    </div>
  );

  const boiteErreur = erreur && (
    <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive bg-destructive/10 p-3 text-base font-semibold text-destructive">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" /> {erreur}
    </p>
  );

  return (
    <Card className="mx-auto max-w-md">
      <CardContent className="space-y-4 pt-6">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="user"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              pendingPhoto.current = f;
              photoEnvoyee.current = null;
              setPhotoTaken(true);
            }
          }}
        />

        {actif ? (
          <div className="space-y-4 text-center">
            <div>
              <p className="text-sm text-muted-foreground">En poste depuis {heureQuebec(new Date(actif.clockIn))}</p>
              <p className="text-4xl font-bold tabular-nums">
                {elapsedLabel(actif.clockIn, new Date(now))}
              </p>
              {actif.projectName && (
                <p className="mt-1 text-sm text-muted-foreground">{actif.projectName}</p>
              )}
              {actif.onBreak && (
                <p className="mt-1 text-sm font-medium text-warning">En pause</p>
              )}
              {actif.enAttente && (
                <p className="mt-1 text-sm font-medium text-warning">Gardé dans le téléphone · en attente d&apos;envoi</p>
              )}
            </div>
            <Button
              variant="outline"
              size="lg"
              className="h-20 w-full gap-2 text-2xl font-bold sm:h-11 sm:text-sm sm:font-medium"
              onClick={toggleBreak}
              disabled={busy}
            >
              {actif.onBreak ? <Play className="h-10 w-10 sm:h-5 sm:w-5" /> : <Coffee className="h-10 w-10 sm:h-5 sm:w-5" />}
              {actif.onBreak ? "Reprendre" : "Pause"}
            </Button>
            <Button
              variant="destructive"
              size="lg"
              className="h-20 w-full text-xl"
              onClick={() => pointer("sortie")}
              disabled={busy}
            >
              {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <LogOut className="h-6 w-6" />}
              {erreur ? "Réessayer la sortie" : "Poinçonner la sortie"}
            </Button>
            <Button variant="ghost" className="h-12 w-full gap-2 text-base" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Camera className="h-5 w-5" />
              {photoTaken ? "Photo prête ✓" : "Ajouter une photo (optionnel)"}
            </Button>
            {boiteErreur}
            {attente}
          </div>
        ) : (
          <div className="space-y-4">
            {affiche.sortieEnAttente && (
              <p className="rounded-md border border-warning-bord bg-warning-doux p-2 text-center text-sm font-medium">
                Sortie de {heureQuebec(new Date(affiche.sortieEnAttente))} gardée dans le téléphone · en attente d&apos;envoi
              </p>
            )}
            <div className="space-y-2">
              <Label>Chantier</Label>
              <select
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setTaskId("");
                }}
                className={selectCls}
              >
                <option value="" disabled>Choisir le chantier</option>
                <option value={SANS_CHANTIER}>Sans chantier</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            {tasks.length > 0 && (
              <div className="space-y-2">
                <Label>Tâche (optionnel)</Label>
                <select value={taskId} onChange={(e) => setTaskId(e.target.value)} className={selectCls}>
                  <option value="">— Aucune —</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nom}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <Button
              size="lg"
              className="h-20 w-full text-xl"
              onClick={() => pointer("entree")}
              disabled={busy || !chantierChoisi}
            >
              {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <LogIn className="h-6 w-6" />}
              {erreur ? "Réessayer l\u2019entrée" : "Poinçonner l\u2019entrée"}
            </Button>
            <Button variant="ghost" className="h-12 w-full gap-2 text-base" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Camera className="h-5 w-5" />
              {photoTaken ? "Photo prête ✓" : "Ajouter une photo (optionnel)"}
            </Button>
            {boiteErreur}
            {attente}
            <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3 w-3" /> Ta position est enregistrée au poinçon
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
