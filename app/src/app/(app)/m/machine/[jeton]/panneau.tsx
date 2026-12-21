"use client";

/**
 * Gros boutons de la page du QR d'une machine (L9-05) : inspection avant usage, heures au compteur, plein, bris.
 * Cibles ≥ 56 px (min-h-14). Heures et plein passent par flotte.compteur.ajouter (L9-04) ; inspection et bris par
 * m/machine/actions.ts.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClipboardCheck, Fuel, Gauge, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { PointAvantUsage } from "@/lib/flotte/inspection-avant-usage";
import { ajouterReleveCompteur } from "@/app/(app)/equipe/vehicules/compteur-actions";
import { inspecterAvantUsage, signalerBris } from "../actions";

type Volet = "inspection" | "heures" | "plein" | "bris";

interface Props {
  vehicleId: string;
  points: PointAvantUsage[];
  derniereInspection: { le: string; par: string | null; probleme: boolean } | null;
}

const nombreDe = (v: FormDataEntryValue | null): number | null => {
  const s = String(v ?? "").replace(/\s/g, "").replace(",", ".");
  const n = s ? Number(s) : NaN;
  return Number.isFinite(n) ? n : null;
};
const idClient = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

const BOUTONS: { cle: Volet; libelle: string; icone: typeof Gauge; danger?: boolean }[] = [
  { cle: "inspection", libelle: "Inspection avant usage", icone: ClipboardCheck },
  { cle: "heures", libelle: "Heures au compteur", icone: Gauge },
  { cle: "plein", libelle: "Plein", icone: Fuel },
  { cle: "bris", libelle: "Signaler un bris", icone: TriangleAlert, danger: true },
];

export function PanneauMachine({ vehicleId, points, derniereInspection }: Props) {
  const router = useRouter();
  const [volet, setVolet] = useState<Volet | null>(null);
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const [reponses, setReponses] = useState<Record<string, { ok: boolean | null; note: string }>>({});

  function fini(message: string) {
    toast.success(message);
    setVolet(null);
    setReponses({});
    router.refresh();
  }

  function inspecter(fd: FormData) {
    setErreur(null);
    start(async () => {
      const r = await inspecterAvantUsage({
        vehicleId,
        heures: nombreDe(fd.get("heures")),
        points: points.map((p) => ({ cle: p.cle, ok: reponses[p.cle]?.ok as boolean, note: reponses[p.cle]?.note ?? null })),
      });
      if (!r.ok) return setErreur(r.error ?? "Erreur");
      fini("problemes" in r && r.problemes ? "Inspection inscrite : bon de travail ouvert, la machine est en réparation." : "Inspection inscrite : tout est OK.");
    });
  }

  function releve(fd: FormData, plein: boolean) {
    setErreur(null);
    start(async () => {
      const r = await ajouterReleveCompteur({
        vehicleId,
        heures: nombreDe(fd.get("heures")),
        source: plein ? "PLEIN" : "QR",
        litres: plein ? nombreDe(fd.get("litres")) : null,
        idClient: idClient(),
      });
      if (!r.ok) return setErreur(r.error ?? "Erreur");
      fini(plein ? "Plein inscrit" : "Heures inscrites");
    });
  }

  function bris(fd: FormData) {
    setErreur(null);
    start(async () => {
      const r = await signalerBris({ vehicleId, description: String(fd.get("description") ?? "") });
      if (!r.ok) return setErreur(r.error ?? "Erreur");
      fini("Bris signalé : le bureau a une tâche, la machine est en réparation.");
    });
  }

  if (!volet) {
    return (
      <div className="space-y-3">
        {derniereInspection && (
          <p className="text-sm text-muted-foreground">
            Dernière inspection avant usage : {derniereInspection.le}{derniereInspection.par ? ` par ${derniereInspection.par}` : ""}
            {derniereInspection.probleme ? " (problème signalé)" : ""}
          </p>
        )}
        <div className="grid gap-3">
          {BOUTONS.map((b) => (
            <button
              key={b.cle}
              type="button"
              onClick={() => { setErreur(null); setVolet(b.cle); }}
              className={cn(
                "flex min-h-14 items-center gap-3 rounded-lg border bg-card px-4 text-base font-medium hover:bg-muted",
                b.danger && "border-destructive text-destructive",
              )}
            >
              <b.icone className="h-6 w-6 shrink-0" />
              {b.libelle}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const retour = (
    <Button type="button" variant="outline" className="min-h-14 flex-1" onClick={() => setVolet(null)} disabled={pending}>Retour</Button>
  );

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">{BOUTONS.find((b) => b.cle === volet)?.libelle}</h2>

      {volet === "inspection" && (
        <form action={inspecter} className="space-y-3">
          <ul className="space-y-3">
            {points.map((p) => {
              const r = reponses[p.cle] ?? { ok: null, note: "" };
              const poser = (maj: Partial<{ ok: boolean | null; note: string }>) => setReponses((x) => ({ ...x, [p.cle]: { ...r, ...maj } }));
              return (
                <li key={p.cle} className="space-y-2 rounded-lg border bg-card p-3">
                  <p className="text-base font-medium">{p.libelle}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" className="min-h-14" variant={r.ok === true ? "default" : "outline"} onClick={() => poser({ ok: true })}>OK</Button>
                    <Button type="button" className="min-h-14" variant={r.ok === false ? "destructive" : "outline"} onClick={() => poser({ ok: false })}>Problème</Button>
                  </div>
                  {r.ok === false && (
                    <Input value={r.note} onChange={(e) => poser({ note: e.target.value })} placeholder="Ce qui ne va pas" required />
                  )}
                </li>
              );
            })}
          </ul>
          <div className="space-y-1">
            <Label htmlFor="i-heures">Heures au compteur (facultatif)</Label>
            <Input id="i-heures" name="heures" inputMode="decimal" className="min-h-14 text-lg" />
          </div>
          <div className="flex gap-2">
            {retour}
            <Button type="submit" className="min-h-14 flex-1" disabled={pending || points.some((p) => reponses[p.cle]?.ok == null)}>Enregistrer</Button>
          </div>
        </form>
      )}

      {(volet === "heures" || volet === "plein") && (
        <form action={(fd) => releve(fd, volet === "plein")} className="space-y-3">
          {volet === "plein" && (
            <div className="space-y-1">
              <Label htmlFor="p-litres">Litres mis</Label>
              <Input id="p-litres" name="litres" inputMode="decimal" required className="min-h-14 text-lg" />
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="r-heures">Heures au compteur</Label>
            <Input id="r-heures" name="heures" inputMode="decimal" required className="min-h-14 text-lg" />
          </div>
          <div className="flex gap-2">
            {retour}
            <Button type="submit" className="min-h-14 flex-1" disabled={pending}>Inscrire</Button>
          </div>
        </form>
      )}

      {volet === "bris" && (
        <form action={bris} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="b-description">Qu&apos;est-ce qui est brisé ?</Label>
            <Textarea id="b-description" name="description" required rows={4} className="text-base" />
          </div>
          <p className="text-sm text-muted-foreground">La machine sera marquée « en réparation » et le bureau recevra une tâche.</p>
          <div className="flex gap-2">
            {retour}
            <Button type="submit" variant="destructive" className="min-h-14 flex-1" disabled={pending}>Signaler</Button>
          </div>
        </form>
      )}

      {erreur && <p className="text-destructive">{erreur}</p>}
    </div>
  );
}
