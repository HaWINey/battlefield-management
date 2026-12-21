import Link from "next/link";
import { Archive, MessageSquare, Paperclip } from "lucide-react";
import { archiveCanalProjet } from "@/lib/chat/chantier";

const quand = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const jour = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));

/**
 * Onglet Dossier d'un projet : toute la conversation du chat du chantier, en lecture, même quand le canal est archivé
 * avec le projet. Rien n'est effacé : elle sert à relire ce qui s'est dit et décidé. Composant serveur.
 */
export async function ConversationChantier({ projectId }: { projectId: string }) {
  const c = await archiveCanalProjet(projectId, { max: 1000 }).catch(() => null);
  if (!c) return <p className="text-sm text-muted-foreground">Ce chantier n&apos;a pas encore de chat. Il se crée à la première publication du programme (onglet Travaux).</p>;
  let dernierJour = "";
  return (
    <div className="space-y-3" data-conversation-chantier>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="font-medium">#{c.nom}</span>
        <span className="text-muted-foreground">{c.nbMessages} message{c.nbMessages > 1 ? "s" : ""}{c.participants.length ? ` · ${c.participants.join(", ")}` : ""}</span>
        {c.archive ? (
          <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"><Archive className="h-3 w-3" /> archivé avec le projet, conservé</span>
        ) : (
          <Link href={`/chat?c=${c.canalId}`} className="inline-flex items-center gap-1 text-primary hover:underline"><MessageSquare className="h-4 w-4" /> Ouvrir dans le chat</Link>
        )}
      </div>
      {c.messages.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucun message pour l&apos;instant.</p>
      ) : (
        <ol className="max-h-[32rem] space-y-2 overflow-y-auto rounded-md border p-3">
          {c.messages.map((m) => {
            const j = jour(m.le);
            const entete = j !== dernierJour;
            dernierJour = j;
            return (
              <li key={m.id}>
                {entete && <p className="my-2 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">{j}</p>}
                <div className={m.enReponseA ? "ml-6 border-l-2 pl-3" : undefined}>
                  <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{m.auteur}</span> · {quand(m.le)}</p>
                  {m.texte && <p className="whitespace-pre-wrap text-sm">{m.texte}</p>}
                  {m.fichiers.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-2">
                      {m.fichiers.map((f) => f.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <a key={f.id} href={`/api/files/${f.id}`} target="_blank" rel="noreferrer"><img src={`/api/files/${f.id}?w=240`} alt={f.nom} loading="lazy" className="h-20 w-20 rounded border object-cover" /></a>
                      ) : (
                        <a key={f.id} href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:bg-muted"><Paperclip className="h-3 w-3" /> {f.nom}</a>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {c.nbMessages > c.messages.length && <p className="text-xs text-muted-foreground">Les {c.messages.length} premiers messages sont montrés ; la suite est dans le chat ou par le connecteur.</p>}
    </div>
  );
}
