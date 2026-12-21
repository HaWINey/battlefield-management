"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Camera, Delete, CheckCircle2, Loader2, AlertTriangle } from "lucide-react";
import { kioskPunch } from "@/lib/actions/timeclock";
import type { PunchProject } from "@/components/timeclock/punch-widget";
import { avecDelai, envoyerPhotoPointage, heureQuebec, messageEchec } from "@/components/timeclock/pointage-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface KioskEmployee {
  id: string;
  nom: string;
}

function getPosition(): Promise<{ lat: number | null; lng: number | null }> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve({ lat: null, lng: null });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve({ lat: null, lng: null }),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
    );
  });
}

export function Kiosk({
  employees,
  projects,
}: {
  employees: KioskEmployee[];
  projects: PunchProject[];
}) {
  const router = useRouter();
  const [step, setStep] = useState<"grid" | "pin" | "done">("grid");
  const [employee, setEmployee] = useState<KioskEmployee | null>(null);
  const [pin, setPin] = useState("");
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  /** Verrou synchrone : un double toucher ne lance jamais deux pointages (le kiosque bascule entrée / sortie). */
  const enCours = useRef(false);
  /** Nom de la photo déjà envoyée : un réessai ne la renvoie pas. */
  const photoEnvoyee = useRef<string | null>(null);
  const [avis, setAvis] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ action: "in" | "out"; name: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingPhoto = useRef<File | null>(null);
  const [photoTaken, setPhotoTaken] = useState(false);

  function reset() {
    setStep("grid");
    setEmployee(null);
    setPin("");
    setProjectId("");
    setError(null);
    setResult(null);
    setAvis(null);
    pendingPhoto.current = null;
    photoEnvoyee.current = null;
    setPhotoTaken(false);
  }

  function pressDigit(d: string) {
    setError(null);
    setPin((p) => (p.length < 6 ? p + d : p));
  }

  async function submit() {
    if (!employee || pin.length < 4 || enCours.current) return;
    enCours.current = true;
    setBusy(true);
    setError(null);
    const demandeA = heureQuebec(new Date());
    try {
      let photo: string | null = photoEnvoyee.current;
      let avisPhoto: string | null = null;
      const position = getPosition();
      if (pendingPhoto.current && !photo) {
        const r = await envoyerPhotoPointage(pendingPhoto.current);
        if (r.ok) {
          photo = r.nom;
          photoEnvoyee.current = r.nom;
        } else if (r.reseau) {
          // Réseau coupé : le NIP et la photo restent, un toucher sur « Réessayer » suffit.
          setError(`${r.erreur} (demandé à ${demandeA})`);
          return;
        } else {
          avisPhoto = `${r.erreur} Pointage fait sans photo.`;
          pendingPhoto.current = null;
          setPhotoTaken(false);
        }
      }
      const pos = await position;
      const res = await avecDelai(
        kioskPunch({
          resourceId: employee.id,
          pin,
          projectId: projectId || null,
          ...pos,
          photo,
        }),
      );
      if (res.ok && res.action) {
        setResult({ action: res.action, name: res.name ?? employee.nom });
        setAvis(avisPhoto);
        setStep("done");
        router.refresh();
        setTimeout(reset, avisPhoto ? 6000 : 3500);
      } else {
        setError(res.error ?? "Erreur");
        setPin("");
      }
    } catch (e) {
      // Pas de réseau ou délai dépassé : on garde le NIP pour réessayer d'un toucher.
      setError(`${messageEchec(e, navigator.onLine)} (demandé à ${demandeA})`);
    } finally {
      enCours.current = false;
      setBusy(false);
    }
  }

  if (step === "done" && result) {
    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
          <CheckCircle2 className="h-16 w-16 text-success" />
          <p className="text-2xl font-bold">
            {result.action === "in" ? "Bonjour" : "Au revoir"} {result.name} !
          </p>
          <p className="text-muted-foreground">
            {result.action === "in" ? "Entrée enregistrée." : "Sortie enregistrée."}
          </p>
          {avis && <p className="text-sm font-medium text-warning">{avis}</p>}
          <Button variant="outline" onClick={reset}>
            Suivant
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (step === "pin" && employee) {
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
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={reset}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <span className="text-lg font-semibold">{employee.nom}</span>
          </div>

          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="flex h-11 w-full rounded-md border border-input bg-background px-3 text-base"
          >
            <option value="">Chantier — aucun</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="flex justify-center gap-2 py-2">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span
                key={i}
                className={cn(
                  "h-4 w-4 rounded-full border-2",
                  i < pin.length ? "bg-primary border-primary" : "border-muted-foreground/40",
                )}
              />
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <Button key={d} variant="outline" className="h-16 text-2xl" onClick={() => pressDigit(d)}>
                {d}
              </Button>
            ))}
            <Button variant="outline" className="h-16" onClick={() => fileRef.current?.click()}>
              <Camera className={cn("h-6 w-6", photoTaken && "text-success")} />
            </Button>
            <Button variant="outline" className="h-16 text-2xl" onClick={() => pressDigit("0")}>
              0
            </Button>
            <Button variant="outline" className="h-16" onClick={() => setPin((p) => p.slice(0, -1))}>
              <Delete className="h-6 w-6" />
            </Button>
          </div>

          {error && (
            <p role="alert" className="flex items-start justify-center gap-2 rounded-md border border-destructive bg-destructive/10 p-3 text-center text-base font-semibold text-destructive">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" /> {error}
            </p>
          )}

          <Button
            size="lg"
            className="h-14 w-full text-lg"
            onClick={submit}
            disabled={busy || pin.length < 4}
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
            {error && pin.length >= 4 ? "Réessayer" : "Poinçonner"}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div>
      {employees.length === 0 ? (
        <p className="py-10 text-center text-muted-foreground">
          Aucun employé avec NIP. Ajoutez-en dans « Employés ».
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {employees.map((e) => (
            <button
              key={e.id}
              onClick={() => {
                setEmployee(e);
                setStep("pin");
              }}
              className="flex h-24 items-center justify-center rounded-lg border bg-card p-3 text-center text-lg font-medium shadow-sm transition-colors hover:bg-muted"
            >
              {e.nom}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
