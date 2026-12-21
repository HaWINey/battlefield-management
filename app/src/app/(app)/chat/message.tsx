"use client";

import { useState } from "react";
import { FileText, MessageSquareReply, Pencil, SmilePlus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { EMOJIS, morceaux, texteLisible } from "@/lib/chat/texte";
import type { Message } from "./types";

const heure = (iso: string) => new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" }).format(new Date(iso));
const taille = (o: number | null) => (o == null ? "" : o < 1024 * 1024 ? `${Math.max(1, Math.round(o / 1024))} Ko` : `${(o / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`);

export function initiales(nom: string) {
  return nom.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
}

/** Texte d'un message : liens et mentions, AUCUN HTML injecté. */
export function TexteMessage({ texte, noms, moi }: { texte: string; noms: Map<string, string>; moi: string }) {
  return (
    <span className="whitespace-pre-wrap break-words">
      {morceaux(texte).map((m, i) =>
        m.t === "texte" ? (
          <span key={i}>{m.v}</span>
        ) : m.t === "lien" ? (
          <a key={i} href={m.v} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2">
            {m.v}
          </a>
        ) : (
          <span key={i} data-mention={m.id} className={cn("rounded px-0.5 font-medium", m.id === moi ? "bg-warning/30 text-foreground" : "bg-primary/10 text-primary")}>
            @{noms.get(m.id) ?? "ancien compte"}
          </span>
        ),
      )}
    </span>
  );
}

export function MessageChat({
  m, compact, moi, admin, noms, dansFil, choisi, onChoisir, onFil, onReagir, onModifier, onSupprimer,
}: {
  m: Message;
  compact: boolean;
  moi: string;
  admin: boolean;
  noms: Map<string, string>;
  dansFil: boolean;
  choisi: boolean;
  onChoisir: () => void;
  onFil: () => void;
  onReagir: (emoji: string) => void;
  onModifier: (texte: string) => Promise<void>;
  onSupprimer: () => void;
}) {
  const [emojis, setEmojis] = useState(false);
  const [edition, setEdition] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const mien = m.auteur?.id === moi;
  const nom = m.auteur?.name ?? "Ancien compte";
  const mentionneMoi = !m.supprime && m.texte.includes(`<@${moi}>`);

  const enregistrer = async () => {
    if (edition === null) return;
    try {
      await onModifier(edition);
      setEdition(null);
      setErreur(null);
    } catch (e) {
      setErreur((e as Error).message);
    }
  };

  return (
    <div
      data-message={m.id}
      onClick={onChoisir}
      className={cn("group relative flex gap-2.5 px-4 py-0.5 hover:bg-muted/40", !compact && "mt-2 pt-1.5", mentionneMoi && "border-l-2 border-warning bg-warning/5", choisi && "bg-muted/40")}
    >
      <div className="w-9 shrink-0">
        {compact ? (
          <span className="invisible block pt-0.5 text-right text-xs text-muted-foreground group-hover:visible">{heure(m.createdAt)}</span>
        ) : (
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-xs font-semibold text-primary">{initiales(nom)}</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {!compact && (
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold">{nom}</span>
            <span className="text-xs text-muted-foreground">{heure(m.createdAt)}</span>
          </div>
        )}
        {m.supprime ? (
          <p className="text-sm italic text-muted-foreground">Message supprimé.</p>
        ) : edition !== null ? (
          <div onClick={(e) => e.stopPropagation()}>
            <textarea
              autoFocus
              aria-label="Modifier le message"
              value={edition}
              onChange={(e) => setEdition(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enregistrer(); }
                if (e.key === "Escape") setEdition(null);
              }}
              className="w-full rounded-md border bg-background p-2 text-sm"
              rows={Math.min(8, edition.split("\n").length + 1)}
            />
            <p className="text-xs text-muted-foreground">Entrée pour enregistrer · Échap pour annuler {erreur && <span className="text-destructive">— {erreur}</span>}</p>
          </div>
        ) : (
          <p className="text-sm leading-relaxed">
            {m.texte && <TexteMessage texte={m.texte} noms={noms} moi={moi} />}
            {m.modifie && <span className="ml-1 text-xs text-muted-foreground">(modifié)</span>}
          </p>
        )}

        {m.pj.length > 0 && (
          <div className="mt-1 flex flex-wrap items-start gap-2">
            {m.pj.map((p) =>
              p.type?.startsWith("image/") ? (
                <a key={p.id} href={`/api/files/${p.id}`} target="_blank" rel="noopener" className="block overflow-hidden rounded-lg border" onClick={(e) => e.stopPropagation()}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/files/${p.id}?w=480`} alt={p.nom} loading="lazy" className="max-h-60 max-w-[min(20rem,70vw)] object-cover" />
                </a>
              ) : (
                <a key={p.id} href={`/api/files/${p.id}?download=1`} className="flex max-w-xs items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted" onClick={(e) => e.stopPropagation()}>
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{p.nom}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{taille(p.taille)}</span>
                </a>
              ),
            )}
          </div>
        )}

        {m.reactions.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {m.reactions.map((r) => (
              <button
                key={r.emoji}
                type="button"
                data-reaction={r.emoji}
                title={r.userIds.map((id) => noms.get(id) ?? "?").join(", ")}
                onClick={(e) => { e.stopPropagation(); onReagir(r.emoji); }}
                className={cn("flex h-6 items-center gap-1 rounded-full border px-2 text-xs", r.userIds.includes(moi) ? "border-primary bg-primary/10" : "hover:bg-muted")}
              >
                <span>{r.emoji}</span>
                <span className="font-medium">{r.userIds.length}</span>
              </button>
            ))}
          </div>
        )}

        {!dansFil && m.nbReponses > 0 && (
          <button type="button" data-ouvrir-fil onClick={(e) => { e.stopPropagation(); onFil(); }} className="mt-1 text-xs font-medium text-primary hover:underline">
            {m.nbReponses} réponse{m.nbReponses > 1 ? "s" : ""}
            {m.derniereReponseLe && <span className="ml-1.5 font-normal text-muted-foreground">dernière à {heure(m.derniereReponseLe)}</span>}
          </button>
        )}
      </div>

      {!m.supprime && edition === null && (
        <div
          className={cn("absolute -top-3 right-3 z-10 items-center gap-0.5 rounded-lg border bg-card p-0.5 shadow-sm", choisi ? "flex" : "hidden md:group-hover:flex")}
          onClick={(e) => e.stopPropagation()}
        >
          <Outil titre="Réagir" onClick={() => setEmojis((v) => !v)}><SmilePlus className="h-4 w-4" /></Outil>
          {!dansFil && <Outil titre="Répondre dans un fil" onClick={onFil}><MessageSquareReply className="h-4 w-4" /></Outil>}
          {mien && <Outil titre="Modifier" onClick={() => setEdition(texteLisible(m.texte, noms))}><Pencil className="h-4 w-4" /></Outil>}
          {(mien || admin) && <Outil titre="Supprimer" onClick={onSupprimer}><Trash2 className="h-4 w-4" /></Outil>}
          {emojis && (
            <div className="absolute right-0 top-9 flex gap-0.5 rounded-lg border bg-card p-1 shadow-md" role="menu" aria-label="Réactions">
              {EMOJIS.map((e) => (
                <button key={e} type="button" role="menuitem" className="rounded p-1 text-lg hover:bg-muted" onClick={() => { onReagir(e); setEmojis(false); }}>
                  {e}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Outil({ titre, onClick, children }: { titre: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" title={titre} aria-label={titre} onClick={onClick} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
      {children}
    </button>
  );
}
