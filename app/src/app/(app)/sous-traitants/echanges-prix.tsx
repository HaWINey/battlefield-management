"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BellOff, Check, ExternalLink, FileText, Mail, Play, RefreshCw, Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn, formatCAD } from "@/lib/utils";
import type { EchangesSt, PrixVue } from "@/lib/sous-traitants/types-echanges";
import { couperIaSousTraitant, echangesSousTraitant, majPrixSousTraitant } from "./actions";

const quand = (iso: string) => new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" }).format(new Date(iso));
const lienGmail = (providerId: string | null, boite: string | null) =>
  providerId?.startsWith("gmail:")
    ? `https://mail.google.com/mail/u/${boite ? `?authuser=${boite}` : ""}#all/${providerId.slice(6)}`
    : null;
const GAMME: Record<string, string> = { ECONOMIQUE: "Économique", MILIEU: "Milieu de gamme", HAUT_DE_GAMME: "Haut de gamme" };
const STATUT: Record<string, string> = { A_VALIDER: "À valider", VALIDE: "Validé", REJETE: "Rejeté" };
const SOURCE: Record<string, string> = { FORMULAIRE: "formulaire", COURRIEL: "courriel", PIECE_JOINTE: "pièce jointe", MANUEL: "manuel" };

function montant(p: PrixVue): string {
  if (p.prix !== null) return `${formatCAD(p.prix)} / ${p.unite}`;
  if (p.prixMin !== null && p.prixMax !== null) return `${formatCAD(p.prixMin)} à ${formatCAD(p.prixMax)} / ${p.unite}`;
  return `— / ${p.unite}`;
}

/**
 * « Échanges & prix » d'un sous-traitant : courriels de la demande de prix, réponses (et réponses de l'IA),
 * listes de prix reçues (PDF, photos, Excel — ouvrables), prix extraits à valider, gamme du service.
 */
