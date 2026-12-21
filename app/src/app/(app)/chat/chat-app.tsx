"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BellOff, Compass, Hash, Loader2, Lock, Plus, Settings2, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { encoderMentions } from "@/lib/chat/texte";
import { useFluxChat, type EvenementChat } from "@/components/chat/flux-chat";
import { MessageChat } from "./message";
import { Composer, type ComposerHandle } from "./composer";
import { DialogueCanal, DialogueNouveauCanal, DialogueNouveauPrive, DialogueParcourir } from "./dialogues";
import { BoutonNotifications } from "./notifications";
import { api, nomConversation, type Canal, type Etat, type Message } from "./types";
import { confirmer } from "@/components/ui/confirmation";
import { toast } from "sonner";

/**
 * Chat d'équipe façon Slack. Adresse : /chat?c=<conversation>&fil=<message> (Précédent/Suivant
 * du navigateur et le rechargement fonctionnent). Temps réel par le flux partagé de l'application
 * (components/chat/flux-chat.tsx) : au repos, aucune requête.
 */

const jour = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
function libelleJour(iso: string) {
  const j = jour(iso);
  if (j === jour(new Date().toISOString())) return "Aujourd'hui";
  if (j === jour(new Date(Date.now() - 86_400_000).toISOString())) return "Hier";
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));
}

function lireAdresse() {
  const u = new URLSearchParams(window.location.search);
  return { c: u.get("c"), fil: u.get("fil") };
}

const surOrdi = () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches;

