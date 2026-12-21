"use client";

import { confirmer } from "@/components/ui/confirmation";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileText, Pencil, Plus, Trash2 } from "lucide-react";
import type { VehicleMaintenanceType } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChoixPhotos } from "@/components/terrain/photos";
import { televerserFichier } from "@/lib/upload-client";
import { TYPE_ENTRETIEN_LABEL, TYPES_ENTRETIEN, dateCourte, jourQuebec } from "@/lib/flotte/libelles";
import { ajouterEntretien, modifierEntretien, supprimerEntretien, type EntretienPayload } from "./entretien-actions";

/** Entrée du carnet telle que reçue du serveur (déjà passée par entretienVisible : sans coût pour les autres rôles). */
export interface EntreeCarnet {
  id: string;
  date: string; // AAAA-MM-JJ
  type: VehicleMaintenanceType;
  odometre: number | null;
  /** Machines (L9-04) : heures au compteur au moment de l'entretien. */
  heuresMoteur?: number | null;
  description: string | null;
  garageNom: string | null;
  documentIds: string[];
  prochainKm: number | null;
  prochaineDate: string | null;
  creeParId: string | null;
  creePar?: string | null;
  cout?: number | null;
  expenseId?: string | null;
  billId?: string | null;
}

/** Raccourci : un intervalle des réglages (préremplit type + description, pour que l'échéance se referme). */
export interface Raccourci { libelle: string; type: VehicleMaintenanceType }

interface Props {
  vehicleId: string;
  entrees: EntreeCarnet[];
  odometre: number | null;
  /** Machines (L9-04) : compteur d'heures courant ; absent (undefined) = pas une machine, champ « Heures » caché. */
  heures?: number | null;
  userId: string;
  /** Responsable (bureau) : modifie toutes les entrées et peut supprimer. */
  responsable: boolean;
  /** Finances : saisit et voit le coût. */
  voitCouts: boolean;
  /** Bureau : dépenses / factures fournisseur du véhicule pour le lien facultatif. */
  liens?: { expenses: { id: string; libelle: string }[]; bills: { id: string; libelle: string }[] };
  raccourcis?: Raccourci[];
  garageParDefaut?: string | null;
}

const selectCls = "flex min-h-12 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:min-h-10 sm:text-sm";

