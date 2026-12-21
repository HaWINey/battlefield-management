import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { verifyQuoteToken } from "@/lib/public-link";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { journal } from "@/lib/journal";
import { codeNonSignable, etatSignable, messageNonSignable } from "@/lib/soumissions/signable";
import { ipPourLimite, limiteParFenetre } from "@/lib/securite/limite-base";
import { enregistrerDemandeChangements, lireDemande, MAX_DEMANDES_PAR_JOUR } from "@/lib/soumissions/demande-changements";

export const dynamic = "force-dynamic";

const JOUR_MS = 24 * 60 * 60_000;
const HEURE_MS = 60 * 60_000;

/**
 * L4-12 — « Demander des changements » depuis la page publique de signature (lien signé HMAC = accès).
 * Refusé quand la soumission ne se signe pas (même règle que la page et la route de signature : signée, refusée,
 * annulée, expirée, brouillon). Limites en base : 3 demandes par jour et par lien, 10 par heure et par IP.
 * Effets : lib/soumissions/demande-changements.ts (tâche, étape du lead, avis à l'équipe sans prix).
 */
async function _POST(request: Request, { params }: { params: { id: string; sig: string } }) {
  if (!verifyQuoteToken(params.id, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }
  const demande = lireDemande(body);
  if (!demande.ok) return NextResponse.json({ error: demande.erreur }, { status: 400 });

  const quote = await (await prismaOrg()).db.quote.findUnique({
    where: { id: params.id },
    select: {
      id: true, numero: true, status: true, signedAt: true, brouillonAnnuleLe: true, dateValidite: true, createdAt: true,
      leadId: true, clientId: true,
      client: { select: { name: true } },
      lead: { select: { title: true, contacts: { select: { nom: true }, orderBy: { ordre: "asc" }, take: 1 } } },
    },
  });
  if (!quote) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  // Même règle que la signature (lib/soumissions/signable.ts), sans le contrat : une demande de changements sur une
  // soumission dont le contrat est à revalider ne fait de tort à personne.
  const etat = etatSignable(quote, null);
  if (!etat.ok) return NextResponse.json({ error: messageNonSignable(etat.raison) }, { status: codeNonSignable(etat.raison) });

  const parLien = await limiteParFenetre(`soumission-changements:lien:${quote.id}`, MAX_DEMANDES_PAR_JOUR, JOUR_MS);
  const parIp = parLien.ok ? await limiteParFenetre(`soumission-changements:ip:${ipPourLimite(request)}`, 10, HEURE_MS) : parLien;
  if (!parLien.ok || !parIp.ok) {
    return NextResponse.json({ error: "Vous nous avez déjà écrit plusieurs fois aujourd'hui : nous avons bien reçu vos demandes. Appelez-nous si c'est urgent." }, { status: 429 });
  }

  try {
    await enregistrerDemandeChangements(
      { id: quote.id, numero: quote.numero, leadId: quote.leadId, clientId: quote.clientId, nom: quote.client?.name ?? quote.lead?.contacts[0]?.nom ?? quote.lead?.title ?? "" },
      { texte: demande.texte, rappel: demande.rappel },
    );
  } catch (e) {
    journal.error(`[soumission] ${quote.numero} : demande de changements non enregistrée`, e);
    return NextResponse.json({ error: "Un problème technique a empêché l'envoi. Réessayez dans un instant ou appelez-nous." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("Quote", "id", a1.params.id, () => _POST(a0, a1), () => reponseIndisponible(true));
}
