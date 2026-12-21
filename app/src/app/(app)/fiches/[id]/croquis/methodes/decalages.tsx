"use client";

/**
 * Assistant « Ligne de base + décalages » — mur courbe ou irrégulier. Plan mesures-reekon § 4.4, lot E.
 * Calcul : lib/fiches/methodes/decalages.ts. Branchement : integration/E.md.
 */

import { useMemo, useState } from "react";
import { ArrowLeftRight, Check, Keyboard, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { afficherEcart } from "@/lib/fiches/mesure-libre";
import {
  analyserDecalages, ecartSimplification, positionsRegulieres, problemeDecalages, segmentsEnMurs, simplifier, type Decalage,
} from "@/lib/fiches/methodes/decalages";
import type { MurReleve, Point } from "@/lib/fiches/methodes/commun";
import { CadreMethode, GrosChiffre, PaveMethode, texteAire, texteMm, useConsommer, useMesuresRuban, type EntreeMesure, type PropsMethode } from "./commun";

export interface MurPourDecalages {
  ref: string;
  /** Nom affiché (« 3. Façade »). */
  nom: string;
  /** Longueur mesurée du mur (corde), mm ; null = pas mesurée. */
  longueurMm: number | null;
  /** Cap du mur (capDuMur), degrés. */
  cap: number;
}

export type ResultatMethodeDecalages =
  /** Le mur devient courbe : longueur = corde, flèche signée (+ = bombé vers l'extérieur). */
  | { genre: "arc"; murRef: string; cordeMm: number; flecheMm: number; ecartMaxMm: number; aireMm2: number; profil: Point[] }
  /** Le mur devient une suite de murs droits (premier = le mur lui-même). */
  | { genre: "segments"; murRef: string; segments: MurReleve[]; ecartMaxMm: number; aireMm2: number; profil: Point[] };

/** Espacements proposés (mm) : 6, 12, 16 et 24 po. */
const PAS = [{ mm: 152, texte: '6"' }, { mm: 305, texte: '12"' }, { mm: 406, texte: '16"' }, { mm: 610, texte: '24"' }];
/** Tolérances de simplification (mm) : 1/8, 1/4, 1/2 et 1 po. */
const TOLERANCES = [{ mm: 3, texte: '1/8"' }, { mm: 6, texte: '1/4"' }, { mm: 13, texte: '1/2"' }, { mm: 25, texte: '1"' }];

type Cible = { genre: "ligne" } | { genre: "point"; index: number };

export function Decalages({ murs, murInitial, ruban, entree, unite = "pi-po", surPrise, surTermine, surFermer }: PropsMethode<ResultatMethodeDecalages> & { murs: MurPourDecalages[]; murInitial?: string | null }) {
  const [murRef, setMurRef] = useState<string | null>(murInitial && murs.some((m) => m.ref === murInitial) ? murInitial : null);
  const mur = murs.find((m) => m.ref === murRef) ?? null;
  const [ligneMm, setLigneMm] = useState<number | null>(mur?.longueurMm ?? null);
  const [pasMm, setPasMm] = useState(305);
  const [valeurs, setValeurs] = useState<(number | null)[]>([]);
  const [exterieur, setExterieur] = useState(true);
  const [choisie, setChoisie] = useState<Cible | null>(null);
  const [pave, setPave] = useState(false);
  const [avant, setAvant] = useState<{ ligneMm: number | null; valeurs: (number | null)[] }[]>([]);
  const [mode, setMode] = useState<"arc" | "segments">("arc");
  const [tolerance, setTolerance] = useState(6);

  const positions = useMemo(() => (ligneMm ? positionsRegulieres(ligneMm, pasMm) : []), [ligneMm, pasMm]);
  const prochaine: Cible = !ligneMm ? { genre: "ligne" } : { genre: "point", index: Math.max(0, positions.findIndex((_, i) => valeurs[i] == null)) };
  const cible = choisie ?? prochaine;
  const points: Decalage[] = positions.map((x, i) => ({ positionMm: x, decalageMm: valeurs[i] ?? NaN })).filter((p) => Number.isFinite(p.decalageMm));
  const bouts = positions.length > 0 && valeurs[0] != null && valeurs[positions.length - 1] != null;
  const probleme = points.length ? problemeDecalages(points) : null;
  const analyse = useMemo(() => analyserDecalages(points), [JSON.stringify(points)]); // eslint-disable-line react-hooks/exhaustive-deps
  const simplifie = useMemo(() => (analyse ? simplifier(analyse.profil, tolerance) : null), [analyse, tolerance]);
  const ecoute = useMesuresRuban(Boolean(ruban?.actif) && !pave && murRef !== null, ruban?.uniteNue ?? "po");

  const libelle = (c: Cible) => (c.genre === "ligne" ? "Longueur de la ligne de base" : `Décalage à ${texteMm(positions[c.index] ?? 0, unite)} du début`);
  const garder = () => setAvant((a) => [...a.slice(-49), { ligneMm, valeurs }]);
  const appliquer = (mm: number, source: EntreeMesure["source"], texteBrut: string | null) => {
    if (cible.genre === "ligne") {
      if (!(mm > 100)) return;
      garder();
      setLigneMm(mm);
      setValeurs([]);
    } else {
      if (!(mm >= 0)) return;
      garder();
      const v = exterieur ? mm : -mm;
      setValeurs((x) => { const n = x.slice(); n[cible.index] = v; return n; });
    }
    surPrise?.({ mm, texteBrut, source, quoi: `Décalages${mur ? ` (${mur.nom})` : ""} : ${libelle(cible)}` });
    setChoisie(null);
  };
  useConsommer([ecoute.derniere, entree], (e) => appliquer(e.mm, e.source, e.texteBrut));
  const annuler = () => {
    const a = avant[avant.length - 1];
    if (!a) return;
    setLigneMm(a.ligneMm); setValeurs(a.valeurs); setAvant((x) => x.slice(0, -1)); setChoisie(null);
  };
  const terminer = () => {
    if (!analyse || !mur) return;
    if (mode === "arc" && analyse.arc) {
      surTermine({ genre: "arc", murRef: mur.ref, cordeMm: analyse.arc.cordeMm, flecheMm: analyse.arc.flecheMm, ecartMaxMm: analyse.arc.ecartMaxMm, aireMm2: analyse.aireArcMm2, profil: analyse.profil });
    } else if (mode === "segments" && simplifie) {
      surTermine({ genre: "segments", murRef: mur.ref, segments: segmentsEnMurs(simplifie, mur.cap), ecartMaxMm: ecartSimplification(analyse.profil, simplifie), aireMm2: analyse.aireMm2, profil: analyse.profil });
    }
  };

  if (!mur) {
    return (
      <CadreMethode titre="Ligne de base + décalages" sousTitre="Mur courbe ou irrégulier" surFermer={surFermer}>
        <p className="font-medium">Quel mur relever ?</p>
        <div className="grid gap-2" data-decalages-murs>
          {murs.map((m) => (
            <Button key={m.ref} type="button" variant="outline" className="h-14 justify-between text-base" data-decalages-mur={m.ref}
              onClick={() => { setMurRef(m.ref); setLigneMm(m.longueurMm); setValeurs([]); }}>
              <span>{m.nom}</span><span className="tabular-nums text-muted-foreground">{texteMm(m.longueurMm, unite)}</span>
            </Button>
          ))}
        </div>
      </CadreMethode>
    );
  }

  const valeurCible = cible.genre === "ligne" ? ligneMm : valeurs[cible.index] ?? null;
  return (
    <CadreMethode titre={`Décalages : ${mur.nom}`} sousTitre="Ligne tendue d'un coin à l'autre, distance au mur tous les X po" surFermer={surFermer}
      pied={
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-14 text-base" disabled={!avant.length} onClick={annuler}><Undo2 className="h-5 w-5" /> Annuler</Button>
          <Button type="button" className="h-14 text-base" disabled={!analyse || !bouts || (mode === "arc" && !analyse.arc)} onClick={terminer} data-decalages-appliquer>
            <Check className="h-5 w-5" /> Appliquer au mur
          </Button>
        </div>
      }>
      <div className="space-y-2 rounded-2xl border-2 border-primary p-3" data-decalages-cible={cible.genre === "ligne" ? "ligne" : cible.index}>
        <p className="text-center text-2xl font-bold">{libelle(cible)}</p>
        <p className="text-center text-sm text-muted-foreground">
          {cible.genre === "ligne" ? "Tendez une ligne d'un coin du mur à l'autre (cordeau, laser au sol), puis mesurez-la."
            : "Mesurez à angle droit, de la ligne jusqu'au mur."}
          {valeurCible != null && ` Déjà ${texteMm(valeurCible, unite)}.`}
        </p>
        <GrosChiffre etiquette={ruban?.actif ? "Ruban" : "Mesure"} valeur={ecoute.enCours || ecoute.refus || texteMm(valeurCible, unite)} ton={ecoute.refus ? "danger" : "neutre"} />
        {cible.genre === "point" && (
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className={cn("h-14 text-base", exterieur && "border-2 border-primary")} onClick={() => setExterieur(true)} data-decalages-cote="exterieur">Mur derrière la ligne</Button>
            <Button type="button" variant="outline" className={cn("h-14 text-base", !exterieur && "border-2 border-primary")} onClick={() => setExterieur(false)} data-decalages-cote="piece"><ArrowLeftRight className="h-5 w-5" /> Mur côté pièce</Button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-14 text-base" onClick={() => setPave(true)}><Keyboard className="h-5 w-5" /> Pavé</Button>
          {cible.genre === "point"
            ? <Button type="button" variant="outline" className="h-14 text-base" onClick={() => appliquer(0, "DOIGT", "0")} data-decalages-zero>Touche la ligne (0)</Button>
            : <Button type="button" variant="outline" className="h-14 text-base" disabled={!mur.longueurMm} onClick={() => mur.longueurMm && appliquer(mur.longueurMm, "DOIGT", null)}>= longueur du mur</Button>}
        </div>
      </div>

      {ligneMm && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Un décalage tous les :</p>
          <div className="grid grid-cols-4 gap-2" data-decalages-pas>
            {PAS.map((p) => (
              <Button key={p.mm} type="button" variant="outline" className={cn("h-14 text-base", pasMm === p.mm && "border-2 border-primary bg-primary/10")}
                onClick={() => { if (pasMm !== p.mm) { garder(); setPasMm(p.mm); setValeurs([]); } }}>{p.texte}</Button>
            ))}
          </div>
        </div>
      )}

      {analyse && <Profil profil={analyse.profil} arc={mode === "arc" ? analyse.arc?.flecheMm ?? null : null} segments={mode === "segments" ? simplifie : null} />}
      {probleme && points.length > 0 && <p className="rounded-xl border border-warning-bord bg-warning-doux p-3 text-sm font-medium text-warning">{probleme}</p>}
      {analyse && !bouts && <p className="rounded-xl border border-warning-bord bg-warning-doux p-3 text-sm font-medium text-warning">Mesurez aussi les deux bouts de la ligne (0 si elle touche le coin).</p>}

      {analyse && (
        <div className="space-y-2 rounded-xl border p-3" data-decalages-resultat>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className={cn("h-14 text-base", mode === "arc" && "border-2 border-primary bg-primary/10")} onClick={() => setMode("arc")} data-decalages-mode="arc">Mur courbe (arc)</Button>
            <Button type="button" variant="outline" className={cn("h-14 text-base", mode === "segments" && "border-2 border-primary bg-primary/10")} onClick={() => setMode("segments")} data-decalages-mode="segments">Segments droits</Button>
          </div>
          {mode === "arc" && analyse.arc && (
            <dl className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">Corde</dt><dd className="font-semibold tabular-nums">{texteMm(Math.round(analyse.arc.cordeMm), unite)}</dd></div>
              <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">Flèche</dt><dd className="font-semibold tabular-nums">{analyse.arc.flecheMm < 0 ? "− " : ""}{texteMm(Math.round(Math.abs(analyse.arc.flecheMm)), unite)}</dd></div>
              <div className={cn("rounded-md border p-2", analyse.arc.ecartMaxMm > 13 && "border-warning-bord bg-warning-doux")}><dt className="text-xs text-muted-foreground">Écart maximal</dt><dd className="font-semibold tabular-nums">{afficherEcart(Math.round(analyse.arc.ecartMaxMm), unite)}</dd></div>
              <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">{analyse.aireArcMm2 >= 0 ? "Aire ajoutée" : "Aire retranchée"}</dt><dd className="font-semibold tabular-nums">{texteAire(Math.abs(analyse.aireArcMm2))}</dd></div>
              {analyse.arc.ecartMaxMm > 13 && <p className="col-span-2 text-sm text-warning">Le mur s&apos;écarte de l&apos;arc : « Segments droits » le suit mieux.</p>}
            </dl>
          )}
          {mode === "segments" && simplifie && (
            <>
              <p className="text-sm font-medium">Tolérance (écart permis entre le mur et les segments) :</p>
              <div className="grid grid-cols-4 gap-2">
                {TOLERANCES.map((t) => (
                  <Button key={t.mm} type="button" variant="outline" className={cn("h-14 text-base", tolerance === t.mm && "border-2 border-primary bg-primary/10")} onClick={() => setTolerance(t.mm)}>{t.texte}</Button>
                ))}
              </div>
              <dl className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">Segments</dt><dd className="font-semibold tabular-nums">{simplifie.length - 1}</dd></div>
                <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">Écart maximal</dt><dd className="font-semibold tabular-nums">{afficherEcart(Math.round(ecartSimplification(analyse.profil, simplifie)), unite)}</dd></div>
                <div className="rounded-md border p-2"><dt className="text-xs text-muted-foreground">{analyse.aireMm2 >= 0 ? "Aire ajoutée" : "Aire retranchée"}</dt><dd className="font-semibold tabular-nums">{texteAire(Math.abs(analyse.aireMm2))}</dd></div>
              </dl>
            </>
          )}
          <p className="text-xs text-muted-foreground">Longueur développée du mur : {texteMm(Math.round(analyse.longueurProfilMm), unite)} (plinthes, moulures).</p>
        </div>
      )}

      {positions.length > 0 && (
        <ul className="divide-y rounded-xl border" data-decalages-liste>
          {positions.map((x, i) => (
            <li key={i}>
              <button type="button" onClick={() => setChoisie({ genre: "point", index: i })}
                className={cn("flex min-h-14 w-full items-center justify-between px-3 text-left", cible.genre === "point" && cible.index === i && "bg-primary/10")}>
                <span>à {texteMm(x, unite)}{i === 0 ? " (début)" : i === positions.length - 1 ? " (fin)" : ""}</span>
                <span className={cn("text-lg font-semibold tabular-nums", valeurs[i] == null && "text-warning")}>
                  {valeurs[i] == null ? "à mesurer" : `${(valeurs[i] ?? 0) < 0 ? "côté pièce " : ""}${texteMm(valeurs[i], unite)}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {pave && (
        <PaveMethode titre={libelle(cible)} initialeMm={valeurCible == null ? null : Math.abs(valeurCible)} unite={unite} zeroPermis={cible.genre === "point"} surFermer={() => setPave(false)}
          surValider={(mm, source, texte) => { setPave(false); appliquer(mm, source, texte); }} />
      )}
    </CadreMethode>
  );
}

/** Profil relevé (échelle verticale exagérée), avec l'arc ou les segments retenus. */
function Profil({ profil, arc, segments }: { profil: Point[]; arc: number | null; segments: Point[] | null }) {
  const L = Math.max(1, profil[profil.length - 1][0] - profil[0][0]);
  const yMax = Math.max(20, ...profil.map((p) => Math.abs(p[1])), arc !== null ? Math.abs(arc) : 0);
  const X = (x: number) => 20 + ((x - profil[0][0]) / L) * 960;
  const Y = (y: number) => 150 - (y / yMax) * 120; // vers l'extérieur = vers le haut
  const pts = (l: Point[]) => l.map((p) => `${X(p[0])},${Y(p[1])}`).join(" ");
  const courbe: Point[] = [];
  if (arc !== null) {
    const E0 = profil[0], E1 = profil[profil.length - 1];
    for (let k = 0; k <= 40; k++) {
      const t = k / 40;
      // Arc échantillonné par sa flèche locale : s(t) = flèche × (1 − (2t − 1)²) en première approximation, assez pour un schéma.
      courbe.push([E0[0] + (E1[0] - E0[0]) * t, E0[1] + (E1[1] - E0[1]) * t + arc * (1 - (2 * t - 1) ** 2)]);
    }
  }
  return (
    <svg viewBox="0 0 1000 300" className="w-full rounded-xl border bg-card" data-decalages-profil>
      <line x1={X(profil[0][0])} y1={150} x2={X(profil[profil.length - 1][0])} y2={150} className="stroke-muted-foreground" strokeWidth={3} strokeDasharray="12 8" />
      <text x={20} y={290} fontSize={22} className="fill-muted-foreground">Ligne de base (pointillé) · extérieur vers le haut · hauteur exagérée</text>
      {courbe.length > 0 && <polyline points={pts(courbe)} fill="none" className="stroke-primary" strokeWidth={5} />}
      {segments && <polyline points={pts(segments)} fill="none" className="stroke-primary" strokeWidth={5} />}
      <polyline points={pts(profil)} fill="none" className="stroke-foreground" strokeWidth={2} />
      {profil.map((p, i) => <circle key={i} cx={X(p[0])} cy={Y(p[1])} r={7} className="fill-foreground" />)}
    </svg>
  );
}
