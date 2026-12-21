"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.2, T2.3, T2.7, T2.9, T2.11, T2.12) — feuille du bas d'une porte.
 * Trois hauteurs (bas, moyen, haut), on la glisse par la poignée, glisser vers le bas la ferme. Sur iPad : panneau
 * latéral (`lateral`). Les 3 gros boutons (≥ 56 px) restent collés en bas, à portée du pouce ; un statut = UN toucher.
 * Contenu : adresse, logements du plex, alertes de garde, collègue récent, historique, rôle, permis proches, lead lié,
 * « Près d'ici » (photos de chantiers, sans nom ni adresse), note courte, photo, « Voir au rôle ».
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { FichePorte } from "@/lib/pap/portes";
import { couleurTexteSur } from "@/lib/pap/carte/couleurs";
import { datesRevenir, statutsVendeur, type StatutVue } from "./apparence";
import { dateCourte, formatArgent } from "./textes";

export type Hauteur = "bas" | "moyen" | "haut";
const PART: Record<Hauteur, number> = { bas: 0.36, moyen: 0.62, haut: 0.92 };

export interface PorteOuverte {
  id: string;
  lat: number;
  lng: number;
  adresse: string;
  /** Porte ajoutée à la main, pas encore envoyée. */
  nouvelle?: boolean;
}

export interface ChoixStatut {
  statut: StatutVue;
  /** Ids des épingles visées (la porte, un logement, ou tout l'immeuble). */
  cibles: string[];
  note: string;
  revenirLe?: string | null;
}

interface Props {
  porte: PorteOuverte;
  fiche: FichePorte | null;
  chargement: boolean;
  horsLigne: boolean;
  statuts: StatutVue[];
  lateral: boolean;
  onStatut: (c: ChoixStatut) => void;
  onFermer: () => void;
  onVoirRole: (id: string, adresse: string) => void;
  onPhoto: (leadId: string, f: File) => void;
  urlPhoto: (id: string) => string;
}

const BLOQUANTS = ["VILLE_INCONNUE", "VILLE_A_VERIFIER", "PERMIS_MANQUANT", "PERMIS_EXPIRE"];

function m2EnPi2(m2: number) {
  return Math.round(m2 * 10.7639).toLocaleString("fr-CA");
}

function Ligne({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-xs font-semibold uppercase tracking-wide pap-doux">{titre}</h3>
      {children}
    </section>
  );
}