export function ChatApp({ initialC, initialFil }: { initialC: string | null; initialFil: string | null }) {
  const { abonner } = useFluxChat();
  const [etat, setEtat] = useState<Etat | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [canalId, setCanalId] = useState<string | null>(initialC);
  const [filId, setFilId] = useState<string | null>(initialFil);
  const [liste, setListe] = useState<{ canalId: string; messages: Message[]; plusAnciens: boolean } | null>(null);
  const [fil, setFil] = useState<{ parent: Message; messages: Message[] } | null>(null);
  const [dialogue, setDialogue] = useState<null | "canal" | "prive" | "parcourir" | "reglages">(null);
  const [choisi, setChoisi] = useState<string | null>(null);
  const [anciens, setAnciens] = useState(false);
  const [glisse, setGlisse] = useState(false);

  const zoneMessages = useRef<HTMLDivElement>(null);
  const zoneFil = useRef<HTMLDivElement>(null);
  const composer = useRef<ComposerHandle>(null);
  const courant = useRef({ canalId, filId });
  courant.current = { canalId, filId };

  // ── État (conversations, non-lus) ──
  const minuterieEtat = useRef<ReturnType<typeof setTimeout>>();
  const chargerEtat = useCallback(() => {
    clearTimeout(minuterieEtat.current);
    minuterieEtat.current = setTimeout(async () => {
      try {
        setEtat(await api<Etat>("etat"));
        setErreur(null);
      } catch (e) {
        setErreur((e as Error).message);
      }
    }, 150);
  }, []);
  useEffect(() => chargerEtat(), [chargerEtat]);

  const noms = useMemo(() => new Map((etat?.utilisateurs ?? []).map((u) => [u.id, u.name])), [etat]);
  const canal = etat?.canaux.find((c) => c.id === canalId) ?? null;
  const moi = etat?.moi ?? "";

  // ── Navigation (adresse) ──
  const aller = useCallback((c: string | null, f: string | null = null, ajouter = true) => {
    setCanalId(c);
    setFilId(f);
    setChoisi(null);
    const q = new URLSearchParams();
    if (c) q.set("c", c);
    if (f) q.set("fil", f);
    const url = `/chat${q.size ? `?${q}` : ""}`;
    if (url !== window.location.pathname + window.location.search) window.history[ajouter ? "pushState" : "replaceState"](null, "", url);
  }, []);
  useEffect(() => {
    const retour = () => { const a = lireAdresse(); setCanalId(a.c); setFilId(a.fil); };
    window.addEventListener("popstate", retour);
    return () => window.removeEventListener("popstate", retour);
  }, []);
  // Sur ordinateur, on ouvre #général d'office ; sur téléphone, la liste d'abord. Conversation disparue → retour.
  useEffect(() => {
    if (!etat) return;
    if (canalId && !etat.canaux.some((c) => c.id === canalId)) aller(null, null, false);
    else if (!canalId && surOrdi()) {
      const g = etat.canaux.find((c) => c.general);
      if (g) aller(g.id, null, false);
    }
  }, [etat, canalId, aller]);

  // ── Lu ──
  const minuterieLu = useRef<ReturnType<typeof setTimeout>>();
  const marquerLu = useCallback((c: string) => {
    clearTimeout(minuterieLu.current);
    minuterieLu.current = setTimeout(() => {
      if (document.visibilityState === "visible" && courant.current.canalId === c) api(`canaux/${c}/lu`, { method: "POST" }).catch(() => {});
    }, 600);
  }, []);
  useEffect(() => {
    const vu = () => { if (document.visibilityState === "visible" && courant.current.canalId) marquerLu(courant.current.canalId); };
    document.addEventListener("visibilitychange", vu);
    return () => document.removeEventListener("visibilitychange", vu);
  }, [marquerLu]);

  // ── Défilement ──
  const enBas = (z: HTMLDivElement | null) => !z || z.scrollHeight - z.scrollTop - z.clientHeight < 140;
  const descendre = (z: HTMLDivElement | null) => requestAnimationFrame(() => { if (z) z.scrollTop = z.scrollHeight; });

  // ── Messages du canal ──
  const chargerListe = useCallback(async (c: string) => {
    try {
      const r = await api<{ messages: Message[]; plusAnciens: boolean }>(`canaux/${c}/messages`);
      if (courant.current.canalId !== c) return;
      setListe({ canalId: c, ...r });
      descendre(zoneMessages.current);
      marquerLu(c);
    } catch (e) {
      setErreur((e as Error).message);
    }
  }, [marquerLu]);
  useEffect(() => {
    setListe(null);
    if (canalId) chargerListe(canalId);
  }, [canalId, chargerListe]);

  const chargerAnciens = async () => {
    if (!liste?.messages.length || anciens) return;
    setAnciens(true);
    const z = zoneMessages.current;
    const hauteur = z?.scrollHeight ?? 0;
    try {
      const r = await api<{ messages: Message[]; plusAnciens: boolean }>(`canaux/${liste.canalId}/messages?avant=${encodeURIComponent(liste.messages[0].createdAt)}`);
      setListe((l) => (l && l.canalId === liste.canalId ? { ...l, messages: [...r.messages, ...l.messages], plusAnciens: r.plusAnciens } : l));
      requestAnimationFrame(() => { if (z) z.scrollTop += z.scrollHeight - hauteur; });
    } finally {
      setAnciens(false);
    }
  };

  // ── Fil ──
  const chargerFil = useCallback(async (c: string, f: string) => {
    try {
      const r = await api<{ parent: Message; messages: Message[] }>(`canaux/${c}/messages?fil=${f}`);
      if (courant.current.filId !== f) return;
      setFil(r);
      descendre(zoneFil.current);
    } catch {
      setFil(null);
    }
  }, []);
  useEffect(() => {
    setFil(null);
    if (canalId && filId) chargerFil(canalId, filId);
  }, [canalId, filId, chargerFil]);

  // ── Mises à jour locales ──
  const remplacer = (m: Message) => {
    setListe((l) => (l && l.canalId === m.canalId ? { ...l, messages: l.messages.map((x) => (x.id === m.id ? m : x)) } : l));
    setFil((f) => (f ? { parent: f.parent.id === m.id ? m : f.parent, messages: f.messages.map((x) => (x.id === m.id ? m : x)) } : f));
  };
  const ajouter = (m: Message) => {
    if (m.parentId === null) {
      const z = zoneMessages.current;
      const enBasAvant = enBas(z) || m.auteur?.id === moi;
      setListe((l) => (l && l.canalId === m.canalId && !l.messages.some((x) => x.id === m.id) ? { ...l, messages: [...l.messages, m] } : l));
      if (enBasAvant) descendre(z);
    } else {
      const z = zoneFil.current;
      const enBasAvant = enBas(z) || m.auteur?.id === moi;
      setFil((f) => (f && f.parent.id === m.parentId && !f.messages.some((x) => x.id === m.id) ? { ...f, messages: [...f.messages, m] } : f));
      if (enBasAvant) descendre(z);
    }
  };
  const ajouterRef = useRef(ajouter);
  ajouterRef.current = ajouter;

  // ── Temps réel ──
  useEffect(
    () =>
      abonner(async (e: EvenementChat) => {
        const { canalId: c, filId: f } = courant.current;
        if (e.t === "reconnexion") {
          chargerEtat();
          if (c) chargerListe(c);
          if (c && f) chargerFil(c, f);
          return;
        }
        if (e.t === "canal" || e.t === "lu" || e.t === "message") chargerEtat();
        if (e.t === "message" && e.canalId === c && (e.parentId === null || e.parentId === f)) {
          try {
            ajouterRef.current(await api<Message>(`messages/${e.messageId}`));
            if (e.parentId === null && e.auteurId !== null) marquerLu(c);
          } catch {}
        }
        if (e.t === "maj" && e.canalId === c) {
          try {
            remplacer(await api<Message>(`messages/${e.messageId}`));
          } catch {}
        }
      }),
    [abonner, chargerEtat, chargerListe, chargerFil, marquerLu],
  );

  /** Après une création / un « rejoindre » : on relit la liste AVANT d'ouvrir (sinon la
   *  conversation, encore inconnue de l'écran, passerait pour disparue). */
  const ouvrirApres = async (id: string) => {
    setDialogue(null);
    try {
      setEtat(await api<Etat>("etat"));
    } catch {}
    aller(id);
  };

  // ── Actions ──
  const membresCanal = useMemo(() => (etat && canal ? etat.utilisateurs.filter((u) => canal.membres.includes(u.id)) : []), [etat, canal]);
  const envoyer = (parentId: string | null) => async (form: FormData) => {
    if (!canalId) return;
    if (parentId) form.set("parentId", parentId);
    ajouter(await api<Message>(`canaux/${canalId}/messages`, { method: "POST", body: form }));
  };
  // Échec d'une action : message persistant (reste jusqu'à ce qu'on le ferme), à la place de alert().
  const signalerErreur = (e: unknown) => toast.error(e instanceof Error ? e.message : "Erreur", { duration: Infinity, closeButton: true });
  const reagir = (id: string, emoji: string) => api(`messages/${id}/reactions`, { method: "POST", json: { emoji } }).catch(signalerErreur);
  const modifier = async (id: string, texte: string) => remplacer(await api<Message>(`messages/${id}`, { method: "PATCH", json: { texte: encoderMentions(texte, membresCanal) } }));
  const supprimer = async (id: string) => {
    if ((await confirmer("Supprimer ce message ? Il sera remplacé par « Message supprimé » pour tout le monde."))) api(`messages/${id}`, { method: "DELETE" }).catch(signalerErreur);
  };

  if (!etat) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        {erreur ? <p role="alert" className="text-destructive">{erreur}</p> : <Loader2 className="h-5 w-5 animate-spin" />}
      </div>
    );
  }

  const canauxPublics = etat.canaux.filter((c) => c.type === "CANAL").sort((a, b) => (a.general ? -1 : b.general ? 1 : (a.nom ?? "").localeCompare(b.nom ?? "", "fr")));
  const prives = etat.canaux.filter((c) => c.type === "PRIVE").sort((a, b) => (b.dernierMessageLe ?? "").localeCompare(a.dernierMessageLe ?? ""));
  const titre = canal ? nomConversation(canal, moi, noms) : "";

  const rendreMessages = (ms: Message[], dansFil: boolean) =>
    ms.map((m, i) => {
      const prec = ms[i - 1];
      const nouveauJour = !prec || jour(prec.createdAt) !== jour(m.createdAt);
      const compact = !nouveauJour && !!prec && !prec.supprime && prec.auteur?.id === m.auteur?.id && new Date(m.createdAt).getTime() - new Date(prec.createdAt).getTime() < 5 * 60_000;
      return (
        <div key={m.id}>
          {nouveauJour && !dansFil && (
            <div className="my-3 flex items-center gap-3 px-4 text-xs font-medium text-muted-foreground">
              <span className="h-px flex-1 bg-border" />
              <span className="first-letter:uppercase">{libelleJour(m.createdAt)}</span>
              <span className="h-px flex-1 bg-border" />
            </div>
          )}
          <MessageChat
            m={m}
            compact={compact}
            moi={moi}
            admin={etat.admin}
            noms={noms}
            dansFil={dansFil}
            choisi={choisi === m.id}
            onChoisir={() => setChoisi((x) => (x === m.id ? null : m.id))}
            onFil={() => aller(canalId, m.id)}
            onReagir={(e) => reagir(m.id, e)}
            onModifier={(t) => modifier(m.id, t)}
            onSupprimer={() => supprimer(m.id)}
          />
        </div>
      );
    });

  return (
    <div data-chat className="flex h-full overflow-hidden rounded-xl border bg-card">
      {/* ── Liste des conversations ── */}
      <aside className={cn("w-full shrink-0 flex-col border-r md:flex md:w-64", canalId ? "hidden" : "flex")} aria-label="Conversations">
        <div className="flex h-14 items-center border-b px-4">
          <h2 className="font-semibold">Chat</h2>
        </div>
        <nav className="flex-1 space-y-4 overflow-y-auto py-3">
          <Section titre="Canaux" onAjouter={() => setDialogue("canal")} libelleAjouter="Nouveau canal">
            {canauxPublics.map((c) => <Entree key={c.id} c={c} actif={c.id === canalId} nom={c.nom ?? ""} icone={<Hash className="h-4 w-4" />} onClick={() => aller(c.id)} />)}
            {etat.bureau && (
              <button type="button" onClick={() => setDialogue("parcourir")} className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted">
                <Compass className="h-4 w-4" /> Parcourir les canaux
              </button>
            )}
          </Section>
          <Section titre="Messages privés" onAjouter={() => setDialogue("prive")} libelleAjouter="Nouveau message privé">
            {prives.length === 0 && <p className="px-3 text-xs text-muted-foreground">Aucun pour l'instant.</p>}
            {prives.map((c) => <Entree key={c.id} c={c} actif={c.id === canalId} nom={nomConversation(c, moi, noms)} icone={<Lock className="h-3.5 w-3.5" />} onClick={() => aller(c.id)} />)}
          </Section>
        </nav>
        <BoutonNotifications />
      </aside>

      {/* ── Conversation ── */}
      {canal ? (
        <section
          className={cn("relative min-w-0 flex-1 flex-col", filId ? "hidden lg:flex" : "flex")}
          aria-label={titre}
          onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setGlisse(true); } }}
          onDragLeave={(e) => { if (e.currentTarget === e.target) setGlisse(false); }}
          onDrop={(e) => { e.preventDefault(); setGlisse(false); composer.current?.ajouterFichiers([...e.dataTransfer.files]); }}
        >
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3 md:px-4">
            <button type="button" aria-label="Retour aux conversations" onClick={() => aller(null)} className="rounded-md p-1.5 hover:bg-muted md:hidden">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="flex items-center gap-1 truncate font-semibold" data-titre-conversation>
                {canal.type === "CANAL" ? <Hash className="h-4 w-4 shrink-0" /> : <Lock className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">{titre}</span>
                {canal.sourdine && <BellOff className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="En sourdine" />}
              </h1>
              {canal.sujet && <p className="truncate text-xs text-muted-foreground">{canal.sujet}</p>}
            </div>
            <button type="button" onClick={() => setDialogue("reglages")} className="flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-muted" aria-label="Membres et réglages">
              <Users className="h-4 w-4" /> {canal.membres.length}
              <Settings2 className="ml-1 h-4 w-4" />
            </button>
          </header>

          <div ref={zoneMessages} className="flex-1 overflow-y-auto pb-2" data-fil-messages>
            {!liste ? (
              <div className="flex h-full items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : (
              <>
                {liste.plusAnciens ? (
                  <div className="py-3 text-center">
                    <button type="button" onClick={chargerAnciens} disabled={anciens} className="rounded-full border px-3 py-1 text-xs hover:bg-muted">
                      {anciens ? "Chargement…" : "Messages plus anciens"}
                    </button>
                  </div>
                ) : (
                  <div className="px-4 pb-2 pt-8">
                    <p className="text-lg font-semibold">{canal.type === "CANAL" ? `Bienvenue dans #${canal.nom}` : `Conversation privée avec ${titre}`}</p>
                    <p className="text-sm text-muted-foreground">{canal.type === "CANAL" ? canal.sujet ?? "Le début du canal." : "Seules les personnes de cette conversation la voient."}</p>
                  </div>
                )}
                {rendreMessages(liste.messages, false)}
              </>
            )}
          </div>
          <Composer ref={composer} key={canal.id} membres={membresCanal} moi={moi} onEnvoyer={envoyer(null)} etiquette="Message" placeholder={canal.type === "CANAL" ? `Écrire dans #${canal.nom}` : `Écrire à ${titre}`} />
          {glisse && (
            <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary/5 text-sm font-medium text-primary">
              Déposer pour joindre au message
            </div>
          )}
        </section>
      ) : (
        <div className="hidden flex-1 items-center justify-center text-sm text-muted-foreground md:flex">Choisissez une conversation.</div>
      )}

      {/* ── Fil ── */}
      {canal && filId && (
        <aside className="flex w-full min-w-0 flex-col border-l lg:w-96 lg:shrink-0" aria-label="Fil de discussion" data-fil>
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">Fil</h2>
              <p className="truncate text-xs text-muted-foreground">{canal.type === "CANAL" ? `#${canal.nom}` : titre}</p>
            </div>
            <button type="button" aria-label="Fermer le fil" onClick={() => aller(canalId)} className="rounded-md p-1.5 hover:bg-muted"><X className="h-5 w-5" /></button>
          </header>
          <div ref={zoneFil} className="flex-1 overflow-y-auto pb-2">
            {!fil ? (
              <div className="flex h-full items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : (
              <>
                {rendreMessages([fil.parent], true)}
                <p className="my-2 flex items-center gap-3 px-4 text-xs text-muted-foreground">
                  <span>{fil.messages.length} réponse{fil.messages.length > 1 ? "s" : ""}</span>
                  <span className="h-px flex-1 bg-border" />
                </p>
                {rendreMessages(fil.messages, true)}
              </>
            )}
          </div>
          {fil && !fil.parent.supprime && <Composer key={filId} membres={membresCanal} moi={moi} onEnvoyer={envoyer(filId)} etiquette="Réponse" placeholder="Répondre dans le fil" />}
        </aside>
      )}

      <DialogueNouveauCanal ouvert={dialogue === "canal"} onFermer={() => setDialogue(null)} users={etat.utilisateurs} moi={moi} onCree={ouvrirApres} />
      <DialogueNouveauPrive ouvert={dialogue === "prive"} onFermer={() => setDialogue(null)} users={etat.utilisateurs} moi={moi} onOuvert={ouvrirApres} />
      <DialogueParcourir ouvert={dialogue === "parcourir"} onFermer={() => setDialogue(null)} onOuvrir={ouvrirApres} />
      {canal && (
        <DialogueCanal
          ouvert={dialogue === "reglages"}
          onFermer={() => setDialogue(null)}
          canal={canal}
          users={etat.utilisateurs}
          moi={moi}
          admin={etat.admin}
          titre={canal.type === "CANAL" ? `#${canal.nom}` : titre}
          onQuitte={() => { setDialogue(null); aller(null); chargerEtat(); }}
        />
      )}
    </div>
  );
}

