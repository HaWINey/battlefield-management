// Fil Messenger ou Instagram (ChatbotX) sur une fiche : un onglet par canal, mêmes bulles que les textos,
// réponse de l'équipe dans ce canal, et l'état du bot de chaque conversation.
import { cache } from "react";
import { Bot, User, UserRound } from "lucide-react";
import { filSocial, type CanalSocial } from "@/lib/chatbot/fil-social";
import { formatDateTime, cn } from "@/lib/utils";
import { BoutonBot } from "./bouton-bot";
import { RepondreSocial } from "./repondre";

const JOUR_MS = 86_400_000;

function Messages({ canal }: { canal: CanalSocial }) {
  if (canal.messages.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Aucun message sur {canal.canal}.</p>;
  return (
    <>
      {canal.messages.map((m) => {
        const sortant = m.de !== "client";
        const Icone = m.de === "bot" ? Bot : m.de === "humain" ? UserRound : User;
        return (
          <div key={m.id} className={cn("flex", sortant ? "justify-end" : "justify-start")}>
            <div className={cn("max-w-[85%] rounded-lg px-3 py-2 text-sm", sortant ? "bg-primary/10" : "bg-muted")}>
              <div className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
                <Icone className="h-3 w-3" />
                {m.de === "client" ? "Client" : m.de === "bot" ? "Bot" : m.auteur ?? "Équipe"}
                {m.commentaire && " · commentaire"}
                <span>· {formatDateTime(new Date(m.date))}</span>
              </div>
              <p className="whitespace-pre-wrap">{m.texte}</p>
              {m.erreur && <p className="mt-1 text-xs text-destructive">Non envoyé : {m.erreur}</p>}
            </div>
          </div>
        );
      })}
    </>
  );
}

// Une seule lecture ChatbotX par affichage de fiche, partagée par les onglets Messenger et Instagram.
const lireFil = cache((phone: string | null, email: string | null) => filSocial(phone, email));

/** Onglet d'un canal (« Messenger » ou « Instagram ») : ses conversations, l'état du bot et la réponse. */
export async function FilSocialFiche({ phone, email, chemin, canal }: { phone?: string | null; email?: string | null; chemin: string; canal: "Messenger" | "Instagram" }) {
  const r = await lireFil(phone ?? null, email ?? null);
  if (r.etat === "non-configure") {
    return <p className="py-6 text-center text-sm text-muted-foreground">Lecture {canal} pas encore branchée : il manque le jeton API de ChatbotX.</p>;
  }
  if (r.etat === "erreur") {
    return <p className="py-6 text-center text-sm text-destructive">ChatbotX ne répond pas pour l'instant ({r.message.slice(0, 160)}).</p>;
  }
  const canaux = r.etat === "ok" ? r.canaux.filter((c) => c.canal === canal) : [];
  if (canaux.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Aucune conversation {canal} trouvée pour ce téléphone ou ce courriel.</p>;
  }
  const maintenant = Date.now();
  const dernier = (c: (typeof canaux)[number]) => Math.max(0, ...c.messages.map((m) => Date.parse(m.date) || 0));
  const recente = canaux.reduce((a, b) => (dernier(b) > dernier(a) ? b : a));
  return (
    <div className="space-y-6">
      {canaux.map((c) => (
        <div key={c.contactInboxId} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <span>
              {c.compte ? <>{c.compte} · </> : null}bot{" "}
              {c.botActif ? <strong className="text-success">actif</strong> : <strong className="text-muted-foreground">arrêté</strong>}
              {!c.botActif && <span className="text-muted-foreground"> (aucune réponse automatique)</span>}
            </span>
            <BoutonBot conversationId={c.conversationId} actif={c.botActif} chemin={chemin} />
          </div>
          <Messages canal={c} />
        </div>
      ))}
      {/* Une seule boîte de réponse, pour la conversation la plus récente de ce canal. */}
      <RepondreSocial
        key={recente.conversationId}
        conversationId={recente.conversationId}
        inboxId={recente.inboxId}
        canal={recente.canal}
        chemin={chemin}
        horsFenetre={!recente.dernierMessageClient || maintenant - Date.parse(recente.dernierMessageClient) > JOUR_MS}
      />
    </div>
  );
}

/** Bloc compact « bot Messenger / Instagram » avec le bouton d'arrêt (colonne de la fiche client). */
export async function BotsSociauxFiche({ phone, email, chemin }: { phone?: string | null; email?: string | null; chemin: string }) {
  const r = await lireFil(phone ?? null, email ?? null);
  if (r.etat !== "ok") return <p className="text-xs text-muted-foreground">Aucune conversation Messenger ou Instagram.</p>;
  const vues = new Set<string>();
  const convs = r.canaux.filter((c) => (vues.has(c.conversationId) ? false : (vues.add(c.conversationId), true)));
  return (
    <ul className="space-y-2">
      {convs.map((c) => (
        <li key={c.conversationId} className="flex items-center justify-between gap-2 text-sm">
          <span>
            {c.canal} : {c.botActif ? <strong className="text-success">bot actif</strong> : <span className="text-muted-foreground">bot arrêté</span>}
          </span>
          <BoutonBot conversationId={c.conversationId} actif={c.botActif} chemin={chemin} />
        </li>
      ))}
    </ul>
  );
}
