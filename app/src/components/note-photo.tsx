"use client";

/**
 * Note de l'équipe sur une photo (visionneuse) : ce qu'il faut remarquer ou surveiller. Un clic pour écrire, Entrée
 * pour enregistrer. Interne : jamais montrée au client.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, StickyNote } from "lucide-react";
import { noterDocument } from "@/lib/actions/documents";

export function NotePhoto({ id, note, peutModifier = true }: { id: string; note: string | null | undefined; peutModifier?: boolean }) {
  const router = useRouter();
  const [edition, setEdition] = useState(false);
  const [texte, setTexte] = useState(note ?? "");
  const [affiche, setAffiche] = useState(note ?? "");
  const [enCours, demarrer] = useTransition();
  // Photo suivante dans la visionneuse : on repart de SA note.
  useEffect(() => { setTexte(note ?? ""); setAffiche(note ?? ""); setEdition(false); }, [id, note]);

  function enregistrer() {
    demarrer(async () => {
      const r = await noterDocument(id, texte);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      setAffiche(texte.trim());
      setEdition(false);
      router.refresh();
    });
  }

  if (!peutModifier && !affiche) return null;
  return (
    <div className="w-[min(92vw,34rem)] rounded-md bg-black/60 p-2 text-sm text-white" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {edition ? (
        <div className="space-y-2">
          <textarea
            autoFocus value={texte} maxLength={1000} rows={3} placeholder="Ce qu'il faut remarquer ou surveiller sur cette photo…"
            onChange={(e) => setTexte(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enregistrer(); } if (e.key === "Escape") setEdition(false); }}
            className="w-full rounded border border-white/30 bg-black/40 p-2 text-sm text-white placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-white/60"
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded px-2 py-1 text-xs hover:bg-white/10" onClick={() => setEdition(false)}>Annuler</button>
            <button type="button" disabled={enCours} className="inline-flex items-center gap-1 rounded bg-white px-2 py-1 text-xs font-medium text-black" onClick={enregistrer}>
              {enCours && <Loader2 className="h-3 w-3 animate-spin" />} Enregistrer
            </button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={!peutModifier} className="flex w-full items-start gap-2 text-left" onClick={() => peutModifier && setEdition(true)}>
          <StickyNote className="mt-0.5 h-4 w-4 shrink-0" />
          <span className={affiche ? "whitespace-pre-wrap" : "text-white/70"}>{affiche || "Ajouter une note sur cette photo"}</span>
        </button>
      )}
    </div>
  );
}
