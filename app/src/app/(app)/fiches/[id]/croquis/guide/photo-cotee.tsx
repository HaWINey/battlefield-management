"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, CloudOff, ImageDown, Loader2, Pencil, Ruler, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { afficherMesure, type UniteSaisie } from "@/lib/fiches/mesure-libre";
import type { UniteNue } from "@/lib/fiches/ruban";
import {
  ajouterCote, assezLoin, AUCUNE_COTE, MAX_COTES, coteEnAttente, deplacerPoint, LONGUEUR_MAX_LIBELLE, modifierCote, placementCote, poserMesure, serialiserCotes, supprimerCote,
  type CotePhoto, type CotesPhoto, type PointRel,
} from "@/lib/fiches/guide/photo-cotee";
import { enregistrerCotesPhoto, lireCotesPhotos } from "../../../guide-actions";
import { envoyerJournal, noterPrise, signalRuban } from "../ruban";
import { PanneauGuide, PaveGuide, useMesuresGuide, uuid, type MesureRecue } from "./panneau-guide";

const urlPhoto = (id: string, w: number) => `/api/files/${id}?w=${w}`;
const texteCote = (c: CotePhoto, unite: UniteSaisie) => `${c.libelle ? `${c.libelle} : ` : ""}${c.mm === null ? "?" : afficherMesure(c.mm, unite)}`;

/**
 * Image cotée pour le PDF ou le partage : la photo avec ses cotes dessinées par-dessus (canvas → PNG).
 * Navigateur seulement. `largeurMax` borne la taille de l'image produite.
 */
export async function imageCotee(documentId: string, cotes: CotesPhoto, unite: UniteSaisie, largeurMax = 1600): Promise<Blob> {
  const img = new Image();
  img.decoding = "async";
  img.src = urlPhoto(documentId, largeurMax);
  await img.decode();
  const k = Math.min(1, largeurMax / img.naturalWidth);
  const W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("Canvas indisponible");
  g.drawImage(img, 0, 0, W, H);
  const ep = Math.max(3, W / 300);
  const police = Math.max(16, W / 45);
  for (const c of cotes.cotes) {
    const p = placementCote(c, W, H);
    g.lineCap = "round";
    // Trait blanc dessous, couleur dessus : lisible sur n'importe quelle photo.
    for (const [couleur, largeur] of [["#ffffff", ep * 2.4], [c.mm === null ? "#d97706" : "#dc2626", ep]] as const) {
      g.strokeStyle = couleur;
      g.lineWidth = largeur;
      g.beginPath(); g.moveTo(p.ax, p.ay); g.lineTo(p.bx, p.by); g.stroke();
      const n = Math.hypot(p.bx - p.ax, p.by - p.ay) || 1;
      const ox = (-(p.by - p.ay) / n) * ep * 4, oy = ((p.bx - p.ax) / n) * ep * 4;
      for (const [x, y] of [[p.ax, p.ay], [p.bx, p.by]] as const) { g.beginPath(); g.moveTo(x - ox, y - oy); g.lineTo(x + ox, y + oy); g.stroke(); }
    }
    const t = texteCote(c, unite);
    g.save();
    g.translate(p.mx, p.my);
    g.rotate((p.angleDeg * Math.PI) / 180);
    g.font = `bold ${police}px Helvetica, Arial, sans-serif`;
    const l = g.measureText(t).width;
    g.fillStyle = "rgba(255,255,255,0.92)";
    g.fillRect(-l / 2 - police * 0.3, -police * 1.35, l + police * 0.6, police * 1.25);
    g.fillStyle = c.mm === null ? "#b45309" : "#991b1b";
    g.textAlign = "center";
    g.fillText(t, 0, -police * 0.38);
    g.restore();
  }
  return new Promise((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error("Image impossible"))), "image/png"));
}

type Glisse = { id: string; bout: "a" | "b" } | null;

/**
 * PHOTOS COTÉES : on choisit une photo de la fiche, on touche deux points, et la prochaine mesure reçue du
 * ruban (ou tapée au pavé) se pose sur ce trait. Les cotes se déplacent (poignées), se renomment, se
 * suppriment ; elles sont gardées au serveur (Document.cotesPhoto) peu après chaque changement.
 */
