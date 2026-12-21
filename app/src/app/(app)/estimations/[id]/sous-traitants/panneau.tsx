"use client";

import { confirmer } from "@/components/ui/confirmation";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Eye, Paperclip, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { DemandeExistante, Preparation } from "@/lib/sous-traitants/prix-projet";
import { apercuPrixSousTraitants, envoyerPrixSousTraitants, noterPrixSousTraitant, revoquerLien3dSousTraitants, utiliserPrixSousTraitant } from "./actions";

const STATUT: Record<string, { libelle: string; variante: "default" | "secondary" | "outline" | "destructive" }> = {
  ENVOYEE: { libelle: "En attente", variante: "outline" },
  REPONDUE: { libelle: "Prix reçu", variante: "default" },
  REFUSEE: { libelle: "Pas disponible", variante: "secondary" },
};
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("fr-CA", { day: "numeric", month: "short", timeZone: "America/Toronto" }) : "—");
const argent = (n: number) => `${n.toLocaleString("fr-CA", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} $`;

type Groupe = Preparation["groupes"][number];

/** Une spécialité : sous-traitants à cocher, devis technique modifiable, aperçu exact, envoi. */
function CarteSpecialite({ prep, g }: { prep: Preparation; g: Groupe }) {
  const router = useRouter();
  const [coches, setCoches] = useState<string[]>([]);
  const [devis, setDevis] = useState(g.devis);
  const [delai, setDelai] = useState("");
  const [secteur, setSecteur] = useState(prep.secteur ?? "");
  const [apercu, setApercu] = useState<{ sujet: string; html: string; a: string[] } | null>(null);
  // lien 3D anonyme (H1) : joint par défaut quand il y a un configurateur sans info du client
  const c3d = prep.conception3d;
  const [avec3d, setAvec3d] = useState(!!c3d && !c3d.fuites.length);
  const [pending, start] = useTransition();
  const entree = () => ({ estimateId: prep.estimateId, specialite: g.specialite, sousTraitantIds: coches, devis, delaiSouhaite: delai, secteur, photoIds: null, renduIds: null, sans3d: !avec3d });
  const basculer = (id: string) => { setApercu(null); setCoches((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])); };
  const jamais = g.sousTraitants.filter((s) => coches.includes(s.id) && s.jamaisContacte);

  const voir = () => start(async () => {
    const r = await apercuPrixSousTraitants(entree());
    if (!r.ok || !r.html) { toast.error(r.error ?? "Aperçu impossible"); return; }
    setApercu({ sujet: r.sujet!, html: r.html, a: r.a ?? [] });
  });
  const envoyer = () => start(async () => {
    const r = await envoyerPrixSousTraitants(entree());
    if (!r.ok) { toast.error(r.error ?? "Envoi impossible"); return; }
    toast.success(`Demande ${r.ref} : ${r.envois} courriel(s) planifié(s) (heures ouvrables)`);
    setApercu(null);
    setCoches([]);
    router.refresh();
  });

  return (
    <Card data-specialite={g.specialite}>
      <CardHeader className="pb-2"><CardTitle className="text-base">{g.specialite}</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        <ul className="space-y-1">
          {g.travaux.map((t, i) => (
            <li key={i}>
              <span className="font-medium">{t.libelle}</span>{t.details.length > 0 && <span className="text-muted-foreground"> — {t.details.join(" · ")}</span>}
              {t.materiaux.length > 0 && <span className="block pl-4 text-xs text-muted-foreground">{t.materiaux.join(" · ")}</span>}
            </li>
          ))}
        </ul>

        <div className="space-y-1">
          <p className="font-medium">À qui écrire</p>
          {g.sousTraitants.length === 0 && <p className="text-xs text-muted-foreground">Aucun sous-traitant de cette spécialité dans la liste. Ajoutez-en dans Sous-traitants.</p>}
          <div className="grid gap-1 sm:grid-cols-2">
            {g.sousTraitants.map((s) => (
              <label key={s.id} className={`flex items-start gap-2 rounded-md border px-2 py-1 ${s.bloque ? "opacity-50" : "cursor-pointer"} ${coches.includes(s.id) ? "border-primary bg-primary/5" : ""}`}>
                <input type="checkbox" className="mt-1" disabled={!!s.bloque || pending} checked={coches.includes(s.id)} onChange={() => basculer(s.id)} />
                <span>
                  {s.nom}
                  <span className="block text-xs text-muted-foreground">
                    {[s.ville, s.statut === "ACTIF" ? "actif" : null, s.aDejaRepondu ? "a déjà répondu" : null, s.jamaisContacte ? "jamais contacté" : null, s.bloque].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {jamais.length > 0 && (
            <p className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3.5 w-3.5" /> Jamais contacté : {jamais.map((s) => s.nom).join(", ")}. Ce sera notre premier courriel.</p>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Secteur montré (ville ou quartier)</Label>
            <Input value={secteur} onChange={(e) => { setSecteur(e.target.value); setApercu(null); }} placeholder="ex. Charlesbourg" maxLength={80} />
          </div>
          <div className="space-y-1">
            <Label>Délai souhaité</Label>
            <Input value={delai} onChange={(e) => { setDelai(e.target.value); setApercu(null); }} placeholder="ex. réponse d'ici vendredi, travaux en janvier" maxLength={200} />
          </div>
        </div>
        <div className="space-y-1">
          <Label>Devis technique (ce que le sous-traitant doit faire)</Label>
          <Textarea value={devis} onChange={(e) => { setDevis(e.target.value); setApercu(null); }} rows={8} className="font-mono text-xs" />
          <p className="text-xs text-muted-foreground">Jamais de nom, téléphone, courriel ni adresse du client : l&apos;envoi est refusé s&apos;il en trouve.</p>
        </div>

        {c3d && (
          <div className="space-y-1 rounded-md border p-2" data-conception-3d>
            <label className={`flex items-start gap-2 ${c3d.fuites.length ? "opacity-60" : "cursor-pointer"}`}>
              <input type="checkbox" className="mt-1" disabled={pending || !!c3d.fuites.length} checked={avec3d} onChange={(e) => { setAvec3d(e.target.checked); setApercu(null); }} />
              <span>
                Joindre la 3D en lecture seule (version {c3d.version}{c3d.versionSignee === c3d.version ? ", signée" : ""}), titre montré : « {c3d.titre} »
                <span className="block text-xs text-muted-foreground">Configurateur « {c3d.titreInterne} ». Vues, plan coté, armoires qui s&apos;ouvrent ; aucun nom, note ni choix du client. Lien propre à chaque sous-traitant, expire avec la demande.</span>
              </span>
            </label>
            {c3d.fuites.length > 0 && <p className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="h-3.5 w-3.5" /> La scène contient des infos du client ({c3d.fuites.join(", ")}) : corrigez les titres de la scène pour joindre la 3D.</p>}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!coches.length || pending || !!prep.blocage || prep.verrouillee} onClick={voir}><Eye className="mr-1 h-4 w-4" /> Aperçu du courriel</Button>
          <Button size="sm" disabled={!apercu || pending} onClick={envoyer}><Send className="mr-1 h-4 w-4" /> Envoyer à {coches.length} sous-traitant(s)</Button>
        </div>
        {apercu && (
          <div className="space-y-1 rounded-md border p-2">
            <p className="text-xs text-muted-foreground">À : {apercu.a.join(", ")}</p>
            <p className="text-xs font-medium">Sujet : {apercu.sujet}</p>
            <div className="max-h-96 overflow-auto rounded border bg-white p-2 text-sm text-black" dangerouslySetInnerHTML={{ __html: apercu.html }} />
            <p className="text-xs text-muted-foreground">Chaque sous-traitant reçoit son propre lien vers la page du projet. Relance unique après 3 jours ouvrables sans réponse.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Lien 3D anonyme d'une demande (H1) : version montrée, « Couper le lien 3D ». */
function Lien3dDemande({ demandeId, c }: { demandeId: string; c: { version: number; revoqueLe: string | null } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (c.revoqueLe) return <p className="text-xs text-muted-foreground">Lien 3D (version {c.version}) coupé le {date(c.revoqueLe)}.</p>;
  return (
    <p className="text-xs text-muted-foreground">
      Lien 3D en lecture seule : version {c.version}.{" "}
      <button type="button" className="underline disabled:opacity-50" disabled={pending} onClick={() => start(async () => {
        if (!(await confirmer("Couper le lien 3D pour tous les sous-traitants de cette demande ?"))) return;
        const r = await revoquerLien3dSousTraitants(demandeId);
        if (!r.ok) { toast.error(r.error ?? "Impossible"); return; }
        toast.success("Lien 3D coupé");
        router.refresh();
      })}>Couper le lien 3D</button>
    </p>
  );
}

/** Une ligne de réponse : prix, saisie à la main, « Utiliser ce prix ». */
function LigneReponse({ r, verrouillee }: { r: DemandeExistante["reponses"][number]; verrouillee: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [saisie, setSaisie] = useState(r.montant === null ? "" : String(r.montant));
  const s = STATUT[r.statut] ?? { libelle: r.statut, variante: "outline" as const };
  const noter = (statut: "REPONDUE" | "REFUSEE") => start(async () => {
    const montant = Number(saisie.replace(/\s/g, "").replace(",", "."));
    const res = await noterPrixSousTraitant(r.id, { montant: statut === "REFUSEE" ? null : montant, statut });
    if (!res.ok) { toast.error(res.error ?? "Erreur"); return; }
    toast.success(statut === "REFUSEE" ? "Noté : pas disponible" : "Prix noté");
    router.refresh();
  });
  const utiliser = () => start(async () => {
    const res = await utiliserPrixSousTraitant(r.id, null);
    if (!res.ok) { toast.error(res.error ?? "Erreur"); return; }
    toast.success(`Prix posé sur : ${(res.options ?? []).join(", ")}`);
    if (res.avertissement) toast.warning(res.avertissement);
    router.refresh();
  });
  return (
    <tr className="border-t align-top" data-reponse={r.id}>
      <td className="py-2 pr-2">
        {r.sousTraitantNom}
        <span className="block text-xs text-muted-foreground">envoyé {date(r.envoyeAt)}{r.relanceAt ? ` · relancé ${date(r.relanceAt)}` : ""}{r.reponduAt ? ` · répondu ${date(r.reponduAt)}` : ""}</span>
      </td>
      <td className="py-2 pr-2"><Badge variant={s.variante}>{s.libelle}</Badge>{r.utiliseAt && <span className="ml-1 inline-flex items-center gap-0.5 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" /> utilisé</span>}</td>
      <td className="py-2 pr-2">
        {r.montant !== null ? <span className="font-medium">{argent(r.montant)}</span> : <span className="text-muted-foreground">—</span>}
        {r.delai && <span className="block text-xs text-muted-foreground">{r.delai}</span>}
        {r.conditions && <span className="block text-xs text-muted-foreground">{r.conditions}</span>}
        {r.note && <span className="block max-w-md whitespace-pre-wrap text-xs text-muted-foreground">{r.note.slice(0, 400)}</span>}
        {r.pieces.map((p) => <a key={p.fichier} href={`/api/files-raw/${encodeURIComponent(p.fichier)}`} className="flex items-center gap-1 text-xs text-primary underline" target="_blank" rel="noreferrer"><Paperclip className="h-3 w-3" />{p.nom}</a>)}
      </td>
      <td className="py-2">
        <div className="flex flex-wrap items-center gap-1">
          <Input value={saisie} onChange={(e) => setSaisie(e.target.value)} className="h-7 w-24 text-xs" inputMode="decimal" placeholder="montant" aria-label="Montant reçu" />
          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={pending || !saisie} onClick={() => noter("REPONDUE")}>Noter</Button>
          {r.statut === "ENVOYEE" && <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={pending} onClick={() => noter("REFUSEE")}>Pas dispo</Button>}
          {r.statut === "REPONDUE" && r.montant !== null && <Button size="sm" className="h-7 text-xs" disabled={pending || verrouillee} onClick={utiliser}>Utiliser ce prix</Button>}
        </div>
      </td>
    </tr>
  );
}

export function PanneauPrixSousTraitants({ prep }: { prep: Preparation }) {
  return (
    <div className="space-y-4">
      {prep.blocage && <p className="rounded-md border border-warning-bord bg-warning-doux p-3 text-sm">{prep.blocage}</p>}
      {prep.verrouillee && <p className="rounded-md border p-3 text-sm">Estimation verrouillée (soumission envoyée) : on ne peut plus y poser de prix. Créez une nouvelle version.</p>}

      {prep.demandes.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Prix reçus</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {prep.demandes.map((d) => (
              <div key={d.id} className="space-y-1">
                <p className="text-sm font-medium">{d.specialite} <span className="text-xs font-normal text-muted-foreground">· réf. {d.ref} · {date(d.createdAt)}{d.secteur ? ` · ${d.secteur}` : ""}</span></p>
                {d.conception3d && <Lien3dDemande demandeId={d.id} c={d.conception3d} />}
                {d.conception3d && /armoire|[ée]b[ée]niste/i.test(d.specialite) && (
                  <p className="text-xs text-muted-foreground" data-export-ebeniste>
                    Liste des caissons à joindre (secteur seulement) :{" "}
                    <a className="underline" target="_blank" rel="noreferrer" href={`/api/configurateurs/${d.conception3d.configurateurId}/caissons?format=pdf&variante=anonyme&version=${d.conception3d.version}${d.secteur ? `&secteur=${encodeURIComponent(d.secteur)}` : ""}`}>PDF</a>{" · "}
                    <a className="underline" href={`/api/configurateurs/${d.conception3d.configurateurId}/caissons?format=csv&variante=anonyme&version=${d.conception3d.version}${d.secteur ? `&secteur=${encodeURIComponent(d.secteur)}` : ""}`}>CSV</a>
                  </p>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm"><tbody>{d.reponses.map((r) => <LigneReponse key={r.id} r={r} verrouillee={prep.verrouillee} />)}</tbody></table>
                </div>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">« Utiliser ce prix » pose le coût du sous-traitant sur les options qui ont ces travaux (markup appliqué) et recalcule. Rien n&apos;est appliqué tout seul.</p>
          </CardContent>
        </Card>
      )}

      {prep.groupes.length === 0 ? (
        <p className="rounded-md border p-3 text-sm text-muted-foreground">Aucun travail de cette estimation ne se confie à un sous-traitant (démolition, temps, travaux extérieurs de l&apos;équipe…).</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Montré au sous-traitant : {prep.photos.length} photo(s) de la pièce, {prep.rendus.length} image(s) du résultat visé, les mesures des fiches et le devis ci-dessous.
          </p>
          {prep.groupes.map((g) => <CarteSpecialite key={g.specialite} prep={prep} g={g} />)}
        </>
      )}
    </div>
  );
}