export function FeuillePorte({ porte, fiche, chargement, horsLigne, statuts, lateral, onStatut, onFermer, onVoirRole, onPhoto, urlPhoto }: Props) {
  const [hauteur, setHauteur] = useState<Hauteur>("moyen");
  const [glisse, setGlisse] = useState<number | null>(null);
  const depart = useRef<{ y: number; h: number } | null>(null);
  const [note, setNote] = useState("");
  const [cible, setCible] = useState<string>("porte");
  const [revenir, setRevenir] = useState<StatutVue | null>(null);
  const [dateLibre, setDateLibre] = useState("");
  const [photoGrande, setPhotoGrande] = useState<string | null>(null);

  useEffect(() => { setNote(""); setCible("porte"); setRevenir(null); setHauteur("moyen"); }, [porte.id]);

  const { gros, autres } = statutsVendeur(statuts);
  const logements = fiche?.batiment.logements ?? [];
  const plex = logements.length > 1;
  const garde = fiche?.garde;
  const bloque = !!garde && !garde.ok && BLOQUANTS.includes(garde.code);

  const cibles = (): string[] => {
    if (!plex || cible === "porte") return [porte.id];
    if (cible === "tout") return logements.map((l) => l.id);
    return [cible];
  };

  const choisir = (s: StatutVue) => {
    if (s.type === "RAPPEL") { setRevenir(s); setHauteur((h) => (h === "bas" ? "moyen" : h)); return; }
    onStatut({ statut: s, cibles: cibles(), note });
  };

  // ── Glisser la feuille ──
  const hauteurPx = () => (typeof window === "undefined" ? 500 : window.innerHeight * PART[hauteur]);
  const debut = (e: React.PointerEvent) => {
    if (lateral) return;
    depart.current = { y: e.clientY, h: hauteurPx() };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const bouge = (e: React.PointerEvent) => {
    if (!depart.current) return;
    setGlisse(Math.max(80, Math.min(window.innerHeight * 0.95, depart.current.h - (e.clientY - depart.current.y))));
  };
  const fin = () => {
    if (!depart.current) return;
    const h = glisse ?? depart.current.h;
    depart.current = null;
    setGlisse(null);
    const H = window.innerHeight;
    if (h < H * PART.bas - 60) return onFermer();
    const proche = (Object.keys(PART) as Hauteur[]).reduce((a, b) => (Math.abs(H * PART[b] - h) < Math.abs(H * PART[a] - h) ? b : a));
    setHauteur(proche);
  };

  const p = fiche?.porte;
  const adresse = p?.adresse || porte.adresse || "Adresse inconnue";
  const ville = p?.ville ?? null;
  const role = fiche?.role ?? null;
  const histo = fiche?.historique ?? [];

  const style: React.CSSProperties = lateral
    ? { position: "absolute", top: 0, right: 0, bottom: 0, width: "min(440px, 46vw)" }
    : { position: "absolute", left: 0, right: 0, bottom: 0, height: glisse ?? `${PART[hauteur] * 100}dvh`, transition: glisse === null ? "height 180ms ease-out" : "none" };

  return (
    <div role="dialog" aria-label={`Porte ${adresse}`} data-testid="feuille-porte" className="pap-panneau z-30 flex flex-col overflow-hidden shadow-2xl" style={{ ...style, borderTopLeftRadius: lateral ? 0 : 18, borderTopRightRadius: lateral ? 0 : 18 }}>
      {!lateral && (
        <div className="flex h-7 shrink-0 cursor-grab touch-none items-center justify-center" onPointerDown={debut} onPointerMove={bouge} onPointerUp={fin} onPointerCancel={fin} aria-label="Glisser pour agrandir ou fermer">
          <span className="h-1.5 w-12 rounded-full pap-poignee" />
        </div>
      )}
      <header className="flex shrink-0 items-start gap-2 px-4 pb-2 touch-none" onPointerDown={debut} onPointerMove={bouge} onPointerUp={fin} onPointerCancel={fin}>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold leading-tight">{adresse}</h2>
          <p className="truncate text-sm pap-doux">
            {[ville, p?.statutCode ? statuts.find((s) => s.code === p.statutCode)?.libelle : porte.nouvelle ? "Porte ajoutée" : "Jamais cognée", p?.tentatives ? `${p.tentatives} tentative${p.tentatives > 1 ? "s" : ""}` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button type="button" onClick={onFermer} className="pap-bouton-rond h-11 w-11 shrink-0 text-xl" aria-label="Fermer">×</button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-4">
        {chargement && <p className="text-sm pap-doux">Chargement de la fiche…</p>}
        {horsLigne && !fiche && <p className="rounded-lg px-3 py-2 text-sm pap-avis">Hors ligne : fiche réduite. Le statut part dès le retour du réseau.</p>}

        {garde && !garde.ok && (
          <p className={`rounded-lg px-3 py-2 text-sm font-medium ${bloque ? "pap-alerte" : "pap-avis"}`} data-testid="garde">
            {bloque ? "On ne cogne pas ici : " : "Attention : "}{garde.raison}
          </p>
        )}
        {fiche?.alertes.map((a, i) => (
          <p key={i} className="rounded-lg px-3 py-2 text-sm pap-avis">
            {a.type === "FIN_PLAGE" ? `Fin de la plage permise à ${a.ville} dans ${a.minutesRestantes} min.` : `Votre permis de ${a.ville} finit dans ${a.joursRestants} jour${a.joursRestants > 1 ? "s" : ""}.`}
          </p>
        ))}
        {fiche?.collegueRecent && (
          <p className="rounded-lg px-3 py-2 text-sm pap-avis" data-testid="collegue">
            {fiche.collegueRecent.vendeur} a cogné ici le {dateCourte(fiche.collegueRecent.faitLe)}.
          </p>
        )}
        {(p?.bloqueeSansFin || p?.bloquee) && (
          <p className="rounded-lg px-3 py-2 text-sm pap-alerte">{p.bloqueeSansFin ? "Ne pas cogner : demande du résident." : `Porte en pause${p.bloqueeJusqua ? ` jusqu'au ${dateCourte(p.bloqueeJusqua)}` : ""}.`}</p>
        )}

        {plex && (
          <Ligne titre={`Logements (${logements.length})`}>
            <div className="flex flex-wrap gap-2">
              {[{ id: "porte", libelle: "Cette porte" }, { id: "tout", libelle: "Tout l'immeuble" }, ...logements.filter((l) => l.id !== porte.id).map((l) => ({ id: l.id, libelle: l.unite ? `Log. ${l.unite}` : "Logement", statut: l.statutCode }))].map((o) => (
                <button key={o.id} type="button" onClick={() => setCible(o.id)} className={`pap-puce min-h-11 px-3 text-sm ${cible === o.id ? "pap-puce-active" : ""}`}>
                  {o.libelle}
                  {"statut" in o && o.statut ? <span className="ml-1 pap-doux">· {statuts.find((s) => s.code === o.statut)?.libelle ?? o.statut}</span> : null}
                </button>
              ))}
            </div>
          </Ligne>
        )}

        {revenir && (
          <Ligne titre="Revenir quand ?">
            <div className="grid grid-cols-2 gap-2">
              {datesRevenir(new Date()).map((d) => (
                <button key={d.iso} type="button" className="pap-puce min-h-12 text-sm font-medium" onClick={() => { onStatut({ statut: revenir, cibles: cibles(), note, revenirLe: d.iso }); setRevenir(null); }}>
                  {d.libelle}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input type="datetime-local" value={dateLibre} onChange={(e) => setDateLibre(e.target.value)} className="pap-champ min-h-12 flex-1" aria-label="Autre date" />
              <button type="button" disabled={!dateLibre} className="pap-bouton-principal min-h-12 px-4" onClick={() => { onStatut({ statut: revenir, cibles: cibles(), note, revenirLe: new Date(dateLibre).toISOString() }); setRevenir(null); }}>OK</button>
            </div>
          </Ligne>
        )}

        <Ligne titre="Autres statuts">
          <div className="grid grid-cols-2 gap-2">
            {autres.map((s) => (
              <button key={s.code} type="button" disabled={bloque} onClick={() => choisir(s)} className="pap-puce flex min-h-12 items-center gap-2 px-3 text-left text-sm font-medium" data-statut={s.code}>
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/30" style={{ background: s.couleur }} />
                {s.libelle}
              </button>
            ))}
          </div>
        </Ligne>

        <Ligne titre="Note courte">
          <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 140))} rows={2} maxLength={140} placeholder="Ex. : chien, revenir après 17 h, cour arrière à refaire" className="pap-champ w-full resize-none" />
          <p className="text-xs pap-doux">{note.length}/140 · Rien sur les occupants (nom, âge, santé…) : Loi 25.</p>
        </Ligne>

        {fiche?.lead && (
          <Ligne titre="Lead lié">
            <div className="rounded-lg border px-3 py-2 text-sm pap-bord">
              <p className="font-medium">{fiche.lead.titre}</p>
              <p className="pap-doux">{fiche.lead.etape}{fiche.lead.rdvAt ? ` · RDV ${dateCourte(fiche.lead.rdvAt)}` : ""}</p>
              <label className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium underline">
                Ajouter une photo du terrain
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(fiche.lead!.id, f); e.target.value = ""; }} />
              </label>
            </div>
          </Ligne>
        )}
        {!fiche?.lead && <p className="text-xs pap-doux">Photo : elle se joint à la fiche lead (Intéressé ou RDV pris).</p>}

        {histo.length > 0 && (
          <Ligne titre="Historique">
            <p className="text-sm">
              {histo.length} fois, la dernière par {histo[0].vendeur} le {dateCourte(histo[0].faitLe)} : {histo[0].statut.libelle}
              {histo[0].aDistance ? " (à distance)" : ""}
            </p>
            <ul className="space-y-0.5 text-xs pap-doux">
              {histo.slice(1, 6).map((h, i) => <li key={i}>{dateCourte(h.faitLe)} · {h.vendeur} · {h.statut.libelle}{h.note ? ` · « ${h.note} »` : ""}</li>)}
            </ul>
          </Ligne>
        )}

        {role && (
          <Ligne titre="Au rôle d'évaluation">
            <p className="text-sm" data-testid="role">
              {[
                role.anneeConstruction ? `Construite en ${role.anneeConstruction}` : null,
                role.dateInscription ? `achetée en ${role.dateInscription.slice(0, 4)}` : null,
                role.aireTerrainM2 ? `terrain ${Math.round(role.aireTerrainM2).toLocaleString("fr-CA")} m² (${m2EnPi2(role.aireTerrainM2)} pi²)` : null,
                role.nbLogements && role.nbLogements > 1 ? `${role.nbLogements} logements` : null,
              ].filter(Boolean).join(" · ") || "Rien d'utile au rôle."}
            </p>
            {(role.valeurTerrain || role.valeurBatiment || role.valeur) && (
              <p className="text-sm pap-doux">
                {[role.valeurTerrain ? `Terrain ${formatArgent(role.valeurTerrain)}` : null, role.valeurBatiment ? `bâtiment ${formatArgent(role.valeurBatiment)}` : null, !role.valeurTerrain && role.valeur ? `Valeur ${formatArgent(role.valeur)}` : null].filter(Boolean).join(" · ")}
              </p>
            )}
          </Ligne>
        )}

        {(fiche?.permisProches.length ?? 0) > 0 && (
          <Ligne titre="Permis de la Ville tout près">
            <ul className="space-y-0.5 text-sm">
              {fiche!.permisProches.slice(0, 5).map((x, i) => <li key={i}>{x.date.slice(0, 7)} · {x.raison ?? x.domaine ?? "Permis"}</li>)}
            </ul>
          </Ligne>
        )}

        {(fiche?.presDIci.length ?? 0) > 0 && (
          <Ligne titre="Près d'ici : nos chantiers">
            <div className="space-y-2" data-testid="pres-d-ici">
              {fiche!.presDIci.map((c) => (
                <div key={c.projetId}>
                  <p className="text-sm font-medium">Un chantier de terrassement {c.distance}</p>
                  <div className="mt-1 flex gap-2 overflow-x-auto">
                    {c.photos.map((id) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={id} src={urlPhoto(id)} alt="Chantier près d'ici" loading="lazy" className="h-24 w-32 shrink-0 rounded-lg object-cover" onClick={() => setPhotoGrande(id)} />
                    ))}
                    {!c.photos.length && <span className="text-xs pap-doux">Pas encore de photo.</span>}
                  </div>
                </div>
              ))}
            </div>
          </Ligne>
        )}

        {fiche?.voirAuRole.disponible && (
          <button type="button" className="pap-puce min-h-12 w-full text-sm font-medium" onClick={() => onVoirRole(porte.id, [adresse, ville].filter(Boolean).join(", "))}>
            Voir au rôle (site de la ville)
          </button>
        )}
      </div>

      <footer className="grid shrink-0 grid-cols-3 gap-2 border-t px-3 pt-2 pap-bord" style={{ paddingBottom: "max(10px, env(safe-area-inset-bottom))" }}>
        {gros.map((s) => (
          <button key={s.code} type="button" disabled={bloque} onClick={() => choisir(s)} data-statut={s.code} className="pap-gros-bouton flex min-h-[60px] flex-col items-center justify-center rounded-2xl px-1 text-base font-semibold leading-tight" style={{ background: s.couleur, color: couleurTexteSur(s.couleur) }}>
            {s.libelle}
          </button>
        ))}
      </footer>

      {photoGrande && (
        <button type="button" className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setPhotoGrande(null)} aria-label="Fermer la photo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={urlPhoto(photoGrande)} alt="Chantier près d'ici" className="max-h-full max-w-full rounded-lg" />
        </button>
      )}
    </div>
  );
}
