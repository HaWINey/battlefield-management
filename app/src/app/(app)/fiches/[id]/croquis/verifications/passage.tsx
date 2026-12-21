"use client";

/**
 * Petit outil « Est-ce que ça rentre ? » (plan mesures-reekon § 7, lot F) : on choisit l'objet (frigo, bain,
 * vanité, feuille de gypse, comptoir d'une pièce…), on bâtit le trajet (portes de la pièce ou du dossier, couloirs,
 * virages, emplacement final) et on lit la réponse : oui, de justesse ou non, avec la marge et le point de blocage.
 * Calcul local (module pur) ; les portes des autres pièces du dossier viennent de `portesDuDossier`.
 */

import { useMemo, useState } from "react";
import { CheckCircle2, DoorOpen, Loader2, Plus, Trash2, XCircle, AlertTriangle, CornerDownRight, MoveHorizontal, Box } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { FicheSaisie } from "@/lib/fiches/types";
import { mmEnSaisie, saisieEnMm } from "@/lib/fiches/unites";
import {
  DEGAGEMENTS_USUELS, LIBELLE_VERDICT, objetComptoir, OBJETS_COURANTS, portesDeLaFiche, verifierTrajet,
  type EtapeTrajet, type ObjetAPasser, type Verdict,
} from "@/lib/fiches/verifications/passage";
import { enPo, po } from "@/lib/fiches/verifications/commun";
import { portesDuDossier, type CouloirDuDossier, type PorteDuDossier } from "@/app/(app)/fiches/verifications-actions";

const TON: Record<Verdict, { carte: string; texte: string; Icone: typeof XCircle }> = {
  non: { carte: "border-destructive-bord bg-destructive-doux", texte: "text-destructive", Icone: XCircle },
  justesse: { carte: "border-warning-bord bg-warning-doux", texte: "text-warning", Icone: AlertTriangle },
  oui: { carte: "border-success-bord bg-success-doux", texte: "text-success", Icone: CheckCircle2 },
};

/** Étape telle qu'éditée à l'écran (valeurs en texte, en pouces). */
type EtapeEcran =
  | { id: number; genre: "porte"; nom: string; largeur: string; hauteur: string; retiree: boolean }
  | { id: number; genre: "couloir"; largeur: string }
  | { id: number; genre: "virage"; avant: string; apres: string }
  | { id: number; genre: "emplacement"; largeur: string; profondeur: string; hauteur: string; degagements: keyof typeof DEGAGEMENTS_USUELS };

/** Étape sans son id (distributif : garde les champs propres à chaque genre). */
type SansId<T> = T extends unknown ? Omit<T, "id"> : never;

const enTexte = (mm: number | null | undefined) => (mm == null ? "" : mmEnSaisie(mm, "po"));
const lire = (t: string) => saisieEnMm(t, "po");

export interface OutilPassageProps {
  fiche: FicheSaisie;
  /** Id de la fiche : permet de charger les portes des autres pièces du dossier. */
  ficheId?: string;
}

