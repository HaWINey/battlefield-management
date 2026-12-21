"use client";

/**
 * Rapport d'accident de véhicule au téléphone (étape c, 2026-12-11) : étapes courtes, gros boutons.
 * Brouillon enregistré tout seul : au serveur à chaque changement d'étape (et en quittant la page), et en copie dans le
 * téléphone à chaque saisie (lib/flotte/accident-local.ts). Réseau tombé : tout reste dans le téléphone (photos
 * comprises) et repart au retour du signal ; une soumission faite hors ligne part elle aussi dès que le réseau revient.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, ChevronLeft, ChevronRight, CloudOff, ImagePlus, Loader2, LocateFixed, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CadreSignature, usePadSignature } from "@/components/signature/pad-signature";
import { televerserFichier } from "@/lib/upload-client";
import {
  CATEGORIES_PHOTOS, LIBELLE_CATEGORIE_PHOTO, manquantsPourSoumettre,
  type CategoriePhoto, type DonneesAccident, type Temoin,
} from "@/lib/flotte/accident-regles";
import { CLE_NOUVEAU, effacerCopie, ecrireCopie, lireCopie, type CopieLocale, type PhotoEnAttente } from "@/lib/flotte/accident-local";
import { GarderHorsLigne } from "@/app/(app)/m/urgence/hors-ligne";
import { enregistrerAccident, soumettreAccident } from "./actions";

export interface CamionChoix { id: string; libelle: string }

const ETAPES = ["Quand et où", "Ton camion", "L'autre véhicule", "Police", "Blessés", "Témoins", "Ce qui s'est passé", "Photos", "Signature"] as const;

type Etat = "ok" | "envoi" | "attente" | "horsligne";
type Resultat = { ok: boolean; error?: string; id?: string; blesses?: boolean };

const enLigne = () => typeof navigator === "undefined" || navigator.onLine !== false;
const cle = (c: CopieLocale) => c.id ?? CLE_NOUVEAU;
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export function FormulaireAccident({ id: idInitial, donnees: donneesInitiales, camions, nomUtilisateur }: {
  id: string | null;
  donnees: DonneesAccident;
  camions: CamionChoix[];
  nomUtilisateur: string;
}) {
  const router = useRouter();
  const [copie, setCopie] = useState<CopieLocale>({ id: idInitial, donnees: donneesInitiales, etape: 0, aEnvoyer: false, photos: [], soumission: null, majLe: Date.now() });
  const ref = useRef(copie);
  const [etat, setEtat] = useState<Etat>("ok");
  const [erreur, setErreur] = useState<string | null>(null);
  const [fini, setFini] = useState<{ id: string; blesses: boolean } | null>(null);
  const [pret, setPret] = useState(false);
  const enCours = useRef(false);
  const relancer = useRef(false);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Rapport soumis : plus rien n'est écrit dans le téléphone (la copie est effacée). */
  const termine = useRef(false);

  /** Met à jour l'état, la référence et la copie locale (écriture différée pour la saisie). */
  const maj = useCallback((f: (c: CopieLocale) => Partial<CopieLocale>, tout = false) => {
    const c = { ...ref.current, ...f(ref.current), majLe: Date.now() };
    ref.current = c;
    setCopie(c);
    if (minuterie.current) clearTimeout(minuterie.current);
    if (termine.current) return;
    if (tout) void ecrireCopie(cle(c), c);
    else minuterie.current = setTimeout(() => void ecrireCopie(cle(ref.current), ref.current), 400);
  }, []);

  // Reprise de la copie du téléphone (plus récente que le serveur, ou pas encore envoyée).
  useEffect(() => {
    let annule = false;
    (async () => {
      const locale = await lireCopie(idInitial ?? CLE_NOUVEAU);
      if (annule) return;
      if (locale && (locale.aEnvoyer || locale.photos.length || locale.soumission || !idInitial)) {
        ref.current = { ...locale, id: locale.id ?? idInitial };
        setCopie(ref.current);
        if (locale.id && !idInitial) router.replace(`/m/sst/accident/${locale.id}`);
      }
      setPret(true);
    })();
    return () => {
      annule = true;
    };
  }, [idInitial, router]);

  /** Un passage de synchronisation : brouillon → photos → brouillon → soumission en attente. */
  const unPassage = useCallback(async () => {
    if (termine.current) return;
    if (!enLigne()) return setEtat("horsligne");
    setEtat("envoi");
    const enregistrer = async (): Promise<boolean> => {
      const c = ref.current;
      if (!c.aEnvoyer && c.id) return true;
      const envoyees = c.donnees;
      const r = (await enregistrerAccident(c.id, envoyees)) as Resultat;
      if (!r.ok || !r.id) {
        // Soumission déjà passée (réponse perdue quand le réseau a coupé) : le rapport est bien parti.
        if (c.id && c.soumission && /déjà soumis/.test(r.error ?? "")) {
          termine.current = true;
          await effacerCopie(cle(c));
          setFini({ id: c.id, blesses: c.donnees.blesses });
          return false;
        }
        setErreur(r.error ?? "Enregistrement impossible.");
        return false;
      }
      if (!c.id) {
        // Premier enregistrement : la copie passe de la clé « nouveau » à l'id du rapport.
        await effacerCopie(CLE_NOUVEAU);
        maj(() => ({ id: r.id! }), true);
        window.history.replaceState(null, "", `/m/sst/accident/${r.id}`);
      }
      if (ref.current.donnees === envoyees) maj(() => ({ aEnvoyer: false }), true);
      return true;
    };
    try {
      if (!(await enregistrer())) return setEtat("attente");
      for (const p of [...ref.current.photos]) {
        const r = await televerserFichier(new File([p.blob], p.nom, { type: p.type }), { categorie: "PHOTO" });
        if (!r.ok) {
          if (!enLigne()) return setEtat("horsligne");
          setErreur(`Photo non envoyée (${r.error}). Nouvel essai bientôt.`);
          return setEtat("attente");
        }
        maj((c) => ({
          photos: c.photos.filter((x) => x.uid !== p.uid),
          donnees: { ...c.donnees, photos: [...c.donnees.photos, { id: r.id, categorie: p.categorie }] },
          aEnvoyer: true,
        }), true);
      }
      if (!(await enregistrer())) return setEtat("attente");
      const s = ref.current.soumission;
      if (s && ref.current.id && !ref.current.photos.length) {
        const r = (await soumettreAccident(ref.current.id, ref.current.donnees, s)) as Resultat;
        if (!r.ok && /déjà soumis/.test(r.error ?? "")) {
          termine.current = true;
          await effacerCopie(cle(ref.current));
          setFini({ id: ref.current.id, blesses: ref.current.donnees.blesses });
          return setEtat("ok");
        }
        if (!r.ok) {
          maj(() => ({ soumission: null }), true);
          setErreur(r.error ?? "Soumission impossible.");
          return setEtat("attente");
        }
        termine.current = true;
        if (minuterie.current) clearTimeout(minuterie.current);
        maj(() => ({ soumission: null, aEnvoyer: false, photos: [] }));
        await effacerCopie(cle(ref.current));
        setFini({ id: r.id ?? ref.current.id, blesses: r.blesses ?? ref.current.donnees.blesses });
      }
      setErreur(null);
      setEtat(ref.current.aEnvoyer || ref.current.photos.length ? "attente" : "ok");
    } catch {
      // Réseau coupé pendant l'envoi : tout est gardé dans le téléphone.
      setEtat(enLigne() ? "attente" : "horsligne");
    }
  }, [maj]);

  const synchroniser = useCallback(async () => {
    if (enCours.current) {
      relancer.current = true;
      return;
    }
    enCours.current = true;
    try {
      do {
        relancer.current = false;
        await unPassage();
      } while (relancer.current);
    } finally {
      enCours.current = false;
    }
  }, [unPassage]);

  // Renvoi automatique : retour du signal, page cachée, et toutes les 30 s tant qu'il reste quelque chose à envoyer.
  useEffect(() => {
    if (!pret) return;
    const aEnvoyer = () => ref.current.aEnvoyer || ref.current.photos.length > 0 || !!ref.current.soumission;
    const auRetour = () => void synchroniser();
    const cache = () => {
      if (document.visibilityState === "hidden" && !termine.current) {
        void ecrireCopie(cle(ref.current), ref.current);
        if (aEnvoyer()) void synchroniser();
      }
    };
    window.addEventListener("online", auRetour);
    document.addEventListener("visibilitychange", cache);
    const t = setInterval(() => aEnvoyer() && void synchroniser(), 30_000);
    if (aEnvoyer()) void synchroniser();
    return () => {
      window.removeEventListener("online", auRetour);
      document.removeEventListener("visibilitychange", cache);
      clearInterval(t);
    };
  }, [pret, synchroniser]);

  const d = copie.donnees;
  const champ = <K extends keyof DonneesAccident>(k: K, v: DonneesAccident[K]) => maj((c) => ({ donnees: { ...c.donnees, [k]: v }, aEnvoyer: true }));
  const allerA = (n: number) => {
    maj(() => ({ etape: Math.max(0, Math.min(ETAPES.length - 1, n)) }), true);
    window.scrollTo({ top: 0 });
    void synchroniser();
  };

  if (fini) return <Termine id={fini.id} blesses={fini.blesses} />;

  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-28">
      <GarderHorsLigne />
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Rapport d&apos;accident</h1>
        <Pastille etat={etat} />
      </div>
      <Progression etape={copie.etape} allerA={allerA} />
      {erreur && <p className="rounded-md border border-destructive-bord bg-destructive-doux p-3 text-sm text-destructive">{erreur}</p>}
      {copie.soumission && (
        <p className="rounded-md border border-warning-bord bg-warning-doux p-3 text-sm text-warning">
          Rapport signé : il partira dès le retour du signal. En attendant, appelle un contact d&apos;urgence (page En cas d&apos;urgence).
        </p>
      )}

      <section className="space-y-4 rounded-lg border bg-card p-4">
        <h2 className="text-lg font-semibold">{ETAPES[copie.etape]}</h2>
        {copie.etape === 0 && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Champ libelle="Date"><Input type="date" value={d.date ?? ""} onChange={(e) => champ("date", e.target.value || null)} className="h-12" /></Champ>
              <Champ libelle="Heure"><Input type="time" value={d.heure ?? ""} onChange={(e) => champ("heure", e.target.value || null)} className="h-12" /></Champ>
            </div>
            <Champ libelle="Lieu (adresse, route, coin de rue)">
              <Textarea value={d.lieu ?? ""} onChange={(e) => champ("lieu", e.target.value || null)} rows={2} />
            </Champ>
            <Position onPosition={(t) => champ("lieu", d.lieu ? `${d.lieu} (${t})` : t)} />
          </>
        )}
        {copie.etape === 1 && (
          <>
            <Champ libelle="Camion">
              <select value={d.vehicleId ?? ""} onChange={(e) => champ("vehicleId", e.target.value || null)} className="h-12 w-full rounded-md border bg-background px-3 text-base">
                <option value="">Autre / non précisé</option>
                {camions.map((c) => <option key={c.id} value={c.id}>{c.libelle}</option>)}
              </select>
            </Champ>
            <Champ libelle="Conducteur"><Input value={d.conducteurNom ?? ""} placeholder={nomUtilisateur} onChange={(e) => champ("conducteurNom", e.target.value || null)} className="h-12" /></Champ>
            <Champ libelle="Passagers (noms)"><Input value={d.passagers ?? ""} onChange={(e) => champ("passagers", e.target.value || null)} className="h-12" /></Champ>
            <Champ libelle="Météo et chaussée (pluie, neige, glace, sec…)"><Input value={d.meteoChaussee ?? ""} onChange={(e) => champ("meteoChaussee", e.target.value || null)} className="h-12" /></Champ>
            <OuiNon libelle="Une remorque était attelée ?" valeur={d.remorqueAttelee} onChange={(v) => champ("remorqueAttelee", v)} />
          </>
        )}
        {copie.etape === 2 && (
          <>
            <p className="text-sm text-muted-foreground">Prends le permis, l&apos;immatriculation et l&apos;assurance de l&apos;autre conducteur en photo (étape Photos) : c&apos;est plus rapide.</p>
            <Champ libelle="Nom de l'autre conducteur"><Input value={d.autreConducteur ?? ""} onChange={(e) => champ("autreConducteur", e.target.value || null)} className="h-12" /></Champ>
            <Champ libelle="Son téléphone"><Input type="tel" inputMode="tel" value={d.autreTelephone ?? ""} onChange={(e) => champ("autreTelephone", e.target.value || null)} className="h-12" /></Champ>
            <Champ libelle="Numéro de permis"><Input value={d.autrePermis ?? ""} onChange={(e) => champ("autrePermis", e.target.value || null)} className="h-12" /></Champ>
            <Champ libelle="Propriétaire du véhicule (si différent)"><Input value={d.autreProprietaire ?? ""} onChange={(e) => champ("autreProprietaire", e.target.value || null)} className="h-12" /></Champ>
            <Champ libelle="Véhicule (marque, modèle, couleur)"><Input value={d.autreVehicule ?? ""} onChange={(e) => champ("autreVehicule", e.target.value || null)} className="h-12" /></Champ>
            <Champ libelle="Plaque"><Input value={d.autrePlaque ?? ""} onChange={(e) => champ("autrePlaque", e.target.value || null)} className="h-12" /></Champ>
            <div className="grid grid-cols-2 gap-3">
              <Champ libelle="Assureur"><Input value={d.autreAssureur ?? ""} onChange={(e) => champ("autreAssureur", e.target.value || null)} className="h-12" /></Champ>
              <Champ libelle="N° de police"><Input value={d.autrePolice ?? ""} onChange={(e) => champ("autrePolice", e.target.value || null)} className="h-12" /></Champ>
            </div>
          </>
        )}
        {copie.etape === 3 && (
          <>
            <OuiNon libelle="La police est venue sur place ?" valeur={d.policeSurPlace} onChange={(v) => champ("policeSurPlace", v)} />
            {d.policeSurPlace && (
              <>
                <Champ libelle="Numéro d'événement"><Input value={d.numeroEvenement ?? ""} onChange={(e) => champ("numeroEvenement", e.target.value || null)} className="h-12" /></Champ>
                <Champ libelle="Agent (nom, matricule, poste)"><Input value={d.agent ?? ""} onChange={(e) => champ("agent", e.target.value || null)} className="h-12" /></Champ>
              </>
            )}
          </>
        )}
        {copie.etape === 4 && (
          <>
            <OuiNon libelle="Quelqu'un est blessé ?" valeur={d.blesses} onChange={(v) => champ("blesses", v)} />
            {d.blesses && (
              <>
                <p className="rounded-md border border-destructive-bord bg-destructive-doux p-3 text-sm text-destructive">Blessure grave : appelle le 911 d&apos;abord.</p>
                <Champ libelle="Qui, et quelles blessures ?"><Textarea value={d.blessesDetail ?? ""} onChange={(e) => champ("blessesDetail", e.target.value || null)} rows={4} /></Champ>
              </>
            )}
          </>
        )}
        {copie.etape === 5 && <Temoins temoins={d.temoins} onChange={(t) => champ("temoins", t)} />}
        {copie.etape === 6 && (
          <>
            <Champ libelle="Comment c'est arrivé ?"><Textarea value={d.description ?? ""} onChange={(e) => champ("description", e.target.value || null)} rows={6} /></Champ>
            <Champ libelle="Dommages (notre camion, l'autre véhicule, autres biens)"><Textarea value={d.dommages ?? ""} onChange={(e) => champ("dommages", e.target.value || null)} rows={4} /></Champ>
            <OuiNon libelle="Le constat amiable est rempli ?" valeur={d.constatRempli} onChange={(v) => champ("constatRempli", v)} />
            <OuiNon libelle="Le camion a été remorqué ?" valeur={d.camionRemorque} onChange={(v) => champ("camionRemorque", v)} />
          </>
        )}
        {copie.etape === 7 && (
          <Photos
            envoyees={d.photos}
            enAttente={copie.photos}
            ajouter={(cat, fichiers) => {
              const nouvelles: PhotoEnAttente[] = fichiers.map((f) => ({ uid: uid(), categorie: cat, nom: f.name || `photo-${Date.now()}.jpg`, type: f.type || "image/jpeg", blob: f }));
              maj((c) => ({ photos: [...c.photos, ...nouvelles] }), true);
              void synchroniser();
            }}
            retirer={(idOuUid) => maj((c) => ({
              photos: c.photos.filter((p) => p.uid !== idOuUid),
              donnees: { ...c.donnees, photos: c.donnees.photos.filter((p) => p.id !== idOuUid) },
              aEnvoyer: true,
            }), true)}
          />
        )}
        {copie.etape === 8 && (
          <Signature
            donnees={d}
            nomParDefaut={d.conducteurNom || nomUtilisateur}
            dejaSigne={!!copie.soumission}
            onSoumettre={(nom, image) => {
              maj(() => ({ soumission: { nom, image } }), true);
              setErreur(null);
              void synchroniser();
            }}
            allerA={allerA}
          />
        )}
      </section>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-xl gap-2">
          <Button type="button" variant="outline" className="h-12 flex-1" disabled={copie.etape === 0} onClick={() => allerA(copie.etape - 1)}>
            <ChevronLeft /> Précédent
          </Button>
          {copie.etape < ETAPES.length - 1 && (
            <Button type="button" className="h-12 flex-1" onClick={() => allerA(copie.etape + 1)}>
              Suivant <ChevronRight />
            </Button>
          )}
        </div>
      </nav>
    </div>
  );
}

