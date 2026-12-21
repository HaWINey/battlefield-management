"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { splitOversized, isJunkFile, MAX_FICHIER_GO, televerserFichier, fichiersDeSelection, type FichierAvecChemin } from "@/lib/upload-client";
import { dossierDe, dossiersACreer } from "@/lib/fichiers/arborescence";
import { creerArborescence } from "@/app/(app)/documents/actions";

/**
 * Gestionnaire d'upload GLOBAL : la file vit dans la coquille de l'app, donc
 * changer de page ou d'onglet n'interrompt plus rien. Un widget flottant
 * (bas à droite) montre la progression et les erreurs.
 */

export interface UploadTarget {
  clientId?: string;
  projectId?: string;
  scheduleTaskId?: string;
  dailyLogId?: string;
  leadId?: string;
  /** Section du navigateur Fichiers (Photos, Factures…). */
  categorie?: string;
  /** Dossier où déposer ; un dossier envoyé est recréé SOUS celui-ci. */
  folderId?: string;
}

export interface OptionsEnvoi {
  /**
   * Navigateur Fichiers : un dossier envoyé là où il n'y a ni dossier ni fiche
   * (section « tous clients », Non classés) est recréé à la racine de « Dossiers ».
   * Sans cette option, il part à plat, comme avant.
   */
  dossiersALaRacine?: boolean;
}

interface UploadItem {
  id: number;
  name: string;
  size: number;
  status: "pending" | "uploading" | "done" | "error";
  error?: string;
  /** Fraction envoyée (0 → 1) du fichier en cours. */
  progres?: number;
}

interface UploadCtx {
  /** Fichiers choisis (FileList/File[] : chemin lu dans webkitRelativePath) ou glissés avec leur chemin. */
  enqueue: (files: File[] | FileList | FichierAvecChemin[] | null, target: UploadTarget, options?: OptionsEnvoi) => void;
}

const Ctx = createContext<UploadCtx | null>(null);

export function useUploader(): UploadCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useUploader doit être utilisé sous UploadManagerProvider");
  return ctx;
}

let nextId = 1;
const verrouOnglet = Math.random().toString(36).slice(2);

