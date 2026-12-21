"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Truck } from "lucide-react";
import type { VehicleType, VehicleStatut } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { createVehicle, updateVehicle, type VehiclePayload } from "./actions";
import { TYPE_LABEL, STATUT_LABEL } from "./labels";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import type { VehicleInitial } from "./initial";

export type { VehicleInitial } from "./initial";

const selectCls = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

/** Champ texte / nombre de la fiche technique. */
function Champ({ name, label, defaut, type = "text", step, placeholder }: { name: string; label: string; defaut: string | number | null | undefined; type?: "text" | "number" | "tel"; step?: string; placeholder?: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={`v-${name}`}>{label}</Label>
      <Input id={`v-${name}`} name={name} type={type} step={step} min={type === "number" ? 0 : undefined} placeholder={placeholder} defaultValue={defaut ?? ""} />
    </div>
  );
}

function Groupe({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">{titre}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export function VehicleForm({
  vehicle,
  vendors,
  conducteurs = [],
  peutTraceur = false,
}: {
  vehicle?: VehicleInitial;
  vendors: { id: string; nom: string }[];
  /** Employés actifs (choix du conducteur habituel). */
  conducteurs?: { id: string; nom: string }[];
  /** SUPERADMIN / ADMIN : voit et modifie l'emplacement du traceur (revérifié côté serveur). */
  peutTraceur?: boolean;
}) {
  const router = useRouter();
  const editing = !!vehicle;
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [prixAchat, setPrixAchat] = useState<string>(vehicle?.prixAchat != null ? String(vehicle.prixAchat) : "");
  const [amortir, setAmortir] = useState(false);

  function onSubmit(formData: FormData) {
    setError(null);
    const num = (k: string) => {
      const v = formData.get(k);
      const n = v ? Number(v) : NaN;
      return Number.isFinite(n) ? n : null;
    };
    const txt = (k: string) => {
      const v = String(formData.get(k) ?? "").trim();
      return v || null;
    };
    const payload: VehiclePayload = {
      nom: String(formData.get("nom") ?? ""),
      type: (formData.get("type") as VehicleType) ?? "CAMION",
      statut: (formData.get("statut") as VehicleStatut) ?? "ACTIF",
      plaque: String(formData.get("plaque") ?? ""),
      annee: num("annee"),
      marque: String(formData.get("marque") ?? ""),
      modele: String(formData.get("modele") ?? ""),
      vin: String(formData.get("vin") ?? ""),
      odometre: num("odometre"),
      prixAchat: num("prixAchat"),
      dateAchat: String(formData.get("dateAchat") ?? "") || null,
      vendorId: String(formData.get("vendorId") ?? "") || null,
      notes: String(formData.get("notes") ?? ""),
      amortir,
      dureeAmortAns: num("dureeAmortAns"),
      numeroUnite: txt("numeroUnite"),
      moteur: txt("moteur"),
      transmission: txt("transmission"),
      rouage: txt("rouage"),
      rapportPont: txt("rapportPont"),
      capaciteRemorquageLb: num("capaciteRemorquageLb"),
      chargeUtileLb: num("chargeUtileLb"),
      poidsBouleMaxLb: num("poidsBouleMaxLb"),
      pneusDimension: txt("pneusDimension"),
      pneusPressionPsi: num("pneusPressionPsi"),
      coupleEcrousLbPi: num("coupleEcrousLbPi"),
      huileType: txt("huileType"),
      huileQuantiteL: num("huileQuantiteL"),
      filtreHuile: txt("filtreHuile"),
      liquideRefroidissement: txt("liquideRefroidissement"),
      liquideFreins: txt("liquideFreins"),
      hauteurHorsToutMm: num("hauteurHorsToutMm"),
      assureur: txt("assureur"),
      numeroPolice: txt("numeroPolice"),
      ligneReclamation: txt("ligneReclamation"),
      garageNom: txt("garageNom"),
      garageTelephone: txt("garageTelephone"),
      conducteurHabituelId: txt("conducteurHabituelId"),
      // Absent pour les autres rôles : le serveur l'ignore de toute façon.
      ...(peutTraceur ? { emplacementTraceur: txt("emplacementTraceur") } : {}),
    };
    start(async () => {
      const res = editing ? await updateVehicle(vehicle!.id, payload) : await createVehicle(payload);
      if (res.ok) {
        toast.success(res.error ?? (editing ? "Véhicule mis à jour" : "Véhicule ajouté"));
        setOpen(false);
        router.refresh();
      } else setError(res.error ?? "Erreur");
    });
  }

  const prixNum = Number(prixAchat);
  const peutAmortir = !editing && prixNum > 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {editing ? (
          <Button variant="ghost" size="icon" title="Modifier">
            <Pencil className="h-4 w-4" />
          </Button>
        ) : (
          <Button>
            <Truck className="h-4 w-4" /> Ajouter un véhicule
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? `Modifier ${vehicle!.nom}` : "Nouveau véhicule / remorque"}</DialogTitle>
        </DialogHeader>
        <form action={onSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="v-nom">Nom / identifiant *</Label>
              <Input id="v-nom" name="nom" placeholder="Camion Ford #1" defaultValue={vehicle?.nom ?? ""} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="v-type">Type</Label>
              <select id="v-type" name="type" defaultValue={vehicle?.type ?? "CAMION"} className={selectCls}>
                {Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="v-marque">Marque</Label>
              <Input id="v-marque" name="marque" placeholder="Ford" defaultValue={vehicle?.marque ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="v-modele">Modèle</Label>
              <Input id="v-modele" name="modele" placeholder="F-250" defaultValue={vehicle?.modele ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="v-annee">Année</Label>
              <Input id="v-annee" name="annee" type="number" min={1950} max={2100} defaultValue={vehicle?.annee ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="v-plaque">Plaque</Label>
              <Input id="v-plaque" name="plaque" defaultValue={vehicle?.plaque ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="v-odometre">Odomètre (km)</Label>
              <Input id="v-odometre" name="odometre" type="number" min={0} defaultValue={vehicle?.odometre ?? ""} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="v-statut">Statut</Label>
              <select id="v-statut" name="statut" defaultValue={vehicle?.statut ?? "ACTIF"} className={selectCls}>
                {Object.entries(STATUT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="v-vin">NIV (VIN)</Label>
              <Input id="v-vin" name="vin" defaultValue={vehicle?.vin ?? ""} />
            </div>
          </div>

          <Groupe titre="Identification">
            <Champ name="numeroUnite" label="Numéro d'unité" defaut={vehicle?.numeroUnite} placeholder="Unité 01" />
            <div className="space-y-2">
              <Label htmlFor="v-conducteur">Conducteur habituel</Label>
              <ListeCherchable name="conducteurHabituelId" id="v-conducteur" defaultValue={vehicle?.conducteurHabituelId ?? ""} vide="Aucun" options={conducteurs.map((c) => ({ valeur: c.id, libelle: c.nom }))} />
            </div>
          </Groupe>

          <Groupe titre="Moteur et remorquage">
            <Champ name="moteur" label="Moteur" defaut={vehicle?.moteur} placeholder="6,7 L diesel" />
            <Champ name="transmission" label="Transmission" defaut={vehicle?.transmission} />
            <Champ name="rouage" label="Rouage" defaut={vehicle?.rouage} placeholder="4x4" />
            <Champ name="rapportPont" label="Rapport de pont" defaut={vehicle?.rapportPont} placeholder="3,73" />
            <Champ name="capaciteRemorquageLb" label="Capacité de remorquage (lb)" type="number" defaut={vehicle?.capaciteRemorquageLb} />
            <Champ name="chargeUtileLb" label="Charge utile (lb)" type="number" defaut={vehicle?.chargeUtileLb} />
            <Champ name="poidsBouleMaxLb" label="Poids max. sur la boule (lb)" type="number" defaut={vehicle?.poidsBouleMaxLb} />
            <Champ name="hauteurHorsToutMm" label="Hauteur hors tout, avec protège-cabine (mm)" type="number" defaut={vehicle?.hauteurHorsToutMm} />
          </Groupe>

          <Groupe titre="Pneus et liquides">
            <Champ name="pneusDimension" label="Dimension des pneus" defaut={vehicle?.pneusDimension} placeholder="LT275/65R20" />
            <Champ name="pneusPressionPsi" label="Pression des pneus (psi)" type="number" defaut={vehicle?.pneusPressionPsi} />
            <Champ name="coupleEcrousLbPi" label="Couple des écrous de roue (lb-pi)" type="number" defaut={vehicle?.coupleEcrousLbPi} />
            <Champ name="huileType" label="Type d'huile" defaut={vehicle?.huileType} placeholder="5W-40" />
            <Champ name="huileQuantiteL" label="Quantité d'huile (L)" type="number" step="0.1" defaut={vehicle?.huileQuantiteL} />
            <Champ name="filtreHuile" label="Filtre à huile" defaut={vehicle?.filtreHuile} />
            <Champ name="liquideRefroidissement" label="Liquide de refroidissement" defaut={vehicle?.liquideRefroidissement} />
            <Champ name="liquideFreins" label="Liquide de freins" defaut={vehicle?.liquideFreins} />
          </Groupe>

          <Groupe titre="Assurance et garage">
            <Champ name="assureur" label="Assureur" defaut={vehicle?.assureur} />
            <Champ name="numeroPolice" label="Numéro de police" defaut={vehicle?.numeroPolice} />
            <Champ name="ligneReclamation" label="Ligne de réclamation" type="tel" defaut={vehicle?.ligneReclamation} />
            <Champ name="garageNom" label="Garage" defaut={vehicle?.garageNom} />
            <Champ name="garageTelephone" label="Téléphone du garage" type="tel" defaut={vehicle?.garageTelephone} />
          </Groupe>

          {peutTraceur && (
            <Groupe titre="Traceur (administrateurs seulement)">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="v-emplacementTraceur">Emplacement du traceur</Label>
                <Input id="v-emplacementTraceur" name="emplacementTraceur" defaultValue={vehicle?.emplacementTraceur ?? ""} />
                <p className="text-xs text-muted-foreground">Jamais montré aux employés ni transmis à Claude.</p>
              </div>
            </Groupe>
          )}

          <div className="space-y-4 rounded-md border p-3">
            <p className="text-sm font-medium">Achat</p>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="v-prix">Prix d&apos;achat</Label>
                <Input id="v-prix" name="prixAchat" type="number" step="0.01" min={0} value={prixAchat} onChange={(e) => setPrixAchat(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="v-dateAchat">Date d&apos;achat</Label>
                <Input id="v-dateAchat" name="dateAchat" type="date" defaultValue={vehicle?.dateAchat ?? ""} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="v-vendor">Fournisseur</Label>
                <ListeCherchable name="vendorId" id="v-vendor" defaultValue={vehicle?.vendorId ?? ""} vide="Aucun" options={vendors.map((f) => ({ valeur: f.id, libelle: f.nom }))} />
              </div>
            </div>

            {editing ? (
              vehicle!.hasFixedAsset && (
                <p className="text-xs text-muted-foreground">Immobilisation liée : amortissement géré dans Comptabilité › Récurrents.</p>
              )
            ) : (
              <div className="space-y-2">
                <label className={`flex items-center gap-2 text-sm ${peutAmortir ? "" : "opacity-50"}`}>
                  <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={amortir && peutAmortir} disabled={!peutAmortir} onChange={(e) => setAmortir(e.target.checked)} />
                  Créer l&apos;immobilisation et l&apos;amortir
                </label>
                {amortir && peutAmortir && (
                  <div className="flex items-center gap-2 pl-6 text-sm">
                    <Label htmlFor="v-duree" className="text-muted-foreground">Durée (années)</Label>
                    <Input id="v-duree" name="dureeAmortAns" type="number" min={1} max={40} defaultValue={5} className="w-24" />
                  </div>
                )}
                <p className="pl-6 text-xs text-muted-foreground">
                  Amortissement linéaire. La dotation mensuelle se comptabilise dans Comptabilité › Récurrents (compte 6500).
                </p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="v-notes">Notes</Label>
            <Textarea id="v-notes" name="notes" defaultValue={vehicle?.notes ?? ""} />
          </div>

          {error && <p className="text-sm font-medium text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