function Champ({ libelle, children }: { libelle: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-sm">{libelle}</Label>
      {children}
    </div>
  );
}

function OuiNon({ libelle, valeur, onChange }: { libelle: string; valeur: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{libelle}</p>
      <div className="grid grid-cols-2 gap-2">
        {[true, false].map((v) => (
          <button
            key={String(v)}
            type="button"
            onClick={() => onChange(v)}
            className={`h-12 rounded-md border text-base font-medium ${valeur === v ? "border-primary bg-primary text-primary-foreground" : "bg-background"}`}
          >
            {v ? "Oui" : "Non"}
          </button>
        ))}
      </div>
    </div>
  );
}

function Pastille({ etat }: { etat: Etat }) {
  if (etat === "horsligne") return <span className="inline-flex items-center gap-1 text-xs text-warning"><CloudOff className="h-3.5 w-3.5" /> Hors ligne, gardé dans le téléphone</span>;
  if (etat === "envoi") return <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Enregistrement</span>;
  if (etat === "attente") return <span className="text-xs text-warning">À envoyer</span>;
  return <span className="inline-flex items-center gap-1 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" /> Brouillon enregistré</span>;
}

function Progression({ etape, allerA }: { etape: number; allerA: (n: number) => void }) {
  return (
    <div className="flex gap-1" aria-label={`Étape ${etape + 1} sur ${ETAPES.length}`}>
      {ETAPES.map((t, i) => (
        <button key={t} type="button" title={t} onClick={() => allerA(i)} className={`h-2 flex-1 rounded-full ${i <= etape ? "bg-primary" : "bg-muted"}`} />
      ))}
    </div>
  );
}

