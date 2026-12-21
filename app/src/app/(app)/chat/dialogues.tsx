"use client";

import { useEffect, useState } from "react";
import { Check, Hash } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, type Canal, type Utilisateur } from "./types";
import { confirmer } from "@/components/ui/confirmation";

const ROLE: Record<string, string> = { SUPERADMIN: "Super-admin", ADMIN: "Admin", OFFICE: "Bureau", FIELD: "Chantier" };

/** Pastilles à cocher (contrôlées). */
function Personnes({ users, choisis, onChange, libelle }: { users: Utilisateur[]; choisis: string[]; onChange: (ids: string[]) => void; libelle: string }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-xs text-muted-foreground">{libelle}</legend>
      {users.length === 0 && <p className="text-sm text-muted-foreground">Personne d'autre à ajouter.</p>}
      <div className="flex flex-wrap gap-1.5">
        {users.map((u) => {
          const actif = choisis.includes(u.id);
          return (
            <button
              key={u.id}
              type="button"
              role="checkbox"
              aria-checked={actif}
              onClick={() => onChange(actif ? choisis.filter((x) => x !== u.id) : [...choisis, u.id])}
              className={cn("inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs transition-colors", actif ? "border-primary bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted")}
            >
              {actif && <Check className="h-3 w-3" />}
              {u.name}
              <span className="text-xs opacity-60">· {ROLE[u.role] ?? u.role}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function useAction() {
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const lancer = async (f: () => Promise<void>) => {
    setOccupe(true);
    setErreur(null);
    try {
      await f();
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setOccupe(false);
    }
  };
  return { occupe, erreur, lancer };
}

export function DialogueNouveauCanal({ ouvert, onFermer, users, moi, onCree }: { ouvert: boolean; onFermer: () => void; users: Utilisateur[]; moi: string; onCree: (id: string) => void }) {
  const [nom, setNom] = useState("");
  const [sujet, setSujet] = useState("");
  const [membres, setMembres] = useState<string[]>([]);
  const { occupe, erreur, lancer } = useAction();
  useEffect(() => { if (ouvert) { setNom(""); setSujet(""); setMembres([]); } }, [ouvert]);
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && onFermer()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nouveau canal</DialogTitle>
          <DialogDescription>Un canal réunit un groupe autour d'un sujet (ex. #chantiers, #achats).</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => { e.preventDefault(); lancer(async () => onCree((await api<{ id: string }>("canaux", { method: "POST", json: { nom, sujet, membres } })).id)); }}
        >
          <label className="block space-y-1 text-sm">
            <span>Nom</span>
            <div className="flex items-center gap-1"><Hash className="h-4 w-4 text-muted-foreground" /><Input name="nom" value={nom} onChange={(e) => setNom(e.target.value)} maxLength={40} required autoFocus placeholder="chantiers" /></div>
          </label>
          <label className="block space-y-1 text-sm">
            <span>Sujet <span className="text-muted-foreground">(facultatif)</span></span>
            <Input name="sujet" value={sujet} onChange={(e) => setSujet(e.target.value)} maxLength={200} />
          </label>
          <Personnes users={users.filter((u) => u.id !== moi)} choisis={membres} onChange={setMembres} libelle="Membres (vous en faites partie)" />
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
          <DialogFooter><Button type="submit" disabled={occupe || !nom.trim()}>Créer le canal</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DialogueNouveauPrive({ ouvert, onFermer, users, moi, onOuvert }: { ouvert: boolean; onFermer: () => void; users: Utilisateur[]; moi: string; onOuvert: (id: string) => void }) {
  const [choisis, setChoisis] = useState<string[]>([]);
  const { occupe, erreur, lancer } = useAction();
  useEffect(() => { if (ouvert) setChoisis([]); }, [ouvert]);
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && onFermer()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nouveau message privé</DialogTitle>
          <DialogDescription>Seules les personnes choisies verront la conversation. Une conversation avec les mêmes personnes est reprise si elle existe.</DialogDescription>
        </DialogHeader>
        <Personnes users={users.filter((u) => u.id !== moi)} choisis={choisis} onChange={setChoisis} libelle="Avec" />
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter>
          <Button disabled={occupe || choisis.length === 0} onClick={() => lancer(async () => onOuvert((await api<{ id: string }>("prive", { method: "POST", json: { userIds: choisis } })).id))}>
            Ouvrir la conversation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DialogueParcourir({ ouvert, onFermer, onOuvrir }: { ouvert: boolean; onFermer: () => void; onOuvrir: (id: string) => void }) {
  const [liste, setListe] = useState<{ id: string; nom: string; sujet: string | null; nbMembres: number; membre: boolean }[] | null>(null);
  const { occupe, erreur, lancer } = useAction();
  useEffect(() => {
    if (!ouvert) return;
    setListe(null);
    lancer(async () => setListe(await api("parcourir")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvert]);
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && onFermer()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Tous les canaux</DialogTitle></DialogHeader>
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        {!liste && !erreur && <p className="text-sm text-muted-foreground">Chargement…</p>}
        <ul className="divide-y">
          {liste?.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium"># {c.nom}</p>
                <p className="truncate text-xs text-muted-foreground">{c.nbMembres} membre{c.nbMembres > 1 ? "s" : ""}{c.sujet ? ` · ${c.sujet}` : ""}</p>
              </div>
              {c.membre ? (
                <Button size="sm" variant="outline" onClick={() => onOuvrir(c.id)}>Ouvrir</Button>
              ) : (
                <Button size="sm" disabled={occupe} onClick={() => lancer(async () => { await api(`canaux/${c.id}/rejoindre`, { method: "POST" }); onOuvrir(c.id); })}>Rejoindre</Button>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

export function DialogueCanal({
  ouvert, onFermer, canal, users, moi, admin, titre, onQuitte,
}: { ouvert: boolean; onFermer: () => void; canal: Canal; users: Utilisateur[]; moi: string; admin: boolean; titre: string; onQuitte: () => void }) {
  const [nom, setNom] = useState(canal.nom ?? "");
  const [sujet, setSujet] = useState(canal.sujet ?? "");
  const [ajout, setAjout] = useState<string[]>([]);
  const { occupe, erreur, lancer } = useAction();
  useEffect(() => { if (ouvert) { setNom(canal.nom ?? ""); setSujet(canal.sujet ?? ""); setAjout([]); } }, [ouvert, canal.nom, canal.sujet]);
  const noms = new Map(users.map((u) => [u.id, u]));
  const estCanal = canal.type === "CANAL";
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && onFermer()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{titre}</DialogTitle></DialogHeader>
        <div>
          <p className="mb-1 text-xs text-muted-foreground">Membres ({canal.membres.length})</p>
          <ul className="flex flex-wrap gap-1.5" data-membres>
            {canal.membres.map((id) => (
              <li key={id} className="rounded-full bg-muted px-2.5 py-1 text-xs">{noms.get(id)?.name ?? "Ancien compte"}{id === moi && " (vous)"}</li>
            ))}
          </ul>
        </div>
        {estCanal && (
          <>
            <Personnes users={users.filter((u) => !canal.membres.includes(u.id))} choisis={ajout} onChange={setAjout} libelle="Ajouter des personnes" />
            {ajout.length > 0 && (
              <Button size="sm" disabled={occupe} onClick={() => lancer(async () => { await api(`canaux/${canal.id}/membres`, { method: "POST", json: { userIds: ajout } }); setAjout([]); })}>
                Ajouter {ajout.length} personne{ajout.length > 1 ? "s" : ""}
              </Button>
            )}
            {!canal.general && (
              <form
                className="space-y-2 border-t pt-3"
                onSubmit={(e) => { e.preventDefault(); lancer(async () => { await api(`canaux/${canal.id}`, { method: "PATCH", json: { nom, sujet } }); onFermer(); }); }}
              >
                <label className="block space-y-1 text-sm"><span>Nom</span><Input value={nom} onChange={(e) => setNom(e.target.value)} maxLength={40} /></label>
                <label className="block space-y-1 text-sm"><span>Sujet</span><Input value={sujet} onChange={(e) => setSujet(e.target.value)} maxLength={200} /></label>
                <Button type="submit" size="sm" variant="outline" disabled={occupe}>Enregistrer</Button>
              </form>
            )}
          </>
        )}
        <label className="flex items-center gap-2 border-t pt-3 text-sm">
          <input
            type="checkbox"
            checked={canal.sourdine}
            onChange={(e) => lancer(() => api(`canaux/${canal.id}`, { method: "PATCH", json: { sourdine: e.target.checked } }).then(() => {}))}
          />
          Sourdine — pas de pastille, ni de notification, ni de courriel (sauf si l'on vous mentionne)
        </label>
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        {estCanal && !canal.general && (
          <DialogFooter className="gap-2 border-t pt-3 sm:justify-start">
            <Button variant="outline" size="sm" disabled={occupe} onClick={() => lancer(async () => { await api(`canaux/${canal.id}/quitter`, { method: "POST" }); onQuitte(); })}>Quitter le canal</Button>
            {(canal.creeParId === moi || admin) && (
              <Button
                variant="destructive"
                size="sm"
                disabled={occupe}
                onClick={async () => { if ((await confirmer(`Archiver #${canal.nom} ? Plus personne ne pourra y écrire et il disparaîtra des listes.`))) lancer(async () => { await api(`canaux/${canal.id}`, { method: "PATCH", json: { archiver: true } }); onQuitte(); }); }}
              >
                Archiver
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
