"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, FileText, Loader2, RotateCcw, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

export interface ChantierChoix {
  id: string;
  nom: string;
  detail?: string;
}

type EtatPhoto = "attente" | "envoi" | "envoye" | "echec";
interface Photo {
  cle: string;
  fichier: File;
  apercu: string | null;
  etat: EtatPhoto;
}

let compteur = 0;

/**
 * Envoi de reçus du terrain : gros bouton photo (appareil arrière), plusieurs photos de suite, chantier et note, puis
 * un envoi par photo vers /api/m/recu. Une photo qui échoue (réseau) reste à l'écran avec « Réessayer » : rien n'est
 * perdu tant que la page est ouverte.
 */
export function EnvoiRecu({ chantiers, chantierDuJour, restants }: { chantiers: ChantierChoix[]; chantierDuJour: string | null; restants: number }) {
  const router = useRouter();
  const entree = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [projectId, setProjectId] = useState(chantierDuJour ?? "");
  const [note, setNote] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [confirme, setConfirme] = useState<number | null>(null);

  // Libère les aperçus en quittant la page.
  const photosRef = useRef(photos);
  photosRef.current = photos;
  useEffect(() => () => photosRef.current.forEach((p) => p.apercu && URL.revokeObjectURL(p.apercu)), []);

  function ajouter(liste: FileList | null) {
    const nouvelles = Array.from(liste ?? []).map((f) => ({
      cle: `p${++compteur}`,
      fichier: f,
      apercu: f.type.startsWith("image/") ? URL.createObjectURL(f) : null,
      etat: "attente" as EtatPhoto,
    }));
    if (nouvelles.length) {
      setPhotos((p) => [...p.filter((x) => x.etat !== "envoye"), ...nouvelles]);
      setConfirme(null);
    }
    if (entree.current) entree.current.value = "";
  }

  function retirer(cle: string) {
    setPhotos((p) => {
      const x = p.find((y) => y.cle === cle);
      if (x?.apercu) URL.revokeObjectURL(x.apercu);
      return p.filter((y) => y.cle !== cle);
    });
  }

  const marquer = (cle: string, etat: EtatPhoto) => setPhotos((p) => p.map((x) => (x.cle === cle ? { ...x, etat } : x)));

  async function envoyer() {
    const aEnvoyer = photos.filter((p) => p.etat === "attente" || p.etat === "echec");
    if (!aEnvoyer.length || enCours) return;
    setEnCours(true);
    setErreur(null);
    setConfirme(null);
    let envoyes = 0;
    let probleme: string | null = null;
    for (const p of aEnvoyer) {
      marquer(p.cle, "envoi");
      const fd = new FormData();
      fd.append("file", p.fichier, p.fichier.name || "recu.jpg");
      if (projectId) fd.append("projectId", projectId);
      if (note.trim()) fd.append("note", note.trim());
      const res = await fetch("/api/m/recu", { method: "POST", body: fd }).catch(() => null);
      if (res?.ok) {
        marquer(p.cle, "envoye");
        envoyes++;
        continue;
      }
      marquer(p.cle, "echec");
      if (!res) {
        probleme = "Pas de réseau : tes photos sont gardées ici. Touche « Réessayer » quand tu as du signal (ne ferme pas la page).";
        continue;
      }
      const corps = (await res.json().catch(() => null)) as { error?: string } | null;
      probleme = corps?.error ?? `Le serveur a refusé l'envoi (${res.status}). Touche « Réessayer ».`;
      // Limite du jour, accès refusé, session expirée : inutile d'essayer les autres photos.
      if ([401, 403, 429].includes(res.status)) {
        setPhotos((ps) => ps.map((x) => (x.etat === "envoi" ? { ...x, etat: "echec" } : x)));
        break;
      }
    }
    setEnCours(false);
    setErreur(probleme);
    if (envoyes) {
      setConfirme(envoyes);
      if (!probleme) setNote("");
      router.refresh();
    }
  }

  const enAttente = photos.filter((p) => p.etat === "attente" || p.etat === "echec").length;
  const echecs = photos.some((p) => p.etat === "echec");

  return (
    <div className="space-y-4 rounded-lg border bg-card p-4">
      <input ref={entree} type="file" accept="image/*,application/pdf" capture="environment" multiple className="hidden" onChange={(e) => ajouter(e.target.files)} />
      <Button type="button" className="h-20 w-full text-lg" disabled={enCours} onClick={() => entree.current?.click()} data-bouton-photo-recu>
        <Camera className="mr-2 h-7 w-7" /> {photos.length ? "Prendre un autre reçu" : "Prendre le reçu en photo"}
      </Button>

      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {photos.map((p) => (
            <li key={p.cle} className="relative aspect-[3/4] overflow-hidden rounded-md border bg-muted">
              {p.apercu ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.apercu} alt="Reçu" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-1 p-1 text-center text-xs text-muted-foreground">
                  <FileText className="h-6 w-6" /> <span className="line-clamp-2 break-all">{p.fichier.name}</span>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-background/85 py-1 text-xs font-medium">
                {p.etat === "envoi" && <><Loader2 className="h-3 w-3 animate-spin" /> Envoi…</>}
                {p.etat === "envoye" && <span className="flex items-center gap-1 text-success"><CheckCircle2 className="h-3 w-3" /> Envoyé</span>}
                {p.etat === "echec" && <span className="flex items-center gap-1 text-destructive"><TriangleAlert className="h-3 w-3" /> Pas envoyé</span>}
                {p.etat === "attente" && <span className="text-muted-foreground">Prêt</span>}
              </div>
              {(p.etat === "attente" || p.etat === "echec") && !enCours && (
                <button type="button" onClick={() => retirer(p.cle)} className="absolute right-1 top-1 inline-flex h-8 w-8 items-center justify-center rounded-full bg-background/90" aria-label="Retirer cette photo">
                  <X className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="recu-chantier">Chantier</label>
        <ListeCherchable
          id="recu-chantier"
          options={chantiers.map((c) => ({ valeur: c.id, libelle: c.nom, detail: c.detail }))}
          value={projectId}
          onChange={setProjectId}
          vide="Aucun chantier (camion, atelier, essence…)"
          placeholder="Choisir le chantier"
          disabled={enCours}
        />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium" htmlFor="recu-note">Note (facultatif)</label>
        <Textarea id="recu-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="Ex. : vis et colle pour la salle de bain, payé avec la carte de la compagnie" disabled={enCours} />
      </div>

      {erreur && (
        <div role="alert" className="flex gap-2 rounded-md border border-destructive-bord bg-destructive-doux p-3 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> <span>{erreur}</span>
        </div>
      )}
      {confirme !== null && (
        <div role="status" className="flex items-center gap-2 rounded-md border border-success-bord bg-success-doux p-3 text-base font-medium text-success" data-recu-envoye>
          <CheckCircle2 className="h-5 w-5 shrink-0" /> {confirme > 1 ? `${confirme} reçus envoyés au bureau` : "Reçu envoyé au bureau"}
        </div>
      )}

      <Button type="button" className="h-14 w-full text-base" disabled={!enAttente || enCours} onClick={() => void envoyer()} variant={echecs ? "outline" : "default"}>
        {enCours ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : echecs ? <RotateCcw className="mr-2 h-5 w-5" /> : null}
        {enCours ? "Envoi en cours…" : echecs ? "Réessayer" : enAttente > 1 ? `Envoyer les ${enAttente} reçus` : "Envoyer le reçu"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">Encore {restants} envoi{restants > 1 ? "s" : ""} possible{restants > 1 ? "s" : ""} aujourd&apos;hui.</p>
    </div>
  );
}
