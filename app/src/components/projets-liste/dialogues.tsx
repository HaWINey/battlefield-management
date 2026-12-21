"use client";

/** Fenêtres de la liste des projets : changer le responsable (un ou plusieurs projets), dupliquer un projet. */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Loader2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { setProjetResponsable } from "@/app/(app)/projets/actions";
import { dupliquerProjet } from "@/app/(app)/projets/lot-actions";

export interface Option { id: string; label: string }
const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

/** Menu de choix : <select> natif, ListeCherchable au-delà de 15 choix (règle du CRM). */
function Choix({ options, value, onChange, vide, id }: { options: Option[]; value: string; onChange: (v: string) => void; vide?: string; id: string }) {
  if (options.length > 15) {
    return <ListeCherchable id={id} options={options.map((o) => ({ valeur: o.id, libelle: o.label }))} value={value} onChange={onChange} vide={vide} />;
  }
  return (
    <select id={id} className={selectCls} value={value} onChange={(e) => onChange(e.target.value)}>
      {vide !== undefined && <option value="">{vide}</option>}
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
}

/** Responsable d'un ou de plusieurs projets (action setProjetResponsable, une fois par projet). */
export function ChangerResponsable({ projets, membres, onClose, onFait }: { projets: { id: string; name: string; responsableId: string | null }[]; membres: Option[]; onClose: () => void; onFait: () => void }) {
  const [enCours, demarrer] = useTransition();
  const communs = new Set(projets.map((p) => p.responsableId ?? ""));
  const [choix, setChoix] = useState(communs.size === 1 ? [...communs][0] : "");
  const [erreur, setErreur] = useState<string | null>(null);
  const titre = projets.length > 1 ? `${projets.length} projets` : `« ${projets[0].name} »`;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Responsable de {titre}</DialogTitle>
          <DialogDescription>Le responsable reçoit les suivis du projet. Personne n&apos;est avisé par texto ou courriel.</DialogDescription>
        </DialogHeader>
        <label htmlFor="responsable-projets" className="text-sm font-medium">Responsable</label>
        <Choix id="responsable-projets" options={membres} value={choix} onChange={setChoix} vide="— Personne —" />
        {erreur && <p className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={enCours}>Annuler</Button>
          <Button
            disabled={enCours}
            onClick={() => demarrer(async () => {
              setErreur(null);
              const echecs: string[] = [];
              for (const p of projets) {
                const r = await setProjetResponsable(p.id, choix || null);
                if (!r.ok) echecs.push(`${p.name} : ${r.error ?? "erreur"}`);
              }
              if (echecs.length === projets.length) return setErreur(echecs.join(" "));
              if (echecs.length) toast.warning(`Responsable changé, sauf : ${echecs.join(" ")}`);
              else toast.success(projets.length > 1 ? "Responsable changé" : `${projets[0].name} : responsable changé`);
              onFait();
              onClose();
            })}
          >
            {enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserRound className="h-4 w-4" />} Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Dupliquer un projet : nom, client (même ou autre), date de début facultative. Ouvre la copie une fois faite. */
export function DupliquerProjet({ projet, clients, onClose }: { projet: { id: string; name: string; clientId: string; dateDebut: string | null }; clients: Option[]; onClose: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [nom, setNom] = useState(`${projet.name} (copie)`);
  const [clientId, setClientId] = useState(projet.clientId);
  const [debut, setDebut] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Dupliquer « {projet.name} »</DialogTitle>
          <DialogDescription>
            Copie les tâches de l&apos;échéancier (progression remise à 0), la liste d&apos;achat (tout à acheter) et l&apos;équipement. Jamais les heures pointées, factures, dépenses, documents ni photos. Le nouveau projet est « Planifié ».
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-sm">Nom<Input value={nom} onChange={(e) => setNom(e.target.value)} className="mt-1" maxLength={200} /></label>
          <div className="space-y-1">
            <label htmlFor="dupliquer-client" className="text-sm">Client</label>
            <Choix id="dupliquer-client" options={clients} value={clientId} onChange={(v) => setClientId(v || projet.clientId)} />
            {clientId !== projet.clientId && <p className="text-xs text-muted-foreground">Autre client : l&apos;adresse du chantier devient celle de ce client.</p>}
          </div>
          <label className="block text-sm">
            Commencer le (facultatif)
            <Input type="date" value={debut} onChange={(e) => setDebut(e.target.value)} className="mt-1" />
            <span className="mt-1 block text-xs text-muted-foreground">
              {debut ? "Toutes les dates glissent en jours ouvrables pour que le projet commence ce jour-là." : projet.dateDebut ? "Vide : les dates sont gardées telles quelles." : "Vide : le projet n'a pas de date."}
            </span>
          </label>
        </div>
        {erreur && <p className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={enCours}>Annuler</Button>
          <Button
            disabled={enCours || !nom.trim()}
            onClick={() => demarrer(async () => {
              setErreur(null);
              const r = await dupliquerProjet(projet.id, { nom: nom.trim(), clientId, dateDebut: debut || null });
              if (!r.ok) return setErreur(("error" in r && r.error) || "Erreur");
              toast.success(`Copie créée : ${r.taches} tâche(s), ${r.achats} article(s), ${r.equipements} équipement(s).`);
              onClose();
              router.push(`/projets/${r.projectId}`);
            })}
          >
            {enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />} Dupliquer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
