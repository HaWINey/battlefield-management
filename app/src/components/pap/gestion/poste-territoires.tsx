"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.1, T3.2, §9 iPad, chantier F) — territoires : dessin au doigt, à l'Apple
 * Pencil ou à la souris (mode dessin de <CartePap>), nom, couleur, dates ; portes résidentielles et déjà cognées,
 * couverture ; modifier les sommets ; désactiver / réactiver ; assigner par glisser-déposer (carte du territoire → avatar
 * du vendeur) ou par le menu « Assigner à » ; découpe automatique en N secteurs (aperçu sur la carte, puis création).
 * Services : actions pap.territoires.* (server/pap/gestion.ts) et la découpe (app/(app)/porte-a-porte/actions.ts).
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { Map as CarteMaplibre } from "maplibre-gl";
import { GripVertical, Pencil, PencilRuler, Plus, Scissors, Power, UserPlus, X } from "lucide-react";
import { CartePapDynamique } from "@/components/pap/carte/carte-pap-dynamique";
import type { PointCarte, PolygoneCarte } from "@/lib/pap/carte/types";
import { initiales } from "@/lib/pap/carte/geometrie";
import type { TerritoireVue } from "@/lib/pap/territoires";
import { assignerTerritoireAction, desactiverTerritoireAction, enregistrerTerritoireAction } from "@/server/pap/gestion";
import { apercuDecoupeAction, decouperTerritoireAction } from "@/app/(app)/porte-a-porte/actions";
import { cn } from "@/lib/utils";
import { DeuxPanneaux, type VuePanneau } from "./deux-panneaux";
import { couleurPour, type DonneesCouleur } from "./echelles";
import { nombreDeSecteurs, SECTEURS_MAX } from "./decoupe";
import { ZoneGlisser, useGlisser } from "./glisser";
import { COULEURS_TERRITOIRE, couleurPersonne, couleurSecteur } from "./palette";
import { creerSourcePortes } from "./source-portes";
import { couverture, formatPourcent } from "./unites";
import { cadrerSurTerritoires } from "./couches-gestion";
import { confirmer } from "@/components/ui/confirmation";

export interface VendeurMini {
  id: string;
  nom: string;
  actif: boolean;
}

type Mode =
  | { m: "liste" }
  | { m: "dessin" }
  | { m: "formulaire"; id: string | null; polygone: GeoJSON.Polygon }
  | { m: "sommets"; id: string }
  | { m: "decoupe"; id: string };

type Apercu = { total: number; secteurs: { n: number; polygone: GeoJSON.Polygon }[] };

const jour = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
const CHAMP = "h-11 w-full rounded-md border border-input bg-background px-2 text-base";

function boite(p: GeoJSON.Polygon): [[number, number], [number, number]] {
  const xs = p.coordinates[0].map((c) => c[0]);
  const ys = p.coordinates[0].map((c) => c[1]);
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
}

