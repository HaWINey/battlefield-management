import { limiteParFenetre, ipPourLimite } from "@/lib/securite/limite-base";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { empreinteJeton, jetonBienForme, verifierJetonWidget } from "@/lib/widgets/jeton";
import { chargerWidgetsPour } from "@/lib/widgets/charger-jeton";
import { construireEcran } from "@/lib/widgets/ecran";

export const dynamic = "force-dynamic";

/**
 * Widgets de l'écran d'accueil du téléphone (vague 18), LECTURE SEULE, sans session : le jeton du lien (créé à
 * /m/widgets/telephone) donne SES widgets seulement. Jeton inconnu, révoqué, compte désactivé ou plus membre : 404 sans
 * détail. Limites : 30 lectures / min par jeton, 120 / min par IP. Aucune donnée bancaire (peutBanque forcé à false).
 */
const INTROUVABLE = () =>
  new Response(JSON.stringify({ error: "Introuvable" }), { status: 404, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function GET(request: Request, { params }: { params: { jeton: string } }) {
  const jeton = params.jeton;
  if (!jetonBienForme(jeton)) return INTROUVABLE();

  const [parJeton, parIp] = await Promise.all([
    limiteParFenetre(`widget-ecran:${empreinteJeton(jeton).slice(0, 32)}`, 30, 60_000),
    limiteParFenetre(`widget-ecran-ip:${ipPourLimite(request)}`, 120, 60_000),
  ]);
  if (!parJeton.ok || !parIp.ok) {
    return new Response(JSON.stringify({ error: "Trop de demandes, réessayez dans une minute." }), {
      status: 429,
      headers: { "content-type": "application/json; charset=utf-8", "retry-after": "60", "cache-control": "no-store" },
    });
  }

  const v = await verifierJetonWidget(jeton);
  if (!v.ok) return v.raison === "indisponible" ? reponseIndisponible(true) : INTROUVABLE();

  const maintenant = new Date();
  const widgets = await chargerWidgetsPour(v.jeton.utilisateur, v.jeton.organizationId, v.jeton.widgets, maintenant);
  return new Response(JSON.stringify(construireEcran(widgets, maintenant)), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, max-age=60",
      "x-robots-tag": "noindex",
      "referrer-policy": "no-referrer",
    },
  });
}
