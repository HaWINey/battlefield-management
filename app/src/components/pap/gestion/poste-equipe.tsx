"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.4, §9 iPad, chantier F) — équipe en direct : GET /api/pap/equipe toutes
 * les 15 s ; positions sur la carte (pastilles d'initiales), état en quart, la journée (portes, cognages, RDV), alertes
 * IMMOBILE (plus de 30 min) et HORS_SECTEUR, fil d'activité. Toucher un vendeur recentre la carte sur lui.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import type { Map as CarteMaplibre } from "maplibre-gl";
import { AlertTriangle, MapPinOff, Timer } from "lucide-react";
import { CartePapDynamique } from "@/components/pap/carte/carte-pap-dynamique";
import type { ElementCarte, MembreEquipeCarte, PolygoneCarte } from "@/lib/pap/carte/types";
import { initiales } from "@/lib/pap/carte/geometrie";
import { cn } from "@/lib/utils";
import { DeuxPanneaux, type VuePanneau } from "./deux-panneaux";
import { couleurPersonne } from "./palette";
import { useEquipe } from "./use-equipe";
import { cadrerSurTerritoires } from "./couches-gestion";

const heure = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const ilYa = (iso: string, maintenant: number) => {
  const min = Math.max(0, Math.round((maintenant - Date.parse(iso)) / 60_000));
  return min < 1 ? "à l'instant" : min < 60 ? `il y a ${min} min` : `il y a ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
};

const ALERTES = {
  IMMOBILE: { libelle: "Immobile depuis 30 min", icone: Timer },
  HORS_SECTEUR: { libelle: "Hors de son secteur", icone: MapPinOff },
} as const;

export function PosteEquipe({ territoires }: { territoires: PolygoneCarte[] }) {
  const { donnees, erreur, misAJour } = useEquipe(true);
  const [vue, setVue] = useState<VuePanneau>("panneau");
  const carteRef = useRef<CarteMaplibre | null>(null);
  const maintenant = misAJour?.getTime() ?? Date.now();

  const membres = useMemo(() => donnees?.membres ?? [], [donnees]);
  const surCarte: MembreEquipeCarte[] = useMemo(
    () => membres.filter((m) => m.position).map((m) => ({ id: m.id, nom: m.nom, lat: m.position!.lat, lng: m.position!.lng, at: m.position!.at })),
    [membres],
  );
  const aucunPoint = useCallback(async (): Promise<ElementCarte[]> => [], []);
  const couleur = useCallback(() => "#9ca3af", []);
  const nomTerritoire = (id: string | null) => territoires.find((t) => t.id === id)?.nom ?? null;
  const enQuart = membres.filter((m) => m.enQuart);
  const alertes = membres.flatMap((m) => m.alertes.map((a) => ({ m, a })));

  const panneau = (
    <div className="space-y-5 p-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground" aria-live="polite">
        <span>
          {enQuart.length} en quart sur {membres.length} vendeur(s)
        </span>
        <span>{erreur ? <span className="text-destructive">{erreur}</span> : misAJour ? `Mis à jour à ${heure(misAJour.toISOString())}` : "Chargement…"}</span>
      </div>

      {alertes.length > 0 && (
        <section aria-label="Alertes" className="space-y-1.5">
          {alertes.map(({ m, a }) => {
            const A = ALERTES[a];
            return (
              <p key={`${m.id}-${a}`} className="flex items-center gap-2 rounded-lg border border-warning/60 bg-warning-doux p-2.5 text-sm text-warning">
                <AlertTriangle className="h-4 w-4 flex-none" />
                <A.icone className="h-4 w-4 flex-none" />
                <span>
                  <strong>{m.nom}</strong> : {A.libelle.toLowerCase()}
                </span>
              </p>
            );
          })}
        </section>
      )}

      <section>
        <h2 className="mb-2 text-sm font-semibold">Vendeurs</h2>
        {membres.length === 0 && donnees && <p className="text-sm text-muted-foreground">Aucun vendeur actif.</p>}
        <ul className="space-y-2">
          {membres.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                disabled={!m.position}
                onClick={() => {
                  if (!m.position) return;
                  carteRef.current?.flyTo({ center: [m.position.lng, m.position.lat], zoom: 16, duration: 700 });
                  setVue("carte");
                }}
                className={cn("flex w-full items-start gap-3 rounded-xl border p-3 text-left", m.position && "hover:bg-muted/60", m.alertes.length > 0 && "border-warning/70")}
              >
                <span className="relative flex h-11 w-11 flex-none items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: couleurPersonne(m.id) }}>
                  {initiales(m.nom)}
                  <span className={cn("absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-background", m.enQuart ? "bg-success" : "bg-slate-400")} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{m.nom}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-2xs", m.enQuart ? "bg-success-doux text-success" : "bg-muted text-muted-foreground")}>
                      {m.enQuart ? `en quart depuis ${heure(m.quart!.debut)}` : "hors quart"}
                    </span>
                  </span>
                  {m.enQuart && nomTerritoire(m.quart?.territoireId ?? null) && <span className="block text-xs text-muted-foreground">Secteur : {nomTerritoire(m.quart!.territoireId)}</span>}
                  <span className="mt-1 grid grid-cols-3 gap-1 text-center">
                    {[
                      ["Portes", m.aujourdhui.portes],
                      ["Cognages", m.aujourdhui.cognages],
                      ["RDV", m.aujourdhui.rdv],
                    ].map(([l, v]) => (
                      <span key={l as string} className="rounded-md bg-muted/60 py-1">
                        <span className="block font-mono text-base font-bold tabular-nums">{v}</span>
                        <span className="block text-2xs uppercase tracking-wide text-muted-foreground">{l}</span>
                      </span>
                    ))}
                  </span>
                  {m.position && <span className="mt-1 block text-xs text-muted-foreground">Position {ilYa(m.position.at, maintenant)}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">« Aujourd&apos;hui » = les 24 dernières heures. Positions seulement pendant un quart.</p>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold">Fil d&apos;activité</h2>
        {(donnees?.activite ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun cognage dans les 24 dernières heures.</p>
        ) : (
          <ol className="space-y-1">
            {donnees!.activite.map((a, i) => (
              <li key={`${a.faitLe}-${i}`} className="flex items-baseline gap-2 border-b py-1.5 text-sm last:border-0">
                <span className="w-12 flex-none font-mono text-xs tabular-nums text-muted-foreground">{heure(a.faitLe)}</span>
                <span className="min-w-0 flex-1">
                  <strong>{a.vendeur}</strong> · {a.statut.libelle}
                  {a.adresse && <span className="text-muted-foreground"> · {a.adresse}</span>}
                  {a.aDistance && <span className="ml-1 rounded bg-warning-doux px-1.5 text-xs text-warning">à distance</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );

  return (
    <DeuxPanneaux
      vue={vue}
      onVue={setVue}
      libellePanneau="Équipe"
      carte={
        <CartePapDynamique
          sourcePoints={aucunPoint}
          couleur={couleur}
          polygones={territoires}
          equipe={surCarte}
          onPrete={(c) => {
            carteRef.current = c;
            cadrerSurTerritoires(c, territoires);
            (window as unknown as { __carteGestion?: CarteMaplibre }).__carteGestion = c;
          }}
        />
      }
      panneau={panneau}
    />
  );
}
