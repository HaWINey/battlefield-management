import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { creerLeadEntrant, telephoneValide } from "@/lib/lead-intake";
import { secretValide } from "@/lib/securite/secret";
import { MAX, validerLeadSite } from "@/lib/securite/intake-site";
import { CONSENTEMENT_GUIDE, ECHEANCIERS, GUIDES, VERSION_CONSENTEMENT_GUIDE, horsZone, validerGuideSite } from "@/lib/securite/intake-guide";
import { ipPourLimite, limiteParFenetre } from "@/lib/securite/limite-base";
import { verifierTurnstile } from "@/lib/securite/turnstile";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { journaliserCanalInconnu, orgDuSiteWeb } from "@/lib/organisation/canaux";

export const dynamic = "force-dynamic";

interface IntakePayload {
  prenom?: string;
  nom?: string;
  telephone?: string;
  courriel?: string;
  type_projet?: string;
  code_postal?: string;
  message?: string;
  consent?: boolean;
  /** Contexte Meta Pixel (posé par le site seulement si consentement accepté). */
  meta?: { event_id?: string; fbp?: string; fbc?: string; url?: string };
}

/** Leads par adresse IP et par heure (en plus du limit_req de nginx, qu'un accès direct contournerait). */
const LEADS_PAR_IP_HEURE = 10;
/** Un 2e lead du même numéro en 24 h est créé SANS texto ; au-delà, rien n'est créé (faux succès). */
const LEADS_PAR_TELEPHONE_24H = 2;

/** « ou appelez-nous au … » seulement si ENTREPRISE_TELEPHONE est posé. */
const APPELEZ = process.env.ENTREPRISE_TELEPHONE?.trim() ? ` ou appelez-nous au ${process.env.ENTREPRISE_TELEPHONE.trim()}` : "";
const ERREUR = { error: `Demande invalide. Réessayez${APPELEZ}.` };
const merci = (leadId?: string) => NextResponse.json({ ok: true, ...(leadId ? { leadId } : {}) }, { status: 201 });

/**
 * MODE SITE (secret SITE_INTAKE_SECRET, posé par le nginx public de exemple-construction.ca) : visiteur anonyme, donc
 * liste blanche, Turnstile, pièges à robots, longueurs max et limites AVANT tout texto ou courriel.
 */
async function intakeSite(request: Request): Promise<NextResponse> {
  const texte = await request.text().catch(() => "");
  if (!texte || texte.length > MAX.corps) return NextResponse.json(ERREUR, { status: 400 });
  let corps: unknown;
  try {
    corps = JSON.parse(texte);
  } catch {
    return NextResponse.json(ERREUR, { status: 400 });
  }
  if (corps && typeof corps === "object" && !Array.isArray(corps) && "guide" in corps) return intakeGuide(request, corps);
  // INTAKE_TURNSTILE_REQUIRED=false : seulement le temps de publier le site qui envoie le jeton (ordre de déploiement).
  const exigerTurnstile = process.env.INTAKE_TURNSTILE_REQUIRED !== "false";
  const verdict = validerLeadSite(corps, exigerTurnstile);
  if (verdict.type === "faux-succes") {
    journal.warn(`[intake] envoi du site ignoré (${verdict.raison}) : rien créé`);
    return merci();
  }
  if (verdict.type === "refus") {
    journal.warn(`[intake] envoi du site refusé (${verdict.raison})`);
    return NextResponse.json(ERREUR, { status: 400 });
  }
  const lead = verdict.lead;
  const ip = ipPourLimite(request);

  const parIp = await limiteParFenetre(`intake:ip:${ip}`, LEADS_PAR_IP_HEURE, 3600_000);
  if (!parIp.ok) {
    journal.warn(`[intake] plafond par IP atteint (${parIp.compte})`);
    return NextResponse.json({ error: `Trop de demandes. Réessayez plus tard${APPELEZ}.` }, { status: 429 });
  }
  if (exigerTurnstile && !(await verifierTurnstile(lead.jetonTurnstile, ip, "lead"))) {
    return NextResponse.json({ error: "La vérification anti-robot a échoué. Rechargez la page et réessayez." }, { status: 403 });
  }

  const recents = await (await prismaOrg()).db.lead.count({ where: { phone: lead.telephoneE164, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } } });
  if (recents >= LEADS_PAR_TELEPHONE_24H) {
    journal.warn(`[intake] ${recents} lead(s) de ce numéro en 24 h : rien créé`);
    return merci();
  }
  const doublon = recents > 0;

  const ua = request.headers.get("user-agent")?.slice(0, 300) ?? undefined;
  const r = await creerLeadEntrant({
    prenom: lead.prenom,
    nom: lead.nom,
    telephone: lead.telephoneE164,
    courriel: lead.courriel,
    type_projet: lead.typeProjet,
    message: lead.message || null,
    consent: lead.consent,
    source: "WEB",
    consentSource: "site_web",
    // Décidé ici, jamais par le visiteur : 2e demande du même numéro en 24 h = pas de 2e texto.
    ...(doublon ? { extra: { doublon_24h: true }, sansPremierContact: true } : {}),
    metaWeb: lead.meta ? { ...lead.meta, ip: ip === "sans-cf" ? undefined : ip, user_agent: ua } : null,
  });
  if (r.warning) journal.warn(`[intake] lead ${r.leadId} : ${r.warning}`);
  return merci(r.leadId);
}

