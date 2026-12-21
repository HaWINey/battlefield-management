"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bot, ImagePlus, Loader2, MessageSquare, Send, Trash2, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn, formatCAD } from "@/lib/utils";
import type { MessageChat } from "@/lib/estimate/chat";
import { EditeurEstimation, type DonneesEditeur } from "./editeur";
import { annulerTourChat, chargerChatEstimation, discuterEstimation, effacerChatEstimation } from "./chat-actions";
import { confirmer } from "@/components/ui/confirmation";

const MAX_IMAGES = 4;
/** Image choisie → JPEG d'au plus 1600 px de côté (léger à envoyer, assez net pour lire un plan ou une photo). */
async function reduireImage(fichier: File): Promise<string> {
  const url = URL.createObjectURL(fichier);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("Image illisible")); i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext("2d");
    if (!g) throw new Error("Image illisible");
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}
const fourchette = (p: { min: number; max: number } | null | undefined) => (!p ? "—" : Math.abs(p.max - p.min) < 0.5 ? formatCAD(p.max) : `${formatCAD(p.min)} à ${formatCAD(p.max)}`);

/**
 * Écran d'estimation + chat « Faire la soumission avec Claude ». Claude modifie l'estimation par ses outils ;
 * après chaque tour, les nouvelles données du serveur remontent l'éditeur (clé) : tout reste modifiable à la main.
 */
export function EstimationAvecChat({ d, chatOuvert = false }: { d: DonneesEditeur; chatOuvert?: boolean }) {
  const router = useRouter();
  const [cle, setCle] = useState(0);
  const attendNouvellesDonnees = useRef(false);
  const [, startTransition] = useTransition();
  const verrou = d.statut === "VERROUILLE";

  // Nouvelles données reçues après un tour de chat → on remonte l'éditeur pour qu'il reparte de l'état du serveur.
  useEffect(() => {
    if (attendNouvellesDonnees.current) { attendNouvellesDonnees.current = false; setCle((k) => k + 1); }
  }, [d]);

  return (
    <div className="space-y-4">
      {!verrou && (
        <ChatEstimation id={d.id} ouvertInitial={chatOuvert} onModifie={() => { attendNouvellesDonnees.current = true; startTransition(() => router.refresh()); }} />
      )}
      <EditeurEstimation key={cle} d={d} />
    </div>
  );
}

