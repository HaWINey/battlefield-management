"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Phone, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  CAS_GRAVES, LIBELLE_CAS_GRAVE, LIBELLE_SUITE_SST, LIBELLE_TYPE_SST, MESSAGE_ECRAN_GRAVE, SUITES_SST, TELEPHONE_CNESST, TEL_CNESST, TYPES_SST,
  estAccidentGrave, libelleDommages, type CasGrave,
} from "@/lib/sst/regles";
import { sstAlerteGrave, sstDeclarer, sstModifier } from "./actions";

export interface ValeursSst {
  type: string;
  date: string;
  heure: string;
  pourAutre: boolean;
  travailleurUserId: string;
  travailleurNom: string;
  poste: string;
  projectId: string;
  lieu: string;
  description: string;
  blessure: string;
  premiersSecours: string;
  secouristeNom: string;
  suite: string;
  transportPar: string;
  temoin: string;
  arretTravail: boolean;
  casGraves: string[];
  accidentId: string;
}

interface Props {
  /** Modification d'une entrée non signée. */
  id?: string;
  initial: ValeursSst;
  membres: { id: string; nom: string }[];
  projets: { id: string; name: string }[];
  contacts: { nom: string; telephone: string }[];
  seuilDommages: number | null;
  /** Chemin de retour après l'enregistrement (défaut : la fiche sur le téléphone). */
  retour?: (id: string) => string;
}

const telDe = (t: string) => `tel:${t.replace(/[^\d+]/g, "")}`;

/** Écran plein rouge d'un accident grave : appels en un toucher. Portail dans <body> (parent animé). */
function EcranGrave({ contacts, fermer }: { contacts: Props["contacts"]; fermer: () => void }) {
  const [monte, setMonte] = useState(false);
  useEffect(() => setMonte(true), []);
  if (!monte) return null;
  return createPortal(
    <div role="alertdialog" aria-modal="true" aria-labelledby="sst-grave-titre" className="fixed inset-0 z-[200] flex flex-col overflow-y-auto bg-destructive p-6 text-white">
      <div className="mx-auto w-full max-w-md space-y-5">
        <TriangleAlert className="h-14 w-14" aria-hidden />
        <h2 id="sst-grave-titre" className="text-2xl font-bold leading-tight">Accident grave</h2>
        <p className="text-lg font-medium leading-snug">{MESSAGE_ECRAN_GRAVE}</p>
        <a href={`tel:${TEL_CNESST}`} className="flex h-16 items-center justify-center gap-3 rounded-2xl bg-white text-lg font-bold text-destructive">
          <Phone className="h-6 w-6" aria-hidden /> CNESST {TELEPHONE_CNESST}
        </a>
        {contacts.map((c) => (
          <a key={c.telephone} href={telDe(c.telephone)} className="flex h-16 items-center justify-center gap-3 rounded-2xl border-2 border-white text-lg font-semibold">
            <Phone className="h-6 w-6" aria-hidden /> {c.nom} {c.telephone}
          </a>
        ))}
        {contacts.length === 0 ? <p className="text-sm opacity-90">Aucun contact d'urgence n'est saisi : l'administrateur doit les ajouter dans les réglages.</p> : null}
        <p className="text-sm opacity-90">Les administrateurs ont été avisés.</p>
        <button type="button" onClick={fermer} className="h-14 w-full rounded-2xl bg-destructive text-base font-semibold">
          J'ai appelé, je continue le formulaire
        </button>
      </div>
    </div>,
    document.body,
  );
}

function Choix<T extends string>({ valeurs, libelles, actif, onChange }: { valeurs: readonly T[]; libelles: Record<T, string>; actif: string; onChange: (v: T) => void }) {
  return (
    <div className="grid gap-2">
      {valeurs.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={actif === v}
          className={`min-h-14 rounded-xl border-2 px-4 text-left text-base font-medium ${actif === v ? "border-primary bg-primary/10" : "border-input"}`}
        >
          {libelles[v]}
        </button>
      ))}
    </div>
  );
}

