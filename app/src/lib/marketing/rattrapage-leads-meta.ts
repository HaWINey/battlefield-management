import { journal } from "@/lib/journal";
import { sqlOrg } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { getMetaPageToken, graphGet } from "@/lib/marketing/meta-ads";
import { importerLeadgen, leadMetaDejaImporte } from "@/lib/marketing/lead-ads-import";

/**
 * Filet des leads Meta Lead Ads (2026-11-20, lead de France Essai jamais arrivé) : le webhook peut manquer un lead
 * (notification non livrée par Meta, ou lecture refusée). Toutes les 15 minutes (2026-11-21, avant : chaque heure), pour chaque Page reliée (Exemple + Pages
 * partenaires ACTIVES), UN appel Graph imbriqué lit les leads des formulaires des dernières 72 h ; ceux absents du CRM
 * sont importés exactement comme par le webhook (premier contact compris), puis l'entreprise est avertie
 * (Exemple : texto à l'admin ; autre entreprise : courriel à ses administrateurs).
 * Les leads de moins de 5 min sont laissés au webhook (pas de course avec la notification en route) : un lead manqué
 * est donc rattrapé en 5 à 20 min.
 */

export const FENETRE_H = 72;
export const DELAI_WEBHOOK_MIN = 5;
export const INTERVALLE_MIN = 15;
const CLE_HEURE = "rattrapage-leads-meta:heure";

/** Tranche de 15 min (« 2026-11-21T16:30 ») : un seul passage par tranche. */
export function tranche(maintenant: Date): string {
  const m = Math.floor(maintenant.getUTCMinutes() / INTERVALLE_MIN) * INTERVALLE_MIN;
  return `${maintenant.toISOString().slice(0, 13)}:${String(m).padStart(2, "0")}`;
}

interface LeadsDeFormulaires {
  leadgen_forms?: { data?: { id: string; leads?: { data?: { id: string; created_time: string }[] } }[] };
}

/** Pages à surveiller : celle de Exemple (.env) + Pages liées (accès partenaire) ACTIVES. */
export async function pagesASurveiller(env: Record<string, string | undefined> = process.env): Promise<{ pageId: string; orgId: string }[]> {
  const pages: { pageId: string; orgId: string }[] = [];
  const orgOp = (env.META_PAGE_ID ?? "").trim();
  if (orgOp) pages.push({ pageId: orgOp, orgId: ORG_OPERATEUR_ID });
  const { listerLiaisonsPlateforme } = await import("@/lib/integrations/liaisons-pub-db");
  for (const l of await listerLiaisonsPlateforme({ vivantes: true })) {
    if (l.type === "META_PAGE" && l.etat === "ACTIVE" && l.numero && !pages.some((p) => p.pageId === l.numero)) {
      pages.push({ pageId: l.numero, orgId: l.organizationId });
    }
  }
  return pages;
}

/** Leads récents (fenêtre, sans les toutes dernières minutes) des formulaires d'une Page, triés du plus ancien. */
export function leadsAVerifier(rep: LeadsDeFormulaires, maintenant: Date): { id: string; created_time: string }[] {
  const min = maintenant.getTime() - FENETRE_H * 3_600_000;
  const max = maintenant.getTime() - DELAI_WEBHOOK_MIN * 60_000;
  const vus = new Set<string>();
  const out: { id: string; created_time: string }[] = [];
  for (const f of rep.leadgen_forms?.data ?? []) {
    for (const l of f.leads?.data ?? []) {
      const t = Date.parse(l.created_time);
      if (!Number.isFinite(t) || t < min || t > max || vus.has(l.id)) continue;
      vus.add(l.id);
      out.push(l);
    }
  }
  return out.sort((a, b) => Date.parse(a.created_time) - Date.parse(b.created_time));
}

/** Un passage : retourne le nombre de leads rattrapés (toutes Pages). Une Page en erreur n'arrête pas les autres. */
export async function rattraperLeadsMeta(maintenant = new Date()): Promise<number> {
  // Une seule fois par tranche de 15 min, même si deux déclencheurs du worker (n8n, cron) passent en même temps :
  // réservation atomique de la tranche (AppSetting de l'opératrice).
  const heure = tranche(maintenant);
  const pris = await sqlOrg(ORG_OPERATEUR_ID).$executeRaw`
    insert into "AppSetting"("organizationId", key, value) values (${ORG_OPERATEUR_ID}, ${CLE_HEURE}, ${heure})
    on conflict ("organizationId", key) do update set value = excluded.value where "AppSetting".value <> excluded.value`;
  if (!pris) return 0;
  let total = 0;
  for (const { pageId, orgId } of await pagesASurveiller()) {
    try {
      total += await avecOrganisation(orgId, () => rattraperPage(pageId, maintenant));
    } catch (e) {
      journal.error("[rattrapage-leads-meta]", orgId, pageId, (e as Error).message.slice(0, 200));
    }
  }
  return total;
}

async function rattraperPage(pageId: string, maintenant: Date): Promise<number> {
  const jeton = await getMetaPageToken();
  if (!jeton) return 0;
  // La liste des formulaires exige un jeton DE PAGE ; getMetaPageToken peut rendre le jeton système (repli) :
  // on en dérive le jeton de la Page (comme le webhook le fait implicitement pour lire un lead).
  const token = await graphGet<{ access_token?: string }>(pageId, { fields: "access_token", access_token: jeton })
    .then((p) => p.access_token ?? jeton)
    .catch(() => jeton);
  const depuis = Math.floor(maintenant.getTime() / 1000) - FENETRE_H * 3600;
  const filtre = JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: depuis }]);
  const rep = await graphGet<LeadsDeFormulaires>(pageId, {
    fields: `leadgen_forms.limit(100){id,leads.filtering(${filtre}).limit(100){id,created_time}}`,
    access_token: token,
  });
  const rattrapes: string[] = [];
  for (const l of leadsAVerifier(rep, maintenant)) {
    if (await leadMetaDejaImporte(l.id)) continue;
    try {
      const r = await importerLeadgen(l.id);
      if (!r.skipped) rattrapes.push(r.nom ?? "(sans nom)");
      journal.warn("[rattrapage-leads-meta] lead absent du CRM, importé :", l.id, r.leadId);
    } catch (e) {
      journal.error("[rattrapage-leads-meta] import impossible :", l.id, (e as Error).message.slice(0, 200));
    }
  }
  if (rattrapes.length) {
    const { texterAdmin } = await import("@/lib/notify-admin");
    await texterAdmin(
      `Lead${rattrapes.length > 1 ? "s" : ""} Facebook rattrapé${rattrapes.length > 1 ? "s" : ""} (Meta ne l'avait pas livré au CRM) : ${rattrapes.join(", ")}. ` +
        "Ajouté aux leads, premier contact envoyé.",
    ).catch((e: unknown) => journal.warn("[rattrapage-leads-meta] alerte non envoyée :", (e as Error).message));
  }
  return rattrapes.length;
}
