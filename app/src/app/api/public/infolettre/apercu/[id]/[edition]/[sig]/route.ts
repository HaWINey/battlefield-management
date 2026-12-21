import { prismaOrg } from "@/lib/organisation/db";
import { verifier } from "@/lib/infolettre/liens";
import { EDITIONS, rendreEdition, type ContenuInfolettre, type Edition } from "@/lib/infolettre/gabarit";
import { adressePostale } from "@/lib/infolettre/preparer";
import { getIdentite } from "@/lib/organisation/parametres";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/** Aperçu d'une édition pour l'admin (lien signé dans le courriel du dimanche). */
async function _GET(_req: Request, { params }: { params: { id: string; edition: string; sig: string } }) {
  const e = params.edition as Edition;
  if (!EDITIONS.includes(e) || !verifier(`apercu:${params.id}:${e}`, params.sig)) return new Response("Introuvable", { status: 404 });
  const inf = await (await prismaOrg()).db.infolettre.findUnique({ where: { id: params.id } });
  if (!inf || !(inf.contenu as { projet?: unknown }).projet) return new Response("Introuvable", { status: 404 });
  const html = rendreEdition(await getIdentite(), inf.contenu as unknown as ContenuInfolettre, e, adressePostale())
    .replaceAll("{salut}", "Bonjour l'admin,")
    .replaceAll("{lien_desabonnement}", "#")
    .replaceAll("{lien_cta}", "#");
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" } });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("Infolettre", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible());
}
