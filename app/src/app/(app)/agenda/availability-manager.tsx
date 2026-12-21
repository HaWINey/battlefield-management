"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { addAvailabilityRule, deleteAvailabilityRule } from "./actions";

const JOURS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const selectCls = "h-10 rounded-md border border-input bg-background px-3 text-sm";

type Regle = { id: string; jourSemaine: number; heureDebut: string; heureFin: string; typeRdv?: string | null; userId?: string | null };
type Membre = { id: string; nom: string; couleur: string };
type TypeSection = "tous" | "appel";

const SECTIONS: Record<TypeSection, { titre: string; aide: string; vide: string; debut: string; fin: string }> = {
  tous: {
    titre: "Disponibilités des visites",
    aide: "Plages où l'IA (texto et Messenger/Instagram) peut proposer une visite. Elles servent aussi aux appels tant qu'aucune heure d'appel n'est définie.",
    vide: "Aucune plage. Ajoutez vos disponibilités pour que l'IA propose des créneaux.",
    debut: "09:00",
    fin: "17:00",
  },
  appel: {
    titre: "Heures d'appel",
    aide: "Plages où l'IA peut proposer un appel de 15 min. Si la liste est vide, les plages des visites s'appliquent.",
    vide: "Aucune heure d'appel : les plages des visites s'appliquent.",
    debut: "12:00",
    fin: "13:00",
  },
};

function Section({ type, rules, userId }: { type: TypeSection; rules: Regle[]; userId: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const cfg = SECTIONS[type];
  const [jour, setJour] = useState(1);
  const uid = useId();
  const [debut, setDebut] = useState(cfg.debut);
  const [fin, setFin] = useState(cfg.fin);

  const add = () => start(async () => {
    setError(null);
    const r = await addAvailabilityRule(jour, debut, fin, type, userId ?? "");
    if (r.ok) router.refresh(); else setError(r.error ?? "Erreur");
  });
  const remove = (id: string) => start(async () => { await deleteAvailabilityRule(id); router.refresh(); });

  return (
    <Card>
      <CardHeader><CardTitle>{cfg.titre}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{cfg.aide}</p>
        {rules.length === 0 ? (
          <p className="text-sm text-muted-foreground">{cfg.vide}</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {[...rules].sort((a, b) => a.jourSemaine - b.jourSemaine || a.heureDebut.localeCompare(b.heureDebut)).map((r) => (
              <li key={r.id} className="flex items-center justify-between rounded-md border px-3 py-2">
                <span><strong>{JOURS[r.jourSemaine]}</strong> · {r.heureDebut} – {r.heureFin}</span>
                <button type="button" onClick={() => remove(r.id)} disabled={pending} aria-label="Retirer la plage" className="text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-2 border-t pt-3">
          <div className="space-y-1"><Label htmlFor={`${uid}-jour`}>Jour</Label>
            <select id={`${uid}-jour`} className={selectCls} value={jour} onChange={(e) => setJour(Number(e.target.value))}>
              {JOURS.map((j, i) => <option key={i} value={i}>{j}</option>)}
            </select>
          </div>
          <div className="space-y-1"><Label htmlFor={`${uid}-de`}>De</Label><Input id={`${uid}-de`} type="time" value={debut} onChange={(e) => setDebut(e.target.value)} className="w-32" /></div>
          <div className="space-y-1"><Label htmlFor={`${uid}-a`}>À</Label><Input id={`${uid}-a`} type="time" value={fin} onChange={(e) => setFin(e.target.value)} className="w-32" /></div>
          <Button onClick={add} disabled={pending} className="gap-2"><Plus className="h-4 w-4" /> Ajouter</Button>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}

/**
 * Plages de disponibilité : visites (type « tous », aussi utilisées par les appels par défaut) et heures d'appel.
 * Plan 27 : un horaire par personne (remplace celui de l'entreprise pour elle) ; « Entreprise » = horaire commun.
 */
export function AvailabilityManager({ rules, equipe = [] }: { rules: Regle[]; equipe?: Membre[] }) {
  const [qui, setQui] = useState<string>("");
  const userId = qui || null;
  const miennes = rules.filter((r) => (r.userId ?? null) === userId);
  const visites = miennes.filter((r) => !r.typeRdv || r.typeRdv === "tous" || r.typeRdv === "visite");
  const appels = miennes.filter((r) => r.typeRdv === "appel");
  const membre = equipe.find((m) => m.id === qui);
  return (
    <div className="space-y-6">
      {equipe.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {[{ id: "", nom: "Entreprise", couleur: "#64748b" }, ...equipe].map((m) => {
              const n = rules.filter((r) => (r.userId ?? "") === m.id).length;
              return (
                <button key={m.id || "entreprise"} type="button" onClick={() => setQui(m.id)}
                  className={`rounded-full border px-3 py-1 text-sm ${qui === m.id ? "border-primary bg-primary/10 font-medium text-primary" : "text-muted-foreground"}`}
                >
                  {m.nom}{m.id && n ? ` · ${n}` : ""}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {membre
              ? miennes.length
                ? `Horaire propre à ${membre.nom} : il remplace celui de l'entreprise pour les RDV qui lui sont assignés.`
                : `${membre.nom} n'a pas d'horaire à lui : celui de l'entreprise s'applique. Ajoute une plage pour lui en créer un.`
              : "Horaire de l'entreprise : sert à tout le monde, sauf aux personnes qui ont leur propre horaire."}
          </p>
        </div>
      )}
      <Section key={`tous-${qui}`} type="tous" rules={visites} userId={userId} />
      <Section key={`appel-${qui}`} type="appel" rules={appels} userId={userId} />
      <p className="text-xs text-muted-foreground">
        Jamais le jour même. Chaque rendez-vous déjà planifié (CRM ou Google Agenda) bloque aussi 30 min avant et 30 min après.
      </p>
    </div>
  );
}
