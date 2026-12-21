/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.9) — outils MCP du porte-à-porte, LECTURE SEULE, organisation du jeton :
 * pap_stats, pap_territoires, pap_revisites, pap_commissions. Fonction porte_a_porte exigée (FEATURES.outilsMcp).
 * Aucun nom ni téléphone de prospect : des adresses, des statuts, des chiffres.
 */
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import type { McpTool } from "@/lib/mcp/tools";
import { GROUPEMENTS, statsPap, type Groupement } from "@/lib/pap/stats";
import { listerTerritoires } from "@/lib/pap/territoires";
import { listerCommissions } from "@/lib/pap/commissions";
import { pointDansPolygone } from "@/lib/pap/position";

const s = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const n = (v: unknown, def: number, min: number, max: number): number => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : def;
};
const aujourdhui = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
const ilYa = (jours: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date(Date.now() - jours * 86_400_000));

export const OUTILS_PAP: McpTool[] = [
  {
    name: "pap_stats",
    description:
      "Porte-à-porte : indicateurs sur une période (heure de Québec), au total ou groupés par vendeur, territoire, jour ou heure : portes, cognages, portes par heure, taux de contact, RDV pour 100 portes, présence aux RDV, soumissions envoyées, ventes (sous-total avant taxes), revenu par porte, coût par RDV, cognages « à distance ».",
    inputSchema: {
      type: "object",
      properties: {
        debut: { type: "string", description: "AAAA-MM-JJ (défaut : il y a 7 jours)" },
        fin: { type: "string", description: "AAAA-MM-JJ (défaut : aujourd'hui)" },
        groupe: { type: "string", enum: [...GROUPEMENTS], description: "Groupement (défaut total)" },
        vendeur_id: { type: "string", description: "Filtre : un vendeur" },
        territoire_id: { type: "string", description: "Filtre : un territoire" },
      },
    },
    handler: async (a) => {
      const groupe = (GROUPEMENTS as readonly string[]).includes(s(a.groupe)) ? (s(a.groupe) as Groupement) : "total";
      const r = await statsPap(await getOrgId(), { debut: s(a.debut) || ilYa(7), fin: s(a.fin) || aujourdhui(), groupe, vendeurId: s(a.vendeur_id) || null, territoireId: s(a.territoire_id) || null });
      return r ?? { error: "Période invalide (debut et fin en AAAA-MM-JJ, debut ≤ fin)." };
    },
  },
  {
    name: "pap_territoires",
    description: "Porte-à-porte : territoires (nom, actif, vendeurs assignés, portes résidentielles, portes déjà cognées, couverture en %).",
    inputSchema: { type: "object", properties: { inactifs: { type: "boolean", description: "Inclure les territoires désactivés" } } },
    handler: async (a) => {
      const ts = await listerTerritoires(await getOrgId(), { inclureInactifs: a.inactifs === true });
      return {
        territoires: ts.map((t) => ({ id: t.id, nom: t.nom, actif: t.actif, vendeurs: t.vendeurs.map((v) => v.nom), portes: t.nbPortes, cognees: t.nbCognees, couverture: t.nbPortes ? Math.round((t.nbCognees / t.nbPortes) * 1000) / 10 : null })),
      };
    },
  },
  {
    name: "pap_revisites",
    description: "Porte-à-porte : portes à revisiter (« Revenir » à une date, « Pas là » à recogner à une autre plage) dans les N prochains jours, par territoire si demandé. Adresse et statut seulement.",
    inputSchema: {
      type: "object",
      properties: {
        jours: { type: "number", description: "Horizon en jours (défaut 7, max 60)" },
        territoire_id: { type: "string", description: "Filtre : un territoire" },
        max: { type: "number", description: "Nombre maximal de portes (défaut 100, max 500)" },
      },
    },
    handler: async (a) => {
      const orgId = await getOrgId();
      const db = prismaPourOrg(prisma, orgId);
      const maintenant = new Date();
      const horizon = new Date(maintenant.getTime() + n(a.jours, 7, 1, 60) * 86_400_000);
      const territoire = s(a.territoire_id) ? (await listerTerritoires(orgId, { inclureInactifs: true })).find((t) => t.id === s(a.territoire_id)) : null;
      if (s(a.territoire_id) && !territoire) return { error: "Territoire introuvable." };
      const portes = await db.porte.findMany({
        where: {
          prochaineVisite: { not: null, lte: horizon }, bloqueeSansFin: false,
          OR: [{ bloqueeJusqua: null }, { bloqueeJusqua: { lt: maintenant } }],
          ...(territoire ? { lat: { gte: Math.min(...territoire.polygone.coordinates[0].map((p) => p[1])), lte: Math.max(...territoire.polygone.coordinates[0].map((p) => p[1])) } } : {}),
        },
        orderBy: { prochaineVisite: "asc" },
        take: 2000,
        select: { id: true, lat: true, lng: true, adresseRefId: true, adresseManuelle: true, prochaineVisite: true, tentatives: true, statut: { select: { libelle: true } } },
      });
      const dans = territoire ? portes.filter((p) => pointDansPolygone(p.lng, p.lat, territoire.polygone)) : portes;
      const choisies = dans.slice(0, n(a.max, 100, 1, 500));
      const refs = await prisma.adresseRef.findMany({ where: { id: { in: choisies.map((p) => p.adresseRefId).filter((x): x is string => !!x) } }, select: { id: true, numero: true, unite: true, rue: true, ville: true } });
      return {
        total: dans.length,
        revisites: choisies.map((p) => {
          const r = refs.find((x) => x.id === p.adresseRefId);
          return { porte_id: p.id, adresse: r ? `${r.numero}${r.unite ? `-${r.unite}` : ""} ${r.rue}, ${r.ville}` : p.adresseManuelle, statut: p.statut?.libelle ?? null, tentatives: p.tentatives, prochaine_visite: p.prochaineVisite?.toISOString() ?? null };
        }),
      };
    },
  },
  {
    name: "pap_commissions",
    description: "Porte-à-porte : commissions des vendeurs (CALCULEE à la signature, DUE quand le contrat est payé au complet, APPROUVEE, PAYEE, ANNULEE) avec le total par statut. Lecture seulement.",
    inputSchema: {
      type: "object",
      properties: {
        statut: { type: "string", enum: ["CALCULEE", "DUE", "APPROUVEE", "PAYEE", "ANNULEE"], description: "Filtre de statut" },
        vendeur_id: { type: "string", description: "Filtre : un vendeur" },
      },
    },
    handler: async (a) => {
      const cs = await listerCommissions(await getOrgId(), { statut: s(a.statut) || null, vendeurId: s(a.vendeur_id) || null });
      const totaux: Record<string, number> = {};
      for (const c of cs) totaux[c.statut] = Math.round(((totaux[c.statut] ?? 0) + c.montant) * 100) / 100;
      return { totaux, commissions: cs.map((c) => ({ id: c.id, vendeur: c.vendeur, lead: c.lead, soumission: c.numero, base: c.base, taux: c.taux, montant: c.montant, statut: c.statut, calculee_le: c.calculeeLe, due_le: c.dueLe, payee_le: c.payeeLe })) };
    },
  },
];