/**
 * Guides gratuits du site (/guides/<guide>) : le visiteur laisse ses coordonnées pour lire un guide PDF.
 * Lead créé SANS texto ni courriel ni relance (L'admin : « on s'en occupera dans Battlefield »), marqué hors zone
 * au besoin, consentement exprès gardé avec son texte et sa date. Pas de Turnstile : piège, durée de
 * remplissage, limite par IP (nginx + base) et un seul lead par courriel et par guide en 24 h.
 */
async function intakeGuide(request: Request, corps: object): Promise<NextResponse> {
  const verdict = validerGuideSite(corps);
  if (verdict.type === "faux-succes") {
    journal.warn(`[intake] guide : envoi ignoré (${verdict.raison}) : rien créé`);
    return merci();
  }
  if (verdict.type === "refus") {
    journal.warn(`[intake] guide : envoi refusé (${verdict.raison})`);
    return NextResponse.json(ERREUR, { status: 400 });
  }
  const g = verdict.lead;
  const ip = ipPourLimite(request);
  const parIp = await limiteParFenetre(`intake:ip:${ip}`, LEADS_PAR_IP_HEURE, 3600_000);
  if (!parIp.ok) {
    journal.warn(`[intake] guide : plafond par IP atteint (${parIp.compte})`);
    return NextResponse.json({ error: "Trop de demandes. Réessayez plus tard." }, { status: 429 });
  }

  const { db } = await prismaOrg();
  const deja = await db.lead.findFirst({
    where: {
      createdAt: { gte: new Date(Date.now() - 24 * 3600_000) },
      AND: [{ qualificationData: { path: ["courriel"], equals: g.courriel } }, { qualificationData: { path: ["guide"], equals: g.guide } }],
    },
    select: { id: true },
  });
  if (deja) return merci();

  const libelle = GUIDES[g.guide];
  const sourceDetail = `Site — Guide ${libelle}`;
  const hz = horsZone(g.codePostal);
  const maintenant = new Date().toISOString();
  const ua = request.headers.get("user-agent")?.slice(0, 300) ?? undefined;
  const message = [
    hz ? "⚠️ HORS ZONE (code postal)" : "",
    `Source : ${sourceDetail}`,
    `Projet prévu : ${ECHEANCIERS[g.echeancier]}`,
    `Code postal : ${g.codePostal}`,
    g.attribution ? `Provenance : ${Object.entries(g.attribution).map(([k, v]) => `${k}=${v}`).join(", ")}` : "",
  ].filter(Boolean).join("\n");

  const r = await creerLeadEntrant({
    prenom: g.prenom,
    nom: "",
    telephone: g.telephoneE164,
    courriel: g.courriel,
    type_projet: `Guide ${libelle}`,
    code_postal: g.codePostal,
    message,
    consent: true,
    source: "WEB",
    consentSource: `site_guide_${g.guide}`,
    sansPremierContact: true,
    extra: {
      origine: "guide-site",
      source_detail: sourceDetail,
      guide: g.guide,
      echeancier: ECHEANCIERS[g.echeancier],
      hors_zone: hz,
      consentement: { accepte: true, texte: CONSENTEMENT_GUIDE, version: VERSION_CONSENTEMENT_GUIDE, date: maintenant },
      ...(g.attribution ? { attribution: g.attribution } : {}),
    },
    metaWeb: g.meta ? { ...g.meta, ip: ip === "sans-cf" ? undefined : ip, user_agent: ua } : null,
  });
  journal.info(`[intake] guide ${g.guide} : lead ${r.leadId}${hz ? " (hors zone)" : ""}`);
  return merci(r.leadId);
}

