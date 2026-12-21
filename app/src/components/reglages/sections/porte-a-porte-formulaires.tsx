"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.7, T2.13, T3.7) — formulaires de l'onglet Réglages → Porte-à-porte.
 * Chaque bloc s'enregistre seul (actions pap.reglages.*, pap.vendeurs.taux, pap.villes.*).
 */
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ajouterVillePap, bloquerVillePap, confirmerVillePap, enregistrerReglagesPap, enregistrerTauxVendeur, modifierVillePap } from "@/server/pap/reglages";
import { confirmer } from "@/components/ui/confirmation";

const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const LIBELLES_PURGE: Record<string, string> = {
  pasLa: "Cognages « Pas là »",
  refus: "« Pas intéressé » (puis porte neutre)",
  positions: "Positions GPS des vendeurs",
  prospect: "Prospect sans suite (nom, téléphone)",
  notes: "Notes de cognage",
};

function useEnvoi() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const envoyer = (f: () => Promise<{ ok: boolean; error?: string }>, succes = "Enregistré.") =>
    start(async () => {
      setMessage(null);
      const r = await f();
      setMessage(r.ok ? { ok: true, texte: succes } : { ok: false, texte: r.error ?? "Erreur" });
      if (r.ok) router.refresh();
    });
  return { pending, message, envoyer };
}

function Message({ m }: { m: { ok: boolean; texte: string } | null }) {
  if (!m) return null;
  return <p role="status" className={m.ok ? "text-sm text-muted-foreground" : "text-sm text-destructive"}>{m.texte}</p>;
}

export interface ValeursReglagesPap {
  tauxPourcent: number;
  aideMemoire: string;
  estimateurs: string[];
  purge: Record<string, number>;
}

export function FormulaireReglagesPap({ valeurs, personnes }: { valeurs: ValeursReglagesPap; personnes: { id: string; nom: string }[] }) {
  const { pending, message, envoyer } = useEnvoi();
  const [taux, setTaux] = useState(String(valeurs.tauxPourcent));
  const [estimateurs, setEstimateurs] = useState<string[]>(valeurs.estimateurs);
  const [aide, setAide] = useState(valeurs.aideMemoire);
  const [purge, setPurge] = useState<Record<string, string>>(Object.fromEntries(Object.entries(valeurs.purge).map(([k, v]) => [k, String(v)])));
  const basculer = (id: string) => setEstimateurs((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const enregistrer = () =>
    envoyer(() =>
      enregistrerReglagesPap({
        tauxPourcent: Number(taux.replace(",", ".")),
        estimateurs,
        aideMemoire: aide,
        purge: Object.fromEntries(Object.entries(purge).map(([k, v]) => [k, Number(v)])),
      }),
    );
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>Commission et rendez-vous</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-xs space-y-1">
            <Label htmlFor="pap-taux">Taux de commission par défaut (%)</Label>
            <Input id="pap-taux" inputMode="decimal" value={taux} onChange={(e) => setTaux(e.target.value)} />
            <p className="text-xs text-muted-foreground">% du montant avant taxes de la soumission signée, versé quand le contrat est payé au complet.</p>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Estimateurs qui reçoivent les RDV</legend>
            {personnes.length === 0 && <p className="text-sm text-muted-foreground">Aucun membre actif.</p>}
            {personnes.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={estimateurs.includes(p.id)} onChange={() => basculer(p.id)} /> {p.nom}
              </label>
            ))}
          </fieldset>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Aide-mémoire du vendeur</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <Textarea rows={16} value={aide} onChange={(e) => setAide(e.target.value)} aria-label="Aide-mémoire" />
          <p className="text-xs text-muted-foreground">Script d&apos;ouverture, réponses aux objections et avis de la Loi 25 affichés sur le téléphone.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Durées de conservation (Loi 25)</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {Object.keys(LIBELLES_PURGE).map((k) => (
            <div key={k} className="space-y-1">
              <Label htmlFor={`pap-purge-${k}`}>{LIBELLES_PURGE[k]} (jours)</Label>
              <Input id={`pap-purge-${k}`} inputMode="numeric" value={purge[k] ?? ""} onChange={(e) => setPurge((p) => ({ ...p, [k]: e.target.value }))} />
            </div>
          ))}
          <p className="text-xs text-muted-foreground sm:col-span-2">« Ne pas cogner » est gardé sans fin, tant que la personne ne demande pas le retrait.</p>
        </CardContent>
      </Card>
      <div className="flex items-center gap-3">
        <Button onClick={enregistrer} disabled={pending}>Enregistrer</Button>
        <Message m={message} />
      </div>
    </div>
  );
}

