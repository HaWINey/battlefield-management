import { getIdentite } from "@/lib/organisation/parametres";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { verifier } from "@/lib/infolettre/liens";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/** Clic dans l'infolettre : compté, puis redirigé vers l'adresse signée (sinon vers le site). */
async function _GET(req: Request, { params }: { params: { dest: string; sig: string } }) {
  const url = new URL(req.url).searchParams.get("u") ?? "";
  if (!/^https?:\/\//.test(url) || !verifier(`clic:${params.dest}:${url}`, params.sig)) {
    const site = (await getIdentite().catch(() => null))?.siteUrl;
    return Response.redirect(site ?? new URL("/", req.url).toString(), 302);
  }
  try {
    const d = await (await prismaOrg()).db.campagneDestinataire.findUnique({ where: { id: params.dest }, select: { campagneId: true, clicAt: true } });
    if (d) {
      await (await prismaOrg()).db.campagneDestinataire.update({ where: { id: params.dest }, data: { nbClics: { increment: 1 }, clicAt: d.clicAt ?? new Date() } });
      await (await prismaOrg()).db.campagneEvenement.create({ data: { organizationId: await getOrgId(), campagneId: d.campagneId, destinataireId: params.dest, type: "CLIC", url: url.slice(0, 500) } });
    }
  } catch {
    /* le clic mène toujours à destination */
  }
  return Response.redirect(url, 302);
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("CampagneDestinataire", "id", a1.params.dest, () => _GET(a0, a1), () => reponseIndisponible());
}