function Section({ titre, onAjouter, libelleAjouter, children }: { titre: string; onAjouter: () => void; libelleAjouter: string; children: React.ReactNode }) {
  return (
    <div className="px-2">
      <div className="mb-1 flex items-center px-2">
        <h3 className="flex-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">{titre}</h3>
        <button type="button" aria-label={libelleAjouter} title={libelleAjouter} onClick={onAjouter} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function Entree({ c, actif, nom, icone, onClick }: { c: Canal; actif: boolean; nom: string; icone: React.ReactNode; onClick: () => void }) {
  const compte = c.type === "PRIVE" ? c.nonLus : c.mentions;
  const nonLu = c.nonLus > 0 && !c.sourdine;
  return (
    <button
      type="button"
      onClick={onClick}
      data-conversation={c.id}
      aria-current={actif ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm",
        actif ? "bg-primary/10 text-primary" : "hover:bg-muted",
        nonLu ? "font-semibold text-foreground" : !actif && "text-muted-foreground",
        c.sourdine && "opacity-60",
      )}
    >
      <span className="shrink-0 opacity-70">{icone}</span>
      <span className="min-w-0 flex-1 truncate">{nom}</span>
      {compte > 0 && <span data-non-lus className="rounded-full bg-destructive px-1.5 text-2xs font-bold leading-5 text-white">{compte}</span>}
    </button>
  );
}