function BarreCouverture({ cognees, total }: { cognees: number; total: number }) {
  const c = couverture(cognees, total);
  return (
    <div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>
          {cognees} / {total} portes cognées
        </span>
        <span className="tabular-nums">{formatPourcent(c)}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((c ?? 0) * 100)} aria-label="Couverture">
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((c ?? 0) * 100)}%` }} />
      </div>
    </div>
  );
}

function AvatarVendeur({ v, nb }: { v: VendeurMini; nb: number }) {
  const { etat } = useGlisser();
  const survol = etat?.cible === v.id;
  return (
    <li
      data-cible-depot={v.id}
      className={cn(
        "flex min-w-[88px] flex-col items-center gap-1 rounded-xl border-2 border-dashed p-2 text-center transition-colors",
        etat ? "border-primary/50" : "border-transparent",
        survol && "border-primary bg-primary/10",
      )}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: couleurPersonne(v.id) }}>
        {initiales(v.nom)}
      </span>
      <span className="max-w-[96px] truncate text-xs font-medium">{v.nom}</span>
      <span className="text-xs text-muted-foreground">{nb} territoire(s)</span>
    </li>
  );
}

function CarteTerritoire({
  t,
  vendeurs,
  choisi,
  onChoisir,
  onAssigner,
  onModifier,
  onSommets,
  onDecouper,
  onActif,
}: {
  t: TerritoireVue;
  vendeurs: VendeurMini[];
  choisi: boolean;
  onChoisir: () => void;
  onAssigner: (ids: string[]) => void;
  onModifier: () => void;
  onSommets: () => void;
  onDecouper: () => void;
  onActif: (actif: boolean) => void;
}) {
  const { commencer } = useGlisser();
  const [menu, setMenu] = useState(false);
  const ids = t.vendeurs.map((v) => v.id);
  return (
    <li className={cn("rounded-xl border bg-background p-3 shadow-sm", choisi && "ring-2 ring-primary", !t.actif && "opacity-60")}>
      <div className="flex items-start gap-2">
        {t.actif && (
          <button
            type="button"
            aria-label={`Glisser ${t.nom} sur un vendeur`}
            onPointerDown={(e) => commencer(e, t.id, t.nom, t.couleur)}
            className="-ml-1 flex h-11 w-8 flex-none cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing"
          >
            <GripVertical className="h-5 w-5" />
          </button>
        )}
        <button type="button" onClick={onChoisir} className="min-w-0 flex-1 text-left">
          <span className="flex items-center gap-2">
            <span className="h-3.5 w-3.5 flex-none rounded" style={{ background: t.couleur }} />
            <span className="truncate font-semibold">{t.nom}</span>
            {!t.actif && <span className="rounded bg-muted px-1.5 text-xs">inactif</span>}
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {t.nbPortes} portes résidentielles · {t.nbCognees} déjà cognées
            {t.debut || t.fin ? ` · ${jour(t.debut) || "…"} → ${jour(t.fin) || "…"}` : ""}
          </span>
        </button>
      </div>
      <div className="mt-2">
        <BarreCouverture cognees={t.nbCognees} total={t.nbPortes} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {t.vendeurs.map((v) => (
          <span key={v.id} className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pl-2 text-xs">
            {v.nom}
            <button type="button" aria-label={`Retirer ${v.nom}`} onClick={() => onAssigner(ids.filter((x) => x !== v.id))} className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-background">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        {t.actif && (
          <div className="relative">
            <button type="button" onClick={() => setMenu((x) => !x)} aria-expanded={menu} className="inline-flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-xs hover:bg-muted">
              <UserPlus className="h-3.5 w-3.5" /> Assigner à
            </button>
            {menu && (
              <ul role="menu" className="absolute left-0 top-full z-20 mt-1 w-56 rounded-lg border bg-popover p-1 shadow-xl">
                {vendeurs.filter((v) => v.actif).length === 0 && <li className="p-2 text-sm text-muted-foreground">Aucun vendeur actif.</li>}
                {vendeurs
                  .filter((v) => v.actif)
                  .map((v) => (
                    <li key={v.id}>
                      <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-muted">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={ids.includes(v.id)}
                          onChange={(e) => {
                            onAssigner(e.target.checked ? [...ids, v.id] : ids.filter((x) => x !== v.id));
                            setMenu(false);
                          }}
                        />
                        {v.nom}
                      </label>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5 border-t pt-2">
        {t.actif ? (
          <>
            <button type="button" onClick={onModifier} className="inline-flex min-h-[40px] items-center gap-1 rounded-md px-2 text-xs hover:bg-muted">
              <Pencil className="h-3.5 w-3.5" /> Nom, couleur, dates
            </button>
            <button type="button" onClick={onSommets} className="inline-flex min-h-[40px] items-center gap-1 rounded-md px-2 text-xs hover:bg-muted">
              <PencilRuler className="h-3.5 w-3.5" /> Sommets
            </button>
            <button type="button" onClick={onDecouper} className="inline-flex min-h-[40px] items-center gap-1 rounded-md px-2 text-xs hover:bg-muted">
              <Scissors className="h-3.5 w-3.5" /> Découper
            </button>
            <button type="button" onClick={() => onActif(false)} className="inline-flex min-h-[40px] items-center gap-1 rounded-md px-2 text-xs text-destructive hover:bg-destructive/10">
              <Power className="h-3.5 w-3.5" /> Désactiver
            </button>
          </>
        ) : (
          <button type="button" onClick={() => onActif(true)} className="inline-flex min-h-[40px] items-center gap-1 rounded-md px-2 text-xs hover:bg-muted">
            <Power className="h-3.5 w-3.5" /> Réactiver
          </button>
        )}
      </div>
    </li>
  );
}

function FormulaireTerritoire({ initial, onEnregistrer, onAnnuler, enCours }: { initial: Partial<TerritoireVue>; onEnregistrer: (v: { nom: string; couleur: string; debut: string; fin: string }) => void; onAnnuler: () => void; enCours: boolean }) {
  const [nom, setNom] = useState(initial.nom ?? "");
  const [couleur, setCouleur] = useState(initial.couleur ?? COULEURS_TERRITOIRE[0]);
  const [debut, setDebut] = useState(jour(initial.debut ?? null));
  const [fin, setFin] = useState(jour(initial.fin ?? null));
  return (
    <form
      className="space-y-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onEnregistrer({ nom, couleur, debut, fin });
      }}
    >
      <h2 className="text-lg font-semibold">{initial.id ? "Modifier le territoire" : "Nouveau territoire"}</h2>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Nom</span>
        <input required autoFocus className={CHAMP} value={nom} onChange={(e) => setNom(e.target.value)} placeholder="ex. Charlesbourg Ouest" />
      </label>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Couleur</legend>
        <div className="flex flex-wrap gap-2">
          {COULEURS_TERRITOIRE.map((c) => (
            <button key={c} type="button" aria-label={`Couleur ${c}`} aria-pressed={couleur === c} onClick={() => setCouleur(c)} className={cn("h-10 w-10 rounded-full border-2", couleur === c ? "border-foreground" : "border-transparent")} style={{ background: c }} />
          ))}
          <input type="color" aria-label="Autre couleur" value={couleur} onChange={(e) => setCouleur(e.target.value)} className="h-10 w-12 rounded border" />
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="text-sm font-medium">Début</span>
          <input type="date" className={CHAMP} value={debut} onChange={(e) => setDebut(e.target.value)} />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Fin</span>
          <input type="date" className={CHAMP} value={fin} min={debut || undefined} onChange={(e) => setFin(e.target.value)} />
        </label>
      </div>
      <div className="flex gap-2 pt-1">
        <button type="submit" disabled={enCours || !nom.trim()} className="min-h-[44px] flex-1 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60">
          {enCours ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button type="button" onClick={onAnnuler} className="min-h-[44px] rounded-lg border px-4 text-sm">
          Annuler
        </button>
      </div>
      <p className="text-xs text-muted-foreground">Le nombre de portes résidentielles est recompté à l&apos;enregistrement.</p>
    </form>
  );
}

function PanneauDecoupe({ t, apercu, enCours, onApercu, onCreer, onAnnuler }: { t: TerritoireVue; apercu: Apercu | null; enCours: boolean; onApercu: (n: number) => void; onCreer: (n: number, desactiver: boolean) => void; onAnnuler: () => void }) {
  const [par, setPar] = useState<"n" | "taille">("taille");
  const [n, setN] = useState(4);
  const [taille, setTaille] = useState(400);
  const [desactiver, setDesactiver] = useState(true);
  const nb = par === "n" ? Math.max(2, Math.min(SECTEURS_MAX, Math.round(n) || 2)) : Math.max(2, nombreDeSecteurs(t.nbPortes, taille));
  return (
    <div className="space-y-3 p-4">
      <h2 className="text-lg font-semibold">Découper « {t.nom} »</h2>
      <p className="text-sm text-muted-foreground">{t.nbPortes} portes résidentielles. Secteurs compacts de tailles presque égales ; les logements d&apos;un même bâtiment restent ensemble.</p>
      <div className="grid grid-cols-2 gap-1 rounded-lg border p-1">
        <button type="button" onClick={() => setPar("taille")} className={cn("min-h-[40px] rounded-md text-sm", par === "taille" && "bg-muted font-medium")}>
          Portes par secteur
        </button>
        <button type="button" onClick={() => setPar("n")} className={cn("min-h-[40px] rounded-md text-sm", par === "n" && "bg-muted font-medium")}>
          Nombre de secteurs
        </button>
      </div>
      {par === "taille" ? (
        <label className="block space-y-1">
          <span className="text-sm font-medium">Environ combien de portes par secteur ?</span>
          <input type="number" inputMode="numeric" min={20} step={50} className={CHAMP} value={taille} onChange={(e) => setTaille(Number(e.target.value))} />
        </label>
      ) : (
        <label className="block space-y-1">
          <span className="text-sm font-medium">Combien de secteurs ?</span>
          <input type="number" inputMode="numeric" min={2} max={SECTEURS_MAX} className={CHAMP} value={n} onChange={(e) => setN(Number(e.target.value))} />
        </label>
      )}
      <p className="text-sm">
        → <strong>{nb} secteurs</strong> d&apos;environ {Math.round(t.nbPortes / nb)} portes.
      </p>
      <button type="button" disabled={enCours} onClick={() => onApercu(nb)} className="min-h-[44px] w-full rounded-lg border px-4 text-sm font-medium disabled:opacity-60">
        {enCours && !apercu ? "Calcul…" : "Voir l'aperçu sur la carte"}
      </button>
      {apercu && (
        <>
          <ol className="grid grid-cols-2 gap-1.5 text-sm">
            {apercu.secteurs.map((s, i) => (
              <li key={i} className="flex items-center gap-2 rounded-md bg-muted/60 px-2 py-1.5">
                <span className="h-3 w-3 rounded" style={{ background: couleurSecteur(i) }} />
                {t.nom} {i + 1} · {s.n}
              </li>
            ))}
          </ol>
          <label className="flex min-h-[44px] items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={desactiver} onChange={(e) => setDesactiver(e.target.checked)} />
            Désactiver « {t.nom} » après la découpe
          </label>
          <button type="button" disabled={enCours} onClick={() => onCreer(apercu.secteurs.length, desactiver)} className="min-h-[44px] w-full rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60">
            Créer les {apercu.secteurs.length} secteurs
          </button>
        </>
      )}
      <button type="button" onClick={onAnnuler} className="min-h-[44px] w-full rounded-lg px-4 text-sm text-muted-foreground hover:bg-muted">
        Annuler
      </button>
    </div>
  );
}

export function PosteTerritoires({ territoires, vendeurs, statuts }: { territoires: TerritoireVue[]; vendeurs: VendeurMini[]; statuts: { code: string; libelle: string; couleur: string }[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>({ m: "liste" });
  const [choisi, setChoisi] = useState<string | null>(null);
  const [inactifs, setInactifs] = useState(false);
  const [vue, setVue] = useState<VuePanneau>("panneau");
  const [enCours, setEnCours] = useState(false);
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [version, setVersion] = useState(0);
  const carteRef = useRef<CarteMaplibre | null>(null);

  const visibles = territoires.filter((t) => inactifs || t.actif);
  const parId = (id: string | null) => territoires.find((t) => t.id === id) ?? null;

  const polygones: PolygoneCarte[] = useMemo(() => {
    if (mode.m === "decoupe" && apercu) {
      const t = parId(mode.id);
      return apercu.secteurs.map((s, i) => ({ id: `apercu-${i}`, nom: `${t?.nom ?? ""} ${i + 1}`, couleur: couleurSecteur(i), polygone: s.polygone }));
    }
    return territoires
      .filter((t) => t.actif && !(mode.m === "sommets" && mode.id === t.id))
      .map((t) => ({ id: t.id, nom: t.nom, couleur: t.couleur, polygone: t.polygone as GeoJSON.Polygon }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [territoires, mode, apercu]);

  const contexte = useMemo(() => ({ statuts, categories: [], maintenant: new Date() }), [statuts]);
  const couleur = useCallback((p: PointCarte) => couleurPour("statut", p.donnees as DonneesCouleur, contexte), [contexte]);
  const sourcePoints = useMemo(() => creerSourcePortes({}), []);

  const recadrer = useCallback((p: GeoJSON.Polygon) => carteRef.current?.fitBounds(boite(p), { padding: 48, maxZoom: 16, duration: 600 }), []);

  async function executer<T extends { ok: boolean; error?: string }>(f: () => Promise<T>, succes: (r: T) => string): Promise<T | null> {
    setEnCours(true);
    try {
      const r = await f();
      if (!r.ok) {
        toast.error(r.error ?? "Erreur");
        return null;
      }
      toast.success(succes(r));
      router.refresh();
      setVersion((v) => v + 1);
      return r;
    } catch {
      toast.error("Erreur inattendue");
      return null;
    } finally {
      setEnCours(false);
    }
  }

  const assigner = (t: TerritoireVue, ids: string[]) =>
    executer(() => assignerTerritoireAction(t.id, [...new Set(ids)]), () => `« ${t.nom} » : ${ids.length ? `${new Set(ids).size} vendeur(s)` : "aucun vendeur"}`);

  const depot = (territoireId: string, vendeurId: string) => {
    const t = parId(territoireId);
    if (!t) return;
    if (t.vendeurs.some((v) => v.id === vendeurId)) {
      toast.info("Ce vendeur a déjà ce territoire.");
      return;
    }
    void assigner(t, [...t.vendeurs.map((v) => v.id), vendeurId]);
  };

  const entree = (t: Pick<TerritoireVue, "nom" | "couleur" | "debut" | "fin" | "actif">, polygone: GeoJSON.Polygon) => ({
    nom: t.nom,
    couleur: t.couleur,
    polygone: polygone as never,
    debut: t.debut || null,
    fin: t.fin || null,
    actif: t.actif,
  });

  const dessin =
    mode.m === "dessin"
      ? {
          actif: true,
          onFini: (polygone: GeoJSON.Polygon) => {
            setMode({ m: "formulaire", id: null, polygone });
            setVue("panneau");
          },
          onAnnule: () => setMode({ m: "liste" }),
        }
      : mode.m === "sommets"
        ? {
            actif: true,
            initial: parId(mode.id)?.polygone as GeoJSON.Polygon,
            onFini: async (polygone: GeoJSON.Polygon) => {
              const t = parId(mode.id);
              if (!t) return;
              const r = await executer(() => enregistrerTerritoireAction(t.id, entree(t, polygone)), (x) => `Sommets enregistrés : ${(x as { nbPortes?: number }).nbPortes ?? "?"} portes`);
              if (r) setMode({ m: "liste" });
            },
            onAnnule: () => setMode({ m: "liste" }),
          }
        : undefined;

  const vendeursActifs = vendeurs.filter((v) => v.actif);
  const nbParVendeur = (id: string) => territoires.filter((t) => t.actif && t.vendeurs.some((v) => v.id === id)).length;

  let panneau: React.ReactNode;
  if (mode.m === "formulaire") {
    const t = mode.id ? parId(mode.id) : null;
    panneau = (
      <FormulaireTerritoire
        initial={t ?? { couleur: COULEURS_TERRITOIRE[territoires.length % COULEURS_TERRITOIRE.length] }}
        enCours={enCours}
        onAnnuler={() => setMode({ m: "liste" })}
        onEnregistrer={async (v) => {
          const r = await executer(
            () => enregistrerTerritoireAction(mode.id, { nom: v.nom, couleur: v.couleur, polygone: mode.polygone as never, debut: v.debut || null, fin: v.fin || null, actif: t?.actif ?? true }),
            (x) => `« ${v.nom} » enregistré : ${(x as { nbPortes?: number }).nbPortes ?? "?"} portes résidentielles`,
          );
          if (r) {
            setChoisi((r as { id?: string }).id ?? null);
            setMode({ m: "liste" });
          }
        }}
      />
    );
  } else if (mode.m === "decoupe" && parId(mode.id)) {
    const t = parId(mode.id)!;
    panneau = (
      <PanneauDecoupe
        t={t}
        apercu={apercu}
        enCours={enCours}
        onAnnuler={() => {
          setApercu(null);
          setMode({ m: "liste" });
        }}
        onApercu={async (n) => {
          setEnCours(true);
          try {
            const r = await apercuDecoupeAction(t.id, n);
            if (!r.ok) toast.error(r.error ?? "Erreur");
            else {
              setApercu({ total: r.total, secteurs: r.secteurs as Apercu["secteurs"] });
              recadrer(t.polygone as GeoJSON.Polygon);
            }
          } catch {
            toast.error("Erreur inattendue");
          } finally {
            setEnCours(false);
          }
        }}
        onCreer={async (n, desactiver) => {
          const r = await executer(() => decouperTerritoireAction(t.id, n, desactiver), (x) => `${(x as { ids?: string[] }).ids?.length ?? n} secteurs créés`);
          if (r) {
            setApercu(null);
            setMode({ m: "liste" });
          }
        }}
      />
    );
  } else {
    panneau = (
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setMode({ m: "dessin" });
              setVue("carte");
            }}
            disabled={mode.m !== "liste"}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            <Plus className="h-4 w-4" /> Nouveau territoire
          </button>
          <label className="ml-auto flex min-h-[44px] items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={inactifs} onChange={(e) => setInactifs(e.target.checked)} /> Inactifs
          </label>
        </div>
        {(mode.m === "dessin" || mode.m === "sommets") && (
          <p className="rounded-lg bg-primary/10 p-3 text-sm">
            {mode.m === "dessin" ? "Touchez la carte pour poser les sommets, ou glissez pour tracer à main levée. Deux doigts déplacent la carte. Terminez avec « Terminer »." : "Déplacez les sommets sur la carte, puis « Terminer » pour enregistrer."}
          </p>
        )}

        <section>
          <h2 className="mb-1 text-sm font-semibold">Vendeurs</h2>
          <p className="mb-2 text-xs text-muted-foreground">Glissez un territoire (poignée ⋮⋮) sur un vendeur pour le lui assigner.</p>
          {vendeursActifs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun vendeur actif (onglet Vendeurs).</p>
          ) : (
            <ul className="flex gap-2 overflow-x-auto pb-1">
              {vendeursActifs.map((v) => (
                <AvatarVendeur key={v.id} v={v} nb={nbParVendeur(v.id)} />
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-2 text-sm font-semibold">Territoires ({visibles.length})</h2>
          {visibles.length === 0 && <p className="text-sm text-muted-foreground">Aucun territoire. Dessinez-en un sur la carte.</p>}
          <ul className="space-y-2">
            {visibles.map((t) => (
              <CarteTerritoire
                key={`${t.id}-${version}`}
                t={t}
                vendeurs={vendeurs}
                choisi={choisi === t.id}
                onChoisir={() => {
                  setChoisi(t.id);
                  recadrer(t.polygone as GeoJSON.Polygon);
                  setVue("carte");
                }}
                onAssigner={(ids) => void assigner(t, ids)}
                onModifier={() => setMode({ m: "formulaire", id: t.id, polygone: t.polygone as GeoJSON.Polygon })}
                onSommets={() => {
                  setMode({ m: "sommets", id: t.id });
                  recadrer(t.polygone as GeoJSON.Polygon);
                  setVue("carte");
                }}
                onDecouper={() => {
                  setApercu(null);
                  setMode({ m: "decoupe", id: t.id });
                }}
                onActif={async (actif) =>
                  void (actif
                    ? executer(() => enregistrerTerritoireAction(t.id, entree({ ...t, actif: true }, t.polygone as GeoJSON.Polygon)), () => `« ${t.nom} » réactivé`)
                    : (await confirmer(`Désactiver « ${t.nom} » ? Il n'est jamais effacé (historique des quarts).`)) && executer(() => desactiverTerritoireAction(t.id), () => `« ${t.nom} » désactivé`))
                }
              />
            ))}
          </ul>
        </section>
      </div>
    );
  }

  return (
    <ZoneGlisser onDepot={depot}>
      <DeuxPanneaux
        vue={vue}
        onVue={setVue}
        libellePanneau="Territoires"
        carte={
          <CartePapDynamique
            sourcePoints={sourcePoints}
            couleur={couleur}
            polygones={polygones}
            dessin={dessin}
            rafraichir={version}
            onPrete={(c) => {
              carteRef.current = c;
              cadrerSurTerritoires(c, polygones);
              (window as unknown as { __carteGestion?: CarteMaplibre }).__carteGestion = c;
            }}
          />
        }
        panneau={panneau}
      />
    </ZoneGlisser>
  );
}
