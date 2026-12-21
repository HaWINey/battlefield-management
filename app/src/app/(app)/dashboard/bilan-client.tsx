"use client";

/**
 * Bloc « Bilan » du tableau de bord (2026-12-08) : le bilan du funnel trié pour décider vite (lib/tableau-bord/bilan.ts,
 * même contenu que l'outil MCP `bilan_funnel`). Chaque ligne : nom · raison courte · badges · actions en icônes.
 * Les actions réutilisent celles du CRM (moveLeadStage, noterAppelSansReponse, createTodo, annulerBrouillon,
 * classerRefuseesLeadsPerdus) ; une soumission s'envoie depuis sa page (même circuit qu'aujourd'hui). Rien n'est envoyé
 * au client depuis ce bloc. Mise à jour optimiste : la ligne disparaît, revient si l'action échoue.
 * L4-07 : bouton « Commencer la file (N) » en tête des onglets Urgent et À appeler → /file (un lead à la fois).
 * L4-08 : pastille « ⏱ N min sans appel » sur les nouveaux leads pas encore appelés (minutes ouvrables, rouge dès 5).
 */
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import type { LeadStage } from "@prisma/client";
import {
  AlarmClock, ArrowRight, Check, ChevronDown, Clock, Eye, FileText, Flame, ListOrdered, MessageSquare, Phone, PhoneMissed, Receipt, TriangleAlert, UserX, Wrench, HardHat,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { Badge, BilanFunnel, Item, MenageGroupe } from "@/lib/tableau-bord/bilan";
import { moveLeadStage, noterAppelSansReponse } from "@/app/(app)/leads/actions";
import { ChoixPerdu } from "@/app/(app)/leads/choix-perdu";
import { ChoixRappel } from "@/app/(app)/leads/choix-rappel";
import { createTodo } from "@/app/(app)/taches/actions";
import { annulerBrouillon } from "@/app/(app)/devis/actions";
import { classerRefuseesLeadsPerdus } from "@/app/(app)/devis/a-signer/actions";
import { setTodoStatus } from "@/app/(app)/taches/actions";
import { reporterADemain } from "./journee-actions";
import { extraireFile } from "@/lib/tableau-bord/file";
import { PastilleChrono } from "@/app/(app)/file/file-client";

const VISIBLES = 8;
const ETAPES_MENU: [LeadStage, string][] = [
  ["CONTACTE", "Contacté"], ["APPEL_SANS_REPONSE", "Appelé, pas répondu"], ["SOUMISSION_A_FAIRE", "Soumission à faire"],
  ["EN_ATTENTE", "En attente"], ["PAS_SUR", "Pas sûr"], ["PLUS_TARD", "Plus tard"],
];
const LIBELLE_BADGE: Record<Badge, string> = {
  lead_paye: "lead payé", gros_budget: "gros budget", chaude: "chaude", jamais_ouverte: "jamais ouverte", decision: "décision", expire_bientot: "expire",
};
const TON_BADGE: Record<Badge, string> = {
  lead_paye: "bg-destructive text-destructive-foreground", gros_budget: "bg-primary/15 text-primary", chaude: "bg-destructive/15 text-destructive",
  jamais_ouverte: "bg-muted text-muted-foreground", decision: "bg-muted text-foreground", expire_bientot: "bg-destructive/15 text-destructive",
};

const lienTel = (t?: string) => (t ? `tel:${t.replace(/[^\d+]/g, "")}` : null);
const jourDans = (j: number) => { const d = new Date(Date.now() + j * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

type Resultat = { ok: boolean; error?: string };

/** Ligne retirée tout de suite, remise si l'action échoue. */
function useRetrait() {
  const [caches, setCaches] = useState<Set<string>>(new Set());
  const [, start] = useTransition();
  const retirer = (id: string, faire: () => Promise<Resultat>, message: string) => {
    setCaches((s) => new Set(s).add(id));
    start(async () => {
      try {
        const r = await faire();
        if (!r.ok) throw new Error(r.error ?? "Action impossible.");
        toast.success(message);
      } catch (e) {
        setCaches((s) => { const n = new Set(s); n.delete(id); return n; });
        toast.error((e as Error).message);
      }
    });
  };
  return { caches, retirer };
}

type CleOnglet = "urgent" | "aContacter" | "soumissionsAFaire" | "soumissionsChaudes";
/** Ordre du travail : ce qui brûle, appeler, préparer la soumission, la faire signer. */
const ONGLETS: { cle: CleOnglet; titre: string; icone: React.ReactNode; vide: string }[] = [
  { cle: "urgent", titre: "Urgent", icone: <TriangleAlert className="h-4 w-4" />, vide: "Rien d'urgent." },
  { cle: "aContacter", titre: "À appeler", icone: <Phone className="h-4 w-4" />, vide: "Personne à appeler." },
  { cle: "soumissionsAFaire", titre: "Soumissions à faire", icone: <FileText className="h-4 w-4" />, vide: "Aucune soumission à préparer." },
  { cle: "soumissionsChaudes", titre: "À faire signer", icone: <Flame className="h-4 w-4" />, vide: "Aucune soumission en attente de signature." },
];

/** Ligne « N reçus à valider » (scanner de factures, lib/scan/avis-regles.ts `ligneRecusAValider`) : lien vers /scanner. */
export function LigneRecusAValider({ ligne, className, icone }: { ligne: { texte: string; href: string }; className?: string; icone?: React.ReactNode }) {
  return (
    <Link href={ligne.href} className={cn("flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-muted/50", className)}>
      {icone ?? <Receipt className="h-4 w-4 shrink-0 text-primary" />}
      <span className="min-w-0 flex-1 font-medium">{ligne.texte}</span>
      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
    </Link>
  );
}

/** Ligne « N projets en rouge » (santé des projets, lib/projects/sante-liste.ts `ligneProjetsRouges`) : liste filtrée. */
export function LigneProjetsRouges({ ligne, className }: { ligne: { texte: string; href: string }; className?: string }) {
  return <LigneRecusAValider ligne={ligne} className={className} icone={<HardHat className="h-4 w-4 shrink-0 text-destructive" />} />;
}

/**
 * « À faire » (refonte du 2026-12-11) : les 4 listes du bilan en onglets, une seule visible à la fois.
 * Remplace les 4 compteurs, la liste « Maintenant » et les 4 boîtes du bilan, qui montraient les mêmes clients 3 fois.
 */
export function AFaireBloc({ bilan, recus = null, rouges = null }: { bilan: BilanFunnel; recus?: { texte: string; href: string } | null; rouges?: { texte: string; href: string } | null }) {
  const { caches, retirer } = useRetrait();
  const [perdu, setPerdu] = useState<Item | null>(null);
  const [rappelEtape, setRappelEtape] = useState<{ item: Item; stage: LeadStage } | null>(null);
  const restants = (c: CleOnglet) => bilan[c].filter((i) => !caches.has(i.id));
  const [onglet, setOnglet] = useState<CleOnglet>(() => ONGLETS.find((o) => bilan[o.cle].length)?.cle ?? "urgent");
  const urgents = restants("urgent").length + restants("soumissionsChaudes").length;

  // Compteur dans l'onglet du navigateur
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\)\s*/, "");
    document.title = urgents ? `(${urgents}) ${base}` : base;
    return () => { document.title = base; };
  }, [urgents]);

  const changerEtape = (it: Item, stage: LeadStage) => {
    if (!it.leadId) return;
    if (stage === "PAS_SUR" || stage === "PLUS_TARD") { setRappelEtape({ item: it, stage }); return; }
    retirer(it.id, () => moveLeadStage(it.leadId!, stage), `${it.titre} : ${ETAPES_MENU.find(([s]) => s === stage)?.[1]}`);
  };
  const rappel = (it: Item, jours: number) => {
    if (!it.leadId) return;
    const fd = new FormData();
    fd.set("titre", `📞 Rappeler ${it.titre}`);
    fd.set("echeance", `${jourDans(jours)}T09:00:00-05:00`);
    fd.set("leadId", it.leadId);
    fd.set("priorite", "NORMALE");
    retirer(it.id, () => createTodo(fd), `Rappel dans ${jours === 7 ? "1 semaine" : `${jours} j`} : ${it.titre}`);
  };
  const sansReponse = (it: Item) => it.leadId && retirer(it.id, () => noterAppelSansReponse(it.leadId!), `Appel sans réponse noté : ${it.titre}`);
  const fait = (it: Item) => it.todoId && retirer(it.id, () => setTodoStatus(it.todoId!, "FAIT") as Promise<Resultat>, "Marqué fait.");
  const demain = (it: Item) => it.todoId && retirer(it.id, () => reporterADemain(it.todoId!), "Reporté à demain.");

  const actions = { changerEtape, rappel, sansReponse, fait, demain, perdu: (it: Item) => setPerdu(it) };
  const actif = ONGLETS.find((o) => o.cle === onglet)!;

  return (
    <section aria-label="À faire" className="min-w-0 rounded-xl border bg-card">
      <div role="tablist" aria-label="Listes à faire" className="grid grid-cols-2 gap-1 border-b p-1.5 sm:grid-cols-4">
        {ONGLETS.map((o) => {
          const n = restants(o.cle).length;
          const choisi = o.cle === onglet;
          const rouge = n > 0 && (o.cle === "urgent" || o.cle === "soumissionsChaudes");
          return (
            <button key={o.cle} type="button" role="tab" aria-selected={choisi} onClick={() => setOnglet(o.cle)}
              className={cn("flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                choisi ? "bg-muted font-semibold text-foreground" : "text-muted-foreground hover:bg-muted/50 hover:text-foreground")}>
              <span className={cn(rouge ? "text-destructive" : choisi ? "text-primary" : "")}>{o.icone}</span>
              <span className="min-w-0 flex-1 truncate">{o.titre}</span>
              <span className={cn("rounded-full px-2 text-xs font-semibold tabular-nums", rouge ? "bg-destructive text-destructive-foreground" : n ? "bg-background text-foreground" : "text-muted-foreground")}>{n}</span>
            </button>
          );
        })}
      </div>
      {recus && <LigneRecusAValider ligne={recus} className="m-2" />}
      {rouges && <LigneProjetsRouges ligne={rouges} className="m-2" />}
      {(onglet === "urgent" || onglet === "aContacter") && <BoutonFile liste={onglet} vue={bilan.vue} nombre={extraireFile({ urgent: restants("urgent"), aContacter: restants("aContacter") }, onglet).length} />}
      <Liste key={onglet} items={restants(onglet)} vide={actif.vide} actions={actions} />

      <ChoixPerdu ouvert={!!perdu} nom={perdu?.titre} onAnnuler={() => setPerdu(null)}
        onConfirmer={(p) => { const it = perdu!; setPerdu(null); retirer(it.id, () => moveLeadStage(it.leadId!, "PERDU", { perdu: p }), `${it.titre} : perdu`); }} />
      <ChoixRappel stage={rappelEtape?.stage ?? null} nom={rappelEtape?.item.titre} onAnnuler={() => setRappelEtape(null)}
        onConfirmer={(date) => { const x = rappelEtape!; setRappelEtape(null); retirer(x.item.id, () => moveLeadStage(x.item.leadId!, x.stage, { rappelLe: date }), `${x.item.titre} : rappel le ${date}`); }} />
    </section>
  );
}

/** L4-07 : ouvre la file du jour sur la liste de l'onglet (même vue). */
function BoutonFile({ liste, vue, nombre }: { liste: "urgent" | "aContacter"; vue: BilanFunnel["vue"]; nombre: number }) {
  if (!nombre) return null;
  return (
    <div className="flex justify-end px-3 pt-2">
      <Button asChild size="sm">
        <Link href={`/file?liste=${liste}&vue=${vue}`}><ListOrdered className="mr-1.5 h-4 w-4" /> Commencer la file ({nombre})</Link>
      </Button>
    </div>
  );
}

interface ActionsLigne {
  changerEtape: (it: Item, s: LeadStage) => void;
  rappel: (it: Item, jours: number) => void;
  sansReponse: (it: Item) => void;
  fait: (it: Item) => void;
  demain: (it: Item) => void;
  perdu: (it: Item) => void;
}

function Liste({ items, vide, actions }: { items: Item[]; vide: string; actions: ActionsLigne }) {
  const [tout, setTout] = useState(false);
  const montres = tout ? items : items.slice(0, VISIBLES);
  // groupes dans l'ordre d'arrivée (le serveur trie déjà)
  const groupes: [string | undefined, Item[]][] = [];
  for (const it of montres) {
    const g = groupes.find(([k]) => k === it.groupe);
    if (g) g[1].push(it); else groupes.push([it.groupe, [it]]);
  }
  return (
    <div role="tabpanel" className="px-2 pb-2 sm:px-3">
      {!items.length ? (
        <p className="py-10 text-center text-sm text-muted-foreground">{vide}</p>
      ) : (
        groupes.map(([g, its]) => (
          <div key={g ?? "_"}>
            {g && <p className="px-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</p>}
            <ul className="divide-y">{its.map((it) => <Ligne key={it.id} it={it} actions={actions} />)}</ul>
          </div>
        ))
      )}
      {items.length > VISIBLES && (
        <button type="button" onClick={() => setTout(!tout)} className="mt-1 w-full rounded-md py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
          {tout ? "Voir moins" : `Voir tout (${items.length})`}
        </button>
      )}
    </div>
  );
}

function Icone({ href, titre, children, externe }: { href: string; titre: string; children: React.ReactNode; externe?: boolean }) {
  const cls = "inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground";
  return externe ? <a href={href} className={cls} title={titre} aria-label={titre}>{children}</a> : <Link href={href} className={cls} title={titre} aria-label={titre}>{children}</Link>;
}

function Ligne({ it, actions }: { it: Item; actions: ActionsLigne }) {
  const tel = lienTel(it.telephone);
  const a = new Set(it.actions);
  const choixCls = "h-9 rounded-md border bg-background px-1.5 text-xs text-muted-foreground";
  return (
    <li className="flex min-w-0 flex-col gap-1 px-1 py-2.5 sm:flex-row sm:items-center sm:gap-3">
      <div className="w-full min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Link href={it.href} className="truncate text-sm font-medium hover:underline">{it.titre}</Link>
          {it.badges?.map((b) => <span key={b} className={cn("rounded px-1.5 py-px text-2xs font-semibold uppercase tracking-wide", TON_BADGE[b])}>{LIBELLE_BADGE[b]}</span>)}
          {it.chronoAppel && <PastilleChrono minutes={it.chronoAppel.minutes} enRetard={it.chronoAppel.enRetard} />}
        </div>
        <p className="line-clamp-2 text-xs text-muted-foreground sm:truncate" title={it.pourquoi}>{it.pourquoi}</p>
      </div>
      <div className="-ml-2 flex shrink-0 flex-wrap items-center gap-0.5 sm:ml-0">
        {a.has("appeler") && tel && <Icone href={tel} titre="Appeler" externe><Phone className="h-4 w-4" /></Icone>}
        {a.has("texto") && it.leadId && <Icone href={`/leads/${it.leadId}?onglet=conversation`} titre="Texto"><MessageSquare className="h-4 w-4" /></Icone>}
        {a.has("soumission") && it.quoteId && <Icone href={`/devis/${it.quoteId}`} titre="Voir la soumission (aperçu, renvoyer le lien)"><FileText className="h-4 w-4" /></Icone>}
        {a.has("fiche") && <Icone href={it.href} titre="Ouvrir la fiche"><Eye className="h-4 w-4" /></Icone>}
        {a.has("sans_reponse") && it.leadId && (
          <button type="button" onClick={() => actions.sansReponse(it)} title="Appel sans réponse" aria-label="Appel sans réponse"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"><PhoneMissed className="h-4 w-4" /></button>
        )}
        {a.has("rappel") && it.leadId && (
          <label className="relative inline-flex" title="Rappel dans…">
            <span className="sr-only">Rappel dans…</span>
            <AlarmClock className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <select className={cn(choixCls, "w-9 appearance-none pl-7 text-transparent")} value="" onChange={(e) => { const j = Number(e.target.value); if (j) actions.rappel(it, j); }}>
              <option value="">Rappel dans…</option>
              <option value="1">1 jour</option>
              <option value="3">3 jours</option>
              <option value="7">1 semaine</option>
            </select>
          </label>
        )}
        {a.has("etape") && it.leadId && (
          <select aria-label="Changer l'étape" className={choixCls} value="" onChange={(e) => e.target.value && actions.changerEtape(it, e.target.value as LeadStage)}>
            <option value="">Étape…</option>
            {ETAPES_MENU.map(([s, l]) => <option key={s} value={s}>{l}</option>)}
          </select>
        )}
        {a.has("demain") && it.todoId && (
          <button type="button" onClick={() => actions.demain(it)} title="Reporter à demain" aria-label="Reporter à demain"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"><Clock className="h-4 w-4" /></button>
        )}
        {a.has("fait") && it.todoId && (
          <button type="button" onClick={() => actions.fait(it)} title="Fait" aria-label="Marquer fait"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary"><Check className="h-4 w-4" /></button>
        )}
        {a.has("perdu") && it.leadId && (
          <button type="button" onClick={() => actions.perdu(it)} title="Classer perdu (raison obligatoire)" aria-label="Classer perdu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><UserX className="h-4 w-4" /></button>
        )}
      </div>
    </li>
  );
}

export function Entonnoir({ funnel }: { funnel: BilanFunnel["funnel"] }) {
  const max = Math.max(1, funnel.marches[0]?.nombre ?? 1);
  const params = useSearchParams();
  const lien = (j: number) => { const p = new URLSearchParams(params?.toString() ?? ""); p.set("jours", String(j)); return `?${p.toString()}`; };
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Entonnoir · {funnel.jours} jours</h3>
        <nav aria-label="Période" className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
          {[30, 90, 180].map((j) => (
            <Link key={j} href={lien(j)} scroll={false}
              aria-current={funnel.jours === j ? "page" : undefined}
              className={cn("rounded-md px-2.5 py-1", funnel.jours === j ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}>{j} j</Link>
          ))}
        </nav>
      </div>
      <ol className="mt-3 space-y-1.5">
        {funnel.marches.map((m) => (
          <li key={m.cle} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-2 text-xs">
            <span className="truncate text-muted-foreground">{m.libelle}</span>
            <span className="h-2.5 rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${(m.nombre / max) * 100}%` }} /></span>
            <span className="w-20 text-right tabular-nums">{m.nombre}{m.pctDeLaPrecedente != null && <span className="text-muted-foreground"> · {Math.round(m.pctDeLaPrecedente)} %</span>}</span>
          </li>
        ))}
      </ol>
      {funnel.insights.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t pt-3 text-sm">
          {funnel.insights.map((i) => (
            <li key={i.texte} className={cn("flex gap-2", i.ton === "alerte" && "text-destructive", i.ton === "bon" && "text-primary")}>
              <span aria-hidden>{i.ton === "alerte" ? "▲" : i.ton === "bon" ? "★" : "•"}</span>{i.texte}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {funnel.total} leads reçus{funnel.bidonExclus ? `, ${funnel.bidonExclus} bidon exclus` : ""}. <Link href="/leads/entonnoir" className="underline">Détail</Link>
      </p>
    </div>
  );
}

export function Menage({ groupes }: { groupes: MenageGroupe[] }) {
  const [faits, setFaits] = useState<Set<string>>(new Set());
  const [apercu, setApercu] = useState<MenageGroupe | null>(null);
  const [enCours, start] = useTransition();
  const restants = groupes.filter((g) => !faits.has(g.cle));
  const total = restants.reduce((n, g) => n + g.nombre, 0);

  const corriger = (g: MenageGroupe) => start(async () => {
    let ok = 0, ko = 0;
    const un = async (f: () => Promise<Resultat>) => { try { (await f()).ok ? ok++ : ko++; } catch { ko++; } };
    if (g.cle === "envoyees_perdus") await un(() => classerRefuseesLeadsPerdus() as Promise<Resultat>);
    else for (const e of g.elements) {
      if (g.cle === "bidon") await un(() => moveLeadStage(e.id, "PERDU", { perdu: { raison: "Autre", note: "Lead non valide : sollicitation ou essai (ménage du bilan)" } }));
      else if (g.cle === "soumission_sans_envoi" || g.cle === "rdv_passe") await un(() => moveLeadStage(e.id, "SOUMISSION_A_FAIRE"));
      else if (g.cle === "brouillons") await un(() => annulerBrouillon(e.id));
    }
    setApercu(null);
    if (ko) toast.error(`${ok} corrigé${ok > 1 ? "s" : ""}, ${ko} en échec.`);
    else { toast.success(`${g.titre} : corrigé.`); setFaits((s) => new Set(s).add(g.cle)); }
  });

  return (
    <details className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold">
        <Wrench className="h-4 w-4 text-muted-foreground" /> Ménage
        <span className="rounded-full bg-muted px-2 text-xs">{total}</span>
        <span className="text-xs font-normal text-muted-foreground">données qui faussent les chiffres</span>
        <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t p-3">
        {!restants.length && <p className="py-3 text-center text-sm text-muted-foreground">Rien à nettoyer.</p>}
        {restants.map((g) => (
          <div key={g.cle} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">{g.titre} <span className="text-muted-foreground">({g.nombre})</span></p>
              {g.correction?.lien ? (
                <Button asChild size="sm" variant="outline"><Link href={g.correction.lien}>{g.correction.libelle}</Link></Button>
              ) : g.correction ? (
                <Button size="sm" variant="outline" onClick={() => setApercu(g)}>Tout corriger</Button>
              ) : <span className="text-xs text-muted-foreground">À régler sur chaque fiche</span>}
            </div>
            <ul className="mt-1.5 space-y-0.5 text-xs">
              {g.elements.slice(0, 4).map((e) => <li key={e.id} className="truncate"><Link href={e.href} className="hover:underline">{e.titre}</Link> <span className="text-muted-foreground">· {e.detail}</span></li>)}
              {g.elements.length > 4 && <li className="text-muted-foreground">et {g.elements.length - 4} autre{g.elements.length - 4 > 1 ? "s" : ""}</li>}
            </ul>
          </div>
        ))}
      </div>
      <Dialog open={!!apercu} onOpenChange={(o) => !o && !enCours && setApercu(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{apercu?.titre}</DialogTitle>
            <DialogDescription>{apercu?.correction?.effet}</DialogDescription>
          </DialogHeader>
          <ul className="max-h-64 space-y-1 overflow-auto text-sm">
            {apercu?.elements.map((e) => <li key={e.id}>{e.titre} <span className="text-xs text-muted-foreground">· {e.detail}</span></li>)}
          </ul>
          <DialogFooter>
            <Button variant="outline" disabled={enCours} onClick={() => setApercu(null)}>Annuler</Button>
            <Button disabled={enCours} onClick={() => apercu && corriger(apercu)}>{enCours ? "Correction…" : `${apercu?.correction?.libelle} (${apercu?.nombre})`}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </details>
  );
}
