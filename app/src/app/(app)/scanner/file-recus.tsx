"use client";

/**
 * Scanner de factures : dépôt (photo au téléphone, plusieurs fichiers d'un coup, glisser-déposer, texte collé), file
 * « À valider » lue en arrière-plan, « Valider les N sûrs », et validation reçu par reçu.
 *
 * Dépôt en lot : jusqu'à 30 fichiers, envoyés 3 par requête l'une après l'autre (limites de Cloudflare), sans attendre
 * la lecture ; un fichier refusé n'arrête pas les autres et reste listé avec sa raison et « Réessayer ».
 * Sondage : toutes les 3 s tant qu'un reçu est « en lecture », arrêt quand tout est lu ou après 3 min. Le formulaire
 * ouvert garde ce qu'on y tape (son état est lu une seule fois à l'ouverture).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, Camera, CheckCheck, FileText, FileUp, Loader2, PencilLine, RotateCcw, ScanLine, Sparkles, Upload, X } from "lucide-react";
import { cn, formatCAD, formatDateTime, formatJour } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Encadre } from "@/components/ui/encadre";
import { EtatVide } from "@/components/ui/etat-vide";
import { confirmer } from "@/components/ui/confirmation";
import {
  aValider,
  decouperEnPaquets,
  FICHIERS_PAR_REQUETE,
  fusionnerFile,
  idsEnLecture,
  LOT_MAX,
  raisonRefusFichier,
  SONDAGE_MAX_MS,
  SONDAGE_MS,
  suivantAValider,
  vueProvisoire,
  type OptionsScan,
} from "@/lib/scan/formulaire";
import type { RecuScanVue, ResultatValidation } from "@/lib/scan/types";
import { relireRecu, validerSurs } from "./actions";
import { ValidationRecu } from "./validation-recu";

/** Un fichier du dépôt en cours. */
interface Envoi {
  cle: string;
  fichier: File;
  etat: "attente" | "envoi" | "envoye" | "refuse";
  raison: string | null;
}

/** Réponse de POST /api/ai/depense-scan. */
interface ReponseDepot {
  ok?: boolean;
  error?: string;
  recus?: { id: string; documentId: string | null; nom: string | null }[];
  refuses?: { nom: string; raison: string }[];
  vue?: RecuScanVue | null;
  vues?: RecuScanVue[];
}

/** Ce qui a été enregistré pendant la séance (liens vers les pièces créées). */
interface Traite {
  id: string;
  numero: string;
  expenseId: string | null;
  billId: string | null;
  libelle: string;
}

let compteurEnvois = 0;

function lienPiece(t: { expenseId: string | null; billId: string | null }): string | null {
  if (t.expenseId) return `/comptabilite/depenses/${t.expenseId}`;
  if (t.billId) return `/comptabilite/fournisseurs/${t.billId}`;
  return null;
}

