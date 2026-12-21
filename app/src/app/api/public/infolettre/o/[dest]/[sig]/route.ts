import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { verifier } from "@/lib/infolettre/liens";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Pixel d'ouverture de l'infolettre (toujours un GIF, même si le lien est faux). */
async function _GET(_req: Request, { params }: { params: { dest: string; sig: string } }) {
  if (verifier(`ouverture:${params.dest}`, params.sig)) {
    try {
      const d = await (await prismaOrg()).db.campagneDestinataire.findUnique({ where: { id: params.dest }, select: { campagneId: true, ouvertAt: true } });
      if (d) {
        await (await prismaOrg()).db.campagneDestinataire.update({ where: { id: params.dest }, data: { nbOuvertures: { increment: 1 }, ouvertAt: d.ouvertAt ?? new Date() } });
        await (await prismaOrg()).db.campagneEvenement.create({ data: { organizationId: await getOrgId(), campagneId: d.campagneId, destinataireId: params.dest, type: "OUVERTURE" } });
      }
    } catch {
      /* le pixel ne doit jamais échouer */
    }
  }
  return new Response(new Uint8Array(GIF), { headers: { "content-type": "image/gif", "cache-control": "no-store, max-age=0" } });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("CampagneDestinataire", "id", a1.params.dest, () => _GET(a0, a1), () => reponseIndisponible());
}
