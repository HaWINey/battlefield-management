import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/session";
import { planifierScrapeRbq } from "@/lib/actions/scrape-leads";
import { getOrgId } from "@/lib/organisation/contexte";
import { estOrganisationOperatrice } from "@/lib/organisation/integrations";
import { prismaOrg } from "@/lib/organisation/db";
import { appelInterneValide } from "@/lib/securite/secret";
import { tacheOperatrice } from "@/lib/organisation/taches";

export const dynamic = "force-dynamic";

/**
 * Déclenchement manuel du scrape RBQ (admin). Corps JSON optionnel :
 * { regions?: string[], sousCategories?: string[], limit?: number }.
 * Accepte aussi le secret worker (INTAKE_SECRET) pour le cron.
 */
export async function POST(request: Request) {
  // Appel du worker (secret, sans session) : module propre à Exemple → organisation opératrice EXPLICITE (audit M3) ;
  // avec une session : l'organisation de la session, comme avant.
  return appelInterneValide(request) ? tacheOperatrice(() => traiter(request)) : traiter(request);
}

async function traiter(request: Request) {
  const refusAcces = await refusFonction("scraping_entreprises_rbq", request); // module 13 R6
  if (refusAcces) return refusAcces;
  if (!appelInterneValide(request)) {
    // Sinon, exige un admin connecté.
    await requireRole("ADMIN");
  }
  // Scraping RBQ : module propre à Exemple (module 13 R1) → organisation opératrice seulement.
  if (!(await estOrganisationOperatrice(await getOrgId()))) {
    return NextResponse.json({ ok: false, error: "Module non disponible pour cette entreprise." }, { status: 403 });
  }

  const enCours = await (await prismaOrg()).db.scrapeRun.findFirst({ where: { statut: "EN_COURS" } });
  if (enCours) {
    return NextResponse.json({ ok: false, error: "Un scrape est déjà en cours." }, { status: 409 });
  }

  let body: { regions?: string[]; sousCategories?: string[]; limit?: number } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    /* corps vide accepté */
  }

  const runId = await planifierScrapeRbq({
    regions: body.regions,
    sousCategories: body.sousCategories,
    limit: body.limit,
  });
  return NextResponse.json({ ok: true, runId });
}