export function PhotoCotee({ ficheId, photos, photoId: photoInitiale = null, unite, uniteNue, mesureRecue = null, ecouterRuban = false, surFermer }: {
  ficheId: string;
  /** Photos reçues par le serveur (comme `photosServeur` du croquis) : murId "" = photo d'ensemble. */
  photos: { id: string; murId: string }[];
  photoId?: string | null;
  unite: UniteSaisie;
  uniteNue: UniteNue;
  mesureRecue?: MesureRecue | null;
  ecouterRuban?: boolean;
  surFermer: () => void;
}) {
  const [photo, setPhoto] = useState<string | null>(photoInitiale ?? photos[0]?.id ?? null);
  const [toutes, setToutes] = useState<Record<string, CotesPhoto>>({});
  const [charge, setCharge] = useState(false);
  const [premier, setPremier] = useState<PointRel | null>(null);
  const [choisie, setChoisie] = useState<string | null>(null);
  const [glisse, setGlisse] = useState<Glisse>(null);
  const [taille, setTaille] = useState<{ w: number; h: number } | null>(null);
  const [etat, setEtat] = useState<"ok" | "attente" | "envoi" | "erreur">("ok");
  const svgRef = useRef<SVGSVGElement>(null);
  const cotes = (photo && toutes[photo]) || AUCUNE_COTE;
  const cotesRef = useRef(toutes); cotesRef.current = toutes;

  useEffect(() => {
    let vivant = true;
    lireCotesPhotos(ficheId)
      .then((r) => { if (vivant && r.ok && r.photos) setToutes((avant) => ({ ...Object.fromEntries(r.photos!.map((p) => [p.documentId, p.cotes])), ...avant })); })
      .catch(() => { /* hors ligne : on part de rien, l'enregistrement réessaiera */ })
      .finally(() => { if (vivant) setCharge(true); });
    return () => { vivant = false; };
  }, [ficheId]);
  const choisirPhoto = (id: string) => {
    if (id === photo) return;
    setPhoto(id); setTaille(null); setPremier(null); setChoisie(null);
  };

  // ── Enregistrement à mesure (une photo à la fois, la dernière version gagne) ──
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aEnvoyer = useRef(new Set<string>());
  const envoyerMaintenant = useCallback(async () => {
    const ids = [...aEnvoyer.current];
    aEnvoyer.current.clear();
    if (!ids.length) return;
    setEtat("envoi");
    let ok = true;
    for (const id of ids) {
      try {
        const r = await enregistrerCotesPhoto(id, JSON.parse(serialiserCotes(cotesRef.current[id] ?? AUCUNE_COTE)) as CotesPhoto);
        if (!r.ok) { ok = false; toast.error(r.error ?? "Cotes refusées."); }
      } catch { ok = false; aEnvoyer.current.add(id); }
    }
    setEtat(ok ? "ok" : "erreur");
    if (aEnvoyer.current.size) minuterie.current = setTimeout(() => void envoyerMaintenant(), 10_000);
  }, []);
  useEffect(() => () => { if (minuterie.current) clearTimeout(minuterie.current); void envoyerMaintenant(); }, [envoyerMaintenant]);

  const changer = (f: (c: CotesPhoto) => CotesPhoto) => {
    if (!photo) return;
    const id = photo;
    setToutes((t) => {
      const n = { ...t, [id]: f(t[id] ?? AUCUNE_COTE) };
      cotesRef.current = n;
      return n;
    });
    aEnvoyer.current.add(id);
    setEtat("attente");
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = setTimeout(() => void envoyerMaintenant(), 800);
  };

  // ── Mesures : la prochaine se pose sur la cote en attente ──
  const recevoir = (m: MesureRecue) => {
    const att = coteEnAttente(cotesRef.current[photo ?? ""] ?? AUCUNE_COTE);
    if (!photo || !att) { signalRuban(false); toast.error("Tracez d'abord un trait sur la photo (deux touchers)."); return; }
    changer((c) => poserMesure(c, m.mm));
    noterPrise(ficheId, { cible: "libre", mm: Math.round(m.mm), texteBrut: m.texteBrut ?? null, source: m.source ?? "DOIGT", suite: "RETENUE" });
    void envoyerJournal(ficheId);
    signalRuban(true);
  };
  const { enCours } = useMesuresGuide({ mesureRecue, ecouterRuban, uniteNue, surMesure: recevoir });

  // ── Toucher la photo ──
  const relatif = (e: React.PointerEvent): PointRel => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const surRelache = (e: React.PointerEvent<SVGSVGElement>) => {
    if (glisse) { setGlisse(null); return; }
    const p = relatif(e);
    if (!premier) { setPremier(p); setChoisie(null); return; }
    setPremier(null);
    if (!assezLoin(premier, p)) { toast.error("Deux points trop proches : touchez les deux bouts de ce que vous mesurez."); return; }
    if (cotes.cotes.length >= MAX_COTES) { toast.error(`${MAX_COTES} cotes au plus par photo.`); return; }
    const id = uuid().slice(0, 8);
    changer((c) => ajouterCote(c, { id, a: premier, b: p }));
    setChoisie(id);
  };
  const surDeplace = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!glisse) return;
    changer((c) => deplacerPoint(c, glisse.id, glisse.bout, relatif(e)));
  };

  const W = taille?.w ?? 1000, H = taille?.h ?? 750;
  const ep = Math.max(3, W / 300);
  const att = coteEnAttente(cotes);
  const sel = cotes.cotes.find((c) => c.id === choisie) ?? null;
  const telecharger = async () => {
    if (!photo) return;
    try {
      const b = await imageCotee(photo, cotes, unite);
      const url = URL.createObjectURL(b);
      const a = document.createElement("a");
      a.href = url;
      a.download = `photo-cotee-${photo}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error("Image impossible à produire (photo pas encore chargée ?)."); }
  };

  if (!photos.length) {
    return (
      <PanneauGuide data="photo-cotee" titre="Photos cotées" surFermer={surFermer}>
        <p className="text-base text-muted-foreground">Aucune photo reçue pour cette pièce. Prenez une photo (pièce ou mur), attendez qu&apos;elle soit envoyée, puis revenez ici.</p>
      </PanneauGuide>
    );
  }
  return (
    <PanneauGuide data="photo-cotee" titre="Photo cotée" surFermer={surFermer}
      sousTitre={etat === "envoi" || etat === "attente" ? "Enregistrement…" : etat === "erreur" ? "Pas enregistré : nouvel essai bientôt" : `${cotes.cotes.length} cote${cotes.cotes.length > 1 ? "s" : ""}`}
      pied={
        <div className="space-y-2">
          {att && <PaveGuide uniteNue={uniteNue} etiquette={att.libelle || "Longueur du trait"} surValider={(mm) => recevoir({ id: uuid(), mm, source: "DOIGT" })} />}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-14 text-base" data-photo-annuler-point disabled={!premier} onClick={() => setPremier(null)}><X className="h-5 w-5" /> Annuler le point</Button>
            <Button type="button" variant="outline" className="h-14 text-base" data-photo-exporter disabled={!cotes.cotes.length} onClick={() => void telecharger()}><ImageDown className="h-5 w-5" /> Image cotée</Button>
          </div>
        </div>
      }>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" data-photo-choix>
        {photos.map((p) => (
          <button key={p.id} type="button" data-photo-vignette={p.id} onClick={() => choisirPhoto(p.id)}
            className={cn("relative h-16 w-16 shrink-0 overflow-hidden rounded-md border-2", p.id === photo ? "border-primary" : "border-transparent")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urlPhoto(p.id, 240)} alt="" className="h-full w-full object-cover" />
            {(toutes[p.id]?.cotes.length ?? 0) > 0 && <span className="absolute bottom-0 right-0 rounded-tl bg-primary px-1 text-xs font-bold text-primary-foreground">{toutes[p.id].cotes.length}</span>}
          </button>
        ))}
      </div>

      <div className={cn("rounded-xl border-2 px-3 py-2 text-center text-base font-medium", att ? "border-warning-bord bg-warning-doux text-warning" : premier ? "border-primary bg-primary/10" : "bg-muted/40")} data-photo-consigne aria-live="polite">
        {att ? <span className="flex items-center justify-center gap-2"><Ruler className="h-5 w-5" /> Mesurez ce trait au ruban{enCours ? ` · ${enCours}` : ""}</span>
          : premier ? "Touchez le deuxième bout"
          : "Touchez un bout de ce que vous mesurez, puis l'autre"}
      </div>

      {photo && (
        <div className="relative select-none overflow-hidden rounded-lg border bg-black" data-photo-cotee={photo}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={photo} src={urlPhoto(photo, 1600)} alt="Photo à coter" className="block h-auto w-full" draggable={false}
            onLoad={(e) => setTaille({ w: e.currentTarget.naturalWidth || 1000, h: e.currentTarget.naturalHeight || 750 })} />
          {taille && (
            <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full touch-none" data-photo-calque
              onPointerUp={surRelache} onPointerMove={surDeplace} onPointerLeave={() => setGlisse(null)}>
              {cotes.cotes.map((c) => {
                const p = placementCote(c, W, H);
                const vise = c.id === choisie;
                const couleur = c.mm === null ? "stroke-warning" : "stroke-destructive";
                return (
                  <g key={c.id} data-cote={c.id} data-mm={c.mm ?? ""}>
                    <line x1={p.ax} y1={p.ay} x2={p.bx} y2={p.by} className="stroke-white" strokeWidth={ep * 2.4} strokeLinecap="round" />
                    <line x1={p.ax} y1={p.ay} x2={p.bx} y2={p.by} className={couleur} strokeWidth={vise ? ep * 1.6 : ep} strokeLinecap="round" />
                    <g transform={`translate(${p.mx} ${p.my}) rotate(${p.angleDeg})`} onPointerUp={(e) => { e.stopPropagation(); setChoisie(c.id); setPremier(null); }} className="cursor-pointer">
                      <rect x={-W / 12} y={-W / 22} width={W / 6} height={W / 28} rx={W / 160} className="fill-white/90" />
                      <text y={-W / 22 + W / 38} textAnchor="middle" fontSize={W / 42} fontWeight="bold" className={c.mm === null ? "fill-warning" : "fill-destructive"}>{texteCote(c, unite)}</text>
                    </g>
                    {vise && (["a", "b"] as const).map((bout) => (
                      <circle key={bout} data-poignee={bout} cx={bout === "a" ? p.ax : p.bx} cy={bout === "a" ? p.ay : p.by} r={W / 45} className="fill-primary/40 stroke-primary" strokeWidth={ep}
                        onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget.ownerSVGElement ?? e.currentTarget).setPointerCapture?.(e.pointerId); setGlisse({ id: c.id, bout }); }} />
                    ))}
                  </g>
                );
              })}
              {premier && <circle cx={premier.x * W} cy={premier.y * H} r={W / 60} className="fill-primary stroke-white" strokeWidth={ep} data-premier-point />}
            </svg>
          )}
          {!taille && <p className="absolute inset-0 flex items-center justify-center text-white"><Loader2 className="h-6 w-6 animate-spin" /></p>}
        </div>
      )}

      {sel && (
        <div className="space-y-2 rounded-lg border p-3" data-cote-choisie={sel.id}>
          <label className="block text-sm text-muted-foreground" htmlFor={`libelle-${sel.id}`}><Pencil className="mr-1 inline h-4 w-4" />Ce que mesure ce trait</label>
          <Input id={`libelle-${sel.id}`} className="h-14 text-base" maxLength={LONGUEUR_MAX_LIBELLE} placeholder="Ex. : hauteur du comptoir" value={sel.libelle}
            onChange={(e) => changer((c) => modifierCote(c, sel.id, { libelle: e.target.value }))} />
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-14 text-base" data-cote-remesurer disabled={sel.mm === null} onClick={() => changer((c) => modifierCote(c, sel.id, { mm: null }))}><Ruler className="h-5 w-5" /> Remesurer</Button>
            <Button type="button" variant="outline" className="h-14 text-base text-destructive" data-cote-supprimer onClick={() => { changer((c) => supprimerCote(c, sel.id)); setChoisie(null); }}><Trash2 className="h-5 w-5" /> Supprimer</Button>
          </div>
          <p className="text-xs text-muted-foreground">Glissez les poignées pour ajuster les bouts du trait.</p>
        </div>
      )}

      {cotes.cotes.length > 0 && (
        <ul className="divide-y rounded-lg border" data-liste-cotes>
          {cotes.cotes.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => setChoisie(c.id)} className={cn("flex min-h-14 w-full items-center justify-between gap-2 px-3 text-left", c.id === choisie && "bg-primary/10")}>
                <span className="text-base">{c.libelle || "Trait sans nom"}</span>
                <span className={cn("text-lg font-semibold tabular-nums", c.mm === null && "text-warning")}>{c.mm === null ? "à mesurer" : afficherMesure(c.mm, unite)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!charge && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Lecture des cotes déjà posées…</p>}
      {etat === "erreur" && <p className="flex items-center gap-2 text-sm text-warning"><CloudOff className="h-4 w-4" /> Cotes pas encore enregistrées : nouvel essai automatique.</p>}
      {etat === "ok" && cotes.cotes.length > 0 && <p className="flex items-center gap-2 text-sm text-success"><Check className="h-4 w-4" /> Cotes enregistrées</p>}
    </PanneauGuide>
  );
}
