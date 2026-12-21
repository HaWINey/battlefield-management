"use client";

import Link from "next/link";
import { useLigneCliquable } from "@/components/ligne-cliquable";
import { useMemo, useState, useTransition } from "react";
import { useAffichageProgressif } from "@/lib/affichage-progressif";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Search, Phone, Mail, Globe, ArrowRightCircle, Handshake, Facebook, Instagram, Linkedin, Sparkles, Tag } from "lucide-react";
import type { LeadEntreprise, LeadEntrepriseStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { setLeadsStatut, setLeadsCategorie, convertirEnProspect, convertirEnSousTraitants, lancerEnrichWebsites } from "./actions";
import { metiersPourCodes } from "@/lib/scrapers/rbq-metiers";
import { telephoneAffiche } from "@/lib/telephone-affiche";

export const STATUT_LABEL: Record<LeadEntrepriseStatus, string> = {
  NEW: "Nouveau",
  ENRICHED: "Enrichi",
  QUALIFIED: "Qualifié",
  CONTACTED: "Contacté",
  REJECTED: "Rejeté",
};

const STATUT_BADGE: Record<string, string> = {
  NEW: "bg-muted text-muted-foreground",
  ENRICHED: "bg-info-doux text-info",
  QUALIFIED: "bg-success-doux text-success",
  CONTACTED: "bg-violet-100 text-violet-800",
  REJECTED: "bg-destructive-doux text-destructive",
};

const selectCls = "h-10 rounded-md border border-input bg-background px-3 text-sm";

function scoreColor(s: number | null): string {
  if (s == null) return "text-muted-foreground";
  if (s >= 80) return "text-success font-semibold";
  if (s >= 50) return "text-warning font-medium";
  return "text-muted-foreground";
}

export function LeadsTable({ rows, regions }: { rows: LeadEntreprise[]; regions: string[] }) {
  const ligne = useLigneCliquable();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [query, setQuery] = useState("");
  const [statut, setStatut] = useState("");
  const [region, setRegion] = useState("");
  const [source, setSource] = useState("");
  const [categorie, setCategorie] = useState("");
  const [scoreMin, setScoreMin] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [nouvelleCat, setNouvelleCat] = useState("");

  const categories = useMemo(
    () => Array.from(new Set(rows.map((r) => r.aiSegment).filter((s): s is string => !!s))).sort(),
    [rows],
  );

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    return rows
      .filter((r) => {
        const matchQ =
          !q ||
          [r.companyName, r.legalName, r.city, r.email, r.rbqLicense, r.neq]
            .filter(Boolean)
            .some((v) => v!.toLowerCase().includes(q));
        return (
          matchQ &&
          (!statut || r.status === statut) &&
          (!region || r.region === region) &&
          (!source || r.source === source) &&
          (!categorie || r.aiSegment === categorie) &&
          (r.aiScore ?? 0) >= scoreMin
        );
      })
      .sort((a, b) => (b.aiScore ?? -1) - (a.aiScore ?? -1));
  }, [rows, query, statut, region, source, categorie, scoreMin]);
  // Vitesse : seules les 100 premières lignes (filtres appliqués) sont rendues ; « Afficher plus » pour la suite.
  const affichage = useAffichageProgressif(filtered, undefined, JSON.stringify([query, statut, region, source, categorie, scoreMin]));

  function toggle(id: string) {
    setSel((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }
  const toutSel = filtered.length > 0 && filtered.every((r) => sel.has(r.id));

  function bulk(statut: LeadEntrepriseStatus, label: string) {
    start(async () => {
      const r = await setLeadsStatut(Array.from(sel), statut);
      if (r.ok) {
        toast.success(`${sel.size} lead(s) → ${label}`);
        setSel(new Set());
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  function classer(cat: string) {
    const c = cat.trim();
    if (!c) {
      toast.error("Entrez une catégorie");
      return;
    }
    start(async () => {
      const r = await setLeadsCategorie(Array.from(sel), c);
      if (r.ok) {
        toast.success(`${sel.size} lead(s) classé(s) dans « ${c} »`);
        setSel(new Set());
        setNouvelleCat("");
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  function ajouterSousTraitants(ids: string[]) {
    start(async () => {
      const r = await convertirEnSousTraitants(ids);
      if (r.ok) {
        const parts = [`${r.crees ?? 0} ajouté(s) aux sous-traitants`];
        if (r.existants) parts.push(`${r.existants} déjà présent(s)`);
        toast.success(parts.join(" · "));
        setSel(new Set());
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative max-w-xs flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Nom, ville, licence, NEQ…" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
        </div>
        <select className={selectCls} value={statut} onChange={(e) => setStatut(e.target.value)}>
          <option value="">Tous les statuts</option>
          {Object.entries(STATUT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select className={selectCls} value={region} onChange={(e) => setRegion(e.target.value)}>
          <option value="">Toutes les régions</option>
          {regions.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <select className={selectCls} value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">Toutes les sources</option>
          <option value="RBQ">RBQ</option>
          <option value="REQ">REQ</option>
          <option value="GOOGLE_PLACES">Google Places</option>
          <option value="WEBSITE">Site web</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Score ≥
          <Input type="number" min={0} max={100} value={scoreMin} onChange={(e) => setScoreMin(Number(e.target.value) || 0)} className="h-9 w-20" />
        </label>
        <Button variant="outline" size="sm" className="ml-auto" disabled={pending}
          title="Trouver le site web et les réseaux sociaux (déduit du courriel)"
          onClick={() => start(async () => {
            const r = await lancerEnrichWebsites();
            if (r.ok) { toast.success("Enrichissement web lancé — sites & réseaux d'ici quelques minutes."); router.refresh(); }
            else toast.error(r.error ?? "Erreur");
          })}>
          <Sparkles className="h-4 w-4" /> Enrichir sites & réseaux
        </Button>
      </div>

      {categories.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-muted-foreground">Type&nbsp;:</span>
          <button
            type="button"
            onClick={() => setCategorie("")}
            className={cn(
              "rounded-full border px-3 py-1 text-xs capitalize transition-colors",
              categorie === "" ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
            )}
          >
            Tous ({rows.length})
          </button>
          {categories.map((c) => {
            const n = rows.filter((r) => r.aiSegment === c).length;
            return (
              <button
                key={c}
                type="button"
                onClick={() => setCategorie(categorie === c ? "" : c)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs capitalize transition-colors",
                  categorie === c ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                )}
              >
                {c} ({n})
              </button>
            );
          })}
        </div>
      )}

      {sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm">
          <span className="font-medium">{sel.size} sélectionné(s)</span>
          <Button variant="outline" size="sm" disabled={pending} onClick={() => bulk("QUALIFIED", "Qualifié")}>Qualifier</Button>
          <Button variant="outline" size="sm" disabled={pending} onClick={() => ajouterSousTraitants(Array.from(sel))}>
            <Handshake className="h-4 w-4" /> Ajouter aux sous-traitants
          </Button>
          <Button variant="outline" size="sm" disabled={pending} onClick={() => bulk("CONTACTED", "Contacté")}>Marquer contacté</Button>
          <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={pending} onClick={() => bulk("REJECTED", "Rejeté")}>Rejeter</Button>
          <span className="mx-1 h-5 w-px bg-border" />
          <Tag className="h-4 w-4 text-muted-foreground" />
          <Input
            list="cat-list"
            placeholder="Classer dans catégorie…"
            value={nouvelleCat}
            onChange={(e) => setNouvelleCat(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); classer(nouvelleCat); } }}
            className="h-8 w-48"
          />
          <datalist id="cat-list">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          <Button variant="outline" size="sm" disabled={pending || !nouvelleCat.trim()} onClick={() => classer(nouvelleCat)}>Classer</Button>
          <Button variant="ghost" size="sm" onClick={() => setSel(new Set())}>Annuler</Button>
        </div>
      )}

      <p className="text-sm text-muted-foreground">{filtered.length} lead(s)</p>

      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={toutSel}
                  onChange={(e) => setSel(e.target.checked ? new Set(filtered.map((r) => r.id)) : new Set())} />
              </TableHead>
              <TableHead>Entreprise</TableHead>
              <TableHead>Type d&apos;entreprise</TableHead>
              <TableHead>Score</TableHead>
              <TableHead>Coordonnées</TableHead>
              <TableHead>Région</TableHead>
              <TableHead>Statut</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow><TableCell colSpan={8} className="py-10 text-center text-muted-foreground">Aucun lead. Lancez un scrape RBQ.</TableCell></TableRow>
            ) : (
              affichage.visibles.map((r) => {
                const metiers = metiersPourCodes(r.rbqSubcategories);
                return (
                <TableRow key={r.id} {...ligne(`/admin/leads/${r.id}`)} className={cn("ligne-cliquable cursor-pointer", sel.has(r.id) && "bg-primary/5")}>
                  <TableCell>
                    <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />
                  </TableCell>
                  <TableCell>
                    <Link href={`/admin/leads/${r.id}`} className="font-medium text-primary hover:underline">{r.companyName}</Link>
                    <span className="block text-xs text-muted-foreground">RBQ {r.rbqLicense ?? "—"}</span>
                    {r.aiNotes && <span className="block max-w-[280px] truncate text-xs text-muted-foreground" title={r.aiNotes}>{r.aiNotes}</span>}
                  </TableCell>
                  <TableCell className="max-w-[220px] text-sm">
                    {r.aiSegment ? (
                      <span className="font-medium capitalize">{r.aiSegment}</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                    {metiers.length > 0 ? (
                      <span className="block truncate text-xs text-muted-foreground" title={metiers.join(", ")}>
                        {metiers.slice(0, 2).join(", ")}{metiers.length > 2 ? ` +${metiers.length - 2}` : ""}
                      </span>
                    ) : r.rbqSubcategories.length > 0 ? (
                      <span className="block truncate text-xs text-muted-foreground" title={`Sous-catégories RBQ : ${r.rbqSubcategories.join(", ")}`}>
                        RBQ {r.rbqSubcategories.slice(0, 3).join(", ")}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className={cn("tabular-nums", scoreColor(r.aiScore))}>
                    {r.aiScore ?? "—"}
                  </TableCell>
                  <TableCell className="text-xs">
                    <span className="flex flex-col gap-0.5">
                      {r.phone && <a href={`tel:${r.phone}`} className="flex items-center gap-1 text-primary hover:underline"><Phone className="h-3 w-3" />{telephoneAffiche(r.phone)}</a>}
                      {r.email && <a href={`mailto:${r.email}`} className="flex items-center gap-1 text-primary hover:underline"><Mail className="h-3 w-3" />{r.email}</a>}
                      {r.website && <a href={r.website} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-primary hover:underline"><Globe className="h-3 w-3" />site</a>}
                      {(r.facebook || r.instagram || r.linkedin) && (
                        <span className="flex items-center gap-2 pt-0.5 text-muted-foreground">
                          {r.facebook && <a href={r.facebook} target="_blank" rel="noreferrer" title="Facebook" className="hover:text-primary"><Facebook className="h-3.5 w-3.5" /></a>}
                          {r.instagram && <a href={r.instagram} target="_blank" rel="noreferrer" title="Instagram" className="hover:text-primary"><Instagram className="h-3.5 w-3.5" /></a>}
                          {r.linkedin && <a href={r.linkedin} target="_blank" rel="noreferrer" title="LinkedIn" className="hover:text-primary"><Linkedin className="h-3.5 w-3.5" /></a>}
                        </span>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">{r.region ?? "—"}<span className="block text-xs text-muted-foreground">{r.city}</span></TableCell>
                  <TableCell>
                    <span className={cn("rounded px-2 py-0.5 text-xs font-medium", STATUT_BADGE[r.status])}>{STATUT_LABEL[r.status]}</span>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" title="Ajouter aux sous-traitants (pour campagnes)" disabled={pending}
                      onClick={() => ajouterSousTraitants([r.id])}>
                      <Handshake className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" title="Convertir en prospect (Lead client)" disabled={pending}
                      onClick={() => start(async () => {
                        const res = await convertirEnProspect(r.id);
                        if (res.ok && res.id) { toast.success("Prospect créé"); router.push(`/leads/${res.id}`); }
                        else toast.error(res.error ?? "Erreur");
                      })}>
                      <ArrowRightCircle className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
                );
              })
            )}
            {affichage.reste > 0 && (
              <TableRow data-afficher-plus>
                <TableCell colSpan={99} className="py-3 text-center">
                  <Button variant="outline" size="sm" onClick={affichage.plus}>Afficher {Math.min(affichage.reste, 100)} de plus</Button>
                  <Button variant="ghost" size="sm" className="ml-2" onClick={affichage.tout}>Tout afficher ({affichage.reste} de plus)</Button>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
