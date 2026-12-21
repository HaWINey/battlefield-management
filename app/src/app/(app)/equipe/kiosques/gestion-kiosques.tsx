"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, Tablet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { confirmer } from "@/components/ui/confirmation";
import { formatDateTime } from "@/lib/utils";
import { codeAppareilKiosque, creerAppareilKiosque, debloquerAppareilKiosque, revoquerAppareilKiosque } from "./actions";

export interface AppareilLigne {
  id: string;
  nom: string;
  appaire: boolean;
  appaireLe: string | null;
  derniereUtilisation: string | null;
  codeEnAttenteJusqua: string | null;
  revoqueLe: string | null;
  appaireIp: string | null;
  appaireAgent: string | null;
  bloque: boolean;
}

/** Code affiché UNE fois (il n'est pas gardé en clair) : à taper sur la tablette, page /borne. */
interface CodeMontre {
  appareilId: string;
  nom: string;
  code: string;
  expireLe: string;
}

export function GestionKiosques({ appareils }: { appareils: AppareilLigne[] }) {
  const router = useRouter();
  const [nom, setNom] = useState("");
  const [code, setCode] = useState<CodeMontre | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function creer(e: FormEvent) {
    e.preventDefault();
    setErreur(null);
    demarrer(async () => {
      const r = await creerAppareilKiosque(nom);
      if (r.ok) {
        setCode({ appareilId: r.id, nom: nom.trim(), code: r.code, expireLe: r.expireLe });
        setNom("");
        router.refresh();
      } else setErreur(r.error ?? "Création refusée.");
    });
  }

  function nouveauCode(a: AppareilLigne) {
    setErreur(null);
    demarrer(async () => {
      const r = await codeAppareilKiosque(a.id);
      if (r.ok) {
        setCode({ appareilId: a.id, nom: a.nom, code: r.code, expireLe: r.expireLe });
        router.refresh();
      } else setErreur(r.error ?? "Refusé.");
    });
  }

  function debloquer(a: AppareilLigne) {
    setErreur(null);
    demarrer(async () => {
      const r = await debloquerAppareilKiosque(a.id);
      if (r.ok) router.refresh();
      else setErreur(r.error ?? "Refusé.");
    });
  }

  async function revoquer(a: AppareilLigne) {
    if (!(await confirmer({ titre: `Révoquer « ${a.nom} » ?`, message: "La tablette ne pourra plus pointer personne. C'est définitif : pour la réutiliser, créez un nouvel appareil.", action: "Révoquer", destructif: true }))) return;
    setErreur(null);
    demarrer(async () => {
      const r = await revoquerAppareilKiosque(a.id);
      if (r.ok) {
        if (code?.appareilId === a.id) setCode(null);
        router.refresh();
      } else setErreur(r.error ?? "Refusé.");
    });
  }

  const actifs = appareils.filter((a) => !a.revoqueLe);
  const revoques = appareils.filter((a) => a.revoqueLe);

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 pt-6">
          <p className="text-sm text-muted-foreground">
            1. Créez l&apos;appareil ici. 2. Sur la tablette, ouvrez <span className="font-mono">/borne</span> (sans vous connecter) et tapez le code
            affiché. Le code sert une fois et expire après 10 minutes ; la tablette reste appairée 90 jours après sa dernière utilisation.
          </p>
          <form onSubmit={creer} className="flex flex-col gap-2 sm:flex-row">
            <Input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Nom de l'appareil (ex. Tablette de la roulotte)" maxLength={60} />
            <Button type="submit" disabled={enCours || !nom.trim()}>
              {enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tablet className="h-4 w-4" />} Créer l&apos;appareil
            </Button>
          </form>
          {erreur && <p role="alert" className="text-sm font-semibold text-destructive">{erreur}</p>}
          {code && (
            <div className="rounded-md border border-primary bg-primary/5 p-4 text-center">
              <p className="text-sm">Code d&apos;appairage de « {code.nom} » (valide jusqu&apos;à {formatDateTime(code.expireLe)}) :</p>
              <p className="my-2 font-mono text-4xl font-bold tracking-widest">{code.code}</p>
              <p className="text-sm text-muted-foreground">Il ne sera plus affiché : tapez-le maintenant sur la tablette (page /borne).</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          {actifs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun appareil : le pointage reste sur la page Kiosque (compte du bureau) et sur les téléphones.</p>
          ) : (
            <ul className="divide-y">
              {actifs.map((a) => (
                <li key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium">
                      {a.nom}
                      {a.bloque && <span className="ml-2 rounded bg-destructive/10 px-2 py-0.5 text-sm font-semibold text-destructive">Bloquée : trop de NIP ratés aujourd&apos;hui</span>}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {a.appaire ? `Appairé le ${formatDateTime(a.appaireLe)} · dernière utilisation ${formatDateTime(a.derniereUtilisation)}` : "Pas encore appairé"}
                      {a.codeEnAttenteJusqua ? ` · code en attente jusqu'à ${formatDateTime(a.codeEnAttenteJusqua)}` : ""}
                    </p>
                    {a.appaire && (a.appaireIp || a.appaireAgent) && (
                      <p className="text-sm text-muted-foreground" title={a.appaireAgent ?? undefined}>
                        Appairée depuis {a.appaireIp ?? "IP inconnue"}
                        {a.appaireAgent ? ` · ${a.appaireAgent.slice(0, 80)}${a.appaireAgent.length > 80 ? "…" : ""}` : ""}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {a.bloque && (
                      <Button variant="outline" size="sm" disabled={enCours} onClick={() => debloquer(a)}>
                        Débloquer
                      </Button>
                    )}
                    <Button variant="outline" size="sm" disabled={enCours} onClick={() => nouveauCode(a)}>
                      <KeyRound className="h-4 w-4" /> Nouveau code
                    </Button>
                    <Button variant="destructive" size="sm" disabled={enCours} onClick={() => void revoquer(a)}>
                      Révoquer
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {revoques.length > 0 && (
            <p className="mt-3 text-sm text-muted-foreground">
              Révoqués : {revoques.map((a) => `${a.nom} (${formatDateTime(a.revoqueLe)})`).join(" · ")}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
