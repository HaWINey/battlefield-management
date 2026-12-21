"use client";
/**
 * Plan 27 — fenêtre de création / modification d'un événement d'agenda d'équipe (indisponibilité, congé,
 * réunion…). Les droits sont vérifiés côté serveur (agenda-actions.ts) ; ici on n'offre que ce qui est permis.
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format, addDays } from "date-fns";
import { CalendarOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { creerEvenementAgenda, modifierEvenementAgenda } from "@/app/(app)/planification/agenda-actions";
import { FREQUENCES_AGENDA, TYPES_EVENEMENT_AGENDA, VISIBILITES_AGENDA, typeAgenda } from "@/lib/agenda/types";
import { initiales, type DetailAgenda, type MembreEquipe } from "@/lib/planification/evenements-types";

export interface EvenementAEditer {
  /** « id|début de l'occurrence ». */
  rawId: string;
  titre: string;
  debut: Date;
  fin: Date;
  adresse: string | null;
  agenda: DetailAgenda;
}

const JOURS = ["D", "L", "M", "M", "J", "V", "S"];
const champ = "h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm";

function jour(d: Date) {
  return format(d, "yyyy-MM-dd");
}
function hm(d: Date) {
  return format(d, "HH:mm");
}

export function EvenementAgendaDialog({
  ouvert,
  onFermer,
  creation,
  edition,
  equipe,
  moi,
  peutAssignerAutres,
}: {
  ouvert: boolean;
  onFermer: () => void;
  /** Nouvel événement : plage proposée + type de départ. */
  creation?: { debut: Date; fin: Date; type?: string } | null;
  edition?: EvenementAEditer | null;
  equipe: MembreEquipe[];
  moi: string;
  peutAssignerAutres: boolean;
}) {
  const router = useRouter();
  const [type, setType] = useState("INDISPONIBLE");
  const [titre, setTitre] = useState("");
  const [journee, setJournee] = useState(false);
  const [dateDebut, setDateDebut] = useState("");
  const [dateFin, setDateFin] = useState("");
  const [heureDebut, setHeureDebut] = useState("09:00");
  const [heureFin, setHeureFin] = useState("17:00");
  const [freq, setFreq] = useState("");
  const [recJours, setRecJours] = useState<number[]>([]);
  const [recFin, setRecFin] = useState("");
  const [participants, setParticipants] = useState<string[]>([]);
  const [visibilite, setVisibilite] = useState("EQUIPE");
  const [bloque, setBloque] = useState(true);
  const [bloqueTouche, setBloqueTouche] = useState(false);
  const [adresse, setAdresse] = useState("");
  const [notes, setNotes] = useState("");
  const [portee, setPortee] = useState<"occurrence" | "serie">("occurrence");
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    if (!ouvert) return;
    if (edition) {
      const a = edition.agenda;
      setType(a.type);
      setTitre(edition.titre);
      setJournee(a.journeeEntiere);
      setDateDebut(jour(edition.debut));
      setDateFin(jour(a.journeeEntiere ? addDays(edition.fin, -1) : edition.fin));
      setHeureDebut(hm(edition.debut));
      setHeureFin(hm(edition.fin));
      setFreq(a.recFreq ?? "");
      setRecJours(a.recJours);
      setRecFin(a.recFin ?? "");
      setParticipants(a.participantIds);
      setVisibilite(a.visibilite ?? "EQUIPE");
      setBloque(a.bloqueDispos);
      setBloqueTouche(true);
      setAdresse(edition.adresse ?? "");
      setNotes(a.notes ?? "");
      setPortee(a.recFreq ? "occurrence" : "serie");
    } else if (creation) {
      const t = creation.type ?? "INDISPONIBLE";
      const longue = creation.fin.getTime() - creation.debut.getTime() >= 20 * 3600_000;
      setType(t);
      setTitre("");
      setJournee(longue || t === "CONGE");
      setDateDebut(jour(creation.debut));
      setDateFin(jour(longue ? addDays(creation.fin, -1) : creation.debut));
      setHeureDebut(longue ? "09:00" : hm(creation.debut));
      setHeureFin(longue ? "17:00" : hm(creation.fin));
      setFreq("");
      setRecJours([]);
      setRecFin("");
      setParticipants([moi]);
      setVisibilite("EQUIPE");
      setBloque(typeAgenda(t).bloque);
      setBloqueTouche(false);
      setAdresse("");
      setNotes("");
      setPortee("serie");
    }
  }, [ouvert, edition, creation, moi]);

  function choisirType(t: string) {
    setType(t);
    if (!bloqueTouche) setBloque(typeAgenda(t).bloque);
    if (t === "CONGE") setJournee(true);
  }

  async function enregistrer() {
    if (!dateDebut) return toast.error("Choisis une date.");
    const debut = journee ? new Date(`${dateDebut}T00:00:00`) : new Date(`${dateDebut}T${heureDebut}:00`);
    const fin = journee ? addDays(new Date(`${(dateFin || dateDebut)}T00:00:00`), 1) : new Date(`${dateDebut}T${heureFin}:00`);
    if (fin <= debut) return toast.error(journee ? "La date de fin précède le début." : "L'heure de fin doit suivre le début.");
    const d = {
      titre, type, debut: debut.toISOString(), fin: fin.toISOString(), journeeEntiere: journee, notes, adresse, visibilite, bloqueDispos: bloque,
      participantIds: participants, recFreq: freq || null, recJours, recFin: recFin || null,
      leadId: edition?.agenda.leadId ?? null, clientId: edition?.agenda.clientId ?? null, projectId: edition?.agenda.projectId ?? null,
    };
    setEnCours(true);
    const r = edition
      ? await modifierEvenementAgenda(edition.rawId, d, edition.agenda.recFreq ? portee : "serie", "")
      : await creerEvenementAgenda(d);
    setEnCours(false);
    if (!r.ok) return toast.error(r.error ?? "Erreur");
    toast.success(edition ? "Événement modifié" : bloque ? "Ajouté — ces heures ne seront plus proposées aux clients" : "Événement ajouté");
    onFermer();
    router.refresh();
  }

  const serieEnEdition = !!edition?.agenda.recFreq;
  const toggle = (liste: number[], j: number) => (liste.includes(j) ? liste.filter((x) => x !== j) : [...liste, j]);

  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && onFermer()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarOff className="h-4 w-4 text-primary" /> {edition ? "Modifier l'événement" : "Nouvel événement"}
          </DialogTitle>
          <DialogDescription>Indisponibilité, congé, réunion… Rien n&apos;est envoyé aux clients.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {TYPES_EVENEMENT_AGENDA.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => choisirType(t.id)}
                className={cn("rounded-full border px-2.5 py-1 text-xs transition-colors", type === t.id ? "font-medium text-white" : "text-muted-foreground hover:border-foreground/30")}
                style={type === t.id ? { background: t.couleur, borderColor: t.couleur } : undefined}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <Label htmlFor="ev-titre">Titre</Label>
            <input id="ev-titre" className={champ} value={titre} onChange={(e) => setTitre(e.target.value)} placeholder={typeAgenda(type).label} />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={journee} onChange={(e) => setJournee(e.target.checked)} /> Journée entière
          </label>

          {journee ? (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1"><Label>Du</Label><input type="date" className={champ} value={dateDebut} onChange={(e) => { setDateDebut(e.target.value); if (dateFin < e.target.value) setDateFin(e.target.value); }} /></div>
              <div className="space-y-1"><Label>Au (inclus)</Label><input type="date" className={champ} value={dateFin} min={dateDebut} onChange={(e) => setDateFin(e.target.value)} /></div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1"><Label>Date</Label><input type="date" className={champ} value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} /></div>
              <div className="space-y-1"><Label>De</Label><input type="time" step={900} className={champ} value={heureDebut} onChange={(e) => setHeureDebut(e.target.value)} /></div>
              <div className="space-y-1"><Label>À</Label><input type="time" step={900} className={champ} value={heureFin} onChange={(e) => setHeureFin(e.target.value)} /></div>
            </div>
          )}

          <div className="space-y-1">
            <Label>Répétition</Label>
            <select className={champ} value={freq} onChange={(e) => setFreq(e.target.value)} disabled={serieEnEdition && portee === "occurrence"}>
              {FREQUENCES_AGENDA.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
            {freq === "SEMAINE" && (
              <div className="flex gap-1 pt-1">
                {JOURS.map((j, i) => (
                  <button key={i} type="button" onClick={() => setRecJours(toggle(recJours, i))}
                    className={cn("h-8 w-8 rounded-full border text-xs", recJours.includes(i) ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}
                  >{j}</button>
                ))}
              </div>
            )}
            {freq && (
              <div className="flex items-center gap-2 pt-1 text-sm">
                <span className="text-muted-foreground">Jusqu&apos;au</span>
                <input type="date" className={cn(champ, "w-auto")} value={recFin} min={dateDebut} onChange={(e) => setRecFin(e.target.value)} />
                <span className="text-xs text-muted-foreground">(vide = sans fin)</span>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <Label>Qui</Label>
            {peutAssignerAutres ? (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {equipe.map((m) => {
                    const coche = participants.includes(m.id);
                    return (
                      <button key={m.id} type="button" onClick={() => setParticipants(coche ? participants.filter((p) => p !== m.id) : [...participants, m.id])}
                        className={cn("inline-flex items-center gap-1.5 rounded-full border py-1 pl-1 pr-2.5 text-xs", coche ? "border-primary bg-primary/10 font-medium" : "text-muted-foreground")}
                      >
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full text-2xs font-bold text-white" style={{ background: m.couleur }}>{initiales(m.nom)}</span>
                        {m.id === moi ? `${m.nom} (moi)` : m.nom}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground">
                  {participants.length === 0 ? "Personne de coché = TOUTE L'ÉQUIPE (ex. bureau fermé) : bloque les créneaux de tout le monde." : "Les personnes ajoutées par toi le verront marqué « Nouveau »."}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Toi seulement (le bureau peut assigner un événement à d&apos;autres).</p>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Qui peut le voir</Label>
              <select className={champ} value={visibilite} onChange={(e) => setVisibilite(e.target.value)}>
                {VISIBILITES_AGENDA.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            </div>
            <label className="flex items-start gap-2 pt-6 text-sm">
              <input type="checkbox" className="mt-0.5" checked={bloque} onChange={(e) => { setBloque(e.target.checked); setBloqueTouche(true); }} />
              <span>Bloque mes créneaux<span className="block text-xs text-muted-foreground">Pas de RDV client proposé pendant</span></span>
            </label>
          </div>

          <div className="space-y-1">
            <Label htmlFor="ev-adresse">Lieu (facultatif)</Label>
            <input id="ev-adresse" className={champ} value={adresse} onChange={(e) => setAdresse(e.target.value)} placeholder="Avec une adresse, le temps de route est compté" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ev-notes">Notes</Label>
            <textarea id="ev-notes" rows={2} className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          {serieEnEdition && (
            <div className="flex flex-wrap gap-3 rounded-md bg-muted/60 p-2 text-sm">
              <label className="flex items-center gap-1.5"><input type="radio" checked={portee === "occurrence"} onChange={() => setPortee("occurrence")} /> Cette fois-ci seulement</label>
              <label className="flex items-center gap-1.5"><input type="radio" checked={portee === "serie"} onChange={() => setPortee("serie")} /> Toute la série</label>
              {portee === "serie" && <p className="w-full text-xs text-muted-foreground">L&apos;heure et la durée s&apos;appliquent à toute la série ; son premier jour ne change pas.</p>}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onFermer}>Annuler</Button>
            <Button onClick={enregistrer} disabled={enCours}>{enCours ? "Enregistrement…" : "Enregistrer"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
