"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Building2,
  CreditCard,
  Mail,
  Palette,
  Plug,
  ScrollText,
  ShieldCheck,
  SquareTerminal,
  UserRound,
  Users,
  X,
  type LucideIcon,
  CalendarClock,
  DoorOpen,
  Box,
  Tags,
  ListChecks,
  Search,
  HardHat,
  KeyRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { DansReglages } from "./dans-reglages";
import { MagasinReglages, useMagasinReglages } from "./magasin";
import { BarreModifications, ConfirmationFermeture } from "./barre";
import { cheminOnglet, chercherOnglets, type IconeOnglet, type IdOnglet } from "@/lib/reglages/onglets";

const ICONES: Record<IconeOnglet, LucideIcon> = {
  compte: UserRound,
  menu: ListChecks,
  entreprise: Building2,
  marque: Palette,
  utilisateurs: Users,
  courriel: Mail,
  disponibilites: CalendarClock,
  types: Tags,
  integrations: Plug,
  abonnement: CreditCard,
  approbations: ShieldCheck,
  api: KeyRound,
  journal: ScrollText,
  porteAPorte: DoorOpen,
  configurateur: Box,
  avance: SquareTerminal,
  projets: HardHat,
};

export interface OngletAffiche {
  id: IdOnglet;
  label: string;
  icone: IconeOnglet;
}

/** Liste des onglets : verticale à gauche (ordinateur), bande défilante horizontale (téléphone). En tête : recherche
 *  (L11-14) par libellé ou mot-clé (« heures » → Disponibilités) ; Entrée ouvre le premier onglet trouvé. */
function ListeOnglets({ onglets, actif, fenetre }: { onglets: OngletAffiche[]; actif: IdOnglet | null; fenetre: boolean }) {
  const magasin = useMagasinReglages();
  const router = useRouter();
  const [q, setQ] = useState("");
  const trouves = chercherOnglets(onglets, q);
  const ouvrir = (id: IdOnglet) => {
    if (fenetre) router.replace(cheminOnglet(id), { scroll: false });
    else { magasin?.navigationInterne(); window.location.assign(cheminOnglet(id)); }
  };
  return (
    <nav
      aria-label="Sections des réglages"
      className="flex shrink-0 gap-1 overflow-x-auto border-b px-3 py-2 md:w-56 md:flex-col md:overflow-x-visible md:overflow-y-auto md:border-b-0 md:border-r md:px-3 md:py-4"
    >
      <div className="relative w-40 shrink-0 md:mb-2 md:w-full">
        <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && trouves[0]) { e.preventDefault(); ouvrir(trouves[0].id); }
            // Échap vide d'abord le champ (la fenêtre ne se ferme pas : voir onEscapeKeyDown de Fenetre).
            if (e.key === "Escape" && q) setQ("");
          }}
          placeholder="Chercher un réglage"
          aria-label="Chercher un réglage"
          data-recherche-reglages
          className="h-9 w-full rounded-lg border border-input bg-background pl-8 pr-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      {q.trim() && trouves.length === 0 && (
        <p className="shrink-0 self-center px-3 py-2 text-sm text-muted-foreground md:self-auto" role="status">Aucun réglage pour « {q.trim()} ».</p>
      )}
      {trouves.map((o) => {
        const Icone = ICONES[o.icone];
        const estActif = o.id === actif;
        // Pastille : rouge = enregistrement refusé, couleur principale = changements non enregistrés.
        const erreur = magasin?.resultats[o.id]?.ok === false;
        const modifie = (magasin?.compte.parSection[o.id] ?? 0) > 0;
        const cls = cn(
          "flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors",
          estActif ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
        );
        const contenu = (
          <>
            <Icone className="h-4 w-4 shrink-0" />
            {o.label}
            {(erreur || modifie) && (
              <>
                <span aria-hidden className={cn("ml-auto h-2 w-2 shrink-0 rounded-full", erreur ? "bg-destructive" : "bg-primary")} />
                <span className="sr-only">{erreur ? " (non enregistré : erreur)" : " (changements non enregistrés)"}</span>
              </>
            )}
          </>
        );
        // Fenêtre : navigation douce interceptée (la page du dessous reste) ; `replace` → un seul « retour » ferme la fenêtre.
        // Pleine page : lien ordinaire (une navigation douce y ouvrirait la fenêtre par-dessus la pleine page) ; les
        // changements non enregistrés suivent (gardés dans l'onglet du navigateur).
        return fenetre ? (
          <Link key={o.id} href={cheminOnglet(o.id)} replace scroll={false} aria-current={estActif ? "page" : undefined} className={cls}>
            {contenu}
          </Link>
        ) : (
          <a key={o.id} href={cheminOnglet(o.id)} aria-current={estActif ? "page" : undefined} className={cls} onClick={() => magasin?.navigationInterne()}>
            {contenu}
          </a>
        );
      })}
    </nav>
  );
}