export function TauxVendeurs({ vendeurs, tauxDefaut }: { vendeurs: { id: string; nom: string; actif: boolean; tauxCommission: number | null }[]; tauxDefaut: number }) {
  const { pending, message, envoyer } = useEnvoi();
  const [valeurs, setValeurs] = useState<Record<string, string>>(Object.fromEntries(vendeurs.map((v) => [v.id, v.tauxCommission == null ? "" : String(Math.round(v.tauxCommission * 1_000_000) / 10_000)])));
  return (
    <Card>
      <CardHeader><CardTitle>Taux par vendeur</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {vendeurs.length === 0 && <p className="text-sm text-muted-foreground">Aucun vendeur porte-à-porte. Invitez-en un avec le rôle « Vendeur porte-à-porte ».</p>}
        {vendeurs.map((v) => (
          <div key={v.id} className="flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1 text-sm">{v.nom}{!v.actif && <span className="text-muted-foreground"> (inactif)</span>}</div>
            <Input className="w-28" inputMode="decimal" placeholder={`${tauxDefaut} %`} aria-label={`Taux de ${v.nom} (%)`} value={valeurs[v.id] ?? ""} onChange={(e) => setValeurs((x) => ({ ...x, [v.id]: e.target.value }))} />
            <Button variant="outline" disabled={pending} onClick={() => envoyer(() => enregistrerTauxVendeur(v.id, valeurs[v.id]?.trim() ? Number(valeurs[v.id].replace(",", ".")) : null))}>Enregistrer</Button>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">Vide = taux par défaut de l&apos;entreprise. Le taux en vigueur à la signature est figé sur la commission.</p>
        <Message m={message} />
      </CardContent>
    </Card>
  );
}

export interface VilleAffichee {
  codeMunicipalite: string;
  ville: string;
  etat: string;
  permisRequis: boolean;
  dureePermisJours: number | null;
  jours: number[];
  heureDebut: string;
  heureFin: string;
  lienRole: string | null;
  notes: string | null;
  confirmeLe: string | null;
  confirmePar: string | null;
}

function LigneVille({ v, modifiable }: { v: VilleAffichee; modifiable: boolean }) {
  const { pending, message, envoyer } = useEnvoi();
  const [ouvert, setOuvert] = useState(false);
  const uid = useId();
  const [f, setF] = useState({ heureDebut: v.heureDebut, heureFin: v.heureFin, jours: v.jours, permisRequis: v.permisRequis, dureePermisJours: v.dureePermisJours ? String(v.dureePermisJours) : "", lienRole: v.lienRole ?? "", notes: v.notes ?? "" });
  const confirmee = v.etat === "CONFIRME";
  return (
    <li className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{v.ville}</span>
        <span className="text-muted-foreground">({v.codeMunicipalite})</span>
        <span className={confirmee ? "rounded bg-success-doux px-1.5 text-success" : "rounded bg-warning-doux px-1.5 text-warning"}>
          {confirmee ? "Confirmée" : "À vérifier (bloquée)"}
        </span>
        <span className="text-muted-foreground">
          {v.jours.map((j) => JOURS[j]).join(" ")} · {v.heureDebut}–{v.heureFin} · {v.permisRequis ? `permis requis${v.dureePermisJours ? ` (${v.dureePermisJours} j)` : ""}` : "sans permis"}
        </span>
        {v.lienRole && <a className="text-primary underline-offset-4 hover:underline" href={v.lienRole} target="_blank" rel="noreferrer">Rôle en ligne</a>}
      </div>
      {confirmee && v.confirmeLe && <p className="text-xs text-muted-foreground">Confirmée le {new Date(v.confirmeLe).toLocaleString("fr-CA", { timeZone: "America/Toronto" })}{v.confirmePar ? ` par ${v.confirmePar}` : ""}.</p>}
      {modifiable && (
        <div className="flex flex-wrap gap-2">
          {!confirmee && <Button size="sm" disabled={pending} onClick={async () => { if ((await confirmer(`Confirmer les règles de ${v.ville} ? Les vendeurs pourront y cogner.`))) envoyer(() => confirmerVillePap(v.codeMunicipalite), "Ville confirmée."); }}>Confirmer</Button>}
          {confirmee && <Button size="sm" variant="outline" disabled={pending} onClick={() => envoyer(() => bloquerVillePap(v.codeMunicipalite), "Ville bloquée.")}>Bloquer</Button>}
          <Button size="sm" variant="ghost" onClick={() => setOuvert((o) => !o)}>{ouvert ? "Fermer" : "Modifier les règles"}</Button>
        </div>
      )}
      {modifiable && ouvert && (
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor={`${uid}-debut`}>Début</Label><Input id={`${uid}-debut`} type="time" value={f.heureDebut} onChange={(e) => setF({ ...f, heureDebut: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor={`${uid}-fin`}>Fin</Label><Input id={`${uid}-fin`} type="time" value={f.heureFin} onChange={(e) => setF({ ...f, heureFin: e.target.value })} /></div>
          <fieldset className="flex flex-wrap gap-2 text-sm sm:col-span-2">
            <legend className="sr-only">Jours permis</legend>
            {JOURS.map((j, i) => (
              <label key={j} className="flex items-center gap-1">
                <input type="checkbox" checked={f.jours.includes(i)} onChange={() => setF({ ...f, jours: f.jours.includes(i) ? f.jours.filter((x) => x !== i) : [...f.jours, i] })} /> {j}
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.permisRequis} onChange={(e) => setF({ ...f, permisRequis: e.target.checked })} /> Permis requis</label>
          <div className="space-y-1"><Label htmlFor={`${uid}-permis`}>Durée du permis (jours)</Label><Input id={`${uid}-permis`} inputMode="numeric" value={f.dureePermisJours} onChange={(e) => setF({ ...f, dureePermisJours: e.target.value })} /></div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor={`${uid}-role`}>Lien du rôle d&apos;évaluation en ligne</Label><Input id={`${uid}-role`} inputMode="url" placeholder="https://…" value={f.lienRole} onChange={(e) => setF({ ...f, lienRole: e.target.value })} /></div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor={`${uid}-notes`}>Notes</Label><Textarea id={`${uid}-notes`} rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
          <div className="sm:col-span-2">
            <Button size="sm" disabled={pending} onClick={() => envoyer(() => modifierVillePap(v.codeMunicipalite, {
              heureDebut: f.heureDebut, heureFin: f.heureFin, jours: f.jours, permisRequis: f.permisRequis,
              dureePermisJours: f.dureePermisJours.trim() ? Number(f.dureePermisJours) : null, lienRole: f.lienRole.trim() || null, notes: f.notes.trim() || null,
            }), "Règles enregistrées : la ville est à reconfirmer.")}>Enregistrer (la ville sera à reconfirmer)</Button>
          </div>
        </div>
      )}
      <Message m={message} />
    </li>
  );
}

export function ListeVilles({ villes, modifiable }: { villes: VilleAffichee[]; modifiable: boolean }) {
  const { pending, message, envoyer } = useEnvoi();
  const [code, setCode] = useState("");
  const [nom, setNom] = useState("");
  return (
    <Card>
      <CardHeader><CardTitle>Villes (règles de sollicitation)</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">Une ville « à vérifier » est bloquée pour les vendeurs. Confirmez-la seulement après avoir vérifié son règlement (permis, heures).</p>
        {!modifiable && <p className="text-sm text-muted-foreground">Les règles des villes sont communes à la plateforme : seul l&apos;administrateur de l&apos;opératrice les modifie.</p>}
        <ul className="space-y-2">{villes.map((v) => <LigneVille key={v.codeMunicipalite} v={v} modifiable={modifiable} />)}</ul>
        {modifiable && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1"><Label htmlFor="pap-code">Code (MAMH)</Label><Input id="pap-code" className="w-28" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="pap-ville">Ville</Label><Input id="pap-ville" value={nom} onChange={(e) => setNom(e.target.value)} /></div>
            <Button variant="outline" disabled={pending} onClick={() => envoyer(() => ajouterVillePap(code, nom), "Ville ajoutée (à vérifier).")}>Ajouter</Button>
          </div>
        )}
        <Message m={message} />
      </CardContent>
    </Card>
  );
}
