"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Upload, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  quoteId: string;
  currentPdfPath: string | null;
}

export function QuotePdfUpload({ quoteId, currentPdfPath }: Props) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setSelectedFile(e.target.files?.[0] ?? null);
  }

  function handleUpload() {
    if (!selectedFile) return;
    startTransition(async () => {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("quoteId", quoteId);

      const res = await fetch("/api/upload", { method: "POST", body: formData });
      if (res.ok) {
        toast.success("PDF personnalisé enregistré");
        setSelectedFile(null);
        if (fileRef.current) fileRef.current.value = "";
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? "Erreur lors du téléversement");
      }
    });
  }

  const fileName = currentPdfPath
    ? currentPdfPath.split("/").pop() ?? currentPdfPath
    : null;

  return (
    <div className="space-y-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        PDF personnalisé
      </p>
      {currentPdfPath && (
        <div className="flex items-center gap-2 text-sm">
          <FileText className="h-4 w-4 text-muted-foreground" />
          <a
            href={`/api/files-raw/${currentPdfPath}`}
            target="_blank"
            rel="noreferrer"
            className="hover:underline text-primary"
          >
            {fileName}
          </a>
          <span className="text-xs text-muted-foreground">(PDF actuel)</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf"
          onChange={handleFileChange}
          className="min-w-0 max-w-full text-sm file:mr-2 file:rounded-md file:border file:px-3 file:py-1 file:text-xs file:font-medium"
        />
        <Button
          size="sm"
          onClick={handleUpload}
          disabled={!selectedFile || pending}
        >
          <Upload className="h-4 w-4" />
          {pending ? "Envoi…" : "Téléverser"}
        </Button>
      </div>
    </div>
  );
}
