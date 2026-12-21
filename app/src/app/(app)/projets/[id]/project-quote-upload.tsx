"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Téléverse un PDF de soumission existant : crée un devis lié au projet
 * (montants extraits par IA quand possible), le PDF devient le PDF officiel.
 */
export function ProjectQuoteUpload({ projectId }: { projectId: string }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();

  function handleFile(file: File | undefined) {
    if (!file) return;
    startTransition(async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("projectId", projectId);
      const res = await fetch("/api/devis/quick-create", { method: "POST", body: fd });
      if (fileRef.current) fileRef.current.value = "";
      if (res.ok) {
        const data = await res.json();
        toast.success(
          data.extracted
            ? `Soumission ${data.numero} créée (montants extraits du PDF)`
            : `Soumission ${data.numero} créée — vérifiez les montants`,
        );
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Erreur lors du téléversement");
      }
    });
  }

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
      <Button size="sm" variant="outline" disabled={pending} onClick={() => fileRef.current?.click()}>
        <Upload className="h-4 w-4" />
        {pending ? "Envoi…" : "Téléverser une soumission PDF"}
      </Button>
    </>
  );
}

/** Remplace le PDF personnalisé d'un devis existant, directement depuis la liste. */
export function QuotePdfReplaceButton({ quoteId }: { quoteId: string }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();

  function handleFile(file: File | undefined) {
    if (!file) return;
    startTransition(async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("quoteId", quoteId);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      if (fileRef.current) fileRef.current.value = "";
      if (res.ok) {
        toast.success("PDF de la soumission remplacé");
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Erreur lors du téléversement");
      }
    });
  }

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
      <Button
        size="icon"
        variant="ghost"
        disabled={pending}
        onClick={() => fileRef.current?.click()}
        title="Remplacer le PDF de cette soumission"
      >
        <RefreshCw className={pending ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
      </Button>
    </>
  );
}
