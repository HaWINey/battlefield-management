"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LifeBuoy,
  Share2,
  ClipboardCheck,
  Store,
  PackageSearch,
  ChevronLeft,
  LayoutDashboard,
  Users,
  Target,
  HardHat,
  FileText,
  CalendarRange,
  MessageSquare,
  FolderOpen,
  UsersRound,
  Shield,
  ShieldCheck,
  ScrollText,
  Clock,
  Calculator,
  BarChart3,
  Globe,
  ScanLine,
  Megaphone,
  Mail,
  Contact,
  SquareTerminal,
  MessagesSquare,
  Handshake,
  Building2,
  Wand2,
  Send,
  Menu,
  X,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  DoorOpen,
  MapPinned,
  Box,
  type LucideIcon,
} from "lucide-react";
import ChargementPage from "@/components/chargement-page";
import type { Role } from "@prisma/client";
import { commandesPalette, entreeActive, libelleBarreBas, navForRole, mobileNavForRole, retourSection, type IconName, type NavItem } from "@/lib/nav";
import { signOutAction } from "@/lib/actions/auth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Cloche } from "@/components/notifications/cloche";
import { FournisseurCloche } from "@/components/notifications/fournisseur";
import { SearchPalette, SearchButton } from "@/components/search-palette";
import { HoteCreations } from "@/components/creations/hote";
import { commandesAvecCreations, ROLES_CREATIONS_FENETRE } from "@/lib/commandes";
import type { IdOnglet } from "@/lib/reglages/onglets";
import { FluxChatProvider, PastilleChat } from "@/components/chat/flux-chat";
import { memoriserBarre } from "@/lib/barre-laterale";
import { PastillesProvider, Pastille } from "@/components/pastilles";
import { SelecteurOrganisation } from "@/components/organisation/selecteur";
import { SignalerProbleme } from "@/components/retroaction/signaler";

function Brand({ withMark = true, compact = false }: { withMark?: boolean; compact?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {withMark && (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-marque-fonce text-sm font-bold text-primary-foreground shadow-[0_0_14px_hsl(var(--primary)/0.35)]">
          BM
        </span>
      )}
      {!compact && (
        <span className="truncate text-sm font-semibold tracking-tight animate-in fade-in-0 duration-300">
          Battlefield Management
        </span>
      )}
    </span>
  );
}

const ICONS: Record<IconName, LucideIcon> = {
  service: LifeBuoy,
  permis: ClipboardCheck,
  dashboard: LayoutDashboard,
  contacts: Contact,
  clients: Users,
  leads: Target,
  conversations: MessageSquare,
  projets: HardHat,
  devis: FileText,
  planification: CalendarRange,
  documents: FolderOpen,
  rendus: Wand2,
  soustraitants: Handshake,
  referencement: Building2,
  campagnes: Send,
  equipe: UsersRound,
  pointage: Clock,
  comptabilite: Calculator,
  analytique: BarChart3,
  siteweb: Globe,
  scanner: ScanLine,
  marketing: Megaphone,
  journal: ScrollText,
  users: Shield,
  gmail: Mail,
  terminal: SquareTerminal,
  chat: MessagesSquare,
  publier: Share2,
  fournisseurs: Store,
  catalogue: PackageSearch,
  console: ShieldCheck,
  terrain: MapPinned,
  porteAPorte: DoorOpen,
  configurateur: Box,
};

const ROLE_LABEL: Record<Role, string> = {
  SUPERADMIN: "Super-admin",
  ADMIN: "Administrateur",
  OFFICE: "Bureau",
  FIELD: "Chantier",
  CHARGE_PROJET: "Chargé de projet",
  COMPTABLE: "Comptable",
  VENDEUR_PAP: "Vendeur porte-à-porte",
  SOUS_TRAITANT: "Sous-traitant (portail)",
};

