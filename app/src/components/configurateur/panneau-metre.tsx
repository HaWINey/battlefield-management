"use client";

/**
 * Panneau « Métré » de l'éditeur (équipe seulement, jamais sur la page du client) : quantités tirées de la 3D avec les
 * choix affichés, pertes de l'entreprise (modifiables), et « Créer / mettre à jour l'estimation » en deux temps
 * (aperçu des écarts, puis appliquer). L'estimation prend les choix REÇUS du client (sinon les choix par défaut).
 */

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { FiniCatalogueEntree } from "@/lib/configurateur-3d/materials/catalogue";
import { calculerMetre, CLES_PERTES, LIBELLES_PERTES, type Pertes } from "@/lib/configurateur-3d/metre";
import type { Choix, ConfigScene } from "@/lib/configurateur-3d/scene/schema";
import { estimationConfigurateurAction, pertesMetreAction } from "@/app/(app)/configurateurs/actions";

interface Props {
  id: string;
  scene: ConfigScene;
  catalogue: FiniCatalogueEntree[];
  choix: Choix;
  pertes: Pertes;
  aDossier: boolean;
}

type Apercu = {
  mode: "apercu" | "applique";
  source: { genre: "client" | "defaut"; libelle?: string | null; le?: string };
  estimation: { id: string; titre: string; lien: string } | null;
  creee: boolean;
  ecarts: { genre: string; texte: string }[];
  aRelier: string[];
  avertissements: string[];
  rienAChanger: boolean;
  application?: { faits?: string[]; erreurs?: string[]; calcul?: { options?: { titre: string; bloquants?: string[] }[] } };
};

const nb = (n: number) => n.toLocaleString("fr-CA", { maximumFractionDigits: 1 });

