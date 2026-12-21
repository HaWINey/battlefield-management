"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fichiersAvecChemins, fichiersDeSelection, type FichierAvecChemin } from "@/lib/upload-client";

/** Au-delà : envoi par morceaux (/api/upload/morceaux), comme les Fichiers du CRM. */
const SEUIL_MORCEAUX = 8 * 1024 * 1024;
const EN_PARALLELE = 3;

interface Resultat { nom: string; chemin: string | null; statut: string; raison?: string | null }

async function erreurDe(res: Response): Promise<string> {
  const c = (await res.json().catch(() => null)) as { error?: string } | null;
  return c?.error ?? `Erreur du serveur (${res.status})`;
}

async function envoyer(importId: string, f: FichierAvecChemin): Promise<Resultat[]> {
  const nom = f.fichier.name.split(/[\\/]/).pop() || f.fichier.name;
  if (f.fichier.size <= SEUIL_MORCEAUX) {
    const fd = new FormData();
    fd.append("file", f.fichier, nom);
    fd.append("chemin", f.chemin);
    const res = await fetch(`/api/historique/${encodeURIComponent(importId)}/fichiers`, { method: "POST", body: fd });
    if (!res.ok) throw new Error(await erreurDe(res));
    return ((await res.json()) as { resultats: Resultat[] }).resultats;
  }
  const debut = await fetch("/api/upload/morceaux", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nom, taille: f.fichier.size, type: f.fichier.type, liens: {} }) });
  if (!debut.ok) throw new Error(await erreurDe(debut));
  const { id, tailleMorceau } = (await debut.json()) as { id: string; tailleMorceau: number };
  const base = `/api/upload/morceaux/${encodeURIComponent(id)}`;
  for (let i = 0; i * tailleMorceau < f.fichier.size; i++) {
    const res = await fetch(`${base}?i=${i}`, { method: "PUT", body: f.fichier.slice(i * tailleMorceau, (i + 1) * tailleMorceau) }).catch(() => null);
    if (!res?.ok) {
      await fetch(base, { method: "DELETE" }).catch(() => null);
      throw new Error(res ? await erreurDe(res) : "Connexion perdue");
    }
  }
  const fin = await fetch(`/api/historique/${encodeURIComponent(importId)}/morceaux/${encodeURIComponent(id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chemin: f.chemin }) });
  if (!fin.ok) throw new Error(await erreurDe(fin));
  return ((await fin.json()) as { resultats: Resultat[] }).resultats;
}

/** Zone de dépôt : plusieurs fichiers, dossiers entiers (glisser ou choisir) et ZIP. */
export function DepotHistorique({ importId }: { importId: string }) {
  const router = useRouter();
  const [enCours, setEnCours] = useState(false);
  const [survol, setSurvol] = useState(false);
  const [fait, setFait] = useState({ n: 0, total: 0 });
  const [resultats, setResultats] = useState<Resultat[]>([]);
  const fichiers = useRef<HTMLInputElement>(null);
  const dossier = useRef<HTMLInputElement>(null);

  async function televerser(liste: FichierAvecChemin[]) {
    if (liste.length === 0 || enCours) return;
    setEnCours(true);
    setFait({ n: 0, total: liste.length });
    const file = [...liste];
    let n = 0;
    let arret: string | null = null;
    const travailleur = async () => {
      while (file.length && !arret) {
        const f = file.shift()!;
        try {
          const r = await envoyer(importId, f);
          setResultats((p) => [...r, ...p].slice(0, 300));
        } catch (e) {
          const message = (e as Error).message;
          setResultats((p) => [{ nom: f.fichier.name, chemin: f.chemin, statut: "ERREUR", raison: message }, ...p].slice(0, 300));
          // Lot plein, espace plein, lot déjà lancé : inutile de continuer.
          if (/Lot plein|Espace plein|déjà lancé|Fonction non incluse/.test(message)) arret = message;
        }
        n++;
        setFait({ n, total: liste.length });
        if (n % 25 === 0) router.refresh();
      }
    };
    await Promise.all(Array.from({ length: EN_PARALLELE }, travailleur));
    setEnCours(false);
    if (arret) toast.error(arret);
    else toast.success(`${liste.length} fichier(s) traité(s).`);
    router.refresh();
  }

  return (
    <section className="space-y-3 rounded-lg border bg-card p-3">
      <div
        data-depot-historique
        onDragOver={(e) => { e.preventDefault(); setSurvol(true); }}
        onDragLeave={() => setSurvol(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setSurvol(false);
          await televerser(await fichiersAvecChemins(e.dataTransfer));
        }}
        className={`flex flex-col items-center gap-2 rounded-md border-2 border-dashed p-6 text-center text-sm ${survol ? "border-primary bg-primary/5" : "border-muted"}`}
      >
        <p className="font-medium">Glissez ici vos fichiers, vos dossiers ou un ZIP</p>
        <p className="text-xs text-muted-foreground">PDF (texte ou numérisé), images (JPG, PNG, HEIC), Word (.docx), Excel et CSV. Un fichier déjà importé est reconnu (doublon exact) et n&apos;est ni retraité ni facturé.</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" disabled={enCours} onClick={() => fichiers.current?.click()}>Choisir des fichiers</Button>
          <Button type="button" variant="outline" disabled={enCours} onClick={() => dossier.current?.click()}>Choisir un dossier</Button>
        </div>
        <input ref={fichiers} type="file" multiple hidden onChange={(e) => { void televerser(fichiersDeSelection(e.target.files)); e.target.value = ""; }} />
        <input ref={dossier} type="file" multiple hidden {...({ webkitdirectory: "" } as Record<string, string>)} onChange={(e) => { void televerser(fichiersDeSelection(e.target.files)); e.target.value = ""; }} />
      </div>
      {fait.total > 0 && (
        <div className="space-y-1 text-xs">
          <div className="h-2 overflow-hidden rounded bg-muted"><div className="h-full bg-primary transition-all" style={{ width: `${Math.round((fait.n / fait.total) * 100)}%` }} /></div>
          <p className="text-muted-foreground">{fait.n} / {fait.total} fichier(s){enCours ? " : envoi et lecture en cours…" : "."}</p>
        </div>
      )}
      {resultats.some((r) => ["ERREUR", "REFUSE", "ECHEC", "DOUBLON"].includes(r.statut)) && (
        <ul className="max-h-48 overflow-y-auto text-xs">
          {resultats.filter((r) => ["ERREUR", "REFUSE", "ECHEC", "DOUBLON"].includes(r.statut)).map((r, i) => (
            <li key={i}><span className="font-medium">{r.chemin ?? r.nom}</span> : {r.raison ?? r.statut}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