interface ShellProps {
  user: { name?: string | null; email?: string | null; role: Role };
  /** État initial lu du cookie par le layout (serveur) : aucune barre qui « saute ». */
  barreReduite?: boolean;
  /** Organisations de l'utilisateur (T7.9) : sélecteur affiché seulement à partir de 2. */
  organisations?: { id: string; nom: string }[];
  /** Bandeaux au-dessus du contenu : session support (rouge) et annonces de la plateforme (module 13). */
  bandeau?: React.ReactNode;
  /** Lien « Console plateforme » (SUPER_ADMIN de la plateforme seulement, module 13 R4). */
  lienConsole?: boolean;
  orgActive?: string;
  /** Module 13 R6 : liens des fonctions non incluses dans l'accès de l'organisation (menu masqué). */
  masques?: string[];
  /** Pages retirées du menu par l'utilisateur lui-même (Réglages → Pages du menu) : menu seulement, aucun accès retiré. */
  pagesCachees?: string[];
  /** Fenêtre Réglages (route parallèle @reglages) : rendue hors du bloc rejoué à chaque navigation. */
  fenetre?: React.ReactNode;
  /** L11-14 : onglets des Réglages permis à l'utilisateur (calculés côté serveur), ajoutés aux commandes de ⌘K. */
  ongletsReglages?: { id: IdOnglet; label: string }[];
  children: React.ReactNode;
}

/** Infobulle des icônes en barre réduite : en position fixe (la liste défile, elle couperait une bulle absolue). */
interface Bulle {
  label: string;
  top: number;
  left: number;
}

/** Console de la plateforme (module 13) : ajoutée au menu du SUPER_ADMIN de la plateforme seulement. */
const ITEM_CONSOLE: NavItem = {
  href: "/admin",
  label: "Console plateforme",
  icon: "console",
  roles: [],
  group: "Plateforme",
  actifPour: ["/admin/entreprises", "/admin/inscriptions", "/admin/annonces", "/admin/plateforme", "/admin/conformite", "/admin/acces"],
};

/** Fenêtre Réglages : toutes les adresses /reglages/<onglet> (l'engrenage ouvre « Mon compte »). */
const LIEN_REGLAGES = "/reglages/compte";
const estReglages = (chemin: string) => chemin === "/reglages" || chemin.startsWith("/reglages/");