const Champ = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="block space-y-1">
    <span className="text-sm font-medium">{label}</span>
    {children}
  </label>
);

export function FormulaireSst({ id, initial, membres, projets, contacts, seuilDommages, retour }: Props) {
  const router = useRouter();
  const [v, setV] = useState<ValeursSst>(initial);
  const [ecranGrave, setEcranGrave] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const alerteEnvoyee = useRef(false);
  const maj = <K extends keyof ValeursSst>(k: K, val: ValeursSst[K]) => setV((x) => ({ ...x, [k]: val }));
  const blessure = v.type === "ACCIDENT" || v.type === "MALAISE";

  function basculerCas(c: CasGrave) {
    const avant = estAccidentGrave(v.casGraves);
    const cas = v.casGraves.includes(c) ? v.casGraves.filter((x) => x !== c) : [...v.casGraves, c];
    maj("casGraves", cas);
    if (!avant && estAccidentGrave(cas)) {
      setEcranGrave(true);
      if (!alerteEnvoyee.current) {
        alerteEnvoyee.current = true;
        void sstAlerteGrave(cas).catch(() => {
          alerteEnvoyee.current = false;
        });
      }
    }
  }

  function enregistrer() {
    setErreur(null);
    const champs: Record<string, unknown> = {
      ...v,
      travailleurUserId: v.pourAutre ? v.travailleurUserId || null : null,
      travailleurNom: v.pourAutre ? (v.travailleurUserId ? membres.find((m) => m.id === v.travailleurUserId)?.nom : v.travailleurNom) : null,
    };
    demarrer(async () => {
      const r: { ok: boolean; error?: string; id?: string } = id ? await sstModifier(id, champs) : await sstDeclarer(champs, alerteEnvoyee.current);
      if (!r.ok) {
        setErreur(r.error ?? "Erreur");
        return;
      }
      const cible = r.id ?? id ?? "";
      router.push(retour ? retour(cible) : `/m/sst/${cible}`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      {ecranGrave ? <EcranGrave contacts={contacts} fermer={() => setEcranGrave(false)} /> : null}

      <section className="space-y-2">
        <h2 className="text-base font-semibold">Qu'est-ce qui s'est passé ?</h2>
        <Choix valeurs={TYPES_SST} libelles={LIBELLE_TYPE_SST} actif={v.type} onChange={(t) => maj("type", t)} />
      </section>

      <div className="grid grid-cols-2 gap-3">
        <Champ label="Date">
          <Input type="date" className="h-12 text-base" value={v.date} onChange={(e) => maj("date", e.target.value)} />
        </Champ>
        <Champ label="Heure">
          <Input type="time" className="h-12 text-base" value={v.heure} onChange={(e) => maj("heure", e.target.value)} />
        </Champ>
      </div>

      <section className="space-y-2">
        <label className="flex min-h-12 items-center gap-3 text-base">
          <input type="checkbox" className="h-6 w-6" checked={v.pourAutre} onChange={(e) => maj("pourAutre", e.target.checked)} />
          C'est arrivé à quelqu'un d'autre
        </label>
        {v.pourAutre ? (
          <div className="space-y-2">
            <Champ label="Travailleur">
              <select className="h-12 w-full rounded-md border bg-background px-3 text-base" value={v.travailleurUserId} onChange={(e) => maj("travailleurUserId", e.target.value)}>
                <option value="">Pas de compte (écrire le nom)</option>
                {membres.map((m) => (
                  <option key={m.id} value={m.id}>{m.nom}</option>
                ))}
              </select>
            </Champ>
            {!v.travailleurUserId ? (
              <Champ label="Nom du travailleur">
                <Input className="h-12 text-base" value={v.travailleurNom} onChange={(e) => maj("travailleurNom", e.target.value)} />
              </Champ>
            ) : null}
          </div>
        ) : null}
        <Champ label="Poste ou métier">
          <Input className="h-12 text-base" value={v.poste} onChange={(e) => maj("poste", e.target.value)} />
        </Champ>
      </section>

      <Champ label="Chantier">
        <select className="h-12 w-full rounded-md border bg-background px-3 text-base" value={v.projectId} onChange={(e) => maj("projectId", e.target.value)}>
          <option value="">Aucun ou autre</option>
          {projets.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </Champ>
      <Champ label="Lieu précis">
        <Input className="h-12 text-base" value={v.lieu} onChange={(e) => maj("lieu", e.target.value)} />
      </Champ>
      <Champ label="Décris ce qui s'est passé">
        <Textarea rows={4} className="text-base" value={v.description} onChange={(e) => maj("description", e.target.value)} />
      </Champ>

      {blessure ? (
        <section className="space-y-3">
          <Champ label="Blessure (partie du corps, type)">
            <Textarea rows={2} className="text-base" value={v.blessure} onChange={(e) => maj("blessure", e.target.value)} />
          </Champ>
          <Champ label="Premiers secours donnés">
            <Textarea rows={2} className="text-base" value={v.premiersSecours} onChange={(e) => maj("premiersSecours", e.target.value)} />
          </Champ>
          <Champ label="Secouriste">
            <Input className="h-12 text-base" value={v.secouristeNom} onChange={(e) => maj("secouristeNom", e.target.value)} />
          </Champ>
          <div className="space-y-2">
            <span className="text-sm font-medium">Ensuite</span>
            <Choix valeurs={SUITES_SST} libelles={LIBELLE_SUITE_SST} actif={v.suite} onChange={(s) => maj("suite", s)} />
          </div>
          {v.suite === "CLINIQUE_HOPITAL" ? (
            <Champ label="Transporté par">
              <Input className="h-12 text-base" value={v.transportPar} onChange={(e) => maj("transportPar", e.target.value)} />
            </Champ>
          ) : null}
          <label className="flex min-h-12 items-center gap-3 text-base">
            <input type="checkbox" className="h-6 w-6" checked={v.arretTravail} onChange={(e) => maj("arretTravail", e.target.checked)} />
            Arrêt de travail
          </label>
        </section>
      ) : null}

      <Champ label="Témoin(s)">
        <Input className="h-12 text-base" value={v.temoin} onChange={(e) => maj("temoin", e.target.value)} />
      </Champ>

      <section className="space-y-2 rounded-xl border-2 border-destructive/50 p-3">
        <h2 className="text-base font-semibold text-destructive">Accident grave ?</h2>
        <p className="text-sm text-muted-foreground">Coche si c'est le cas : la CNESST doit être appelée tout de suite.</p>
        {CAS_GRAVES.map((c) => (
          <label key={c} className="flex min-h-12 items-center gap-3 text-base">
            <input type="checkbox" className="h-6 w-6 shrink-0" checked={v.casGraves.includes(c)} onChange={() => basculerCas(c)} />
            {c === "DOMMAGES" ? libelleDommages(seuilDommages) : LIBELLE_CAS_GRAVE[c]}
          </label>
        ))}
        {estAccidentGrave(v.casGraves) && !ecranGrave ? (
          <button type="button" onClick={() => setEcranGrave(true)} className="h-12 w-full rounded-xl bg-destructive font-semibold text-white">
            Revoir les numéros à appeler
          </button>
        ) : null}
      </section>

      {erreur ? <p role="alert" className="text-sm font-medium text-destructive">{erreur}</p> : null}
      <Button type="button" size="lg" className="h-14 w-full text-base" disabled={enCours} onClick={enregistrer}>
        {enCours ? "Enregistrement…" : id ? "Enregistrer les changements" : "Inscrire au registre"}
      </Button>
    </div>
  );
}