export function UploadManagerProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [expanded, setExpanded] = useState(false);
  // La file réelle (fichiers + cibles) vit dans une ref : pas de re-render par octet.
  const queueRef = useRef<{ id: number; file: File; target: UploadTarget }[]>([]);
  const runningRef = useRef(false);
  const lastRefresh = useRef(0);

  const active = items.some((i) => i.status === "pending" || i.status === "uploading");

  // Prévenir la fermeture de l'onglet pendant un envoi.
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);

  const boucle = useCallback(async () => {
    for (;;) {
      const next = queueRef.current.shift();
      if (!next) break;
      setItems((prev) =>
        prev.map((i) => (i.id === next.id ? { ...i, status: "uploading" } : i)),
      );
      // Gros fichiers découpés en morceaux (n'importe quelle taille jusqu'à MAX_FICHIER_GO).
      let dernier = 0;
      const r = await televerserFichier(next.file, next.target, (fraction) => {
        if (fraction - dernier < 0.01 && fraction < 1) return;
        dernier = fraction;
        setItems((prev) => prev.map((i) => (i.id === next.id ? { ...i, progres: fraction } : i)));
      });
      const ok = r.ok;
      const error = r.ok ? undefined : r.error;
      setItems((prev) =>
        prev.map((i) =>
          i.id === next.id ? { ...i, status: ok ? "done" : "error", error } : i,
        ),
      );
      // Rafraîchir les listes au fil de l'eau, sans marteler le serveur.
      if (ok && Date.now() - lastRefresh.current > 2500) {
        lastRefresh.current = Date.now();
        router.refresh();
      }
      }
  }, [router]);

  const pump = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      // Verrou Web tenu pendant l'envoi : Chrome ne gèle pas et ne décharge pas un onglet
      // en arrière-plan qui en tient un (économiseur d'énergie / de mémoire).
      const verrou = typeof navigator !== "undefined" ? navigator.locks : undefined;
      if (verrou) await verrou.request(`crm-televersement-${verrouOnglet}`, () => boucle());
      else await boucle();
    } finally {
      runningRef.current = false;
      router.refresh();
    }
  }, [router, boucle]);

  const enqueue = useCallback(
    async (input: File[] | FileList | FichierAvecChemin[] | null, target: UploadTarget, options?: OptionsEnvoi) => {
      const brut = input ? Array.from(input as ArrayLike<File | FichierAvecChemin>) : [];
      const elements = brut.length && "fichier" in brut[0]
        ? (brut as FichierAvecChemin[]).filter((e) => !isJunkFile(e.fichier))
        : fichiersDeSelection(brut as File[]);
      // Dossier envoyé sur une fiche client / projet : l'arborescence est recréée sur la fiche
      // (Fichiers › Clients › Nom) AVANT l'envoi ; chaque fichier va dans son sous-dossier.
      // Sur une tâche de planification : fichiers à plat, comme avant.
      // Dans un dossier : sous ce dossier. Fichiers : ailleurs, à la racine de « Dossiers ».
      const dossiers = dossiersACreer(elements.map((e) => e.chemin));
      let ids: Record<string, string> = {};
      const surFiche = Boolean(target.projectId || target.clientId || target.leadId);
      if (dossiers.length && !target.scheduleTaskId && !target.dailyLogId && (target.folderId || surFiche || options?.dossiersALaRacine)) {
        const pour = !target.folderId && surFiche ? { projectId: target.projectId, clientId: target.clientId, leadId: target.leadId } : undefined;
        const r = await creerArborescence(target.folderId ?? null, dossiers, pour).catch(() => null);
        if (r?.ok && r.ids) {
          ids = r.ids;
          if (!target.folderId && !pour) {
            const racines = dossiers.filter((c) => !c.includes("/"));
            toast.success(`Dossier(s) recréé(s) dans « Dossiers » : ${racines.slice(0, 3).join(", ")}`, { duration: 10_000 });
          }
        } else toast.error(`Sous-dossiers non recréés (${r?.error ?? "connexion perdue"}) : fichiers envoyés à plat.`);
      }
      const cibles = new Map<File, UploadTarget>();
      for (const e of elements) {
        const folderId = ids[dossierDe(e.chemin)];
        cibles.set(e.fichier, folderId ? { ...target, folderId } : target);
      }
      const files = elements.map((e) => e.fichier);
      const { ok, tooBig } = splitOversized(files);
      if (tooBig.length) {
        toast.error(
          `${tooBig.length} fichier(s) dépassent ${MAX_FICHIER_GO} Go : ${tooBig
            .map((f) => f.name)
            .slice(0, 3)
            .join(", ")}${tooBig.length > 3 ? "…" : ""}`,
        );
      }
      if (!ok.length) return;
      const newItems: UploadItem[] = ok.map((f) => {
        const id = nextId++;
        queueRef.current.push({ id, file: f, target: cibles.get(f) ?? target });
        return { id, name: f.name, size: f.size, status: "pending" as const };
      });
      setItems((prev) => [...prev.filter((i) => i.status !== "done"), ...newItems]);
      void pump();
    },
    [pump],
  );

  const ctx = useMemo(() => ({ enqueue }), [enqueue]);

  const done = items.filter((i) => i.status === "done").length;
  const errors = items.filter((i) => i.status === "error");
  const total = items.length;
  const finished = total > 0 && !active;
  const current = items.find((i) => i.status === "uploading");

  return (
    <Ctx.Provider value={ctx}>
      {children}

      {total > 0 && (
        <div className="fixed bottom-20 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] animate-scale-in rounded-lg border bg-card shadow-xl md:bottom-4">
          <div className="flex items-center gap-2.5 p-3">
            {active ? (
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" />
            ) : errors.length ? (
              <XCircle className="h-5 w-5 shrink-0 text-destructive" />
            ) : (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {active
                  ? `Téléversement… ${done + errors.length} / ${total}`
                  : errors.length
                    ? `Terminé — ${errors.length} échec${errors.length > 1 ? "s" : ""}`
                    : `${done} fichier${done > 1 ? "s" : ""} téléversé${done > 1 ? "s" : ""} ✓`}
              </p>
              {current && (
                <p className="truncate text-xs text-muted-foreground">
                  {current.progres !== undefined && current.progres < 1 ? `${Math.round(current.progres * 100)} % · ` : ""}
                  {current.name}
                </p>
              )}
              {active && (
                <p className="text-xs text-muted-foreground">
                  Vous pouvez continuer à naviguer, l&apos;envoi continue.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={expanded ? "Réduire" : "Détails"}
            >
              {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
            </button>
            {finished && (
              <button
                type="button"
                onClick={() => setItems([])}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Barre de progression */}
          <div className="h-1 w-full overflow-hidden rounded-b-lg bg-muted">
            <div
              className={cn(
                "h-full transition-all duration-300",
                errors.length && !active ? "bg-destructive" : "bg-primary",
              )}
              style={{ width: `${total ? Math.round(((done + errors.length) / total) * 100) : 0}%` }}
            />
          </div>

          {expanded && (
            <ul className="max-h-56 space-y-1 overflow-y-auto border-t p-2 text-xs">
              {items.map((i) => (
                <li key={i.id} className="flex items-center gap-2">
                  {i.status === "done" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
                  ) : i.status === "error" ? (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
                  ) : i.status === "uploading" ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                  ) : (
                    <CloudUpload className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{i.name}</span>
                  {i.status === "uploading" && i.progres !== undefined && (
                    <span className="shrink-0 tabular-nums text-muted-foreground">{Math.round(i.progres * 100)} %</span>
                  )}
                  {i.error && <span className="shrink-0 text-destructive" title={i.error}>{i.error.slice(0, 40)}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Ctx.Provider>
  );
}
