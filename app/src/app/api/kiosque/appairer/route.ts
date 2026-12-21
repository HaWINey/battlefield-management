/**
 * L5-08 — POST /api/kiosque/appairer, corps { code } : la tablette échange le code d'appairage à usage unique (créé par
 * un ADMIN dans /equipe/kiosques, 10 min) contre le jeton d'appareil, posé dans un témoin httpOnly. Sans session.
 * Corps JSON et Origin du CRM exigés (refusOrigine). Limite : 10 essais / 15 min par adresse IP (compteur en base). Code inconnu, expiré, déjà utilisé ou appareil révoqué :
 * même réponse 404, sans détail.
 */
import { lireJson } from "@/lib/pap/api";
import { ipPourLimite, limiteParFenetre } from "@/lib/securite/limite-base";
import { journal } from "@/lib/journal";
import { echangerCode } from "@/lib/kiosque/appareil";
import { FENETRE_ESSAIS_MS, MAX_ESSAIS_CODE_IP } from "@/lib/kiosque/pur";
import { json, MESSAGES_REFUS, poserTemoin, refusOrigine } from "@/lib/kiosque/reponses";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const refus = refusOrigine(req);
  if (refus) return refus;
  const essai = await limiteParFenetre(`kiosque-code-ip:${ipPourLimite(req)}`, MAX_ESSAIS_CODE_IP, FENETRE_ESSAIS_MS);
  if (!essai.ok) return json({ error: "Trop d'essais : réessayez dans 15 minutes." }, 429);
  const corps = await lireJson<{ code?: unknown }>(req, 2_000);
  const r = await echangerCode(corps?.code, new Date(), { ip: req.headers.get("cf-connecting-ip"), agent: req.headers.get("user-agent") });
  if (!r.ok) {
    if (r.raison === "indisponible") return json({ error: MESSAGES_REFUS.indisponible }, 503);
    return json({ error: "Code invalide ou expiré : demandez un nouveau code au bureau." }, 404);
  }
  journal.info(`[kiosque] appareil « ${r.nom} » appairé`);
  return poserTemoin(json({ ok: true, appareil: r.nom }), r.jeton);
}
