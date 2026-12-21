"use client";

import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Loader2, Paperclip, SendHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { MAX_UPLOAD_MB } from "@/lib/upload-client";
import { encoderMentions, PJ_MAX, TEXTE_MAX } from "@/lib/chat/texte";
import type { Utilisateur } from "./types";

export interface ComposerHandle {
  ajouterFichiers: (f: File[]) => void;
  focus: () => void;
}

/**
 * Zone d'écriture : Entrée envoie, Maj+Entrée = nouvelle ligne ; « @ » ouvre la liste des
 * membres (↑↓, Entrée/Tab, Échap) ; trombone, glisser-déposer ou coller pour joindre des fichiers.
 * En cas d'échec, le texte et les fichiers restent là.
 */
export const Composer = forwardRef<ComposerHandle, {
  placeholder: string;
  membres: Utilisateur[];
  moi: string;
  onEnvoyer: (form: FormData) => Promise<void>;
  etiquette: string;
}>(function Composer({ placeholder, membres, moi, onEnvoyer, etiquette }, ref) {
  const [texte, setTexte] = useState("");
  const [fichiers, setFichiers] = useState<File[]>([]);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<{ debut: number; requete: string; index: number } | null>(null);
  const zone = useRef<HTMLTextAreaElement>(null);
  const champFichier = useRef<HTMLInputElement>(null);

  const ajouterFichiers = (f: File[]) => {
    setErreur(null);
    setFichiers((avant) => {
      const tous = [...avant, ...f].slice(0, PJ_MAX);
      if (avant.length + f.length > PJ_MAX) setErreur(`${PJ_MAX} fichiers au maximum par message.`);
      if (tous.reduce((s, x) => s + x.size, 0) > MAX_UPLOAD_MB * 1024 * 1024) {
        setErreur(`Fichiers trop lourds (${MAX_UPLOAD_MB} Mo en tout au maximum).`);
        return avant;
      }
      return tous;
    });
  };
  useImperativeHandle(ref, () => ({ ajouterFichiers, focus: () => zone.current?.focus() }));

  // La zone grandit avec le texte (jusqu'à ~8 lignes), sur tous les navigateurs.
  useLayoutEffect(() => {
    const z = zone.current;
    if (!z) return;
    z.style.height = "auto";
    z.style.height = `${Math.min(z.scrollHeight, 192)}px`;
  }, [texte]);

  const candidats = suggestion
    ? membres.filter((u) => u.id !== moi && u.name.toLocaleLowerCase("fr").includes(suggestion.requete.toLocaleLowerCase("fr"))).slice(0, 6)
    : [];

  const detecter = (valeur: string, curseur: number) => {
    const avant = valeur.slice(0, curseur);
    const m = avant.match(/(^|\s)@([\p{L}\p{N}' -]{0,30})$/u);
    if (m && !m[2].includes("  ")) setSuggestion({ debut: curseur - m[2].length - 1, requete: m[2], index: 0 });
    else setSuggestion(null);
  };

  const choisir = (u: Utilisateur) => {
    if (!suggestion) return;
    const fin = suggestion.debut + 1 + suggestion.requete.length;
    const nouveau = `${texte.slice(0, suggestion.debut)}@${u.name} ${texte.slice(fin)}`;
    setTexte(nouveau);
    setSuggestion(null);
    const pos = suggestion.debut + u.name.length + 2;
    requestAnimationFrame(() => { zone.current?.focus(); zone.current?.setSelectionRange(pos, pos); });
  };

  const envoyer = async () => {
    if (envoi) return;
    const t = texte.trim();
    if (!t && fichiers.length === 0) return;
    if (t.length > TEXTE_MAX) return setErreur("Message trop long (8 000 caractères au maximum).");
    const form = new FormData();
    form.set("texte", encoderMentions(t, membres));
    for (const f of fichiers) form.append("fichiers", f, f.name);
    setEnvoi(true);
    setErreur(null);
    try {
      await onEnvoyer(form);
      setTexte("");
      setFichiers([]);
      requestAnimationFrame(() => zone.current?.focus());
    } catch (e) {
      setErreur((e as Error).message || "Envoi impossible.");
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="relative px-3 pb-3 md:px-4 md:pb-4">
      {candidats.length > 0 && (
        <ul role="listbox" aria-label="Mentionner" className="absolute bottom-full left-4 mb-1 w-64 overflow-hidden rounded-lg border bg-card shadow-lg">
          {candidats.map((u, i) => (
            <li key={u.id} role="option" aria-selected={i === suggestion!.index}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); choisir(u); }} className={cn("block w-full px-3 py-2 text-left text-sm", i === suggestion!.index ? "bg-primary/10 text-primary" : "hover:bg-muted")}>
                @{u.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="rounded-xl border bg-background focus-within:ring-2 focus-within:ring-ring">
        {fichiers.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-b p-2" data-pieces-a-envoyer>
            {fichiers.map((f, i) => (
              <span key={i} className="flex max-w-[14rem] items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs">
                <span className="truncate">{f.name}</span>
                <button type="button" aria-label={`Retirer ${f.name}`} onClick={() => setFichiers((x) => x.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-foreground">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-1 p-1.5">
          <button type="button" aria-label="Joindre des fichiers" title="Joindre des fichiers" onClick={() => champFichier.current?.click()} className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
            <Paperclip className="h-5 w-5" />
          </button>
          <input ref={champFichier} type="file" multiple hidden onChange={(e) => { ajouterFichiers([...(e.target.files ?? [])]); e.target.value = ""; }} />
          <textarea
            ref={zone}
            aria-label={etiquette}
            value={texte}
            placeholder={placeholder}
            rows={1}
            onChange={(e) => { setTexte(e.target.value); detecter(e.target.value, e.target.selectionStart); }}
            onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); ajouterFichiers(f); } }}
            onKeyDown={(e) => {
              if (candidats.length && suggestion) {
                if (e.key === "ArrowDown") { e.preventDefault(); return setSuggestion({ ...suggestion, index: (suggestion.index + 1) % candidats.length }); }
                if (e.key === "ArrowUp") { e.preventDefault(); return setSuggestion({ ...suggestion, index: (suggestion.index + candidats.length - 1) % candidats.length }); }
                if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return choisir(candidats[suggestion.index]); }
                if (e.key === "Escape") { e.preventDefault(); return setSuggestion(null); }
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); envoyer(); }
            }}
            className="max-h-48 min-h-[2.5rem] flex-1 resize-none bg-transparent px-1 py-2 text-sm outline-none"
          />
          <button
            type="button"
            aria-label="Envoyer"
            disabled={envoi || (!texte.trim() && fichiers.length === 0)}
            onClick={envoyer}
            className="rounded-md bg-primary p-2 text-primary-foreground transition-opacity disabled:opacity-40"
          >
            {envoi ? <Loader2 className="h-5 w-5 animate-spin" /> : <SendHorizontal className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {erreur && <p role="alert" className="mt-1 text-xs text-destructive">{erreur}</p>}
    </div>
  );
});
