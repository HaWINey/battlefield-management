"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.1) — mode TV : écran entier (portail dans <body>, au-dessus du menu du CRM),
 * lisible de loin, rafraîchi toutes les 30 s par GET /api/pap/motivation/tableau?vue=tv. Alterne la mesure affichée
 * (portes, RDV, ventes) toutes les 15 s. Écran gardé allumé (Wake Lock) quand le navigateur le permet.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { LIBELLES_MESURE, texteVictoire, type Mesure } from "@/lib/pap/motivation";
import type { TableauTv } from "@/lib/pap/motivation-donnees";
import { ClassementListe } from "./classement-liste";

const ROTATION: Mesure[] = ["PORTES", "RDV", "VENTES"];
const heure = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const quand = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export function ModeTv({ initial, nom }: { initial: TableauTv; nom: string }) {
  const [t, setT] = useState(initial);
  const [hors, setHors] = useState(false);
  const [indice, setIndice] = useState(0);
  const [monte, setMonte] = useState(false);

  useEffect(() => setMonte(true), []);
  useEffect(() => {
    const charger = () =>
      fetch("/api/pap/motivation/tableau?vue=tv", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d: TableauTv) => {
          setT(d);
          setHors(false);
        })
        .catch(() => setHors(true));
    const a = setInterval(charger, 30_000);
    const b = setInterval(() => setIndice((i) => (i + 1) % ROTATION.length), 15_000);
    return () => {
      clearInterval(a);
      clearInterval(b);
    };
  }, []);
  useEffect(() => {
    let verrou: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((v) => (verrou = v)).catch(() => undefined);
    return () => void verrou?.release().catch(() => undefined);
  }, []);

  const mesure = ROTATION[indice];
  const comp = t.competitions[0] ?? null;
  const ecran = (
    <div className="fixed inset-0 z-[200] flex flex-col overflow-hidden bg-neutral-950 [&_ol]:divide-neutral-800 p-6 text-neutral-50 lg:p-10" data-mode-tv="">
      <header className="flex items-baseline justify-between gap-6">
        <h1 className="text-3xl font-bold lg:text-5xl">{nom} · Porte-à-porte</h1>
        <div className="flex items-baseline gap-6 text-xl text-neutral-400 lg:text-2xl">
          {hors && <span className="text-amber-400">Hors ligne</span>}
          <span className="tabular-nums">Mis à jour {heure(t.genereLe)}</span>
          <button type="button" className="text-base underline" onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}>Plein écran</button>
          <Link href="/porte-a-porte/classements" className="text-base underline">Quitter</Link>
        </div>
      </header>
      <p className="mt-4 text-2xl font-semibold uppercase tracking-widest text-primary lg:text-3xl">{LIBELLES_MESURE[mesure]}</p>
      <div className="mt-4 grid min-h-0 flex-1 gap-8 lg:grid-cols-3">
        <section className="min-h-0 rounded-2xl bg-neutral-900 p-6">
          <h2 className="mb-3 text-2xl text-neutral-400 lg:text-3xl">Aujourd&apos;hui</h2>
          <ClassementListe grand lignes={t.jour.classements[mesure].slice(0, 6)} />
        </section>
        <section className="min-h-0 rounded-2xl bg-neutral-900 p-6">
          <h2 className="mb-3 text-2xl text-neutral-400 lg:text-3xl">Cette semaine</h2>
          <ClassementListe grand lignes={t.semaine.classements[mesure].slice(0, 6)} />
        </section>
        <div className="flex min-h-0 flex-col gap-8">
          {comp && (
            <section className="rounded-2xl bg-neutral-900 p-6">
              <h2 className="text-2xl font-semibold lg:text-3xl">🏁 {comp.nom}</h2>
              <p className="mb-2 text-xl text-neutral-400">{LIBELLES_MESURE[comp.mesure]}{comp.prix ? ` · 🎁 ${comp.prix}` : ""}</p>
              <ClassementListe grand lignes={comp.classement.slice(0, 3)} />
            </section>
          )}
          <section className="min-h-0 flex-1 overflow-hidden rounded-2xl bg-neutral-900 p-6">
            <h2 className="mb-3 text-2xl text-neutral-400 lg:text-3xl">Victoires</h2>
            {t.victoires.length ? (
              <ul className="space-y-3 text-2xl lg:text-3xl">
                {t.victoires.slice(0, comp ? 4 : 8).map((v) => (
                  <li key={v.id} className="flex items-baseline gap-3">
                    <span aria-hidden>{v.type === "VENTE" ? "🤝" : "📅"}</span>
                    <span className="flex-1">{texteVictoire(v)}</span>
                    <span className="shrink-0 text-lg text-neutral-500">{quand(v.le)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-2xl text-neutral-500">La prochaine victoire est à une porte d&apos;ici.</p>}
          </section>
        </div>
      </div>
    </div>
  );
  return monte ? createPortal(ecran, document.body) : null;
}
