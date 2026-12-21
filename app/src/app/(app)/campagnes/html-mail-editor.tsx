"use client";

import { useEffect, useRef, useState } from "react";
import { Bold, Italic, Underline, Heading, List, Link2, Pilcrow, Eye, Code, Pencil } from "lucide-react";
import { demander } from "@/components/ui/confirmation";

/** Pied CASL (identique au serveur) — pour l'aperçu final « comme le destinataire ». */
const piedCasl = (nomEntreprise: string) =>
  `<hr style="margin:24px 0;border:none;border-top:1px solid #e5e7eb;" />` +
  `<p style="font-size:12px;color:#6b7280">Vous recevez ce courriel parce que vous avez fait affaire avec ${nomEntreprise}. ` +
  `Pour ne plus recevoir ce type de courriel, répondez simplement « désabonner ».</p>`;

type Mode = "modifier" | "code" | "apercu";

/**
 * Éditeur de courriel HTML brandé : on visualise le rendu ET on modifie les
 * éléments directement (contentEditable + petite barre d'outils), avec bascule
 * vers le code brut et un aperçu final (personnalisé + pied CASL, lecture seule).
 */
export function HtmlMailEditor({ value, onChange, nomEntreprise }: { value: string; onChange: (html: string) => void; nomEntreprise: string }) {
  const [mode, setMode] = useState<Mode>("modifier");
  const editorRef = useRef<HTMLDivElement>(null);

  // Pousse la valeur externe (édition code / IA) dans l'éditeur visuel sans
  // réinitialiser le curseur pendant la frappe (on n'écrit que si ça diffère).
  useEffect(() => {
    if (mode !== "modifier") return;
    const el = editorRef.current;
    if (el && el.innerHTML !== value) el.innerHTML = value || "";
  }, [value, mode]);

  const sync = () => {
    const el = editorRef.current;
    if (el) onChange(el.innerHTML);
  };

  const cmd = (command: string, arg?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, arg);
    sync();
  };

  const insererLien = async () => {
    // La fenêtre du CRM prend le focus : la sélection de l'éditeur est gardée, puis remise avant de créer le lien.
    const sel = window.getSelection();
    const plage = sel && sel.rangeCount && editorRef.current?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    const url = (await demander({ titre: "Insérer un lien", libelle: "Adresse du lien", valeur: "https://", type: "url", action: "Insérer" }))?.trim();
    if (!url || url === "https://") return;
    editorRef.current?.focus();
    if (plage) { const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(plage); }
    cmd("createLink", url);
  };

  const insererToken = (token: string) => {
    editorRef.current?.focus();
    document.execCommand("insertText", false, token);
    sync();
  };

  const perso = (html: string) =>
    html.replaceAll("{prenom}", "Marie").replaceAll("{nom}", "Marie Tremblay");

  const btn = "flex h-8 w-8 items-center justify-center rounded hover:bg-muted";
  const tab = (m: Mode) =>
    `flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
      mode === m ? "bg-primary text-primary-foreground" : "hover:bg-muted"
    }`;

  return (
    <div className="rounded-md border">
      {/* Onglets */}
      <div className="flex items-center gap-1 border-b bg-muted/30 p-1.5">
        <button type="button" className={tab("modifier")} onClick={() => setMode("modifier")}>
          <Pencil className="h-3.5 w-3.5" /> Modifier
        </button>
        <button type="button" className={tab("code")} onClick={() => setMode("code")}>
          <Code className="h-3.5 w-3.5" /> Code HTML
        </button>
        <button type="button" className={tab("apercu")} onClick={() => setMode("apercu")}>
          <Eye className="h-3.5 w-3.5" /> Aperçu final
        </button>
      </div>

      {/* Barre d'outils (mode Modifier) */}
      {mode === "modifier" && (
        <div className="flex flex-wrap items-center gap-0.5 border-b p-1">
          <button type="button" title="Gras" className={btn} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("bold")}><Bold className="h-4 w-4" /></button>
          <button type="button" title="Italique" className={btn} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("italic")}><Italic className="h-4 w-4" /></button>
          <button type="button" title="Souligné" className={btn} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("underline")}><Underline className="h-4 w-4" /></button>
          <span className="mx-1 h-5 w-px bg-border" />
          <button type="button" title="Titre" className={btn} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("formatBlock", "H2")}><Heading className="h-4 w-4" /></button>
          <button type="button" title="Paragraphe" className={btn} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("formatBlock", "P")}><Pilcrow className="h-4 w-4" /></button>
          <button type="button" title="Liste à puces" className={btn} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd("insertUnorderedList")}><List className="h-4 w-4" /></button>
          <button type="button" title="Insérer un lien" className={btn} onMouseDown={(e) => e.preventDefault()} onClick={insererLien}><Link2 className="h-4 w-4" /></button>
          <span className="mx-1 h-5 w-px bg-border" />
          <button type="button" className="rounded border px-2 py-0.5 text-xs hover:bg-muted" onMouseDown={(e) => e.preventDefault()} onClick={() => insererToken("{prenom}")}>+ {"{prenom}"}</button>
          <button type="button" className="rounded border px-2 py-0.5 text-xs hover:bg-muted" onMouseDown={(e) => e.preventDefault()} onClick={() => insererToken("{nom}")}>+ {"{nom}"}</button>
        </div>
      )}

      {/* Zone d'édition / vue */}
      {mode === "modifier" && (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={sync}
          onBlur={sync}
          className="prose prose-sm max-w-none overflow-auto bg-white p-4 text-sm text-gray-900 focus:outline-none"
          style={{ minHeight: 260 }}
        />
      )}

      {mode === "code" && (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          className="w-full resize-y bg-background p-3 font-mono text-xs focus:outline-none"
          style={{ minHeight: 260 }}
          placeholder="<table>…</table> — collez ou modifiez votre gabarit HTML"
        />
      )}

      {mode === "apercu" && (
        <iframe
          title="Aperçu du courriel"
          sandbox=""
          className="w-full bg-white"
          style={{ minHeight: 320 }}
          srcDoc={`<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#111827;max-width:600px;margin:0 auto;padding:16px;">${perso(value)}${piedCasl(nomEntreprise)}</body></html>`}
        />
      )}

      <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">
        {mode === "apercu"
          ? "Aperçu avec un destinataire exemple (Marie Tremblay) et le pied de désabonnement ajouté automatiquement."
          : "Modifiez le contenu directement, ou basculez en « Code HTML ». {prenom}/{nom} sont remplacés à l'envoi."}
      </p>
    </div>
  );
}