/** boiteCourriel : boîte Gmail de l'entreprise (lien « ouvrir dans Gmail »). */
export function EchangesPrix({ id, nom, aValider = 0, nbPrix = 0, enLigne = false, boiteCourriel }: { id: string; nom: string; aValider?: number; nbPrix?: number; enLigne?: boolean; boiteCourriel: string | null }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<EchangesSt | null>(null);
  const [charge, setCharge] = useState(false);
  const [edition, setEdition] = useState<Record<string, string>>({});
  const router = useRouter();

  async function charger() {
    setCharge(true);
    try {
      setD(await echangesSousTraitant(id));
    } finally {
      setCharge(false);
    }
  }
  function ouvrir(v: boolean) {
    setOpen(v);
    if (v) void charger();
    else router.refresh();
  }
  async function maj(p: PrixVue, m: Parameters<typeof majPrixSousTraitant>[1]) {
    const r = await majPrixSousTraitant(p.id, m);
    if (!r.ok) toast.error(r.error ?? "Erreur");
    await charger();
  }
  // Fiche détaillée (/sous-traitants/[id]) : contenu affiché directement, chargé à l'ouverture de la page.
  useEffect(() => {
    if (enLigne) void charger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enLigne, id]);
  async function couper(v: boolean) {
    const r = await couperIaSousTraitant(id, v);
    if (r.ok) toast.success(v ? "Demande de prix et IA arrêtées" : "L'IA répondra de nouveau");
    await charger();
  }

  const barre = (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {d && (
          <>
            <span className={cn("rounded-full px-2 py-0.5 font-medium", d.iaCoupee ? "bg-muted text-muted-foreground" : "bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-100")}>
              {d.iaCoupee ? "Arrêté · l'IA ne répond plus" : `${d.relances ? `${d.relances} relance(s) prévue(s)` : "Aucune relance prévue"} · l'IA répond`}
            </span>
            {d.gamme && <span className="rounded-full bg-info-doux px-2 py-0.5 font-medium text-info">{GAMME[d.gamme] ?? d.gamme}</span>}
            <Button size="sm" variant="outline" className="h-7" onClick={() => void couper(!d.iaCoupee)}>
              {d.iaCoupee ? <><Play className="mr-1 h-3.5 w-3.5" /> Reprendre l&apos;IA</> : <><BellOff className="mr-1 h-3.5 w-3.5" /> Arrêter</>}
            </Button>
          </>
        )}
        <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" title="Actualiser" aria-label="Actualiser" disabled={charge} onClick={() => void charger()}>
          <RefreshCw className={cn("h-3.5 w-3.5", charge && "animate-spin")} />
        </Button>
      </div>
      {d?.descriptionService && <p className="text-xs italic text-muted-foreground">« {d.descriptionService} »</p>}
    </div>
  );
  const contenu = (
    <>
        {!d ? (
          <p className="text-sm text-muted-foreground">Chargement…</p>
        ) : (
          <div className="space-y-6">
            <section>
              <h3 className="mb-2 text-sm font-semibold">Prix reçus ({d.prix.length})</h3>
              {d.prix.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun prix pour l&apos;instant.</p>
              ) : (
                <ul className="divide-y rounded-lg border text-sm">
                  {d.prix.map((p) => (
                    <li key={p.id} className={cn("flex flex-wrap items-center gap-2 p-2", p.statut === "REJETE" && "opacity-50")}>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">
                          {p.prefere && <Star className="mr-1 inline h-3.5 w-3.5 fill-amber-400 text-warning" />}
                          {p.libelle}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {montant(p)} · {SOURCE[p.source] ?? p.source} · {quand(p.createdAt)}
                          {p.note ? ` · ${p.note}` : ""}
                        </p>
                      </div>
                      <span className={cn("rounded px-1.5 py-0.5 text-2xs", p.statut === "VALIDE" ? "bg-success-doux text-success" : p.statut === "REJETE" ? "bg-muted text-muted-foreground" : "bg-warning-doux text-warning")}>
                        {STATUT[p.statut] ?? p.statut}
                      </span>
                      <Input
                        className="h-8 w-24"
                        inputMode="decimal"
                        placeholder="corriger"
                        value={edition[p.id] ?? ""}
                        onChange={(e) => setEdition({ ...edition, [p.id]: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter") return;
                          const n = Number((edition[p.id] ?? "").replace(",", "."));
                          if (Number.isFinite(n) && n > 0) void maj(p, { prix: n, statut: "VALIDE" });
                        }}
                        title="Nouveau prix puis Entrée (le valide)"
                      />
                      <Button size="icon" variant="ghost" className="h-8 w-8" title="Valider" aria-label="Valider ce prix" onClick={() => void maj(p, { statut: "VALIDE" })}><Check className="h-4 w-4 text-success" /></Button>
                      {p.cle && (
                        <Button size="icon" variant="ghost" className="h-8 w-8" title="Sous-traitant préféré pour cet article (utilisé dans les soumissions)" aria-label="Sous-traitant préféré pour cet article" aria-pressed={!!p.prefere} onClick={() => void maj(p, { prefere: !p.prefere })}>
                          <Star className={cn("h-4 w-4", p.prefere ? "fill-amber-400 text-warning" : "text-muted-foreground")} />
                        </Button>
                      )}
                      <Button size="icon" variant="ghost" className="h-8 w-8" title="Rejeter" aria-label="Rejeter ce prix" onClick={() => void maj(p, { statut: "REJETE" })}><X className="h-4 w-4 text-destructive" /></Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold">Échanges</h3>
              {d.messages.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun échange pour l&apos;instant.</p>
              ) : (
                <ol className="space-y-3">
                  {d.messages.map((m, i) => {
                    const entrant = m.sens !== "SORTANT";
                    const avantReponse = !d.messages.slice(0, i).some((x) => x.sens !== "SORTANT");
                    const auteur = m.sens === "FORMULAIRE" ? "Formulaire « Vos tarifs »" : entrant ? "Réponse reçue" : avantReponse ? "Demande de prix (automatique)" : "Réponse envoyée (IA, au nom de l'admin)";
                    const gmail = lienGmail(m.providerId, boiteCourriel);
                    return (
                      <li key={m.id} className={cn("rounded-lg border p-3 text-sm", entrant ? "mr-8 border-warning-bord bg-warning-doux text-warning" : "ml-8 bg-muted text-foreground")}>
                        <div className="mb-1 flex items-center gap-1.5 text-xs opacity-80">
                          <Mail className="h-3 w-3" />
                          <span className={cn(entrant && "font-semibold")}>{auteur}</span>
                          {gmail && <a href={gmail} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:underline">Gmail <ExternalLink className="h-3 w-3" /></a>}
                          <span className="ml-auto">{quand(m.createdAt)}</span>
                        </div>
                        {m.sujet && <p className="mb-1 font-medium">{m.sujet}</p>}
                        <p className={cn("whitespace-pre-wrap", !entrant && avantReponse && "line-clamp-6 opacity-80")}>{m.corps}</p>
                        {m.pieces.length > 0 && (
                          <ul className="mt-2 flex flex-wrap gap-2">
                            {m.pieces.map((p) => (
                              <li key={p.fichier}>
                                <a href={`/api/files-raw/${encodeURIComponent(p.fichier)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border bg-background px-2 py-1 text-xs text-foreground hover:border-primary">
                                  <FileText className="h-3 w-3" /> {p.nom} <span className="text-muted-foreground">({Math.max(1, Math.round(p.taille / 1024))} Ko)</span>
                                </a>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        )}
    </>
  );

  if (enLigne) {
    return (
      <div className="space-y-4">
        {barre}
        {contenu}
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={ouvrir}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" title="Échanges & prix" aria-label="Échanges & prix" className="relative" data-echanges-prix={id}>
          <FileText className={cn("h-4 w-4", aValider > 0 ? "text-warning" : nbPrix > 0 ? "text-success" : "text-muted-foreground")} />
          {aValider > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-warning px-1 text-2xs font-semibold leading-4 text-white">{aValider}</span>}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="pr-6">Échanges & prix — {nom}</DialogTitle>
        </DialogHeader>
        {barre}
        {contenu}
      </DialogContent>
    </Dialog>
  );
}