function ChatEstimation({ id, onModifie, ouvertInitial }: { id: string; onModifie: () => void; ouvertInitial: boolean }) {
  const [ouvert, setOuvert] = useState(ouvertInitial);
  const [images, setImages] = useState<string[]>([]);
  const [annulation, setAnnulation] = useState(false);
  const choixFichier = useRef<HTMLInputElement>(null);
  const [messages, setMessages] = useState<MessageChat[] | null>(null);
  const [texte, setTexte] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const fin = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ouvert || messages !== null) return;
    chargerChatEstimation(id).then((r) => setMessages(r.ok ? r.messages ?? [] : []));
  }, [ouvert, messages, id]);
  useEffect(() => { fin.current?.scrollIntoView({ block: "end" }); }, [messages, envoi]);

  async function ajouterImages(fichiers: FileList | null) {
    if (!fichiers?.length) return;
    const place = MAX_IMAGES - images.length;
    if (place <= 0) { toast.error(`${MAX_IMAGES} images au plus par message`); return; }
    const choisis = [...fichiers].filter((f) => f.type.startsWith("image/")).slice(0, place);
    try {
      const reduites = await Promise.all(choisis.map(reduireImage));
      setImages((x) => [...x, ...reduites]);
      if (fichiers.length > choisis.length) toast.message(`${MAX_IMAGES} images au plus par message : les autres n'ont pas été ajoutées.`);
    } catch {
      toast.error("Image illisible : essayez une photo JPEG ou PNG.");
    }
  }

  async function annuler() {
    if (annulation || envoi) return;
    if (!(await confirmer("Annuler les derniers changements de Claude ? L'estimation revient à son état d'avant."))) return;
    setAnnulation(true);
    try {
      const r = await annulerTourChat(id);
      if (!r.ok) { toast.error(r.error ?? "Échec"); return; }
      setMessages(r.messages ?? []);
      toast.success("Changements annulés : l'estimation est revenue à son état d'avant.");
      onModifie();
    } finally {
      setAnnulation(false);
    }
  }

  async function envoyer() {
    const m = texte.trim();
    const jointes = images;
    if ((!m && !jointes.length) || envoi) return;
    setEnvoi(true);
    setMessages((x) => [...(x ?? []), { role: "user", texte: m || "Voici des images de référence pour cette soumission.", ...(jointes.length ? { images: jointes.length } : {}), le: new Date().toISOString() }]);
    setTexte("");
    setImages([]);
    try {
      const r = await discuterEstimation(id, m, jointes);
      if (!r.ok) { toast.error(r.error ?? "Échec"); setMessages((x) => (x ?? []).slice(0, -1)); setTexte(m); setImages(jointes); return; }
      setMessages(r.messages ?? []);
      if (r.actions?.length) onModifie();
    } finally {
      setEnvoi(false);
    }
  }

  // Seul le DERNIER tour qui a modifié l'estimation peut être annulé.
  const dernierModifie = (() => { const l = messages ?? []; for (let i = l.length - 1; i >= 0; i--) if (l[i].role === "assistant" && l[i].actions?.length) return l[i].annule ? -1 : i; return -1; })();

  if (!ouvert) {
    return (
      <button type="button" onClick={() => setOuvert(true)} data-chat-ouvrir
        className="flex w-full items-center gap-3 rounded-lg border border-dashed bg-card p-3 text-left text-sm hover:bg-muted/50">
        <MessageSquare className="h-5 w-5 shrink-0 text-primary" />
        <span><span className="font-medium">Faire ou modifier la soumission avec Claude</span><span className="block text-muted-foreground">Dis ce qu&apos;il faut changer (« passe au pavé Permacon », « fais 3 gammes », « descends à 12 000 $ ») ou joins une photo, un plan. Chaque changement peut être annulé. Tu modifies ensuite chaque élément ci-dessous.</span></span>
      </button>
    );
  }

  return (
    <section className="rounded-lg border bg-card" data-chat-estimation>
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <Bot className="h-4 w-4 text-primary" />
        <p className="flex-1 text-sm font-medium">Soumission avec Claude</p>
        {messages && messages.length > 0 && (
          <Button size="sm" variant="ghost" title="Effacer la conversation (l'estimation ne change pas)" disabled={envoi}
            onClick={async () => { if (!(await confirmer("Effacer la conversation ? L'estimation ne change pas."))) return; const r = await effacerChatEstimation(id); if (r.ok) setMessages([]); }}>
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setOuvert(false)} title="Réduire"><X className="h-4 w-4" /></Button>
      </header>
      <div className="max-h-[28rem] space-y-3 overflow-y-auto p-3 text-sm">
        {messages === null && <p className="text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Chargement…</p>}
        {messages?.length === 0 && (
          <p className="text-muted-foreground">Ex. : « Resurfaçage de 2 comptoirs en béton, 45 pi² en tout, 30 pi lin. de chants, 3 couches de scellant. Compte 14 h pour le meulage. Le scellant est à 89 $ le gallon chez mon fournisseur. »</p>
        )}
        {messages?.map((m, i) => (
          <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
            <div className={cn("max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2", m.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted")}>
              {texteRiche(m.texte)}
              {m.images ? <p className="mt-1 text-xs opacity-80">📎 {m.images} image{m.images > 1 ? "s" : ""} jointe{m.images > 1 ? "s" : ""}</p> : null}
              {m.actions && m.actions.length > 0 && (
                <div className={cn("mt-2 space-y-1 border-t border-foreground/10 pt-2 text-xs", m.annule && "opacity-60")} data-chat-changements>
                  <ul className={cn("space-y-0.5 opacity-80", m.annule && "line-through")}>
                    {m.actions.map((a, j) => <li key={j}>✓ {a}</li>)}
                  </ul>
                  {m.prixAvant !== undefined && (
                    <p className="font-medium">Prix avant taxes : {fourchette(m.prixAvant)} → {fourchette(m.prixApres)}</p>
                  )}
                  {m.annule ? (
                    <p className="font-medium">Changements annulés.</p>
                  ) : i === dernierModifie && (
                    <button type="button" disabled={annulation || envoi} onClick={() => void annuler()} data-chat-annuler
                      className="inline-flex items-center gap-1 rounded-md border border-foreground/20 bg-background px-2 py-1 font-medium hover:bg-muted disabled:opacity-50">
                      {annulation ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />} Annuler ces changements
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
        {envoi && <p className="text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Claude travaille sur l&apos;estimation…</p>}
        <div ref={fin} />
      </div>
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t px-2 pt-2" data-chat-images>
          {images.map((src, i) => (
            <span key={i} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local d'une image jointe (data URL) */}
              <img src={src} alt={`Image jointe ${i + 1}`} className="h-16 w-16 rounded-md border object-cover" />
              <button type="button" aria-label={`Retirer l'image ${i + 1}`} onClick={() => setImages((x) => x.filter((_, j) => j !== i))} className="absolute -right-1.5 -top-1.5 rounded-full border bg-background p-0.5 shadow"><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2 border-t p-2">
        <input ref={choixFichier} type="file" accept="image/*" multiple hidden data-chat-fichier onChange={(e) => { void ajouterImages(e.target.files); e.target.value = ""; }} />
        <Button type="button" variant="outline" onClick={() => choixFichier.current?.click()} disabled={envoi || images.length >= MAX_IMAGES} aria-label="Joindre une image" title="Joindre une photo du chantier, un plan ou une image d'inspiration (4 au plus)"><ImagePlus className="h-4 w-4" /></Button>
        <Textarea value={texte} onChange={(e) => setTexte(e.target.value)} rows={2} placeholder="Décris les travaux, demande un changement, ou joins une image…" disabled={envoi}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void envoyer(); } }}
          onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void ajouterImages(e.clipboardData.files); } }} className="min-h-0 resize-none" />
        <Button onClick={() => void envoyer()} disabled={envoi || (!texte.trim() && !images.length)} aria-label="Envoyer"><Send className="h-4 w-4" /></Button>
      </div>
    </section>
  );
}

/** **gras** du modèle → <strong> (aucun HTML interprété). */
function texteRiche(t: string) {
  return t.split(/(\*\*[^*]+\*\*)/g).map((bout, i) => (bout.startsWith("**") && bout.endsWith("**") && bout.length > 4 ? <strong key={i}>{bout.slice(2, -2)}</strong> : bout));
}