function Position({ onPosition }: { onPosition: (t: string) => void }) {
  const [etat, setEtat] = useState<"" | "cherche" | "erreur">("");
  if (typeof navigator !== "undefined" && !("geolocation" in navigator)) return null;
  return (
    <Button
      type="button"
      variant="outline"
      className="h-12 w-full"
      disabled={etat === "cherche"}
      onClick={() => {
        setEtat("cherche");
        navigator.geolocation.getCurrentPosition(
          (p) => {
            setEtat("");
            onPosition(`GPS ${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`);
          },
          () => setEtat("erreur"),
          { enableHighAccuracy: true, timeout: 15_000 },
        );
      }}
    >
      <LocateFixed /> {etat === "cherche" ? "Recherche de la position…" : etat === "erreur" ? "Position introuvable, réessayer" : "Ajouter ma position GPS"}
    </Button>
  );
}

function Temoins({ temoins, onChange }: { temoins: Temoin[]; onChange: (t: Temoin[]) => void }) {
  const liste = temoins.length ? temoins : [];
  const changer = (i: number, k: keyof Temoin, v: string) => onChange(liste.map((t, j) => (j === i ? { ...t, [k]: v } : t)));
  return (
    <div className="space-y-3">
      {liste.length === 0 && <p className="text-sm text-muted-foreground">Aucun témoin noté.</p>}
      {liste.map((t, i) => (
        <div key={i} className="space-y-2 rounded-md border p-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Témoin {i + 1}</p>
            <button type="button" onClick={() => onChange(liste.filter((_, j) => j !== i))} className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Trash2 className="h-3.5 w-3.5" /> Retirer
            </button>
          </div>
          <Input placeholder="Nom" value={t.nom} onChange={(e) => changer(i, "nom", e.target.value)} className="h-12" />
          <Input placeholder="Téléphone" type="tel" inputMode="tel" value={t.telephone} onChange={(e) => changer(i, "telephone", e.target.value)} className="h-12" />
        </div>
      ))}
      <Button type="button" variant="outline" className="h-12 w-full" onClick={() => onChange([...liste, { nom: "", telephone: "" }])}>
        <Plus /> Ajouter un témoin
      </Button>
    </div>
  );
}

