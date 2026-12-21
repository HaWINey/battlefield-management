"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ReglagesUrgence } from "@/lib/flotte/accident-reglages";
import { enregistrerReglagesUrgence } from "./actions";

type Contact = ReglagesUrgence["contactsUrgence"][number];
type Etape = ReglagesUrgence["marcheRoute"][number];
type Suivi = ReglagesUrgence["suiviCnesst"][number];
type Lien = ReglagesUrgence["liensCnesst"][number];

const NB_CONTACTS = 2;

/** Formulaire des réglages d'urgence et CNESST : un seul bouton Enregistrer (action sst.urgence.reglages). */
export function FormulaireReglagesUrgence({ initial }: { initial: ReglagesUrgence }) {
  const [contacts, setContacts] = useState<Contact[]>(() =>
    Array.from({ length: NB_CONTACTS }, (_, i) => initial.contactsUrgence[i] ?? { nom: "", telephone: "" }),
  );
  const [route, setRoute] = useState<Etape[]>(initial.marcheRoute);
  const [travail, setTravail] = useState<Etape[]>(initial.marcheTravail);
  const [seuil, setSeuil] = useState(initial.seuilDommagesCnesst == null ? "" : String(initial.seuilDommagesCnesst));
  const [suivi, setSuivi] = useState<Suivi[]>(initial.suiviCnesst);
  const [liens, setLiens] = useState<Lien[]>(initial.liensCnesst);
  const [enCours, demarrer] = useTransition();

  const enregistrer = () =>
    demarrer(async () => {
      const r = await enregistrerReglagesUrgence({
        contactsUrgence: contacts,
        marcheRoute: route,
        marcheTravail: travail,
        seuilDommagesCnesst: seuil.trim() === "" ? null : Number(seuil.replace(/\s/g, "").replace(",", ".")),
        suiviCnesst: suivi,
        liensCnesst: liens,
      });
      if (r.ok) toast.success("Réglages enregistrés.");
      else toast.error(r.error ?? "Enregistrement impossible.");
    });

  return (
    <div className="max-w-3xl space-y-6">
      <section className="space-y-3 rounded-lg border bg-card p-4">
        <div>
          <h2 className="text-base font-semibold">Contacts d&apos;urgence</h2>
          <p className="text-sm text-muted-foreground">
            Affichés sur la page En cas d&apos;urgence des employés, et avisés par texto dès qu&apos;un accident de véhicule est soumis (sans aucun détail de blessure).
          </p>
        </div>
        {contacts.map((c, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Contact {i + 1} : nom</Label>
              <Input value={c.nom} onChange={(e) => setContacts(contacts.map((x, j) => (j === i ? { ...x, nom: e.target.value } : x)))} />
            </div>
            <div className="space-y-1">
              <Label>Cellulaire</Label>
              <Input type="tel" inputMode="tel" placeholder="418 555-1234" value={c.telephone} onChange={(e) => setContacts(contacts.map((x, j) => (j === i ? { ...x, telephone: e.target.value } : x)))} />
            </div>
          </div>
        ))}
      </section>

      <EditeurEtapes titre="Marche à suivre : accident de la route" etapes={route} onChange={setRoute} />
      <EditeurEtapes titre="Marche à suivre : accident du travail" etapes={travail} onChange={setTravail} />

      <section className="space-y-4 rounded-lg border bg-card p-4">
        <h2 className="text-base font-semibold">CNESST</h2>
        <div className="max-w-xs space-y-1">
          <Label>Seuil des dommages matériels importants ($)</Label>
          <Input inputMode="decimal" value={seuil} onChange={(e) => setSeuil(e.target.value)} placeholder="À saisir (indexé chaque année)" />
          <p className="text-xs text-muted-foreground">Montant publié par la CNESST. Laisser vide tant qu&apos;il n&apos;est pas connu.</p>
        </div>
        <div className="space-y-2">
          <Label>Liste de suivi par événement</Label>
          {suivi.map((s, i) => (
            <div key={s.cle + i} className="flex gap-2">
              <Input value={s.libelle} onChange={(e) => setSuivi(suivi.map((x, j) => (j === i ? { ...x, libelle: e.target.value } : x)))} />
              <Deplacer i={i} n={suivi.length} onMove={(a, b) => setSuivi(echanger(suivi, a, b))} />
              <Button type="button" variant="ghost" size="icon" aria-label="Retirer" onClick={() => setSuivi(suivi.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setSuivi([...suivi, { cle: "", libelle: "" }])}><Plus /> Ajouter un élément</Button>
        </div>
        <div className="space-y-2">
          <Label>Liens utiles</Label>
          {liens.map((l, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
              <Input placeholder="Libellé" value={l.libelle} onChange={(e) => setLiens(liens.map((x, j) => (j === i ? { ...x, libelle: e.target.value } : x)))} />
              <Input placeholder="https://" value={l.url} onChange={(e) => setLiens(liens.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
              <Button type="button" variant="ghost" size="icon" aria-label="Retirer" onClick={() => setLiens(liens.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setLiens([...liens, { libelle: "", url: "" }])}><Plus /> Ajouter un lien</Button>
        </div>
      </section>

      <Button type="button" onClick={enregistrer} disabled={enCours}>{enCours ? "Enregistrement…" : "Enregistrer"}</Button>
    </div>
  );
}

function echanger<T>(liste: T[], a: number, b: number): T[] {
  if (b < 0 || b >= liste.length) return liste;
  const copie = [...liste];
  [copie[a], copie[b]] = [copie[b], copie[a]];
  return copie;
}

function Deplacer({ i, n, onMove }: { i: number; n: number; onMove: (a: number, b: number) => void }) {
  return (
    <div className="flex">
      <Button type="button" variant="ghost" size="icon" aria-label="Monter" disabled={i === 0} onClick={() => onMove(i, i - 1)}><ArrowUp /></Button>
      <Button type="button" variant="ghost" size="icon" aria-label="Descendre" disabled={i === n - 1} onClick={() => onMove(i, i + 1)}><ArrowDown /></Button>
    </div>
  );
}

function EditeurEtapes({ titre, etapes, onChange }: { titre: string; etapes: Etape[]; onChange: (e: Etape[]) => void }) {
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <h2 className="text-base font-semibold">{titre}</h2>
      {etapes.map((e, i) => (
        <div key={i} className="space-y-2 rounded-md border p-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-muted-foreground">{i + 1}.</span>
            <Input value={e.titre} placeholder="Titre de l'étape" onChange={(ev) => onChange(etapes.map((x, j) => (j === i ? { ...x, titre: ev.target.value } : x)))} />
            <Deplacer i={i} n={etapes.length} onMove={(a, b) => onChange(echanger(etapes, a, b))} />
            <Button type="button" variant="ghost" size="icon" aria-label="Retirer" onClick={() => onChange(etapes.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
          <Textarea rows={2} value={e.texte} placeholder="Ce qu'il faut faire" onChange={(ev) => onChange(etapes.map((x, j) => (j === i ? { ...x, texte: ev.target.value } : x)))} />
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...etapes, { titre: "", texte: "" }])}><Plus /> Ajouter une étape</Button>
    </section>
  );
}
