"use client";

/**
 * Page de suivi du client : « Modification à approuver » (avenants envoyés) et avenants déjà signés. Le client lit la
 * description, le montant (avant taxes, taxes, total) et les jours ajoutés, puis signe (nom + signature tracée, comme la
 * soumission) ou refuse avec sa raison. Envois par les routes publiques /api/public/suivi/<projet>/<sig>/avenant/<id>/….
 * Aucun composant `poste/` : couleurs par les jetons du thème de la page publique.
 */
import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Eraser, Loader2 } from "lucide-react";
import type { AvenantClient } from "@/lib/projects/avenant-client";

const argent = (n: number) => new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(n);
const jour = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const jours = (n: number) => `${n} jour${n > 1 ? "s" : ""} ouvrable${n > 1 ? "s" : ""}`;

function Montants({ a }: { a: AvenantClient }) {
  if (a.total <= 0) return <p className="text-sm font-medium">Sans frais supplémentaires</p>;
  return (
    <div className="space-y-1 text-sm">
      <div className="flex justify-between"><span className="text-muted-foreground">Montant avant taxes</span><span className="tabular-nums">{argent(a.ht)}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">TPS</span><span className="tabular-nums">{argent(a.tps)}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">TVQ</span><span className="tabular-nums">{argent(a.tvq)}</span></div>
      <div className="flex justify-between border-t pt-1 text-base font-semibold"><span>Total à ajouter</span><span className="tabular-nums">{argent(a.total)}</span></div>
    </div>
  );
}

