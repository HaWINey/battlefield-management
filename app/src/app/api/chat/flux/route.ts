import { refusFonction } from "@/lib/acces/garde";
import { auth } from "@/auth";
import { abonner, type EvenementChat } from "@/lib/chat/bus";
import { moiActif } from "@/lib/chat/service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Flux temps réel du chat (SSE), un par onglet ouvert : chaque page du CRM l'écoute pour la
 * pastille du menu, la page /chat pour les messages. Ne transporte que des identifiants : le
 * navigateur relit ensuite ce dont il a besoin par l'API (contrôles d'accès compris).
 * Un « battement » toutes les 25 s garde la connexion ouverte à travers Cloudflare et prouve au
 * navigateur qu'elle est vivante (chien de garde de components/chat/flux-chat.tsx).
 */
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return new Response("Non autorisé", { status: 401 });
  const refusAcces = await refusFonction("chat_interne", req); // module 13 R6
  if (refusAcces) return refusAcces;
  const moi = await moiActif(session.user.id);
  if (!moi) return new Response("Compte désactivé", { status: 403 });

  const enc = new TextEncoder();
  let fermer = () => {};
  const flux = new ReadableStream({
    start(ctrl) {
      const ecrire = (s: string) => {
        try {
          ctrl.enqueue(enc.encode(s));
        } catch {
          fermer();
        }
      };
      ecrire(`retry: 3000\n: ${" ".repeat(2048)}\n\nevent: pret\ndata: {}\n\n`);
      const desabonner = abonner(moi.id, (evt: EvenementChat) => ecrire(`data: ${JSON.stringify(evt)}\n\n`));
      const battement = setInterval(() => ecrire("event: battement\ndata: {}\n\n"), 25_000);
      fermer = () => {
        clearInterval(battement);
        desabonner();
        try {
          ctrl.close();
        } catch {}
      };
      req.signal.addEventListener("abort", () => fermer());
    },
    cancel() {
      fermer();
    },
  });
  return new Response(flux, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}
