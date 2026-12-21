import type { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { fetchMetaLead, nomFormulaireMeta, type MetaLeadgen } from "@/lib/marketing/meta-ads";
import { creerLeadEntrant, telephoneValide } from "@/lib/lead-intake";
import { toE164 } from "@/lib/sms";
import { deciderNouvelleDemande } from "@/lib/clients/correspondance";
import { enregistrerTouche } from "@/lib/marketing/touches";

/**
 * Import d'UN lead Meta Lead Ads (formulaire instantané) dans l'organisation EN COURS : lecture Graph du lead puis
 * création du lead (source PUBLICITE) + premier contact automatique. Idempotent (meta_leadgen_id).
 * Partagé par le webhook (app/api/webhooks/meta-leads) et le rattrapage horaire (rattrapage-leads-meta.ts).
 */

/**
 * Ce lead Meta est-il déjà dans le CRM (organisation en cours) ? Colonne metaLeadId (depuis 2026-11-21), ancien
 * emplacement qualificationData.meta_leadgen_id, ou lead Meta fusionné dans un lead existant (même téléphone).
 */
export async function leadMetaDejaImporte(leadgenId: string): Promise<string | null> {
  const l = await (await prismaOrg()).db.lead.findFirst({
    where: {
      OR: [
        { metaLeadId: leadgenId },
        { qualificationData: { path: ["meta_leadgen_id"], equals: leadgenId } },
        { qualificationData: { path: ["meta_leadgen_ids_fusionnes"], array_contains: [leadgenId] } },
      ],
    },
    select: { id: true },
  });
  return l?.id ?? null;
}

/** Normalise les réponses Lead Ads (noms de champs Meta standard + questions custom). */
function mapperChamps(lead: MetaLeadgen) {
  const get = (...names: string[]) => {
    for (const n of names) {
      const f = lead.field_data.find((x) => x.name.toLowerCase() === n);
      const v = f?.values?.[0]?.trim();
      if (v) return v;
    }
    return "";
  };
  const fullName = get("full_name");
  const first = get("first_name") || fullName.split(/\s+/).slice(0, 1).join(" ");
  const last = get("last_name") || fullName.split(/\s+/).slice(1).join(" ");
  const email = get("email", "work_email");
  const phone = get("phone_number", "work_phone_number", "phone");
  const postal = get("post_code", "zip_code", "postal_code");
  const city = get("city");
  const standard = new Set([
    "full_name", "first_name", "last_name", "email", "work_email", "phone_number",
    "work_phone_number", "phone", "post_code", "zip_code", "postal_code", "city",
    "street_address", "province", "state", "country", "date_of_birth", "gender",
  ]);
  // Questions personnalisées (ex. type de projet, budget, délai) → texte + JSON.
  const reponses: Record<string, string> = {};
  for (const f of lead.field_data) {
    if (standard.has(f.name.toLowerCase())) continue;
    const v = f.values?.filter(Boolean).join(", ");
    if (v) reponses[f.name] = v;
  }
  // Valeurs Meta : « d'ici_3_mois » → « d'ici 3 mois ». Les questions du formulaire Exemple : pièce, début, budget (2026-11-22 :
  // « quelle pièce… » n'était pas reconnu → Jean redemandait la pièce, le délai et le budget déjà donnés).
  const valeur = (re: RegExp) => (Object.entries(reponses).find(([k]) => re.test(k))?.[1] ?? "").replace(/_/g, " ").trim();
  const typeProjet = valeur(/pi[eè]ce|projet|project|type|service|travaux/i);
  const echeancier = valeur(/commencer|quand|d[ée]but|d[ée]lai|when/i);
  const budget = valeur(/budget/i);
  const message = [
    ...Object.entries(reponses).map(([k, v]) => `${k.replace(/_/g, " ")} : ${v}`),
    city ? `Ville : ${city}` : "",
    lead.campaign_name ? `Campagne : ${lead.campaign_name}` : "",
    lead.ad_name ? `Pub : ${lead.ad_name}` : "",
  ]
    .filter(Boolean)
    .join(" — ");
  return { first, last, email, phone, postal, city, typeProjet, echeancier, budget, reponses, message };
}

/** Réponses au formulaire, une par ligne, pour la note du lead. */
export function noteReponses(reponses: Record<string, string>, meta: { campagne?: string | null; pub?: string | null; formulaire?: string | null }): string {
  const lignes = Object.entries(reponses).map(([k, v]) => `• ${k.replace(/_/g, " ")} : ${v.replace(/_/g, " ")}`);
  const origine = [meta.campagne && `Campagne : ${meta.campagne}`, meta.pub && `Pub : ${meta.pub}`, meta.formulaire && `Formulaire : ${meta.formulaire}`].filter(Boolean);
  return [lignes.length ? "Réponses au formulaire Facebook :" : "Formulaire Facebook sans question personnalisée.", ...lignes, ...origine].join("\n");
}

export async function importerLeadgen(leadgenId: string): Promise<{ leadgenId: string; leadId: string; skipped?: string; nom?: string; fusionne?: boolean }> {
  // Idempotence : Meta peut renvoyer la même notification.
  const existant = await leadMetaDejaImporte(leadgenId);
  if (existant) return { leadgenId, leadId: existant, skipped: "déjà importé" };

  const meta = await fetchMetaLead(leadgenId);
  const c = mapperChamps(meta);
  const formName = await nomFormulaireMeta(meta.form_id);
  const colonnesMeta = {
    metaLeadId: meta.id,
    metaAdId: meta.ad_id ?? null,
    metaAdName: meta.ad_name ?? null,
    metaAdsetId: meta.adset_id ?? null,
    metaCampaignId: meta.campaign_id ?? null,
    metaCampaignName: meta.campaign_name ?? null,
    metaFormId: meta.form_id ?? null,
    metaFormName: formName,
  };
  const nom = [c.first, c.last].filter(Boolean).join(" ") || undefined;
  const note = noteReponses(c.reponses, { campagne: meta.campaign_name, pub: meta.ad_name, formulaire: formName });
  const { db, orgId } = await prismaOrg();

  // Même téléphone déjà dans le CRM → on FUSIONNE (pas de 2e lead, pas de 2e texto de bienvenue) : le lead existant
  // reçoit la pub d'origine (s'il n'en a pas) et les réponses ; l'admin est averti pour décider du suivi.
  // Lot 5a : seulement dans un lead encore OUVERT. Si tous les leads de ce numéro sont fermés (gagné, en chantier, fini,
  // perdu, archivé), c'est un client déjà servi qui revient pour un autre projet → NOUVEAU lead, relié à sa fiche client.
  const tel = telephoneValide(c.phone) ? toE164(c.phone) : null;
  const memesTel = tel
    ? await db.lead.findMany({
        where: { phone: tel },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { id: true, title: true, stage: true, archivedAt: true, clientId: true, createdAt: true, metaLeadId: true, qualificationData: true },
      })
    : [];
  const decision = deciderNouvelleDemande(memesTel);
  const memeTel = decision.action === "existant" ? memesTel.find((l) => l.id === decision.leadId) ?? null : null;
  const ancien = decision.action === "nouveau" && decision.ancienLeadId ? memesTel.find((l) => l.id === decision.ancienLeadId) ?? null : null;
  if (memeTel) {
    const q = (memeTel.qualificationData ?? {}) as Record<string, unknown>;
    const fusionnes = Array.isArray(q.meta_leadgen_ids_fusionnes) ? (q.meta_leadgen_ids_fusionnes as string[]) : [];
    await db.lead.update({
      where: { id: memeTel.id },
      data: {
        // Un lead n'a qu'un metaLeadId (Meta suit ce lead_id) : le 1er gagne, les suivants sont gardés dans la liste.
        ...(memeTel.metaLeadId ? {} : colonnesMeta),
        qualificationData: { ...q, meta_leadgen_ids_fusionnes: [...fusionnes, meta.id], meta_reponses_dernier: c.reponses } as Prisma.InputJsonObject,
      },
    });
    // L2A-37 : le lead existant garde le crédit de CETTE pub (touche datée d'aujourd'hui), même s'il avait déjà une origine.
    await enregistrerTouche({ leadId: memeTel.id, source: "PUBLICITE", canal: "meta_lead_ads (fusionné)", metaAdId: meta.ad_id ?? null, metaCampaignId: meta.campaign_id ?? null });
    await db.activity
      .create({ data: { organizationId: orgId, type: "NOTE", leadId: memeTel.id, contenu: `Nouveau formulaire Facebook du même numéro (fusionné, aucun texto automatique).\n${note}` } })
      .catch(() => undefined);
    const { texterAdmin } = await import("@/lib/notify-admin");
    await texterAdmin(
      `Lead Facebook ${nom ?? ""} : ce numéro est déjà dans le CRM (« ${memeTel.title} », étape ${memeTel.stage}). Fusionné, aucun texto automatique envoyé : à toi de voir pour le suivi.`,
    ).catch(() => undefined);
    return { leadgenId, leadId: memeTel.id, nom, fusionne: true };
  }

  const r = await creerLeadEntrant({
    prenom: c.first,
    nom: c.last,
    telephone: c.phone || null,
    courriel: c.email || null,
    type_projet: c.typeProjet || null,
    code_postal: c.postal || null,
    message: c.message || `Lead Meta Lead Ads${meta.campaign_name ? ` — ${meta.campaign_name}` : ""}`,
    // Le formulaire Meta comporte l'acceptation de la politique (consentement recueilli par Meta).
    consent: true,
    source: "PUBLICITE",
    consentSource: "meta_lead_ads",
    colonnesMeta,
    extra: {
      meta_leadgen_id: meta.id,
      meta_form_id: meta.form_id ?? null,
      meta_form_name: formName,
      meta_ad_id: meta.ad_id ?? null,
      meta_ad_name: meta.ad_name ?? null,
      meta_adset_id: meta.adset_id ?? null,
      meta_adset_name: meta.adset_name ?? null,
      meta_campaign_id: meta.campaign_id ?? null,
      meta_campaign_name: meta.campaign_name ?? null,
      meta_platform: meta.platform ?? null,
      meta_created_time: meta.created_time,
      meta_reponses: c.reponses,
      ville: c.city || null,
      // Champs qu'Jean lit (lead-prompt) : il ne les redemande pas.
      ...(c.echeancier ? { echeancier: c.echeancier } : {}),
      ...(c.budget ? { budget_approximatif: c.budget } : {}),
    },
  });

  if (c.city) {
    await db.lead.update({ where: { id: r.leadId }, data: { city: c.city } }).catch(() => undefined);
  }
  if (ancien) {
    await db.activity
      .create({ data: { organizationId: orgId, type: "NOTE", leadId: r.leadId, contenu: `Client déjà servi : son lead précédent « ${ancien.title} » est fermé (étape ${ancien.stage}). Nouvelle demande Facebook = nouveau lead.` } })
      .catch(() => undefined);
  }

  await db.activity
    .create({
      data: {
        organizationId: orgId,
        type: "NOTE",
        leadId: r.leadId,
        contenu:
          `Lead reçu via Meta Lead Ads${meta.campaign_name ? ` (${meta.campaign_name})` : ""}. ` +
          (r.contacted ? "Premier texto de Alex envoyé." : r.emailed ? "Premier courriel envoyé (texto dans 2 h sans réponse)." : `Aucun contact automatique : ${r.warning ?? "inconnu"}.`) +
          `\n${note}`,
      },
    })
    .catch(() => undefined);

  return { leadgenId, leadId: r.leadId, nom };
}
