"use client";

import { useState } from "react";
import { Battery, Bluetooth, BluetoothOff, ChevronDown, Crosshair, Loader2, Pencil, RefreshCw, Trash2, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Encadre } from "@/components/ui/encadre";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { MESSAGE_ABSENT, type MesureRecue } from "@/lib/reekon/connexion";
import { hexLisible, type MesureReekon } from "@/lib/reekon/protocole";
import { LIBELLES_ETAT, decrireMesure, texteLame } from "./affichage";
import { commande, useOutilReekon } from "./use-outil-reekon";

const ETAPES: { titre: string; texte: string }[] = [
  { titre: "1. Mettre l'outil en mode APP", texte: "Sur le ruban : menu → BT MODE → App (pas Keyboard). En mode clavier, son nom finit par [HID] et il n'envoie rien en direct. Son micrologiciel doit être à jour (application REEKON)." },
  { titre: "2. Le réveiller", texte: "Appuyez sur une touche : il ne s'annonce que réveillé, environ 3 minutes après la dernière utilisation. Un seul appareil à la fois : fermez l'application REEKON ou BOLDR si elle est branchée." },
  { titre: "3. Brancher ici", texte: "Touchez « Brancher », choisissez l'outil dans la liste du navigateur. Aucun jumelage dans les réglages du téléphone n'est nécessaire." },
  { titre: "4. Mesurer", texte: "Les mesures gardées dans l'outil arrivent d'abord (« mémoire »), puis chaque mesure enregistrée arrive aussitôt (« en direct »)." },
];

const NAVIGATEURS =
  "Fonctionne dans Chrome ou Edge sur Android, Windows, Mac et Linux. Pas sur iPhone ni iPad : Apple ne donne pas le Bluetooth aux pages web (Safari, et Chrome sur iPhone qui est Safari en dessous). Sur iPad, gardez le mode clavier, ou essayez le navigateur Bluefy (App Store).";

interface Recue extends MesureRecue { cle: string }

/**
 * Écran d'essai « Bluetooth direct » : brancher l'outil, voir ce qu'il envoie, décodé et brut.
 * `surMesure` : pour que l'intégrateur journalise (ce composant n'écrit rien en base).
 */