export function PanneauMetre(p: Props) {
  const [pertes, setPertes] = useState<Pertes>(p.pertes);
  const [reglage, setReglage] = useState(false);
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [nouvelle, setNouvelle] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const metre = useMemo(() => {
    try { return { ok: true as const, m: calculerMetre(p.scene, p.choix, p.catalogue, pertes) }; } catch (e) { return { ok: false as const, e: (e as Error).message }; }
  }, [p.scene, p.choix, p.catalogue, pertes]);

  const estimation = (appliquer: boolean) => demarrer(async () => {
    setErreur(null);
    const r = await estimationConfigurateurAction(p.id, { appliquer, nouvelle });
    if (!r.ok) { setErreur(r.error ?? "Erreur."); return; }
    setApercu(r as unknown as Apercu);
  });

  if (!metre.ok) return <p className="text-xs text-destructive">Métré impossible : {metre.e}</p>;
  const m = metre.m;
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">Pour l&apos;équipe seulement : jamais montré au client. Quantités de la 3D avec les choix affichés dans l&apos;onglet Options.</p>
      {/* liste en grille (panneau étroit) : pas de <table> fait à la main (socle de design, lot 5) */}
      <div className="text-xs" role="list">
        <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-2 pb-1 text-muted-foreground"><span>Poste</span><span className="text-right">Net</span><span className="text-right">Perte</span><span className="text-right">À commander</span></div>
        {m.lignes.map((l) => (
          <div key={l.cle} role="listitem" className="grid grid-cols-[1fr_auto_auto_auto] items-start gap-x-2 border-t py-1">
            <span>
              <span className="font-medium">{l.poste}</span>
              {l.fini && <span className="block text-muted-foreground">{l.fini.nom}{l.fini.details.length ? `, ${l.fini.details.join(", ")}` : ""}</span>}
              {l.note && <span className="block text-muted-foreground">{l.note}</span>}
            </span>
            <span className="whitespace-nowrap text-right">{nb(l.quantiteNette)} {l.unite}</span>
            <span className="whitespace-nowrap text-right">{l.perte ? `${nb(l.perte)} %` : "—"}</span>
            <span className="whitespace-nowrap text-right font-medium">{nb(l.quantiteCommande)} {l.unite}</span>
          </div>
        ))}
      </div>
      <section className="space-y-1">
        <h3 className="font-semibold">Caissons et façades</h3>
        <p className="text-xs">{m.facades.portes} porte(s){m.facades.portesVitrees ? ` dont ${m.facades.portesVitrees} vitrée(s)` : ""}, {m.facades.tiroirs} tiroir(s), {m.facades.poignees} poignée(s){m.facades.panneauxLaveVaisselle ? `, ${m.facades.panneauxLaveVaisselle} panneau(x) de lave-vaisselle` : ""}{m.facades.remplissages ? `, ${m.facades.remplissages} remplissage(s)` : ""}.</p>
        <ul className="text-xs">
          {m.caissons.map((c, i) => (
            <li key={i}>{c.nombre} × {c.type}{c.vitree ? " vitré" : ""} — {nb(c.largeur)} po de large, {nb(c.hauteur)} po de haut, {nb(c.profondeur)} po de profond</li>
          ))}
        </ul>
        {m.caissons.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs" data-export-ebeniste>
            <span className="text-muted-foreground">Liste des caissons (version signée, sinon la courante) :</span>
            <a className="text-primary hover:underline" href={`/api/configurateurs/${p.id}/caissons?format=pdf&variante=interne`} target="_blank" rel="noreferrer">PDF interne</a>
            <a className="text-primary hover:underline" href={`/api/configurateurs/${p.id}/caissons?format=pdf&variante=anonyme`} target="_blank" rel="noreferrer" title="Secteur seulement, aucune info du client">PDF pour l&apos;ébéniste</a>
            <a className="text-primary hover:underline" href={`/api/configurateurs/${p.id}/caissons?format=csv&variante=anonyme`}>CSV pour l&apos;ébéniste</a>
          </div>
        )}
      </section>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">Détail par mur et hypothèses</summary>
        <ul className="mt-1 space-y-0.5">
          {m.murs.map((w) => <li key={w.id}>{w.nom} ({nb(w.longueur)} po) : peinture {nb(w.peinture / 144)} pi², dosseret {nb(w.dosseret / 144)} pi²</li>)}
        </ul>
        <ul className="mt-2 list-disc pl-4">{m.hypotheses.map((h) => <li key={h}>{h}</li>)}</ul>
      </details>
      <section className="space-y-1">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Pertes de l&apos;entreprise</h3>
          <Button size="sm" variant="ghost" onClick={() => setReglage(!reglage)}>{reglage ? "Fermer" : "Modifier"}</Button>
        </div>
        {!reglage ? (
          <p className="text-xs text-muted-foreground">{CLES_PERTES.map((k) => `${LIBELLES_PERTES[k]} ${nb(pertes[k])} %`).join(" · ")}</p>
        ) : (
          <div className="space-y-1">
            {CLES_PERTES.map((k) => (
              <label key={k} className="flex items-center justify-between gap-2 text-xs">
                <span>{LIBELLES_PERTES[k]}</span>
                <span><input type="number" min={0} max={50} step={1} className="w-16 rounded border px-1 py-0.5 text-right" value={pertes[k]} onChange={(e) => setPertes({ ...pertes, [k]: Number(e.target.value) })} /> %</span>
              </label>
            ))}
            <Button size="sm" disabled={enCours} onClick={() => demarrer(async () => {
              const r = await pertesMetreAction(pertes);
              if (!r.ok) { setErreur(r.error ?? "Erreur."); return; }
              if (r.pertes) setPertes(r.pertes as Pertes);
              setReglage(false);
            })}>Enregistrer pour l&apos;entreprise</Button>
          </div>
        )}
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">Estimation</h3>
        <p className="text-xs text-muted-foreground">Choix reçus du client (sinon choix par défaut) et quantités du métré. Brouillon seulement ; rien n&apos;est envoyé au client.</p>
        {!p.aDossier && <p className="text-xs">Rattacher un lead ou un client pour créer l&apos;estimation.</p>}
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={nouvelle} onChange={(e) => { setNouvelle(e.target.checked); setApercu(null); }} /> Nouvelle estimation (même s&apos;il en existe une)</label>
        <Button size="sm" variant="outline" disabled={enCours} onClick={() => estimation(false)}>Créer / mettre à jour l&apos;estimation…</Button>
        {erreur && <p className="text-xs text-destructive">{erreur}</p>}
        {apercu && (
          <div className="space-y-2 rounded-md border p-2 text-xs">
            <p className="text-muted-foreground">
              {apercu.source.genre === "client" ? `Choix du client${apercu.source.libelle ? ` « ${apercu.source.libelle} »` : ""} du ${new Date(apercu.source.le!).toLocaleDateString("fr-CA")}` : "Choix par défaut (aucun choix reçu)"} ·{" "}
              {apercu.estimation ? <Link className="underline" href={apercu.estimation.lien}>{apercu.estimation.titre}</Link> : "nouvelle estimation (brouillon)"}
              {apercu.mode === "applique" ? (apercu.creee ? " · créée" : " · mise à jour") : ""}
            </p>
            {apercu.rienAChanger && apercu.mode === "apercu" ? <p>Rien à changer : l&apos;estimation suit déjà le configurateur.</p> : (
              <ul className="list-disc pl-4">{apercu.ecarts.filter((e) => e.genre !== "inchange").map((e, i) => <li key={i}>{e.texte}</li>)}</ul>
            )}
            {!!apercu.aRelier.length && (
              <div>
                <p className="font-medium">Finis à relier à un matériau du catalogue (lignes « à préciser ») :</p>
                <ul className="list-disc pl-4">{apercu.aRelier.map((t) => <li key={t}>{t}</li>)}</ul>
              </div>
            )}
            {!!apercu.avertissements.length && <ul className="list-disc pl-4 text-warning">{apercu.avertissements.map((t) => <li key={t}>{t}</li>)}</ul>}
            {apercu.mode === "applique" && !!apercu.application?.erreurs?.length && <ul className="list-disc pl-4 text-destructive">{apercu.application.erreurs.map((t) => <li key={t}>{t}</li>)}</ul>}
            {apercu.mode === "apercu" && !apercu.rienAChanger && <Button size="sm" disabled={enCours} onClick={() => estimation(true)}>Appliquer à l&apos;estimation</Button>}
          </div>
        )}
      </section>
    </div>
  );
}