function Photos({ envoyees, enAttente, ajouter, retirer }: {
  envoyees: { id: string; categorie: CategoriePhoto }[];
  enAttente: PhotoEnAttente[];
  ajouter: (cat: CategoriePhoto, fichiers: File[]) => void;
  retirer: (idOuUid: string) => void;
}) {
  // Aperçus des photos pas encore envoyées (gardées dans le téléphone).
  const apercus = useMemo(() => new Map(enAttente.map((p) => [p.uid, URL.createObjectURL(p.blob)])), [enAttente]);
  useEffect(() => () => apercus.forEach((u) => URL.revokeObjectURL(u)), [apercus]);
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">Photographie tout : les véhicules, les plaques, les dommages, les lieux, le constat et un croquis. Sans réseau, les photos restent dans le téléphone et partent plus tard.</p>
      {CATEGORIES_PHOTOS.map((cat) => {
        const faites = envoyees.filter((p) => p.categorie === cat);
        const attente = enAttente.filter((p) => p.categorie === cat);
        return (
          <div key={cat} className="space-y-2">
            <p className="text-sm font-semibold">{LIBELLE_CATEGORIE_PHOTO[cat]} <span className="font-normal text-muted-foreground">({faites.length + attente.length})</span></p>
            {(faites.length > 0 || attente.length > 0) && (
              <div className="grid grid-cols-3 gap-2">
                {faites.map((p) => (
                  <Vignette key={p.id} src={`/api/files/${p.id}?w=240`} onRetirer={() => retirer(p.id)} />
                ))}
                {attente.map((p) => (
                  <Vignette key={p.uid} src={apercus.get(p.uid) ?? ""} attente onRetirer={() => retirer(p.uid)} />
                ))}
              </div>
            )}
            <BoutonsPhoto onFichiers={(f) => ajouter(cat, f)} />
          </div>
        );
      })}
    </div>
  );
}