export function AppShell({ user, barreReduite = false, organisations, orgActive, bandeau, lienConsole = false, masques, pagesCachees, fenetre, ongletsReglages, children }: ShellProps) {
  const pathname = usePathname();
  // Fenêtre Réglages ouverte (adresse /reglages/…, page du dessous inchangée) : on garde le chemin de la page du dessous
  // pour la clé du contenu (sinon la page serait remontée : état et défilement perdus) et pour le lien de section.
  const fond = useRef(pathname);
  // (Pleine page /reglages/… chargée directement : la clé est ce chemin, ses onglets sont des liens ordinaires.)
  if (!estReglages(pathname)) fond.current = pathname;
  const cheminFond = fond.current;
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Tiroir ouvert sur téléphone : la page du dessous ne défile plus (Safari iOS faisait glisser le contenu derrière le
  // voile), Échap le ferme. Fermé automatiquement à chaque changement de page.
  useEffect(() => {
    if (!drawerOpen) return;
    const html = document.documentElement;
    const avant: [string, string] = [html.style.overflow, document.body.style.overflow];
    html.style.overflow = document.body.style.overflow = "hidden";
    const surTouche = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawerOpen(false); };
    window.addEventListener("keydown", surTouche);
    return () => {
      [html.style.overflow, document.body.style.overflow] = avant;
      window.removeEventListener("keydown", surTouche);
    };
  }, [drawerOpen]);
  useEffect(() => setDrawerOpen(false), [pathname]);
  const [reduite, setReduite] = useState(barreReduite);
  const [bulle, setBulle] = useState<Bulle | null>(null);

  const basculer = useCallback(() => {
    setBulle(null);
    setReduite((r) => {
      memoriserBarre(!r);
      return !r;
    });
  }, []);

  // Ctrl+B (⌘B) : réduire / ouvrir la barre, sauf pendant la saisie de texte (gras dans un éditeur).
  useEffect(() => {
    const surTouche = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "b" || e.shiftKey || e.altKey) return;
      const cible = e.target as HTMLElement | null;
      if (cible?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return;
      e.preventDefault();
      basculer();
    };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [basculer]);

  const montrerBulle = (e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>, label: string) => {
    if (!reduite) return;
    const r = e.currentTarget.getBoundingClientRect();
    setBulle({ label, top: r.top + r.height / 2, left: r.right + 10 });
  };
  const cachee = (i: NavItem) => !!pagesCachees?.includes(i.href);
  const menu = navForRole(user.role, masques).filter((i) => !cachee(i));
  const items = lienConsole ? [...menu, ITEM_CONSOLE] : menu;
  const mobileItems = mobileNavForRole(user.role, masques).filter((i) => !cachee(i));
  // Une seule entrée allumée : la plus précise (L3-04 ; un lien peut porter une recherche, ex. /clients?tab=leads).
  const actif = entreeActive(items, pathname);
  const actifMobile = entreeActive(mobileItems, pathname);
  const retour = retourSection(user.role, cheminFond);
  const pleinCadre = cheminFond === "/publier" || cheminFond.startsWith("/publier/");

  // Appelée comme FONCTION, jamais comme <Composant /> : définie dans le rendu, elle serait un nouveau type à chaque
  // rendu → React recréerait tous les liens (ex. à chaque infobulle de la barre réduite) et le clic en cours serait perdu.
  const navLinks = ({ onNavigate, compact = false }: { onNavigate?: () => void; compact?: boolean }) => {
    let lastGroup: string | undefined;
    return (
      <nav className={cn("flex flex-col gap-0.5", compact ? "px-2.5" : "px-3")}>
        {items.map((item) => {
          const Icon = ICONS[item.icon];
          const active = item.href === actif;
          const showGroup = item.group !== lastGroup && item.group !== undefined;
          lastGroup = item.group;
          return (
            <div key={item.href}>
              {showGroup &&
                (compact ? (
                  <div aria-hidden className="mx-2 my-3 h-px bg-border" />
                ) : (
                  <p className="mb-1 mt-4 px-3 text-2xs font-semibold uppercase tracking-widest text-muted-foreground/60">
                    {item.group}
                  </p>
                ))}
              <Link
                href={item.href}
                onClick={onNavigate}
                aria-label={compact ? item.label : undefined}
                onMouseEnter={(e) => montrerBulle(e, item.label)}
                onMouseLeave={() => setBulle(null)}
                onFocus={(e) => montrerBulle(e, item.label)}
                onBlur={() => setBulle(null)}
                className={cn(
                  "group relative flex items-center gap-3 rounded-lg py-2 text-sm font-medium transition-all duration-200",
                  compact ? "justify-center px-0" : "px-3",
                  active
                    ? "bg-primary/10 text-primary"
                    : cn("text-muted-foreground hover:bg-muted hover:text-foreground", !compact && "hover:translate-x-0.5"),
                )}
              >
                <span
                  className={cn(
                    "absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary transition-all duration-200",
                    active ? "opacity-100" : "opacity-0 group-hover:opacity-30",
                  )}
                />
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0 transition-transform duration-200",
                    !active && "group-hover:scale-110",
                  )}
                />
                {!compact && <span className="truncate">{item.label}</span>}
                {item.pastilles && <Pastille cles={item.pastilles} coin={compact} />}
                {item.href === "/chat" &&
                  (compact ? (
                    <PastilleChat className="absolute right-1 top-0.5 min-w-4 rounded-full bg-destructive px-1 text-center text-2xs font-bold leading-4 text-white ring-2 ring-card" />
                  ) : (
                    <PastilleChat />
                  ))}
              </Link>
            </div>
          );
        })}
      </nav>
    );
  };

  return (
    <PastillesProvider>
    <FluxChatProvider>
    {/* Cloche : un seul état (lecture, minuterie) pour tous ses boutons (L3-03). */}
    <FournisseurCloche>
    {/* data-app-shell : repère des règles « téléphone » de globals.css (champs à 16 px, grilles). Les marges latérales
        suivent les zones sûres (encoche en paysage sur iPhone) ; 0 sur ordinateur. */}
    <div data-app-shell className="flex min-h-dvh pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <SearchPalette commandes={commandesAvecCreations(user.role, commandesPalette(user.role, masques), masques, ongletsReglages)} />
      {/* L3-07 : créations de ⌘K (lead, client, RDV, tâche) ouvertes en fenêtre sur la page courante (bureau). */}
      {ROLES_CREATIONS_FENETRE.includes(user.role) && <HoteCreations />}
      {/* Sidebar desktop */}
      <aside
        data-barre={reduite ? "reduite" : "ouverte"}
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-card transition-[width] duration-200 ease-out md:flex",
          reduite ? "w-[72px]" : "w-64",
        )}
      >
        <div className={cn("flex h-16 items-center border-b", reduite ? "justify-center px-2" : "justify-between px-4")}>
          {!reduite && <Brand />}
          <button
            type="button"
            onClick={basculer}
            onMouseEnter={(e) => montrerBulle(e, "Ouvrir la barre (Ctrl+B)")}
            onMouseLeave={() => setBulle(null)}
            title={reduite ? undefined : "Réduire la barre (Ctrl+B)"}
            aria-label={reduite ? "Ouvrir la barre latérale" : "Réduire la barre latérale"}
            aria-expanded={!reduite}
            className="group flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {reduite ? (
              <span className="relative flex h-8 w-8 items-center justify-center">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-marque-fonce text-sm font-bold text-primary-foreground shadow-[0_0_14px_hsl(var(--primary)/0.35)] transition-opacity duration-150 group-hover:opacity-0">
                  BM
                </span>
                <PanelLeftOpen className="absolute h-4 w-4 opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
              </span>
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>
        {!reduite && organisations && organisations.length >= 2 && (
          <div className="px-3 pt-3">
            <SelecteurOrganisation organisations={organisations} active={orgActive} />
          </div>
        )}
        <div className={cn("pt-3", reduite ? "px-2.5" : "px-3")} onMouseEnter={(e) => montrerBulle(e, "Rechercher (⌘K)")} onMouseLeave={() => setBulle(null)}>
          <SearchButton className="w-full" compact={reduite} />
        </div>
        <div className="flex-1 overflow-y-auto overflow-x-hidden py-4" onScroll={() => setBulle(null)}>
          {navLinks({ compact: reduite })}
        </div>
        <UserPanel user={user} compact={reduite} />
      </aside>

      {bulle && reduite && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-[60] -translate-y-1/2 whitespace-nowrap rounded-md border bg-popover px-2.5 py-1.5 text-xs font-medium text-popover-foreground shadow-lg animate-in fade-in-0 zoom-in-95 duration-100"
          style={{ top: bulle.top, left: bulle.left }}
        >
          {bulle.label}
        </div>
      )}

      {/* Drawer mobile */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm animate-in fade-in-0 duration-200"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="absolute left-0 top-0 flex h-full w-72 max-w-[85vw] flex-col bg-card pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)] shadow-xl animate-in slide-in-from-left duration-200">
            <div className="flex h-16 items-center justify-between border-b px-4">
              <Brand />
              <Button variant="ghost" size="icon" onClick={() => setDrawerOpen(false)} aria-label="Fermer le menu">
                <X className="h-5 w-5" />
              </Button>
            </div>
            {organisations && organisations.length >= 2 && (
              <div className="px-3 pt-3">
                <SelecteurOrganisation organisations={organisations} active={orgActive} />
              </div>
            )}
            <div className="px-3 pt-3" onClick={() => setDrawerOpen(false)}>
              <SearchButton className="w-full" />
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain py-4">
              {navLinks({ onNavigate: () => setDrawerOpen(false) })}
            </div>
            <UserPanel user={user} onNavigate={() => setDrawerOpen(false)} />
          </div>
        </div>
      )}

      {/* Contenu principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        {bandeau}
        <header className="sticky top-0 z-30 flex h-[calc(4rem+env(safe-area-inset-top))] items-center gap-2 border-b bg-card/80 px-2 pt-[env(safe-area-inset-top)] backdrop-blur supports-[backdrop-filter]:bg-card/60 md:hidden">
          <Button variant="ghost" size="icon" onClick={() => setDrawerOpen(true)} aria-label="Ouvrir le menu" aria-expanded={drawerOpen}>
            <Menu className="h-5 w-5" />
          </Button>
          <Brand withMark={false} />
          {/* Icône seule : le texte « Sombre » coupait le nom de l'application sur un iPhone. */}
          <Cloche className="ml-auto h-10 w-10" />
          <ThemeToggle iconeSeule className="h-10 w-10 shrink-0 px-0" />
          <BoutonReglages className="h-10 w-10" />
        </header>

        {/* Téléphone : aucun glissement de côté de toute la page (Safari comptait les halos animés du bandeau dans la
            largeur) ; les tableaux larges gardent leur propre défilement horizontal. */}
        {/* /publier (Postiz + ChatbotX en onglets) : l'app intégrée occupe toute la zone (aucune marge, aucun défilement du CRM) */}
        <main className={pleinCadre ? "flex-1 overflow-hidden" : "flex-1 overflow-y-auto p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] max-md:overflow-x-hidden md:p-6 md:pb-6"}>
          {retour && !pleinCadre && (
            <Link
              href={retour.href}
              data-retour-section
              className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" /> {retour.label}
            </Link>
          )}
          {/* key={pathname} rejoue l'entrée à chaque navigation : les blocs de la page apparaissent en cascade (globals.css) */}
          {/* Vitesse (passe 2) : frontière Suspense montée UNE fois, AU-DESSUS de la clé de page. Chargement direct : le cadre
              et le squelette partent tout de suite (flux HTML). Clic : la frontière est déjà affichée, React garde la page
              actuelle jusqu'à l'arrivée de la suivante (aucun squelette, aucun étranglement d'au moins 300 ms ; sous la clé,
              elle serait neuve à chaque page et montrerait le squelette). */}
          <Suspense fallback={<ChargementPage />}>
            <div key={cheminFond} className={pleinCadre ? undefined : "entree-page"}>
              {children}
            </div>
          </Suspense>
        </main>
        {fenetre}

        {/* Bottom-nav mobile (terrain) */}
        <nav className="fixed bottom-0 left-0 right-0 z-40 flex border-t bg-card/90 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur md:hidden">
          {mobileItems.map((item) => {
            const Icon = ICONS[item.icon];
            const active = item.href === actifMobile;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-xs font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "relative flex items-center justify-center rounded-full px-3.5 py-1 transition-all duration-200",
                    active && "bg-primary/10",
                  )}
                >
                  <Icon className="h-5 w-5" />
                  {item.pastilles && <Pastille cles={item.pastilles} coin className="-top-0.5 right-1" />}
                  {item.href === "/chat" && <PastilleChat className="absolute -top-0.5 right-1 min-w-4 rounded-full bg-destructive px-1 text-center text-2xs font-bold leading-4 text-white" />}
                </span>
                {/* Libellé entier ou court (L3-01), jamais coupé au 1er mot ; sur deux lignes au besoin. */}
                <span className="max-w-full px-0.5 text-center leading-tight [hyphens:auto]">{libelleBarreBas(item)}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
    </FournisseurCloche>
    </FluxChatProvider>
    </PastillesProvider>
  );
}

