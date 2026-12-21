"use client";

/**
 * Vérification hebdomadaire du camion, au téléphone (étape b, 2026-12-11) : un gros bouton « OK » ou « Problème » par
 * point, l'odomètre, une note obligatoire et une photo proposée pour chaque problème. Affiche si la vérification de la
 * semaine est faite (par qui, quand). Données chargées par l'action serveur flotte.inspection.etat.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, CheckCircle2, Loader2, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { televerserFichier } from "@/lib/upload-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { enregistrerVerificationHebdo, etatVerificationHebdo, type EtatVerification } from "./verification-actions";

type Reponse = { ok: boolean | null; note: string };
type Photo = { id: string; nom: string };

const quand = (iso: string) =>
  new Date(iso).toLocaleString("fr-CA", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" });

const semaineDu = (lundi: string) =>
  new Date(`${lundi}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "long", timeZone: "UTC" });

export function VerificationHebdo({ vehicleId }: { vehicleId: string }) {
  const [etat, setEtat] = useState<EtatVerification | null>(null);
  const [reponses, setReponses] = useState<Record<string, Reponse>>({});
  const [odometre, setOdometre] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [envoiPhoto, setEnvoiPhoto] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [refaire, setRefaire] = useState(false);
  const fichier = useRef<HTMLInputElement>(null);

  const charger = useCallback(async () => {
    const r = await etatVerificationHebdo(vehicleId);
    setEtat(r);
    if (r.ok && r.points) setReponses(Object.fromEntries(r.points.map((p) => [p.cle, { ok: null, note: "" }])));
    setPhotos([]);
    setOdometre("");
    setRefaire(false);
  }, [vehicleId]);

  useEffect(() => {
    void charger();
  }, [charger]);

  if (!etat) {
    return (
      <div className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Chargement de la vérification…
      </div>
    );
  }
  if (!etat.ok || !etat.points) {
    return <p className="rounded-xl border bg-card p-4 text-sm text-destructive">{etat.error ?? "Vérification indisponible."}</p>;
  }

  const points = etat.points;
  const faite = etat.faite;
  const aUnProbleme = Object.values(reponses).some((r) => r.ok === false);
  const reste = points.filter((p) => reponses[p.cle]?.ok == null).length;

  const choisir = (cle: string, ok: boolean) => setReponses((r) => ({ ...r, [cle]: { ok, note: r[cle]?.note ?? "" } }));
  const noter = (cle: string, note: string) => setReponses((r) => ({ ...r, [cle]: { ok: r[cle]?.ok ?? false, note } }));

  async function ajouterPhotos(liste: FileList | null) {
    if (!liste?.length) return;
    setEnvoiPhoto(true);
    try {
      for (const f of Array.from(liste)) {
        const r = await televerserFichier(f, { categorie: "PHOTO" });
        if (r.ok) setPhotos((p) => [...p, { id: r.id, nom: f.name }]);
        else toast.error(`Photo non envoyée : ${r.error}`);
      }
    } finally {
      setEnvoiPhoto(false);
      if (fichier.current) fichier.current.value = "";
    }
  }

  async function envoyer() {
    for (const p of points) {
      const r = reponses[p.cle];
      if (r?.ok == null) return void toast.error(`Réponds « OK » ou « Problème » pour : ${p.libelle}.`);
      if (r.ok === false && !r.note.trim()) return void toast.error(`Décris le problème pour : ${p.libelle}.`);
    }
    setEnCours(true);
    try {
      const r = await enregistrerVerificationHebdo({
        vehicleId,
        odometre: odometre.trim() ? Number(odometre.replace(/\s/g, "")) : null,
        points: points.map((p) => ({ cle: p.cle, ok: reponses[p.cle].ok === true, note: reponses[p.cle].note.trim() || null })),
        documentIds: aUnProbleme ? photos.map((p) => p.id) : [],
      });
      if (!r.ok) return void toast.error(r.error ?? "Vérification non enregistrée.");
      toast.success(aUnProbleme ? "Vérification enregistrée. Le bureau est averti du problème." : "Vérification enregistrée. Merci !");
      await charger();
    } finally {
      setEnCours(false);
    }
  }

  return (
    <section aria-labelledby="verif-titre" className="space-y-3 rounded-xl border bg-card p-4">
      <div>
        <h2 id="verif-titre" className="text-lg font-semibold">Vérification de la semaine</h2>
        <p className="text-sm text-muted-foreground">{etat.vehicule?.nom} · semaine du {semaineDu(etat.semaine ?? "")}</p>
      </div>

      {faite && !refaire ? (
        <div className="space-y-2">
          <div className={cn("flex items-start gap-2 rounded-lg border p-3 text-sm", faite.problemeSignale ? "border-warning-bord bg-warning-doux" : "border-success-bord bg-success-doux")}>
            {faite.problemeSignale ? <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />}
            <div>
              <p className="font-medium">Faite {faite.par ? `par ${faite.par}` : ""}, {quand(faite.le)}</p>
              {faite.problemeSignale ? (
                <ul className="mt-1 list-disc pl-4">
                  {faite.points.filter((p) => !p.ok).map((p) => <li key={p.cle}>{p.libelle} : {p.note}</li>)}
                </ul>
              ) : (
                <p>Tout est OK.</p>
              )}
              {faite.odometre != null && <p className="mt-1 text-muted-foreground">Odomètre : {faite.odometre.toLocaleString("fr-CA")} km</p>}
            </div>
          </div>
          <Button variant="outline" className="w-full" onClick={() => setRefaire(true)}>Refaire la vérification</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <ul className="space-y-3">
            {points.map((p) => {
              const r = reponses[p.cle];
              return (
                <li key={p.cle} className="space-y-2 rounded-lg border p-3">
                  <p className="font-medium">
                    {p.libelle}
                    {p.mensuel && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">une fois par mois</span>}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => choisir(p.cle, true)} aria-pressed={r?.ok === true}
                      className={cn("flex h-14 items-center justify-center gap-2 rounded-lg border-2 text-base font-semibold transition-colors",
                        r?.ok === true ? "border-success bg-success text-success-foreground" : "border-success-bord text-success hover:bg-success-doux")}>
                      <CheckCircle2 className="h-5 w-5" /> OK
                    </button>
                    <button type="button" onClick={() => choisir(p.cle, false)} aria-pressed={r?.ok === false}
                      className={cn("flex h-14 items-center justify-center gap-2 rounded-lg border-2 text-base font-semibold transition-colors",
                        r?.ok === false ? "border-destructive bg-destructive text-destructive-foreground" : "border-destructive-bord text-destructive hover:bg-destructive-doux")}>
                      <TriangleAlert className="h-5 w-5" /> Problème
                    </button>
                  </div>
                  {r?.ok === false && (
                    <Textarea value={r.note} onChange={(e) => noter(p.cle, e.target.value)} rows={2} required
                      placeholder="Décris le problème (obligatoire)" aria-label={`Problème : ${p.libelle}`} />
                  )}
                </li>
              );
            })}
          </ul>

          <label className="block space-y-1 text-sm font-medium">
            Odomètre (km)
            <Input inputMode="numeric" pattern="[0-9 ]*" value={odometre} onChange={(e) => setOdometre(e.target.value)}
              placeholder={etat.vehicule?.odometre != null ? `Dernier : ${etat.vehicule.odometre.toLocaleString("fr-CA")}` : "Ex. 84 250"} className="h-12 text-base" />
          </label>

          {aUnProbleme && (
            <div className="space-y-2 rounded-lg border border-dashed p-3">
              <p className="text-sm">Une photo aide le bureau à comprendre le problème.</p>
              <input ref={fichier} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => void ajouterPhotos(e.target.files)} />
              <Button type="button" variant="outline" className="h-12 w-full" disabled={envoiPhoto} onClick={() => fichier.current?.click()}>
                {envoiPhoto ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Camera className="mr-2 h-4 w-4" />} Prendre une photo
              </Button>
              {photos.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {photos.map((ph) => (
                    <li key={ph.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">📷 {ph.nom}</span>
                      <button type="button" aria-label="Retirer la photo" onClick={() => setPhotos((l) => l.filter((x) => x.id !== ph.id))}><X className="h-4 w-4" /></button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <Button className="h-14 w-full text-base" disabled={enCours || envoiPhoto} onClick={() => void envoyer()}>
            {enCours ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : null}
            {reste > 0 ? `Enregistrer (${reste} point${reste > 1 ? "s" : ""} à répondre)` : "Enregistrer la vérification"}
          </Button>
          {faite && <Button variant="ghost" className="w-full" onClick={() => setRefaire(false)}>Annuler</Button>}
        </div>
      )}
    </section>
  );
}
