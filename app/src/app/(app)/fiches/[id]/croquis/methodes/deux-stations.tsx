"use client";

/**
 * Assistant « Deux stations » (laser) — pas à pas, gros boutons. Plan mesures-reekon § 4.3, lot E.
 * Calcul : lib/fiches/methodes/deux-stations.ts. Branchement : integration/E.md.
 */

import { useMemo, useState } from "react";
import { AlertTriangle, ArrowLeftRight, Check, Keyboard, Plus, Spline, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { afficherEcart } from "@/lib/fiches/mesure-libre";
import {
  calculerDeuxStations, mursDeuxStations, nomObservation, type Cote, type IdStation, type RefObservation, type ReleveDeuxStations,
} from "@/lib/fiches/methodes/deux-stations";
import type { MurReleve, Point } from "@/lib/fiches/methodes/commun";
import { CadreMethode, GrosChiffre, PaveMethode, texteAire, texteMm, useConsommer, useMesuresRuban, type EntreeMesure, type PropsMethode } from "./commun";

export interface ResultatMethodeStations {
  /** Murs de la pièce (sens horaire, redressée sur les points cardinaux) : longueur mm + cap. */
  murs: MurReleve[];
  /** Coins (mm), premier coin à l'origine. */
  coins: Point[];
  aireMm2: number;
  /** Relevé brut, pour le garder en note ou le reprendre. */
  releve: ReleveDeuxStations;
  /** Mesures en surplus et plus grand écart (mm) : pour juger le relevé. */
  surplus: number;
  pireEcartMm: number;
}

type Cible =
  | { genre: "base" }
  | { genre: "stationC"; depuis: "A" | "B" }
  | { genre: "coin"; coin: number; station: IdStation }
  | { genre: "controle"; index: number };

const memeCible = (a: Cible | null, b: Cible | null) => JSON.stringify(a) === JSON.stringify(b);

function valeurDe(r: ReleveDeuxStations, c: Cible): number | null {
  if (c.genre === "base") return r.baseMm;
  if (c.genre === "stationC") return (c.depuis === "A" ? r.stationC?.depuisA : r.stationC?.depuisB) ?? null;
  if (c.genre === "coin") return r.coins[c.coin]?.distances[c.station] ?? null;
  const k = r.controles?.[c.index];
  return k && k.mm > 0 ? k.mm : null;
}

function poser(r: ReleveDeuxStations, c: Cible, mm: number): ReleveDeuxStations {
  if (c.genre === "base") return { ...r, baseMm: mm };
  if (c.genre === "stationC") {
    const s = r.stationC ?? { depuisA: null, depuisB: null, cote: "droite" as Cote };
    return { ...r, stationC: c.depuis === "A" ? { ...s, depuisA: mm } : { ...s, depuisB: mm } };
  }
  if (c.genre === "coin") {
    const coins = r.coins.slice();
    while (coins.length <= c.coin) coins.push({ distances: {} });
    coins[c.coin] = { ...coins[c.coin], distances: { ...coins[c.coin].distances, [c.station]: mm } };
    return { ...r, coins };
  }
  return { ...r, controles: (r.controles ?? []).map((k, i) => (i === c.index ? { ...k, mm } : k)) };
}

/** Prochaine mesure à prendre : A–B, la station C, puis coin par coin (A, B, C), puis un coin neuf. */
function prochaine(r: ReleveDeuxStations, avecC: boolean): Cible {
  if (!r.baseMm) return { genre: "base" };
  if (avecC && !r.stationC?.depuisA) return { genre: "stationC", depuis: "A" };
  if (avecC && !r.stationC?.depuisB) return { genre: "stationC", depuis: "B" };
  const stations: IdStation[] = avecC ? ["A", "B", "C"] : ["A", "B"];
  for (let i = 0; i < r.coins.length; i++) for (const s of stations) if (!r.coins[i].distances[s]) return { genre: "coin", coin: i, station: s };
  return { genre: "coin", coin: r.coins.length, station: "A" };
}

function libelle(c: Cible, r: ReleveDeuxStations): string {
  if (c.genre === "base") return "Distance A → B";
  if (c.genre === "stationC") return `Station C → ${c.depuis}`;
  if (c.genre === "coin") return `Coin ${c.coin + 1} depuis ${c.station}`;
  const k = r.controles?.[c.index];
  return k ? `Contrôle : coin ${k.de + 1} → coin ${k.a + 1}` : "Contrôle";
}

function cibleDeRef(ref: RefObservation): Cible {
  if (ref.genre === "base") return { genre: "base" };
  if (ref.genre === "stationC") return { genre: "stationC", depuis: ref.depuis };
  if (ref.genre === "coin") return { genre: "coin", coin: ref.coin, station: ref.station };
  return { genre: "controle", index: ref.index };
}

export function DeuxStations({ ruban, entree, unite = "pi-po", surPrise, surTermine, surFermer }: PropsMethode<ResultatMethodeStations>) {
  const [releve, setReleve] = useState<ReleveDeuxStations>({ baseMm: null, stationC: null, coins: [], controles: [] });
  const [avant, setAvant] = useState<ReleveDeuxStations[]>([]);
  const [avecC, setAvecC] = useState(false);
  const [choisie, setChoisie] = useState<Cible | null>(null);
  const [pave, setPave] = useState(false);
  const [controle, setControle] = useState<number[] | null>(null);
  const [recu, setRecu] = useState<{ texte: string; ok: boolean } | null>(null);

  const cible: Cible = choisie ?? prochaine(releve, avecC);
  const res = useMemo(() => calculerDeuxStations(releve), [releve]);
  const murs = useMemo(() => (res ? mursDeuxStations(res) : null), [res]);
  const ecoute = useMesuresRuban(Boolean(ruban?.actif) && !pave && controle === null, ruban?.uniteNue ?? "po");

  const appliquer = (mm: number, source: EntreeMesure["source"], texteBrut: string | null) => {
    if (!(mm > 0)) return;
    setAvant((a) => [...a.slice(-49), releve]);
    setReleve((r) => poser(r, cible, mm));
    surPrise?.({ mm, texteBrut, source, quoi: `Deux stations : ${libelle(cible, releve)}` });
    setRecu({ texte: texteMm(mm, unite), ok: true });
    setChoisie(null);
  };
  useConsommer([ecoute.derniere, entree], (e) => appliquer(e.mm, e.source, e.texteBrut));

  const annuler = () => {
    const a = avant[avant.length - 1];
    if (!a) return;
    setReleve(a);
    setAvant((x) => x.slice(0, -1));
    setChoisie(null);
    setRecu({ texte: "annulée", ok: true });
  };
  const changerCote = (i: number, cote: Cote) => {
    setAvant((a) => [...a.slice(-49), releve]);
    setReleve((r) => ({ ...r, coins: r.coins.map((c, k) => (k === i ? { ...c, cote } : c)) }));
  };
  const ajouterControle = (de: number, a: number) => {
    const index = (releve.controles ?? []).length;
    setReleve((r) => ({ ...r, controles: [...(r.controles ?? []), { de, a, mm: 0 }] }));
    setControle(null);
    setChoisie({ genre: "controle", index });
  };
  const retirerDernierCoin = () => {
    if (!releve.coins.length) return;
    const n = releve.coins.length - 1;
    setAvant((a) => [...a.slice(-49), releve]);
    setReleve((r) => ({ ...r, coins: r.coins.slice(0, -1), controles: (r.controles ?? []).filter((k) => k.de !== n && k.a !== n) }));
    setChoisie(null);
  };
  const terminer = () => {
    if (!res || !murs) return;
    surTermine({ murs: murs.murs, coins: murs.coins, aireMm2: murs.aireMm2, releve, surplus: res.surplus, pireEcartMm: res.pireEcart });
  };

  const coteManquante = releve.coins[0] && res?.coins[0] && !releve.coins[0].cote;
  const coinsPlaces = res ? res.coins.filter(Boolean).length : 0;
  const coinVise = cible.genre === "coin" ? cible.coin : null;
  const enAlerte = new Set<number>([
    ...(res?.avertissements.filter((a) => a.coin !== null && a.genre !== "incomplet").map((a) => a.coin!) ?? []),
  ]);
  const refSuspecte = res?.suspecte?.ref ?? null;
  const suspect = refSuspecte ? (refSuspecte.genre === "coin" ? refSuspecte.coin : null) : res?.coinDouteux ?? null;
  const texteCote = (c: Cote | null) => (c === "droite" ? "à droite" : c === "gauche" ? "à gauche" : "sur la ligne");

  return (
    <CadreMethode titre="Relevé par deux stations" sousTitre="Laser : deux points de base, chaque coin tiré depuis les deux" surFermer={surFermer}
      pied={
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-14 text-base" disabled={!avant.length} onClick={annuler} data-stations-annuler><Undo2 className="h-5 w-5" /> Annuler</Button>
          <Button type="button" className="h-14 text-base" disabled={!murs} onClick={terminer} data-stations-terminer>
            <Check className="h-5 w-5" /> {murs ? `Créer ${murs.murs.length} murs` : `${coinsPlaces} coin${coinsPlaces > 1 ? "s" : ""} placé${coinsPlaces > 1 ? "s" : ""}`}
          </Button>
        </div>
      }>
      {/* Cible en cours */}
      <div className="space-y-2 rounded-2xl border-2 border-primary p-3" data-stations-cible={JSON.stringify(cible)}>
        <p className="text-center text-2xl font-bold">{libelle(cible, releve)}</p>
        <p className="text-center text-sm text-muted-foreground">
          {cible.genre === "base" ? "Posez deux marques au sol (A et B), dans la pièce, d'où l'on voit les coins. Mesurez de A à B."
            : cible.genre === "stationC" ? "La station C vérifie tout le relevé : posez-la loin de la ligne A–B."
            : cible.genre === "coin" ? `Laser posé sur ${cible.station}, visez le coin ${cible.coin + 1}.`
            : "Mesurez entre ces deux coins (un mur au ruban, par exemple)."}
          {valeurDe(releve, cible) !== null && ` Déjà ${texteMm(valeurDe(releve, cible), unite)} : une nouvelle prise la remplace.`}
        </p>
        <GrosChiffre etiquette={ruban?.actif ? "Ruban" : "Dernière mesure"} valeur={ecoute.enCours || ecoute.refus || recu?.texte || "—"}
          ton={ecoute.refus ? "danger" : recu?.ok ? "ok" : "neutre"} detail={ecoute.refus ? "Mesure illisible : reprenez-la." : ruban?.actif ? "Appuyez sur le bouton du ruban." : undefined} />
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-14 text-base" onClick={() => setPave(true)} data-stations-pave><Keyboard className="h-5 w-5" /> Pavé</Button>
          <Button type="button" variant="outline" className="h-14 text-base" disabled={choisie === null} onClick={() => setChoisie(null)}>Reprendre la suite</Button>
        </div>
      </div>

      {/* Côté du premier coin */}
      {coteManquante && (
        <div className="space-y-2 rounded-xl border border-warning-bord bg-warning-doux p-3" data-stations-cote-premier>
          <p className="font-medium text-warning">Debout sur A, face à B : le coin 1 est à gauche ou à droite de la ligne ?</p>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-14 text-base" onClick={() => changerCote(0, "gauche")}>À gauche</Button>
            <Button type="button" variant="outline" className="h-14 text-base" onClick={() => changerCote(0, "droite")}>À droite</Button>
          </div>
        </div>
      )}

      {/* Schéma en direct */}
      {res && <Schema res={res} coinVise={coinVise} enAlerte={enAlerte} suspect={suspect} />}

      {/* Alertes */}
      {res?.suspecte && (
        <div className="flex items-start gap-2 rounded-xl border border-destructive-bord bg-destructive-doux p-3 text-destructive" data-stations-suspecte>
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="flex-1 space-y-2">
            <p className="font-medium">La {nomObservation(res.suspecte.ref)} ne concorde pas : {afficherEcart(Math.abs(res.suspecte.ecartMm), unite)} de {res.suspecte.ecartMm > 0 ? "trop" : "moins"}.</p>
            <Button type="button" variant="outline" className="h-14 w-full text-base" onClick={() => setChoisie(cibleDeRef(res.suspecte!.ref))}>Reprendre cette mesure</Button>
          </div>
        </div>
      )}
      {res && !res.suspecte && res.coinDouteux !== null && (
        <p className="rounded-xl border border-destructive-bord bg-destructive-doux p-3 font-medium text-destructive" data-stations-douteux>
          Les mesures du coin {res.coinDouteux + 1} ne concordent pas (jusqu&apos;à {afficherEcart(Math.round(res.pireEcart), unite)} d&apos;écart) : reprenez ses distances.
        </p>
      )}
      {res?.avertissements.filter((a) => a.genre !== "incomplet").map((a, i) => (
        <p key={i} className="flex items-start gap-2 rounded-xl border border-warning-bord bg-warning-doux p-3 text-sm font-medium text-warning" data-stations-avertissement={a.genre}>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {a.message}
        </p>
      ))}
      {res && res.surplus > 0 && !res.suspecte && res.coinDouteux === null && (
        <p className="rounded-xl border border-success-bord bg-success-doux p-3 text-sm font-medium text-success">✓ {res.surplus} mesure{res.surplus > 1 ? "s" : ""} de vérification : tout concorde (écart maximal {afficherEcart(Math.round(res.pireEcart), unite)}).</p>
      )}
      {murs && <p className="text-center text-sm text-muted-foreground" data-stations-aire>Plancher : {texteAire(murs.aireMm2)} · {murs.murs.length} murs</p>}

      {/* Stations et coins */}
      <ul className="divide-y rounded-xl border" data-stations-liste>
        <Ligne actif={memeCible(cible, { genre: "base" })} titre="Distance A → B" valeur={texteMm(releve.baseMm, unite)} surChoisir={() => setChoisie({ genre: "base" })} />
        {avecC && (["A", "B"] as const).map((d) => (
          <Ligne key={d} actif={memeCible(cible, { genre: "stationC", depuis: d })} titre={`Station C → ${d}`} valeur={texteMm(d === "A" ? releve.stationC?.depuisA : releve.stationC?.depuisB, unite)} surChoisir={() => setChoisie({ genre: "stationC", depuis: d })} />
        ))}
        {avecC && releve.stationC && (
          <li className="flex items-center gap-2 px-3 py-2">
            <span className="flex-1 text-sm">Station C, debout sur A face à B : {texteCote(releve.stationC.cote)}</span>
            <Button type="button" variant="outline" className="h-14" onClick={() => setReleve((r) => ({ ...r, stationC: r.stationC && { ...r.stationC, cote: r.stationC.cote === "droite" ? "gauche" : "droite" } }))}><ArrowLeftRight className="h-5 w-5" /> Côté</Button>
          </li>
        )}
        {releve.coins.map((c, i) => (
          <li key={i} className={cn("space-y-2 px-3 py-2", coinVise === i && "bg-primary/10")} data-stations-coin={i}>
            <div className="flex items-center gap-2">
              <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 font-bold", suspect === i ? "border-destructive text-destructive" : enAlerte.has(i) ? "border-warning text-warning" : "border-primary text-primary")}>{i + 1}</span>
              <span className="flex-1 text-sm text-muted-foreground">
                {res?.coins[i] ? `${texteCote(res.cotes[i])} de la ligne A → B${res.coteDeduite[i] ? " (déduit)" : ""}` : "pas encore placé"}
              </span>
              {res?.coins[i] && res.cotes[i] && (
                <Button type="button" variant="outline" className="h-14" data-stations-changer-cote={i} onClick={() => changerCote(i, res.cotes[i] === "droite" ? "gauche" : "droite")}>
                  <ArrowLeftRight className="h-5 w-5" /> Changer de côté
                </Button>
              )}
            </div>
            <div className={cn("grid gap-2", avecC ? "grid-cols-3" : "grid-cols-2")}>
              {(avecC ? (["A", "B", "C"] as const) : (["A", "B"] as const)).map((s) => (
                <button key={s} type="button" onClick={() => setChoisie({ genre: "coin", coin: i, station: s })}
                  className={cn("min-h-14 rounded-lg border px-2 text-left", memeCible(cible, { genre: "coin", coin: i, station: s }) ? "border-2 border-primary bg-primary/10" : "bg-card")}>
                  <span className="block text-xs text-muted-foreground">depuis {s}</span>
                  <span className={cn("text-lg font-semibold tabular-nums", !c.distances[s] && "text-warning")}>{c.distances[s] ? texteMm(c.distances[s], unite) : "à mesurer"}</span>
                </button>
              ))}
            </div>
          </li>
        ))}
        {(releve.controles ?? []).map((k, i) => (
          <Ligne key={`k${i}`} actif={memeCible(cible, { genre: "controle", index: i })} titre={`Contrôle : coin ${k.de + 1} → coin ${k.a + 1}`} valeur={k.mm > 0 ? texteMm(k.mm, unite) : "à mesurer"} surChoisir={() => setChoisie({ genre: "controle", index: i })} />
        ))}
      </ul>

      {/* Choix d'une distance de contrôle */}
      {controle !== null && (
        <div className="space-y-2 rounded-xl border p-3" data-stations-choix-controle>
          <p className="font-medium">{controle.length === 0 ? "Distance de contrôle : touchez le premier coin." : `Coin ${controle[0] + 1} → touchez l'autre coin.`}</p>
          <div className="grid grid-cols-4 gap-2">
            {res?.coins.map((p, i) => p && !controle.includes(i) && (
              <Button key={i} type="button" variant="outline" className="h-14 text-lg" onClick={() => (controle.length === 0 ? setControle([i]) : ajouterControle(controle[0], i))}>{i + 1}</Button>
            ))}
          </div>
          <Button type="button" variant="ghost" className="h-14 w-full" onClick={() => setControle(null)}><X className="h-5 w-5" /> Annuler</Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className="h-14 text-base" disabled={coinsPlaces < 2} onClick={() => setControle([])} data-stations-controle><Spline className="h-5 w-5" /> Distance de contrôle</Button>
        <Button type="button" variant="outline" className="h-14 text-base" onClick={() => setAvecC((x) => !x)} data-stations-station-c><Plus className="h-5 w-5" /> {avecC ? "Sans station C" : "Station C"}</Button>
        <Button type="button" variant="outline" className="col-span-2 h-14 text-base" disabled={!releve.coins.length} onClick={retirerDernierCoin}>Retirer le dernier coin</Button>
      </div>

      {pave && (
        <PaveMethode titre={libelle(cible, releve)} initialeMm={valeurDe(releve, cible)} unite={unite} surFermer={() => setPave(false)}
          surValider={(mm, source, texte) => { setPave(false); appliquer(mm, source, texte); }} />
      )}
    </CadreMethode>
  );
}

function Ligne({ actif, titre, valeur, surChoisir }: { actif: boolean; titre: string; valeur: string; surChoisir: () => void }) {
  return (
    <li>
      <button type="button" onClick={surChoisir} className={cn("flex min-h-14 w-full items-center justify-between gap-2 px-3 text-left", actif && "bg-primary/10")}>
        <span className="font-medium">{titre}</span>
        <span className={cn("text-lg font-semibold tabular-nums", valeur === "—" || valeur === "à mesurer" ? "text-warning" : "")}>{valeur === "—" ? "à mesurer" : valeur}</span>
      </button>
    </li>
  );
}

/** Schéma qui se construit : stations, ligne de base, coins numérotés, contour. */
function Schema({ res, coinVise, enAlerte, suspect }: { res: NonNullable<ReturnType<typeof calculerDeuxStations>>; coinVise: number | null; enAlerte: Set<number>; suspect: number | null }) {
  const stations = (Object.entries(res.stations) as [IdStation, Point][]);
  const pts: Point[] = [...stations.map(([, p]) => p), ...(res.coins.filter(Boolean) as Point[])];
  const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1])), maxY = Math.max(...pts.map((p) => p[1]));
  const taille = Math.max(maxX - minX, maxY - minY, 1000);
  const marge = taille * 0.12;
  const vb = `${minX - marge} ${minY - marge} ${maxX - minX + 2 * marge || 1} ${maxY - minY + 2 * marge || 1}`;
  const r = taille * 0.022, trait = taille * 0.006;
  const places = res.coins.map((p, i) => (p ? { p, i } : null)).filter((x): x is { p: Point; i: number } => x !== null);
  const A = res.stations.A!, B = res.stations.B!;
  return (
    <svg viewBox={vb} className="aspect-[4/3] w-full rounded-xl border bg-card" data-stations-schema>
      <line x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} className="stroke-muted-foreground" strokeWidth={trait} strokeDasharray={`${trait * 4} ${trait * 3}`} />
      {places.length >= 2 && (
        <polyline points={[...places, ...(res.complet ? [places[0]] : [])].map(({ p }) => `${p[0]},${p[1]}`).join(" ")} fill={res.complet ? "currentColor" : "none"} fillOpacity={0.06}
          className="stroke-foreground text-primary" strokeWidth={trait * 1.5} strokeLinejoin="round" />
      )}
      {places.map(({ p, i }) => (
        <g key={i} data-schema-coin={i}>
          <circle cx={p[0]} cy={p[1]} r={coinVise === i ? r * 1.5 : r}
            className={cn(suspect === i ? "fill-destructive" : enAlerte.has(i) ? "fill-warning" : coinVise === i ? "fill-primary" : "fill-foreground")} />
          <text x={p[0] + r * 1.4} y={p[1] - r * 1.2} fontSize={r * 2.6} className="fill-foreground font-bold">{i + 1}</text>
        </g>
      ))}
      {stations.map(([id, p]) => (
        <g key={id} data-schema-station={id}>
          <rect x={p[0] - r * 1.2} y={p[1] - r * 1.2} width={r * 2.4} height={r * 2.4} className="fill-primary" />
          <text x={p[0]} y={p[1] + r * 0.9} fontSize={r * 2.2} textAnchor="middle" className="fill-primary-foreground font-bold">{id}</text>
        </g>
      ))}
    </svg>
  );
}