/** Engrenage : ouvre la fenêtre Réglages (route interceptée) par-dessus la page en cours. */
function BoutonReglages({ className, onNavigate }: { className?: string; onNavigate?: () => void }) {
  return (
    <Button asChild variant="ghost" size="icon" className={cn("h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground", className)}>
      <Link href={LIEN_REGLAGES} scroll={false} onClick={onNavigate} aria-label="Réglages" title="Réglages">
        <Settings className="h-4 w-4" />
      </Link>
    </Button>
  );
}

function UserPanel({ user, compact = false, onNavigate }: { user: ShellProps["user"]; compact?: boolean; onNavigate?: () => void }) {
  const initials = (user.name ?? user.email ?? "?")
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
  if (compact) {
    return (
      <div className="flex flex-col items-center gap-2 border-t px-2 py-3">
        <span
          title={`${user.name ?? user.email ?? ""} · ${ROLE_LABEL[user.role]}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/25 to-primary/10 text-xs font-semibold text-primary ring-1 ring-primary/20"
        >
          {initials}
        </span>
        <Cloche className="h-8 w-8" />
        <ThemeToggle iconeSeule className="h-8 w-8 px-0" />
        <BoutonReglages onNavigate={onNavigate} />
        <SignalerProbleme compact />
        <form action={signOutAction}>
          <Button variant="outline" size="sm" className="h-8 w-8 px-0" aria-label="Déconnexion" title="Déconnexion">
            <LogOut className="h-4 w-4" />
          </Button>
        </form>
      </div>
    );
  }
  return (
    <div className="border-t p-4">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/25 to-primary/10 text-xs font-semibold text-primary ring-1 ring-primary/20">
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{user.name ?? user.email}</p>
          <p className="text-xs text-muted-foreground">{ROLE_LABEL[user.role]}</p>
        </div>
        <Cloche className="h-8 w-8" />
        <ThemeToggle iconeSeule className="h-8 w-8 px-0" />
        <BoutonReglages onNavigate={onNavigate} />
      </div>
      <SignalerProbleme />
      <form action={signOutAction}>
        <Button variant="outline" size="sm" className="w-full justify-start gap-2">
          <LogOut className="h-4 w-4" />
          Déconnexion
        </Button>
      </form>
    </div>
  );
}
