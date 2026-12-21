"use client";
/**
 * L2A-26 / L4-14 — « Signée sur papier » (remplace l'ancien « Accepter ») : nom, date, photo du contrat (facultative :
 * question 8 du plan non tranchée), options retenues si la soumission en a, case « envoyer la confirmation au client »
 * DÉCOCHÉE par défaut (décision Q3 en attente). Mêmes effets qu'une signature en ligne (service unique
 * lib/soumissions/acceptation.ts : projet et plan, lead Gagné, tâche, Meta, commission). Confirmation qui nomme la
 * soumission, le signataire et le total avant l'enregistrement.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileSignature } from "lucide-react";
import { marquerSigneeSurPapier } from "../actions";
import { Button } from "@/components/ui/button";
import { confirmer } from "@/components/ui/confirmation";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCAD } from "@/lib/utils";
import type { ChoixPapier } from "@/lib/soumissions/acceptation";

/** Instant présent en AAAA-MM-JJ, heure de Québec. */
const aujourdhui = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export function SigneeSurPapier({ id, numero, total }: { id: string; numero?: string; total?: number }) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [nom, setNom] = useState("");
  const [date, setDate] = useState(aujourdhui());
  const [photo, setPhoto] = useState<File | null>(null);
  const [envoyerCourriel, setEnvoyerCourriel] = useState(false);
  const [choix, setChoix] = useState<ChoixPapier[] | null>(null);
  const [exclusif, setExclusif] = useState(false);
  const [retenus, setRetenus] = useState<Set<number>>(new Set());
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function ouvrir() {
    setNom(""); setDate(aujourdhui()); setPhoto(null); setEnvoyerCourriel(false);
    setChoix(null); setRetenus(new Set()); setErreur(null); setOuvert(true);
  }

  function basculer(i: number) {
    setRetenus((s) => {
      const n = exclusif ? new Set<number>() : new Set(s);
      if (s.has(i) && !exclusif) n.delete(i); else n.add(i);
      return n;
    });
  }

  async function enregistrer() {
    setErreur(null);
    if (!nom.trim()) { setErreur("Inscrivez le nom du signataire."); return; }
    if (choix && retenus.size === 0) { setErreur("Cochez les options retenues par le client."); return; }
    const montant = choix ? "Total selon les options cochées." : total != null ? `Total signé : ${formatCAD(total)} taxes incluses.` : "";
    const ok = await confirmer({
      titre: `Enregistrer la signature sur papier${numero ? ` de ${numero}` : ""} ?`,
      message: `Signée par ${nom.trim()} le ${date}. ${montant} Le lead passe à « Gagné », le projet et son plan sont créés${envoyerCourriel ? ", et la confirmation part au client par courriel" : " (aucun courriel au client)"}.`,
      action: "Enregistrer",
    });
    if (!ok) return;
    startTransition(async () => {
      let photoDocumentId: string | null = null;
      if (photo) {
        const fd = new FormData();
        fd.append("file", photo);
        const res = await fetch("/api/upload", { method: "POST", body: fd }).catch(() => null);
        const j = res ? await res.json().catch(() => null) : null;
        if (!res?.ok || !j?.id) { setErreur(j?.error ?? "Téléversement de la photo impossible. Réessayez, ou enregistrez sans photo."); return; }
        photoDocumentId = j.id as string;
      }
      const optionIds = choix ? [...retenus].flatMap((i) => choix[i]?.ids ?? []) : null;
      const r = await marquerSigneeSurPapier(id, { nom: nom.trim(), date, photoDocumentId, envoyerCourriel, optionIds });
      if (!r.ok) {
        if ("choix" in r && r.choix?.length) { setChoix(r.choix); setExclusif(!!r.exclusif); setRetenus(new Set()); }
        setErreur(r.error ?? "Erreur");
        return;
      }
      toast.success(`${r.numero} signée sur papier : projet et plan en préparation.`);
      setOuvert(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" size="sm" className="gap-2" disabled={pending} onClick={ouvrir} data-signee-papier>
        <FileSignature className="h-4 w-4" /> Signée sur papier
      </Button>
      <Dialog open={ouvert} onOpenChange={(o) => { if (!pending) setOuvert(o); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Soumission signée sur papier</DialogTitle>
            <DialogDescription>
              Le client a signé le contrat imprimé. Comme une signature en ligne : le lead passe à « Gagné », les relances
              s&apos;arrêtent, le projet et son plan sont créés.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="font-medium">Nom du signataire</span>
              <Input value={nom} maxLength={120} autoFocus onChange={(e) => setNom(e.target.value)} placeholder="tel qu'écrit sur le contrat" />
            </label>
            <label className="block space-y-1">
              <span className="font-medium">Date de la signature</span>
              <Input type="date" value={date} max={aujourdhui()} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="font-medium">Photo du contrat signé (facultatif)</span>
              <input type="file" accept="image/*,application/pdf" className="block w-full text-sm" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            </label>
            {choix && (
              <fieldset className="space-y-1 rounded-md border p-2" data-choix-papier>
                <legend className="px-1 font-medium">Options retenues par le client</legend>
                {choix.map((c, i) => (
                  <label key={i} className="flex cursor-pointer items-start gap-2">
                    <input type={exclusif ? "radio" : "checkbox"} name="choix-papier" checked={retenus.has(i)} onChange={() => basculer(i)} className="mt-0.5" />
                    <span>{c.description}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <label className="flex cursor-pointer items-start gap-2">
              <input type="checkbox" checked={envoyerCourriel} onChange={(e) => setEnvoyerCourriel(e.target.checked)} className="mt-0.5" />
              <span>Envoyer la confirmation de signature au client par courriel</span>
            </label>
          </div>
          {erreur && <p className="text-sm font-medium text-destructive" role="alert">{erreur}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOuvert(false)}>Annuler</Button>
            <Button type="button" disabled={pending} onClick={enregistrer}>{pending ? "Enregistrement…" : "Enregistrer la signature"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