function ASigner({ a, base, entreprise, telephone }: { a: AvenantClient; base: string; entreprise: string; telephone: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dessine = useRef(false);
  const [encre, setEncre] = useState(false);
  const [nom, setNom] = useState("");
  const [accord, setAccord] = useState(false);
  const [mode, setMode] = useState<"lire" | "signer" | "refuser">("lire");
  const [note, setNote] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<"signe" | "refuse" | null>(null);

  // Zone de dessin nette sur écran haute densité ; le dessin est gardé si la fenêtre change de taille (clavier du téléphone).
  useEffect(() => {
    if (mode !== "signer") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ajuster = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.round(rect.width * dpr);
      const h = Math.round(rect.height * dpr);
      if (canvas.width === w && canvas.height === h) return;
      let copie: HTMLCanvasElement | null = null;
      if (canvas.width > 0 && canvas.height > 0) {
        copie = document.createElement("canvas");
        copie.width = canvas.width;
        copie.height = canvas.height;
        copie.getContext("2d")!.drawImage(canvas, 0, 0);
      }
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      if (copie) ctx.drawImage(copie, 0, 0, w, h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.scale(dpr, dpr);
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#1f2937";
    };
    ajuster();
    window.addEventListener("resize", ajuster);
    return () => window.removeEventListener("resize", ajuster);
  }, [mode]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const debut = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    canvasRef.current!.setPointerCapture(e.pointerId);
    dessine.current = true;
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const trace = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dessine.current) return;
    e.preventDefault();
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    setEncre(true);
  };
  const effacer = () => {
    const c = canvasRef.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setEncre(false);
  };
  const vide = () => {
    const c = canvasRef.current;
    if (!c || !c.width || !c.height) return true;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return false;
    return true;
  };

  async function envoyer(chemin: "signer" | "refuser", corps: Record<string, unknown>) {
    setErreur(null);
    setEnCours(true);
    try {
      const r = await fetch(`${base}/${encodeURIComponent(a.id)}/${chemin}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) { setErreur(j.error ?? "Une erreur est survenue. Réessayez ou appelez-nous."); return; }
      setFait(chemin === "signer" ? "signe" : "refuse");
    } catch {
      setErreur("Connexion impossible. Vérifiez votre réseau, puis réessayez.");
    } finally {
      setEnCours(false);
    }
  }
  const signer = () => {
    if (!nom.trim()) { setErreur("Écrivez votre nom complet."); return; }
    if (!encre || vide()) { setErreur("Tracez votre signature dans la zone prévue."); return; }
    if (!accord) { setErreur("Cochez la case pour approuver la modification."); return; }
    void envoyer("signer", { nom: nom.trim(), signature: canvasRef.current!.toDataURL("image/png"), totalAttendu: a.total });
  };

  if (fait === "signe")
    return (
      <div className="rounded-lg border bg-card p-5" data-avenant-signe>
        <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="h-5 w-5 text-emerald-600" /> Merci, la modification {a.numero} est approuvée.</p>
        <p className="mt-1 text-sm text-muted-foreground">Nous l&apos;ajoutons à votre projet. Vous pouvez fermer cette page.</p>
      </div>
    );
  if (fait === "refuse")
    return (
      <div className="rounded-lg border bg-card p-5">
        <p className="font-medium">C&apos;est noté : la modification {a.numero} est refusée.</p>
        <p className="mt-1 text-sm text-muted-foreground">Nous vous appelons pour en discuter avant de continuer ces travaux.</p>
      </div>
    );

  return (
    <div className="rounded-lg border-2 border-primary/40 bg-card p-5" data-avenant-a-signer>
      <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-primary">Modification à approuver · {a.numero}</p>
      <p className="mt-2 whitespace-pre-line text-sm">{a.description}</p>
      {a.impactJours > 0 && <p className="mt-2 text-sm text-muted-foreground">Durée ajoutée aux travaux : environ {jours(a.impactJours)}.</p>}
      <div className="mt-4 rounded-md bg-muted/60 p-3"><Montants a={a} /></div>

      {mode === "lire" && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button type="button" onClick={() => setMode("signer")} className="inline-flex h-12 flex-1 items-center justify-center rounded-md bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary/90">Approuver et signer</button>
          <button type="button" onClick={() => setMode("refuser")} className="inline-flex h-12 items-center justify-center rounded-md border px-4 text-sm font-medium hover:bg-muted">Refuser</button>
        </div>
      )}

      {mode === "signer" && (
        <div className="mt-4">
          <label className="mb-1 block text-sm font-medium" htmlFor={`nom-${a.id}`}>Nom complet</label>
          <input id={`nom-${a.id}`} value={nom} onChange={(e) => setNom(e.target.value)} className="mb-4 h-11 w-full rounded-md border border-input bg-background px-3 text-sm" placeholder="Votre nom complet" autoComplete="name" />
          <div className="relative mb-2 rounded-md border-2 border-dashed bg-white">
            <canvas ref={canvasRef} className="h-40 w-full touch-none rounded-md" onPointerDown={debut} onPointerMove={trace} onPointerUp={() => (dessine.current = false)} onPointerLeave={() => (dessine.current = false)} aria-label="Zone de signature" />
            {!encre && <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-gray-400">Signez ici</span>}
          </div>
          <button type="button" onClick={effacer} className="mb-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><Eraser className="h-3.5 w-3.5" /> Effacer et recommencer</button>
          <label className="mb-4 flex cursor-pointer items-start gap-2.5 text-sm">
            <input type="checkbox" checked={accord} onChange={(e) => setAccord(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" />
            <span>
              J&apos;approuve la modification {a.numero}{a.total > 0 ? ` au montant de ${argent(a.total)} (taxes incluses), qui s'ajoute au prix de mon contrat` : ", sans frais supplémentaires"}
              {a.impactJours > 0 ? `, et la durée ajoutée d'environ ${jours(a.impactJours)}` : ""}, et j&apos;autorise {entreprise} à faire ces travaux.
            </span>
          </label>
          {erreur && <p className="mb-3 text-sm font-medium text-destructive" role="alert">{erreur}</p>}
          <button type="button" onClick={signer} disabled={enCours} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary text-base font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
            {enCours && <Loader2 className="h-4 w-4 animate-spin" />}{enCours ? "Signature en cours…" : "Approuver la modification"}
          </button>
          <button type="button" onClick={() => { setMode("lire"); setErreur(null); }} className="mt-2 w-full text-center text-xs text-muted-foreground hover:text-foreground">Retour</button>
          <p className="mt-3 text-center text-xs text-muted-foreground">Votre signature électronique a la même valeur qu&apos;une signature manuscrite (Loi concernant le cadre juridique des technologies de l&apos;information, Québec).</p>
        </div>
      )}

      {mode === "refuser" && (
        <div className="mt-4">
          <label className="mb-1 block text-sm font-medium" htmlFor={`note-${a.id}`}>Dites-nous pourquoi (facultatif)</label>
          <textarea id={`note-${a.id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} className="mb-3 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" placeholder="Ex. : trop cher, je préfère en discuter, je veux une autre solution…" />
          {erreur && <p className="mb-3 text-sm font-medium text-destructive" role="alert">{erreur}</p>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={() => void envoyer("refuser", { note })} disabled={enCours} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-md border border-destructive px-4 text-sm font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-60">
              {enCours && <Loader2 className="h-4 w-4 animate-spin" />}Refuser la modification
            </button>
            <button type="button" onClick={() => { setMode("lire"); setErreur(null); }} className="inline-flex h-11 items-center justify-center rounded-md border px-4 text-sm hover:bg-muted">Retour</button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Une question avant de décider ? Appelez-nous au {telephone}.</p>
        </div>
      )}
    </div>
  );
}

export function AvenantsClient({ avenants, base, entreprise, telephone }: {
  avenants: AvenantClient[];
  /** Début des routes publiques : /api/public/suivi/<projet>/<sig>/avenant */
  base: string;
  entreprise: string;
  telephone: string;
}) {
  const aSigner = avenants.filter((a) => a.etat === "a_signer");
  const signes = avenants.filter((a) => a.etat === "signe");
  if (!aSigner.length && !signes.length) return null;
  return (
    <div id="avenants" className="mb-6 scroll-mt-4 space-y-3" data-avenants-client>
      {aSigner.map((a) => <ASigner key={a.id} a={a} base={base} entreprise={entreprise} telephone={telephone} />)}
      {signes.length > 0 && (
        <div className="rounded-lg border bg-card p-5 text-sm">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Modifications approuvées</p>
          <ul className="mt-2 divide-y">
            {signes.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                <span className="min-w-0 flex-1"><span className="font-medium">{a.numero}</span> · {a.description.split("\n")[0].slice(0, 120)}</span>
                <span className="tabular-nums">{a.total > 0 ? argent(a.total) : "Sans frais"}</span>
                <span className="w-full text-xs text-muted-foreground">Signée{a.signePar ? ` par ${a.signePar}` : ""}{a.signeLe ? ` le ${jour(a.signeLe)}` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
