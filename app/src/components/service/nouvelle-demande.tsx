"use client";

/**
 * Après-vente : bouton « Demande de service » + fenêtre de saisie. Client imposé (fiche client / projet) ou choisi
 * dans la liste (page Service). La garantie est détectée par le serveur et affichée après la création.
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LifeBuoy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { serviceCreer } from "@/app/(app)/service/actions";
import { Champ, MessageErreurChamp } from "@/components/ui/champ";
import { idsChamp, premierEnErreur, regles, verifierChamp, verifierTout, type ErreursChamps } from "@/components/ui/champ-logique";

const SOURCES: [string, string][] = [["TELEPHONE", "Téléphone"], ["COURRIEL", "Courriel"], ["TEXTO", "Texto"], ["MESSENGER", "Messenger / Instagram"], ["VISITE", "Sur place"], ["AUTRE", "Autre"]];
const champ = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** L11-10 : erreurs sous le champ (client choisi, problème décrit) au lieu d'un bouton grisé sans explication. */
const REGLES = { clientId: regles.requis("Choisissez le client."), titre: regles.requis("Décrivez le problème en quelques mots.") };
const ID_CHAMP: Record<keyof typeof REGLES, string> = { clientId: "sav-client", titre: "sav-titre" };

export function NouvelleDemandeService({
  clientId: clientFixe,
  projectId: projetFixe,
  clients,
  projets,
  variante = "outline",
  libelle = "Demande de service",
}: {
  clientId?: string;
  projectId?: string;
  /** Page Service : clients au choix. */
  clients?: { id: string; name: string }[];
  /** Projets du client (ou de tous les clients de la liste) pour relier la demande. */
  projets?: { id: string; name: string; clientId: string }[];
  variante?: "outline" | "default";
  libelle?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [clientId, setClientId] = useState(clientFixe ?? "");
  const [projectId, setProjectId] = useState(projetFixe ?? "");
  const [titre, setTitre] = useState("");
  const [description, setDescription] = useState("");
  const [source, setSource] = useState("TELEPHONE");
  const [erreur, setErreur] = useState<string | null>(null);
  const [erreurs, setErreurs] = useState<ErreursChamps>({});
  const [pending, start] = useTransition();
  const router = useRouter();
  const projetsDuClient = useMemo(() => (projets ?? []).filter((p) => p.clientId === clientId), [projets, clientId]);

  function envoyer() {
    setErreur(null);
    const valeurs: Record<string, string> = { clientId, titre };
    const trouvees = verifierTout(REGLES, (nom) => valeurs[nom]);
    setErreurs(trouvees);
    const premier = premierEnErreur(REGLES, trouvees) as keyof typeof REGLES | null;
    if (premier) { document.getElementById(ID_CHAMP[premier])?.focus(); return; }
    start(async () => {
      const r = await serviceCreer({ clientId, projectId: projectId || null, titre, description, source });
      if (!r.ok) { setErreur(r.error); return; }
      toast.success(`${r.numero} créée`, { description: r.explication, duration: 8000 });
      setOuvert(false);
      setTitre(""); setDescription("");
      router.push(`/service/${r.id}`);
    });
  }

  return (
    <>
      <Button type="button" variant={variante} size="sm" className="gap-1.5" onClick={() => setOuvert(true)} data-nouvelle-demande-service>
        <LifeBuoy className="h-4 w-4" /> {libelle}
      </Button>
      <Dialog open={ouvert} onOpenChange={(o) => { setOuvert(o); if (!o) { setErreurs({}); setErreur(null); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Nouvelle demande de service</DialogTitle>
            <DialogDescription>La garantie du client est vérifiée automatiquement. Rien n&apos;est envoyé au client.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {!clientFixe && (
              <div className="space-y-1.5">
                <Label htmlFor="sav-client">Client</Label>
                <ListeCherchable id="sav-client" options={(clients ?? []).map((c) => ({ valeur: c.id, libelle: c.name }))} value={clientId} onChange={(v) => { setClientId(v); setProjectId(""); setErreurs((a) => verifierChamp(a, REGLES.clientId, "clientId", v)); }} placeholder="— Choisir le client —" />
                {erreurs.clientId && <MessageErreurChamp id={idsChamp("sav-client").erreur}>{erreurs.clientId}</MessageErreurChamp>}
              </div>
            )}
            {!projetFixe && projetsDuClient.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="sav-projet">Projet concerné</Label>
                <select id="sav-projet" className={champ} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  <option value="">— Déterminer d&apos;après la garantie —</option>
                  {projetsDuClient.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            )}
            <Champ id="sav-titre" libelle="Problème" requis erreur={erreurs.titre} className="space-y-1.5">
              <Input value={titre} onChange={(e) => setTitre(e.target.value)} onBlur={(e) => { const v = e.currentTarget.value; setErreurs((a) => verifierChamp(a, REGLES.titre, "titre", v)); }} placeholder="Ex. pavé qui s'affaisse près de l'entrée" maxLength={200} autoFocus />
            </Champ>
            <div className="space-y-1.5">
              <Label htmlFor="sav-desc">Détails (facultatif)</Label>
              <Textarea id="sav-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="Ce que le client décrit, depuis quand, photos reçues…" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sav-source">Reçue par</Label>
              <select id="sav-source" className={champ} value={source} onChange={(e) => setSource(e.target.value)}>
                {SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            {erreur && <p className="text-sm text-destructive">{erreur}</p>}
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setOuvert(false)}>Annuler</Button>
            <Button onClick={envoyer} disabled={pending}>{pending ? "Création…" : "Créer la demande"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
