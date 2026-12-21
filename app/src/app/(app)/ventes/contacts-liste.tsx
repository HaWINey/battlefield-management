"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, Layers, Mail, MapPin, Phone, Search, Send, UserPlus, X } from "lucide-react";
import type { Referrer, SousTraitant } from "@prisma/client";
import { cn, formatDateShort } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CLE_SELECTION_CAMPAGNE, ETAPES, STATUTS_PAR_TYPE, libelleEtape, libelleType, lireClesCompactes,
  type ActionLot, type ContactAffaires, type Etape, type TypeContact,
} from "@/lib/ventes/contacts";
import { ReferrerForm } from "../referencement/referrer-form";
import { Echanges } from "../referencement/echanges";
import { SousTraitantForm } from "../sous-traitants/soustraitant-form";
import { arreterSuivisPartenaires, demarrerSuiviPartenaires } from "../referencement/actions";
import { convertirEnProspect } from "../admin/leads/actions";
import { creerProspectDepuisPermis } from "../admin/permis/actions";
import { actionLotContacts, changerStatutContact, contactFaitContact } from "./actions";
import { APPARENCE } from "./apparence";
import { telephoneAffiche } from "@/lib/telephone-affiche";
import { confirmer } from "@/components/ui/confirmation";

const COULEUR_ETAPE: Record<Etape, string> = {
  nouveau: "bg-muted text-foreground",
  a_contacter: "bg-warning-doux text-warning",
  contacte: "bg-info-doux text-info",
  discussion: "bg-fuchsia-100 text-fuchsia-900 dark:bg-fuchsia-900/40 dark:text-fuchsia-200",
  actif: "bg-success-doux text-success",
  ecarte: "bg-muted text-muted-foreground",
};
const selectCls = "h-8 rounded-md border border-input bg-background px-2 text-xs";

interface Filtres { q: string; type: string; etape: string; vue: string }