function Vignette({ src, attente, onRetirer }: { src: string; attente?: boolean; onRetirer: () => void }) {
  return (
    <div className="relative aspect-square overflow-hidden rounded-md border bg-muted">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" className="h-full w-full object-cover" />}
      {attente && <span className="absolute bottom-1 left-1 rounded bg-background/90 px-1 text-xs">à envoyer</span>}
      <button type="button" onClick={onRetirer} aria-label="Retirer la photo" className="absolute right-1 top-1 rounded-full bg-background/90 p-1">
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function BoutonsPhoto({ onFichiers }: { onFichiers: (f: File[]) => void }) {
  const appareil = useRef<HTMLInputElement>(null);
  const galerie = useRef<HTMLInputElement>(null);
  const choisir = (l: FileList | null, input: HTMLInputElement | null) => {
    const f = Array.from(l ?? []).filter((x) => x.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp)$/i.test(x.name));
    if (f.length) onFichiers(f);
    if (input) input.value = "";
  };
  return (
    <div className="grid grid-cols-2 gap-2">
      <input ref={appareil} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => choisir(e.target.files, appareil.current)} />
      <Button type="button" variant="outline" className="h-12" onClick={() => appareil.current?.click()}><Camera /> Photo</Button>
      <input ref={galerie} type="file" accept="image/*,.heic,.heif" multiple className="hidden" onChange={(e) => choisir(e.target.files, galerie.current)} />
      <Button type="button" variant="outline" className="h-12" onClick={() => galerie.current?.click()}><ImagePlus /> Galerie</Button>
    </div>
  );
}

