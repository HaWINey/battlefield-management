"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, FileText, ImageIcon, Loader2, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { CATALOGUE_ELEMENTS, LIBELLE_DIRECTION, type ElementSaisie, type FicheSaisie, type MurSaisie } from "@/lib/fiches/types";
import { mmEnSaisie, mmEnTexte, saisieEnMm, type UniteAffichage } from "@/lib/fiches/unites";
import {
  avecLongueurs,
  chevauchements,
  estimee,
  poserSurMur,
  raisonDeRejet,
  type Application,
  type ElementPropose,
  type LongueurProposee,
  type Proposition,
} from "@/lib/fiches/analyse-photos/proposition";

interface DocDossier { id: string; nom: string; type: string | null; createdAt: string }

const estPdf = (d: DocDossier) => d.type === "application/pdf";

/**
 * « Remplir à partir de photos » (onglet Pièce — mesures, cuisine). Analyse → révision → ajout.
 * « Ajouter à la fiche » ne parle PAS au serveur : les éléments cochés entrent dans l'éditeur
 * ouvert (`ajouter`), et c'est sa sauvegarde habituelle qui enregistre.
 */
export function RemplirDepuisPhotos({
  ficheId,
  fiche,
  unite,
  ajouter,
}: {
  ficheId: string;
  fiche: FicheSaisie;
  unite: UniteAffichage;
  ajouter: (choix: { murs: MurSaisie[]; elements: ElementSaisie[]; longueurs: LongueurProposee[] }) => Application;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [docs, setDocs] = useState<DocDossier[] | null>(null);
  const [photos, setPhotos] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState<string | null>(null);
  /** Mur que montre chaque photo (indiqué par Jean) ; absent ou null = vue d'ensemble / ne sait pas. */
  const [murPhoto, setMurPhoto] = useState<Map<string, number | null>>(new Map());
  const [longueursCochees, setLongueursCochees] = useState<Set<string>>(new Set());
  const [envoi, setEnvoi] = useState(false);
  const [analyse, setAnalyse] = useState(false);
  const [prop, setProp] = useState<Proposition | null>(null);
  const [edites, setEdites] = useState<ElementPropose[]>([]);
  const [coches, setCoches] = useState<Set<string>>(new Set());
  const [avecMurs, setAvecMurs] = useState(true);
  const fichierRef = useRef<HTMLInputElement>(null);
  const cuisine = fiche.type === "CUISINE";

  async function chargerDocs() {
    const r = await fetch(`/api/fiches/${ficheId}/photos`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(j.error ?? "Impossible de lire le dossier."); return; }
    setDocs(j.documents);
  }
  // Le dossier est lu à la première ouverture seulement (puis tenu à jour par les téléversements).
  useEffect(() => { if (ouvert && docs === null) void chargerDocs(); }, [ouvert]); // eslint-disable-line react-hooks/exhaustive-deps

  async function televerser(liste: FileList | null) {
    if (!liste?.length) return;
    setEnvoi(true);
    try {
      const fd = new FormData();
      for (const f of Array.from(liste)) fd.append("file", f);
      const r = await fetch(`/api/fiches/${ficheId}/photos`, { method: "POST", body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(j.error ?? "Téléversement impossible."); return; }
      const nouveaux = j.documents as DocDossier[];
      setDocs((d) => [...nouveaux, ...(d ?? [])]);
      // Les photos téléversées sont cochées ; un PDF devient le plan s'il n'y en a pas encore.
      setPhotos((s) => new Set([...s, ...nouveaux.filter((d) => !estPdf(d)).map((d) => d.id)]));
      const pdf = nouveaux.find(estPdf);
      if (pdf) setPlan((p) => p ?? pdf.id);
    } catch {
      toast.error("Pas de connexion — réessayez.");
    } finally {
      setEnvoi(false);
      if (fichierRef.current) fichierRef.current.value = "";
    }
  }

  async function lancer() {
    setAnalyse(true);
    try {
      const r = await fetch(`/api/fiches/${ficheId}/analyse-photos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photos: [...photos].filter((x) => x !== plan).map((id) => ({ id, mur: murPhoto.get(id) ?? null })), plan }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(j.error ?? "L'analyse a échoué."); return; }
      // Champ absent (réponse d'une version antérieure) = aucune longueur proposée.
      const p = { ...(j.proposition as Proposition), longueursMurs: (j.proposition as Proposition).longueursMurs ?? [] };
      setProp(p);
      setEdites(p.elements);
      setCoches(new Set(p.elements.map((e) => e.ref)));
      setAvecMurs(p.murs.length > 0);
      setLongueursCochees(new Set(p.longueursMurs.map((l) => l.murRef)));
    } catch {
      toast.error("Pas de connexion — réessayez.");
    } finally {
      setAnalyse(false);
    }
  }

  // Murs de référence pour revalider les corrections : ceux de la fiche (avec les longueurs du plan
  // COCHÉES, pour les seuls murs sans mesure), ou ceux proposés si elle n'en a aucun.
  const murs = useMemo(
    () => (fiche.murs.length ? avecLongueurs(fiche.murs, (prop?.longueursMurs ?? []).filter((l) => longueursCochees.has(l.murRef))) : prop && avecMurs ? prop.murs : []),
    [fiche.murs, prop, longueursCochees, avecMurs],
  );
  const erreurs = useMemo(() => new Map(edites.map((e) => [e.ref, raisonDeRejet(e, murs, fiche.type)])), [edites, murs, fiche.type]);
  const alertes = useMemo(() => {
    const retenus = edites.filter((e) => coches.has(e.ref) && !erreurs.get(e.ref));
    return chevauchements(fiche.murs.length ? fiche : { ...fiche, murs }, retenus);
  }, [edites, coches, erreurs, fiche, murs]);
  const alertesDe = (ref: string) => alertes.filter((a) => a.refs.includes(ref));
  const nbAjout = edites.filter((e) => coches.has(e.ref) && !erreurs.get(e.ref)).length;

  const modifier = (ref: string, champ: "largeur" | "position", texte: string) =>
    setEdites((l) => l.map((e) => (e.ref === ref ? { ...e, [champ]: estimee(texte.trim() ? saisieEnMm(texte, unite) : null) } : e)));
  /** Poser (ou déplacer) un élément sur un mur, sans relancer d'analyse ; la position repart à vide. */
  const poser = (ref: string, murRef: string) => setEdites((l) => l.map((e) => (e.ref === ref ? poserSurMur(e, murRef || null, murs) : e)));

  function confirmer() {
    if (!prop) return;
    const r = ajouter({
      murs: avecMurs ? prop.murs : [],
      longueurs: prop.longueursMurs.filter((l) => longueursCochees.has(l.murRef)),
      elements: edites.filter((e) => coches.has(e.ref) && !erreurs.get(e.ref)),
    });
    const nbLongueurs = prop.longueursMurs.filter((l) => longueursCochees.has(l.murRef)).length;
    if (r.ajoutes || nbLongueurs) {
      toast.success([
        r.ajoutes && `${r.ajoutes} élément${r.ajoutes > 1 ? "s" : ""} ajouté${r.ajoutes > 1 ? "s" : ""}`,
        nbLongueurs && `${nbLongueurs} longueur${nbLongueurs > 1 ? "s" : ""} de mur`,
      ].filter(Boolean).join(" et ") + " (estimés) — enregistrement automatique.");
    }
    for (const m of r.ignores) toast.warning(m);
    setOuvert(false);
    setProp(null);
  }

  const groupes = useMemo(() => {
    const parMur = new Map<string, ElementPropose[]>();
    for (const e of edites) {
      const cle = e.murRef ?? "";
      parMur.set(cle, [...(parMur.get(cle) ?? []), e]);
    }
    return [...murs.map((m, i) => ({ cle: m.ref, titre: `Mur ${i + 1} — ${LIBELLE_DIRECTION[m.direction]}${m.longueur.mm !== null ? ` · ${mmEnTexte(m.longueur.mm, unite)}` : " · longueur inconnue"}`, elements: parMur.get(m.ref) ?? [] })),
      { cle: "", titre: "Non placés (mur ou position à préciser)", elements: parMur.get("") ?? [] }].filter((g) => g.elements.length);
  }, [edites, murs, unite]);

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOuvert(true)} disabled={!cuisine}
        title={cuisine ? "Proposer les éléments existants d'après des photos et un plan coté" : "Pour l'instant, réservé aux cuisines"}>
        <Sparkles className="h-4 w-4" /> Remplir à partir de photos
      </Button>
      <Dialog open={ouvert} onOpenChange={(o) => { if (!analyse) setOuvert(o); }}>
        <DialogContent className="max-w-3xl" data-remplir-photos>
          <DialogHeader>
            <DialogTitle>Remplir à partir de photos</DialogTitle>
            <DialogDescription>
              Type de pièce : <strong>Cuisine</strong>. L&apos;IA propose les éléments existants ; vous révisez, puis vous ajoutez. Tout entre en <strong>estimé</strong> ; rien d&apos;existant n&apos;est modifié.
            </DialogDescription>
          </DialogHeader>

          {!prop ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <input ref={fichierRef} type="file" multiple accept="image/*,.heic,.heif,application/pdf" className="hidden" onChange={(e) => void televerser(e.target.files)} />
                <Button type="button" size="sm" disabled={envoi || analyse} onClick={() => fichierRef.current?.click()}>
                  {envoi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Ajouter des photos ou un plan
                </Button>
                <span className="text-xs text-muted-foreground">Gardés dans le dossier du lead. Un PDF ou une image peut servir de plan coté.</span>
              </div>
              {docs === null ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Lecture du dossier…</p>
              ) : docs.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucune photo dans le dossier pour l&apos;instant.</p>
              ) : (
                <ul className="max-h-72 divide-y overflow-y-auto rounded-md border text-sm">
                  {docs.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                      {estPdf(d) ? <FileText className="h-4 w-4 text-muted-foreground" /> : <ImageIcon className="h-4 w-4 text-muted-foreground" />}
                      <span className="min-w-0 flex-1 truncate">{d.nom}</span>
                      {!estPdf(d) && photos.has(d.id) && plan !== d.id && (
                        <select aria-label={`Mur montré par ${d.nom}`} className="h-8 rounded-md border bg-background px-2 text-xs"
                          value={murPhoto.get(d.id) ?? ""}
                          onChange={(ev) => setMurPhoto((m) => new Map(m).set(d.id, ev.target.value ? Number(ev.target.value) : null))}>
                          <option value="">Je ne sais pas / vue d&apos;ensemble</option>
                          {fiche.murs.map((m, i) => (
                            <option key={m.ref} value={i + 1}>Montre le mur {i + 1} ({LIBELLE_DIRECTION[m.direction]}{m.longueur.mm !== null ? `, ${mmEnTexte(m.longueur.mm, unite)}` : ""})</option>
                          ))}
                        </select>
                      )}
                      {!estPdf(d) && (
                        <label className="flex items-center gap-1.5 text-xs">
                          <Checkbox checked={photos.has(d.id) && plan !== d.id} disabled={plan === d.id}
                            onCheckedChange={(v) => setPhotos((s) => { const n = new Set(s); if (v) n.add(d.id); else n.delete(d.id); return n; })} />
                          Photo
                        </label>
                      )}
                      <label className="flex items-center gap-1.5 text-xs">
                        <input type="radio" name="plan" checked={plan === d.id} onChange={() => setPlan(d.id)} onClick={() => { if (plan === d.id) setPlan(null); }} />
                        Plan coté
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {[...photos].filter((x) => x !== plan).length} photo(s){plan ? " + 1 plan" : ""} · 1 analyse = 1 appel IA (plafond 150 par jour)
                </span>
                <Button type="button" disabled={analyse || envoi || (![...photos].some((x) => x !== plan) && !plan)} onClick={() => void lancer()}>
                  {analyse ? <><Loader2 className="h-4 w-4 animate-spin" /> Analyse en cours… (jusqu&apos;à une minute)</> : <><Camera className="h-4 w-4" /> Analyser</>}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4" data-revision>
              {prop.notes.length > 0 && (
                <div className="rounded-md border border-warning/40 bg-warning/5 p-3 text-sm">
                  <p className="font-medium">Notes</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">{prop.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                </div>
              )}
              {prop.murs.length > 0 && (
                <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
                  <Checkbox checked={avecMurs} onCheckedChange={(v) => setAvecMurs(!!v)} className="mt-0.5" />
                  <span>
                    <strong>Ajouter les {prop.murs.length} murs lus sur le plan</strong> (la fiche n&apos;en a aucun) :{" "}
                    {prop.murs.map((m, i) => `${i + 1}. ${m.direction} ${m.longueur.mm !== null ? mmEnTexte(m.longueur.mm, unite) : "?"}`).join(" · ")}
                  </span>
                </label>
              )}
              {prop.longueursMurs.length > 0 && (
                <section className="space-y-1.5 rounded-md border p-3 text-sm" data-longueurs>
                  <h3 className="font-semibold">Longueurs lues sur le plan — murs sans mesure</h3>
                  {prop.longueursMurs.map((l) => (
                    <label key={l.murRef} className="flex items-center gap-2">
                      <Checkbox checked={longueursCochees.has(l.murRef)}
                        onCheckedChange={(v) => setLongueursCochees((s) => { const n = new Set(s); if (v) n.add(l.murRef); else n.delete(l.murRef); return n; })} />
                      Mur {l.numero} ({LIBELLE_DIRECTION[fiche.murs[l.numero - 1]?.direction ?? "E"]}) : {l.longueur.mm !== null ? mmEnTexte(l.longueur.mm, unite) : "?"} <span className="text-xs text-muted-foreground">— entrera en estimée</span>
                    </label>
                  ))}
                </section>
              )}
              {groupes.length === 0 && <p className="text-sm text-muted-foreground">Aucun élément proposé.</p>}
              {groupes.map((g) => (
                <section key={g.cle || "non-places"} className="space-y-2">
                  <h3 className="text-sm font-semibold">{g.titre}</h3>
                  {g.elements.map((e) => {
                    const err = erreurs.get(e.ref);
                    const al = alertesDe(e.ref);
                    const fort = al.some((a) => a.niveau === "chevauchement");
                    return (
                      <div key={e.ref} data-element-propose={e.ref}
                        className={cn("rounded-md border p-2.5 text-sm", fort && "border-warning bg-warning/10", err && "border-destructive/50 bg-destructive/5")}>
                        <div className="flex flex-wrap items-center gap-3">
                          <Checkbox checked={coches.has(e.ref) && !err} disabled={!!err} aria-label={`Ajouter ${CATALOGUE_ELEMENTS[e.type].libelle}`}
                            onCheckedChange={(v) => setCoches((s) => { const n = new Set(s); if (v) n.add(e.ref); else n.delete(e.ref); return n; })} />
                          <span className="min-w-[8rem] flex-1 font-medium">{e.nom || CATALOGUE_ELEMENTS[e.type].libelle}</span>
                          <select aria-label={`Mur de ${CATALOGUE_ELEMENTS[e.type].libelle}`} className="h-8 rounded-md border bg-background px-2 text-xs"
                            value={e.murRef ?? ""} onChange={(ev) => poser(e.ref, ev.target.value)}>
                            <option value="">Non placé</option>
                            {murs.map((m, i) => <option key={m.ref} value={m.ref}>Mur {i + 1}</option>)}
                          </select>
                          <ChampCourt label="Largeur" valeur={e.largeur.mm} unite={unite} surChange={(t) => modifier(e.ref, "largeur", t)} />
                          {e.murRef && <ChampCourt key={`pos-${e.murRef}`} label="Position" valeur={e.position.mm} unite={unite} surChange={(t) => modifier(e.ref, "position", t)} />}
                        </div>
                        {e.indice && <p className="mt-1 text-xs text-muted-foreground">{e.indice}</p>}
                        {err && <p className="mt-1 text-xs text-destructive">{err}</p>}
                        {al.map((a, i) => (
                          <p key={i} className={cn("mt-1 text-xs", a.niveau === "chevauchement" ? "font-medium text-warning" : "text-muted-foreground")}>
                            {a.niveau === "chevauchement" ? "⚠ " : "ⓘ "}{a.message}
                          </p>
                        ))}
                      </div>
                    );
                  })}
                </section>
              ))}
              {prop.rejetes.length > 0 && (
                <section className="space-y-1 rounded-md border border-dashed p-3 text-sm text-muted-foreground" data-rejetes>
                  <h3 className="font-semibold">Rejetés ({prop.rejetes.length}) — pas ajoutables</h3>
                  {prop.rejetes.map((r, i) => <p key={i}><span className="line-through">{r.quoi}</span> — {r.raison}</p>)}
                </section>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <Button type="button" variant="ghost" onClick={() => setProp(null)}>Recommencer</Button>
                <Button type="button" disabled={nbAjout === 0 && !(avecMurs && prop.murs.length) && longueursCochees.size === 0} onClick={confirmer}>
                  Ajouter à la fiche ({nbAjout})
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ChampCourt({ label, valeur, unite, surChange }: { label: string; valeur: number | null; unite: UniteAffichage; surChange: (t: string) => void }) {
  const [texte, setTexte] = useState(mmEnSaisie(valeur, unite));
  return (
    <label className="flex items-center gap-1 text-xs text-muted-foreground">
      {label}
      <span className="relative">
        <Input value={texte} inputMode="decimal" placeholder="?" aria-label={label} className="h-8 w-24 pr-7 text-sm text-foreground"
          onChange={(ev) => { setTexte(ev.target.value); surChange(ev.target.value); }} />
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">{unite}</span>
      </span>
    </label>
  );
}