/** Colonnes de la grille des catégories selon leur nombre (classes Tailwind écrites en entier). */
const COLONNES_TYPES: Record<number, string> = { 1: "lg:grid-cols-1", 2: "lg:grid-cols-2", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4", 5: "lg:grid-cols-5", 6: "lg:grid-cols-6" };

export function ContactsListe({
  visibles, total, toutes: toutesCompactes, n, parPage, filtres, types, totalTous, partenaires, sousTraitants,
  typesPartenaires, admin, adresseManquante, vueDetaillee, parEtape, aFaire, reponses = {}, boiteCourriel,
}: {
  visibles: ContactAffaires[];
  total: number;
  /** Toute la liste filtrée, en clés compactes (lib/ventes/contacts.ts clesCompactes). */
  toutes: string;
  n: number;
  parPage: number;
  filtres: Filtres;
  types: { cle: TypeContact; libelle: string; nombre: number }[];
  totalTous: number;
  partenaires: Record<string, Referrer>;
  sousTraitants: Record<string, SousTraitant>;
  typesPartenaires: string[];
  admin: boolean;
  adresseManquante: boolean;
  vueDetaillee: { href: string; libelle: string } | null;
  parEtape: Record<Etape, number>;
  /** Tuiles « à faire » (rendues par le serveur), placées sous les cartes de type. */
  aFaire?: React.ReactNode;
  /** Nombre de réponses reçues par partenaire (pastille de la conversation). */
  reponses?: Record<string, number>;
  /** Boîte Gmail de l'entreprise (liens « ouvrir dans Gmail » des échanges). */
  boiteCourriel: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const toutes = useMemo(() => lireClesCompactes(toutesCompactes), [toutesCompactes]);
  const [enCours, demarrer] = useTransition();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState(filtres.q);
  const premier = useRef(true);

  const aller = (p: Partial<Filtres & { n: string }>) => {
    const u = new URLSearchParams();
    const v = { ...filtres, n: "", ...p };
    for (const [k, val] of Object.entries(v)) if (val) u.set(k, val);
    const s = u.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  // Recherche : 300 ms après la dernière frappe (le filtrage se fait côté serveur).
  useEffect(() => {
    if (premier.current) { premier.current = false; return; }
    const t = setTimeout(() => aller({ q }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // Une sélection ne survit pas à un changement de filtre (on ne garde que ce qui est encore listé).
  useEffect(() => {
    const encore = new Set(toutes.map((t) => t.cle));
    setSel((s) => new Set(Array.from(s).filter((c) => encore.has(c))));
  }, [toutes]);

  const basculer = (cle: string) =>
    setSel((s) => { const x = new Set(s); if (x.has(cle)) x.delete(cle); else x.add(cle); return x; });
  const choisis = toutes.filter((t) => sel.has(t.cle));
  const campagnables = choisis.filter((t) => t.campagnable && t.type !== "permis");
  const partenairesChoisis = choisis.filter((t) => t.type === "partenaire");

  const executer = (f: () => Promise<{ ok: boolean; error?: string; message?: string }>, apres?: () => void) =>
    demarrer(async () => {
      const r = await f().catch(() => ({ ok: false, error: "Connexion perdue." }) as { ok: boolean; error?: string; message?: string });
      if (r.ok) { if (r.message) toast.success(r.message); apres?.(); router.refresh(); }
      else toast.error(r.error ?? "Échec.");
    });

  const lot = (action: ActionLot) => executer(() => actionLotContacts(Array.from(sel), action), () => setSel(new Set()));

  const campagne = () => {
    const selection = campagnables.map((c) => ({ type: c.type as "rbq" | "partenaire" | "soustraitant", id: c.id }));
    sessionStorage.setItem(CLE_SELECTION_CAMPAGNE, JSON.stringify(selection));
    router.push("/campagnes/nouvelle?selection=1");
  };

  const suivi = () =>
    executer(async () => {
      const r = await demarrerSuiviPartenaires(partenairesChoisis.map((p) => p.id));
      return r.ok
        ? { ok: true, message: `Suivi automatique démarré pour ${r.demarres ?? 0} partenaire(s)${r.ignores ? ` · ${r.ignores} ignoré(s) (sans courriel, déjà suivi ou statut)` : ""}.` }
        : { ok: false, error: r.error };
    }, () => setSel(new Set()));

  const prospect = (c: ContactAffaires) =>
    demarrer(async () => {
      const r = await (c.type === "rbq" ? convertirEnProspect(c.id) : creerProspectDepuisPermis(c.id)).catch(() => null);
      if (r?.ok && r.id) {
        toast.success("Prospect créé", { action: { label: "Ouvrir", onClick: () => router.push(`/leads/${r.id}`) } });
        router.refresh();
      } else toast.error(r?.error ?? "Connexion perdue.");
    });

  const maintenant = Date.now();
  const filtreActif = !!(filtres.q || filtres.type || filtres.etape || filtres.vue);

  return (
    <div className={cn("space-y-3", sel.size > 0 && "pb-36 md:pb-16")} data-liste-ventes>
      {/* Types : une carte par sorte de contact, même couleur que ses rangées */}
      {/* « Tous » sur toute la largeur, au-dessus des catégories (L'admin, 2026-11-08). */}
      <div className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3", COLONNES_TYPES[types.length] ?? "lg:grid-cols-5")} data-types>
        <button
          type="button"
          onClick={() => aller({ type: "" })}
          aria-pressed={!filtres.type}
          className={cn("col-span-full flex items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-muted/60", !filtres.type && "border-primary ring-2 ring-primary/30")}
        >
          <span className="rounded-lg bg-muted p-2"><Layers className="h-5 w-5" /></span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold">Tous <span className="tabular-nums text-muted-foreground">{totalTous}</span></span>
            <span className="block text-xs text-muted-foreground">Toute la liste</span>
          </span>
        </button>
        {types.map((t) => {
          const a = APPARENCE[t.cle];
          const actif = filtres.type === t.cle;
          return (
            <button
              key={t.cle}
              type="button"
              data-type={t.cle}
              aria-pressed={actif}
              onClick={() => aller({ type: actif ? "" : t.cle })}
              className={cn("flex items-center gap-3 rounded-xl border border-l-4 bg-card p-3 text-left transition-colors hover:bg-muted/60", a.bord, actif && a.actif)}
            >
              <span className={cn("rounded-lg p-2", a.pastille)}><a.icone className="h-5 w-5" /></span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{t.libelle} <span className="tabular-nums text-muted-foreground">{t.nombre}</span></span>
                <span className="block text-xs leading-snug text-muted-foreground">{a.role}</span>
              </span>
            </button>
          );
        })}
      </div>

      {aFaire}

      {/* Étapes (avec le nombre pour le type choisi) + recherche */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" data-etapes>
          <button
            type="button"
            onClick={() => aller({ etape: "", vue: "" })}
            className={cn("rounded-full border px-3 py-1 text-xs font-medium", !filtres.etape ? "border-foreground bg-foreground text-background" : "hover:bg-muted")}
          >
            Toutes les étapes
          </button>
          {ETAPES.map((e) => (
            <button
              key={e.cle}
              type="button"
              data-filtre-etape={e.cle}
              onClick={() => aller({ etape: filtres.etape === e.cle ? "" : e.cle, vue: "" })}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-medium transition-shadow",
                COULEUR_ETAPE[e.cle],
                filtres.etape === e.cle ? "ring-2 ring-foreground/60" : "opacity-80 hover:opacity-100",
              )}
            >
              {e.libelle} <span className="tabular-nums opacity-70">{parEtape[e.cle]}</span>
            </button>
          ))}
        </div>
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher : nom, ville, courriel, spécialité, adresse…" className="pl-8" data-recherche />
        </div>
        {filtreActif && (
          <Button variant="ghost" size="sm" onClick={() => { setQ(""); router.replace(pathname, { scroll: false }); }}>
            <X className="h-4 w-4" /> Effacer les filtres
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span data-compte>
          {total} contact(s){filtres.vue === "relance" ? " à relancer" : filtres.vue === "campagnable" ? " avec courriel utilisable" : ""}
          {total > 0 && (
            <button type="button" className="ml-2 underline-offset-2 hover:underline" onClick={() => setSel(sel.size === toutes.length ? new Set() : new Set(toutes.map((t) => t.cle)))} data-tout-selectionner>
              {sel.size === toutes.length ? "Tout désélectionner" : `Tout sélectionner (${toutes.length})`}
            </button>
          )}
        </span>
        {vueDetaillee && (
          <Link href={vueDetaillee.href} className="inline-flex items-center gap-1 hover:text-foreground" data-vue-detaillee>
            {vueDetaillee.libelle} <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>

      {/* Liste */}
      {visibles.length === 0 ? (
        <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">Aucun contact pour ces filtres.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {visibles.map((c) => {
            const relanceDue = !!c.relanceAt && new Date(c.relanceAt).getTime() <= maintenant && c.etape !== "ecarte";
            const modifiable = c.type === "rbq" || c.type === "permis" ? admin : true;
            return (
              <li key={c.cle} data-contact={c.cle} className={cn("flex flex-wrap gap-x-3 gap-y-2 border-l-4 p-3 sm:flex-nowrap", APPARENCE[c.type].bord, sel.has(c.cle) && "bg-primary/5")}>
                <input
                  type="checkbox"
                  className="mt-2.5 h-4 w-4 shrink-0"
                  aria-label={`Sélectionner ${c.nom}`}
                  checked={sel.has(c.cle)}
                  onChange={() => basculer(c.cle)}
                />
                <span className={cn("mt-0.5 hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg sm:flex", APPARENCE[c.type].pastille)} title={libelleType(c.type)}>
                  {(() => { const I = APPARENCE[c.type].icone; return <I className="h-4 w-4" />; })()}
                </span>
                <div className="min-w-0 flex-1 basis-[calc(100%-2rem)] space-y-1 sm:basis-auto">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", APPARENCE[c.type].badge)}>
                      {(() => { const I = APPARENCE[c.type].icone; return <I className="h-3 w-3 sm:hidden" />; })()}{libelleType(c.type)}
                    </span>
                    <span className={cn("rounded-full px-2 py-0.5 text-xs", COULEUR_ETAPE[c.etape])} data-etape={c.etape}>{libelleEtape(c.etape)}</span>
                    {c.score != null && <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums" title="Priorité (0-100)">{c.score}</span>}
                    {c.entente && (
                      <span
                        data-entente={c.entente.statut}
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-medium",
                          c.entente.statut === "SIGNEE" ? "bg-success-doux text-success" : "bg-warning-doux text-warning",
                        )}
                      >
                        {c.entente.statut === "SIGNEE" ? `✍️ Entente signée le ${formatDateShort(new Date(c.entente.le))}` : `📄 Entente envoyée le ${formatDateShort(new Date(c.entente.le))}, pas signée`}
                      </span>
                    )}
                    {c.refus && (
                      <span className="rounded-full bg-destructive-doux px-2 py-0.5 text-xs font-medium text-destructive" data-refus={c.refus}>
                        {c.dernierContactAt ? `Contacté le ${formatDateShort(new Date(c.dernierContactAt))} · ` : "Contacté · "}
                        {c.refus === "stop" ? "a répondu STOP (désabonné)" : "pas intéressé"} · pas un partenaire
                      </span>
                    )}
                    {c.suivi && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs text-violet-800 dark:bg-violet-900/30 dark:text-violet-200">Suivi auto {c.suivi}</span>}
                    {c.relanceAt && (
                      <span className={cn("text-xs", relanceDue ? "font-medium text-destructive" : "text-muted-foreground")}>
                        Relance {formatDateShort(new Date(c.relanceAt))}
                      </span>
                    )}
                  </div>
                  <p className="font-medium leading-tight">
                    {c.type === "partenaire" ? (
                      <Echanges
                        id={c.id}
                        nom={c.nom}
                        telephone={c.telephone ?? null}
                        nbReponses={reponses[c.id] ?? 0}
                        boiteCourriel={boiteCourriel}
                        declencheur={
                          <button type="button" className="text-left hover:text-primary hover:underline" title="Voir la conversation (textos et courriels)" data-ouvrir-echanges={c.id}>
                            {c.nom}
                            {(reponses[c.id] ?? 0) > 0 && (
                              <span className="ml-1.5 rounded-full bg-warning px-1.5 text-2xs font-semibold leading-4 text-white align-middle">
                                {reponses[c.id]} réponse{(reponses[c.id] ?? 0) > 1 ? "s" : ""}
                              </span>
                            )}
                          </button>
                        }
                      />
                    ) : c.href ? (
                      <Link href={c.href} className="hover:text-primary hover:underline">{c.nom}</Link>
                    ) : (
                      c.nom
                    )}
                    {c.ville && <span className="font-normal text-muted-foreground"> · {c.ville}</span>}
                  </p>
                  {c.detail && <p className="text-xs text-muted-foreground">{c.detail}</p>}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    {c.telephone && <a href={`tel:${c.telephone}`} className="inline-flex items-center gap-1 text-primary hover:underline"><Phone className="h-3 w-3" />{telephoneAffiche(c.telephone)}</a>}
                    {c.courriel && <a href={`mailto:${c.courriel}`} className="inline-flex min-w-0 items-center gap-1 break-all text-primary hover:underline"><Mail className="h-3 w-3 shrink-0" />{c.courriel}</a>}
                    {c.dernierContactAt && <span className="text-muted-foreground">Dernier contact {formatDateShort(new Date(c.dernierContactAt))}</span>}
                  </div>
                </div>
                <div className="flex w-full flex-wrap items-center gap-1.5 pl-7 sm:w-auto sm:shrink-0 sm:flex-nowrap sm:items-start sm:pl-0">
                  {modifiable && (
                    <select
                      className={selectCls}
                      value={c.statut}
                      aria-label={`Statut de ${c.nom}`}
                      title="Statut"
                      disabled={enCours}
                      data-statut
                      onChange={(e) => executer(() => changerStatutContact(c.cle, e.target.value))}
                    >
                      {STATUTS_PAR_TYPE[c.type].map((s) => <option key={s.valeur} value={s.valeur}>{s.libelle}</option>)}
                    </select>
                  )}
                  {(c.type === "partenaire" || c.type === "soustraitant") && (
                    <select
                      className={selectCls}
                      value=""
                      aria-label={`Contact fait avec ${c.nom}`}
                      disabled={enCours}
                      data-contact-fait
                      onChange={(e) => { const j = Number(e.target.value); if (e.target.value) executer(() => contactFaitContact(c.cle, j || undefined)); }}
                    >
                      <option value="">Contact fait…</option>
                      <option value="0">sans relance</option>
                      <option value="7">relance dans 7 j</option>
                      <option value="30">relance dans 30 j</option>
                      <option value="90">relance dans 90 j</option>
                    </select>
                  )}
                  <div className="flex gap-1.5">
                    {c.type === "partenaire" && partenaires[c.id] && <ReferrerForm referrer={partenaires[c.id]} types={typesPartenaires} />}
                    {c.type === "soustraitant" && sousTraitants[c.id] && <SousTraitantForm sousTraitant={sousTraitants[c.id]} specialites={[]} />}
                    {c.carte && (
                      <Button size="sm" variant="outline" asChild>
                        <a href={c.carte} target="_blank" rel="noreferrer"><MapPin className="h-4 w-4" /> Carte</a>
                      </Button>
                    )}
                    {admin && (c.type === "rbq" || (c.type === "permis" && !c.href)) && (
                      <Button size="sm" variant="outline" disabled={enCours} onClick={() => prospect(c)} data-prospect>
                        <UserPlus className="h-4 w-4" /> Prospect
                      </Button>
                    )}
                    {c.type === "permis" && c.href && (
                      <Button size="sm" variant="outline" asChild><Link href={c.href}>Voir le prospect</Link></Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {total > visibles.length && (
        <div className="text-center">
          <Button variant="outline" onClick={() => aller({ n: String(n + parPage) })} data-afficher-plus>
            Afficher plus ({total - visibles.length} restants)
          </Button>
        </div>
      )}

      {/* Barre d'actions de la sélection */}
      {sel.size > 0 && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-x-3 bottom-20 z-40 flex flex-wrap items-center gap-2 rounded-xl border bg-card/95 p-2 shadow-lg backdrop-blur md:bottom-4 md:left-[17rem] md:right-6" data-barre-ventes>
          <span className="px-2 text-sm font-medium">{sel.size} sélectionné(s)</span>
          <Button size="sm" variant="outline" disabled={enCours} onClick={() => lot("a_contacter")}>À contacter</Button>
          <Button size="sm" variant="outline" disabled={enCours} onClick={() => lot("contacte")}>Contacté</Button>
          <Button size="sm" variant="outline" disabled={enCours} onClick={() => lot("ecarte")}>Écarter</Button>
          <Button size="sm" disabled={enCours || campagnables.length === 0} onClick={campagne} data-creer-campagne
            title={campagnables.length === 0 ? "Aucun courriel utilisable dans la sélection (les permis n'ont pas de courriel)" : undefined}>
            <Send className="h-4 w-4" /> Créer une campagne ({campagnables.length})
          </Button>
          {partenairesChoisis.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              disabled={enCours}
              data-arreter-suivis-lot
              onClick={async () => {
                if (!(await confirmer(`Arrêter les relances et l'IA pour ${partenairesChoisis.length} partenaire(s)?`))) return;
                void arreterSuivisPartenaires(partenairesChoisis.map((p) => p.id)).then((r) => {
                  toast.success(`Suivis arrêtés pour ${r.n ?? 0} partenaire(s)`);
                  router.refresh();
                });
              }}
            >
              Arrêter les suivis ({partenairesChoisis.length})
            </Button>
          )}
          {partenairesChoisis.length > 0 && (
            <Button size="sm" variant="outline" disabled={enCours || adresseManquante} onClick={suivi}
              title={adresseManquante ? "Adresse postale de Exemple manquante (ADRESSE_POSTALE_OPERATRICE)" : "4 courriels de présentation espacés, arrêt automatique sur réponse"}>
              Suivi automatique ({partenairesChoisis.length})
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Désélectionner</Button>
        </div>,
        document.body,
      )}
    </div>
  );
}