/**
 * Leads entrants. Deux appelants, deux secrets (comparés en temps constant) :
 *  - SITE_INTAKE_SECRET → mode site, strict (voir intakeSite) ;
 *  - INTAKE_SECRET → appel machine interne (workers, n8n) : comportement d'origine.
 */
async function _POST(request: Request) {
  const recu = request.headers.get("x-intake-secret");
  if (secretValide(recu, process.env.SITE_INTAKE_SECRET)) {
    try {
      return await intakeSite(request);
    } catch (e) {
      journal.error("[intake] échec du formulaire du site :", (e as Error).message);
      return NextResponse.json({ error: `Un pépin est survenu. Réessayez dans un instant${APPELEZ}.` }, { status: 500 });
    }
  }
  if (!secretValide(recu, process.env.INTAKE_SECRET)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  let body: IntakePayload;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  }

  if (!telephoneValide(body.telephone)) {
    return NextResponse.json({ error: "Téléphone requis (10 chiffres)" }, { status: 400 });
  }

  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    undefined;
  const ua = request.headers.get("user-agent") ?? undefined;

  // Champs nommés seulement (plus de `...body`) : `extra` et `sansPremierContact` ne viennent jamais de la requête.
  const r = await creerLeadEntrant({
    prenom: body.prenom,
    nom: body.nom,
    telephone: body.telephone,
    courriel: body.courriel,
    type_projet: body.type_projet,
    code_postal: body.code_postal,
    message: body.message,
    consent: body.consent === true,
    source: "WEB",
    consentSource: "site_web",
    metaWeb: body.meta
      ? {
          event_id: body.meta.event_id,
          fbp: body.meta.fbp,
          fbc: body.meta.fbc,
          url: body.meta.url,
          ip,
          user_agent: ua,
        }
      : null,
  });

  return NextResponse.json(
    { ok: true, leadId: r.leadId, chatGuid: r.chatGuid, contacted: r.contacted, emailed: r.emailed },
    { status: 201 },
  );
}

export async function POST(a0: Parameters<typeof _POST>[0]) {
  // Lot 11 : organisation du SITE qui a posté (Origin) ; sans site (appel machine, INTAKE_SECRET de Exemple) : l'opératrice.
  // Site inconnu : refusé, rien créé (jamais « par défaut chez Exemple »).
  const org = await orgDuSiteWeb(a0);
  if (!org) {
    journaliserCanalInconnu("SITE_ORIGINE", a0.headers.get("origin") || a0.headers.get("x-forwarded-host"), "intake");
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  return avecOrganisation(org, () => _POST(a0));
}