export function OutilPassage({ fiche, ficheId }: OutilPassageProps) {
  const [cle, setCle] = useState<string>(OBJETS_COURANTS[0].cle);
  const [dims, setDims] = useState(() => dimsDe(OBJETS_COURANTS[0]));
  const [comptoir, setComptoir] = useState("120");
  const [etapes, setEtapes] = useState<EtapeEcran[]>([]);
  const [prochainId, setProchainId] = useState(1);
  const [dossier, setDossier] = useState<{ portes: PorteDuDossier[]; couloirs: CouloirDuDossier[] } | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const portesPiece = useMemo(() => portesDeLaFiche(fiche), [fiche]);
  const plafondMm = fiche.hauteurPlafond.mm;

  const objet: ObjetAPasser | null = useMemo(() => {
    if (cle === "comptoir") { const L = lire(comptoir); return L ? objetComptoir(L) : null; }
    const base = OBJETS_COURANTS.find((o) => o.cle === cle);
    const l = lire(dims.largeur), p = lire(dims.profondeur), h = lire(dims.hauteur);
    return base && l && p && h ? { ...base, largeurMm: l, profondeurMm: p, hauteurMm: h } : null;
  }, [cle, dims, comptoir]);

  const trajet = useMemo(() => {
    const lues: EtapeTrajet[] = [];
    for (const e of etapes) {
      const t = versEtape(e, plafondMm);
      if (!t) return null;
      lues.push(t);
    }
    return objet && lues.length ? verifierTrajet(objet, lues) : null;
  }, [objet, etapes, plafondMm]);

  const ajouter = (e: SansId<EtapeEcran>) => { setEtapes((l) => [...l, { ...e, id: prochainId } as EtapeEcran]); setProchainId((n) => n + 1); };
  const modifier = (id: number, p: Partial<EtapeEcran>) => setEtapes((l) => l.map((e) => (e.id === id ? ({ ...e, ...p } as EtapeEcran) : e)));
  const retirer = (id: number) => setEtapes((l) => l.filter((e) => e.id !== id));

  async function chargerDossier() {
    if (!ficheId) return;
    setChargement(true); setErreur(null);
    const r = await portesDuDossier(ficheId);
    setChargement(false);
    if (!r.ok) { setErreur(r.error ?? "Lecture impossible."); return; }
    setDossier({ portes: r.portes ?? [], couloirs: r.couloirs ?? [] });
  }

  return (
    <section className="space-y-4" data-outil-passage aria-label="Est-ce que ça rentre ?">
      {/* 1. L'objet */}
      <div className="space-y-2">
        <h3 className="text-base font-semibold">1. L&apos;objet</h3>
        <div className="grid grid-cols-2 gap-2" data-choix-objet>
          {[...OBJETS_COURANTS.map((o) => ({ cle: o.cle, libelle: o.libelle })), { cle: "comptoir", libelle: "Comptoir d'une pièce" }].map((o) => (
            <button key={o.cle} type="button" data-objet={o.cle} aria-pressed={cle === o.cle}
              onClick={() => { setCle(o.cle); const b = OBJETS_COURANTS.find((x) => x.cle === o.cle); if (b) setDims(dimsDe(b)); }}
              className={cn("min-h-14 rounded-lg border px-3 py-2 text-left text-base", cle === o.cle ? "border-primary bg-primary/10 font-semibold" : "bg-card")}>
              {o.libelle}
            </button>
          ))}
        </div>
        {cle === "comptoir" ? (
          <Champ etiquette="Longueur du comptoir (po)" valeur={comptoir} surChange={setComptoir} donnee="comptoir" />
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <Champ etiquette="Largeur (po)" valeur={dims.largeur} surChange={(v) => setDims((d) => ({ ...d, largeur: v }))} donnee="largeur" />
            <Champ etiquette="Profondeur (po)" valeur={dims.profondeur} surChange={(v) => setDims((d) => ({ ...d, profondeur: v }))} donnee="profondeur" />
            <Champ etiquette="Hauteur (po)" valeur={dims.hauteur} surChange={(v) => setDims((d) => ({ ...d, hauteur: v }))} donnee="hauteur" />
          </div>
        )}
        {objet?.note && <p className="text-sm text-muted-foreground">{objet.note}</p>}
        <p className="text-sm text-muted-foreground">Tailles types : remplacez-les par celles du modèle choisi.</p>
      </div>

      {/* 2. Le trajet */}
      <div className="space-y-2">
        <h3 className="text-base font-semibold">2. Le trajet, dans l&apos;ordre</h3>
        {etapes.length === 0 && <p className="text-sm text-muted-foreground">Ajoutez les portes, couloirs et virages, de l&apos;entrée jusqu&apos;à la pièce.</p>}
        <ol className="space-y-2" data-etapes={etapes.length}>
          {etapes.map((e, i) => {
            const r = trajet?.etapes[i];
            return (
              <li key={e.id} className={cn("space-y-2 rounded-lg border p-3", r && TON[r.verdict].carte)} data-etape={e.genre}>
                <div className="flex items-center gap-2">
                  <span className="flex-1 text-base font-semibold">{i + 1}. {e.genre === "porte" ? e.nom || "Porte" : e.genre === "couloir" ? "Couloir" : e.genre === "virage" ? "Virage à 90°" : "Emplacement final"}</span>
                  <Button type="button" variant="ghost" className="h-14 w-14" aria-label="Retirer l'étape" onClick={() => retirer(e.id)}><Trash2 className="h-5 w-5" /></Button>
                </div>
                {e.genre === "porte" && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <Champ etiquette="Largeur (po)" valeur={e.largeur} surChange={(v) => modifier(e.id, { largeur: v })} donnee="porte-largeur" />
                      <Champ etiquette="Hauteur (po)" valeur={e.hauteur} surChange={(v) => modifier(e.id, { hauteur: v })} donnee="porte-hauteur" />
                    </div>
                    <button type="button" aria-pressed={e.retiree} data-porte-retiree={e.retiree ? "oui" : "non"} onClick={() => modifier(e.id, { retiree: !e.retiree })}
                      className={cn("min-h-14 w-full rounded-lg border px-3 text-left text-base", e.retiree ? "border-primary bg-primary/10 font-semibold" : "bg-card")}>
                      {e.retiree ? "Porte retirée de ses pentures" : "Porte laissée en place (touchez pour la retirer)"}
                    </button>
                  </>
                )}
                {e.genre === "couloir" && <Champ etiquette="Largeur du couloir (po)" valeur={e.largeur} surChange={(v) => modifier(e.id, { largeur: v })} donnee="couloir" />}
                {e.genre === "virage" && (
                  <div className="grid grid-cols-2 gap-2">
                    <Champ etiquette="Couloir avant (po)" valeur={e.avant} surChange={(v) => modifier(e.id, { avant: v })} donnee="virage-avant" />
                    <Champ etiquette="Couloir après (po)" valeur={e.apres} surChange={(v) => modifier(e.id, { apres: v })} donnee="virage-apres" />
                  </div>
                )}
                {e.genre === "emplacement" && (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <Champ etiquette="Largeur (po)" valeur={e.largeur} surChange={(v) => modifier(e.id, { largeur: v })} donnee="place-largeur" />
                      <Champ etiquette="Profondeur (po)" valeur={e.profondeur} surChange={(v) => modifier(e.id, { profondeur: v })} donnee="place-profondeur" />
                      <Champ etiquette="Hauteur (po)" valeur={e.hauteur} surChange={(v) => modifier(e.id, { hauteur: v })} donnee="place-hauteur" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(["aucun", "frigo", "bain", "vanite"] as const).map((d) => (
                        <button key={d} type="button" aria-pressed={e.degagements === d} onClick={() => modifier(e.id, { degagements: d })}
                          className={cn("min-h-14 rounded-lg border px-3 text-base", e.degagements === d ? "border-primary bg-primary/10 font-semibold" : "bg-card")}>
                          {d === "aucun" ? "Sans dégagement" : d === "frigo" ? "Dégagements frigo" : d === "bain" ? "Jeu de bain" : "Jeu de vanité"}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {r ? <p className={cn("text-base font-medium", TON[r.verdict].texte)}>{r.phrase}</p> : objet && <p className="text-sm text-warning">Mesure à entrer.</p>}
              </li>
            );
          })}
        </ol>

        {portesPiece.length > 0 && (
          <div className="flex flex-wrap gap-2" data-portes-piece>
            {portesPiece.map((p) => (
              <Button key={p.ref} type="button" variant="outline" className="h-14 text-base" onClick={() => ajouter({ genre: "porte", nom: p.nom ?? "Porte", largeur: enTexte(p.largeurMm), hauteur: enTexte(p.hauteurMm), retiree: false })}>
                <DoorOpen className="h-5 w-5" /> {p.nom} · {enPo(p.largeurMm)}
              </Button>
            ))}
          </div>
        )}
        {dossier && (dossier.portes.length > 0 || dossier.couloirs.length > 0) && (
          <div className="flex flex-wrap gap-2" data-portes-dossier>
            {dossier.portes.filter((p) => !portesPiece.some((x) => x.ref === p.ref)).map((p) => (
              <Button key={p.ref} type="button" variant="outline" className="h-14 text-base" onClick={() => ajouter({ genre: "porte", nom: `${p.nom} (${p.piece})`, largeur: enTexte(p.largeurMm), hauteur: enTexte(p.hauteurMm), retiree: false })}>
                <DoorOpen className="h-5 w-5" /> {p.piece} : {p.nom} · {enPo(p.largeurMm)}
              </Button>
            ))}
            {dossier.couloirs.map((c) => (
              <Button key={c.ficheId} type="button" variant="outline" className="h-14 text-base" onClick={() => ajouter({ genre: "couloir", largeur: enTexte(c.largeurMm) })}>
                <MoveHorizontal className="h-5 w-5" /> {c.piece} · {enPo(c.largeurMm)}
              </Button>
            ))}
          </div>
        )}
        {ficheId && !dossier && (
          <Button type="button" variant="outline" className="h-14 w-full text-base" data-charger-dossier disabled={chargement} onClick={chargerDossier}>
            {chargement ? <Loader2 className="h-5 w-5 animate-spin" /> : <DoorOpen className="h-5 w-5" />} Portes des autres pièces du dossier
          </Button>
        )}
        {erreur && <p className="text-sm text-destructive">{erreur}</p>}
        <div className="grid grid-cols-2 gap-2" data-ajouter-etape>
          <Button type="button" variant="outline" className="h-14 text-base" onClick={() => ajouter({ genre: "porte", nom: "", largeur: "32", hauteur: "80", retiree: false })}><Plus className="h-5 w-5" /> Porte</Button>
          <Button type="button" variant="outline" className="h-14 text-base" onClick={() => ajouter({ genre: "couloir", largeur: "36" })}><MoveHorizontal className="h-5 w-5" /> Couloir</Button>
          <Button type="button" variant="outline" className="h-14 text-base" onClick={() => ajouter({ genre: "virage", avant: "36", apres: "36" })}><CornerDownRight className="h-5 w-5" /> Virage</Button>
          <Button type="button" variant="outline" className="h-14 text-base" onClick={() => ajouter({ genre: "emplacement", largeur: "", profondeur: "", hauteur: "", degagements: cle.startsWith("frigo") ? "frigo" : cle.startsWith("bain") ? "bain" : cle.startsWith("vanite") ? "vanite" : "aucun" })}><Box className="h-5 w-5" /> Emplacement</Button>
        </div>
        {plafondMm === null && etapes.some((e) => e.genre === "virage") && (
          <p className="text-sm text-warning">Hauteur du plafond non mesurée : les virages sont calculés à plat seulement.</p>
        )}
      </div>

      {/* 3. La réponse */}
      {trajet && (() => {
        const t = TON[trajet.verdict];
        return (
          <div className={cn("space-y-1 rounded-lg border p-4", t.carte)} data-verdict-passage={trajet.verdict}>
            <p className={cn("flex items-center gap-2 text-2xl font-bold", t.texte)}><t.Icone className="h-7 w-7" />{LIBELLE_VERDICT[trajet.verdict]}</p>
            <p className="text-base">Marge la plus serrée : {trajet.margeMm < 0 ? `il manque ${enPo(trajet.margeMm)}` : enPo(trajet.margeMm)}.</p>
            {trajet.blocage && <p className="text-base font-medium">Étape {trajet.blocage.rang + 1} : {trajet.blocage.phrase}</p>}
          </div>
        );
      })()}
    </section>
  );
}

function dimsDe(o: ObjetAPasser) {
  return { largeur: enTexte(o.largeurMm), profondeur: enTexte(o.profondeurMm), hauteur: enTexte(o.hauteurMm) };
}

function versEtape(e: EtapeEcran, plafondMm: number | null): EtapeTrajet | null {
  if (e.genre === "porte") {
    const l = lire(e.largeur), h = lire(e.hauteur) ?? po(80);
    return l ? { genre: "porte", porte: { largeurMm: l, hauteurMm: h, nom: e.nom || undefined }, porteRetiree: e.retiree } : null;
  }
  if (e.genre === "couloir") { const l = lire(e.largeur); return l ? { genre: "couloir", largeurMm: l, plafondMm } : null; }
  if (e.genre === "virage") {
    const a = lire(e.avant), b = lire(e.apres);
    return a && b ? { genre: "virage", virage: { largeurAvantMm: a, largeurApresMm: b, plafondMm } } : null;
  }
  const l = lire(e.largeur);
  return l ? { genre: "emplacement", emplacement: { largeurMm: l, profondeurMm: lire(e.profondeur), hauteurMm: lire(e.hauteur) }, degagements: DEGAGEMENTS_USUELS[e.degagements] } : null;
}

function Champ({ etiquette, valeur, surChange, donnee }: { etiquette: string; valeur: string; surChange: (v: string) => void; donnee: string }) {
  const invalide = valeur.trim() !== "" && lire(valeur) === null;
  return (
    <label className="block space-y-1">
      <span className="block text-sm text-muted-foreground">{etiquette}</span>
      <Input inputMode="decimal" className={cn("h-14 text-lg tabular-nums", invalide && "border-destructive")} value={valeur} data-champ-passage={donnee}
        onChange={(ev) => surChange(ev.target.value)} />
    </label>
  );
}