/** L'adresse est-elle celle d'un onglet des réglages (/reglages/<id>) ? */
function estCheminReglages(chemin: string | null): boolean {
  return /^\/reglages\/[^/?#]+/.test(chemin ?? "");
}

/** Onglet de l'adresse (/reglages/<id>) : la fenêtre vit dans le gabarit, au-dessus des pages des onglets. */
function ongletDuChemin(chemin: string | null, onglets: OngletAffiche[]): IdOnglet | null {
  const id = chemin?.match(/^\/reglages\/([^/?#]+)/)?.[1];
  return onglets.find((o) => o.id === id)?.id ?? null;
}

interface PropsFenetre {
  onglets: OngletAffiche[];
  /** Organisation + utilisateur : clé des changements gardés dans l'onglet du navigateur. */
  espace: string;
  children: React.ReactNode;
}

/**
 * Fenêtre Réglages par-dessus la page en cours (route interceptée). Rendue par le GABARIT
 * `@reglages/(.)reglages/layout.tsx` : elle reste montée d'un onglet à l'autre (le magasin « Enregistrer tout » aussi).
 * Échap, ✕ ou clic à côté : retour exact à la page du dessous ; avec des changements → « Enregistrer / Abandonner / Continuer ».
 */
export function FenetreReglages({ onglets, espace, children }: PropsFenetre) {
  // Hors /reglages/… : rien (magasin démonté). Une navigation douce vers une autre page garde l'emplacement @reglages
  // tel quel (routes parallèles de Next) : avant, une route attrape-tout @reglages/[...tout] le vidait, mais elle
  // faisait repartir l'emplacement au serveur À CHAQUE clic (2 rendus complets de la page par navigation).
  if (!estCheminReglages(usePathname())) return null;
  return (
    <MagasinReglages mode="fenetre" espace={espace}>
      <Fenetre onglets={onglets}>{children}</Fenetre>
    </MagasinReglages>
  );
}

function Fenetre({ onglets, children }: { onglets: OngletAffiche[]; children: React.ReactNode }) {
  const router = useRouter();
  const actif = ongletDuChemin(usePathname(), onglets);
  const magasin = useMagasinReglages();
  const [ouverte, setOuverte] = useState(true);
  const [confirmer, setConfirmer] = useState(false);
  const fermer = (abandon?: boolean) => {
    magasin?.fermetureVoulue(abandon);
    setConfirmer(false);
    setOuverte(false);
    router.back();
  };
  const demanderFermeture = () => {
    if (magasin && magasin.compte.total > 0) setConfirmer(true);
    else fermer();
  };
  return (
    <DialogPrimitive.Root open={ouverte} onOpenChange={(o) => { if (!o) demanderFermeture(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            if (confirmer) { e.preventDefault(); setConfirmer(false); return; }
            // Échap dans la recherche des onglets avec du texte : vide le champ au lieu de fermer la fenêtre.
            const cible = e.target as HTMLInputElement | null;
            if (cible?.hasAttribute?.("data-recherche-reglages") && cible.value) e.preventDefault();
          }}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] shadow-2xl focus:outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 md:inset-[5vh_5vw] md:rounded-xl md:border md:p-0"
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b px-4 md:px-5">
            <DialogPrimitive.Title className="text-base font-semibold tracking-tight">Réglages</DialogPrimitive.Title>
            <DialogPrimitive.Close
              aria-label="Fermer les réglages"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          </div>
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            <ListeOnglets onglets={onglets} actif={actif} fenetre />
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 md:p-6"><DansReglages>{children}</DansReglages></div>
              <BarreModifications />
            </div>
          </div>
          {confirmer && (
            <ConfirmationFermeture
              onContinuer={() => setConfirmer(false)}
              onAbandonner={() => { magasin?.annuler(); fermer(true); }}
              onEnregistrer={async () => { if (await magasin?.enregistrerTout()) fermer(); else setConfirmer(false); }}
            />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

interface PropsPage {
  onglets: OngletAffiche[];
  actif: IdOnglet;
  retour: string;
  espace: string;
  children: React.ReactNode;
}

/** Même contenu en pleine page (adresse ouverte directement : favori, courriel, rechargement). */
export function PageReglages({ onglets, actif, retour, espace, children }: PropsPage) {
  return (
    <MagasinReglages mode="page" espace={espace}>
      <PagePleine onglets={onglets} actif={actif} retour={retour}>{children}</PagePleine>
    </MagasinReglages>
  );
}

function PagePleine({ onglets, actif, retour, children }: Omit<PropsPage, "espace">) {
  const magasin = useMagasinReglages();
  const [confirmer, setConfirmer] = useState(false);
  const quitter = (abandon?: boolean) => {
    magasin?.fermetureVoulue(abandon);
    magasin?.navigationInterne();
    window.location.assign(retour);
  };
  const surFermer = (e: React.MouseEvent) => {
    if (!magasin || magasin.compte.total === 0) return;
    e.preventDefault();
    setConfirmer(true);
  };
  const lienFermer = "items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground h-9 w-9";
  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col rounded-xl border bg-background md:flex-row">
      <div className="flex shrink-0 flex-col md:w-56 md:border-r">
        <div className="flex h-14 items-center justify-between border-b px-4">
          <h1 className="text-base font-semibold tracking-tight">Réglages</h1>
          <a href={retour} onClick={surFermer} aria-label="Fermer les réglages" className={cn("flex md:hidden", lienFermer)}>
            <X className="h-5 w-5" />
          </a>
        </div>
        <div className="md:[&>nav]:w-full md:[&>nav]:border-r-0">
          <ListeOnglets onglets={onglets} actif={actif} fenetre={false} />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="relative flex-1 p-4 md:p-6">
          <a href={retour} onClick={surFermer} aria-label="Fermer les réglages" className={cn("absolute right-3 top-3 hidden md:flex", lienFermer)}>
            <X className="h-5 w-5" />
          </a>
          <DansReglages>{children}</DansReglages>
        </div>
        <div className="sticky bottom-0 z-10 overflow-hidden rounded-b-xl"><BarreModifications /></div>
      </div>
      {confirmer && (
        <ConfirmationFermeture
          onContinuer={() => setConfirmer(false)}
          onAbandonner={() => { magasin?.annuler(); quitter(true); }}
          onEnregistrer={async () => { if (await magasin?.enregistrerTout()) quitter(); else setConfirmer(false); }}
        />
      )}
    </div>
  );
}