export function EssaiDirect({ surMesure }: { surMesure?: (m: MesureReekon, r: MesureRecue) => void }) {
  const [recues, setRecues] = useState<Recue[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [nouveauNom, setNouveauNom] = useState("");
  const [occupe, setOccupe] = useState(false);
  const { outil, etat, infos, pile, lame, disponible, branche } = useOutilReekon({
    suivreLame: true,
    surMesure: (r) => {
      setRecues((l) => [{ ...r, cle: `${r.infos.identifiant}:${r.mesure.uuid}:${r.recueLe}` }, ...l].slice(0, 100));
      surMesure?.(r.mesure, r);
    },
  });

  const lancer = async (f: () => Promise<void> | void) => {
    setOccupe(true);
    setErreur(await commande(f));
    setOccupe(false);
  };

  const enCours = etat.etat === "recherche" || etat.etat === "connexion";
  const ton = etat.etat === "pret" ? "border-success-bord bg-success-doux" : etat.etat === "erreur" ? "border-destructive-bord bg-destructive-doux" : etat.etat === "synchro" || enCours ? "border-warning-bord bg-warning-doux" : "border-dashed";

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24" data-essai-direct>
      <h2 className="flex items-center gap-2 text-xl font-bold"><Bluetooth className="h-5 w-5 text-primary" /> Bluetooth direct (mode APP)</h2>

      {!disponible && (
        <Encadre ton="warning" titre="Ce navigateur ne parle pas Bluetooth">
          <p>{MESSAGE_ABSENT}</p>
        </Encadre>
      )}

      <div data-direct-etat={etat.etat} className={cn("space-y-3 rounded-2xl border-2 p-4", ton)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="flex items-center gap-2 text-lg font-semibold">
              {enCours || etat.etat === "synchro" ? <Loader2 className="h-5 w-5 animate-spin" /> : branche ? <Bluetooth className="h-5 w-5 text-success" /> : <BluetoothOff className="h-5 w-5 text-muted-foreground" />}
              {LIBELLES_ETAT[etat.etat]}
            </p>
            {etat.message && <p className="text-sm text-muted-foreground">{etat.message}</p>}
          </div>
          {pile !== null && (
            <p className={cn("flex items-center gap-1 text-base font-medium tabular-nums", pile <= 15 ? "text-destructive" : pile <= 30 ? "text-warning" : "text-muted-foreground")}>
              <Battery className="h-5 w-5" /> {pile} %
            </p>
          )}
        </div>

        {!branche ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="button" className="h-16 text-lg" data-direct-brancher disabled={!disponible || enCours || !outil} onClick={() => void lancer(() => outil?.brancher())}>
              <Bluetooth className="h-6 w-6" /> Brancher l&apos;outil
            </Button>
            {infos && (
              <Button type="button" variant="outline" className="h-16 text-lg" data-direct-rebrancher disabled={!disponible || enCours} onClick={() => void lancer(() => outil?.rebrancher())}>
                <RefreshCw className="h-6 w-6" /> Rebrancher {infos.nom ?? ""}
              </Button>
            )}
          </div>
        ) : (
          <div data-direct-lame className="rounded-xl border bg-background p-3 text-center">
            <p className="text-sm font-medium text-muted-foreground">Lame en direct</p>
            <p className="min-h-16 text-5xl font-bold leading-tight tabular-nums sm:text-6xl">{texteLame(lame)}</p>
          </div>
        )}

        {infos && (
          <dl data-direct-infos className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Outil</dt><dd className="font-medium">{infos.produit}</dd>
            <dt className="text-muted-foreground">Nom</dt><dd className="font-medium">{infos.nom ?? "—"}</dd>
            <dt className="text-muted-foreground">Micrologiciel</dt><dd className="font-medium">{infos.micrologiciel ?? "—"}</dd>
            <dt className="text-muted-foreground">Protocole</dt><dd className="font-medium">{infos.versionProtocole ?? "—"}</dd>
            <dt className="text-muted-foreground">Identifiant</dt>
            <dd className="break-all font-mono text-xs">{infos.identifiant}{infos.identifiantSource === "navigateur" && <span className="block font-sans text-muted-foreground">(donné par le navigateur : le numéro de l&apos;outil n&apos;a pas pu être lu)</span>}</dd>
          </dl>
        )}
      </div>

      {erreur && <Encadre ton="destructive" titre="Commande refusée">{erreur}</Encadre>}

      {branche && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-14 text-base" data-direct-laser disabled={occupe || infos?.typeAppareil === 2 || infos?.typeAppareil === 3} onClick={() => void lancer(() => outil?.laser("bascule"))}>
              <Crosshair className="h-5 w-5" /> Laser de marquage
            </Button>
            <Button type="button" variant="outline" className="h-14 text-base" data-direct-tout disabled={occupe} onClick={() => void lancer(() => outil?.toutRedemander())}>
              <RefreshCw className="h-5 w-5" /> Tout redemander
            </Button>
            <Button type="button" variant="outline" className="col-span-2 h-14 text-base" data-direct-debrancher onClick={() => outil?.debrancher()}>
              <Unplug className="h-5 w-5" /> Débrancher
            </Button>
          </div>
          {infos?.typeAppareil !== 1 && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const n = nouveauNom; void lancer(async () => { await outil?.renommer(n); setNouveauNom(""); }); }}>
              <Input value={nouveauNom} onChange={(e) => setNouveauNom(e.target.value)} maxLength={16} placeholder="Nouveau nom (16 caractères au plus)" className="h-14 text-base" data-direct-nom />
              <Button type="submit" variant="outline" className="h-14 shrink-0 text-base" disabled={occupe || !nouveauNom.trim()}><Pencil className="h-5 w-5" /> Renommer</Button>
            </form>
          )}
          <p className="text-sm text-muted-foreground">« Tout redemander » renvoie toute la mémoire de l&apos;outil ; les mesures déjà reçues ne sont pas répétées.</p>
        </div>
      )}

      {recues.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="font-semibold">Mesures reçues ({recues.length})</p>
            <Button type="button" variant="outline" className="h-11" onClick={() => setRecues([])}><Trash2 className="h-4 w-4" /> Vider</Button>
          </div>
          <ul className="divide-y rounded-lg border" data-direct-liste>
            {recues.map((r) => <LigneMesure key={r.cle} r={r} />)}
          </ul>
        </div>
      )}

      <ol className="space-y-2">
        {ETAPES.map((e) => (
          <li key={e.titre} className="rounded-lg border p-3"><p className="font-semibold">{e.titre}</p><p className="text-sm text-muted-foreground">{e.texte}</p></li>
        ))}
      </ol>
      <div className="rounded-lg border p-3">
        <p className="font-semibold">Quels appareils ?</p>
        <p className="text-sm text-muted-foreground">{NAVIGATEURS}</p>
      </div>
    </div>
  );
}

function LigneMesure({ r }: { r: Recue }) {
  const [ouvert, setOuvert] = useState(false);
  const l = decrireMesure(r.mesure);
  return (
    <li className="px-3 py-2" data-direct-mesure={r.mesure.genre}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{l.genre} · {l.etiquette}</p>
          <p className="text-xl font-bold tabular-nums">{l.principal}</p>
          {l.details.map((d) => <p key={d} className="text-sm text-muted-foreground">{d}</p>)}
        </div>
        <div className="shrink-0 text-right text-xs">
          <span className={cn("inline-block rounded-full px-2 py-0.5 font-medium", r.enDirect ? "bg-success-doux text-success" : "bg-muted text-muted-foreground")}>{r.enDirect ? "en direct" : "mémoire"}</span>
          <span className="mt-1 block text-muted-foreground">{l.source} · {l.reference}</span>
          <span className="block text-muted-foreground">{new Date(r.recueLe).toLocaleTimeString("fr-CA")}</span>
        </div>
      </div>
      <button type="button" className="mt-1 inline-flex h-11 items-center gap-1 text-sm text-primary" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)}>
        <ChevronDown className={cn("h-4 w-4 transition-transform", ouvert && "rotate-180")} /> Trame brute (opcode {r.mesure.opcode})
      </button>
      {ouvert && <pre className="mt-1 overflow-x-auto rounded bg-muted p-2 font-mono text-xs">{hexLisible(r.mesure.brutHex)}</pre>}
    </li>
  );
}