export function FileRecus({ fileInitiale, options, aujourdhui }: { fileInitiale: RecuScanVue[]; options: OptionsScan; aujourdhui: string }) {
  const [file, setFile] = useState<RecuScanVue[]>(fileInitiale);
  const [ouvertId, setOuvertId] = useState<string | null>(null);
  const [envois, setEnvois] = useState<Envoi[]>([]);
  const [traites, setTraites] = useState<Traite[]>([]);
  /** Raisons rendues par « Valider les sûrs » pour ceux laissés dans la file (restent affichées). */
  const [laisses, setLaisses] = useState<Record<string, string>>({});
  const [bilanSurs, setBilanSurs] = useState<string | null>(null);
  const [validantSurs, setValidantSurs] = useState(false);
  const [texte, setTexte] = useState("");
  const [envoiTexte, setEnvoiTexte] = useState(false);
  const [glisse, setGlisse] = useState(false);
  const [debutSondage, setDebutSondage] = useState(() => Date.now());
  const [tour, setTour] = useState(0);
  const [sondageArrete, setSondageArrete] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fichiersRef = useRef<HTMLInputElement>(null);
  const envoisRef = useRef<Envoi[]>([]);
  const boucleActive = useRef(false);

  const majEnvois = useCallback((fn: (l: Envoi[]) => Envoi[]) => {
    envoisRef.current = fn(envoisRef.current);
    setEnvois(envoisRef.current);
  }, []);

  const relancerSondage = useCallback(() => {
    setDebutSondage(Date.now());
    setSondageArrete(false);
  }, []);

  // ── Sondage de la file ──
  const enLecture = idsEnLecture(file).join(",");
  useEffect(() => {
    if (!enLecture) return;
    if (Date.now() - debutSondage >= SONDAGE_MAX_MS) {
      setSondageArrete(true);
      return;
    }
    let annule = false;
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/ai/depense-scan?ids=${encodeURIComponent(enLecture)}`, { cache: "no-store" });
        if (r.ok && !annule) {
          // La route rend un tableau de vues (ancienne forme possible : { recus }).
          const j = (await r.json()) as RecuScanVue[] | { recus?: RecuScanVue[] };
          const vues = Array.isArray(j) ? j : (j.recus ?? []);
          if (vues.length) setFile((f) => fusionnerFile(f, vues));
        }
      } catch {
        // Réseau coupé (téléphone) : on réessaie au prochain tour.
      }
      if (!annule) setTour((x) => x + 1);
    }, SONDAGE_MS);
    return () => {
      annule = true;
      clearTimeout(t);
    };
  }, [enLecture, debutSondage, tour]);

  // ── Envoi des fichiers, 3 par requête, l'un après l'autre ──
  const envoyerPaquet = useCallback(
    async (paquet: Envoi[]) => {
      const fd = new FormData();
      for (const e of paquet) fd.append("file", e.fichier);
      // Deux fichiers ou plus par requête : lecture en arrière-plan (la file sonde). Un seul : lu tout de suite par la route.
      const res = await fetch("/api/ai/depense-scan", { method: "POST", body: fd });
      let j: ReponseDepot = {};
      try {
        j = await res.json();
      } catch {
        // Réponse non JSON (coupure Cloudflare, page d'erreur) : message générique plus bas.
      }
      const refuses = j.refuses ?? [];
      const recus = j.recus ?? [];
      // Fichier → reçu créé ou raison du refus, par son nom (la route renvoie le nom de chaque fichier).
      const restant = [...paquet];
      const prendre = (nom: string | null | undefined) => {
        const i = restant.findIndex((e) => e.fichier.name === nom);
        return i >= 0 ? restant.splice(i, 1)[0] : null;
      };
      const issue = new Map<string, { etat: Envoi["etat"]; raison: string | null }>();
      const maintenant = new Date().toISOString();
      const vues = j.vues ?? (j.vue ? [j.vue] : []);
      const nouvelles: RecuScanVue[] = recus.map((r) => {
        const e = prendre(r.nom);
        if (e) issue.set(e.cle, { etat: "envoye", raison: null });
        return vues.find((v) => v.id === r.id) ?? vueProvisoire({ id: r.id, documentId: r.documentId, nomFichier: r.nom ?? e?.fichier.name ?? null, estImage: !!e?.fichier.type.startsWith("image/"), creeLe: maintenant });
      });
      for (const r of refuses) {
        const e = prendre(r.nom);
        if (e) issue.set(e.cle, { etat: "refuse", raison: r.raison });
      }
      // Fichiers sans réponse nominative : envoyés si la requête a réussi, sinon refusés avec le message du serveur.
      const raisonGenerale = j.error || (res.status === 413 ? "Trop gros pour le serveur." : `Envoi refusé par le serveur (code ${res.status}).`);
      for (const e of restant) issue.set(e.cle, res.ok && j.ok ? { etat: "envoye", raison: null } : { etat: "refuse", raison: raisonGenerale });
      majEnvois((l) => l.map((e) => (issue.has(e.cle) ? { ...e, ...issue.get(e.cle)! } : e)));
      if (nouvelles.length) setFile((f) => fusionnerFile(f, nouvelles));
      relancerSondage();
    },
    [majEnvois, relancerSondage],
  );

  const boucle = useCallback(async () => {
    if (boucleActive.current) return;
    boucleActive.current = true;
    try {
      for (;;) {
        const attente = envoisRef.current.filter((e) => e.etat === "attente");
        if (attente.length === 0) break;
        // La route lit tout de suite une requête d'un seul fichier : dans un lot, jamais de paquet seul (4 restants → 2 + 2).
        const taille = attente.length > 1 && attente.length % FICHIERS_PAR_REQUETE === 1 ? FICHIERS_PAR_REQUETE - 1 : FICHIERS_PAR_REQUETE;
        const paquet = decouperEnPaquets(attente, taille)[0];
        majEnvois((l) => l.map((e) => (paquet.some((p) => p.cle === e.cle) ? { ...e, etat: "envoi" } : e)));
        try {
          await envoyerPaquet(paquet);
        } catch (e) {
          const raison = `Envoi interrompu : ${(e as Error).message || "réseau indisponible"}.`;
          majEnvois((l) => l.map((x) => (paquet.some((p) => p.cle === x.cle) ? { ...x, etat: "refuse", raison } : x)));
        }
      }
    } finally {
      boucleActive.current = false;
    }
  }, [envoyerPaquet, majEnvois]);

  const deposer = useCallback(
    (liste: FileList | File[] | null | undefined) => {
      const fichiers = Array.from(liste ?? []);
      if (fichiers.length === 0) return;
      // Dépôt pendant un envoi : il s'ajoute au lot en cours. Après un lot terminé : liste propre (les refusés restent visibles).
      const actif = envoisRef.current.some((e) => e.etat === "attente" || e.etat === "envoi");
      const enCours = actif ? envoisRef.current : envoisRef.current.filter((e) => e.etat === "refuse");
      const place = Math.max(0, LOT_MAX - enCours.filter((e) => e.etat === "attente" || e.etat === "envoi").length);
      const nouveaux: Envoi[] = fichiers.map((fichier, i): Envoi => {
        compteurEnvois += 1;
        const refus = i >= place ? `Plus de ${LOT_MAX} fichiers dans le lot : réessayez quand les autres seront envoyés.` : raisonRefusFichier(fichier);
        return { cle: `envoi-${compteurEnvois}`, fichier, etat: refus ? "refuse" : "attente", raison: refus };
      });
      majEnvois(() => [...enCours, ...nouveaux]);
      void boucle();
    },
    [boucle, majEnvois],
  );

  const reessayer = (cle: string) => {
    const e = envoisRef.current.find((x) => x.cle === cle);
    if (!e || raisonRefusFichier(e.fichier)) return;
    majEnvois((l) => l.map((x) => (x.cle === cle ? { ...x, etat: "attente", raison: null } : x)));
    void boucle();
  };

  async function analyserTexte() {
    if (texte.trim().length < 15) return;
    setEnvoiTexte(true);
    try {
      const res = await fetch("/api/ai/depense-scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: texte }) });
      const j = (await res.json().catch(() => ({}))) as ReponseDepot;
      if (!res.ok || !j.ok || !j.recus) {
        toast.error(j.error || `Texte refusé par le serveur (code ${res.status}).`);
        return;
      }
      const maintenant = new Date().toISOString();
      setFile((f) => fusionnerFile(f, j.recus!.map((r) => (j.vue && j.vue.id === r.id ? j.vue : vueProvisoire({ id: r.id, documentId: null, nomFichier: "Texte collé", estImage: false, creeLe: maintenant })))));
      setTexte("");
      relancerSondage();
      if (j.vue?.statut === "LU") setOuvertId(j.vue.id);
    } catch (e) {
      toast.error(`Envoi du texte impossible : ${(e as Error).message}`);
    } finally {
      setEnvoiTexte(false);
    }
  }

  // ── File ──
  const visibles = aValider(file);
  const surs = visibles.filter((v) => v.statut === "LU" && v.sur && !laisses[v.id]);
  const ouvert = ouvertId ? (file.find((v) => v.id === ouvertId) ?? null) : null;
  const lusRestants = visibles.filter((v) => v.statut === "LU" && v.id !== ouvertId).length;
  const nomProjet = useMemo(() => new Map(options.projets.map((p) => [p.id, p.name])), [options.projets]);

  const retirer = (id: string) => setFile((f) => f.filter((v) => v.id !== id));

  function apresEnregistrement(v: RecuScanVue, res: ResultatValidation) {
    const suivant = suivantAValider(file, v.id);
    retirer(v.id);
    setTraites((t) => [
      { id: v.id, numero: res.numero ?? "", expenseId: res.expenseId ?? null, billId: res.billId ?? null, libelle: v.lecture?.fournisseur ?? v.nomFichier ?? "Reçu" },
      ...t,
    ]);
    toast.success(`${res.numero ?? "Pièce"} enregistrée${res.relie ? " et reliée au relevé" : ""}`);
    setOuvertId(suivant?.id ?? null);
  }

  async function validerLesSurs(ids: string[]) {
    if (ids.length === 0) return;
    if (ids.length > 1) {
      const ok = await confirmer({
        titre: `Valider les ${ids.length} reçus sûrs?`,
        message: "Chacun est enregistré avec ce que l'IA a lu et proposé (compte, projet, relevé). Ceux qui posent un problème restent dans la file avec la raison.",
        action: "Valider",
      });
      if (!ok) return;
    }
    setValidantSurs(true);
    setBilanSurs(null);
    try {
      const r = await validerSurs(ids);
      if (!r.ok || !Array.isArray(r.valides)) {
        setBilanSurs(r.error || "La validation a été refusée par le serveur.");
        return;
      }
      const valides = new Set(r.valides.map((x) => x.id));
      const parId = new Map(file.map((v) => [v.id, v]));
      setTraites((t) => [
        ...r.valides.map((x) => {
          const v = parId.get(x.id);
          return { id: x.id, numero: x.numero, expenseId: null, billId: null, libelle: v?.lecture?.fournisseur ?? v?.nomFichier ?? "Reçu" };
        }),
        ...t,
      ]);
      setFile((f) => f.filter((v) => !valides.has(v.id)));
      setLaisses((m) => ({ ...m, ...Object.fromEntries(r.laisses.map((x) => [x.id, x.raison])) }));
      const morceaux = [`${r.valides.length} enregistré${r.valides.length > 1 ? "s" : ""}`];
      if (r.laisses.length) morceaux.push(`${r.laisses.length} laissé${r.laisses.length > 1 ? "s" : ""} dans la file (raison sur chaque carte)`);
      setBilanSurs(morceaux.join(", ") + ".");
    } catch (e) {
      setBilanSurs(`La validation n'a pas pu se faire : ${(e as Error).message}`);
    } finally {
      setValidantSurs(false);
    }
  }

  async function relire(v: RecuScanVue) {
    const r = await relireRecu(v.id);
    if (!r.ok) {
      toast.error(r.error || "Relecture refusée.");
      return;
    }
    setFile((f) => f.map((x) => (x.id === v.id ? { ...x, statut: "A_LIRE", erreur: null } : x)));
    relancerSondage();
  }

  // ── Validation ouverte ──
  if (ouvert) {
    return (
      <ValidationRecu
        key={ouvert.id}
        vue={ouvert}
        options={options}
        aujourdhui={aujourdhui}
        restants={lusRestants}
        onEnregistre={(res) => apresEnregistrement(ouvert, res)}
        onRetire={() => {
          const suivant = suivantAValider(file, ouvert.id);
          retirer(ouvert.id);
          setOuvertId(suivant?.id ?? null);
        }}
        onRelance={() => {
          setFile((f) => f.map((x) => (x.id === ouvert.id ? { ...x, statut: "A_LIRE", erreur: null } : x)));
          relancerSondage();
          setOuvertId(null);
        }}
        onFermer={() => setOuvertId(null)}
      />
    );
  }

  const nbEnvoyes = envois.filter((e) => e.etat === "envoye").length;
  const nbActifs = envois.filter((e) => e.etat !== "refuse").length;
  const envoiEnCours = envois.some((e) => e.etat === "attente" || e.etat === "envoi");
  const refuses = envois.filter((e) => e.etat === "refuse");

  return (
    <div className="space-y-6">
      {/* Dépôt */}
      <Card
        onDragOver={(e) => {
          e.preventDefault();
          setGlisse(true);
        }}
        onDragLeave={() => setGlisse(false)}
        onDrop={(e) => {
          e.preventDefault();
          setGlisse(false);
          deposer(e.dataTransfer.files);
        }}
        className={cn("transition-colors", glisse && "border-primary bg-primary/5")}
      >
        <CardContent className="space-y-4 pt-6">
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { deposer(e.target.files); e.target.value = ""; }} />
          <input ref={fichiersRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => { deposer(e.target.files); e.target.value = ""; }} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button size="lg" onClick={() => cameraRef.current?.click()} className="h-24 flex-1 gap-3 text-xl font-bold sm:h-11 sm:text-sm sm:font-medium [&_svg]:size-8 sm:[&_svg]:size-5">
              <Camera /> Prendre une photo
            </Button>
            <Button size="lg" variant="outline" onClick={() => fichiersRef.current?.click()} className="h-14 flex-1 sm:h-11">
              <FileUp className="h-5 w-5" /> Choisir des fichiers (photos, PDF)
            </Button>
          </div>
          <p className="hidden items-center justify-center gap-2 text-sm text-muted-foreground sm:flex">
            <Upload className="h-4 w-4" /> Ou glissez jusqu&apos;à {LOT_MAX} fichiers ici. L&apos;IA les lit pendant que vous continuez.
          </p>
          <p className="text-center text-xs text-muted-foreground sm:hidden">Photo après photo, sans attendre : la lecture se fait pendant ce temps.</p>

          {envois.length > 0 && (
            <div className="space-y-2" aria-live="polite">
              {nbActifs > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2">
                      {envoiEnCours && <Loader2 className="h-4 w-4 animate-spin" />}
                      {nbEnvoyes} / {nbActifs} envoyé{nbEnvoyes > 1 ? "s" : ""}
                    </span>
                    {!envoiEnCours && refuses.length === 0 && (
                      <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => majEnvois(() => [])}>
                        Effacer
                      </button>
                    )}
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary transition-all" style={{ width: `${nbActifs ? Math.round((nbEnvoyes / nbActifs) * 100) : 0}%` }} />
                  </div>
                </div>
              )}
              {refuses.map((e) => (
                <div key={e.cle} className="flex flex-wrap items-center gap-2 rounded-md border border-destructive-bord bg-destructive-doux px-3 py-2 text-sm">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{e.fichier.name}</span>
                    <span className="block text-destructive">{e.raison}</span>
                  </span>
                  {!raisonRefusFichier(e.fichier) && (
                    <Button type="button" size="sm" variant="outline" onClick={() => reessayer(e.cle)}>
                      <RotateCcw className="h-4 w-4" /> Réessayer
                    </Button>
                  )}
                  <Button type="button" size="icon" variant="ghost" aria-label={`Retirer ${e.fichier.name}`} onClick={() => majEnvois((l) => l.filter((x) => x.cle !== e.cle))}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}

          <details className="rounded-md border px-3 py-2">
            <summary className="cursor-pointer text-sm text-muted-foreground">Coller le texte d&apos;une facture (courriel, reçu texte)</summary>
            <div className="mt-2 space-y-2">
              <textarea
                value={texte}
                onChange={(e) => setTexte(e.target.value)}
                rows={6}
                placeholder="Collez ici le contenu d'un courriel de facture, d'un reçu texte…"
                className="w-full rounded-md border border-input bg-background p-3 text-sm"
              />
              <Button variant="outline" disabled={envoiTexte || texte.trim().length < 15} onClick={analyserTexte}>
                {envoiTexte ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                Analyser le texte
              </Button>
            </div>
          </details>
        </CardContent>
      </Card>

      {/* File à valider */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <ScanLine className="h-5 w-5 text-primary" /> À valider
            {visibles.length > 0 && <Badge variant="muted">{visibles.length}</Badge>}
          </h2>
          {surs.length > 0 && (
            <Button onClick={() => validerLesSurs(surs.map((v) => v.id))} disabled={validantSurs}>
              {validantSurs ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />}
              Valider {surs.length > 1 ? `les ${surs.length} sûrs` : "le reçu sûr"}
            </Button>
          )}
        </div>

        {bilanSurs && (
          <Encadre ton="info" annonce>
            <div className="flex items-start justify-between gap-2">
              <span>{bilanSurs}</span>
              <button type="button" aria-label="Fermer" onClick={() => setBilanSurs(null)}><X className="h-4 w-4" /></button>
            </div>
          </Encadre>
        )}
        {sondageArrete && enLecture && (
          <Encadre ton="warning">
            La lecture prend plus de temps que prévu.{" "}
            <button type="button" className="font-medium underline" onClick={relancerSondage}>Vérifier encore</button>
          </Encadre>
        )}

        {visibles.length === 0 ? (
          <EtatVide
            cadre
            icone={<ScanLine />}
            titre="Aucun reçu à valider"
            phrase="Prenez une photo ou choisissez des fichiers : l'IA les lit en arrière-plan et ils apparaissent ici, prêts à valider."
          />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visibles.map((v) => (
              <CarteRecu
                key={v.id}
                v={v}
                laisse={laisses[v.id] ?? null}
                nomProjet={v.projetIndiqueId ? (nomProjet.get(v.projetIndiqueId) ?? null) : null}
                validantSurs={validantSurs}
                onOuvrir={() => setOuvertId(v.id)}
                onValider={() => validerLesSurs([v.id])}
                onRelire={() => relire(v)}
              />
            ))}
          </ul>
        )}
      </section>

      {traites.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground">Enregistrés pendant cette séance</h2>
          <ul className="divide-y rounded-md border text-sm">
            {traites.map((t) => {
              const href = lienPiece(t);
              return (
                <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 truncate">{t.libelle}</span>
                  {href ? <Link href={href} className="shrink-0 text-primary hover:underline">{t.numero || "Voir"}</Link> : <span className="shrink-0 tabular-nums">{t.numero}</span>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function CarteRecu({
  v,
  laisse,
  nomProjet,
  validantSurs,
  onOuvrir,
  onValider,
  onRelire,
}: {
  v: RecuScanVue;
  laisse: string | null;
  nomProjet: string | null;
  validantSurs: boolean;
  onOuvrir: () => void;
  onValider: () => void;
  onRelire: () => void;
}) {
  const l = v.lecture;
  const nbErreurs = v.controles.filter((c) => c.gravite === "erreur").length;
  const nbAvert = v.controles.length - nbErreurs;
  const doublons = v.suggestions?.doublons ?? [];
  return (
    <li className={cn("flex gap-3 rounded-lg border bg-card p-3", v.statut === "ERREUR" && "border-destructive-bord")} data-recu-scan={v.id}>
      <button type="button" onClick={v.statut === "A_LIRE" ? undefined : onOuvrir} className="h-20 w-16 shrink-0 overflow-hidden rounded-md border bg-muted" aria-label="Ouvrir ce reçu" disabled={v.statut === "A_LIRE"}>
        {v.documentId && v.estImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/files/${v.documentId}?w=160`} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <FileText className="mx-auto h-6 w-6 text-muted-foreground" />
        )}
      </button>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {v.statut === "A_LIRE" && (
            <Badge variant="info-doux" className="gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Lecture en cours</Badge>
          )}
          {v.statut === "ERREUR" && <Badge variant="destructive-doux">Lecture en erreur</Badge>}
          {v.statut === "LU" && (v.sur && !laisse ? <Badge variant="success-doux">Sûr</Badge> : <Badge variant="warning-doux">À vérifier{nbErreurs + nbAvert > 0 ? ` (${nbErreurs + nbAvert})` : ""}</Badge>)}
          {doublons.length > 0 && <Badge variant="destructive-doux">Doublon possible</Badge>}
          {v.origine === "TERRAIN" && <Badge variant="outline">Terrain — {v.soumisParNom ?? "employé"}</Badge>}
          {v.origine === "COURRIEL" && <Badge variant="outline">Courriel — {v.noteTerrain?.match(/^De : (.*?)(?: · Objet : |$)/)?.[1] ?? "fournisseur"}</Badge>}
        </div>
        <p className="truncate font-medium">{l?.fournisseur ?? v.nomFichier ?? "Reçu"}</p>
        {l && (
          <p className="text-sm text-muted-foreground">
            {l.date ? formatJour(l.date) : "sans date"}
            {l.heure ? ` · ${l.heure}` : ""}
            {l.total != null ? ` · ${formatCAD(l.total)}` : ""}
          </p>
        )}
        {!l && <p className="text-xs text-muted-foreground">Déposé le {formatDateTime(v.creeLe)}</p>}
        {v.origine === "COURRIEL" && v.noteTerrain && <p className="truncate text-xs text-muted-foreground">{v.noteTerrain}</p>}
        {v.origine === "TERRAIN" && (nomProjet || v.projetIndiqueId || v.noteTerrain) && (
          <p className="text-xs text-muted-foreground">
            {v.projetIndiqueId ? `Chantier : ${nomProjet ?? "projet fermé"}` : ""}
            {v.projetIndiqueId && v.noteTerrain ? " · " : ""}
            {v.noteTerrain ? `« ${v.noteTerrain} »` : ""}
          </p>
        )}
        {v.statut === "ERREUR" && <p className="text-sm text-destructive">{v.erreur ?? "L'IA n'a pas pu lire ce document."}</p>}
        {laisse && <p className="text-xs text-warning">Pas validé d&apos;office : {laisse}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          {v.statut === "LU" && v.sur && !laisse && (
            <Button size="sm" onClick={onValider} disabled={validantSurs}>Valider</Button>
          )}
          {v.statut === "LU" && (
            <Button size="sm" variant={v.sur && !laisse ? "outline" : "default"} onClick={onOuvrir}>
              {v.sur && !laisse ? "Voir" : "Vérifier"}
            </Button>
          )}
          {v.statut === "ERREUR" && (
            <>
              {v.documentId && (
                <Button size="sm" variant="outline" onClick={onRelire}><RotateCcw className="h-4 w-4" /> Relire</Button>
              )}
              <Button size="sm" variant="outline" onClick={onOuvrir}><PencilLine className="h-4 w-4" /> Saisir à la main</Button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}
