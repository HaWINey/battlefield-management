"use client";

/**
 * Fiche d'un projet, onglet Travaux : « Équipe et programme ». Choisir un jour, voir qui est assigné et par où chacun
 * sera joint, publier le programme dans le canal de chat du chantier (employés mentionnés), demander le texto aux
 * sous-traitants (approbation). Pour assigner : l'échéancier (employés) et la carte Sous-traitants.
 */
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, MessageSquare, Send, Users } from "lucide-react";
import { apercuProgramme, demanderProgrammeSousTraitants, ouvrirCanalProjet, publierProgrammeProjet } from "@/app/(app)/projets/programme-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface Personne { cle: string; type: "EMPLOYE" | "SOUS_TRAITANT"; nom: string; telephone: string | null; moyen: "chat" | "texto" | "aucun"; taches: string[]; texte: string }
const LIB_MOYEN = { chat: "chat du chantier", texto: "texto", aucun: "aucun moyen" } as const;

export function ProgrammeChantier({ projectId, demain, canalId }: { projectId: string; /** AAAA-MM-JJ */ demain: string; canalId: string | null }) {
  const router = useRouter();
  const [jour, setJour] = useState(demain);
  const [personnes, setPersonnes] = useState<Personne[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [charge, charger] = useTransition();
  const [enCours, lancer] = useTransition();
  const [voir, setVoir] = useState<string | null>(null);

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) return;
    charger(async () => {
      const r = await apercuProgramme(projectId, jour);
      if (r.ok) { setPersonnes(r.destinataires as Personne[]); setErreur(null); }
      else { setPersonnes(null); setErreur(r.error ?? "Erreur"); }
    });
  }, [projectId, jour]);

  const employes = personnes?.filter((p) => p.type === "EMPLOYE") ?? [];
  const sousTraitants = personnes?.filter((p) => p.type === "SOUS_TRAITANT") ?? [];

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            Jour
            <Input type="date" value={jour} onChange={(e) => setJour(e.target.value)} className="mt-1 w-44" />
          </label>
          <Button
            type="button" disabled={enCours || !employes.length}
            onClick={() => lancer(async () => {
              const r = await publierProgrammeProjet(projectId, jour);
              if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
              const morceaux = [r.canaux.length ? `publié dans #${r.canaux[0].canal}` : null, r.textos.length ? `texto à ${r.textos.join(", ")}` : null, r.sansMoyen.length ? `${r.sansMoyen.join(", ")} : aucun moyen` : null].filter(Boolean);
              toast.success(`Programme ${morceaux.join(" ; ")}`);
              router.refresh();
            })}
          >
            {enCours ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Publier le programme à l&apos;équipe
          </Button>
          <Button
            type="button" variant="outline" disabled={enCours || !sousTraitants.some((s) => s.telephone)}
            onClick={() => lancer(async () => {
              const r = await demanderProgrammeSousTraitants(projectId, jour);
              if (r.ok) toast.success(r.message); else toast.error(r.error ?? "Erreur");
            })}
          >
            Texto aux sous-traitants (approbation)
          </Button>
          {canalId ? (
            <Button asChild variant="ghost"><Link href={`/chat?c=${canalId}`}><MessageSquare className="h-4 w-4" /> Ouvrir le chat du chantier</Link></Button>
          ) : (
            <Button
              type="button" variant="ghost" disabled={enCours}
              onClick={() => lancer(async () => {
                const r = await ouvrirCanalProjet(projectId);
                if (r.ok) { toast.success(`Canal #${r.nom} ${r.cree ? "créé" : "ouvert"}`); router.push(r.lien); } else toast.error(r.error ?? "Erreur");
              })}
            >
              <MessageSquare className="h-4 w-4" /> Créer le chat du chantier
            </Button>
          )}
        </div>

        {erreur && <p className="text-sm text-destructive">{erreur}</p>}
        {charge && !personnes && <p className="text-sm text-muted-foreground">Chargement…</p>}
        {personnes && personnes.length === 0 && (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Users className="mt-0.5 h-4 w-4 shrink-0" />
            Personne n&apos;est assigné à une tâche ce jour-là. Pour un employé : ouvre une tâche de l&apos;échéancier ci-dessus et choisis la personne assignée. Pour un sous-traitant : la section « Sous-traitants » plus bas.
          </p>
        )}
        {personnes && personnes.length > 0 && (
          <ul className="divide-y rounded-md border text-sm">
            {personnes.map((p) => (
              <li key={p.cle} className="p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium">{p.nom}</span>
                  <span className="rounded bg-muted px-1.5 text-xs text-muted-foreground">{p.type === "EMPLOYE" ? "employé" : "sous-traitant"}</span>
                  <span className={`rounded px-1.5 text-xs ${p.moyen === "aucun" ? "bg-destructive-doux text-destructive" : "bg-success-doux text-success"}`}>
                    {p.type === "SOUS_TRAITANT" && p.moyen === "texto" ? "texto, après approbation" : LIB_MOYEN[p.moyen]}
                  </span>
                  <button type="button" className="ml-auto text-xs text-primary hover:underline" onClick={() => setVoir(voir === p.cle ? null : p.cle)}>{voir === p.cle ? "Masquer" : "Voir le message"}</button>
                </div>
                <p className="mt-1 text-muted-foreground">{p.taches.length ? p.taches.join(" ; ") : "Attitré au chantier, aucune tâche précise"}</p>
                {p.moyen === "aucun" && <p className="mt-1 text-xs text-destructive">{p.type === "EMPLOYE" ? "Ni compte dans le CRM ni cellulaire : ajoute son cellulaire dans Équipe." : "Aucun téléphone dans sa fiche de sous-traitant."}</p>}
                {voir === p.cle && <pre className="mt-2 whitespace-pre-wrap rounded bg-muted p-2 text-xs">{p.texte}</pre>}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Le programme du lendemain est aussi publié tout seul chaque soir (entre 17 h et 20 h) dans le chat de chaque chantier qui a des employés assignés. Aucun prix n&apos;y figure.
        </p>
      </CardContent>
    </Card>
  );
}