function Signature({ donnees, nomParDefaut, dejaSigne, onSoumettre, allerA }: {
  donnees: DonneesAccident;
  nomParDefaut: string;
  dejaSigne: boolean;
  onSoumettre: (nom: string, image: string) => void;
  allerA: (n: number) => void;
}) {
  const pad = usePadSignature();
  const [nom, setNom] = useState(nomParDefaut);
  const manque = manquantsPourSoumettre(donnees);
  const etapeDe = (m: string) => (m === "la date" || m === "le lieu" ? 0 : m.startsWith("le détail") ? 4 : 6);
  if (dejaSigne) return <p className="text-sm">Signé. Envoi en cours ou en attente du réseau.</p>;
  return (
    <div className="space-y-4">
      {manque.length > 0 ? (
        <div className="space-y-2 rounded-md border border-warning-bord bg-warning-doux p-3 text-sm text-warning">
          <p>Avant de signer, il manque :</p>
          <ul className="list-disc pl-5">
            {manque.map((m) => (
              <li key={m}><button type="button" className="underline" onClick={() => allerA(etapeDe(m))}>{m}</button></li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">En signant, tu confirmes que ce rapport est exact à ta connaissance. Le bureau est avisé dès l&apos;envoi.</p>
      )}
      <Champ libelle="Ton nom"><Input value={nom} onChange={(e) => setNom(e.target.value)} className="h-12" /></Champ>
      <CadreSignature pad={pad} invite="Signe ici avec le doigt" />
      <Button
        type="button"
        className="h-12 w-full"
        disabled={manque.length > 0 || !nom.trim() || !pad.encre}
        onClick={() => onSoumettre(nom.trim(), pad.png())}
      >
        Signer et envoyer le rapport
      </Button>
    </div>
  );
}

function Termine({ id, blesses }: { id: string; blesses: boolean }) {
  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-24">
      <div className="rounded-lg border bg-card p-5 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
        <h1 className="mt-2 text-xl font-semibold">Rapport envoyé</h1>
        <p className="mt-1 text-sm text-muted-foreground">Le bureau et les contacts d&apos;urgence sont avisés.</p>
      </div>
      {blesses && (
        <Link href={`/m/sst/nouveau?accidentId=${encodeURIComponent(id)}`} className="flex min-h-12 items-center justify-center rounded-md bg-primary px-3 text-base font-medium text-primary-foreground">
          Inscrire au registre
        </Link>
      )}
      <Link href={`/m/sst/accident/${id}`} className="flex min-h-12 items-center justify-center rounded-md border px-3 text-sm font-medium">
        Voir le rapport
      </Link>
      <Link href="/m/urgence" className="flex min-h-12 items-center justify-center rounded-md border px-3 text-sm font-medium">
        En cas d&apos;urgence
      </Link>
    </div>
  );
}
