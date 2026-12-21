"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Upload, FileText, Download, Trash2, Camera, FolderOpen } from "lucide-react";
import { deleteDocument } from "@/lib/actions/documents";
import { useUploader } from "@/components/upload-manager";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BoutonPartage, PastillePartage } from "@/components/partage-sous-traitants";

export interface DocItem {
  id: string;
  nom: string;
  type: string | null;
  createdAt: Date | string;
  uploadedByName: string | null;
  /** Dans le dossier attitré du projet (visible par les sous-traitants attitrés). */
  partage?: boolean;
  categorie?: string | null;
}

interface Props {
  documents: DocItem[];
  target: { clientId?: string; projectId?: string; scheduleTaskId?: string };
  /** Affiche le bouton "Prendre une photo" (utile au chantier sur mobile). */
  allowCamera?: boolean;
  /** Fiche d'un projet : bouton « Partager avec les sous-traitants » sur chaque document. */
  partageSt?: { projectId: string };
}

export function DocumentsPanel({ documents, target, allowCamera, partageSt }: Props) {
  const [, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { enqueue } = useUploader();

  function uploadFiles(files: FileList | null) {
    // File d'attente GLOBALE : l'envoi continue même si on quitte la page
    // (widget flottant en bas à droite).
    enqueue(files, target);
    if (fileRef.current) fileRef.current.value = "";
    if (folderRef.current) folderRef.current.value = "";
    if (cameraRef.current) cameraRef.current.value = "";
  }

  function onDelete(id: string) {
    startTransition(async () => {
      const res = await deleteDocument(id);
      if (res.ok) {
        toast.success("Document supprimé");
        router.refresh();
      } else {
        toast.error(res.error ?? "Erreur");
      }
    });
  }

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => uploadFiles(e.target.files)}
          />
          <Button
            variant="outline"
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            Téléverser
          </Button>

          <input
            ref={folderRef}
            type="file"
            multiple
            className="hidden"
            {...({ webkitdirectory: "" } as Record<string, string>)}
            onChange={(e) => uploadFiles(e.target.files)}
          />
          <Button
            variant="outline"
            onClick={() => folderRef.current?.click()}
          >
            <FolderOpen className="h-4 w-4" />
            Dossier au complet
          </Button>

          {allowCamera && (
            <>
              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => uploadFiles(e.target.files)}
              />
              <Button
                variant="outline"
                onClick={() => cameraRef.current?.click()}
              >
                <Camera className="h-4 w-4" />
                Photo
              </Button>
            </>
          )}
        </div>

        {documents.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Aucun document.</p>
        ) : (
          <ul className="divide-y">
            {documents.map((d) => {
              const isImage = d.type?.startsWith("image/");
              return (
                <li key={d.id} className="flex items-center gap-3 py-2" data-document-ligne={d.id}>
                  {isImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/files/${d.id}?w=96`}
                      alt={d.nom}
                      loading="lazy"
                      className="h-10 w-10 rounded object-cover"
                    />
                  ) : (
                    <FileText className="h-9 w-9 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
                      <span className="truncate">{d.nom}</span>
                      {d.partage && <PastillePartage className="shrink-0" />}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(d.createdAt)}
                      {d.uploadedByName ? ` · ${d.uploadedByName}` : ""}
                    </p>
                  </div>
                  {partageSt && (
                    <BoutonPartage projectId={partageSt.projectId} documentId={d.id} partage={!!d.partage} categorie={d.categorie} />
                  )}
                  <a href={`/api/files/${d.id}?download=1`}>
                    <Button variant="ghost" size="icon">
                      <Download className="h-4 w-4" />
                    </Button>
                  </a>
                  <Button variant="ghost" size="icon" onClick={() => onDelete(d.id)}>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