function Formulaire({ props, entree, fermer }: { props: Props; entree: EntreeCarnet | null; fermer: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [type, setType] = useState<VehicleMaintenanceType>(entree?.type ?? "HUILE");
  const [description, setDescription] = useState(entree?.description ?? "");
  const [photos, setPhotos] = useState<File[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);

  function soumettre(fd: FormData) {
    setErreur(null);
    const num = (k: string) => {
      const v = String(fd.get(k) ?? "").replace(/\s/g, "").replace(",", ".");
      const n = v ? Number(v) : NaN;
      return Number.isFinite(n) ? n : null;
    };
    const txt = (k: string) => String(fd.get(k) ?? "").trim() || null;
    start(async () => {
      const ids = [...(entree?.documentIds ?? [])];
      for (const f of photos) {
        const r = await televerserFichier(f, { categorie: "FACTURE" });
        if (!r.ok) {
          setErreur(`${f.name} : ${r.error}`);
          return;
        }
        ids.push(r.id);
      }
      const p: Omit<EntretienPayload, "vehicleId"> = {
        date: String(fd.get("date") ?? ""),
        type,
        odometre: num("odometre"),
        ...(props.heures !== undefined ? { heuresMoteur: num("heuresMoteur") } : {}),
        description: description.trim() || null,
        garageNom: txt("garageNom"),
        documentIds: ids,
        prochainKm: num("prochainKm"),
        prochaineDate: txt("prochaineDate"),
        ...(props.voitCouts ? { cout: num("cout") } : {}),
        ...(props.voitCouts && props.liens ? { expenseId: txt("expenseId"), billId: txt("billId") } : {}),
      };
      const r = entree ? await modifierEntretien(entree.id, p) : await ajouterEntretien({ ...p, vehicleId: props.vehicleId });
      if (!r.ok) {
        setErreur(r.error ?? "Erreur");
        return;
      }
      toast.success(entree ? "Entretien modifié" : "Entretien inscrit au carnet");
      fermer();
      router.refresh();
    });
  }

  return (
    <form action={soumettre} className="space-y-4">
      {!entree && props.raccourcis && props.raccourcis.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {props.raccourcis.map((r) => (
            <button
              key={r.libelle}
              type="button"
              onClick={() => {
                setType(r.type);
                setDescription(r.libelle);
              }}
              className="min-h-10 rounded-full border px-3 text-sm hover:bg-muted"
            >
              {r.libelle}
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="e-date">Date</Label>
          <Input id="e-date" name="date" type="date" required defaultValue={entree?.date ?? jourQuebec()} className="min-h-12 text-base sm:min-h-10 sm:text-sm" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="e-type">Type</Label>
          <select id="e-type" value={type} onChange={(e) => setType(e.target.value as VehicleMaintenanceType)} className={selectCls}>
            {TYPES_ENTRETIEN.map((t) => <option key={t} value={t}>{TYPE_ENTRETIEN_LABEL[t]}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="e-odo">Odomètre (km)</Label>
          <Input id="e-odo" name="odometre" inputMode="numeric" placeholder={props.odometre != null ? String(props.odometre) : ""} defaultValue={entree?.odometre ?? ""} className="min-h-12 text-base sm:min-h-10 sm:text-sm" />
        </div>
        {props.heures !== undefined && (
          <div className="space-y-2">
            <Label htmlFor="e-heures">Heures au compteur</Label>
            <Input id="e-heures" name="heuresMoteur" inputMode="decimal" placeholder={props.heures != null ? String(props.heures) : ""} defaultValue={entree?.heuresMoteur ?? ""} className="min-h-12 text-base sm:min-h-10 sm:text-sm" />
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="e-garage">Garage</Label>
          <Input id="e-garage" name="garageNom" defaultValue={entree?.garageNom ?? props.garageParDefaut ?? ""} className="min-h-12 text-base sm:min-h-10 sm:text-sm" />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="e-desc">Description</Label>
        <Textarea id="e-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ce qui a été fait" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="e-pkm">Prochain entretien à (km)</Label>
          <Input id="e-pkm" name="prochainKm" inputMode="numeric" defaultValue={entree?.prochainKm ?? ""} className="min-h-12 text-base sm:min-h-10 sm:text-sm" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="e-pdate">Ou prochaine date</Label>
          <Input id="e-pdate" name="prochaineDate" type="date" defaultValue={entree?.prochaineDate ?? ""} className="min-h-12 text-base sm:min-h-10 sm:text-sm" />
        </div>
      </div>
      {props.voitCouts && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="e-cout">Coût ($)</Label>
            <Input id="e-cout" name="cout" inputMode="decimal" defaultValue={entree?.cout ?? ""} className="min-h-12 text-base sm:min-h-10 sm:text-sm" />
          </div>
          {props.liens && (
            <>
              <div className="space-y-2">
                <Label htmlFor="e-exp">Dépense liée</Label>
                <select id="e-exp" name="expenseId" defaultValue={entree?.expenseId ?? ""} className={selectCls}>
                  <option value="">Aucune</option>
                  {props.liens.expenses.map((x) => <option key={x.id} value={x.id}>{x.libelle}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="e-bill">Facture fournisseur liée</Label>
                <select id="e-bill" name="billId" defaultValue={entree?.billId ?? ""} className={selectCls}>
                  <option value="">Aucune</option>
                  {props.liens.bills.map((x) => <option key={x.id} value={x.id}>{x.libelle}</option>)}
                </select>
              </div>
            </>
          )}
        </div>
      )}
      <ChoixPhotos fichiers={photos} onChange={setPhotos} libelle="Photo de la facture" />
      {entree && entree.documentIds.length > 0 && <p className="text-xs text-muted-foreground">{entree.documentIds.length} pièce(s) jointe(s) déjà au carnet.</p>}
      {erreur && <p className="text-sm font-medium text-destructive">{erreur}</p>}
      <Button type="submit" disabled={pending} className="min-h-12 w-full text-base">{pending ? "Enregistrement…" : "Enregistrer"}</Button>
    </form>
  );
}

/** Carnet d'entretien (téléphone et bureau). */
export function Carnet(props: Props) {
  const router = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [edition, setEdition] = useState<EntreeCarnet | null>(null);
  const [pending, start] = useTransition();

  async function supprimer(e: EntreeCarnet) {
    if (!(await confirmer(`Retirer l'entrée du ${dateCourte(e.date)} du carnet ?`))) return;
    start(async () => {
      const r = await supprimerEntretien(e.id);
      if (r.ok) {
        toast.success("Entrée retirée");
        router.refresh();
      } else toast.error(r.error ?? "Erreur");
    });
  }

  return (
    <div className="space-y-3">
      <Button
        type="button"
        className="min-h-12 w-full text-base"
        onClick={() => {
          setEdition(null);
          setOuvert(true);
        }}
      >
        <Plus className="h-5 w-5" /> Inscrire un entretien
      </Button>
      {props.entrees.length === 0 ? (
        <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Aucun entretien inscrit pour l&apos;instant.</p>
      ) : (
        <ul className="space-y-2">
          {props.entrees.map((e) => {
            const peutModifier = props.responsable || e.creeParId === props.userId;
            return (
              <li key={e.id} className="rounded-lg border bg-card p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium leading-tight">{TYPE_ENTRETIEN_LABEL[e.type]}</p>
                    <p className="text-sm text-muted-foreground">
                      {dateCourte(e.date)}
                      {e.odometre != null && ` · ${e.odometre.toLocaleString("fr-CA")} km`}
                      {e.heuresMoteur != null && ` · ${e.heuresMoteur.toLocaleString("fr-CA")} h`}
                      {e.garageNom && ` · ${e.garageNom}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {peutModifier && (
                      <Button type="button" variant="ghost" size="icon" title="Modifier" onClick={() => { setEdition(e); setOuvert(true); }}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    {props.responsable && (
                      <Button type="button" variant="ghost" size="icon" title="Retirer" disabled={pending} onClick={() => supprimer(e)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
                {e.description && <p className="mt-1 whitespace-pre-line text-sm">{e.description}</p>}
                {(e.prochainKm != null || e.prochaineDate) && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Prochain : {[e.prochainKm != null ? `${e.prochainKm.toLocaleString("fr-CA")} km` : null, e.prochaineDate ? dateCourte(e.prochaineDate) : null].filter(Boolean).join(" ou ")}
                  </p>
                )}
                {props.voitCouts && e.cout != null && <p className="mt-1 text-sm">Coût : {e.cout.toLocaleString("fr-CA", { style: "currency", currency: "CAD" })}</p>}
                {e.creePar && <p className="mt-1 text-xs text-muted-foreground">Inscrit par {e.creePar}</p>}
                {e.documentIds.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {e.documentIds.map((d, i) => (
                      <a key={d} href={`/api/files/${d}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 rounded-md border px-3 text-sm hover:bg-muted">
                        <FileText className="h-4 w-4" /> Facture {e.documentIds.length > 1 ? i + 1 : ""}
                      </a>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{edition ? "Modifier l'entretien" : "Inscrire un entretien"}</DialogTitle>
          </DialogHeader>
          {ouvert && <Formulaire key={edition?.id ?? "nouveau"} props={props} entree={edition} fermer={() => setOuvert(false)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
