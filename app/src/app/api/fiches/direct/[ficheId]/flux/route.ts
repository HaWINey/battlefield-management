import { accesDirect } from "@/lib/fiches/direct/garde";
import { refusFonction } from "@/lib/acces/garde";
import { abonnerFiche, nombreAbonnes, salle, type EvenementDirect } from "@/lib/fiches/direct/bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Relevé à deux en direct — S'ABONNER au flux d'une fiche (SSE), même mécanisme que /api/chat/flux (bus en mémoire,
 * battement toutes les 25 s pour Cloudflare et le chien de garde du navigateur).
 *
 * GET ?epoque=<e>&depuis=<seq>
 *   event: pret   data: { epoque, seq, presents }
 *   event: rattrapage data: { ops: [{ seq, op }] }   (opérations manquées depuis <seq>, même époque)
 *   event: trou   data: { epoque, seq }              (impossible de tout rendre : relire la fiche enregistrée, repartir de seq)
 *   data: { t: "ops", ops } | { t: "presence", presents }
 *   event: battement
 */
const MAX_ABONNES = 30;

export async function GET(req: Request, { params }: { params: { ficheId: string } }) {
  const a = await accesDirect(req, params.ficheId);
  if (!a.ok) return a.reponse;
  const refusAcces = await refusFonction("fiches", req, a.orgId); // module 13 R6 (déjà fait par accesDirect ; exigé ici par le test des routes)
  if (refusAcces) return refusAcces;
  if (nombreAbonnes(a.orgId, params.ficheId) >= MAX_ABONNES) return new Response("Trop d'écrans ouverts sur ce relevé.", { status: 429 });
  const url = new URL(req.url);
  const epoque = url.searchParams.get("epoque");
  const depuis = url.searchParams.get("depuis");
  const s = salle(a.orgId, params.ficheId);

  const enc = new TextEncoder();
  let fermer = () => {};
  const flux = new ReadableStream({
    start(ctrl) {
      const ecrire = (x: string) => {
        try {
          ctrl.enqueue(enc.encode(x));
        } catch {
          fermer();
        }
      };
      // Abonné AVANT le rattrapage : rien ne passe entre les deux (un doublon éventuel est sans effet, fusion idempotente).
      const desabonner = abonnerFiche(a.orgId, params.ficheId, (e: EvenementDirect) => ecrire(`data: ${JSON.stringify(e)}\n\n`));
      ecrire(`retry: 3000\n: ${" ".repeat(2048)}\n\nevent: pret\ndata: ${JSON.stringify({ epoque: s.epoque, seq: s.numero, presents: s.presents(Date.now()) })}\n\n`);
      if (epoque !== null && depuis !== null) {
        const r = s.depuis(epoque, Number(depuis));
        if ("trou" in r) ecrire(`event: trou\ndata: ${JSON.stringify({ epoque: s.epoque, seq: s.numero })}\n\n`);
        else if (r.ops.length) ecrire(`event: rattrapage\ndata: ${JSON.stringify({ ops: r.ops })}\n\n`);
      }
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
